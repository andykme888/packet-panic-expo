# AI Showcase — How Packet Panic! was built with AI in the loop

*For the Cloud9 × JetBrains Hackathon "Best AI Use" bonus: an honest account
of where AI actually helped, where it didn't, and how every AI suggestion was
verified before it shipped.*

## The one-sentence version

A human designed the booth experience and owned every gameplay decision; AI
(an AI pair-programming agent, with a second AI model reviewing the design)
accelerated implementation, test writing and tuning — and nothing AI produced
was trusted until a unit test or a screenshot proved it. The finished project
was opened, verified and tested in PyCharm Professional (JetBrains) — the
`Logic tests (Node)` run configuration executed inside the IDE with
24/24 tests passing; see `screenshots/06-pycharm.jpg` and
`screenshots/07-pycharm-tests.jpg`.

## Workflow, step by step

### 1. Concept selection — human-led, AI as a sounding board
The constraint set came first: 60–90 second rounds, rules readable in
3 seconds, keyboard + touch, zero install, original IP. Several concepts
were sketched (rhythm tapper, bug-squash grid, falling-object catcher).
The falling-packet catcher won because it needs exactly one input axis —
anyone in a queue can play it without instructions. AI helped enumerate
failure modes for each concept (e.g. "a grid game needs precise tapping,
bad for a standing crowd"), but the final pick and the theme — catching
data packets, dodging bugs, coffee as a time bonus — were human calls.

### 2. Architecture — AI-proposed, human-approved
The key structural decision was splitting the game into a **pure logic
module** (`js/logic.js`, no DOM) and a **renderer** (`js/game.js`). AI
proposed this split specifically so the rules could be unit-tested under
Node; the human approved it because it also makes the difficulty curve
safe to tune. The UMD wrapper (same file in browser and Node) came from
that discussion.

### 3. Implementation — AI-written, screenshot-verified
The Canvas renderer, particle system, synthesized Web Audio sounds and
input handling were drafted by the AI pair-programming agent. AI was most
useful for repetitive drawing code (bug legs, server-rack lights) and least
useful for game feel — catch-box size, catcher speed and shake magnitude
were all tuned after playtesting against screenshots. The finished project
was then opened in **PyCharm Professional (JetBrains)**, where the committed
`.idea/` configuration loads it as a ready-to-run web project, and the
`Logic tests (Node)` run configuration was executed inside the IDE:
24 tests, 24 passing, exit code 0 (`screenshots/06-pycharm.jpg`,
`screenshots/07-pycharm-tests.jpg`).

### 4. Tests — AI-drafted, human-audited
AI drafted the `node:test` suite from the logic module's API. Every test
was then read line by line: two assertions initially encoded the *wrong*
expected behavior (combo multiplier applied after increment; coffee
bonus uncapped). Fixing the tests forced the rules to be stated
precisely — the test suite became the spec. Final: **24 tests, all
passing**, covering scoring, combo, lives, timer, difficulty ramp,
collision, leaderboard ordering and malformed-storage sanitizing, the
Ctrl+C ultimate, rank titles, arcade initials and a full simulated
round.

### 5. Difficulty tuning — formula first, vibes second
Spawn interval (780ms → 320ms) and fall speed (~175 → ~430 px/s) are
closed-form functions of elapsed time, unit-tested for monotonicity and
caps. AI suggested the initial slopes; playtesting showed the last
15 seconds were unfair with 20% bugs, so bug weight and the speed cap
were adjusted by hand. The formulas in `logic.js` are the single source
of truth — no magic numbers hide in the renderer.

### 6. Verification — screenshots, not trust
A deterministic demo mode (`?demo=1&seed=42`) was added so the game can
play itself identically every run. That made automated screenshot
capture with headless Chrome possible: menu and mid-game frames in
`screenshots/` are real captures of the shipped code, used to check
layout, HUD readability and item visibility at booth distance.

### 7. Design review round — AI as critic, human as editor
After the first playable build, an AI design review scored the game
7/10 ("classic catcher, not enough booth spectacle") and proposed a
concrete upgrade list. The human picked which suggestions shipped:
IDE-dark editor backdrop with JetBrains-orange accents, screen shake +
floating score text + tilt inertia for game feel, a once-per-round
**Ctrl+C screen-clear ultimate**, developer rank titles on the results
screen, a "CAN YOU BEAT THIS?" attract-mode banner, relative touch-slide
controls (finger never covers the server), and arcade 3-letter initials
with a hidden admin board-reset combo. Every new rule landed in
`logic.js` with unit tests first; purely visual changes were verified
with fresh headless-Chrome screenshots before/after.

## What AI was *not* used for

- **No generated art assets.** Every sprite is hand-coded Canvas paths;
  every sound is a synthesized oscillator. This keeps the game 100%
  original-IP and a few dozen kilobytes.
- **No gameplay decisions by fiat.** Round length, item weights, combo
  thresholds and the leaderboard format were human decisions, informed
  but not made by AI.
- **No unverified code.** If it wasn't covered by a test or visible in a
  screenshot, it didn't ship.

## Time saved (honest estimate)

Boilerplate, drawing code and the first test draft: roughly half a day
saved. Concept, tuning and verification took just as long as they would
have without AI — which is exactly where a human should spend the time.
