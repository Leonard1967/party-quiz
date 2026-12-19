// Host single-page app: quiz picker (view 1) and game shell with the mounted mode (view 2).
// Switching quizzes never reloads the page, so phones stay connected to this browser.
import { createBuzzerHost } from './buzzer-host.js';
import { renderPlayers } from './players.js';
import * as sound from './sound.js';
import qrcode from '../vendor/qrcode-generator.mjs';

const $ = (id) => document.getElementById(id);
const $$ = (sel) => document.querySelectorAll(sel);
// Categories of the dropdown, in this order.
const MODE_LABELS = { turnboard: 'Quiz-Board', board: 'Quiz-Board', feud: 'Umfrage-Duell', knockout: 'Wackelkandidat' };
const created = (q) => (q.created ? new Date(q.created).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'ohne Datum');
const LAST_PRIVATE_KEY = 'pq:lastPrivate';

const host = createBuzzerHost();

const buzzer = {
  arm: (opts) => host.send({ type: 'arm', eligible: Array.isArray(opts?.eligible) ? opts.eligible.map(String) : null }),
  lock: () => host.send({ type: 'lock' }),
  clear: () => host.send({ type: 'clear' }),
  next: () => host.send({ type: 'next' }),
};

// ---------- Room code, QR, broker status ----------

const BROKER_TEXT = {
  open: 'Verbunden mit Server',
  connecting: 'Verbinde mit Server…',
  offline: 'Keine Verbindung',
  taken: 'Code ist belegt – neuen Code wählen',
};

let shownCode = null;
host.onStatus(({ code, broker }) => {
  if (code !== shownCode) {
    shownCode = code;
    const url = new URL(`phone.html?room=${code}`, location.href).href;
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const svg = qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
    $$('.js-qr').forEach((el) => (el.innerHTML = svg));
    $$('.js-url').forEach((el) => (el.textContent = url));
    $$('.js-room').forEach((el) => (el.textContent = code));
  }
  $$('.js-broker').forEach((el) => {
    el.textContent = BROKER_TEXT[broker];
    el.dataset.state = broker;
  });
  $$('.js-broker-dot').forEach((el) => {
    el.dataset.state = broker;
    el.title = BROKER_TEXT[broker];
  });
  $$('.js-new-room').forEach((el) => (el.hidden = broker !== 'taken'));
});
$$('.js-new-room').forEach((el) => el.addEventListener('click', () => host.newRoom()));
$('btn-new-room').addEventListener('click', (e) => {
  e.stopPropagation();
  if (confirm('Neuen Raum-Code erzeugen? Alle Mitspieler brauchen dann den neuen Link.')) host.newRoom();
});
$$('.js-copy').forEach((el) =>
  el.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText($$('.js-url')[0].textContent);
      el.textContent = 'Kopiert';
    } catch {
      el.textContent = 'Kopieren nicht möglich';
    }
    setTimeout(() => (el.textContent = 'Link kopieren'), 1500);
  })
);

function kickPlayer(p) {
  if (confirm(`${p.nick || p.name} rauswerfen?`)) host.kick(p.id);
}

// ---------- View 1: picker ----------

let demoQuizzes = [];
let privateQuizzes = [];

// Dropdown option values: "demo:<index>" or "local:<index>".
const select = $('quiz-select');

function selectedEntry() {
  const [kind, i] = select.value.split(':');
  return kind === 'demo' ? demoQuizzes[i] : kind === 'local' ? privateQuizzes[i] : null;
}

function showQuizType() {
  const entry = selectedEntry();
  $('quiz-type').textContent = entry ? `${MODE_LABELS[entry.mode] || 'Unbekannter Quiz-Typ'}, erstellt am ${created(entry)}` : '';
}

function renderSelect(preferred) {
  const keep = preferred ?? select.value;
  const groups = [...new Set([...Object.values(MODE_LABELS), 'Andere'])].map((label) => {
    const g = document.createElement('optgroup');
    g.label = label;
    const add = (list, kind, note) =>
      list.forEach((q, i) => {
        if ((MODE_LABELS[q.mode] || 'Andere') === label) g.append(new Option(`${q.title}${note} (${created(q)})`, `${kind}:${i}`));
      });
    add(privateQuizzes, 'local', ', eigenes Quiz');
    add(demoQuizzes, 'demo', '');
    return g;
  }).filter((g) => g.children.length);
  if (groups.length) select.replaceChildren(...groups);
  else select.replaceChildren(new Option('Keine Quizze vorhanden'));
  select.disabled = $('btn-start').disabled = !groups.length;
  if ([...select.options].some((o) => o.value === keep)) select.value = keep;
  showQuizType();
}

