// Renders the connected-player list (used by picker and host QR overlay).
export function renderPlayers(ul, players) {
  ul.replaceChildren();
  const sorted = [...players].sort((a, b) => b.connected - a.connected || a.name.localeCompare(b.name, 'de'));
  for (const p of sorted) {
    const li = document.createElement('li');
    li.className = p.connected ? 'on' : 'off';
    li.textContent = p.name;
    ul.append(li);
  }
  if (!players.length) {
    const li = document.createElement('li');
    li.className = 'none';
    li.textContent = 'Noch niemand verbunden';
    ul.append(li);
  }
}
