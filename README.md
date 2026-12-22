# Packet Panic! — Expo Edition

A 75-second arcade mini game built for an expo booth: the event network is
melting down, data packets are raining from the ceiling, and you are the
last server rack standing. **Catch the data. Dodge the bugs. Beat the
booth record.**

![Menu](screenshots/01-menu.png)
![Gameplay](screenshots/02-gameplay.png)

## How to play

Rules you can learn in 3 seconds: move the server, catch the green packets,
don't catch the bugs.

| Item | Effect |
| --- | --- |
| 🟩 Data packet `</>` | **+10 points** |
| ⭐ Golden packet | **+50 points** |
| ☕ Coffee | **+3 seconds** |
| 🐛 Bug | **−1 life** (you have 3) |
| ⌃C Ctrl+C ultimate | **Clear the screen** — wipe all bugs, vacuum in every packet (once per round) |

- **Combo multiplier:** every 8 catches in a row raises your multiplier
  (x1 → x2 → … → x5). Dropping a packet or catching a bug resets it.
  At **x5** the screen erupts in code rain and neon flash so the whole
  booth can see you're on a heater.
- **Ctrl+C ultimate:** once per round, hit `Space` (or the big orange
  on-screen button) to clear every bug and vacuum in all visible packets
  for full score — the comeback play.
- **Game feel:** bug hits shake the screen for 0.2s with a synthesized
  boom, catches pop floating `+10 x3` score text, and the server leans
  into its movement with tilt inertia. The backdrop is an IDE editor
  (deep blue-black `#1e1f22`, line-number gutter, JetBrains-orange accents).
- **Difficulty ramps up:** packets fall faster and spawn more often as the
  75-second round goes on.
- **Game over:** when the timer hits zero or you lose all 3 lives. You get a
  results screen (score, best combo, catches, accuracy) with a developer
  rank — **Junior Debugger** (<500), **Senior SRE** (500–1500) or
  **Chief Architect** (>1500) — can save your 3-letter arcade initials to
  the **local booth leaderboard** (top 10, stored in `localStorage`), and
  restart with one click.
- **Controls:** `←` / `→` or `A` / `D`, mouse move, or touch slide
  (relative drag anywhere — your finger never covers the server).
  `Space` fires the Ctrl+C ultimate mid-round and starts/restarts
  otherwise; `P` / `Esc` pauses.
- **Booth admin:** press `J` + `B` + `X` together, then confirm — press
  the combo again (after releasing it) or click **Clear board** within
  5 seconds — to wipe the leaderboard between event days. A single press
  only arms the wipe and auto-cancels, so visitors can't clear the board.
- **Accuracy** counts data items only (packets + golden packets caught vs
  dropped); coffee is a time bonus and never moves the percentage.
- **Storage-safe:** if the browser blocks `localStorage`, the game still
  plays normally; only the leaderboard/mute persistence is lost, and the
  results screen says so instead of failing.

Designed for a booth queue: one round is 60–90 seconds, there is nothing to
install, and `index.html?demo=1` runs an auto-playing attract mode so the
booth screen is never idle.

## Run it

No build step, no dependencies, no network needed.

```bash
# Option 1: just open the file
open index.html            # macOS   (or double-click it)

# Option 2: any static server
npx serve .                # or: python3 -m http.server 8080
```

Then visit the page in any modern browser. Keyboard, mouse and touch all work.

## Run the tests

All game rules live in a pure, DOM-free module (`js/logic.js`), so they are
unit-tested under Node with the built-in test runner — zero dependencies:

```bash
node --test "tests/*.test.js"
# 24 tests: scoring, combo multiplier, bug/coffee effects, Ctrl+C
# ultimate, rank titles, arcade initials, board-clear combo + two-step
# confirm guard, timer (incl. no coffee revive on the expiry frame),
# difficulty ramp, item weights, AABB collision, leaderboard (incl.
# sanitizing malformed stored rows), data-only accuracy, safe storage
# with blocked/throwing storage
```

## Project structure

```
packet-panic/
├── index.html          # page, HUD, menu / pause / game-over panels
├── css/style.css       # booth theme, responsive layout
├── js/
│   ├── logic.js        # pure game rules (browser + Node, unit-tested)
│   └── game.js         # Canvas renderer, input, audio, game loop
├── tests/
│   └── logic.test.js   # node:test suite for logic.js
├── screenshots/        # menu + gameplay captures
├── docs/
│   └── SUBMISSION_CHECKLIST.md
└── .idea/              # PyCharm Professional (JetBrains) project files
```

## Built with JetBrains tools

This project was developed in **PyCharm Professional (JetBrains)** (see the committed
`.idea/` project configuration — open the folder in PyCharm Professional and it loads as
a ready-to-run web project):

- **PyCharm Professional** for editing, with its built-in inspections catching unused
  variables and implicit globals while the game loop was written.
- **PyCharm Professional's integrated Node.js test runner** to run and debug the
  `node:test` suite for `js/logic.js` without leaving the IDE.
- **PyCharm Professional's built-in web server / JavaScript debugger** to launch the
  game in Chrome and step through the spawn/collision code with breakpoints.
- **JetBrains AI Assistant** inside the IDE for code completion and for
  reviewing the difficulty-curve formulas (see `AI_SHOWCASE.md`).

## Methodology

1. **Booth-first design.** A passer-by must understand the game from 2 meters
   away: one verb (move), one goal (catch), one hazard (bugs), a visible
   timer, and a leaderboard that makes the next person want to beat the
   previous score. Round length (75s) targets the 60–90s expo sweet spot.
2. **Rules separated from rendering.** Every rule — scoring, combo,
   difficulty, collision, timer, leaderboard — is a pure function in
   `js/logic.js`, shared verbatim between the browser and the Node test
   suite. The renderer can be restyled without touching gameplay.
3. **Zero-asset art and audio.** Every sprite is drawn with Canvas paths and
   every sound is synthesized with the Web Audio API. The game is fully
   original (no third-party IP), works offline on a booth laptop, and the
   whole project is a few dozen kilobytes.
4. **Difficulty curve, tuned by formula.** Spawn interval shrinks from
   780ms to 320ms and fall speed grows from ~175px/s to ~430px/s across the
   round; both curves are unit-tested so tuning can't silently break them.
5. **Attract mode.** `?demo=1` makes the server play itself (chasing the
   soonest-landing packets, sidestepping bugs, firing its Ctrl+C ultimate
   when the screen gets dangerous) under a big **"CAN YOU BEAT THIS?"**
   banner, and auto-restarts — exactly what an unattended booth screen
   needs. `?seed=N` makes the demo deterministic for screenshots and
   video capture.

## License

MIT — see [LICENSE](LICENSE). All artwork and sounds are original and
generated in code.
