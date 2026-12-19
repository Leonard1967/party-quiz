// Renders the connected-player list (used by picker and host QR overlay).
export function renderPlayers(ul, players, onKick) {
  ul.replaceChildren();
  const sorted = [...players].sort((a, b) => b.connected - a.connected || a.name.localeCompare(b.name, 'de'));
  for (const p of sorted) {
    const li = document.createElement('li');
    li.className = p.connected ? 'on' : 'off';
    li.textContent = p.nick ? `${p.nick} (${p.name})` : p.name;
    const kick = document.createElement('button');
    kick.type = 'button';
    kick.className = 'kick';
    kick.textContent = '✕';
    kick.title = 'Rauswerfen';
    kick.addEventListener('click', (e) => {
      e.stopPropagation(); // a click on the overlay itself closes it
      onKick(p);
    });
    li.append(kick);
    ul.append(li);
  }
  if (!players.length) {
    const li = document.createElement('li');
    li.className = 'none';
    li.textContent = 'Noch niemand verbunden';
    ul.append(li);
  }
}