select.addEventListener('change', showQuizType);
$('btn-start').addEventListener('click', () => {
  const [kind] = select.value.split(':');
  const entry = selectedEntry();
  if (entry) (kind === 'local' ? startPrivate : startDemo)(entry);
});

async function loadDemoList() {
  try {
    const res = await fetch('quizzes/index.json', { cache: 'no-cache' });
    demoQuizzes = res.ok ? await res.json() : [];
  } catch {
    demoQuizzes = [];
  }
}

function renderPrivate(preferred) {
  renderSelect(preferred);
  let last = null;
  try {
    last = localStorage.getItem(LAST_PRIVATE_KEY);
  } catch {}
  $('private-hint').textContent =
    !privateQuizzes.length && last ? `Zuletzt gespielt: „${last}“ – Ordner erneut wählen` : '';
}

async function startDemo(entry) {
  try {
    const res = await fetch(`${entry.path}quiz.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status} für ${entry.path}quiz.json`);
    const quiz = await res.json();
    history.replaceState(null, '', `#quiz=${encodeURIComponent(entry.id)}`);
    startQuiz(entry.id, quiz, (p) => entry.path + p);
  } catch (err) {
    showGame(entry.title);
    showError('Quiz konnte nicht geladen werden', err);
  }
}

// Folder picker: every quiz.json inside the chosen folder becomes a private quiz (images -> blob: URLs).
$('folder-input').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  const found = [];
  for (const f of files) {
    const rel = f.webkitRelativePath || f.name;
    if (!/(^|\/)quiz\.json$/.test(rel)) continue;
    const dir = rel.slice(0, -'quiz.json'.length);
    try {
      const quiz = JSON.parse(await f.text());
      const assets = new Map();
      for (const g of files) {
        const r = g.webkitRelativePath || g.name;
        if (r.startsWith(dir) && r !== rel) assets.set(r.slice(dir.length), g);
      }
      const folder = dir.replace(/\/$/, '').split('/').pop() || 'quiz';
      found.push({ id: `local-${folder}`, title: String(quiz.title ?? folder), mode: quiz.mode, created: quiz.created || f.lastModified, quiz, assets });
    } catch (err) {
      console.error(`${rel}:`, err);
    }
  }
  if (!found.length) {
    $('private-hint').textContent = 'In diesem Ordner wurde keine quiz.json gefunden.';
    return;
  }
  found.sort((a, b) => a.title.localeCompare(b.title, 'de'));
  privateQuizzes = found;
  renderPrivate('local:0');
  if (found.length === 1) startPrivate(found[0]);
});

