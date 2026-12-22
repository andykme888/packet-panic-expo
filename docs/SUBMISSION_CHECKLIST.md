# Submission checklist — Cloud9 × JetBrains Hackathon, Category 3 (Event Mini Game)

Deadline: **2027-01-13 03:00 Beijing time**. Prizes: 1st $6,000 / 2nd $2,000,
plus a $1,000 "Best AI Use" bonus (see `../AI_SHOWCASE.md`).

## Done in this repo

- [x] Original, playable expo mini game (75s rounds, keyboard + touch,
      score / combo / difficulty ramp / results screen / local leaderboard /
      restart) — `index.html`, runs offline, no dependencies
- [x] Original assets only (Canvas-drawn sprites, synthesized audio, no
      third-party IP)
- [x] JetBrains WebStorm project configuration committed (`.idea/`)
- [x] English README with how-to-play, how-to-run, JetBrains tool usage and
      methodology
- [x] Open-source license (MIT)
- [x] Unit tests for all game rules (`node --test "tests/*.test.js"`)
- [x] Screenshots (`screenshots/01-menu.png`, `screenshots/02-gameplay.png`, `screenshots/03-gameover.png`)
- [x] AI workflow write-up for the bonus (`AI_SHOWCASE.md`)

## Still to do (needs the account holder)

- [ ] Register on Devpost for the hackathon and claim the JetBrains trial
      code; actually open the project in WebStorm with that license and take
      a screenshot of the IDE for the submission (proof of real tool use)
- [ ] Create the **public** Git repository (e.g. GitHub), push this folder,
      and confirm the repo is public and the LICENSE renders
- [ ] Host the playable demo (e.g. GitHub Pages from the same repo) and put
      the live URL in the Devpost submission + README
- [ ] Record a ≤3-minute YouTube demo: 20s pitch → one full round →
      leaderboard/restart → 30s showing WebStorm + tests running
- [ ] Fill in the Devpost project page (description from README, screenshots,
      demo link, repo link, video link) and submit **before** the deadline
- [ ] Optional polish if time allows: booth "attract mode" attract loop is
      already in (`?demo=1`); consider a shared/online leaderboard only if
      the rules allow networked features at the booth
