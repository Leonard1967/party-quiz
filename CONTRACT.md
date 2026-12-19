# PartyQuiz — contract

Party-quiz engine: host screen in the PC browser (1920x1080 beamer/TV) + phone buzzers.
Static site, no own server: `public/` is deployed as-is to GitHub Pages
(`.github/workflows/pages.yml`, on push to `main` + manual dispatch). Phones talk peer-to-peer
to the host browser over WebRTC (PeerJS, free public PeerJS cloud broker for signalling;
TURN relay of metered.ca, free plan, see `public/js/ice.js`). Plain browser JS (ES modules, no build step, no frameworks, no CDN at runtime —
libraries are vendored in `public/vendor/`). All UI text is German; code, comments and file
names are English.

**All URLs are relative** (the site lives under a sub-path such as
`https://<user>.github.io/partyquiz/`): no leading `/` in any href, src, fetch or import.

## Layout

```
package.json               "start": "node tools/serve.mjs"; devDeps peerjs, qrcode-generator (vendored)
tools/serve.mjs            tiny static server for local testing of public/ (port = argv[2], default 8080)
public/index.html          host single-page app: view 1 quiz picker, view 2 game (shell + mode)
public/phone.html          phone buzzer page (?room=CODE)
public/js/shell.js         host app logic: picker, quiz loading, ctx, top bar, QR overlay, buzzer panel, banner
public/js/buzzer-host.js   host side: PeerJS room + buzzer state machine
public/js/buzzer-client.js phone side: PeerJS connection to the host (auto-reconnect)
public/js/ice.js           STUN/TURN servers for both sides; the relay is used when no direct connection works
public/js/phone.js         player UI (phone: big buzzer; from 900 px width also the live board)
public/js/live-board.js    read-only turnboard on the player page, wish badge
public/js/players.js       player list rendering
public/js/sound.js         WebAudio synth: ding(), wrong(), fanfare(), buzz()
public/vendor/             peerjs.min.js, qrcode-generator.mjs (+ their LICENSE files)
public/modes/board.js + board.css   mode "board" (Jeopardy and Quizduell)
public/modes/feud.js  + feud.css    mode "feud" (Chat-Duell)
public/modes/knockout.js + knockout.css  mode "knockout" (Wackelkandidat)
public/quizzes/index.json  bundled quizzes [{id, title, mode, created, path}], path = folder relative to public/ ("quizzes/zwei-boards/")
public/quizzes/<id>/quiz.json  demo quiz; images in its img/
quizzes/private/<id>/      private decks (gitignored, never in public/); loaded via the folder picker
tools/                     one-off Python importers (venv at F:\PartyQuiz\.venv)
```

## Host app (`public/index.html`)

- View 1 (picker): a dropdown (`#quiz-select`, grouped by category, see `MODE_LABELS` in shell.js; own quizzes
  are marked "eigenes Quiz") plus "Starten". Every entry shows its creation date: `created`, for
  own quizzes without that field the date of the file. Demo entries come from `quizzes/index.json`; "Eigenes Quiz laden (Ordner)"
  (`<input type=file webkitdirectory>`, with a short explanation: folder with `quiz.json` and
  optional `img/`, or a folder of such folders): every `quiz.json` in the chosen folder becomes an
  entry (exactly one → started at once); image paths are mapped to `blob:` URLs. The last private
  quiz's title is kept in localStorage (`pq:lastPrivate`) so after a reload the picker says
  "Ordner erneut wählen". Room code, QR code and broker status are shown here.
- View 2 (game): shell + mounted mode. Switching quizzes never reloads the page, so phones stay
  connected. A demo quiz is reflected in the hash (`#quiz=<id>`) and re-opened after a reload.
  On a switch the shell removes the mode's document/window listeners, `ctx.buzzer.onState`
  subscriptions and `modes/*.css` links, and gives the next mode a fresh `root`.
- Top bar: "Quiz wechseln", "Mitspieler" (QR overlay with room code, copy link, kick, new code), "Vollbild", the room
  code with broker dot, and the buzzer panel (Freigeben/Sperren/Nächster, key `B`). The shell sets
  `body[data-mode]` to the running quiz's mode; for `turnboard` and `knockout` the buzzer panel and the
  room code are hidden and `B` does nothing, because these modes drive the buzzer themselves.

## Buzzer transport (PeerJS / WebRTC)

- Room: 6-letter code from `ACDEFHJKMNPRTUVWXY`; host PeerJS id `partyquiz-<CODE>`. The code is
  kept in localStorage (`pq:room`), so a host reload reclaims it; on `unavailable-id` the host
  retries every 2 s for 15 s, then offers "Neuer Code". Broker status on the host:
  "Verbunden mit Server" / "Verbinde mit Server…" / "Keine Verbindung".
