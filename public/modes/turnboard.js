// Mode "turnboard": turn-based board with team setup, rules, question timer and phone steals.
// Look and game logic ported from quizzes/private/zwei-boards-build/template.html.
import { COLORS, runSetup, showRules } from './turnboard-setup.js';
import { fitCats } from './turnboard-fit.js';
import { addWish } from '../js/live-board.js';

const SKELETON = `
<div class="tb-game">
  <header class="tb-head">
    <div class="tb-tools"><button class="tb-tool" data-r="reset">Neues Spiel</button><button class="tb-tool" data-r="rules">Regeln</button></div>
    <div class="tb-logo">Party<b>Quiz</b></div>
    <div class="tb-tools right"><span class="tb-turnlbl" data-r="turnlbl"></span><button class="tb-tool tb-mute" data-r="mute" title="Ton an/aus"></button></div>
  </header>
  <nav class="tb-tabs" data-r="tabs"></nav>
  <main class="tb-board" data-r="board"></main>
  <section class="tb-teams" data-r="teams"></section>
</div>
<div class="tb-overlay" data-r="overlay">
  <div class="tb-card">
    <div class="tb-tbar tb-hide" data-r="tbar"></div>
    <div class="tb-top"><span class="tb-pill" data-r="pcat"></span><span class="tb-row"><button class="tb-timer tb-hide" data-r="timer" title="Timer neu starten"></button><span class="tb-pill" data-r="pval"></span></span></div>
    <div class="tb-mid">
      <div class="tb-note" data-r="note"></div>
      <div class="tb-hint" data-r="hint"></div>
      <div class="tb-qtext" data-r="qtext"></div>
      <img class="tb-img" data-r="qimg" alt="">
      <div class="tb-atext tb-hide" data-r="atext"></div>
      <div class="tb-range tb-hide" data-r="range"></div>
      <div class="tb-credit tb-hide" data-r="credit"></div>
    </div>
    <div class="tb-actions">
      <div class="tb-who" data-r="who"></div>
      <div class="tb-row tb-award" data-r="award"></div>
      <div class="tb-row">
        <button class="tbx-btn" data-r="show">Antwort zeigen</button>
        <button class="tbx-btn ghost" data-r="song">Song anzeigen</button>
        <span class="tb-songtext tb-hide" data-r="songtext"></span>
        <button class="tbx-btn ghost" data-r="close">Zurück zum Board</button>
      </div>
    </div>
  </div>
</div>
<div class="tb-layer" data-r="layer"></div>`;

