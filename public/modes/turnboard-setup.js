// Setup screen (teams, names, colours) and rules screen for the modes "turnboard" and "knockout".
// Ported from quizzes/private/zwei-boards-build/template.html.

export const COLORS = [
  { key: 'red', label: 'Rot', hex: '#e5383b', fg: '#fff' },
  { key: 'blue', label: 'Blau', hex: '#2f7de1', fg: '#fff' },
  { key: 'green', label: 'Grün', hex: '#22a45d', fg: '#fff' },
  { key: 'yellow', label: 'Gelb', hex: '#ffcd28', fg: '#161618' },
  { key: 'purple', label: 'Lila', hex: '#9b5de5', fg: '#fff' },
  { key: 'orange', label: 'Orange', hex: '#ff8c1a', fg: '#161618' },
  { key: 'pink', label: 'Rosa', hex: '#ff5fb2', fg: '#161618' },
];

const DEFAULT_RULES = [
  'Die Teams sind **reihum am Zug** und wählen ein Feld.',
  'Pro Antwort habt ihr **{timer} Sekunden** Zeit, ein Timer läuft mit.',
  'Das Team am Zug antwortet zuerst.',
  '- **Richtig:** volle Punkte.',
  '- **Falsch:** minus halber Wert, dann dürfen die anderen Teams per Handy buzzern.',
  '**Buzzern:** Wer zuerst buzzert, antwortet. Bei falscher Antwort buzzern die übrigen Teams weiter.',
  'Jedes Feld kann nur **einmal** gespielt werden.',
  'Am Ende jedes Boards gibt es ein **Finale:** jedes Team setzt 0 bis zu seinem Punktestand, richtig plus Einsatz, falsch minus Einsatz.',
];

function loadCss() {
  if (document.querySelector('link[data-pq-turnboard-setup]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.dataset.pqTurnboardSetup = '';
  l.href = new URL('./turnboard-setup.css', import.meta.url).href;
  document.head.appendChild(l);
}

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const colorIndex = key => COLORS.findIndex(c => c.key === key);

function freeColor(teams) {
  const used = teams.map(t => t.color);
  const free = COLORS.find(c => !used.includes(c.key));
  return (free || COLORS[teams.length % COLORS.length]).key;
}

function panel(cls, title) {
  const screen = el('div', 'tbs ' + cls);
  const p = el('div', 'tbs-panel');
  p.appendChild(el('h1', '', title));
  screen.appendChild(p);
  return { screen, p };
}

// extras: more number rows below the names, [{label, values, value, set(v)}]
export function runSetup(root, { defaults, saved, min = 1, max = 6, title = 'Teams einrichten', unit = 'Team', extras = [] } = {}) {
  loadCss();
  const names = Array.isArray(defaults) ? defaults : [];
  const teams = [];
  const src = Array.isArray(saved) && saved.length ? saved : names.map(n => ({ name: n }));
  src.slice(0, max).forEach((t, i) => {
    teams.push({ name: t.name || unit + ' ' + (i + 1), color: colorIndex(t.color) >= 0 ? t.color : null });
  });
  teams.forEach(t => { if (!t.color) t.color = freeColor(teams); });
  if (teams.length < Math.max(min, 1)) setCount(Math.max(min, 2));

  const { screen, p } = panel('tbs-setup', title);
  const grow = el('div', 'tbs-grow');
  const countRow = el('div', 'tbs-row');
  const count = el('div', 'tbs-row');
  countRow.append(el('span', 'tbs-lbl', 'Anzahl ' + (unit === 'Team' ? 'Teams' : unit) + ':'), count);
  const list = el('div', 'tbs-list');
  grow.append(countRow, list);
  extras.forEach(x => {
    const r = el('div', 'tbs-row');
    const buttons = x.values.map(v => {
      const b = el('button', 'tbs-count' + (v === x.value ? ' active' : ''), String(v));
      b.onclick = () => { x.set(v); buttons.forEach(o => o.classList.toggle('active', o === b)); };
      return b;
    });
    r.append(el('span', 'tbs-lbl', x.label), ...buttons);
    grow.append(r);
  });
  const foot = el('div', 'tbs-foot');
  const next = el('button', 'tbs-btn', 'Weiter');
  foot.appendChild(next);
  p.append(grow, foot);

  function setCount(n) {
    while (teams.length < n) teams.push({ name: names[teams.length] || unit + ' ' + (teams.length + 1), color: freeColor(teams) });
    teams.length = n;
  }

  function render() {
    count.replaceChildren();
    for (let n = min; n <= max; n++) {
      const b = el('button', 'tbs-count' + (n === teams.length ? ' active' : ''), String(n));
      b.onclick = () => { setCount(n); render(); };
      count.appendChild(b);
    }
    list.replaceChildren();
    teams.forEach((team, i) => {
      const row = el('div', 'tbs-srow');
      row.style.setProperty('--tc', COLORS[colorIndex(team.color)].hex);
      const inp = el('input');
      inp.value = team.name;
      inp.placeholder = 'Team oder Name';
      inp.oninput = () => { team.name = inp.value; };
      row.append(el('span', 'tbs-num', (i + 1) + '.'), inp);
      COLORS.forEach(col => {
        const sw = el('button', 'tbs-sw' + (col.key === team.color ? ' sel' : ''));
        sw.title = col.label;
        sw.style.setProperty('--c', col.hex);
        sw.onclick = () => { team.color = col.key; render(); };
        row.appendChild(sw);
      });
      list.appendChild(row);
    });
  }

  render();
  root.appendChild(screen);
  return new Promise(resolve => {
    next.onclick = () => {
      screen.remove();
      resolve(teams.map((t, i) => ({ name: t.name.trim() || unit + ' ' + (i + 1), color: t.color })));
    };
  });
}

// "**x**" -> bold segments, built with textContent only.
function richLine(parent, text) {
  text.split('**').forEach((part, i) => {
    if (!part) return;
    parent.appendChild(i % 2 ? el('b', '', part) : document.createTextNode(part));
  });
}

export function showRules(root, { rules, timer } = {}) {
  loadCss();
  const lines = (Array.isArray(rules) && rules.length ? rules : DEFAULT_RULES)
    .map(l => String(l).replaceAll('{timer}', String(timer || 45)));

  const { screen, p } = panel('tbs-rules', 'Regeln');
  const grow = el('div', 'tbs-grow');
  const ul = el('ul', 'tbs-rules-list');
  let last = null;
  lines.forEach(line => {
    if (line.startsWith('- ') && last) {
      let sub = last.querySelector(':scope > ul');
      if (!sub) { sub = el('ul'); last.appendChild(sub); }
      const li = el('li');
      richLine(li, line.slice(2));
      sub.appendChild(li);
      return;
    }
    last = el('li');
    richLine(last, line.startsWith('- ') ? line.slice(2) : line);
    ul.appendChild(last);
  });
  grow.appendChild(ul);
  const foot = el('div', 'tbs-foot');
  const go = el('button', 'tbs-btn', "Los geht's");
  foot.appendChild(go);
  p.append(grow, foot);
  root.appendChild(screen);

  return new Promise(resolve => {
    const close = () => {
      document.removeEventListener('keydown', onKey);
      screen.remove();
      resolve();
    };
    const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    go.onclick = close;
    document.addEventListener('keydown', onKey);
    go.focus();
  });
}
