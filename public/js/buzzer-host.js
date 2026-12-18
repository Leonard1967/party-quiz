// Host side of the buzzer: PeerJS room "partyquiz-<CODE>" + the buzzer state machine (CONTRACT.md).
// Needs vendor/peerjs.min.js loaded as a classic script (global Peer).

const CODE_CHARS = 'ACDEFHJKMNPRTUVWXY'; // no I/O/L/B/S/Z/G look-alikes
const ROOM_KEY = 'pq:room';
const HEARTBEAT_MS = 2000;
const TIMEOUT_MS = 7000;
const RECLAIM_MS = 15000;

const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
const cleanStr = (s, max) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function createBuzzerHost() {
  const stateCbs = new Set();
  const statusCbs = new Set();
  const conns = new Set(); // open DataConnections
  const state = {
    status: 'locked',
    buzzes: [], // [{id, t}] t = performance.now() at arrival
    buzzedThisArm: new Set(),
    armId: Date.now(), // time-based start so a host reload never reuses an old armId; extra field: lets phones tell a new arm from a "next"
    players: new Map(), // id -> {id, name, conns}
    teams: [],
    colors: null, // hex per team (aligned with teams) or null
    eligible: null, // team names allowed to buzz in the current arm, or null = everyone
  };

  // ---------- state machine ----------

  function snapshot() {
    const t0 = state.buzzes.length ? state.buzzes[0].t : 0;
    return {
      type: 'state',
      status: state.status,
      buzzes: state.buzzes.map((b) => ({ id: b.id, name: state.players.get(b.id)?.name ?? '?', ms: Math.round(b.t - t0) })),
      players: [...state.players.values()].map((p) => ({ id: p.id, name: p.name, connected: p.conns > 0 })),
      teams: state.teams,
      colors: state.colors,
      eligible: state.eligible,
      armId: state.armId,
    };
  }

  function sendTo(conn, msg) {
    if (conn.open) {
      try {
        conn.send(msg);
      } catch {}
    }
  }

  function broadcast() {
    const s = snapshot();
    for (const c of conns) sendTo(c, s);
    stateCbs.forEach((cb) => cb(s));
  }

  function detach(conn) {
    const p = conn.playerId && state.players.get(conn.playerId);
    if (p) p.conns = Math.max(0, p.conns - 1);
    conn.playerId = null;
  }

  function onPhoneMessage(conn, msg, now) {
    if (msg.type === 'ping') return sendTo(conn, { type: 'pong' });
    if (msg.type === 'hello' && msg.role === 'phone') {
      const id = cleanStr(msg.id, 64);
      if (!id) return;
      const name = cleanStr(msg.name, 30) || 'Spieler';
      if (conn.playerId !== id) {
        detach(conn);
        let p = state.players.get(id);
        if (!p) state.players.set(id, (p = { id, name, conns: 0 }));
        p.conns++;
        conn.playerId = id;
      }
      state.players.get(id).name = name;
      return broadcast();
    }
    if (msg.type === 'buzz') {
      const id = conn.playerId;
      if (!id || state.status === 'locked' || state.buzzedThisArm.has(id)) return;
      if (state.eligible && !state.eligible.includes(state.players.get(id)?.name)) return;
      state.buzzedThisArm.add(id);
      state.buzzes.push({ id, t: now });
      if (state.status === 'armed') state.status = 'taken';
      broadcast();
    }
  }

  // Host commands (the host page is the host; no network hop).
  function command(msg) {
    switch (msg.type) {
      case 'arm':
        state.status = 'armed';
        state.buzzes = [];
        state.buzzedThisArm.clear();
        state.eligible = Array.isArray(msg.eligible) ? msg.eligible.map((n) => cleanStr(n, 30)).filter(Boolean) : null;
        state.armId++;
        break;
      case 'lock':
        state.status = 'locked';
        break;
      case 'clear':
        state.status = 'locked';
        state.buzzes = [];
        break;
      case 'next':
        state.buzzes.shift();
        state.status = state.buzzes.length ? 'taken' : 'armed';
        break;
      case 'teams': {
        const names = Array.isArray(msg.names) ? msg.names : [];
        const colors = Array.isArray(msg.colors) ? msg.colors : null;
        const pairs = names
          .map((n, i) => [cleanStr(n, 30), colors && /^#[0-9a-f]{3,8}$/i.test(colors[i]) ? colors[i] : null])
          .filter(([n]) => n)
          .slice(0, 12);
        state.teams = pairs.map(([n]) => n);
        state.colors = colors ? pairs.map(([, c]) => c) : null;
        break;
      }
      default:
        return false;
    }
    broadcast();
    return true;
  }

  // ---------- PeerJS room ----------

  let code = null;
  try {
    code = localStorage.getItem(ROOM_KEY);
  } catch {}
  if (!code || !new RegExp(`^[${CODE_CHARS}]{4}$`).test(code)) code = newCode();

  let peer = null;
  let broker = 'connecting'; // connecting | open | offline | taken
  let reclaimUntil = 0;
  let retryTimer = null;

  function setBroker(b) {
    broker = b;
    statusCbs.forEach((cb) => cb({ code, broker }));
  }

  function onConnection(conn) {
    conn.lastSeen = performance.now();
    conn.playerId = null;
    conn.on('open', () => {
      conns.add(conn);
      sendTo(conn, snapshot()); // early state so a phone can offer team names before it says hello
    });
    conn.on('data', (msg) => {
      const now = performance.now();
      conn.lastSeen = now;
      if (msg && typeof msg.type === 'string') onPhoneMessage(conn, msg, now);
    });
    const gone = () => {
      if (!conns.delete(conn)) return;
      const had = conn.playerId;
      detach(conn);
      if (had) broadcast();
    };
    conn.on('close', gone);
    conn.on('error', gone);
    conn.gone = gone;
  }

  function scheduleReconnect(p, ms) {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      if (p !== peer) return;
      try {
        if (p.destroyed) startPeer();
        else if (p.disconnected) p.reconnect();
      } catch {
        startPeer();
      }
    }, ms);
  }

  function startPeer() {
    clearTimeout(retryTimer);
    if (peer) peer.destroy();
    try {
      localStorage.setItem(ROOM_KEY, code);
    } catch {}
    setBroker('connecting');
    const p = (peer = new Peer(`partyquiz-${code}`, { debug: 1 }));
    p.on('open', () => {
      reclaimUntil = 0;
      setBroker('open');
    });
    p.on('connection', onConnection);
    p.on('disconnected', () => {
      if (p !== peer || p.destroyed) return;
      setBroker('offline');
      scheduleReconnect(p, 2000);
    });
    p.on('error', (err) => {
      if (p !== peer) return;
      if (err.type === 'unavailable-id') {
        // After a host reload the broker may still hold our old id for a few seconds.
        if (!reclaimUntil) reclaimUntil = performance.now() + RECLAIM_MS;
        if (performance.now() < reclaimUntil) {
          setBroker('connecting');
          retryTimer = setTimeout(startPeer, 2000);
        } else {
          setBroker('taken');
        }
      } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
        setBroker('offline');
        scheduleReconnect(p, 3000);
      }
    });
  }

  // Heartbeat: phones ping every 2 s; a silent connection is closed and its player marked disconnected.
  setInterval(() => {
    const now = performance.now();
    for (const c of conns) {
      if (now - c.lastSeen > TIMEOUT_MS) {
        c.gone();
        try {
          c.close();
        } catch {}
      }
    }
  }, HEARTBEAT_MS);

  startPeer();

  return {
    // Same shape as the old WebSocket client so the shell does not care.
    send: command,
    onState(cb) {
      stateCbs.add(cb);
      cb(snapshot());
      return () => stateCbs.delete(cb);
    },
    onStatus(cb) {
      statusCbs.add(cb);
      cb({ code, broker });
      return () => statusCbs.delete(cb);
    },
    newRoom() {
      code = newCode();
      reclaimUntil = 0;
      for (const c of [...conns]) {
        c.gone();
        try {
          c.close();
        } catch {}
      }
      startPeer();
    },
    get state() {
      return snapshot();
    },
  };
}
