// Player side of the live board: read-only copy of the host's turnboard, styled by modes/turnboard.css.
import { fitCats } from '../modes/turnboard-fit.js';

const SKELETON = `
<div class="tb-game">
  <header class="tb-head">
    <div class="tb-tools"><span class="tb-turnlbl" data-r="title"></span></div>
    <div class="tb-logo">Party<b>Quiz</b></div>
    <div class="tb-tools right"><span class="tb-turnlbl" data-r="turn"></span></div>
  </header>
  <main class="tb-board" data-r="board"></main>
  <section class="tb-teams" data-r="teams"></section>
</div>
<div class="tb-overlay" data-r="overlay">
  <div class="tb-card">
    <div class="tb-tbar" data-r="tbar"></div>
    <div class="tb-top"><span class="tb-pill" data-r="cat"></span><span class="tb-row"><span class="tb-timer" data-r="timer"></span><span class="tb-pill" data-r="val"></span></span></div>
    <div class="tb-mid">
      <div class="tb-note" data-r="note"></div>
      <div class="tb-hint" data-r="hint"></div>
      <div class="tb-qtext" data-r="q"></div>
      <img class="tb-img" data-r="img" alt="">
      <div class="tb-atext" data-r="a"></div>
      <div class="tb-range" data-r="range"></div>
      <div class="tb-credit" data-r="credit"></div>
    </div>
    <div class="tb-actions"><div class="tb-who" data-r="who"></div><div class="tb-row" data-r="wagers"></div></div>
  </div>
</div>`;

export function createLiveBoard(root, onWish) {
  const wrap = el('div', 'tb');
  wrap.innerHTML = SKELETON;
  root.append(wrap);
  const R = {};
  wrap.querySelectorAll('[data-r]').forEach((n) => (R[n.dataset.r] = n));
  wrap.addEventListener('mousedown', (e) => e.target.closest('button') && e.preventDefault()); // Space stays the buzzer
  new ResizeObserver(() => fitCats(wrap)).observe(wrap);

  const setText = (n, text) => {
    n.textContent = text || '';
    n.classList.toggle('tb-hide', !text);
  };

  let tick = null;
  function runTimer(t) {
    clearInterval(tick);
    R.timer.classList.toggle('tb-hide', !t);
    R.tbar.classList.toggle('tb-hide', !t);
    if (!t) return;
    const end = performance.now() + t.left * 1000;
    const draw = () => {
      const rem = t.running ? Math.max(0, (end - performance.now()) / 1000) : t.left;
      R.timer.textContent = `${Math.ceil(rem)} s`;
      R.tbar.style.width = `${(rem / t.total) * 100}%`;
      R.timer.classList.toggle('out', rem <= 0);
      R.tbar.classList.toggle('out', rem <= 0);
      if (rem <= 0) clearInterval(tick);
    };
    if (t.running) tick = setInterval(draw, 100);
    draw();
  }

  return function render(view, me) {
    const mine = view.teams.findIndex((t) => t.name === me.name);
    const turn = view.teams[view.turn];
    setText(R.title, view.boardName);
    setText(R.turn, turn ? `Am Zug: ${turn.name}` : '');
    if (turn) R.turn.style.setProperty('--tc', turn.color);

    R.board.replaceChildren();
    R.board.style.gridTemplateColumns = `repeat(${view.cats.length}, minmax(0, 1fr))`;
    R.board.style.gridTemplateRows = `minmax(0, .8fr) repeat(${view.rows.length}, minmax(0, 1fr))`;
    for (const c of view.cats) {
      const d = el('div', 'tb-cat');
      d.append(el('span', '', c));
      R.board.append(d);
    }
    const canWish = !view.card && mine >= 0 && mine === view.turn;
    view.rows.forEach((row, r) =>
      row.forEach((f, c) => {
        if (!f) return R.board.append(el('div'));
        const b = el('button', `tb-cell${f.used ? ' used' : ''}`);
        b.type = 'button';
        b.append(el('span', 'tb-val', String(f.value)));
        b.disabled = f.used || !canWish;
        const owner = view.teams[f.owner];
        if (f.used && owner) {
          b.classList.add('won');
          b.style.borderColor = owner.color;
        }
        const key = `${view.board}-${c}-${r}`;
        const fans = view.wishes[key] || [];
        if (fans.length) addWish(b, fans.length, turn?.color);
        if (fans.includes(me.id)) b.classList.add('mine');
        b.addEventListener('click', () => onWish(key));
        R.board.append(b);
      })
    );

    R.teams.replaceChildren(
      ...view.teams.map((t, i) => {
        const d = el('div', `tb-team${i === view.turn ? ' active' : ''}`);
        d.style.setProperty('--tc', t.color);
        d.append(el('span', 'tb-name', t.name), el('span', 'tb-score', String(t.score)));
        return d;
      })
    );

    const card = view.card;
    R.overlay.classList.toggle('open', !!card);
    runTimer(card?.timer);
    if (card) {
      for (const k of ['cat', 'val', 'note', 'hint', 'q', 'a', 'range', 'credit']) setText(R[k], card[k] == null ? '' : String(card[k]));
      R.img.classList.toggle('tb-hide', !card.src);
      if (!card.src) R.img.removeAttribute('src');
      else if (R.img.src !== card.src) R.img.src = card.src;
      setText(R.who, card.who);
      const t = view.teams[card.answerer];
      R.who.classList.toggle('on', !!t);
      if (t) R.who.style.setProperty('--tc', t.color);
      R.wagers.replaceChildren(
        ...(card.final ? view.teams : []).map((team, i) => {
          const w = el('div', 'tb-wager');
          w.style.setProperty('--tc', team.color);
          w.append(el('span', '', team.name), el('b', '', card.final.wagers ? String(card.final.wagers[i]) : card.final.set[i] ? 'gesetzt' : '…'));
          return w;
        })
      );
    } else R.img.removeAttribute('src');
    fitCats(wrap);
  };
}

// Badge with the number of players who want this field.
export function addWish(cell, count, color) {
  cell.classList.add('wish');
  if (color) cell.style.setProperty('--tc', color);
  cell.append(el('span', 'tb-fans', String(count)));
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
