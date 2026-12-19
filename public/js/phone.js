// Player page: pick a team, then one huge BUZZ button. Wide screens also show the host's live board above it.
import { createBuzzerClient } from './buzzer-client.js';
import { createLiveBoard } from './live-board.js';

const $ = (id) => document.getElementById(id);
const KEY = 'pq:phone';

function loadMe() {
  try {
    const me = JSON.parse(localStorage.getItem(KEY));
    if (me && me.id) return me;
  } catch {}
  // crypto.randomUUID needs a secure context (https); plain http on the LAN only has getRandomValues.
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return { id: [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(''), name: '', room: '' };
}

const me = loadMe();
const saveMe = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(me));
  } catch {}
};
saveMe();

const vibrate = (p) => navigator.vibrate && navigator.vibrate(p);

let state = null;
let view = null; // live board sent by the host, null = this mode has none
let wager = null; // my bet in the open finale
let buzzedArm = null; // armId of the round in which I pressed
let vibedArm = null;
let vibedFirst = null;
let joined = false; // hello sent with a team chosen (or confirmed) in this page load
let autoJoin = true; // until the first team list arrives: reuse the stored team if it is still offered

// ---------- Room code ----------

const ROOM_KEY = 'pq:phoneRoom';
const room = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
let client = null;

if (/^[A-Z]{6}$/.test(room)) {
  try {
    localStorage.setItem(ROOM_KEY, room);
  } catch {}
  $('change-room').textContent = room;
  client = createBuzzerClient(room, () => (joined ? { type: 'hello', role: 'phone', id: me.id, name: me.name, nick: me.nick || '' } : null));
  client.onConnection((up, status) => {
    if (status === 'kicked') return showStep('kicked');
    $('conn').classList.toggle('up', up);
    $('conn-text').textContent = up ? 'Verbunden' : status === 'no-room' ? `Raum ${room} nicht gefunden` : 'Verbinde…';
  });
  client.onView((v) => {
    view = v;
    if (!view?.card?.final) wager = null;
    renderLive();
    renderTeams();
    renderBuzz();
  });
  client.onState((s) => {
    state = s;
    const teams = s.teams || [];
    if (teams.length) {
      // Reuse a stored team only if it was picked in this room and the host still offers it.
      if (autoJoin && !joined && me.room === room && teams.includes(me.name)) chooseName(me.name);
      autoJoin = false;
      // Chosen team no longer exists (new game, renamed): back to the picker.
      if (joined && !teams.includes(me.name)) {
        joined = false;
        showStep('name');
      }
    }
    renderTeams();
    renderBuzz();
  });
}

$('room-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = $('room-input').value.trim().toUpperCase();
  if (/^[A-Z]{6}$/.test(code)) location.search = `?room=${code}`;
});

$('change-room').addEventListener('click', (e) => {
  e.preventDefault();
  location.search = '';
});

// ---------- Step 1: team ----------

function showStep(step) {
  $('step-room').hidden = step !== 'room';
  $('step-kicked').hidden = step !== 'kicked';
  $('conn').hidden = step === 'room' || step === 'kicked';
  $('step-name').hidden = step !== 'name';
  $('step-buzz').hidden = step !== 'buzz';
  if (step === 'room') {
    try {
      $('room-input').value = localStorage.getItem(ROOM_KEY) || '';
    } catch {}
  } else if (step === 'name') {
    $('nick').value = me.nick || '';
    renderTeams();
  } else if (step === 'buzz') {
    $('me-name').textContent = me.nick ? `${me.nick} (${me.name})` : me.name;
    renderBuzz();
  }
  renderLive();
}

