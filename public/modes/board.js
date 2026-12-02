// Mode "board": Jeopardy / Quizduell game board with team scores, buzzer hook-up and Final Jeopardy.

const MAX_TEAMS = 6;
const FINAL_STEPS = ['cat', 'wager', 'q', 'a'];

export function mount(root, quiz, ctx) {
  const theme = quiz.theme === 'quizduell' ? 'quizduell' : 'jeopardy';
  const boards = Array.isArray(quiz.boards) ? quiz.boards : [];
  const prefix = quiz.valuePrefix || '';
  const wrongShare = typeof quiz.wrong === 'number' ? quiz.wrong : 1;
  const finalQ = quiz.final || null;
  const finalLabel = theme === 'jeopardy' ? 'Final Jeopardy' : 'Finale';

  const freshFinal = () => ({ step: 'cat', wagers: [], done: [] });
  const defaultTeams = (quiz.teams && quiz.teams.length ? quiz.teams : ['Team 1', 'Team 2']).slice(0, MAX_TEAMS);
  let state = { used: {}, teams: defaultTeams.map(name => ({ name: String(name), score: 0 })), tab: 0, final: freshFinal() };
  const saved = ctx.load();
  if (saved && Array.isArray(saved.teams) && saved.teams.length) {
    state = { ...state, ...saved };
    if (!state.used || typeof state.used !== 'object') state.used = {};
    if (!state.final || !FINAL_STEPS.includes(state.final.step)) state.final = freshFinal();
  }
  if (!(state.tab === 'final' ? finalQ : state.tab >= 0 && state.tab < boards.length)) state.tab = 0;

  let open = null; // {b, c, r, shown, wrongDone} while a question is shown (not persisted)
  let buzz = null; // last buzzer state from the server
  let lastBoard = typeof state.tab === 'number' ? state.tab : 0;

  const save = () => ctx.save(state);
  const names = () => state.teams.map(t => t.name);
  const round = n => Math.round(n * 100) / 100;
  const money = n => (n < 0 ? '−' : '') + prefix + Math.abs(round(n));
  const key = (b, c, r) => `${b}-${c}-${r}`;
  const curQ = () => boards[open.b].categories[open.c].questions[open.r];
  const wager = i => Math.abs(Number(state.final.wagers[i]) || 0);

  // ---- DOM skeleton ----
  ensureCss(() => scheduleFit());
  root.innerHTML = '';
  const wrap = el('div', `pq-board theme-${theme}`);
  const bd = el('div', 'bd');
  const head = el('header', 'bd-head');
  const tabs = el('nav', 'bd-tabs');
  const logoBox = el('div', 'bd-logo-box');
  if (theme === 'quizduell' && quiz.logo) {
    const img = el('img', 'bd-logo');
    img.src = ctx.asset(quiz.logo);
    img.alt = quiz.title || '';
    logoBox.append(img);
  }
  const tools = el('div', 'bd-tools');
  const addBtn = btn('+ Team', 'bd-btn', addTeam);
  const remBtn = btn('− Team', 'bd-btn', removeTeam);
  tools.append(addBtn, remBtn, btn('Neues Spiel', 'bd-btn', newGame));
  head.append(tabs, logoBox, tools);
  const main = el('main', 'bd-main');
  const teamsBar = el('section', 'bd-teams');
  bd.append(head, main, teamsBar);
  wrap.append(bd);
  root.append(wrap);

  // ---- rendering ----
  function render() {
    renderTabs();
    renderMain();
    renderTeams();
    scheduleFit();
  }

  function renderTabs() {
    tabs.innerHTML = '';
    if (boards.length < 2 && !finalQ) return;
    boards.forEach((b, i) =>
      tabs.append(btn(b.name || `Board ${i + 1}`, 'bd-tab' + (state.tab === i ? ' active' : ''), () => switchTab(i))));
    if (finalQ) tabs.append(btn(finalLabel, 'bd-tab' + (state.tab === 'final' ? ' active' : ''), () => switchTab('final')));
  }

  function renderMain() {
    main.innerHTML = '';
    if (state.tab === 'final') main.append(finalView());
    else if (open) main.append(questionView());
    else main.append(boardView());
    updateBuzz();
  }

  function boardView() {
    const board = boards[state.tab];
    if (!board) return el('div', 'bd-empty', 'Keine Fragen in diesem Quiz.');
    const cats = board.categories || [];
    const rows = Math.max(0, ...cats.map(c => (c.questions || []).length));
    const grid = el('div', 'bd-grid');
    grid.style.setProperty('--cols', cats.length);
    grid.style.gridTemplateColumns = `repeat(${cats.length}, minmax(0, 1fr))`;
    grid.style.gridTemplateRows = `minmax(0, ${theme === 'quizduell' ? '.8fr' : '1.15fr'}) repeat(${rows}, minmax(0, 1fr))`;
    cats.forEach(c => grid.append(fitBox('bd-cat', c.name, 4.2, 1.2)));
    for (let r = 0; r < rows; r++) {
      cats.forEach((c, ci) => {
        const q = (c.questions || [])[r];
        if (!q) { grid.append(el('div', 'bd-cell empty')); return; }
        const used = state.used[key(state.tab, ci, r)];
        grid.append(btn(prefix + q.value, 'bd-cell' + (used ? ' used' : ''), () => openQuestion(state.tab, ci, r)));
      });
    }
    return grid;
  }

  function questionView() {
    const cat = boards[open.b].categories[open.c];
    const q = curQ();
    const view = el('div', 'bd-q');
    const top = el('div', 'bd-q-top');
    top.append(el('span', 'bd-pill bd-q-cat', cat.name), el('span', 'bd-pill bd-buzz is-hidden'),
      el('span', 'bd-pill bd-q-val', prefix + q.value));
    const actions = el('div', 'bd-q-actions');
    if (!open.shown) actions.append(btn('Antwort zeigen', 'bd-btn primary', showAnswer));
    actions.append(btn('Zurück zum Board', 'bd-btn', backToBoard));
    view.append(top, qaBody(q, open.shown), actions);
    return view;
  }

  // Question text, image (answer image replaces the question image) and, once shown, the answer.
  function qaBody(q, shown) {
    const body = el('div', 'bd-q-body' + (shown ? ' shown' : ''));
    body.append(fitBox('bd-q-text', q.q, textMax(q.q), 2.2));
    const img = shown && q.aImg ? q.aImg : q.qImg;
    if (img) {
      body.classList.add('has-img');
      const box = el('div', 'bd-q-img');
      const im = el('img');
      im.src = ctx.asset(img);
      im.alt = '';
      box.append(im);
      body.append(box);
    }
    if (shown) body.append(fitBox('bd-q-ans', q.a, textMax(q.a), 2.2));
    return body;
  }

  function finalView() {
    const f = state.final;
    const view = el('div', 'bd-q bd-final');
    const actions = el('div', 'bd-q-actions');
    if (f.step === 'cat') {
      const body = el('div', 'bd-q-body');
      body.append(fitBox('bd-final-title', finalLabel, 9, 3), fitBox('bd-final-cat', finalQ.category, 16, 3));
      view.append(body);
      actions.append(btn('Einsätze eingeben', 'bd-btn primary', advanceFinal));
    } else {
      const top = el('div', 'bd-q-top');
      top.append(el('span', 'bd-pill bd-q-cat', finalQ.category || ''), el('span', 'bd-pill bd-q-val', finalLabel));
      view.append(top);
      if (f.step === 'wager') {
        const list = el('div', 'bd-wagers');
        state.teams.forEach((t, i) => {
          const row = el('label', 'bd-wager');
          const nm = el('span', 'bd-wager-name', t.name);
          nm.dataset.tname = i;
          const inp = el('input', 'bd-wager-input');
          inp.type = 'number';
          inp.min = '0';
          inp.placeholder = '0';
          inp.value = f.wagers[i] ?? '';
          inp.addEventListener('input', () => { f.wagers[i] = inp.value === '' ? null : Number(inp.value); save(); });
          inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
          row.append(nm, inp);
          list.append(row);
        });
        view.append(list);
        actions.append(btn('Frage zeigen', 'bd-btn primary', advanceFinal));
      } else {
        view.append(qaBody(finalQ, f.step === 'a'));
        if (f.step === 'q') actions.append(btn('Antwort zeigen', 'bd-btn primary', advanceFinal));
      }
    }
    actions.append(btn('Zurück zum Board', 'bd-btn', () => switchTab(lastBoard)));
    view.append(actions);
    return view;
  }

  function renderTeams() {
    teamsBar.innerHTML = '';
    addBtn.disabled = state.teams.length >= MAX_TEAMS;
    remBtn.disabled = state.teams.length <= 1;
    state.teams.forEach((t, i) => {
      const card = el('div', 'bd-team');
      card.dataset.idx = i;
      const name = el('div', 'bd-team-name', t.name);
      name.contentEditable = 'true';
      name.spellcheck = false;
      name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); name.blur(); } });
      name.addEventListener('blur', () => renameTeam(i, name));
      card.append(name, el('div', 'bd-team-score' + (t.score < 0 ? ' neg' : ''), money(t.score)));
      const acts = teamActions(i);
      if (acts) card.append(acts);
      teamsBar.append(card);
    });
    updateBuzz();
  }

  function teamActions(i) {
    const box = el('div', 'bd-team-btns');
    if (open && state.tab !== 'final') {
      const v = Number(curQ().value) || 0;
      const no = btn('−' + prefix + round(v * wrongShare), 'bd-award no', () => penalize(i));
      no.disabled = !!open.wrongDone[i];
      box.append(btn('+' + prefix + v, 'bd-award ok', () => award(i)), no);
      return box;
    }
    if (state.tab === 'final' && state.final.step === 'a') {
      const d = state.final.done[i];
      if (d) box.append(el('span', 'bd-award done ' + (d.ok ? 'ok' : 'no'), (d.ok ? '✓ +' : '✗ −') + prefix + d.amount));
      else box.append(btn('✓ +' + prefix + wager(i), 'bd-award ok', () => finalResult(i, true)),
        btn('✗ −' + prefix + wager(i), 'bd-award no', () => finalResult(i, false)));
      return box;
    }
    return null;
  }

  // Shows who buzzed first: highlights the matching team card, otherwise the name in the question header.
  function updateBuzz() {
    const first = open && buzz && buzz.buzzes && buzz.buzzes.length ? buzz.buzzes[0].name : null;
    const norm = s => String(s || '').trim().toLowerCase();
    let matched = false;
    teamsBar.querySelectorAll('.bd-team').forEach(card => {
      const hit = !!first && norm(state.teams[card.dataset.idx].name) === norm(first);
      card.classList.toggle('buzzed', hit);
      matched = matched || hit;
    });
    const pill = main.querySelector('.bd-buzz');
    if (pill) {
      pill.textContent = first ? '🔔 ' + first : '';
      pill.classList.toggle('is-hidden', !first || matched);
    }
  }

  // ---- actions ----
  function openQuestion(b, c, r) {
    state.used[key(b, c, r)] = true;
    save();
    open = { b, c, r, shown: false, wrongDone: {} };
    ctx.buzzer.arm();
    render();
  }

  function showAnswer() {
    if (!open || open.shown) return;
    open.shown = true;
    ctx.buzzer.lock();
    renderMain();
    scheduleFit();
  }

  function closeQuestion() {
    if (!open) return;
    open = null;
    ctx.buzzer.lock();
  }

  function backToBoard() {
    closeQuestion();
    render();
  }

  function award(i) {
    const t = state.teams[i];
    t.score = round(t.score + (Number(curQ().value) || 0));
    ctx.sound.ding();
    save();
    backToBoard();
  }

  function penalize(i) {
    const t = state.teams[i];
    t.score = round(t.score - (Number(curQ().value) || 0) * wrongShare);
    open.wrongDone[i] = true;
    ctx.sound.wrong();
    save();
    renderTeams();
  }

  function switchTab(t) {
    closeQuestion();
    state.tab = t;
    if (typeof t === 'number') lastBoard = t;
    save();
    render();
  }

  function advanceFinal() {
    const idx = FINAL_STEPS.indexOf(state.final.step);
    if (idx >= FINAL_STEPS.length - 1) return;
    state.final.step = FINAL_STEPS[idx + 1];
    save();
    render();
  }

  function finalResult(i, ok) {
    const f = state.final;
    if (f.done[i]) return;
    const amount = wager(i);
    const t = state.teams[i];
    t.score = round(t.score + (ok ? amount : -amount));
    f.done[i] = { ok, amount };
    ok ? ctx.sound.ding() : ctx.sound.wrong();
    save();
    renderTeams();
  }

  function renameTeam(i, node) {
    const t = state.teams[i];
    if (!t) return;
    const n = node.textContent.replace(/\s+/g, ' ').trim() || `Team ${i + 1}`;
    node.textContent = n;
    if (n === t.name) return;
    t.name = n;
    save();
    ctx.setTeams(names());
    // No re-render here: blur fires on mousedown of the next click target, which must survive.
    main.querySelectorAll(`[data-tname="${i}"]`).forEach(x => { x.textContent = n; });
    updateBuzz();
  }

  function addTeam() {
    if (state.teams.length >= MAX_TEAMS) return;
    state.teams.push({ name: `Team ${state.teams.length + 1}`, score: 0 });
    save();
    ctx.setTeams(names());
    render();
  }

  function removeTeam() {
    if (state.teams.length <= 1) return;
    state.teams.pop();
    save();
    ctx.setTeams(names());
    render();
  }

  function newGame() {
    if (!confirm('Neues Spiel starten? Punkte und gespielte Felder werden zurückgesetzt.')) return;
    closeQuestion();
    state.used = {};
    state.teams.forEach(t => { t.score = 0; });
    state.final = freshFinal();
    state.tab = 0;
    lastBoard = 0;
    save();
    render();
  }

  // ---- keys: Space/Enter = show answer (Final: next step), Escape = back to the board ----
  function onKey(e) {
    if (!wrap.isConnected) { document.removeEventListener('keydown', onKey); return; }
    const t = e.target;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (e.key === ' ' || e.key === 'Enter') {
      if (open) { e.preventDefault(); showAnswer(); }
      else if (state.tab === 'final') { e.preventDefault(); advanceFinal(); }
    } else if (e.key === 'Escape') {
      if (open) backToBoard();
      else if (state.tab === 'final') switchTab(lastBoard);
    }
  }
  document.addEventListener('keydown', onKey);

  // ---- text fitting: every .fitbox shrinks its text to fit (data-max/min in % of the mode height) ----
  let raf = 0;
  function scheduleFit() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(fitAll);
  }
  function fitAll() {
    const H = wrap.clientHeight;
    if (!H) return;
    wrap.querySelectorAll('.fitbox').forEach(box => {
      const inner = box.firstElementChild;
      const cs = getComputedStyle(box);
      const avail = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const fits = () => inner.scrollWidth <= inner.clientWidth + 1 && inner.offsetHeight <= avail + 1;
      let lo = (+box.dataset.min * H) / 100;
      let hi = (+box.dataset.max * H) / 100;
      inner.style.fontSize = hi + 'px';
      if (fits()) return;
      for (let k = 0; k < 12 && hi - lo > 0.5; k++) {
        const mid = (lo + hi) / 2;
        inner.style.fontSize = mid + 'px';
        if (fits()) lo = mid; else hi = mid;
      }
      inner.style.fontSize = lo + 'px';
    });
  }
  new ResizeObserver(scheduleFit).observe(wrap);

  ctx.buzzer.onState(s => { buzz = s; updateBuzz(); });
  ctx.setTeams(names());
  render();
}

// Short texts without letters (emoji questions like "🦎👾👾👾") may grow much larger than prose.
function textMax(text) {
  const s = String(text || '').replace(/\s/g, '');
  return s.length <= 16 && !/\p{L}|\p{N}/u.test(s) ? 30 : 12;
}

function fitBox(cls, text, max, min) {
  const box = el('div', cls + ' fitbox');
  box.dataset.max = max;
  box.dataset.min = min;
  box.append(el('div', 'fit', text ?? ''));
  return box;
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

function ensureCss(onLoad) {
  if (document.querySelector('link[data-pq-board]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('./board.css', import.meta.url).href;
  l.dataset.pqBoard = '';
  l.addEventListener('load', onLoad);
  document.head.appendChild(l);
}
