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
    btnSave: document.getElementById('btn-save')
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
  var savedThisRound = false;
  var lastSavedIndex = -1;
  var bgTime = 0;

  /* ------------------------- audio ------------------------- */
  var audioCtx = null;
  var muted = window.localStorage.getItem('packet-panic-muted') === '1';
  var muteBtn = document.getElementById('btn-mute');
  muteBtn.textContent = muted ? '🔇' : '🔊';

  function beep(freq, dur, type, vol) {
    if (muted) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.type = type || 'square';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(vol || 0.05, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + dur);
    } catch (e) { /* audio is a nice-to-have; never break the game */ }
  }

  var sounds = {
    packet: function () { beep(660 + Math.min(state.combo, 24) * 18, 0.09, 'square', 0.045); },
    gold: function () { beep(990, 0.1, 'triangle', 0.07); setTimeout(function () { beep(1320, 0.14, 'triangle', 0.07); }, 70); },
    coffee: function () { beep(520, 0.1, 'sine', 0.07); setTimeout(function () { beep(780, 0.16, 'sine', 0.07); }, 80); },
    bug: function () { beep(150, 0.25, 'sawtooth', 0.08); },
    over: function () { [523, 659, 784, 1046].forEach(function (f, i) { setTimeout(function () { beep(f, 0.18, 'triangle', 0.07); }, i * 130); }); }
  };

  /* ---------------------- leaderboard ---------------------- */
  var BOARD_KEY = 'packet-panic-board-v1';

  function loadBoard() {
    try {
      var raw = window.localStorage.getItem(BOARD_KEY);
      var board = raw ? JSON.parse(raw) : [];
      return Array.isArray(board) ? board : [];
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
    savedThisRound = false;
    lastSavedIndex = -1;
    catcher.x = W / 2 - catcher.w / 2;
    mode = 'playing';
    showPanel(null);
    updateHud();
  }

  function endRound() {
    mode = 'over';
    els.overTitle.textContent = state.lives <= 0 ? '💥 Server crashed!' : "⏰ Time's up!";
    els.statScore.textContent = state.score;
    els.statCombo.textContent = state.bestCombo;
    els.statCaught.textContent = state.caught;
    els.statAccuracy.textContent = L.accuracy(state) + '%';
    els.saveNote.textContent = '';
    els.btnSave.disabled = false;
    els.playerName.value = window.localStorage.getItem('packet-panic-name') || '';
    renderBoard(els.boardOver, -1);
    showPanel('over');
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
    var speed = 620;
    var dir = 0;
    if (keys.ArrowLeft || keys.KeyA) dir -= 1;
    if (keys.ArrowRight || keys.KeyD) dir += 1;

    if (demoMode) {
      // Attract-mode AI: chase the lowest good item, sidestep bugs.
      var target = null;
      items.forEach(function (it) {
        if (it.type !== 'bug' && (!target || it.y > target.y)) target = it;
      });
      var danger = items.some(function (it) {
        return it.type === 'bug' && it.y > catcher.y - 190 &&
          Math.abs(it.x + it.w / 2 - (catcher.x + catcher.w / 2)) < 80;
      });
      if (danger) {
        dir = (catcher.x + catcher.w / 2 < W / 2) ? 1 : -1;
      } else if (target) {
        var dx = (target.x + target.w / 2) - (catcher.x + catcher.w / 2);
        dir = Math.abs(dx) < 8 ? 0 : Math.sign(dx);
      }
    } else if (dir === 0 && pointerX !== null) {
      var pdx = pointerX - (catcher.x + catcher.w / 2);
      catcher.x += pdx * Math.min(1, dt * 18);
    }

    catcher.x += dir * speed * dt;
    catcher.x = Math.max(6, Math.min(W - catcher.w - 6, catcher.x));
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

    if (mode !== 'playing') return;

    L.tick(state, dt);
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
          shake = 9;
          burst(cx, cy, '#f87171', 22);
          floater(cx, cy - 18, 'BUG! −1 ♥', '#f87171');
        } else if (it.type === 'coffee') {
          burst(cx, cy, '#38bdf8', 16);
          floater(cx, cy - 18, '+' + ev.timeBonus.toFixed(0) + 's ☕', '#38bdf8');
        } else {
          burst(cx, cy, it.type === 'gold' ? '#fbbf24' : '#22c55e', it.type === 'gold' ? 26 : 14);
          floater(cx, cy - 18, '+' + ev.points, it.type === 'gold' ? '#fbbf24' : '#4ade80');
        }
        if (sounds[it.type]) sounds[it.type]();
        return false;
      }

      if (it.y > FLOOR_Y) {
        var miss = L.applyMiss(state, it.type);
        if (miss.comboBroken) {
          floater(it.x + it.w / 2, FLOOR_Y - 14, 'combo lost', '#93a7c9');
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
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#10203f');
    g.addColorStop(0.75, '#0d1830');
    g.addColorStop(1, '#0a1428');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // circuit-board grid
    ctx.strokeStyle = 'rgba(56,189,248,0.09)';
    ctx.lineWidth = 1;
    for (var x = 0; x <= W; x += 48) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, FLOOR_Y); ctx.stroke();
    }
    for (var y = 0; y <= FLOOR_Y; y += 48) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    // glowing nodes drifting upward (data rain, very subtle)
    ctx.fillStyle = 'rgba(74,222,128,0.35)';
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
    ctx.fillText('· EXPO EDITION ·', W / 2, 124);
    ctx.restore();

    // floor
    ctx.fillStyle = '#13264a';
    ctx.fillRect(0, FLOOR_Y, W, H - FLOOR_Y);
    ctx.fillStyle = '#22c55e';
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
      ctx.shadowColor = gold ? 'rgba(251,191,36,0.85)' : 'rgba(34,197,94,0.55)';
      ctx.shadowBlur = gold ? 20 : 10;
      ctx.fillStyle = gold ? '#fbbf24' : '#22c55e';
      roundRect(-w / 2, -h / 2, w, h, 9);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = gold ? '#92400e' : '#14532d';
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
      ctx.shadowColor = 'rgba(248,113,113,0.8)';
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
      ctx.fillStyle = '#dc2626';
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
    // combo aura
    if (mode === 'playing' && mult >= 3) {
      ctx.shadowColor = 'rgba(251,191,36,0.9)';
      ctx.shadowBlur = 26;
    }
    // funnel / intake
    ctx.fillStyle = mult >= 3 ? '#fbbf24' : '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w - 16, y + 16);
    ctx.lineTo(x + 16, y + 16);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    // server body
    ctx.fillStyle = '#1e3a5f';
    roundRect(x + 10, y + 16, w - 20, 30, 7);
    ctx.fill();
    ctx.strokeStyle = '#33507f';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // rack slots + blinking lights
    for (var i = 0; i < 3; i++) {
      var sy = y + 21 + i * 8;
      ctx.fillStyle = '#0d1830';
      ctx.fillRect(x + 18, sy, w - 52, 5);
      var on = Math.floor(bgTime * 3 + i) % 2 === 0;
      ctx.fillStyle = on ? '#4ade80' : '#166534';
      ctx.beginPath();
      ctx.arc(x + w - 24, sy + 2.5, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function draw() {
    ctx.save();
    if (shake > 0) {
      ctx.translate((rng() - 0.5) * shake, (rng() - 0.5) * shake);
    }
    drawBackground();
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
      ctx.font = '900 22px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(f.text, f.x, f.y);
    });
    ctx.globalAlpha = 1;

    // low-time vignette pulse
    if (mode === 'playing' && state.timeLeft <= 10) {
      ctx.strokeStyle = 'rgba(248,113,113,' + (0.35 + 0.3 * Math.sin(bgTime * 6)) + ')';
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
  document.addEventListener('keydown', function (e) {
    if (['ArrowLeft', 'ArrowRight', 'Space'].indexOf(e.code) !== -1 &&
        document.activeElement !== els.playerName) {
      e.preventDefault();
    }
    keys[e.code] = true;
    if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
    if ((e.code === 'Space' || e.code === 'Enter') &&
        document.activeElement !== els.playerName) {
      if (mode === 'menu' || mode === 'over') startRound();
      else if (mode === 'paused') togglePause(false);
    }
  });
  document.addEventListener('keyup', function (e) { keys[e.code] = false; });

  function pointerToGameX(clientX) {
    var rect = canvas.getBoundingClientRect();
    return (clientX - rect.left) / rect.width * W;
  }
  canvas.addEventListener('pointermove', function (e) {
    pointerX = pointerToGameX(e.clientX);
  });
  canvas.addEventListener('pointerdown', function (e) {
    pointerX = pointerToGameX(e.clientX);
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointerleave', function () { pointerX = null; });

  document.getElementById('btn-start').addEventListener('click', startRound);
  document.getElementById('btn-restart').addEventListener('click', startRound);
  document.getElementById('btn-resume').addEventListener('click', function () { togglePause(false); });
  document.getElementById('btn-quit').addEventListener('click', toMenu);
  document.getElementById('btn-menu').addEventListener('click', toMenu);
  document.getElementById('btn-pause').addEventListener('click', function () { togglePause(); });
  muteBtn.addEventListener('click', function () {
    muted = !muted;
    window.localStorage.setItem('packet-panic-muted', muted ? '1' : '0');
    muteBtn.textContent = muted ? '🔇' : '🔊';
  });

  els.saveForm.addEventListener('submit', function (e) {
    e.preventDefault();
    if (savedThisRound) return;
    var name = (els.playerName.value || '').trim().slice(0, 14) || 'Anonymous';
    window.localStorage.setItem('packet-panic-name', name);
    var entry = { name: name, score: state.score, date: new Date().toISOString() };
    var board = L.addScoreEntry(loadBoard(), entry);
    window.localStorage.setItem(BOARD_KEY, JSON.stringify(board));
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
    startRound: startRound
  };
})();