export function mount(root, quiz, ctx) {
  const boards = Array.isArray(quiz.boards) ? quiz.boards : [];
  const timerS = Number(quiz.timer) || 45;
  const wrongShare = typeof quiz.wrong === 'number' ? quiz.wrong : 0.5;
  const fresh = () => ({ teams: [], scores: [], turn: 0, used: {}, finals: {}, board: 0, mute: false });

  let state = fresh();
  const saved = ctx.load();
  if (saved && Array.isArray(saved.teams) && saved.teams.length) state = { ...state, ...saved };
  state.scores = state.teams.map((t, i) => Number(state.scores && state.scores[i]) || 0);
  if (!(state.board >= 0 && state.board < boards.length)) state.board = 0;
  if (!(state.turn >= 0 && state.turn < state.teams.length)) state.turn = 0;

  let cur = null; // open question or final (not persisted)

  const save = () => { ctx.save(state); pushLive(); };
  const round = n => Math.round(n * 100) / 100;
  const color = t => COLORS.find(c => c.key === t.color) || COLORS[0];
  const paint = (e, i) => { const c = color(state.teams[i]); e.style.setProperty('--tc', c.hex); e.style.setProperty('--fg', c.fg || '#fff'); return e; };
  const norm = s => String(s || '').trim().toLowerCase();
  const curQ = () => boards[cur.b].categories[cur.ci].questions[cur.r];
  const syncTeams = () => ctx.setTeams(state.teams.map(t => t.name), state.teams.map(t => color(t).hex));

  // ---- live board for the players (the answer only while it is shown, never the song title) ----
  const wishes = new Map(); // player id -> field id "b-c-r"
  let img = null; // {path, id, data} picture of the open card, ready to send
  let imgWant = null;
  let pushing = false;
  function pushLive() {
    if (pushing) return;
    pushing = true;
    setTimeout(() => { pushing = false; if (wrap.isConnected) ctx.live.set(liveView(), img); }, 0);
  }
  function liveView() {
    const board = boards[state.board];
    if (!state.teams.length || !board || wrap.classList.contains('tb-setup')) return null;
    const cats = board.categories || [], fans = {};
    wishes.forEach((id, player) => (fans[id] ||= []).push(player));
    return {
      board: state.board, boardName: board.name || 'Board ' + (state.board + 1),
      cats: cats.map(c => c.name),
      rows: Array.from({ length: Math.max(0, ...cats.map(c => (c.questions || []).length)) }, (_, r) => cats.map((c, ci) => {
        const q = (c.questions || [])[r], id = `${state.board}-${ci}-${r}`;
        return q ? { value: q.value, used: id in state.used, owner: state.used[id] ?? null } : null;
      })),
      teams: state.teams.map((t, i) => ({ name: t.name, color: color(t).hex, score: state.scores[i] })),
      turn: state.turn, wishes: fans, card: cur && liveCard(),
    };
  }
  function liveCard() {
    const q = cur.final ? boards[cur.b].final : curQ();
    const show = k => (cur.shown ? q[k] : null);
    return {
      cat: R.pcat.textContent, val: R.pval.textContent, note: R.note.textContent, hint: R.hint.textContent, q: R.qtext.textContent,
      a: show('a'), range: show('range'), credit: show('credit'), img: img && img.id,
      timer: R.timer.classList.contains('tb-hide') ? null
        : { left: tInt ? Math.max(0, (tEnd - performance.now()) / 1000) : tLeft, running: !!tInt, total: timerS },
      who: R.who.textContent, answerer: cur.final ? null : cur.answerer,
      final: cur.final ? { phase: cur.phase, set: state.teams.map((t, i) => !!cur.set[i]), wagers: cur.phase ? cur.wagers : null } : null,
    };
  }
  function liveImg(path, src) {
    imgWant = src ? path : null;
    if (img && img.path === imgWant) return;
    img = null;
    if (src) ctx.live.image(src).then(r => { if (cur && imgWant === path) { img = { path, ...r }; pushLive(); } }, e => console.warn('Live-Bild:', e));
  }
  const wishable = id => {
    const [b, ci, r] = String(id).split('-').map(Number);
    return id === `${b}-${ci}-${r}` && b === state.board && !(id in state.used) && !!boards[b].categories[ci]?.questions?.[r];
  };
  ctx.live.onPlayer(m => {
    const i = state.teams.findIndex(t => norm(t.name) === norm(m.name));
    if (i < 0) return;
    if (m.type === 'wish') {
      if (cur || i !== state.turn || !wishable(m.cell)) return;
      if (wishes.get(m.id) === m.cell) wishes.delete(m.id); else wishes.set(m.id, m.cell);
      renderBoard(); pushLive();
    } else if (m.type === 'wager') {
      const v = Number(m.value), w = cur && cur.final && cur.phase === 0 && R.award.children[i];
      if (!w || m.value == null || !Number.isFinite(v)) return;
      const inp = w.querySelector('input');
      inp.value = Math.min(Number(inp.max), Math.max(0, Math.floor(v)));
      inp.classList.add('secret');
      cur.set[i] = true; pushLive();
    }
  });

  // ---- DOM skeleton ----
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('./turnboard.css', import.meta.url).href;
  css.addEventListener('load', () => fitCats(wrap));
  document.head.appendChild(css);
  root.innerHTML = '';
  const wrap = el('div', 'tb');
  wrap.innerHTML = SKELETON;
  root.append(wrap);
  const R = {};
  wrap.querySelectorAll('[data-r]').forEach(n => { R[n.dataset.r] = n; });

  // ---- sound (WebAudio synth, no files) ----
  let AC = null;
  function tone(freq, start, dur, type, vol, freqEnd) {
    if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state === 'suspended') AC.resume();
    const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime + start;
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  const SFX = {
    click: () => tone(900, 0, 0.05, 'triangle', 0.05),
    open: () => { tone(440, 0, 0.12, 'triangle', 0.12); tone(660, 0.08, 0.2, 'triangle', 0.12); },
    plus: () => { tone(1046, 0, 0.5, 'sine', 0.18); tone(1568, 0.05, 0.6, 'sine', 0.09); },
    minus: () => tone(150, 0, 0.35, 'sawtooth', 0.1, 100),
    reveal: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.06, 0.22, 'sine', 0.12)),
    finale: () => [[523, 0, .14], [659, .14, .14], [784, .28, .14], [1046, .42, .7]].forEach(([f, s, d]) => { tone(f, s, d, 'square', 0.05); tone(f / 2, s, d, 'triangle', 0.08); }),
  };
  function sfx(n) { if (state.mute) return; try { SFX[n](); } catch (e) { /* no audio */ } }
  document.addEventListener('click', e => {
    const b = wrap.isConnected && e.target.closest && e.target.closest('button');
    if (b && wrap.contains(b) && b !== R.timer) sfx('click');
  }, true);
  // Buttons never take focus, so Space/Enter always reach the key handler.
  wrap.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });

  // ---- question timer (silent, not persisted) ----
  let tEnd = 0, tInt = null, tLeft = 0; // tLeft = seconds left when stopped
  function timerTick() {
    if (!wrap.isConnected) { clearInterval(tInt); tInt = null; return; }
    const rem = tLeft = Math.max(0, (tEnd - performance.now()) / 1000);
    R.timer.textContent = Math.ceil(rem) + ' s';
    R.tbar.style.width = (rem / timerS * 100) + '%';
    const out = rem <= 0;
    R.timer.classList.toggle('out', out); R.tbar.classList.toggle('out', out);
    if (out) { clearInterval(tInt); tInt = null; }
  }
  function startTimer() {
    clearInterval(tInt); tEnd = performance.now() + timerS * 1000;
    R.timer.classList.remove('tb-hide'); R.tbar.classList.remove('tb-hide');
    tInt = setInterval(timerTick, 100); timerTick(); pushLive();
  }
  function stopTimer() { if (tInt) { timerTick(); clearInterval(tInt); tInt = null; pushLive(); } }
  function clearTimer() { clearInterval(tInt); tInt = null; R.timer.classList.add('tb-hide'); R.tbar.classList.add('tb-hide'); }
  R.timer.onclick = startTimer;

  // ---- setup and rules (screens from turnboard-setup.js, shown in the layer) ----
  async function setupFlow(prevTeams) {
    wrap.classList.add('tb-setup');
    wishes.clear(); pushLive();
    ctx.setTeams([]); // players wait until the teams are set up
    const teams = await runSetup(R.layer, { defaults: quiz.teams || [], saved: prevTeams });
    if (!wrap.isConnected) return;
    const mute = state.mute;
    state = fresh();
    state.mute = mute;
    state.teams = teams.map(t => ({ name: t.name, color: t.color }));
    state.scores = teams.map(() => 0);
    save();
    syncTeams();
    await showRules(R.layer, { rules: quiz.rules, timer: timerS });
    wrap.classList.remove('tb-setup');
    renderAll(); pushLive();
  }

  // ---- board ----
  function renderTabs() {
    R.tabs.innerHTML = '';
    boards.forEach((bd, b) => {
      const t = btn(bd.name || 'Board ' + (b + 1), 'tb-tab' + (b === state.board ? ' active' : ''), () => { state.board = b; wishes.clear(); save(); renderTabs(); renderBoard(); });
      R.tabs.append(t);
    });
    if (boards[state.board] && boards[state.board].final) {
      const f = btn('Finale', 'tb-tab final', openFinal);
      f.disabled = !!state.finals[state.board];
      R.tabs.append(f);
    }
  }

  function renderBoard() {
    R.board.innerHTML = '';
    const board = boards[state.board];
    if (!board) return;
    const cats = board.categories || [];
    const rows = Math.max(0, ...cats.map(c => (c.questions || []).length));
    R.board.style.gridTemplateColumns = `repeat(${cats.length}, minmax(0, 1fr))`;
    R.board.style.gridTemplateRows = `minmax(0, .8fr) repeat(${rows}, minmax(0, 1fr))`;
    cats.forEach(c => { const d = el('div', 'tb-cat'); d.append(el('span', '', c.name)); R.board.append(d); });
    for (let r = 0; r < rows; r++) cats.forEach((c, ci) => {
      const q = (c.questions || [])[r];
      if (!q) { R.board.append(el('div')); return; }
      const id = `${state.board}-${ci}-${r}`, used = id in state.used;
      const cell = btn('', 'tb-cell' + (used ? ' used' : ''), () => openQ(ci, r));
      cell.append(el('span', 'tb-val', String(q.value)));
      cell.disabled = used;
      const owner = state.used[id];
      if (used && owner != null && state.teams[owner]) { cell.classList.add('won'); cell.style.borderColor = color(state.teams[owner]).hex; }
      const fans = [...wishes.values()].filter(w => w === id).length;
      if (fans) addWish(cell, fans, color(state.teams[state.turn]).hex);
      R.board.append(cell);
    });
    fitCats(wrap);
  }

  function renderTurn() {
    const t = state.teams[state.turn];
    R.turnlbl.textContent = t ? 'Am Zug: ' + t.name : '';
    if (t) paint(R.turnlbl, state.turn);
  }

  function renderTeams() {
    R.teams.innerHTML = '';
    state.teams.forEach((team, i) => {
      const d = paint(el('div', 'tb-team' + (i === state.turn ? ' active' : '')), i);
      const z = btn('am Zug', 'tb-turn', () => { state.turn = i; wishes.clear(); save(); renderTeams(); renderBoard(); });
      z.title = 'Dieses Team ist am Zug';
      const n = el('input', 'tb-name');
      n.value = team.name;
      n.oninput = () => { team.name = n.value; save(); renderTurn(); };
      n.onchange = () => { team.name = n.value.trim() || 'Team ' + (i + 1); n.value = team.name; save(); renderTurn(); syncTeams(); };
      const s = el('input', 'tb-score');
      s.type = 'number';
      s.value = state.scores[i];
      s.oninput = () => { state.scores[i] = Number(s.value) || 0; save(); };
      d.append(z, n, s);
      R.teams.append(d);
    });
    renderTurn();
  }

  function renderMute() { R.mute.textContent = state.mute ? '🔇' : '🔊'; }
  function renderAll() { renderTabs(); renderBoard(); renderTeams(); renderMute(); }

  // ---- question card ----
  function setText(node, text) { node.textContent = text || ''; node.classList.toggle('tb-hide', !text); }
  function setImg(path) {
    const src = path ? ctx.asset(path) : null;
    R.qimg.classList.toggle('tb-hide', !src);
    if (src) R.qimg.src = src; else R.qimg.removeAttribute('src');
    liveImg(path, src);
  }

  function prepCard(cat, val) {
    R.pcat.textContent = cat; R.pval.textContent = val;
    [R.note, R.hint, R.qtext, R.atext, R.range, R.credit, R.songtext, R.who].forEach(n => setText(n));
    setImg(null);
    R.award.innerHTML = ''; R.show.textContent = 'Antwort zeigen';
    clearTimer();
    R.song.classList.add('tb-hide'); R.song.textContent = 'Song anzeigen';
    R.overlay.classList.add('open');
  }

  const remaining = () => state.teams.map((t, i) => i).filter(i => !cur.out.includes(i));

  function renderAward() {
    pushLive();
    const v = Number(curQ().value) || 0, pen = round(v * wrongShare);
    R.who.classList.remove('on');
    if (cur.answerer != null) {
      setText(R.who, 'Antwortet: ' + state.teams[cur.answerer].name);
      paint(R.who, cur.answerer).classList.add('on');
    } else if (cur.revealed) setText(R.who);
    else if (!remaining().length) setText(R.who, 'Keiner mehr dran');
    else setText(R.who, 'Klauen! Buzzern dürfen: ' + remaining().map(i => state.teams[i].name).join(', '));
    R.award.innerHTML = '';
    state.teams.forEach((team, i) => {
      const hl = i === cur.answerer ? ' cur' : '';
      const ok = paint(btn('✓ ' + team.name + ' +' + v, 'tbx-btn ok' + hl, () => right(i)), i);
      const no = paint(btn('✗ ' + team.name + ' −' + pen, 'tbx-btn no' + hl, () => wrong(i)), i);
      ok.disabled = no.disabled = cur.out.includes(i);
      R.award.append(ok, no);
    });
  }

  function openQ(ci, r) {
    const b = state.board, id = `${b}-${ci}-${r}`;
    if (id in state.used) return;
    const c = boards[b].categories[ci], q = c.questions[r];
    cur = { b, ci, r, id, out: [], answerer: state.turn, stealing: false, shown: false, revealed: false };
    wishes.clear();
    prepCard(c.name, q.value);
    setText(R.note, c.note); setText(R.hint, q.hint); setText(R.qtext, q.q); setImg(q.qImg);
    ctx.buzzer.lock();
    startTimer();
    R.song.classList.toggle('tb-hide', !q.song);
    renderAward();
    state.used[id] = null; save(); renderBoard();
    sfx('open');
  }

  function right(i) {
    state.scores[i] = round(state.scores[i] + (Number(curQ().value) || 0));
    state.used[cur.id] = i;
    save(); sfx('plus'); closeQ();
  }

  function wrong(i) {
    state.scores[i] = round(state.scores[i] - (Number(curQ().value) || 0) * wrongShare);
    if (!cur.out.includes(i)) cur.out.push(i);
    if (cur.answerer === i) cur.answerer = null;
    save(); sfx('minus'); renderTeams();
    if (!cur.revealed && cur.answerer == null) {
      stopTimer(); // frozen until a steal buzz restarts it
      const names = remaining().map(k => state.teams[k].name);
      cur.stealing = names.length > 0;
      if (names.length) ctx.buzzer.arm({ eligible: names }); else ctx.buzzer.lock();
    }
    renderAward();
  }

  // First buzz of a steal makes that team the current answerer; unknown or out names are skipped.
  function onBuzz(s) {
    // Wishes of players who left or changed the team no longer count.
    const gone = [...wishes.keys()].filter(id => !s.players.some(p => p.id === id && p.connected && norm(p.name) === norm(state.teams[state.turn].name)));
    if (gone.length) { gone.forEach(id => wishes.delete(id)); renderBoard(); pushLive(); }
    if (!cur || cur.final || !cur.stealing || cur.revealed) return;
    if (!s || s.status !== 'taken' || !s.buzzes || !s.buzzes.length) return;
    const i = state.teams.findIndex(t => norm(t.name) === norm(s.buzzes[0].name));
    if (i < 0 || cur.out.includes(i)) { setTimeout(() => { if (cur && cur.stealing) ctx.buzzer.next(); }, 0); return; }
    cur.stealing = false;
    cur.answerer = i;
    startTimer();
    renderAward();
  }

  function openFinal() {
    const b = state.board, f = boards[b].final;
    if (state.finals[b] || !f) return;
    cur = { b, final: true, phase: 0, wagers: [], set: [], shown: false, revealed: false };
    wishes.clear();
    prepCard('Finale', boards[b].name || 'Board ' + (b + 1));
    ctx.buzzer.lock();
    setText(R.note, 'Jedes Team setzt einen Einsatz von 0 bis zum eigenen Punktestand.');
    setText(R.qtext, 'Kategorie: ' + (f.category || ''));
    R.show.textContent = 'Frage zeigen';
    state.teams.forEach((team, i) => {
      const w = paint(el('div', 'tb-wager'), i);
      w.append(el('span', '', team.name));
      const inp = el('input');
      inp.type = 'number'; inp.min = 0; inp.max = Math.max(0, state.scores[i]); inp.value = 0;
      inp.oninput = () => { inp.classList.remove('secret'); cur.set[i] = true; pushLive(); };
      w.append(inp);
      R.award.append(w);
    });
    pushLive();
    sfx('open');
  }

  function finalQuestion() {
    const f = boards[cur.b].final;
    cur.phase = 1;
    state.finals[cur.b] = true; save(); renderTabs();
    [...R.award.children].forEach((w, i) => {
      const inp = w.querySelector('input'), max = Math.max(0, state.scores[i]);
      const v = Math.min(max, Math.max(0, Math.floor(Number(inp.value) || 0)));
      inp.value = v; inp.disabled = true; inp.classList.remove('secret'); cur.wagers[i] = v;
    });
    setText(R.note); setText(R.qtext, f.q); setImg(f.qImg);
    R.show.textContent = 'Antwort zeigen';
    startTimer();
    sfx('open');
  }

  function finalScoring() {
    [...R.award.children].forEach((w, i) => {
      const v = cur.wagers[i], row = el('div', 'tb-row');
      const ok = paint(btn('✓ +' + v, 'tbx-btn ok', () => done(v, 'plus')), i);
      const no = paint(btn('✗ −' + v, 'tbx-btn no', () => done(-v, 'minus')), i);
      const done = (d, s) => { state.scores[i] = round(state.scores[i] + d); save(); sfx(s); renderTeams(); ok.disabled = no.disabled = true; };
      row.append(ok, no);
      w.append(row);
    });
  }

  function toggleAnswer() {
    if (!cur) return;
    if (cur.final && cur.phase === 0) return finalQuestion();
    const q = cur.final ? boards[cur.b].final : curQ();
    cur.shown = !cur.shown;
    if (cur.shown && !cur.revealed) {
      cur.revealed = true;
      stopTimer();
      if (!cur.final) { cur.stealing = false; ctx.buzzer.lock(); renderAward(); }
    }
    setText(R.atext, cur.shown ? q.a : ''); setText(R.range, cur.shown ? q.range : ''); setText(R.credit, cur.shown ? q.credit : '');
    setImg(cur.shown && q.aImg ? q.aImg : q.qImg);
    R.show.textContent = cur.shown ? 'Antwort verstecken' : 'Antwort zeigen';
    pushLive();
    if (!cur.shown) return;
    if (cur.final && !cur.scored) { cur.scored = true; finalScoring(); sfx('finale'); } else sfx('reveal');
  }

  function closeQ() {
    if (!cur) return;
    clearTimer();
    const wasField = !cur.final;
    cur = null;
    R.overlay.classList.remove('open');
    ctx.buzzer.lock();
    if (wasField && state.teams.length) { state.turn = (state.turn + 1) % state.teams.length; save(); }
    renderAll(); pushLive();
  }

  R.show.onclick = toggleAnswer;
  R.close.onclick = closeQ;
  R.song.onclick = () => {
    if (!cur || cur.final) return;
    const on = R.songtext.classList.contains('tb-hide');
    setText(R.songtext, on ? curQ().song : '');
    R.song.textContent = on ? 'Song verstecken' : 'Song anzeigen';
  };
  R.reset.onclick = () => {
    if (!confirm('Neues Spiel starten? Punkte, gespielte Felder und Finals werden zurückgesetzt.')) return;
    const prev = state.teams;
    cur = null; clearTimer(); R.overlay.classList.remove('open');
    ctx.buzzer.lock();
    ctx.save(null);
    setupFlow(prev);
  };
  R.rules.onclick = () => { showRules(R.layer, { rules: quiz.rules, timer: timerS }); };
  R.mute.onclick = () => { state.mute = !state.mute; save(); renderMute(); };

  // ---- keys: Space/Enter = show answer (final: next step), Escape = back to the board ----
  function onKey(e) {
    if (!wrap.isConnected) { document.removeEventListener('keydown', onKey); return; }
    if (!cur || R.layer.childElementCount || e.ctrlKey || e.altKey || e.metaKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.key === 'Escape') closeQ();
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggleAnswer(); }
  }
  document.addEventListener('keydown', onKey);
  new ResizeObserver(() => fitCats(wrap)).observe(wrap);
  ctx.buzzer.onState(onBuzz);

  if (state.teams.length) { syncTeams(); renderAll(); pushLive(); }
  else setupFlow(null);
}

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
