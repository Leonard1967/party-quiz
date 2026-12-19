// Phone side of the buzzer: PeerJS DataConnection to the host "partyquiz-<CODE>".
// Needs vendor/peerjs.min.js loaded as a classic script (global Peer).
// createBuzzerClient(code, getHello) - getHello() returns the hello to (re)send on every connect, or null.

import { PEER_CONFIG } from './ice.js';

const HEARTBEAT_MS = 2000;
const TIMEOUT_MS = 7000;

export function createBuzzerClient(code, getHello) {
  const stateCbs = new Set();
  const connCbs = new Set();
  const viewCbs = new Set();
  let peer = null;
  let conn = null;
  let status = 'connecting'; // connecting | connected | no-room | kicked
  let img = null; // picture being received: {id, parts}
  let lastState = null;
  let lastSeen = 0;
  let delay = 1000;
  let timer = null;

  function setStatus(s) {
    if (s === status) return;
    status = s;
    connCbs.forEach((cb) => cb(s === 'connected', s));
  }

  // Tear everything down and start over after a delay (simple and robust against every failure mode).
  function retry(s = 'connecting') {
    if (timer || status === 'kicked') return;
    const [c, p] = [conn, peer];
    conn = peer = null; // null first: close/destroy may emit events synchronously
    timer = setTimeout(connect, delay);
    delay = Math.min(Math.max(delay * 2, 1000), 5000);
    setStatus(s);
    if (c) c.close();
    if (p) p.destroy();
  }

  function connect() {
    timer = null;
    const p = (peer = new Peer({ debug: 1, config: PEER_CONFIG }));
    p.on('open', () => {
      if (p !== peer) return;
      const c = (conn = p.connect(`partyquiz-${code}`, { reliable: true, serialization: 'json' }));
      const openTimeout = setTimeout(() => c === conn && retry(), 10000);
      c.on('open', () => {
        clearTimeout(openTimeout);
        if (c !== conn) return;
        delay = 1000;
        lastSeen = performance.now();
        const hello = getHello();
        if (hello) c.send(hello);
        setStatus('connected');
      });
      c.on('data', (msg) => {
        if (c !== conn) return;
        lastSeen = performance.now();
        if (msg && msg.type === 'state') {
          lastState = msg;
          stateCbs.forEach((cb) => cb(msg));
        } else if (msg && msg.type === 'img') {
          if (img?.id !== msg.id) img = { id: msg.id, parts: [] };
          img.parts[msg.i] = msg.d;
        } else if (msg && msg.type === 'view') {
          const card = msg.view?.card;
          if (card?.img != null && img?.id === card.img) {
            const src = img.parts.join('');
            if (src.startsWith('data:image/')) card.src = src;
          }
          viewCbs.forEach((cb) => cb(msg.view));
        } else if (msg && msg.type === 'kicked') {
          setStatus('kicked');
          p.destroy();
        }
      });
      c.on('close', () => c === conn && retry());
      c.on('error', () => c === conn && retry());
    });
    p.on('error', (err) => {
      if (p !== peer) return;
      retry(err.type === 'peer-unavailable' ? 'no-room' : 'connecting');
    });
    p.on('disconnected', () => {
      // Broker gone; an open DataConnection keeps working peer-to-peer.
      if (p === peer && status !== 'connected') retry();
    });
  }

  setInterval(() => {
    if (status !== 'connected' || !conn) return;
    if (performance.now() - lastSeen > TIMEOUT_MS) return retry();
    try {
      conn.send({ type: 'ping' });
    } catch {}
  }, HEARTBEAT_MS);

  // Reconnect at once when the phone wakes up / the tab becomes visible again.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (timer) {
      clearTimeout(timer);
      connect();
    } else if (status === 'connected' && performance.now() - lastSeen > TIMEOUT_MS) {
      delay = 0;
      retry();
    }
  });

  connect();

  return {
    send(msg) {
      if (status === 'connected' && conn && conn.open) {
        conn.send(msg);
        return true;
      }
      return false;
    },
    hello() {
      const hello = getHello();
      return hello ? this.send(hello) : false;
    },
    onState(cb) {
      stateCbs.add(cb);
      if (lastState) cb(lastState);
      return () => stateCbs.delete(cb);
    },
    // cb(connected, status) with status connecting | connected | no-room | kicked
    onConnection(cb) {
      connCbs.add(cb);
      cb(status === 'connected', status);
      return () => connCbs.delete(cb);
    },
    onView(cb) {
      viewCbs.add(cb);
    },
    get state() {
      return lastState;
    },
  };
}
