// Phone buzzer: pick a team, then one huge BUZZ button.
import { createBuzzerClient } from './buzzer-client.js';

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
let buzzedArm = null; // armId of the round in which I pressed
let vibedArm = null;
let vibedFirst = null;
let joined = false; // hello sent with a team chosen (or confirmed) in this page load
let autoJoin = true; // until the first team list arrives: reuse the stored team if it is still offered

// ---------- Room code ----------

const ROOM_KEY = 'pq:phoneRoom';
const room = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
let client = null;

if (/^[A-Z]{4}$/.test(room)) {
  try {
    localStorage.setItem(ROOM_KEY, room);
  } catch {}
  $('change-room').textContent = room;
  client = createBuzzerClient(room, () => (joined ? { type: 'hello', role: 'phone', id: me.id, name: me.name } : null));
  client.onConnection((up, status) => {
    $('conn').classList.toggle('up', up);
    $('conn-text').textContent = up ? 'Verbunden' : status === 'no-room' ? `Raum ${room} nicht gefunden` : 'Verbinde…';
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
  if (/^[A-Z]{4}$/.test(code)) location.search = `?room=${code}`;
});

$('change-room').addEventListener('click', (e) => {
  e.preventDefault();
  location.search = '';
});

// ---------- Step 1: team ----------

function showStep(step) {
  $('step-room').hidden = step !== 'room';
  $('conn').hidden = step === 'room';
  $('step-name').hidden = step !== 'name';
  $('step-buzz').hidden = step !== 'buzz';
  if (step === 'room') {
    try {
      $('room-input').value = localStorage.getItem(ROOM_KEY) || '';
    } catch {}
  } else if (step === 'name') {
    $('name-input').value = me.room === room ? me.name : '';
    renderTeams();
  } else {
    $('me-name').textContent = me.name;
    renderBuzz();
  }
}

function renderTeams() {
  const box = $('team-picks');
  box.replaceChildren();
  const known = !!state?.teams?.length;
  $('team-wait').hidden = known;
  $('name-form').hidden = known;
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
    b.addEventListener('click', () => chooseName(t));
    box.append(b);
  });
  box.hidden = !box.children.length;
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

$('name-form').addEventListener('submit', (e) => {
  e.preventDefault();
  $('name-input').blur();
  chooseName($('name-input').value);
});

$('rename').addEventListener('click', (e) => {
  e.preventDefault();
  showStep('name');
});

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
    main = 'Warte auf Freigabe…';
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
