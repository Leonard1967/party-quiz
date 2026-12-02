// Mode "feud" (Chat-Duell): Family-Feud-style board with rounds, strikes, pot and a finale.
// API: export function mount(root, quiz, ctx) — see CONTRACT.md.

const MAX_ANSWERS = 8;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function ensureCss() {
  const href = new URL('./feud.css', import.meta.url).href;
  if ([...document.querySelectorAll('link[rel="stylesheet"]')].some(l => l.href === href)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}

export function mount(root, quiz, ctx) {
  ensureCss();

  const R = (quiz.rounds || []).map(r => ({ q: r.q || '', answers: (r.answers || []).slice(0, MAX_ANSWERS) }));
  const FQ = (quiz.final && quiz.final.questions) || [];
  const hasFinal = FQ.length > 0;
  const FIN = R.length; // tab index of the finale
  const nTabs = R.length + (hasFinal ? 1 : 0);
  const defNames = [(quiz.teams && quiz.teams[0]) || 'Team Rot', (quiz.teams && quiz.teams[1]) || 'Team Blau'];

  const snd = name => { try { ctx.sound && ctx.sound[name] && ctx.sound[name](); } catch (e) { /* audio is optional */ } };

  function fresh(names) {
    return {
      round: 0,
      names: names || defNames.slice(),
      score: [0, 0],
      open: R.map(r => r.answers.map(() => false)),
      strikes: R.map(() => 0),
      given: R.map(() => null),          // {team, pts}
      final: FQ.map(() => [null, null]), // [{a, p} | null, ...] per team
      finalAdded: null,                  // [ptsTeam0, ptsTeam1] once "Finale werten" was pressed
    };
  }

  function normalize(s) {
    const f = fresh();
    if (!s || typeof s !== 'object') return f;
    if (Array.isArray(s.names) && s.names.length === 2) f.names = s.names.map((n, i) => String(n || defNames[i]));
    if (Array.isArray(s.score)) f.score = [+s.score[0] || 0, +s.score[1] || 0];
    f.round = Math.min(Math.max(0, s.round | 0), Math.max(0, nTabs - 1));
    R.forEach((r, i) => {
      const o = s.open && s.open[i];
      if (Array.isArray(o)) f.open[i] = r.answers.map((_, j) => !!o[j]);
      f.strikes[i] = Math.min(3, Math.max(0, (s.strikes && s.strikes[i]) | 0));
      const g = s.given && s.given[i];
      if (g && (g.team === 0 || g.team === 1)) f.given[i] = { team: g.team, pts: +g.pts || 0 };
    });
    FQ.forEach((_, i) => {
      const c = s.final && s.final[i];
      if (Array.isArray(c)) f.final[i] = [0, 1].map(k => (c[k] && typeof c[k].a === 'string') ? { a: c[k].a, p: +c[k].p || 0 } : null);
    });
    if (Array.isArray(s.finalAdded)) f.finalAdded = [+s.finalAdded[0] || 0, +s.finalAdded[1] || 0];
    return f;
  }

  let S = normalize(ctx.load());
  let cheat = false;
  let buzzState = null;
  let picker = null;
  let xTimer = null;

  const save = () => ctx.save(S);
  const pushTeams = () => { try { ctx.setTeams(S.names.slice()); } catch (e) { /* shell may be offline */ } };

  root.innerHTML = '';
  const el = document.createElement('div');
  el.className = 'feud';
  el.innerHTML = `
    <nav class="fd-tabs" aria-label="Runden"></nav>
    <main class="fd-stage">
      ${[0, 1].map(t => `
      <section class="fd-team ${t ? 'fd-blue' : 'fd-red'}" style="order:${t ? 3 : 1}">
        <div class="fd-name" contenteditable="true" spellcheck="false"></div>
        <div class="fd-lbl">Punkte</div>
        <div class="fd-score">0</div>
        <button class="fd-give" type="button"></button>
      </section>`).join('')}
      <section class="fd-board" style="order:2"></section>
    </main>
    <div class="fd-bar">
      <div class="fd-pot"><span>Rundenpunkte</span><b>0</b></div>
      <div class="fd-strikes" aria-label="Fehler"><i>X</i><i>X</i><i>X</i></div>
      <button class="fd-btn fd-x" type="button" title="Falsche Antwort (X)">X</button>
      <button class="fd-btn" type="button" data-act="all">Alle aufdecken</button>
      <button class="fd-btn" type="button" data-act="reset">Runde zurücksetzen</button>
      <button class="fd-btn" type="button" data-act="new">Neues Spiel</button>
    </div>
    <p class="fd-keys"><kbd>1</kbd>–<kbd>8</kbd> aufdecken · <kbd>X</kbd> falsch · <kbd>←</kbd> <kbd>→</kbd> Runde wechseln · <kbd>S</kbd> Spickzettel (nur für dich!) · Teamnamen anklicken zum Umbenennen</p>
    <div class="fd-bigx" aria-hidden="true"></div>`;
  root.appendChild(el);

  const $ = sel => el.querySelector(sel);
  const teamEls = [...el.querySelectorAll('.fd-team')];
  const boardEl = $('.fd-board');
  let cardEls = [];

  // ---------- team names ----------
  teamEls.forEach((tEl, t) => {
    const nameEl = tEl.querySelector('.fd-name');
    nameEl.textContent = S.names[t];
    nameEl.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); nameEl.blur(); } });
    nameEl.addEventListener('blur', () => {
      const n = nameEl.textContent.replace(/\s+/g, ' ').trim() || defNames[t];
      nameEl.textContent = n;
      if (n === S.names[t]) return;
      S.names[t] = n;
      save();
      pushTeams();
      render();
    });
    tEl.querySelector('.fd-give').addEventListener('click', () => give(t));
  });

  // ---------- helpers ----------
  const isRound = () => S.round < R.length;
  const pot = r => R[r].answers.reduce((s, a, i) => s + (S.open[r][i] ? (+a.points || 0) : 0), 0);
  const finalSum = t => S.final.reduce((s, c) => s + (c[t] ? c[t].p : 0), 0);

  function setRound(i) {
    if (i < 0 || i >= nTabs) return;
    closePicker();
    S.round = i;
    save();
    render();
    if (i < R.length) { try { ctx.buzzer.arm(); } catch (e) { /* ignore */ } }
  }

  // ---------- actions ----------
  function reveal(i) {
    if (!isRound()) return;
    const r = S.round;
    if (i >= R[r].answers.length || S.open[r][i]) return;
    S.open[r][i] = true;
    save();
    snd('ding');
    if (cardEls[i]) cardEls[i].classList.add('fd-open');
    refresh();
    if (S.open[r].every(Boolean)) setTimeout(() => snd('fanfare'), 600);
  }

  function strike() {
    if (!isRound()) return;
    const r = S.round;
    S.strikes[r] = Math.min(3, S.strikes[r] + 1);
    save();
    snd('wrong');
    const bx = $('.fd-bigx');
    bx.innerHTML = '<div>' + '<span>X</span>'.repeat(S.strikes[r]) + '</div>';
    clearTimeout(xTimer);
    xTimer = setTimeout(() => { bx.innerHTML = ''; }, 950);
    refresh();
  }

  function give(t) {
    if (!isRound()) return;
    const r = S.round;
    if (S.given[r]) return;
    const pts = pot(r);
    S.score[t] += pts;
    S.given[r] = { team: t, pts };
    save();
    snd('fanfare');
    render();
  }

  function revealAll() {
    if (!isRound()) return;
    const r = S.round;
    S.open[r] = S.open[r].map(() => true);
    save();
    snd('ding');
    cardEls.forEach(c => c.classList.add('fd-open'));
    refresh();
  }

  function resetCurrent() {
    if (isRound()) {
      const r = S.round;
      const g = S.given[r];
      if (g) S.score[g.team] -= g.pts;
      S.given[r] = null;
      S.open[r] = S.open[r].map(() => false);
      S.strikes[r] = 0;
    } else {
      const filled = S.final.some(c => c[0] || c[1]);
      if (filled && !confirm('Finale zurücksetzen? Alle Finalantworten werden gelöscht' + (S.finalAdded ? ' und die Finalpunkte wieder abgezogen.' : '.'))) return;
      if (S.finalAdded) { S.score[0] -= S.finalAdded[0]; S.score[1] -= S.finalAdded[1]; }
      S.finalAdded = null;
      S.final = FQ.map(() => [null, null]);
    }
    save();
    render();
  }

  function scoreFinal() {
    if (!hasFinal || S.finalAdded) return;
    S.finalAdded = [finalSum(0), finalSum(1)];
    S.score[0] += S.finalAdded[0];
    S.score[1] += S.finalAdded[1];
    save();
    snd('fanfare');
    render();
  }

  function newGame() {
    if (!confirm('Neues Spiel starten? Alle Punkte und aufgedeckten Antworten werden gelöscht.')) return;
    closePicker();
    S = fresh(S.names.slice());
    save();
    render();
  }

  el.querySelector('.fd-x').addEventListener('click', strike);
  el.querySelector('[data-act="all"]').addEventListener('click', revealAll);
  el.querySelector('[data-act="reset"]').addEventListener('click', resetCurrent);
  el.querySelector('[data-act="new"]').addEventListener('click', newGame);

  // ---------- finale picker ----------
  function closePicker() { if (picker) { picker.remove(); picker = null; } }

  function openPicker(qi, t) {
    if (S.finalAdded) return;
    closePicker();
    const f = FQ[qi];
    const answers = f.answers || [];
    const w = document.createElement('div');
    w.className = 'fd-picker';
    w.innerHTML = `<div class="fd-pick fd-${t ? 'blue' : 'red'}" role="dialog" aria-label="Antwort wählen">
      <h3>${esc(f.q)}</h3>
      <small>${esc(S.names[t])}: Antwort wählen</small>
      <div class="fd-opts"></div>
      ${answers.some(a => a.estimated) ? '<small>≈ = Punktzahl geschätzt</small>' : ''}
      <button class="fd-btn" type="button" data-act="cancel">Abbrechen</button>
    </div>`;
    const opts = w.querySelector('.fd-opts');
    const add = (label, cls, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'fd-opt' + (cls ? ' ' + cls : '');
      b.textContent = label;
      b.addEventListener('click', () => { fn(); closePicker(); save(); render(); });
      opts.appendChild(b);
    };
    answers.forEach(a => add(`${a.text} · ${a.estimated ? '≈' : ''}${+a.points || 0}`, '', () => { S.final[qi][t] = { a: String(a.text), p: +a.points || 0 }; snd('ding'); }));
    add('Nicht in den Top-Antworten · 0', 'fd-no', () => { S.final[qi][t] = { a: 'Nicht dabei', p: 0 }; snd('wrong'); });
    add('Feld leeren', 'fd-clear', () => { S.final[qi][t] = null; });
    w.querySelector('[data-act="cancel"]').addEventListener('click', closePicker);
    w.addEventListener('click', e => { if (e.target === w) closePicker(); });
    el.appendChild(w);
    picker = w;
  }

  // ---------- rendering ----------
  function renderTabs() {
    const nav = $('.fd-tabs');
    nav.innerHTML = '';
    for (let i = 0; i < nTabs; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'fd-tab' + ((i < R.length ? S.given[i] : S.finalAdded) ? ' fd-done' : '');
      b.textContent = i < R.length ? 'Runde ' + (i + 1) : 'Finale';
      b.setAttribute('aria-current', String(S.round === i));
      b.addEventListener('click', () => setRound(i));
      nav.appendChild(b);
    }
  }

  function renderRound() {
    const r = S.round;
    const answers = R[r].answers;
    const wide = answers.length > 6;
    const slots = wide ? 8 : 6;
    boardEl.innerHTML = `
      <div class="fd-head"><div class="fd-roundno">Runde ${r + 1}</div><div class="fd-buzz"></div></div>
      <div class="fd-question">${esc(R[r].q)}</div>
      <div class="fd-grid${wide ? ' fd-wide' : ''}"></div>`;
    const grid = boardEl.querySelector('.fd-grid');
    cardEls = [];
    for (let i = 0; i < slots; i++) {
      const a = answers[i];
      if (!a) {
        const ph = document.createElement('div');
        ph.className = 'fd-card fd-blank';
        grid.appendChild(ph);
        continue;
      }
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'fd-card' + (S.open[r][i] ? ' fd-open' : '');
      c.setAttribute('aria-label', `Antwort ${i + 1} aufdecken`);
      c.innerHTML = `<div class="fd-flip">
        <div class="fd-face fd-front" data-cheat="${esc(a.text)} · ${+a.points || 0}"><div class="fd-num">${i + 1}</div></div>
        <div class="fd-face fd-back"><div class="fd-ans">${esc(a.text)}</div><div class="fd-pts">${+a.points || 0}</div></div>
      </div>`;
      c.addEventListener('click', () => reveal(i));
      grid.appendChild(c);
      cardEls.push(c);
    }
  }

  function renderFinal() {
    cardEls = [];
    const locked = !!S.finalAdded;
    boardEl.innerHTML = `
      <div class="fd-head"><div class="fd-roundno">Finale</div><div class="fd-buzz"></div></div>
      <div class="fd-fhead"><div class="fd-r">${esc(S.names[0])}</div><div>Frage</div><div class="fd-b">${esc(S.names[1])}</div></div>
      <div class="fd-final"></div>
      <div class="fd-fhead fd-fsum"><div class="fd-r">${finalSum(0)}</div>
        <div><button class="fd-btn fd-score-final" type="button" ${locked ? 'disabled' : ''}>${locked ? 'Finale gewertet ✓' : 'Finale werten'}</button></div>
        <div class="fd-b">${finalSum(1)}</div></div>`;
    const list = boardEl.querySelector('.fd-final');
    FQ.forEach((f, qi) => {
      const row = document.createElement('div');
      row.className = 'fd-frow';
      const cell = t => {
        const v = S.final[qi][t];
        const d = document.createElement('button');
        d.type = 'button';
        d.disabled = locked;
        d.className = 'fd-fcell ' + (t ? 'fd-blue' : 'fd-red') + (v ? (v.p ? '' : ' fd-zero') : ' fd-empty');
        d.innerHTML = v ? `<div class="fd-a">${esc(v.a)}</div><div class="fd-p">${v.p}</div>` : '<div class="fd-a">?</div>';
        d.addEventListener('click', () => openPicker(qi, t));
        return d;
      };
      const q = document.createElement('div');
      q.className = 'fd-fq';
      q.textContent = f.q;
      row.append(cell(0), q, cell(1));
      list.appendChild(row);
    });
    boardEl.querySelector('.fd-score-final').addEventListener('click', scoreFinal);
  }

  function renderBuzz() {
    const b = buzzState;
    const first = b && b.buzzes && b.buzzes.length && b.status !== 'armed' ? b.buzzes[0] : null;
    const chip = $('.fd-buzz');
    if (chip) {
      chip.textContent = first ? `⚡ ${first.name} zuerst` : '';
      chip.classList.toggle('fd-on', !!first);
    }
    const fn = first ? String(first.name).trim().toLowerCase() : null;
    teamEls.forEach((tEl, t) => tEl.classList.toggle('fd-buzzed', !!fn && S.names[t].trim().toLowerCase() === fn));
  }

  // Updates everything that changes without rebuilding the board (keeps the flip animation).
  function refresh() {
    const round = isRound();
    const r = S.round;
    el.classList.toggle('fd-cheat', cheat);
    teamEls.forEach((tEl, t) => {
      const nameEl = tEl.querySelector('.fd-name');
      if (document.activeElement !== nameEl) nameEl.textContent = S.names[t];
      tEl.querySelector('.fd-score').textContent = S.score[t];
      const g = round ? S.given[r] : null;
      const btn = tEl.querySelector('.fd-give');
      btn.hidden = !round;
      btn.disabled = !!g;
      btn.textContent = g && g.team === t ? `✓ +${g.pts}` : `Punkte an ${S.names[t]}`;
    });
    el.querySelectorAll('.fd-pot, .fd-strikes, .fd-x, [data-act="all"]').forEach(e => { e.hidden = !round; });
    el.querySelector('[data-act="reset"]').textContent = round ? 'Runde zurücksetzen' : 'Finale zurücksetzen';
    if (round) {
      $('.fd-pot b').textContent = pot(r);
      [...$('.fd-strikes').children].forEach((e, i) => e.classList.toggle('fd-on', i < S.strikes[r]));
    }
    renderBuzz();
  }

  function render() {
    if (!nTabs) { boardEl.innerHTML = '<div class="fd-question">Dieses Quiz enthält keine Runden.</div>'; return; }
    renderTabs();
    if (isRound()) renderRound(); else renderFinal();
    refresh();
  }

  // ---------- keyboard ----------
  document.addEventListener('keydown', e => {
    if (!el.isConnected || e.ctrlKey || e.altKey || e.metaKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (picker) { if (e.key === 'Escape') closePicker(); return; }
    const k = e.key;
    if (/^[1-8]$/.test(k)) reveal(+k - 1);
    else if (k === 'x' || k === 'X') strike();
    else if (k === 'ArrowRight') { if (S.round < nTabs - 1) setRound(S.round + 1); }
    else if (k === 'ArrowLeft') { if (S.round > 0) setRound(S.round - 1); }
    else if (k === 's' || k === 'S') { cheat = !cheat; el.classList.toggle('fd-cheat', cheat); }
    else return;
    e.preventDefault();
  });

  // ---------- buzzer ----------
  try { ctx.buzzer.onState(st => { buzzState = st; renderBuzz(); }); } catch (e) { /* ignore */ }

  render();
  pushTeams();
}
