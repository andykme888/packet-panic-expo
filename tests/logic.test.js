/**
 * Unit tests for the pure game logic (js/logic.js).
 * Run with:  node --test tests/
 * No dependencies — uses Node's built-in test runner.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/logic.js');

test('a new round starts with 75s, 3 lives and zero score', () => {
  const s = L.createState();
  assert.equal(s.timeLeft, 75);
  assert.equal(s.lives, 3);
  assert.equal(s.score, 0);
  assert.equal(s.combo, 0);
  assert.equal(L.isGameOver(s), false);
});

test('multiplier grows every 8 combo and caps at x5', () => {
  assert.equal(L.multiplierForCombo(0), 1);
  assert.equal(L.multiplierForCombo(7), 1);
  assert.equal(L.multiplierForCombo(8), 2);
  assert.equal(L.multiplierForCombo(16), 3);
  assert.equal(L.multiplierForCombo(32), 5);
  assert.equal(L.multiplierForCombo(500), 5);
});

test('catching packets scores base points times the multiplier', () => {
  const s = L.createState();
  let ev = L.applyCatch(s, 'packet');
  assert.equal(ev.points, 10);
  assert.equal(s.score, 10);
  assert.equal(s.combo, 1);

  s.combo = 8; // next catch is worth x2
  ev = L.applyCatch(s, 'gold');
  assert.equal(ev.points, 100);
  assert.equal(s.score, 110);
  assert.equal(s.bestCombo, 9);
});

test('catching a bug costs a life and resets the combo', () => {
  const s = L.createState();
  s.combo = 12;
  const ev = L.applyCatch(s, 'bug');
  assert.equal(ev.lifeLost, true);
  assert.equal(s.lives, 2);
  assert.equal(s.combo, 0);
  assert.equal(s.bugsHit, 1);
});

test('coffee adds 3 seconds but never above the round length', () => {
  const s = L.createState();
  s.timeLeft = 40;
  const ev = L.applyCatch(s, 'coffee');
  assert.equal(s.timeLeft, 43);
  assert.equal(ev.timeBonus, 3);

  s.timeLeft = 74;
  const capped = L.applyCatch(s, 'coffee');
  assert.equal(s.timeLeft, 75);
  assert.equal(capped.timeBonus, 1);
});

test('dropping a packet breaks the combo; dodging a bug does not', () => {
  const s = L.createState();
  s.combo = 9;
  assert.equal(L.applyMiss(s, 'packet').comboBroken, true);
  assert.equal(s.combo, 0);
  assert.equal(s.missed, 1);

  s.combo = 5;
  assert.equal(L.applyMiss(s, 'bug').comboBroken, false);
  assert.equal(s.combo, 5);
  assert.equal(s.bugsDodged, 1);
});

test('timer counts down and ends the round at zero', () => {
  const s = L.createState();
  L.tick(s, 74.5);
  assert.equal(L.isGameOver(s), false);
  L.tick(s, 1);
  assert.equal(s.timeLeft, 0);
  assert.equal(L.isGameOver(s), true);
});

test('losing all lives ends the round', () => {
  const s = L.createState();
  L.applyCatch(s, 'bug');
  L.applyCatch(s, 'bug');
  assert.equal(L.isGameOver(s), false);
  L.applyCatch(s, 'bug');
  assert.equal(s.lives, 0);
  assert.equal(L.isGameOver(s), true);
});

test('difficulty ramps: faster spawns and faster falls over time', () => {
  assert.ok(L.spawnIntervalMs(60) < L.spawnIntervalMs(0));
  assert.equal(L.spawnIntervalMs(1000), 320); // floor
  assert.ok(L.fallSpeed(60, 0.5) > L.fallSpeed(0, 0.5));
  assert.ok(L.fallSpeed(1000, 1) <= 430 * 1.25); // capped base speed
});

test('item picker respects the weighted bands', () => {
  assert.equal(L.pickType(0.0), 'packet');
  assert.equal(L.pickType(0.69), 'packet');
  assert.equal(L.pickType(0.70), 'bug');
  assert.equal(L.pickType(0.89), 'bug');
  assert.equal(L.pickType(0.90), 'gold');
  assert.equal(L.pickType(0.95), 'coffee');
  assert.equal(L.pickType(0.999), 'coffee');
});

test('collision is a standard AABB test', () => {
  const catcher = { x: 100, y: 556, w: 112, h: 26 };
  assert.equal(L.collides({ x: 130, y: 540, w: 48, h: 38 }, catcher), true);
  assert.equal(L.collides({ x: 0, y: 540, w: 48, h: 38 }, catcher), false);
  assert.equal(L.collides({ x: 130, y: 400, w: 48, h: 38 }, catcher), false);
  // Touching edges do not count as a catch.
  assert.equal(L.collides({ x: 52, y: 556, w: 48, h: 38 }, catcher), false);
});

test('leaderboard inserts in score order and trims to the limit', () => {
  let board = [];
  board = L.addScoreEntry(board, { name: 'A', score: 100 });
  board = L.addScoreEntry(board, { name: 'B', score: 300 });
  board = L.addScoreEntry(board, { name: 'C', score: 200 });
  assert.deepEqual(board.map((r) => r.name), ['B', 'C', 'A']);

  for (let i = 0; i < 12; i++) {
    board = L.addScoreEntry(board, { name: 'P' + i, score: i });
  }
  assert.equal(board.length, 10);
  assert.equal(board[0].score, 300);
});

test('accuracy counts data packets + gold only, never coffee', () => {
  const s = L.createState();
  assert.equal(L.accuracy(s), 0);
  for (let i = 0; i < 9; i++) L.applyCatch(s, 'packet');
  L.applyMiss(s, 'packet');
  assert.equal(L.accuracy(s), 90);
  // Coffee is a time bonus: catching or dropping it must not move accuracy.
  L.applyCatch(s, 'coffee');
  L.applyCatch(s, 'coffee');
  L.applyMiss(s, 'coffee');
  assert.equal(s.caught, 11, 'results-screen catch total still includes coffee');
  assert.equal(s.dataCaught, 9);
  assert.equal(s.missed, 1);
  assert.equal(L.accuracy(s), 90);
  L.applyCatch(s, 'gold');
  assert.equal(L.accuracy(s), 91); // 10 / 11
});

test('Ctrl+C ultimate clears bugs and vacuums good items, once per round', () => {
  const s = L.createState();
  assert.equal(s.ultimateLeft, 1);
  const res = L.applyUltimate(s, ['packet', 'bug', 'gold', 'bug', 'coffee']);
  assert.equal(res.ok, true);
  assert.equal(res.bugsCleared, 2);
  assert.equal(res.caughtCount, 3);
  // packet 10 (x1) + gold 50 (x1, combo 1) + coffee 0; combo kept building.
  assert.equal(res.points, 60);
  assert.equal(s.score, 60);
  assert.equal(s.combo, 3);
  assert.equal(s.lives, 3, 'cleared bugs cost no lives');
  assert.equal(s.bugsCleared, 2);
  assert.equal(s.ultimateLeft, 0);

  const again = L.applyUltimate(s, ['packet', 'bug']);
  assert.equal(again.ok, false);
  assert.equal(s.score, 60, 'spent ultimate changes nothing');
  assert.equal(s.combo, 3);
});

test('ultimate respects the combo multiplier and coffee cap', () => {
  const s = L.createState();
  s.combo = 8; // x2
  s.timeLeft = 74;
  const res = L.applyUltimate(s, ['packet', 'coffee']);
  assert.equal(res.points, 20);
  assert.equal(s.timeLeft, 75, 'coffee from ultimate still capped');
});

test('rank titles follow the 500 / 1500 score bands', () => {
  assert.equal(L.rankForScore(0).title, 'Junior Debugger');
  assert.equal(L.rankForScore(499).title, 'Junior Debugger');
  assert.equal(L.rankForScore(500).title, 'Senior SRE');
  assert.equal(L.rankForScore(1500).title, 'Senior SRE');
  assert.equal(L.rankForScore(1501).title, 'Chief Architect');
  assert.ok(L.rankForScore(2000).subtitle.length > 0);
});

test('leaderboard initials are 3 uppercase arcade characters', () => {
  assert.equal(L.normalizeInitials('alex'), 'ALE');
  assert.equal(L.normalizeInitials('a b!'), 'AB');
  assert.equal(L.normalizeInitials('x9z-42'), 'X9Z');
  assert.equal(L.normalizeInitials(''), 'AAA');
  assert.equal(L.normalizeInitials(null), 'AAA');
  assert.equal(L.normalizeInitials('!!!'), 'AAA');
});

test('board-clear combo needs J, B and X together', () => {
  assert.equal(L.isBoardClearCombo(['KeyJ', 'KeyB', 'KeyX']), true);
  assert.equal(L.isBoardClearCombo(new Set(['KeyX', 'KeyJ', 'KeyB', 'KeyA'])), true);
  assert.equal(L.isBoardClearCombo(['KeyJ', 'KeyB']), false);
  assert.equal(L.isBoardClearCombo([]), false);
  assert.equal(L.isBoardClearCombo(null), false);
});

test('a full simulated round stays consistent', () => {
  const s = L.createState();
  // 75 seconds of play in 0.5s steps, catching a packet every step.
  for (let t = 0; t < 150 && !L.isGameOver(s); t++) {
    L.tick(s, 0.5);
    L.applyCatch(s, 'packet');
  }
  assert.equal(s.timeLeft, 0);
  assert.ok(s.score > 150 * 10, 'combo multiplier should boost the score');
  assert.equal(s.bestCombo, s.caught);
});

test('coffee on the expiry frame cannot revive a finished round', () => {
  const s = L.createState();
  s.timeLeft = 0.1;
  assert.equal(L.tick(s, 0.2), true, 'tick reports expiry');
  assert.equal(s.timeLeft, 0);
  const ev = L.applyCatch(s, 'coffee');
  assert.equal(ev.ignored, true);
  assert.equal(s.timeLeft, 0, 'no +3s after the clock hit zero');
  assert.equal(s.score, 0);
  assert.equal(s.combo, 0);
  assert.equal(s.caught, 0);
  assert.equal(L.isGameOver(s), true);
  // The ultimate is likewise dead once time is up, and stays unspent.
  assert.equal(L.applyUltimate(s, ['coffee', 'packet']).ok, false);
  assert.equal(s.ultimateLeft, 1);
  // A tick that does not expire reports false and play continues.
  const s2 = L.createState();
  assert.equal(L.tick(s2, 10), false);
  assert.equal(L.applyCatch(s2, 'coffee').timeBonus, 3);
});

test('safe storage swallows blocked/throwing storage', () => {
  const throwing = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('quota'); },
    removeItem() { throw new Error('blocked'); }
  };
  const safe = L.createSafeStorage(throwing);
  assert.equal(safe.get('k'), null);
  assert.equal(safe.set('k', 'v'), false);
  assert.equal(safe.remove('k'), false);
  // Even resolving window.localStorage itself may throw.
  const safeGetter = L.createSafeStorage(() => { throw new Error('denied'); });
  assert.equal(safeGetter.get('k'), null);
  assert.equal(safeGetter.set('k', 'v'), false);
  assert.equal(safeGetter.remove('k'), false);
  assert.equal(L.createSafeStorage(null).get('k'), null);
  // Healthy storage passes through untouched.
  const mem = new Map();
  const ok = L.createSafeStorage({
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k)
  });
  assert.equal(ok.set('a', '1'), true);
  assert.equal(ok.get('a'), '1');
  assert.equal(ok.remove('a'), true);
  assert.equal(ok.get('a'), null);
});

test('board-clear guard needs a released second press within 5s', () => {
  const g = L.createBoardClearGuard(5000);
  assert.equal(g.press(0), 'armed');
  assert.equal(g.isArmed(100), true);
  // Holding the combo (key auto-repeat) never confirms.
  assert.equal(g.press(500), 'pending');
  assert.equal(g.press(1000), 'pending');
  g.release();
  assert.equal(g.press(1500), 'clear');
  assert.equal(g.isArmed(1600), false);
  // An armed wipe expires: a late press only re-arms.
  assert.equal(g.press(10000), 'armed');
  g.release();
  assert.equal(g.press(16001), 'armed', 'expired arm does not clear');
  assert.equal(g.isArmed(16002), true);
  // Cancel disarms immediately.
  g.cancel();
  assert.equal(g.isArmed(16003), false);
  assert.equal(g.press(17000), 'armed');
});

test('sanitizeBoard drops malformed stored rows and clamps the rest', () => {
  const dirty = [
    null,
    undefined,
    'AAA',
    42,
    ['AAA', 100],
    { score: 100 },                    // missing name
    { name: 42, score: 100 },          // name not a string
    { name: '   ', score: 100 },       // blank name
    { name: 'NAN', score: NaN },
    { name: 'INF', score: Infinity },
    { name: 'STR', score: '900' },     // score not a number
    { name: 'NOPE' },                  // missing score
    { name: '  ACE  ', score: 300.9, date: '2026-12-22' },
    { name: 'VERYLONGNAMEEXCEEDS', score: 500 },
    { name: 'NEG', score: -50 },
    { name: 'BOB', score: 200, date: 12345 }
  ];
  const board = L.sanitizeBoard(dirty);
  assert.deepEqual(board.map((r) => r.name),
    ['VERYLONGNAME', 'ACE', 'BOB', 'NEG']);
  assert.deepEqual(board.map((r) => r.score), [500, 300, 200, 0]);
  assert.equal(board[1].date, '2026-12-22', 'string date kept');
  assert.equal(board[2].date, undefined, 'non-string date dropped');
  // Non-array storage content is an empty board, never a crash.
  assert.deepEqual(L.sanitizeBoard(null), []);
  assert.deepEqual(L.sanitizeBoard('board'), []);
  assert.deepEqual(L.sanitizeBoard({ name: 'ACE', score: 1 }), []);
  // Limit applies after sorting.
  assert.equal(L.sanitizeBoard(dirty, 2).length, 2);
  assert.equal(L.sanitizeBoard(dirty, 2)[0].score, 500);
});

test('addScoreEntry survives a corrupt stored board', () => {
  const entry = { name: 'YOU', score: 250 };
  const board = L.addScoreEntry(
    [null, { name: 'ACE', score: 300 }, { name: 'BAD', score: NaN }, 'junk'],
    entry
  );
  assert.deepEqual(board.map((r) => r.name), ['ACE', 'YOU']);
  assert.equal(board.indexOf(entry), 1, 'entry reference kept for rank lookup');
  // A malformed entry inserts nothing but still returns a clean board.
  const clean = L.addScoreEntry([{ name: 'ACE', score: 300 }, null],
    { name: 'YOU', score: NaN });
  assert.deepEqual(clean, [{ name: 'ACE', score: 300 }]);
});