- Phone URL: `<same base as the host page>/phone.html?room=CODE` (derived from `location`).
  Without `room` the phone asks for the code.
- Phone connects with `peer.connect("partyquiz-<CODE>", {reliable: true, serialization: "json"})`.
  On any failure it tears down and reconnects with backoff (1 s … 5 s) and resends hello.
- Heartbeat: phone sends `{type:"ping"}` every 2 s, host answers `{type:"pong"}`. The host closes
  a connection silent for > 7 s (player → `connected:false`); the phone reconnects when the host
  is silent for > 7 s.
- The host browser runs the state machine (`buzzer-host.js`); host commands are applied locally,
  phones' messages arrive over the DataConnection. Right after a connection opens the host sends
  the current state (so phones can offer team names before hello).

## Messages — all JSON `{type, ...}`

Phone → host:
- `{type:"hello", role:"phone", id, name, nick}` (`nick` = optional personal name) — `id` is a random id the phone keeps in localStorage; `name` = chosen team/player name. A phone may send hello again to rename.
- `{type:"buzz"}`
- `{type:"wish", cell:"b-c-r"}` — live board: toggle my wish for a field (board-category-row)
- `{type:"wager", value}` — live board: bet of my team in the open finale
- `{type:"vote", value}` — mode `knockout`: name of the player who should lose a life

Live board (host → joined players, only while a mode provides one):
- `{type:"view", view}` — everything the player page draws, or `null`. Built by the mode; contains
  the answer only while the host shows it and never the song title.
- `{type:"img", id, i, d}` — part `i` of the question picture as a data: URL, sent before the view
  that uses it (PeerJS rejects JSON messages above ~16 KB).
- `{type:"kicked"}` — the host threw this player out; the page stops reconnecting. Kicked ids stay
  blocked until the host page reloads.

Host commands (applied locally by the host page):
- `{type:"arm"}` — status `armed`, buzz list cleared
- `{type:"lock"}` — status `locked`, buzz list kept for display
- `{type:"clear"}` — status `locked`, buzz list cleared
- `{type:"next"}` — drop the first buzz; status `taken` if buzzes remain, else `armed` (the dropped player cannot buzz again until the next `arm`)
- `{type:"teams", names:[...]}` — current team names, offered as quick picks on phones
- `{type:"quiz", mode}` — mode of the open quiz, `null` while the picker is shown (clears the teams)

Host → every phone after any change (and right after the connection opens):
```
{type:"state", status:"locked"|"armed"|"taken",
 buzzes:[{id, name, ms}],      // order of arrival; ms = time since the current first buzz (first = 0)
 players:[{id, name, connected}],
 teams:[...],
 quiz: mode | null,            // null = the host is still choosing; the player page shows a waiting text
 armId}                        // increments on every arm (lets phones tell a new arm from "next")
```
Buzz rules: ignored while `locked`; while `armed` the first buzz switches status to `taken`;
while `taken` later buzzes are still recorded (to show the order); one buzz per phone per arm.
Arrival time at the host (`performance.now()`) decides the order. Players persist by id across
reconnects (as long as the host page is not reloaded).

## Host ctx — what shell.js passes to a mode module

Each mode module: `export function mount(root, quiz, ctx)`; `root` is an empty full-size element
below the shell's thin top bar. The module renders everything inside `root` and loads its own CSS
(`<link>` to its `<mode>.css`, relative, e.g. `new URL('./board.css', import.meta.url)`).

```
ctx.quizId                      string
ctx.asset(path)                 -> URL for an image path from quiz.json (relative "quizzes/<id>/<path>"
                                   for demo quizzes, blob: URL for folder-loaded ones; null stays null)
ctx.load()                      -> saved state object or null (localStorage key "pq:<quizId>")
ctx.save(state)                 persist mode state (scores, used fields, team names, ...)
ctx.buzzer.arm() / lock() / clear() / next()
ctx.buzzer.onState(cb)          cb(state) on every state (see above), also once immediately
ctx.setTeams(names)             tell phones the current team names
ctx.live.set(view, image)       send the live board to the players (null = none); image = {id, data} or null
ctx.live.image(url)             -> Promise<{id, data}>  picture as data: URL, big ones scaled down
ctx.live.onPlayer(cb)           cb({type:"wish"|"wager"|"vote", id, name, cell, value}); the mode must validate everything
ctx.sound.ding() / wrong() / fanfare() / buzz()
```
The shell owns: top bar (quiz title, room code + broker dot, "Quiz wechseln" → picker view,
"Mitspieler" QR overlay, "Vollbild"), the buzzer panel (docked in the centre of the top bar, collapsed by default: status, first buzzer, buttons; expanded: buzz order
with names and +ms, buttons Freigeben = arm, Sperren = lock, Nächster = next), the buzz banner
(big name overlay ~2 s + buzz sound when the first buzz arrives). Shell keys: `F` fullscreen,
`Q` QR overlay, `B` arm. Modes must not bind F, Q, B.

