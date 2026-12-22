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

test('accuracy is caught / (caught + missed)', () => {
  const s = L.createState();
  assert.equal(L.accuracy(s), 0);
  s.caught = 9;
  s.missed = 1;
  assert.equal(L.accuracy(s), 90);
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
