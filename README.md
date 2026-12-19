# PartyQuiz

A party-quiz engine for game nights and streams: the host screen runs in a browser on the TV or
beamer, and every player uses their phone as a buzzer. No app install, no account, no server —
it is a static site, and the phones talk to the host browser directly over WebRTC.

**Live demo:** https://leonard1967.github.io/party-quiz/ (UI text is German)

| Host screen: turnboard mode | Phone buzzer |
|---|---|
| ![Turnboard mode on the host screen](docs/screenshots/board.png) | <img src="docs/screenshots/phone.jpg" alt="Phone buzzer" width="220"> |

| Player's screen on a PC: live board, wishes and buzzer |
|---|
| ![Live board on a player's PC](docs/screenshots/player-board.png) |

| Quiz picker with room code and QR | Feud mode |
|---|---|
| ![Quiz picker](docs/screenshots/picker.png) | ![Feud mode](docs/screenshots/feud.png) |

| Knockout mode: secret vote |
|---|
| ![Knockout mode, vote](docs/screenshots/knockout.png) |

## How to play

1. Open the site on the PC that drives the TV and pick a quiz.
2. Players scan the QR code (or open the link and type the 6-letter room code) and pick their
   team name.
3. Open a question: the buzzers unlock automatically (in turnboard mode only for steals after a
   wrong answer). The first phone to buzz wins, the host sees
   the full order with time gaps, scores the answer and moves on.

**Playing online (turnboard mode):** send the link ("Link kopieren"). On a PC every player sees the
board live, the team on turn clicks the field it wants, the host confirms by opening it, and the
other teams steal with the space bar. Answers reach the players only when the host reveals them.
The host can throw players out ("Mitspieler") or create a new room code.

## Game modes

| Mode | What it is |
|---|---|
| **Turnboard** | Turn-based board (used by the "Quiz zwei Boards" quiz): set up teams with names and colours, a rules screen, then teams take turns picking fields. The team on turn answers first against a 45-second timer; after a wrong answer the other teams steal by phone buzzer, and only teams that have not yet answered that field can buzz. Two boards, each with its own wager finale. |
| **Board** | Grid of categories × values. Opened fields grey out, answers are revealed on demand, per-team +/− scoring, multiple boards, optional Final round with wagers. Two colour themes: blue/gold and navy/red. |
| **Feud** | Survey-duel board ("we asked 100 people…"): top answers with points, reveal in any order, strikes, round pot, and a two-player finale with an answer picker. |
| **Knockout** | "Wackelkandidat", 3 to 7 players with lives: questions in turn, then a secret vote on the players' own devices decides who loses a life. A tie goes to a buzzer question, the last two play a final. |

The bundled survey quizzes use made-up points, not a real survey.

## Quiz format

Every quiz is a folder with one `quiz.json` plus optional images in `img/`, so a new quiz needs no
code. Five original quizzes ship with the site. Your own can stay on your disk: load the folder with
**"Eigenes Quiz laden (Ordner)"**. It is read in the browser and never uploaded.

A minimal survey quiz:

```json
{
  "title": "Mein Quiz",
  "created": "2026-12-19",
  "mode": "feud",
  "teams": ["Team Rot", "Team Blau"],
  "rounds": [
    { "q": "Nenne etwas, das man auf eine Party mitbringt",
      "answers": [{ "text": "Getränke", "points": 60 }, { "text": "Chips", "points": 40 }] }
  ]
}
```

`mode` is `turnboard`, `board`, `feud` or `knockout`. All fields of every mode are described in
[CONTRACT.md](CONTRACT.md#quiz-files).

## Tech

- Plain HTML/CSS/JavaScript (ES modules), no framework and no build step.
- **WebRTC data channels via [PeerJS](https://peerjs.com/)**: the host browser is the authority for
  game state and the buzzer race; buzz order is decided by arrival time at the host. PeerJS's free
  public broker is only used to set up the connection. If no direct connection is possible (VPN,
  strict router), the data goes through a TURN relay (metered.ca free plan, `public/js/ice.js`).
- Host keeps the room code across reloads, phones reconnect automatically, game state persists in
  `localStorage`.
- Sounds are synthesised with the Web Audio API — no audio files.
- Deployed to GitHub Pages by a GitHub Actions workflow (`.github/workflows/pages.yml`).

## Run locally

```powershell
npm install
npm start
```

Then open http://localhost:8080/. For phones on the same Wi-Fi, open the host page via the PC's
LAN address (e.g. `http://192.168.x.y:8080/`) so the QR code points somewhere the phones can reach.

## Project layout

```
public/            the whole site (deployed as-is)
  index.html       host app: quiz picker + game shell
  phone.html       phone buzzer
  js/              shell, PeerJS host/client, sounds
  modes/           one module per game mode (turnboard, board, feud, knockout)
  quizzes/         bundled quizzes + index.json
  vendor/          PeerJS and qrcode-generator (MIT)
tools/             local dev server and one-off importers for older quiz decks
```

## License

Bundled libraries keep their own licenses (see `public/vendor/*.LICENSE`).

Image credits in "Quiz zwei Boards" and "Quiz zwei Boards 2": Irish Coffee photo: Foto: Marler, Wikimedia Commons
(commons.wikimedia.org/wiki/File:Irish_Coffee.jpg), Lizenz CC BY-SA 3.0, zugeschnitten. The flags
and country outlines are public domain (Wikimedia Commons / Natural Earth).