function renderTeams() {
  const box = $('team-picks');
  box.replaceChildren();
  const known = !!state?.teams?.length;
  $('team-wait').hidden = known;
  if (state) $('team-wait').textContent = waitText();
  $('pick-lead').textContent = !state ? 'Einen Moment' : !known ? 'Du bist im Raum!' : state.quiz === 'knockout' ? 'Wer bist du?' : 'Welches Team bist du?';
  $('nick').hidden = state?.quiz === 'knockout'; // there the pick already is the person
  (state?.teams || []).forEach((t, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = t;
    if (joined && t === me.name) b.classList.add('current');
    const color = state.colors?.[i];
    if (color) {
      b.classList.add('team');
      b.style.setProperty('--team', color);
    }
    b.addEventListener('click', () => {
      takeNick();
      chooseName(t);
    });
    box.append(b);
  });
  box.hidden = !box.children.length;
}

const waitText = () => (state.quiz ? 'Der Host richtet das Spiel gerade ein.' : 'Das Spiel erscheint hier, sobald der Host ein Quiz startet.');

function takeNick() {
  me.nick = $('nick').value.replace(/\s+/g, ' ').trim().slice(0, 20);
}

function chooseName(name) {
  name = name.replace(/\s+/g, ' ').trim().slice(0, 30);
  if (!name) return;
  me.name = name;
  me.room = room;
  joined = true;
  saveMe();
  client?.hello();
  showStep('buzz');
}

$('rename').addEventListener('click', (e) => {
  e.preventDefault();
  showStep('name');
});

// ---------- Live board and wager ----------

const wide = matchMedia('(min-width: 900px)');
let drawLive = null;

function renderLive() {
  const on = !!view?.cats && wide.matches && !$('step-buzz').hidden;
  $('live').hidden = !on;
  document.body.classList.toggle('has-live', on);
  if (on) {
    drawLive ||= createLiveBoard($('live'), (cell) => client.send({ type: 'wish', cell }));
    drawLive(view, me);
  }
  const final = view?.card?.final;
  const i = view?.teams?.findIndex((t) => t.name === me.name) ?? -1;
  const open = !!final && final.phase === 0 && i >= 0;
  if (open) {
    const max = Math.max(0, view.teams[i].score);
    $('wager-input').max = max;
    $('wager-label').textContent =
      wager != null ? `Gesetzt: ${wager} (änderbar bis zur Frage)` : final.set[i] ? `Dein Team hat schon gesetzt (0 bis ${max})` : `Einsatz fürs Finale, 0 bis ${max}`;
  }
  $('wager').hidden = !open;
  const ballot = view?.vote?.options.includes(me.name) ? view.vote : null;
  renderVote(ballot);
  $('buzz').hidden = open || !!ballot;
}
wide.addEventListener('change', renderLive);

// Secret vote (mode "knockout"); my choice can change until the host closes the vote.
let myVote = null;
function renderVote(ballot) {
  $('vote').hidden = !ballot;
  if (!ballot) { myVote = null; return; }
  const voted = ballot.voted.includes(me.name);
  $('vote-text').textContent = voted ? 'Gewählt. Du kannst noch wechseln.' : 'Wer soll ein Leben verlieren?';
  $('vote-picks').replaceChildren(
    ...ballot.options.filter((n) => n !== me.name).map((n) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = n;
      b.className = `team${voted && n === myVote ? ' current' : ''}`;
      b.style.setProperty('--team', view.players.find((p) => p.name === n).color);
      b.addEventListener('click', () => {
        if (client.send({ type: 'vote', value: n })) myVote = n;
      });
      return b;
    })
  );
}

$('wager').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('wager-input');
  const value = Math.min(Number(input.max), Math.max(0, Math.floor(Number(input.value) || 0)));
  if (!client.send({ type: 'wager', value })) return;
  input.value = wager = value;
  input.blur();
  renderLive();
});