## Quiz files

Common fields: `title`, `created` (YYYY-MM-DD), `mode`, `teams` (default team names). Image paths are relative to the
quiz folder (`img/…`) or null. Text may contain `\n` (render with `white-space: pre-line`).

### mode "board" (Jeopardy, Quizduell)
```json
{
  "title": "Demo: Allgemeinwissen", "mode": "board", "theme": "jeopardy",
  "teams": ["Team 1", "Team 2"],
  "valuePrefix": "$",
  "wrong": 1,
  "logo": null,
  "boards": [
    {"name": "Board 1", "categories": [
      {"name": "Rund ums Essen", "questions": [
        {"value": 100, "q": "…", "a": "…", "qImg": null, "aImg": "img/b1-c1-100-a.png"}
      ]}
    ]}
  ],
  "final": {"category": "Zahlen", "q": "…", "a": "…", "qImg": null, "aImg": null}
}
```
- `theme`: `"jeopardy"` (classic blue board, gold values) or `"quizduell"` (dark navy, red
  category pills, blue value cells, `logo` image in the header).
- `wrong`: share of the value subtracted for a wrong answer (Jeopardy 1, Quizduell 0.5).
- `final` optional (Final Jeopardy: show category → host enters a wager per team → question →
  answer → per team ✓/✗ adds/subtracts its wager).
- Board flow: click a field → question view (field greys out on the board, buzzer auto-armed) →
  "Antwort zeigen" (buzzer locked) → per-team buttons `+value` / `−value×wrong` → back to the
  board. A used field can be reopened (click again) but stays grey. Team names editable in
  place, "+ Team" adds a team (max 6), "Neues Spiel" resets after confirm(). Multiple boards
  → tabs. State persists via ctx.save.

### mode "turnboard" (turn-based board with team setup, timer and phone steals)

Port of the standalone private quiz `quizzes/private/Quiz zwei Boards.html` (sources:
`quizzes/private/zwei-boards-build/template.html` = look + game logic, `questions.json` =
content). Look and features follow that template; the existing `board` mode stays untouched
(private Jeopardy/Quizduell decks still use it).

Files: `public/modes/turnboard.js` + `turnboard.css` (game), `public/modes/turnboard-setup.js`
+ `turnboard-setup.css` (setup and rules screens). Each loads its own CSS via
`new URL('./x.css', import.meta.url)`.

```json
{
  "title": "Quiz zwei Boards", "mode": "turnboard",
  "teams": ["Team 1", "Team 2"],
  "timer": 45,
  "wrong": 0.5,
  "rules": ["line 1", "line 2"],
  "boards": [
    {"name": "Board 1",
     "categories": [
       {"name": "Essen", "note": null, "questions": [
         {"value": 100, "q": "…", "a": "…", "qImg": null, "aImg": null,
          "hint": null, "range": null, "song": null, "credit": null}
       ]}
     ],
     "final": {"category": "Weltwissen", "q": "…", "a": "…", "qImg": null, "aImg": null}}
  ]
}
```
- Values 100/200/300/500; a category whose questions are all 250 is a fixed-value category
  (each card shows its `hint` on the board face). `range` = accepted range for estimate
  questions, shown in the answer view. `song` = text revealed by the "Song anzeigen" toggle.
  `credit` = image credit shown in the answer view. Category `note` = short explanation shown
  in the question view of every question of that category.
- `rules`: lines shown on the rules screen (German), plain text; `**x**` marks bold, a line
  starting with `- ` is a sub-point of the previous line. Rendered with textContent only.

`turnboard-setup.js` exports:
```
COLORS                                  [{key, label, hex}] Rot, Blau, Grün, Gelb, Lila, Orange, Rosa (hex from template.html)
runSetup(root, {defaults, saved})       -> Promise<[{name, color}]>   1–6 teams; color = COLORS[i].key
                                           defaults = quiz.teams; saved = previous teams or null
                                           optional: min, max, title, unit, extras (more number rows)
showRules(root, {rules, timer})         -> Promise<void>  overlay; resolves when closed ("Los geht's")
```

Game flow (`turnboard.js`):
- mount: saved state → board directly; else `runSetup` → `showRules` → board. After setup
  call `ctx.setTeams(names, colors)` (colors = hex per team). Header buttons "Regeln"
  (`showRules` again) and "Neues Spiel" (confirm → clear state → setup). Board tabs per board.
- Turn order: `turn` index; the team on turn picks a field; after every field the turn moves to
  the next team, regardless of who scored. "Am Zug: <Team>" shown in the team's colour.
- Field click → question view; `ctx.buzzer.lock()`; timer `quiz.timer` s starts (silent bar +
  small digits on the card, red at 0, click on the timer restarts it).
