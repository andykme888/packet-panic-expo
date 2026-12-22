/**
 * Packet Panic! — renderer, input and game loop.
 *
 * All rules (scoring, combo, difficulty, collision, timer, leaderboard)
 * live in js/logic.js and are unit-tested under Node. This file only
 * draws the scene on Canvas, reads keyboard / mouse / touch input and
 * drives the requestAnimationFrame loop. No external assets: every
 * sprite is drawn with Canvas paths and every sound is synthesized
 * with the Web Audio API, so the game runs fully offline.
 */
(function () {
  'use strict';

  var L = window.PacketLogic;
  var W = 960;
  var H = 640;
  var FLOOR_Y = 604;
  var ITEM_W = 48;
  var ITEM_H = 38;

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');

  var els = {
    score: document.getElementById('hud-score'),
    combo: document.getElementById('hud-combo'),
    time: document.getElementById('hud-time'),
    timeFill: document.getElementById('time-bar-fill'),
    lives: document.getElementById('hud-lives'),
    menu: document.getElementById('panel-menu'),
    pause: document.getElementById('panel-pause'),
    over: document.getElementById('panel-over'),
    overTitle: document.getElementById('over-title'),
    statScore: document.getElementById('stat-score'),
    statCombo: document.getElementById('stat-combo'),
    statCaught: document.getElementById('stat-caught'),
    statAccuracy: document.getElementById('stat-accuracy'),
    boardMenu: document.getElementById('board-menu'),
    boardOver: document.getElementById('board-over'),
    saveForm: document.getElementById('save-form'),
    playerName: document.getElementById('player-name'),
    saveNote: document.getElementById('save-note'),
    btnSave: document.getElementById('btn-save'),
    ultimate: document.getElementById('hud-ultimate'),
    btnUltimate: document.getElementById('btn-ultimate'),
    rankTitle: document.getElementById('rank-title'),
    rankSubtitle: document.getElementById('rank-subtitle'),
    srStatus: document.getElementById('sr-status'),
    adminConfirm: document.getElementById('admin-confirm'),
    btnAdminClear: document.getElementById('btn-admin-clear'),
    btnAdminCancel: document.getElementById('btn-admin-cancel')
  };

  /* JetBrains-flavoured palette (IDE dark + orange accent). */
  var COLORS = {
    bg: '#1e1f22', accent: '#fc7533', packet: '#50fa7b',
    gold: '#f1fa8c', bug: '#ff5555', coffee: '#38bdf8'
  };

  /* ---------------------------------------------------------- *
   * Optional deterministic RNG for demos / screenshots:
   *   index.html?demo=1&seed=42  -> auto-playing attract mode
   * ---------------------------------------------------------- */
  var params = new URLSearchParams(window.location.search);
  var demoMode = params.get('demo') === '1';
  var rng = Math.random;
  if (params.get('seed')) {
    var seed = parseInt(params.get('seed'), 10) || 1;
    rng = function () { // mulberry32
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ------------------------- state ------------------------- */
  var mode = 'menu'; // menu | playing | paused | over
  var state = L.createState();
  var items = [];
  var particles = [];
  var floaters = [];
  var catcher = { x: W / 2 - 60, y: 556, w: 120, h: 40, vx: 0 };
  var keys = {};
  var pointerX = null;
  var spawnAcc = 0;
  var shake = 0;
  var shakeT = 0;          // seconds of screen shake left (bug hit = 0.2s)
  var flashT = 0;          // ultimate / x5 neon flash timer
  var codeRain = [];       // falling glyphs while combo multiplier is x5
  var rainAcc = 0;
  var catcherVx = 0;       // px/s, drives the tilt inertia
  var lastTouchX = null;   // relative touch-slide tracking
  var beatAcc = 0;         // light background pulse scheduler
  var savedThisRound = false;
  var lastSavedIndex = -1;
  var bgTime = 0;

  /* ------------------- safe storage / a11y ------------------- */
  // Storage can be blocked or throw (private mode, quota, disabled
  // cookies): every read/write goes through this wrapper so the game
  // always boots and plays; only persistence is lost.
  var storage = L.createSafeStorage(function () { return window.localStorage; });

  // Key state changes only (round start/end, life lost, ultimate) are
  // announced; the per-frame HUD is deliberately not a live region.
  function announce(message) {
    if (!els.srStatus) return;
    els.srStatus.textContent = '';
    window.setTimeout(function () { els.srStatus.textContent = message; }, 30);
  }

  /* ------------------------- audio ------------------------- */
  var audioCtx = null;
  var muted = storage.get('packet-panic-muted') === '1';
  var muteBtn = document.getElementById('btn-mute');
  muteBtn.textContent = muted ? '🔇' : '🔊';

  function ensureAudio() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  function beep(freq, dur, type, vol, slideTo) {
    if (muted) return;
    try {
      var ac = ensureAudio();
      var osc = ac.createOscillator();
      var gain = ac.createGain();
      osc.type = type || 'square';
      osc.frequency.setValueAtTime(freq, ac.currentTime);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), ac.currentTime + dur);
      }
      gain.gain.setValueAtTime(vol || 0.05, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
      osc.connect(gain).connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + dur);
    } catch (e) { /* audio is a nice-to-have; never break the game */ }
  }

  /* Bug boom: low sine drop + filtered noise burst. */
  function boom() {
    if (muted) return;
    beep(130, 0.32, 'sine', 0.16, 38);
    try {
      var ac = ensureAudio();
      var len = Math.floor(ac.sampleRate * 0.18);
      var buffer = ac.createBuffer(1, len, ac.sampleRate);
      var data = buffer.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      var src = ac.createBufferSource();
      src.buffer = buffer;
      var filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      var gain = ac.createGain();
      gain.gain.setValueAtTime(0.14, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.18);
      src.connect(filter).connect(gain).connect(ac.destination);
      src.start();
    } catch (e) { /* ignore */ }
  }

  var sounds = {
    packet: function () { beep(660 + Math.min(state.combo, 24) * 18, 0.09, 'square', 0.05); },
    gold: function () { // bright two-note ding
      beep(1568, 0.12, 'triangle', 0.09);
      setTimeout(function () { beep(2093, 0.2, 'triangle', 0.09); }, 65);
    },
    coffee: function () { beep(520, 0.1, 'sine', 0.07); setTimeout(function () { beep(780, 0.16, 'sine', 0.07); }, 80); },
    bug: function () { boom(); },
    ultimate: function () { // rising sweep + chord hit
      beep(220, 0.38, 'sawtooth', 0.07, 1320);
      setTimeout(function () { beep(880, 0.25, 'triangle', 0.1); beep(1108, 0.25, 'triangle', 0.08); }, 160);
    },
    beat: function (step) { // very light background pulse, expo-friendly
      if (step % 2 === 0) beep(98, 0.09, 'sine', 0.028, 70);
      else beep(6200, 0.03, 'square', 0.006);
    },
    over: function () { [523, 659, 784, 1046].forEach(function (f, i) { setTimeout(function () { beep(f, 0.18, 'triangle', 0.07); }, i * 130); }); }
  };

  /* ---------------------- leaderboard ---------------------- */
  var BOARD_KEY = 'packet-panic-board-v1';

  function loadBoard() {
    try {
      var raw = storage.get(BOARD_KEY);
      var board = raw ? JSON.parse(raw) : [];
      // Stored rows are untrusted: drop null/malformed rows and clamp
      // name/score so renderBoard can access row.name/row.score safely.
      return L.sanitizeBoard(board);
    } catch (e) { return []; }
  }

  function renderBoard(listEl, highlightIndex) {
    var board = loadBoard();
    listEl.innerHTML = '';
    if (board.length === 0) {
      var empty = document.createElement('li');
      empty.className = 'lb-empty';
      empty.textContent = 'No scores yet — be the first on the booth board!';
      listEl.appendChild(empty);
      return;
    }
    board.forEach(function (row, i) {
      var li = document.createElement('li');
      if (i === highlightIndex) li.className = 'me';
      var name = document.createElement('span');
      name.className = 'lb-name';
      name.textContent = row.name;
      var score = document.createElement('span');
      score.className = 'lb-score';
      score.textContent = row.score;
      li.appendChild(name);
      li.appendChild(score);
      listEl.appendChild(li);
    });
  }

  /* ------------------------ HUD ------------------------ */
  function updateHud() {
    els.score.textContent = state.score;
    var mult = L.multiplierForCombo(state.combo);
    els.combo.textContent = state.combo > 0 ? state.combo + ' · x' + mult : 'x1';
    els.combo.className = 'hud-value' + (mult >= 3 ? ' hot' : '');
    var t = Math.ceil(state.timeLeft);
    els.time.textContent = t;
    els.time.className = 'hud-value' + (t <= 10 && mode === 'playing' ? ' low' : '');
    els.timeFill.style.width = (state.timeLeft / L.CONFIG.roundSeconds * 100) + '%';
    els.lives.textContent = '♥'.repeat(Math.max(0, state.lives)) +
      '♡'.repeat(Math.max(0, L.CONFIG.startLives - state.lives));
    var ultReady = state.ultimateLeft > 0;
    els.ultimate.textContent = ultReady ? 'READY' : 'USED';
    els.ultimate.className = 'hud-value' + (ultReady ? ' ready' : '');
    els.btnUltimate.classList.toggle('hidden', mode !== 'playing');
    els.btnUltimate.classList.toggle('spent', !ultReady);
    els.btnUltimate.innerHTML = ultReady ? '⌃C<span>ULTIMATE</span>' : '⌃C<span>USED</span>';
  }

  /* ---------------------- game flow ---------------------- */
  function showPanel(name) {
    els.menu.classList.toggle('hidden', name !== 'menu');
    els.pause.classList.toggle('hidden', name !== 'pause');
    els.over.classList.toggle('hidden', name !== 'over');
  }

  function startRound() {
    state = L.createState();
    items = [];
    particles = [];
    floaters = [];
    spawnAcc = 0;
    shake = 0;
    shakeT = 0;
    flashT = 0;
    codeRain = [];
    catcherVx = 0;
    savedThisRound = false;
    lastSavedIndex = -1;
    catcher.x = W / 2 - catcher.w / 2;
    mode = 'playing';
    showPanel(null);
    updateHud();
    announce('Round started. 75 seconds, 3 lives. Ctrl+C ultimate ready.');
  }

  function endRound() {
    mode = 'over';
    els.overTitle.textContent = state.lives <= 0 ? '💥 Server crashed!' : "⏰ Time's up!";
    els.statScore.textContent = state.score;
    els.statCombo.textContent = state.bestCombo;
    els.statCaught.textContent = state.caught;
    els.statAccuracy.textContent = L.accuracy(state) + '%';
    var rank = L.rankForScore(state.score);
    els.rankTitle.textContent = '🏅 ' + rank.title;
    els.rankSubtitle.textContent = rank.subtitle;
    els.saveNote.textContent = '';
    els.btnSave.disabled = false;
    var storedName = storage.get('packet-panic-name');
    els.playerName.value = storedName ? L.normalizeInitials(storedName) : '';
    renderBoard(els.boardOver, -1);
    showPanel('over');
    updateHud();
    announce('Round over. Final score ' + state.score + '. Rank: ' + rank.title + '.');
    sounds.over();
    if (!demoMode) els.playerName.focus({ preventScroll: true });
  }

  function toMenu() {
    mode = 'menu';
    state = L.createState();
    items = [];
    renderBoard(els.boardMenu, -1);
    showPanel('menu');
    updateHud();
  }

  function togglePause(force) {
    if (mode === 'playing' && force !== false) {
      mode = 'paused';
      showPanel('pause');
    } else if (mode === 'paused' && force !== true) {
      mode = 'playing';
      showPanel(null);
    }
  }

  /* ----------------------- spawning ----------------------- */
  function spawnItem() {
    var type = L.pickType(rng());
    items.push({
      type: type,
      x: 24 + rng() * (W - 48 - ITEM_W),
      y: -ITEM_H - 6,
      w: ITEM_W,
      h: ITEM_H,
      vy: L.fallSpeed(state.elapsed, rng()),
      rot: (rng() - 0.5) * 0.35,
      vr: (rng() - 0.5) * 1.6,
      wobble: rng() * Math.PI * 2
    });
  }

  function burst(x, y, color, n) {
    for (var i = 0; i < n; i++) {
      var a = rng() * Math.PI * 2;
      var sp = 60 + rng() * 220;
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
        life: 0.55, maxLife: 0.55,
        color: color, r: 2 + rng() * 3.5
      });
    }
  }

  function floater(x, y, text, color) {
    floaters.push({ x: x, y: y, text: text, color: color, life: 0.9 });
  }

  /* ------------------------ update ------------------------ */
  function moveCatcher(dt) {
    var speed = demoMode ? 780 : 620;
    var dir = 0;
    var prevX = catcher.x;
    if (keys.ArrowLeft || keys.KeyA) dir -= 1;
    if (keys.ArrowRight || keys.KeyD) dir += 1;

    if (demoMode) {
      // Attract-mode AI: chase the good item that lands soonest and is
      // reachable, sidestep bugs that are about to land on the catcher,
      // and fire the Ctrl+C ultimate when the screen gets dangerous —
      // the demo should look like a high-combo run worth beating.
      var center = catcher.x + catcher.w / 2;
      var target = null;
      var targetEta = Infinity;
      items.forEach(function (it) {
        if (it.type === 'bug') return;
        var eta = (catcher.y - it.y) / Math.max(1, it.vy);
        var travel = Math.abs(it.x + it.w / 2 - center) / speed;
        if (eta > 0 && travel <= eta + 0.15 && eta < targetEta) {
          target = it;
          targetEta = eta;
        }
      });
      var dangerBug = null;
      items.forEach(function (it) {
        if (it.type !== 'bug') return;
        var eta = (catcher.y - it.y) / Math.max(1, it.vy);
        if (eta > 0 && eta < 0.85 &&
            Math.abs(it.x + it.w / 2 - center) < 104) dangerBug = it;
      });
      var bugCount = items.filter(function (it) { return it.type === 'bug'; }).length;
      if (state.ultimateLeft > 0 && items.length >= 6 && bugCount >= 2) {
        fireUltimate();
      } else if (dangerBug && (!target || targetEta > 0.55)) {
        dir = (dangerBug.x + dangerBug.w / 2 < center) ? 1 : -1;
      } else if (target) {
        var dx = (target.x + target.w / 2) - center;
        dir = Math.abs(dx) < 6 ? 0 : Math.sign(dx);
      }
    } else if (dir === 0 && pointerX !== null) {
      var pdx = pointerX - (catcher.x + catcher.w / 2);
      catcher.x += pdx * Math.min(1, dt * 18);
    }

    catcher.x += dir * speed * dt;
    catcher.x = Math.max(6, Math.min(W - catcher.w - 6, catcher.x));
    // Smoothed velocity drives the tilt inertia in drawCatcher().
    var instVx = dt > 0 ? (catcher.x - prevX) / dt : 0;
    catcherVx += (instVx - catcherVx) * Math.min(1, dt * 10);
  }

  /* --------------------- Ctrl+C ultimate --------------------- */
  function fireUltimate() {
    if (mode !== 'playing' || state.ultimateLeft <= 0) return false;
    var types = items.map(function (it) { return it.type; });
    var res = L.applyUltimate(state, types);
    if (!res.ok) return false;
    items.forEach(function (it, i) {
      var cx = it.x + it.w / 2;
      var cy = it.y + it.h / 2;
      var ev = res.events[i];
      if (it.type === 'bug') {
        burst(cx, cy, COLORS.bug, 18);
        floater(cx, cy - 14, 'CLEARED', COLORS.bug);
      } else if (it.type === 'coffee') {
        burst(cx, cy, COLORS.coffee, 16);
        floater(cx, cy - 14, '+' + Math.round(ev.timeBonus || 0) + 's ☕', COLORS.coffee);
      } else {
        burst(cx, cy, it.type === 'gold' ? COLORS.gold : COLORS.packet, 18);
        floater(cx, cy - 14, '+' + ev.points, it.type === 'gold' ? COLORS.gold : COLORS.packet);
      }
    });
    items = [];
    flashT = 0.45;
    shakeT = Math.max(shakeT, 0.12);
    floater(W / 2, 210, '⌃C  SCREEN CLEARED!', COLORS.accent);
    announce('Ctrl+C ultimate used. Screen cleared.');
    sounds.ultimate();
    updateHud();
    return true;
  }

  function update(dt) {
    bgTime += dt;
    // particles & floaters animate in every mode (menu looks alive)
    particles = particles.filter(function (p) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 520 * dt;
      return p.life > 0;
    });
    floaters = floaters.filter(function (f) {
      f.life -= dt;
      f.y -= 56 * dt;
      return f.life > 0;
    });
    if (shake > 0) shake = Math.max(0, shake - dt * 26);
    if (shakeT > 0) shakeT = Math.max(0, shakeT - dt);
    if (flashT > 0) flashT = Math.max(0, flashT - dt);

    // Code rain while the combo multiplier is maxed at x5.
    if (mode === 'playing' && L.multiplierForCombo(state.combo) >= 5) {
      rainAcc += dt;
      while (rainAcc > 0.03) {
        rainAcc -= 0.03;
        codeRain.push({
          x: rng() * W, y: -20, vy: 260 + rng() * 320,
          ch: '{}();</>=+*'[Math.floor(rng() * 10)],
          life: 1.6
        });
      }
    }
    codeRain = codeRain.filter(function (r) {
      r.life -= dt;
      r.y += r.vy * dt;
      return r.life > 0 && r.y < H + 24;
    });

    if (mode !== 'playing') return;

    // Light background pulse (2 steps/sec, very quiet).
    beatAcc += dt;
    if (beatAcc >= 0.5) {
      beatAcc -= 0.5;
      sounds.beat(Math.floor(state.elapsed * 2));
    }

    if (L.tick(state, dt)) {
      // Clock hit zero: end now, before movement/spawning/collisions,
      // so a coffee caught on this frame cannot revive the round.
      updateHud();
      endRound();
      return;
    }
    moveCatcher(dt);

    spawnAcc += dt * 1000;
    var interval = L.spawnIntervalMs(state.elapsed);
    while (spawnAcc >= interval) {
      spawnAcc -= interval;
      spawnItem();
    }

    var catchBox = { x: catcher.x + 4, y: catcher.y, w: catcher.w - 8, h: 26 };
    items = items.filter(function (it) {
      it.y += it.vy * dt;
      it.rot += it.vr * dt;
      it.wobble += dt * 5;
      it.x += Math.sin(it.wobble) * 14 * dt;

      if (L.collides(it, catchBox)) {
        var ev = L.applyCatch(state, it.type);
        var cx = it.x + it.w / 2;
        var cy = it.y + it.h / 2;
        if (it.type === 'bug') {
          shake = 11;
          shakeT = 0.2; // 0.2s screen shake
          burst(cx, cy, COLORS.bug, 24);
          floater(cx, cy - 18, 'BUG! −1 ♥', COLORS.bug);
          announce('Bug caught. ' + Math.max(0, state.lives) +
            (state.lives === 1 ? ' life' : ' lives') + ' left.');
        } else if (it.type === 'coffee') {
          burst(cx, cy, COLORS.coffee, 16);
          floater(cx, cy - 18, '+' + ev.timeBonus.toFixed(0) + 's ☕', COLORS.coffee);
        } else {
          var mult = L.multiplierForCombo(state.combo - 1);
          burst(cx, cy, it.type === 'gold' ? COLORS.gold : COLORS.packet, it.type === 'gold' ? 28 : 15);
          floater(cx, cy - 18,
            '+' + ev.points + (mult > 1 ? '  x' + mult : ''),
            it.type === 'gold' ? COLORS.gold : COLORS.packet);
          if (mult >= 5) flashT = Math.max(flashT, 0.18);
        }
        if (sounds[it.type]) sounds[it.type]();
        return false;
      }

      if (it.y > FLOOR_Y) {
        var miss = L.applyMiss(state, it.type);
        if (miss.comboBroken) {
          floater(it.x + it.w / 2, FLOOR_Y - 14, 'combo lost', '#9aa3b2');
          burst(it.x + it.w / 2, FLOOR_Y, '#64748b', 8);
        }
        return false;
      }
      return true;
    });

    updateHud();
    if (L.isGameOver(state)) endRound();
  }

  /* ------------------------ drawing ------------------------ */
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawBackground() {
    // IDE editor backdrop: deep blue-black with a faint code grid.
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#232428');
    g.addColorStop(0.75, COLORS.bg);
    g.addColorStop(1, '#191a1c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(154,163,178,0.07)';
    ctx.lineWidth = 1;
    for (var x = 0; x <= W; x += 48) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, FLOOR_Y); ctx.stroke();
    }
    for (var y = 0; y <= FLOOR_Y; y += 48) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    // Editor line-number gutter down the left edge.
    ctx.fillStyle = 'rgba(154,163,178,0.28)';
    ctx.font = '11px Consolas, monospace';
    ctx.textAlign = 'right';
    for (var ln = 1; ln * 48 < FLOOR_Y; ln++) {
      ctx.fillText(String(ln * 10), 34, ln * 48 - 6);
    }
    ctx.fillStyle = 'rgba(252,117,51,0.35)';
    ctx.fillRect(42, 0, 1, FLOOR_Y);
    // glowing nodes drifting upward (data rain, very subtle)
    ctx.fillStyle = 'rgba(80,250,123,0.32)';
    for (var i = 0; i < 26; i++) {
      var nx = (i * 173) % W;
      var ny = FLOOR_Y - ((bgTime * (24 + (i % 5) * 9) + i * 97) % FLOOR_Y);
      ctx.fillRect(nx, ny, 3, 3);
    }

    // booth banner
    ctx.save();
    ctx.globalAlpha = 0.13;
    ctx.fillStyle = '#e8f1ff';
    ctx.font = '900 54px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PACKET PANIC!', W / 2, 92);
    ctx.font = '700 19px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = COLORS.accent;
    ctx.fillText('· EXPO EDITION ·', W / 2, 124);
    ctx.restore();

    // floor
    ctx.fillStyle = '#26282c';
    ctx.fillRect(0, FLOOR_Y, W, H - FLOOR_Y);
    ctx.fillStyle = COLORS.accent;
    ctx.fillRect(0, FLOOR_Y, W, 3);
  }

  function drawItem(it) {
    ctx.save();
    ctx.translate(it.x + it.w / 2, it.y + it.h / 2);
    ctx.rotate(it.rot);
    var w = it.w;
    var h = it.h;

    if (it.type === 'packet' || it.type === 'gold') {
      var gold = it.type === 'gold';
      ctx.shadowColor = gold ? 'rgba(241,250,140,0.9)' : 'rgba(80,250,123,0.55)';
      ctx.shadowBlur = gold ? 22 : 10;
      ctx.fillStyle = gold ? COLORS.gold : COLORS.packet;
      roundRect(-w / 2, -h / 2, w, h, 9);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = gold ? '#b8a52e' : '#1d7a3a';
      roundRect(-w / 2, -h / 2, w, 9, 4);
      ctx.fill();
      ctx.fillStyle = gold ? '#3a2703' : '#052e12';
      ctx.font = '900 ' + (gold ? 21 : 16) + 'px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(gold ? '★' : '</>', 0, 5);
    } else if (it.type === 'coffee') {
      ctx.shadowColor = 'rgba(56,189,248,0.7)';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#e0f2fe';
      roundRect(-13, -16, 26, 32, 4);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(-13, -4, 26, 12);
      ctx.fillStyle = '#075985';
      ctx.fillRect(-15, -20, 30, 6); // lid
      ctx.strokeStyle = '#bae6fd';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); // steam
      ctx.moveTo(-6, -26);
      ctx.quadraticCurveTo(-10, -33, -5, -39);
      ctx.moveTo(5, -26);
      ctx.quadraticCurveTo(1, -33, 6, -39);
      ctx.stroke();
    } else { // bug
      ctx.shadowColor = 'rgba(255,85,85,0.85)';
      ctx.shadowBlur = 16;
      ctx.strokeStyle = '#991b1b';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      [-1, 1].forEach(function (side) {
        for (var i = 0; i < 3; i++) {
          var ly = -8 + i * 9;
          ctx.beginPath();
          ctx.moveTo(side * 12, ly);
          ctx.lineTo(side * 23, ly + (i - 1) * 7);
          ctx.stroke();
        }
        // antennae
        ctx.beginPath();
        ctx.moveTo(side * 6, -15);
        ctx.quadraticCurveTo(side * 14, -26, side * 19, -24);
        ctx.stroke();
      });
      ctx.fillStyle = COLORS.bug;
      ctx.beginPath();
      ctx.ellipse(0, 0, 16, 19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#7f1d1d';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(0, 18);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(-6, -9, 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(6, -9, 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(-6, -8, 2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(6, -8, 2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawCatcher() {
    var x = catcher.x;
    var y = catcher.y;
    var w = catcher.w;
    var mult = L.multiplierForCombo(state.combo);

    ctx.save();
    // Tilt inertia: lean into the movement (~5 degrees max), ease back.
    var tilt = Math.max(-1, Math.min(1, catcherVx / 620)) * (5 * Math.PI / 180);
    ctx.translate(x + w / 2, y + 46);
    ctx.rotate(tilt);
    ctx.translate(-(x + w / 2), -(y + 46));
    // combo aura
    if (mode === 'playing' && mult >= 3) {
      ctx.shadowColor = mult >= 5 ? 'rgba(252,117,51,0.95)' : 'rgba(241,250,140,0.9)';
      ctx.shadowBlur = 28;
    }
    // funnel / intake
    ctx.fillStyle = mult >= 5 ? COLORS.accent : (mult >= 3 ? COLORS.gold : COLORS.coffee);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w - 16, y + 16);
    ctx.lineTo(x + 16, y + 16);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    // server body
    ctx.fillStyle = '#2b2d30';
    roundRect(x + 10, y + 16, w - 20, 30, 7);
    ctx.fill();
    ctx.strokeStyle = '#4b4e55';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // rack slots + blinking lights
    for (var i = 0; i < 3; i++) {
      var sy = y + 21 + i * 8;
      ctx.fillStyle = '#1e1f22';
      ctx.fillRect(x + 18, sy, w - 52, 5);
      var on = Math.floor(bgTime * 3 + i) % 2 === 0;
      ctx.fillStyle = on ? COLORS.packet : '#1d7a3a';
      ctx.beginPath();
      ctx.arc(x + w - 24, sy + 2.5, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function draw() {
    ctx.save();
    if (shakeT > 0) {
      var mag = 11 * (shakeT / 0.2);
      ctx.translate((rng() - 0.5) * mag, (rng() - 0.5) * mag);
    }
    drawBackground();

    // x5 code rain behind the action.
    if (codeRain.length) {
      ctx.save();
      ctx.font = '700 20px Consolas, monospace';
      ctx.textAlign = 'center';
      codeRain.forEach(function (r, i) {
        ctx.globalAlpha = Math.min(0.75, r.life);
        ctx.fillStyle = i % 3 === 0 ? COLORS.accent : COLORS.packet;
        ctx.fillText(r.ch, r.x, r.y);
      });
      ctx.restore();
    }

    items.forEach(drawItem);
    drawCatcher();

    particles.forEach(function (p) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    floaters.forEach(function (f) {
      ctx.globalAlpha = Math.min(1, f.life / 0.45);
      ctx.fillStyle = f.color;
      var pop = 1 + Math.max(0, f.life - 0.72) * 1.6; // quick scale-in
      ctx.font = '900 ' + Math.round(22 * pop) + 'px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 4;
      ctx.fillText(f.text, f.x, f.y);
      ctx.shadowBlur = 0;
    });
    ctx.globalAlpha = 1;

    // Neon flash: ultimate blast / x5 combo heat.
    if (flashT > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(0.32, flashT * 0.7);
      ctx.fillStyle = COLORS.accent;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = Math.min(0.9, flashT * 2);
      ctx.strokeStyle = COLORS.accent;
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, W - 6, H - 6);
      ctx.restore();
    }

    // Attract-mode challenge banner.
    if (demoMode && mode === 'playing') {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.globalAlpha = 0.92;
      ctx.font = '900 46px "Segoe UI", system-ui, sans-serif';
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 10;
      ctx.fillStyle = COLORS.accent;
      ctx.fillText('CAN YOU BEAT THIS?', W / 2, 168);
      ctx.font = '700 17px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#e8f1ff';
      ctx.fillText('AI DEMO — step up and try', W / 2, 196);
      ctx.restore();
    }

    // low-time vignette pulse
    if (mode === 'playing' && state.timeLeft <= 10) {
      ctx.strokeStyle = 'rgba(255,85,85,' + (0.35 + 0.3 * Math.sin(bgTime * 6)) + ')';
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, W - 8, H - 8);
    }
    ctx.restore();
  }

  /* ------------------------- loop ------------------------- */
  var lastTs = null;
  function frame(ts) {
    if (lastTs === null) lastTs = ts;
    var dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    if (mode !== 'paused') update(dt);
    draw();
    window.requestAnimationFrame(frame);
  }

  /* ------------------------- input ------------------------- */
  // Booth-admin leaderboard wipe needs two J+B+X presses (with a release
  // in between) or the on-screen confirm button; it auto-cancels in 5s.
  var boardClearGuard = L.createBoardClearGuard(5000);
  var boardClearTimer = null;
  var adminReturnFocus = null; // element focused before the dialog opened

  function adminConfirmOpen() {
    return !els.adminConfirm.classList.contains('hidden');
  }

  function showAdminConfirm() {
    if (adminConfirmOpen()) return;
    adminReturnFocus = document.activeElement;
    els.adminConfirm.classList.remove('hidden');
    // alertdialog: move focus inside, onto the safe choice (Cancel).
    els.btnAdminCancel.focus();
  }

  function hideAdminConfirm() {
    var wasOpen = adminConfirmOpen();
    els.adminConfirm.classList.add('hidden');
    if (boardClearTimer !== null) {
      window.clearTimeout(boardClearTimer);
      boardClearTimer = null;
    }
    if (wasOpen && adminReturnFocus &&
        document.contains(adminReturnFocus) &&
        typeof adminReturnFocus.focus === 'function') {
      adminReturnFocus.focus();
    }
    adminReturnFocus = null;
  }

  function cancelBoardClear() {
    boardClearGuard.cancel();
    hideAdminConfirm();
  }

  function confirmBoardClear() {
    cancelBoardClear();
    if (storage.remove(BOARD_KEY)) {
      renderBoard(els.boardMenu, -1);
      renderBoard(els.boardOver, -1);
      floater(W / 2, 240, 'LEADERBOARD CLEARED', COLORS.accent);
      announce('Leaderboard cleared.');
    } else {
      floater(W / 2, 240, 'STORAGE UNAVAILABLE — BOARD NOT CLEARED', COLORS.bug);
      announce('Storage unavailable. Leaderboard was not cleared.');
    }
  }

  function requestBoardClear() {
    var result = boardClearGuard.press(Date.now());
    if (result === 'clear') {
      confirmBoardClear();
    } else if (result === 'armed') {
      showAdminConfirm();
      announce('Clear the booth leaderboard? Press J B X again or choose Clear board to confirm.');
      if (boardClearTimer !== null) window.clearTimeout(boardClearTimer);
      boardClearTimer = window.setTimeout(cancelBoardClear, 5000);
    }
    // 'pending' = combo still held (key auto-repeat): never confirms.
  }

  els.btnAdminClear.addEventListener('click', confirmBoardClear);
  els.btnAdminCancel.addEventListener('click', cancelBoardClear);

  document.addEventListener('keydown', function (e) {
    keys[e.code] = true;
    // While the admin alertdialog is open it owns the keyboard: Esc
    // cancels, Tab cycles between its two buttons, J+B+X still confirms,
    // and game shortcuts (Space/Enter start, P pause) stay inert so
    // activating the focused button cannot also start a round.
    if (adminConfirmOpen()) {
      if (e.code === 'Escape') {
        e.preventDefault();
        cancelBoardClear();
      } else if (e.code === 'Tab') {
        e.preventDefault();
        var next = document.activeElement === els.btnAdminCancel
          ? els.btnAdminClear : els.btnAdminCancel;
        if (e.shiftKey) {
          next = document.activeElement === els.btnAdminClear
            ? els.btnAdminCancel : els.btnAdminClear;
        }
        next.focus();
      } else if (L.isBoardClearCombo(
          Object.keys(keys).filter(function (k) { return keys[k]; }))) {
        requestBoardClear();
      }
      return;
    }
    if (['ArrowLeft', 'ArrowRight', 'Space'].indexOf(e.code) !== -1 &&
        document.activeElement !== els.playerName) {
      e.preventDefault();
    }
    // Hidden booth-admin combo: J+B+X arms the leaderboard wipe; a
    // second press (after releasing) or the confirm button clears it.
    if (document.activeElement !== els.playerName &&
        L.isBoardClearCombo(Object.keys(keys).filter(function (k) { return keys[k]; }))) {
      requestBoardClear();
      return;
    }
    if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
    if (e.code === 'Space' && mode === 'playing' &&
        document.activeElement !== els.playerName) {
      fireUltimate(); // Space = Ctrl+C ultimate during a round
    } else if ((e.code === 'Space' || e.code === 'Enter') &&
        document.activeElement !== els.playerName) {
      if (mode === 'menu' || mode === 'over') startRound();
      else if (mode === 'paused') togglePause(false);
    }
  });
  document.addEventListener('keyup', function (e) {
    keys[e.code] = false;
    if (!L.isBoardClearCombo(Object.keys(keys).filter(function (k) { return keys[k]; }))) {
      boardClearGuard.release();
    }
  });

  function pointerToGameX(clientX) {
    var rect = canvas.getBoundingClientRect();
    return (clientX - rect.left) / rect.width * W;
  }
  // Mouse: absolute position. Touch/pen: RELATIVE slide — the finger can
  // rest anywhere and drag; the server moves by the same delta, so the
  // finger never covers the catcher.
  canvas.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'mouse') {
      pointerX = pointerToGameX(e.clientX);
    } else if (lastTouchX !== null) {
      var dx = pointerToGameX(e.clientX) - lastTouchX;
      lastTouchX = pointerToGameX(e.clientX);
      catcher.x = Math.max(6, Math.min(W - catcher.w - 6, catcher.x + dx * 1.35));
    }
  });
  canvas.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse') {
      pointerX = pointerToGameX(e.clientX);
    } else {
      lastTouchX = pointerToGameX(e.clientX);
      pointerX = null;
    }
    canvas.setPointerCapture(e.pointerId);
  });
  function endPointer(e) {
    if (e.pointerType !== 'mouse') lastTouchX = null;
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', function () { pointerX = null; });

  els.btnUltimate.addEventListener('click', function () { fireUltimate(); });

  document.getElementById('btn-start').addEventListener('click', startRound);
  document.getElementById('btn-restart').addEventListener('click', startRound);
  document.getElementById('btn-resume').addEventListener('click', function () { togglePause(false); });
  document.getElementById('btn-quit').addEventListener('click', toMenu);
  document.getElementById('btn-menu').addEventListener('click', toMenu);
  document.getElementById('btn-pause').addEventListener('click', function () { togglePause(); });
  muteBtn.addEventListener('click', function () {
    muted = !muted;
    storage.set('packet-panic-muted', muted ? '1' : '0'); // failure is fine: session-only mute
    muteBtn.textContent = muted ? '🔇' : '🔊';
  });

  els.saveForm.addEventListener('submit', function (e) {
    e.preventDefault();
    if (savedThisRound) return;
    var name = L.normalizeInitials(els.playerName.value);
    els.playerName.value = name;
    storage.set('packet-panic-name', name);
    var entry = { name: name, score: state.score, date: new Date().toISOString() };
    var board = L.addScoreEntry(loadBoard(), entry);
    if (!storage.set(BOARD_KEY, JSON.stringify(board))) {
      // Storage blocked/full: keep playing, tell the player plainly and
      // leave the form enabled so they can retry.
      els.saveNote.textContent = 'Score not saved — browser storage is unavailable on this device.';
      announce('Score not saved. Browser storage is unavailable.');
      renderBoard(els.boardOver, -1);
      return;
    }
    savedThisRound = true;
    lastSavedIndex = board.indexOf(entry);
    els.btnSave.disabled = true;
    els.saveNote.textContent = lastSavedIndex >= 0
      ? 'Saved! You are #' + (lastSavedIndex + 1) + ' on the booth board. 🎉'
      : 'Saved — just outside the top 10. One more round?';
    renderBoard(els.boardOver, lastSavedIndex);
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && mode === 'playing' && !demoMode) togglePause(true);
  });

  /* ------------------------- boot ------------------------- */
  renderBoard(els.boardMenu, -1);
  updateHud();
  if (demoMode) {
    startRound();
    // Pre-warm ~14 seconds so the attract screen is mid-action instantly
    // (and headless screenshots capture real gameplay, not an empty field).
    // ?prewarm=80 jumps straight to the results screen, handy for captures.
    var prewarmSec = parseFloat(params.get('prewarm')) || 14;
    for (var i = 0; i < 60 * prewarmSec && mode === 'playing'; i++) update(1 / 60);
    // Attract mode loops forever so a booth screen never sits idle.
    setInterval(function () {
      if (mode === 'over') startRound();
    }, 4000);
  }
  window.requestAnimationFrame(frame);

  // Small handle for debugging / automated smoke checks.
  window.__packetPanic = {
    get mode() { return mode; },
    get state() { return state; },
    startRound: startRound,
    fireUltimate: fireUltimate
  };
})();