// What a locked buzzer says while a live board is running.
function lockedText() {
  if (!state.quiz || !state.teams.length) return ['Gleich geht es los', waitText()];
  if (!view) return ['Warte auf Freigabe…', ''];
  if (view.kind === 'knockout') {
    if (view.asked === me.name) return ['Du bist dran!', 'Antworte laut'];
    const out = view.players.find((p) => p.name === me.name)?.lives <= 0;
    return [view.text, out ? 'Du bist raus' : view.sub];
  }
  const i = view.teams.findIndex((t) => t.name === me.name);
  const { card } = view;
  if (card?.final) return ['Finale', card.final.wagers && i >= 0 ? `Euer Einsatz: ${card.final.wagers[i]}` : ''];
  if (card) return card.answerer === i ? ['Ihr antwortet!', ''] : ['Warte auf Freigabe…', card.who];
  if (view.turn !== i) return ['Warte…', `${view.teams[view.turn].name} wählt ein Feld`];
  return ['Ihr seid am Zug!', wide.matches ? 'Klickt euer Wunschfeld an, der Host bestätigt' : 'Sagt dem Host euer Wunschfeld'];
}

// ---------- Step 2: buzz ----------

// eligible = team names allowed to buzz in this arm, null = everyone.
const isBlocked = () => Array.isArray(state?.eligible) && !state.eligible.includes(me.name);

function renderBuzz() {
  if (!state || $('step-buzz').hidden) return;
  const btn = $('buzz');
  const myIndex = state.buzzes.findIndex((b) => b.id === me.id);
  const iBuzzed = myIndex >= 0 || buzzedArm === state.armId;
  const first = state.buzzes[0];
  const blocked = isBlocked();
  const color = state.colors?.[state.teams.indexOf(me.name)];
  document.body.style.setProperty('--team', color || '');
  let cls, main, sub = '';

  if (state.status === 'locked') {
    cls = 'locked';
    [main, sub] = lockedText();
  } else if (blocked) {
    cls = 'locked';
    main = 'Nicht freigegeben';
    if (first) sub = `${first.name} ist dran`;
  } else if (state.status === 'armed') {
    if (iBuzzed) {
      cls = 'other';
      main = 'Warte…';
      sub = 'Du hast in dieser Runde schon gebuzzert';
    } else {
      cls = 'armed';
      main = 'BUZZ!';
      if (vibedArm !== state.armId) {
        vibedArm = state.armId;
        vibrate([80, 60, 80]);
      }
    }
  } else if (first && first.id === me.id) {
    cls = 'first';
    main = 'DU BIST DRAN!';
    if (vibedFirst !== state.armId) {
      vibedFirst = state.armId;
      vibrate(300);
    }
  } else {
    cls = 'other';
    main = first ? `${first.name} war schneller` : 'Warte…';
    if (myIndex >= 0) sub = `Du warst #${myIndex + 1}`;
    else if (!iBuzzed) sub = 'Tippen, um dich einzureihen';
  }

  btn.className = `buzz ${cls}${color ? ' team' : ''}`;
  btn.disabled = state.status === 'locked' || blocked;
  $('buzz-main').textContent = main;
  $('buzz-sub').textContent = sub;
}

function press(e) {
  e.preventDefault();
  if (!state || state.status === 'locked' || isBlocked()) return;
  if (buzzedArm === state.armId || state.buzzes.some((b) => b.id === me.id)) return;
  if (!client?.send({ type: 'buzz' })) return;
  buzzedArm = state.armId;
  vibrate(60);
  const btn = $('buzz');
  btn.classList.add('pressed');
  setTimeout(() => btn.classList.remove('pressed'), 150);
}

const buzzBtn = $('buzz');
buzzBtn.addEventListener('pointerdown', press);
buzzBtn.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
buzzBtn.addEventListener('contextmenu', (e) => e.preventDefault());

// Space bar buzzes too (laptop/PC as buzzer).
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || $('step-buzz').hidden || e.target.closest?.('input, textarea')) return;
  e.preventDefault();
  if (!e.repeat) press(e);
});
$('key-hint').hidden = !matchMedia('(pointer: fine)').matches;

showStep(client ? 'name' : 'room');