- Answering: the team on turn answers first. Host buttons for the current answerer ✓ / ✗ are
  usable at once (no need to reveal the answer first, because steals happen before the reveal).
  ✓ → +value, question closes. ✗ → −value×`wrong`, that team is out for this field, then
  `ctx.buzzer.arm({eligible: <names of teams not yet out>})`. First buzz (state `taken`) → that
  team becomes the current answerer, timer restarts. ✓ → +value; ✗ → −value×`wrong`, out,
  re-arm with the remaining teams. Nobody left → `lock()`. Fallback without phones: host can
  click ✓/✗ next to any team that is not out.
- "Antwort zeigen" toggles the answer (and range/credit/note); first reveal stops the timer and
  locks the buzzer (no more steals). "Song anzeigen" toggles `song`. Nothing auto-hides.
- Used fields are locked (not reopenable). A field scored by a team gets an outline in that
  team's colour. "Zurück zum Board" closes the question.
- Wishes: while no card is open, players of the team on turn may mark a field; host and players see
  the number of votes per field, the host confirms by clicking the field. Wishes are cleared when a
  card opens, the board tab or the turn changes, or the player leaves.
- Finale per board (button on the board tab): wager 0 … team score per team, entered by the team
  on its own device (blurred on the host screen until the question is shown) or by the host; wagers lock at
  "Frage zeigen", ✓/✗ per team appear after the answer is shown.
- Sounds (click, open, plus, minus, reveal, finale) as in the template, own WebAudio synth in
  the module; mute toggle in the mode header (persisted in state).
- State via ctx.save: teams [{name,color}], turn, scores, used {"b-c-q": teamIndex|null},
  finals, mute. Keys F, Q, B stay with the shell.

### mode "knockout" (Wackelkandidat)
```json
{
  "title": "Wackelkandidat: Schulhofwissen", "mode": "knockout",
  "lives": 2, "perRound": 2,
  "questions": [{"q": "…", "a": "…"}, {"q": "…", "a": "…", "hard": true}],
  "final": [{"q": "…", "a": "…"}]
}
```
- Setup with 3 to 7 players, lives and questions per round (`lives`, `perRound` = defaults).
- Round: everybody alive gets `perRound` questions in turn, host scores ✓/✗. Then all players alive
  vote in secret (own device, or the host's select boxes); nobody can vote for themselves.
  Most votes = one life lost. Tie → buzzer question for the tied players, host clicks who loses.
- Levels: if some `questions` have `hard`, every player gets easy and hard ones in turn (first lap easy,
  second hard; with one question per round the rounds alternate). Tie questions are of any level.
- Two players left: final with 5 questions each from `final`, then sudden death in pairs.
- Questions come in random order, none repeats before the pool is empty (also across
  games in the same browser, and when questions are added later).
- `ctx.live` view: `{kind:"knockout", text, sub, asked, players:[{name,color,lives}], vote:{options, voted}|null}`;
  it never contains questions, answers or who voted for whom.

Buzzer additions (apply to all modes):
- `ctx.buzzer.arm(opts?)` — `opts.eligible`: array of team names allowed to buzz, or
  omitted/null = everyone. Host command `{type:"arm", eligible}`. A buzz from a phone whose
  name is not in `eligible` is ignored.
- `ctx.setTeams(names, colors?)` — host command `{type:"teams", names, colors}`.
- State message gains `eligible: [...] | null` and `colors: [...] | null` (aligned with
  `teams`). The phone shows "Nicht freigegeben" (button disabled) when `eligible` excludes
  its name, and uses its team colour as accent when known.

### mode "feud" (Chat-Duell)
```json
{
  "title": "Demo: Umfrage-Duell", "mode": "feud",
  "teams": ["Team Rot", "Team Blau"],
  "rounds": [
    {"q": "Nenne etwas, das man auf eine Party mitbringt",
     "answers": [{"text": "Getränke", "points": 38}]}
  ],
  "final": {"questions": [
    {"q": "…", "answers": [{"text": "Blau", "points": 34, "estimated": false}]}
  ]}
}
```
- Exactly two teams. Rounds: answer cards (up to 8) revealed in any order (click or keys 1–8),
  strike `X` key/button (max 3, big red X + wrong sound), round pot = sum of revealed points,
  "Punkte an <Team>" gives the pot once per round, "Alle aufdecken", "Runde zurücksetzen",
  round tabs + ArrowLeft/ArrowRight, `S` toggles a host cheat view showing all answers.
- Finale (last tab): one player per team answers every question; host clicks a cell → picker
  with the answer list (estimated ones marked "≈"), "Nicht in den Top-Antworten · 0", "Feld
  leeren"; column sums; "Finale werten" adds both sums to the team scores once.
- Buzzer: arming happens via the shell panel (face-off); the mode arms automatically when a
  round tab is opened.