let blobUrls = new Map();
function startPrivate(entry) {
  try {
    localStorage.setItem(LAST_PRIVATE_KEY, entry.title);
  } catch {}
  history.replaceState(null, '', location.pathname + location.search);
  startQuiz(entry.id, entry.quiz, (p) => {
    const key = String(p).replace(/^\.\//, '');
    const file = entry.assets.get(key);
    if (!file) {
      console.warn(`Bild nicht im Ordner: ${key}`);
      return null;
    }
    if (!blobUrls.has(key)) blobUrls.set(key, URL.createObjectURL(file));
    return blobUrls.get(key);
  });
}

// ---------- View 2: game ----------

let root = $('root');
let mounted = null; // {unsubs, listeners, restore}

function showGame(title) {
  $('picker').hidden = true;
  $('game').hidden = false;
  $('quiz-title').textContent = title;
  delete document.body.dataset.mode;
  document.title = `${title} – PartyQuiz`;
}

function showPicker() {
  unmount();
  $('game').hidden = true;
  $('picker').hidden = false;
  host.send({ type: 'quiz', mode: null });
  delete document.body.dataset.mode;
  document.title = 'PartyQuiz';
  history.replaceState(null, '', location.pathname + location.search);
  renderPrivate();
}

// Mode modules bind document/window listeners and buzzer callbacks; record them so a quiz
// switch without reload can remove them again.
function beginMount() {
  const m = { unsubs: [], listeners: [], restore: [] };
  for (const target of [document, window]) {
    target.addEventListener = function (type, fn, opts) {
      m.listeners.push([target, type, fn, opts]);
      return EventTarget.prototype.addEventListener.call(this, type, fn, opts);
    };
    m.restore.push(() => delete target.addEventListener);
  }
  mounted = m;
  return m;
}

function unmount() {
  if (!mounted) return;
  const m = mounted;
  mounted = null;
  m.restore.forEach((fn) => fn());
  m.listeners.forEach(([t, type, fn, opts]) => t.removeEventListener(type, fn, opts));
  m.unsubs.forEach((fn) => fn());
  host.setView(null);
  document.querySelectorAll('link[rel="stylesheet"]').forEach((l) => {
    if (/\/modes\/[^/]+\.css/.test(l.href)) l.remove();
  });
  blobUrls.forEach((u) => URL.revokeObjectURL(u));
  blobUrls = new Map();
  const fresh = document.createElement('div');
  fresh.id = 'root';
  fresh.className = 'root';
  root.replaceWith(fresh);
  root = fresh;
}

// Reads a picture as a data: URL for the players, big ones scaled down. Players never see the file name
// (it could give the answer away).
let imageCount = 0;
async function loadImage(url) {
  let blob = await (await fetch(url)).blob();
  if (blob.size > 250000 && blob.type !== 'image/svg+xml') {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    blob = await c.convertToBlob({ type: 'image/webp', quality: 0.85 });
  }
  const data = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  return { id: ++imageCount, data };
}

async function startQuiz(quizId, quiz, asset) {
  unmount();
  showGame(quiz.title ?? quizId);
  const m = beginMount();
  const ctx = {
    quizId,
    asset: (p) => (p == null ? null : asset(p)),
    load() {
      try {
        return JSON.parse(localStorage.getItem(`pq:${quizId}`));
      } catch {
        return null;
      }
    },
    save(state) {
      localStorage.setItem(`pq:${quizId}`, JSON.stringify(state));
    },
    buzzer: {
      ...buzzer,
      onState(cb) {
        const off = host.onState(cb);
        m.unsubs.push(off);
        return off;
      },
    },
    // Live board for the players: set(view, image), image(url) -> {id, data}, onPlayer(cb) for wishes, wagers and votes.
    live: {
      set: (view, img) => mounted === m && host.setView(view, img),
      image: loadImage,
      onPlayer: (cb) => m.unsubs.push(host.onPlayer(cb)),
    },
    setTeams(names, colors) {
      host.send({ type: 'teams', names: Array.isArray(names) ? names.map(String) : [], colors: Array.isArray(colors) ? colors.map(String) : null });
    },
    sound: { ding: sound.ding, wrong: sound.wrong, fanfare: sound.fanfare, buzz: sound.buzz },
  };
  document.body.dataset.mode = String(quiz.mode);
  buzzer.clear(); // no buzzes carry over from the previous quiz
  host.send({ type: 'quiz', mode: String(quiz.mode) });
  try {
    if (!/^[a-z0-9_-]+$/i.test(String(quiz.mode))) throw new Error(`Unbekannter Modus "${quiz.mode}"`);
    const mod = await import(`../modes/${quiz.mode}.js`);
    if (mounted !== m) return; // switched away while loading
    if (typeof mod.mount !== 'function') throw new Error(`modes/${quiz.mode}.js exportiert keine mount()-Funktion`);
    await mod.mount(root, quiz, ctx);
  } catch (err) {
    if (mounted === m) showError(`Modus "${quiz.mode}" konnte nicht gestartet werden`, err);
  }
}

function showError(title, err) {
  root.replaceChildren();
  const box = document.createElement('div');
  box.className = 'load-error';
  const h = document.createElement('h2');
  h.textContent = title;
  const pre = document.createElement('pre');
  pre.textContent = err ? String(err.stack || err.message || err) : '';
  const back = document.createElement('button');
  back.type = 'button';
  back.textContent = 'Zurück zur Quiz-Auswahl';
  back.addEventListener('click', showPicker);
  box.append(h, pre, back);
  root.append(box);
  if (err) console.error(err);
}

$('btn-back').addEventListener('click', showPicker);

// ---------- Buzzer panel ----------

const STATUS_LABEL = { locked: 'Gesperrt', armed: 'Offen', taken: 'Gebuzzert' };
const panel = $('buzzer-panel');
const fmtMs = (ms) => `+${(ms / 1000).toFixed(3).replace('.', ',')} s`;

try {
  if (localStorage.getItem('pq:panelCollapsed') !== '0') panel.classList.add('collapsed');
} catch {}
$('bp-toggle').addEventListener('click', () => {
  panel.classList.toggle('collapsed');
  try {
    localStorage.setItem('pq:panelCollapsed', panel.classList.contains('collapsed') ? '1' : '0');
  } catch {}
});

panel.querySelectorAll('[data-cmd]').forEach((btn) => {
  btn.addEventListener('mousedown', (e) => e.preventDefault()); // keep keyboard focus on the game
  btn.addEventListener('click', () => buzzer[btn.dataset.cmd]());
});

let prevState = null;
host.onState((s) => {
  const st = $('bp-status');
  st.textContent = STATUS_LABEL[s.status] || s.status;
  st.className = `bp-status ${s.status}`;
  const online = s.players.filter((p) => p.connected).length;
  $('bp-players').textContent = `${online} ${online === 1 ? 'Handy' : 'Handys'}`;
  $('player-count').textContent = online;

  $('bp-first').textContent = s.buzzes.length ? `1. ${s.buzzes[0].name}` : '';
  const list = $('bp-list');
  list.replaceChildren();
  s.buzzes.forEach((b) => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'bz-name';
    name.textContent = b.name;
    const ms = document.createElement('span');
    ms.className = 'bz-ms';
    ms.textContent = fmtMs(b.ms);
    li.append(name, ms);
    list.append(li);
  });
  if (!s.buzzes.length) {
    const li = document.createElement('li');
    li.className = 'bz-empty';
    li.textContent = s.status === 'armed' ? 'Warte auf Buzz…' : 'Noch kein Buzz';
    list.append(li);
  }

  $$('.js-players').forEach((ul) => renderPlayers(ul, s.players, kickPlayer));

  // Banner whenever a new player is first in line; sound only for a fresh first buzz.
  const first = s.buzzes[0];
  const prevFirst = prevState?.buzzes[0];
  if (prevState && first && first.id !== prevFirst?.id && !$('game').hidden) {
    showBanner(first.name);
    if (!prevFirst) sound.buzz();
  }
  prevState = s;
});

