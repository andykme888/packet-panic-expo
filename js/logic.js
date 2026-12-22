/**
 * Packet Panic! — pure game logic.
 *
 * This module has no DOM or Canvas dependencies so the exact same code
 * runs in the browser (window.PacketLogic) and under Node for unit tests
 * (module.exports). All scoring, combo, difficulty, collision, timer and
 * leaderboard rules live here; js/game.js only renders and reads input.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PacketLogic = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = {
    /** One expo round: long enough to chase a high score, short enough for a queue. */
    roundSeconds: 75,
    startLives: 3,
    /** Coffee adds this many seconds, never above the round length. */
    coffeeBonusSeconds: 3,
    baseScores: { packet: 10, gold: 50, coffee: 0, bug: 0 },
    /** Every 8 combo raises the multiplier, capped at x5. */
    comboPerMultiplier: 8,
    maxMultiplier: 5,
    leaderboardLimit: 10,
    /** Stored names are truncated to this when a board is loaded. */
    boardNameMaxLength: 12,
    /** Ctrl+C screen-clear ultimate: one charge per round. */
    ultimatesPerRound: 1,
    /** Arcade leaderboard names are 3-letter initials. */
    initialsLength: 3
  };

  /** Fresh state for a new round. */
  function createState() {
    return {
      score: 0,
      combo: 0,
      bestCombo: 0,
      lives: CONFIG.startLives,
      timeLeft: CONFIG.roundSeconds,
      elapsed: 0,
      caught: 0,      // packets + gold + coffee caught (results-screen total)
      dataCaught: 0,  // packets + gold only — the accuracy numerator
      missed: 0,      // packets + gold that hit the floor
      bugsHit: 0,     // bugs caught (each costs a life)
      bugsDodged: 0,  // bugs that hit the floor (good!)
      ultimateLeft: CONFIG.ultimatesPerRound,
      bugsCleared: 0  // bugs wiped by the Ctrl+C ultimate
    };
  }

  /** Score multiplier for a given combo count (x1 .. x5). */
  function multiplierForCombo(combo) {
    if (combo <= 0) return 1;
    return Math.min(
      CONFIG.maxMultiplier,
      1 + Math.floor(combo / CONFIG.comboPerMultiplier)
    );
  }

  /** Points a catch is worth at the given combo (before this catch). */
  function scoreFor(type, combo) {
    var base = CONFIG.baseScores[type] || 0;
    return base * multiplierForCombo(combo);
  }

  /**
   * Weighted item picker. r is a random number in [0, 1).
   * packet 70% · bug 20% · gold 5% · coffee 5%
   */
  function pickType(r) {
    if (r < 0.70) return 'packet';
    if (r < 0.90) return 'bug';
    if (r < 0.95) return 'gold';
    return 'coffee';
  }

  /** Milliseconds between spawns; shrinks as the round goes on. */
  function spawnIntervalMs(elapsedSec) {
    return Math.max(320, 780 - elapsedSec * 7);
  }

  /** Fall speed in px/s for a newly spawned item. rand in [0, 1). */
  function fallSpeed(elapsedSec, rand) {
    var base = Math.min(430, 175 + elapsedSec * 3.4);
    return base * (0.85 + rand * 0.4);
  }

  /**
   * Apply a catch. Mutates state and returns an event describing what
   * happened so the renderer can show floating text / play a sound.
   */
  function applyCatch(state, type) {
    // Once the clock reaches zero the round is over: a coffee caught on
    // the expiry frame must not revive it, and nothing else may score.
    if (state.timeLeft <= 0) {
      return { type: type, points: 0, lifeLost: false, timeBonus: 0, ignored: true };
    }
    if (type === 'bug') {
      state.lives -= 1;
      state.combo = 0;
      state.bugsHit += 1;
      return { type: type, points: 0, lifeLost: true };
    }
    var points = scoreFor(type, state.combo);
    state.score += points;
    state.combo += 1;
    state.bestCombo = Math.max(state.bestCombo, state.combo);
    state.caught += 1;
    if (type === 'packet' || type === 'gold') state.dataCaught += 1;
    var timeBonus = 0;
    if (type === 'coffee') {
      var before = state.timeLeft;
      state.timeLeft = Math.min(
        CONFIG.roundSeconds,
        state.timeLeft + CONFIG.coffeeBonusSeconds
      );
      timeBonus = state.timeLeft - before;
    }
    return { type: type, points: points, lifeLost: false, timeBonus: timeBonus };
  }

  /** Apply an item hitting the floor. Dropping data breaks the combo. */
  function applyMiss(state, type) {
    if (type === 'packet' || type === 'gold') {
      state.combo = 0;
      state.missed += 1;
      return { type: type, comboBroken: true };
    }
    if (type === 'bug') {
      state.bugsDodged += 1;
    }
    return { type: type, comboBroken: false };
  }

  /**
   * Fire the Ctrl+C ultimate: wipe every bug on screen and vacuum in
   * every visible good item for full score (combo keeps building).
   * `types` is the list of item types currently on screen. One charge
   * per round; returns { ok: false } when the charge is already spent.
   */
  function applyUltimate(state, types) {
    if (state.timeLeft <= 0) {
      return { ok: false, points: 0, caughtCount: 0, bugsCleared: 0, events: [] };
    }
    if (state.ultimateLeft <= 0) {
      return { ok: false, points: 0, caughtCount: 0, bugsCleared: 0, events: [] };
    }
    state.ultimateLeft -= 1;
    var events = [];
    var points = 0;
    var caughtCount = 0;
    var cleared = 0;
    (types || []).forEach(function (type) {
      if (type === 'bug') {
        cleared += 1;
        state.bugsCleared += 1;
        events.push({ type: type, points: 0, cleared: true });
      } else {
        var ev = applyCatch(state, type);
        points += ev.points;
        caughtCount += 1;
        events.push(ev);
      }
    });
    return {
      ok: true,
      points: points,
      caughtCount: caughtCount,
      bugsCleared: cleared,
      events: events
    };
  }

  /** Humorous developer rank shown on the results screen. */
  function rankForScore(score) {
    if (score > 1500) {
      return {
        title: 'Chief Architect',
        subtitle: 'Hair still intact. Suspiciously calm in production.'
      };
    }
    if (score >= 500) {
      return {
        title: 'Senior SRE',
        subtitle: 'Pager survived. Coffee reserves: critical but holding.'
      };
    }
    return {
      title: 'Junior Debugger',
      subtitle: 'It works on your machine. The booth disagrees.'
    };
  }

  /**
   * Arcade-style leaderboard initials: uppercase letters/digits only,
   * max 3 characters. Anything unusable becomes 'AAA'.
   */
  function normalizeInitials(name) {
    var clean = String(name == null ? '' : name)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, CONFIG.initialsLength);
    return clean || 'AAA';
  }

  /** Hidden booth-admin combo: J + B + X held together clears the board. */
  function isBoardClearCombo(codes) {
    if (!codes) return false;
    var has = function (code) {
      return typeof codes.has === 'function' ? codes.has(code) : codes.indexOf(code) !== -1;
    };
    return has('KeyJ') && has('KeyB') && has('KeyX');
  }

  /**
   * Advance the round clock by dt seconds.
   * Returns true when this tick expired the round; the caller must end
   * the round immediately and skip movement/spawning/collisions for the
   * frame, so a same-frame coffee cannot add time back.
   */
  function tick(state, dt) {
    state.elapsed += dt;
    state.timeLeft = Math.max(0, state.timeLeft - dt);
    return state.timeLeft <= 0;
  }

  function isGameOver(state) {
    return state.timeLeft <= 0 || state.lives <= 0;
  }

  /**
   * Catch accuracy in percent, over data items only (packets + gold):
   * coffee is a time bonus, not data, so catching or dropping it never
   * moves the percentage. 0 when no data was caught or missed.
   */
  function accuracy(state) {
    var dataCaught = typeof state.dataCaught === 'number' ? state.dataCaught : 0;
    var total = dataCaught + state.missed;
    if (total === 0) return 0;
    return Math.round((dataCaught / total) * 100);
  }

  /**
   * Safe wrapper around a Web Storage-like object (or a getter for one,
   * since merely reading window.localStorage can throw when storage is
   * blocked). Every operation swallows errors: get returns null and
   * set/remove return false, so the game keeps running without storage.
   */
  function createSafeStorage(storageOrGetter) {
    function resolve() {
      return typeof storageOrGetter === 'function'
        ? storageOrGetter()
        : storageOrGetter;
    }
    return {
      get: function (key) {
        try {
          var storage = resolve();
          return storage ? storage.getItem(key) : null;
        } catch (e) { return null; }
      },
      set: function (key, value) {
        try {
          var storage = resolve();
          if (!storage) return false;
          storage.setItem(key, value);
          return true;
        } catch (e) { return false; }
      },
      remove: function (key) {
        try {
          var storage = resolve();
          if (!storage) return false;
          storage.removeItem(key);
          return true;
        } catch (e) { return false; }
      }
    };
  }

  /**
   * Two-step guard for the booth-admin leaderboard wipe. The first
   * J+B+X press only arms the wipe; it clears on a second press after
   * the combo has been released, within the timeout. Key auto-repeat
   * while the combo is held can never confirm, and an armed wipe
   * expires on its own — a visitor mashing keys cannot clear the board.
   * press(nowMs) -> 'armed' | 'pending' | 'clear'; release() notes the
   * combo is no longer held; cancel() disarms; isArmed(nowMs) reports
   * whether a confirmation is still waiting.
   */
  function createBoardClearGuard(timeoutMs) {
    var timeout = typeof timeoutMs === 'number' ? timeoutMs : 5000;
    var armedAt = null;
    var releasedSinceArm = false;
    function expired(now) {
      return armedAt !== null && now - armedAt > timeout;
    }
    return {
      press: function (now) {
        if (armedAt === null || expired(now)) {
          armedAt = now;
          releasedSinceArm = false;
          return 'armed';
        }
        if (!releasedSinceArm) return 'pending';
        armedAt = null;
        releasedSinceArm = false;
        return 'clear';
      },
      release: function () {
        if (armedAt !== null) releasedSinceArm = true;
      },
      cancel: function () {
        armedAt = null;
        releasedSinceArm = false;
      },
      isArmed: function (now) {
        if (expired(now)) {
          armedAt = null;
          releasedSinceArm = false;
        }
        return armedAt !== null;
      }
    };
  }

  /**
   * Axis-aligned bounding-box collision between a falling item and the
   * catcher. Boxes are {x, y, w, h} with x/y at the top-left corner.
   */
  function collides(a, b) {
    return (
      a.x < b.x + b.w &&
      a.x + a.w > b.x &&
      a.y < b.y + b.h &&
      a.y + a.h > b.y
    );
  }

  /**
   * Validate a leaderboard loaded from storage. The stored JSON is
   * untrusted (older versions, manual edits, partial writes): rows that
   * are not plain objects with a non-empty string name and a finite
   * numeric score are dropped, names are trimmed/truncated and scores
   * floored at 0, so rendering can never trip over a null or malformed
   * row. Valid rows come back sorted by score, trimmed to the limit.
   */
  function sanitizeBoard(board, limit) {
    var max = limit || CONFIG.leaderboardLimit;
    if (!Array.isArray(board)) return [];
    var rows = [];
    board.forEach(function (row) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return;
      if (typeof row.name !== 'string') return;
      var name = row.name.trim().slice(0, CONFIG.boardNameMaxLength);
      if (!name) return;
      if (typeof row.score !== 'number' || !isFinite(row.score)) return;
      var clean = { name: name, score: Math.max(0, Math.floor(row.score)) };
      if (typeof row.date === 'string') clean.date = row.date.slice(0, 40);
      rows.push(clean);
    });
    rows.sort(function (a, b) { return b.score - a.score; });
    return rows.slice(0, max);
  }

  /**
   * Insert an entry into a leaderboard array (descending score, stable
   * for ties) and trim it to the limit. Returns a new array. Existing
   * rows are sanitized first; the entry itself is inserted as-is (the
   * caller keeps a reference to find its rank), unless it is malformed,
   * in which case only the sanitized board comes back.
   */
  function addScoreEntry(board, entry, limit) {
    var max = limit || CONFIG.leaderboardLimit;
    var next = sanitizeBoard(board, max);
    if (!entry || typeof entry.name !== 'string' ||
        typeof entry.score !== 'number' || !isFinite(entry.score)) {
      return next;
    }
    var index = next.findIndex(function (row) { return entry.score > row.score; });
    if (index === -1) index = next.length;
    next.splice(index, 0, entry);
    return next.slice(0, max);
  }

  return {
    CONFIG: CONFIG,
    createState: createState,
    multiplierForCombo: multiplierForCombo,
    scoreFor: scoreFor,
    pickType: pickType,
    spawnIntervalMs: spawnIntervalMs,
    fallSpeed: fallSpeed,
    applyCatch: applyCatch,
    applyMiss: applyMiss,
    applyUltimate: applyUltimate,
    rankForScore: rankForScore,
    normalizeInitials: normalizeInitials,
    isBoardClearCombo: isBoardClearCombo,
    createSafeStorage: createSafeStorage,
    createBoardClearGuard: createBoardClearGuard,
    tick: tick,
    isGameOver: isGameOver,
    accuracy: accuracy,
    collides: collides,
    sanitizeBoard: sanitizeBoard,
    addScoreEntry: addScoreEntry
  };
});
