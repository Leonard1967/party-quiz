// Mode "knockout" (Wackelkandidat): questions in turn, then everybody votes in secret who loses a life.
// The last two play a final without votes. Players vote on their own device; the host can enter votes too.
import { COLORS, runSetup, showRules } from './turnboard-setup.js';

const FINAL_QUESTIONS = 5;

const SKELETON = `
<header class="ko-head">
  <div class="ko-tools"><button class="ko-btn small" data-r="reset">Neues Spiel</button><button class="ko-btn small" data-r="rules">Regeln</button><button class="ko-btn small" data-r="undo">Rückgängig</button></div>
  <div class="ko-logo">Party<b>Quiz</b></div>
  <div class="ko-tools right"><span class="ko-round" data-r="round"></span></div>
</header>
<main class="ko-stage" data-r="stage"></main>
<section class="ko-players" data-r="players"></section>
<div class="ko-layer" data-r="layer"></div>`;

export function mount(root, quiz, ctx) {
  const pools = { main: quiz.questions || [], final: quiz.final && quiz.final.length ? quiz.final : quiz.questions || [] };
  // phase: ask | vote | reveal | tie | final | end
  const hasLevels = pools.main.some(x => x.hard);
  const fresh = () => ({ players: [], lives: quiz.lives || 2, per: quiz.perRound || 2, phase: 'ask', round: 0, queue: [], qi: 0, starter: -1, q: null, shown: false, votes: {}, deck: { main: { left: [], seen: [] }, final: { left: [], seen: [] } }, winner: null });
  const saved = ctx.load();
  let S = saved && saved.deck && Array.isArray(saved.players) && saved.players.length ? { ...fresh(), ...saved } : fresh();
  let undo = []; // earlier states as JSON, not persisted
  let buzz = null;

  // ---- DOM ----
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('./knockout.css', import.meta.url).href;
  document.head.appendChild(css);
  root.innerHTML = '';
  const wrap = el('div', 'ko');
  wrap.innerHTML = SKELETON;
  root.append(wrap);
  const R = {};
  wrap.querySelectorAll('[data-r]').forEach(n => { R[n.dataset.r] = n; });
  wrap.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); }); // keys stay with the game

  // ---- state helpers ----
  const color = p => (COLORS.find(c => c.key === p.color) || COLORS[0]);
  const alive = () => S.players.map((p, i) => i).filter(i => S.players[i].lives > 0);
  const names = list => list.map(i => S.players[i].name).join(', ');
  const score = i => S.players[i].marks.filter(Boolean).length;
  const current = () => S.queue[S.qi];
  const act = fn => { undo.push(JSON.stringify(S)); undo = undo.slice(-30); fn(); commit(); };
  function commit() { ctx.save(S); render(); pushLive(); }

  // Every question comes once before any repeats, also across games and after the quiz file was changed.
  // hard: true/false = only questions of that level, null = any.
  function draw(pool, hard = null) {
    const list = pools[pool], d = S.deck[pool], has = t => list.some(x => x.q === t);
    d.left = d.left.filter(has);
    const added = list.map(x => x.q).filter(t => !d.left.includes(t) && !d.seen.includes(t));
    if (added.length) d.left = shuffle([...d.left, ...added]);
    const level = list.filter(x => hard === null || !!x.hard === hard).map(x => x.q);
    const fits = level.length ? level : list.map(x => x.q);
    if (!d.left.some(t => fits.includes(t))) { d.left = shuffle([...d.left, ...fits]); d.seen = d.seen.filter(t => !fits.includes(t)); }
    const t = d.left.findLast(x => fits.includes(x));
    d.left = d.left.filter(x => x !== t);
    d.seen.push(t);
    S.q = { pool, ...list.find(x => x.q === t) };
    S.shown = false;
  }
  // Easy and hard take turns: per lap, or per round if everybody gets only one question.
  const drawTurn = () => draw('main', (S.per === 1 ? S.round - 1 : Math.floor(S.qi / alive().length)) % 2 === 1);
  const question = () => S.q || { q: '', a: '' };

  function startRound() {
    const a = alive();
    S.votes = {};
    S.players.forEach(p => { p.marks = []; });
    if (a.length <= 2) {
      S.phase = 'final';
      S.queue = Array.from({ length: FINAL_QUESTIONS }, () => a).flat();
      S.qi = 0;
      return draw('final');
    }
    S.phase = 'ask';
    S.round++;
    // another player starts each round
    S.starter = a.find(i => i > S.starter) ?? a[0];
    const k = a.indexOf(S.starter), turn = [...a.slice(k), ...a.slice(0, k)];
    S.queue = Array.from({ length: S.per }, () => turn).flat();
    S.qi = 0;
    drawTurn();
  }

  function answer(ok) {
    S.players[current()].marks.push(ok);
    S.qi++;
    if (S.qi < S.queue.length) return S.phase === 'ask' ? drawTurn() : draw('final');
    if (S.phase === 'ask') { S.phase = 'vote'; S.q = null; return; }
    const [a, b] = alive();
    if (score(a) === score(b)) { S.queue = [...S.queue, a, b]; return draw('final'); } // sudden death: one more each
    S.phase = 'end'; S.winner = score(a) > score(b) ? a : b; S.q = null;
  }

  function tally() {
    const t = {};
    Object.values(S.votes).forEach(v => { t[v] = (t[v] || 0) + 1; });
    const max = Math.max(0, ...Object.values(t));
    return { count: t, top: Object.keys(t).map(Number).filter(i => t[i] === max) };
  }

  function loseLife(i) {
    S.players[i].lives--;
    startRound();
  }

  function tie() {
    S.phase = 'tie';
    draw('main');
    ctx.buzzer.arm({ eligible: tally().top.map(i => S.players[i].name) });
  }

  const vote = (voter, target) => {
    if (S.phase !== 'vote' || voter === target || !(S.players[voter]?.lives > 0)) return;
    if (target == null) delete S.votes[voter];
    else if (S.players[target]?.lives > 0) S.votes[voter] = target;
    commit();
  };

  // ---- players' devices ----
  ctx.live.onPlayer(m => {
    if (m.type !== 'vote') return;
    const find = n => S.players.findIndex(p => p.name === n);
    const voter = find(m.name), target = find(m.value);
    if (voter >= 0 && target >= 0) vote(voter, target);
  });

  function pushLive() {
    if (!S.players.length || wrap.classList.contains('setup')) return ctx.live.set(null);
    const a = alive(), who = S.players[current()];
    const text = {
      ask: who && ['Frage an ' + who.name, ''], final: who && ['Finale: Frage an ' + who.name, ''], vote: ['Abstimmung', ''], reveal: ['Das Ergebnis steht auf dem Bildschirm', ''],
      tie: ['Stichfrage', 'Für ' + names(tally().top)], end: S.winner != null && [S.players[S.winner].name + ' gewinnt!', ''],
    }[S.phase] || ['', ''];
    ctx.live.set({
      kind: 'knockout', text: text[0], sub: text[1], asked: ['ask', 'final'].includes(S.phase) && who ? who.name : null,
      players: S.players.map(p => ({ name: p.name, color: color(p).hex, lives: p.lives })),
      vote: S.phase === 'vote' ? { options: a.map(i => S.players[i].name), voted: Object.keys(S.votes).map(i => S.players[i].name) } : null,
    });
  }

  // ---- rendering ----
  function render() {
    R.round.textContent = { ask: 'Runde ' + S.round, vote: 'Runde ' + S.round, reveal: 'Runde ' + S.round, tie: 'Stichfrage', final: 'Finale', end: '' }[S.phase];
    R.undo.disabled = !undo.length;
    if (S.phase !== 'tie') ctx.buzzer.lock();
    R.players.replaceChildren(...S.players.map((p, i) => {
      const d = paint(el('div', 'ko-player' + (p.lives > 0 ? '' : ' out') + (['ask', 'final'].includes(S.phase) && i === current() ? ' active' : '')), p);
      d.append(el('div', 'ko-name', p.name), el('div', 'ko-lives', p.lives > 0 ? '♥'.repeat(p.lives) + '♡'.repeat(Math.max(0, S.lives - p.lives)) : 'raus'), marks(p));
      return d;
    }));
    R.stage.replaceChildren(...({ ask: renderAsk, final: renderAsk, vote: renderVote, reveal: renderReveal, tie: renderTie, end: renderEnd }[S.phase])());
  }

  const marks = p => { const m = el('div', 'ko-marks'); p.marks.forEach(ok => m.append(el('span', ok ? 'ok' : 'no', ok ? '✓' : '✗'))); return m; };
  const showBtn = () => btn(S.shown ? 'Antwort verstecken' : 'Antwort zeigen', 'ko-btn', () => { S.shown = !S.shown; commit(); });
  const answerBox = () => el('div', 'ko-answer' + (S.shown ? '' : ' hidden'), question().a);

  function renderAsk() {
    const p = S.players[current()];
    return [
      paint(el('div', 'ko-for', 'Frage an ' + p.name), p), el('div', 'ko-q', question().q), answerBox(),
      row(btn('✓ Richtig', 'ko-btn ok', () => act(() => answer(true))), btn('✗ Falsch', 'ko-btn red', () => act(() => answer(false)))),
      row(showBtn(), btn('Andere Frage', 'ko-btn', () => act(() => (S.phase === 'ask' ? drawTurn() : draw('final'))))),
    ];
  }

  function renderVote() {
    const a = alive(), done = a.filter(i => i in S.votes).length;
    const cards = el('div', 'ko-voters');
    a.forEach(i => {
      const p = S.players[i], c = paint(el('label', 'ko-voter'), p), sel = el('select', i in S.votes ? 'secret' : '');
      sel.append(new Option('…', ''), ...a.filter(j => j !== i).map(j => new Option(S.players[j].name, j)));
      sel.value = i in S.votes ? S.votes[i] : '';
      sel.onchange = () => vote(i, sel.value === '' ? null : Number(sel.value));
      c.append(el('span', 'ko-name', p.name), marks(p), sel, el('span', 'ko-state', i in S.votes ? 'hat gewählt' : 'wählt noch'));
      cards.append(c);
    });
    const go = btn('Auflösen', 'ko-btn red', () => act(() => { S.phase = 'reveal'; }));
    go.disabled = !done;
    return [el('div', 'ko-q', 'Wer soll ein Leben verlieren?'), el('div', 'ko-sub', `Geheim auf dem eigenen Gerät abstimmen. ${done} von ${a.length} haben gewählt.`), cards, row(go)];
  }

  function tallyRows() {
    const { count, top } = tally(), box = el('div', 'ko-tally');
    Object.keys(count).map(Number).sort((x, y) => count[y] - count[x]).forEach(i => {
      const r = paint(el('div', 'ko-bar' + (top.includes(i) ? ' top' : '')), S.players[i]);
      const from = Object.keys(S.votes).filter(v => S.votes[v] === i).map(Number);
      r.append(el('span', 'ko-name', S.players[i].name), el('span', 'ko-count', String(count[i])), el('span', 'ko-from', 'von ' + names(from)));
      box.append(r);
    });
    return box;
  }

  function renderReveal() {
    const { top } = tally();
    if (top.length === 1) {
      const p = S.players[top[0]];
      return [tallyRows(), el('div', 'ko-q', p.name + (p.lives > 1 ? ' verliert ein Leben' : ' ist raus')), row(btn('Weiter', 'ko-btn red', () => act(() => loseLife(top[0]))))];
    }
    return [tallyRows(), el('div', 'ko-q', 'Gleichstand: ' + names(top)), row(btn('Stichfrage', 'ko-btn red', () => act(tie)))];
  }

  function renderTie() {
    const { top } = tally(), first = buzz && buzz.status === 'taken' && buzz.buzzes[0];
    return [
      el('div', 'ko-sub', first ? first.name + ' hat zuerst gebuzzert' : 'Es buzzern: ' + names(top) + '. Wer die Frage verliert, verliert ein Leben.'),
      el('div', 'ko-q', question().q), answerBox(),
      row(...top.map(i => paint(btn(S.players[i].name + ' verliert ein Leben', 'ko-btn who', () => act(() => loseLife(i))), S.players[i]))),
      row(showBtn(), btn('Neue Stichfrage', 'ko-btn', () => act(tie))),
    ];
  }

  function renderEnd() {
    const p = S.players[S.winner];
    return [el('div', 'ko-sub', 'Nicht der Wackelkandidat, sondern'), paint(el('div', 'ko-winner', p.name), p), el('div', 'ko-q', 'gewinnt!')];
  }

  // ---- setup ----
  async function setup(prev) {
    wrap.classList.add('setup');
    ctx.setTeams([]);
    const cfg = { lives: S.lives, per: S.per };
    ctx.live.set(null);
    const players = await runSetup(R.layer, {
      defaults: [], saved: prev, min: 3, max: 7, title: 'Wer spielt mit?', unit: 'Spieler',
      extras: [
        { label: 'Leben:', values: [1, 2, 3], value: cfg.lives, set: v => { cfg.lives = v; } },
        { label: 'Fragen pro Runde:', values: [1, 2, 3], value: cfg.per, set: v => { cfg.per = v; } },
      ],
    });
    if (!wrap.isConnected) return;
    const deck = S.deck; // keep going through the unused questions
    S = { ...fresh(), ...cfg, deck };
    S.players = players.map(p => ({ ...p, lives: cfg.lives, marks: [] }));
    S.players.forEach((p, i) => { while (S.players.findIndex(x => x.name === p.name) < i) p.name = p.name.slice(0, 27) + ' ' + (i + 1); }); // votes go by name
    undo = [];
    startRound();
    ctx.save(S);
    syncPlayers();
    await rules();
    wrap.classList.remove('setup');
    commit();
  }
  const syncPlayers = () => ctx.setTeams(S.players.map(p => p.name), S.players.map(p => color(p).hex));
  const rules = () => showRules(R.layer, { rules: [
    `Jeder hat **${S.lives} Leben**.`,
    `Pro Runde bekommt jeder **${S.per} ${S.per === 1 ? 'Frage' : 'Fragen'}**, immer reihum${hasLevels ? (S.per === 1 ? ': abwechselnd eine leichte und eine schwere Runde' : S.per === 2 ? ': erst eine leichte, dann eine schwere' : ': leicht und schwer im Wechsel') : ''}.`,
    'Danach stimmen alle, die noch dabei sind, **geheim** ab: Wer war der Wackelkandidat?',
    'Wer die meisten Stimmen bekommt, **verliert ein Leben**. Ihr dürft auch taktisch wählen.',
    '**Gleichstand:** Eine Stichfrage mit Buzzer entscheidet.',
    `**Finale:** Die letzten zwei bekommen je ${FINAL_QUESTIONS} Fragen. Wer mehr weiß, gewinnt. Bei Gleichstand geht es weiter, bis jemand vorn liegt.`,
  ] });

  R.reset.onclick = () => { if (confirm('Neues Spiel starten? Leben und Runden werden zurückgesetzt.')) { ctx.buzzer.lock(); setup(S.players); } };
  R.rules.onclick = rules;
  R.undo.onclick = () => {
    if (!undo.length) return;
    S = JSON.parse(undo.pop());
    if (S.phase === 'tie') ctx.buzzer.arm({ eligible: tally().top.map(i => S.players[i].name) });
    commit();
  };
  ctx.buzzer.onState(s => {
    buzz = s;
    if (S.phase === 'tie' && S.players.length && !wrap.classList.contains('setup')) render();
  });

  if (S.players.length) {
    syncPlayers();
    if (S.phase === 'tie') ctx.buzzer.arm({ eligible: tally().top.map(i => S.players[i].name) });
    commit();
  } else setup(null);

  function paint(e, p) { const c = color(p); e.style.setProperty('--tc', c.hex); e.style.setProperty('--fg', c.fg); return e; }
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function row(...items) { const r = el('div', 'ko-row'); r.append(...items); return r; }

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function btn(label, cls, onClick) {
  const b = el('button', cls, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}