let bannerTimer = null;
function showBanner(name) {
  $('buzz-name').textContent = name;
  const el = $('buzz-banner');
  el.hidden = false;
  el.classList.remove('pop');
  void el.offsetWidth; // restart animation
  el.classList.add('pop');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => (el.hidden = true), 2000);
}
$('buzz-banner').addEventListener('click', () => ($('buzz-banner').hidden = true));

// ---------- QR overlay, fullscreen, keys ----------

const toggleQr = (force) => ($('qr-overlay').hidden = !(force ?? $('qr-overlay').hidden));
$('btn-qr').addEventListener('click', () => toggleQr());
$('qr-overlay').addEventListener('click', () => toggleQr(false));

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
}
$('btn-fs').addEventListener('click', toggleFullscreen);
for (const b of [$('btn-back'), $('btn-qr'), $('btn-fs')]) b.addEventListener('mousedown', (e) => e.preventDefault());

const isTyping = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || isTyping(e.target)) return;
  const inGame = !$('game').hidden;
  const k = e.key.toLowerCase();
  if (k === 'f') toggleFullscreen();
  else if (k === 'q' && inGame) toggleQr();
  else if (k === 'b' && inGame && !['turnboard', 'knockout'].includes(document.body.dataset.mode)) buzzer.arm();
  else if (k === 'escape' && !$('qr-overlay').hidden) toggleQr(false);
  else return;
  e.preventDefault();
});

// ---------- Start ----------

await loadDemoList();
renderPrivate();
const hashId = new URLSearchParams(location.hash.slice(1)).get('quiz');
const fromHash = demoQuizzes.find((q) => q.id === hashId);
if (fromHash) startDemo(fromHash);
