(function () {
  'use strict';
  // Dreidel arcade screen: a 3D Chanukah table, a flick or power-meter spin, spin strength, sound, and the seven modes.
  // The server settles every round with FTT_DREIDEL (backend/functions/dreidel-engine.js); this file only draws what it settled.
  var E = window.FTT_DREIDEL, T = window.THREE;
  var COLORS = ['#2563eb', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#f97316'];
  var TAU = Math.PI * 2, S = 3.0, DEG = Math.PI / 180;
  var HINTS = {
    'dreidel-classic': 'Flick the dreidel up! A stronger, steadier spin lets you see more faces and keep the best one.',
    'dreidel-battle': 'Flick toward your rivals. Hit them to drain their spin, but a flick that is too wild can send you off the edge!',
    'dreidel-target': 'Aim at the bullseye. A harder flick lands farther away, a straighter flick lands closer to where you aim.',
    'dreidel-longest': 'Flick hard and straight: the stronger and steadier the spin, the longer it lasts.',
    'dreidel-bowling': 'Aim down the lane and flick. Hit the front pin and let the pins fall!',
    'dreidel-gelt': 'Flick to launch your dreidel, then steer it with your finger, mouse or the arrow keys to grab the gelt.',
    'dreidel-letter': 'Watch the dreidel turn. Tap when the called letter faces you!'
  };
  var strengthLabel = E.strengthLabel;

  // ── Sound (made in the browser, no files) ─────────────────────────────────────────────────────────────────────
  var Sound = (function () {
    var ctx = null, muted = false;
    try { muted = localStorage.getItem('fttDreidelMuted') === '1'; } catch (e) {}
    function ensure() {
      if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ctx = null; } }
      if (ctx && ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
      return ctx;
    }
    function tone(freq, dur, type, vol, slideTo, delay) {
      if (muted || !ensure()) return;
      var t0 = ctx.currentTime + (delay || 0), o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol || 0.15, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(ctx.destination); o.start(t0); o.stop(t0 + dur + 0.03);
    }
    function noise(dur, vol, hp) {
      if (muted || !ensure()) return;
      var n = Math.floor(ctx.sampleRate * dur), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < n; i += 1) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = buf; f.type = 'highpass'; f.frequency.value = hp || 800; g.gain.value = vol || 0.2;
      src.connect(f); f.connect(g); g.connect(ctx.destination); src.start();
    }
    return {
      unlock: ensure,
      isMuted: function () { return muted; },
      setMuted: function (v) { muted = !!v; try { localStorage.setItem('fttDreidelMuted', v ? '1' : '0'); } catch (e) {} },
      whirr: function (power, secs) {
        if (muted || !ensure()) return;
        var t0 = ctx.currentTime, dur = Math.min(4, secs || 2), o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
        o.type = 'sawtooth'; o.frequency.setValueAtTime(180 + 260 * power, t0); o.frequency.exponentialRampToValueAtTime(70, t0 + dur);
        f.type = 'lowpass'; f.frequency.value = 900;
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.07, t0 + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        o.connect(f); f.connect(g); g.connect(ctx.destination); o.start(t0); o.stop(t0 + dur + 0.05);
      },
      clink: function () { tone(1250, 0.3, 'triangle', 0.16, 700); tone(1900, 0.22, 'sine', 0.08, 1200, 0.03); },
      coin: function () { tone(988, 0.09, 'square', 0.06); tone(1319, 0.22, 'square', 0.06, null, 0.07); },
      hit: function () { noise(0.14, 0.22, 500); tone(190, 0.16, 'sine', 0.22, 80); },
      pin: function () { noise(0.28, 0.18, 1500); tone(320, 0.1, 'square', 0.05); },
      fall: function () { tone(320, 0.45, 'sine', 0.14, 70); },
      tick: function () { tone(720, 0.05, 'square', 0.04); },
      good: function () { tone(660, 0.12, 'triangle', 0.15); tone(880, 0.2, 'triangle', 0.15, null, 0.1); },
      bad: function () { tone(220, 0.25, 'sawtooth', 0.09, 140); },
      win: function () { [523, 659, 784, 1046].forEach(function (f, i) { tone(f, 0.3, 'triangle', 0.16, null, i * 0.11); }); }
    };
  })();

  // ── Small helpers ─────────────────────────────────────────────────────────────────────────────────────────────
  function el(tag, cls, txt) { var n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; }
  var clamp = function (v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var easeOut = function (u) { return 1 - Math.pow(1 - clamp(u, 0, 1), 3); };
  function nums(text) { return String(text || '').split(',').filter(function (x) { return x !== ''; }).map(Number); }
  function letterTexture(letter) {
    var c = document.createElement('canvas'); c.width = c.height = 256;
    var g = c.getContext('2d'), grad = g.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#fffbe8'); grad.addColorStop(1, '#f6dd8a');
    g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#1e4fb0'; g.lineWidth = 12; g.strokeRect(10, 10, 236, 236);
    g.fillStyle = '#14296b'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '900 190px "David","Frank Ruhl Libre","Arial Hebrew","Noto Sans Hebrew","Segoe UI",Arial,sans-serif';
    g.fillText(letter, 128, 140);
    var tex = new T.CanvasTexture(c); tex.anisotropy = 4; return tex;
  }
  function textSprite(text, color, size) {
    var c = document.createElement('canvas'); c.width = 512; c.height = 80;
    var g = c.getContext('2d'), px = 44;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    do { g.font = '800 ' + px + 'px system-ui,Arial,sans-serif'; px -= 2; } while (g.measureText(text).width > 480 && px > 18);
    g.lineWidth = 9; g.strokeStyle = '#0a1744'; g.strokeText(text, 256, 42); g.fillStyle = color || '#fff'; g.fillText(text, 256, 42);
    var sp = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), transparent: true, depthTest: false }));
    sp.scale.set(size || 1.9, (size || 1.9) / 6.4, 1); sp.renderOrder = 20; return sp;
  }
  function badgeSprite(text, bg) {
    var c = document.createElement('canvas'); c.width = 128; c.height = 128;
    var g = c.getContext('2d'); g.fillStyle = bg || '#ffd45a'; g.strokeStyle = '#fff'; g.lineWidth = 8;
    g.beginPath(); g.arc(64, 64, 52, 0, TAU); g.fill(); g.stroke();
    g.fillStyle = '#2b2200'; g.font = '900 54px system-ui,Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 68);
    var sp = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), transparent: true, depthTest: false }));
    sp.scale.set(0.9, 0.9, 1); sp.renderOrder = 25; return sp;
  }

  // ── The dreidel ───────────────────────────────────────────────────────────────────────────────────────────────
  var faceTextures = null;
  function makeDreidel(colorHex, scale) {
    if (!faceTextures) faceTextures = E.LETTERS.map(letterTexture);
    var mat = function (i) { return new T.MeshStandardMaterial({ map: faceTextures[i], roughness: 0.45, metalness: 0.05 }); };
    var plain = new T.MeshStandardMaterial({ color: 0xf6dd8a, roughness: 0.5 });
    // Box faces are +x, -x, +y, -y, +z, -z. In front (+z) נ, then clockwise ג (+x), ה (-z), ש (-x), so angle 0/90/180/270 shows נ ג ה ש.
    var body = new T.Mesh(new T.BoxGeometry(0.64, 0.64, 0.64), [mat(1), mat(3), plain, plain, mat(0), mat(2)]);
    body.position.y = 0.82;
    var coneMat = new T.MeshStandardMaterial({ color: new T.Color(colorHex), roughness: 0.35, metalness: 0.25 });
    var cone = new T.Mesh(new T.ConeGeometry(0.46, 0.52, 4, 1), coneMat); cone.rotation.set(Math.PI, Math.PI / 4, 0); cone.position.y = 0.26;
    var stem = new T.Mesh(new T.CylinderGeometry(0.05, 0.06, 0.36, 12), new T.MeshStandardMaterial({ color: 0xd9a520, metalness: 0.35, roughness: 0.4, emissive: 0x4a3200, emissiveIntensity: 0.5 })); stem.position.y = 1.32;
    var knob = new T.Mesh(new T.SphereGeometry(0.09, 14, 10), stem.material); knob.position.y = 1.52;
    var band = new T.Mesh(new T.BoxGeometry(0.68, 0.06, 0.68), coneMat); band.position.y = 0.52;
    var spinner = new T.Group(); spinner.add(body, cone, stem, knob, band);
    var pivot = new T.Group(); pivot.add(spinner);
    var root = new T.Group(); root.add(pivot); root.scale.setScalar(scale || 1);
    return { root: root, pivot: pivot, spinner: spinner, ang: 0, omega: 0, lie: 0, wob: 0, color: colorHex, label: null, badge: null, alive: true };
  }
  function setLabel(d, text, color) {
    if (d.label) { d.root.remove(d.label); d.label.material.map.dispose(); d.label.material.dispose(); }
    d.label = textSprite(text, color || '#fff', 2.3); d.label.position.set(0, 2.1, 0); d.root.add(d.label);
  }

  // ── The screen ────────────────────────────────────────────────────────────────────────────────────────────────
  function create(opts) {
    var mount = opts.mount, mode = opts.gameKey, me = opts.me, info = E.MODES[mode];
    var room = null, dd = null, names = {}, order = [];
    var seenSeq = null, queue = [], anim = null, sceneRound = 0, mySubmittedRound = 0, destroyed = false, lastTimeout = 0, finalShown = false;
    var best = 0, lastPower = null, inputMode = 'flick', timingNote = '';
    try { var saved = localStorage.getItem('fttDreidelInput'); if (saved === 'meter' || saved === 'flick') inputMode = saved; } catch (e) {}

    // DOM
    mount.replaceChildren();
    var wrap = el('div', 'dr-wrap'), hud = el('div', 'dr-hud'), roundEl = el('span', 'dr-round', ''), scoresEl = el('div', 'dr-scores');
    var muteBtn = el('button', 'dr-mute', Sound.isMuted() ? '🔇 Sound off' : '🔊 Sound on'); muteBtn.type = 'button';
    muteBtn.addEventListener('click', function () { Sound.setMuted(!Sound.isMuted()); muteBtn.textContent = Sound.isMuted() ? '🔇 Sound off' : '🔊 Sound on'; Sound.unlock(); Sound.tick(); });
    hud.append(roundEl, scoresEl, muteBtn);
    var stage = el('div', 'dr-stage'), canvas = el('canvas'); canvas.setAttribute('aria-label', 'Dreidel table. Flick upward to spin.');
    var banner = el('div', 'dr-banner'), hint = el('div', 'dr-hint'), called = el('div', 'dr-called'), results = el('div', 'dr-results');
    banner.hidden = true; called.hidden = true; results.hidden = true;
    banner.setAttribute('role', 'status'); banner.setAttribute('aria-live', 'polite');
    var meterBox = el('div', 'dr-meter'), meterTitle = el('b', '', ''), track = el('div', 'dr-track'), zone = el('div', 'dr-zone'), needle = el('div', 'dr-needle');
    track.append(zone, needle); meterBox.append(meterTitle, track); meterBox.hidden = true;
    var steer = el('div', 'dr-steer'), leftBtn = el('button', '', '◀'), rightBtn = el('button', '', '▶'); leftBtn.type = rightBtn.type = 'button'; steer.append(leftBtn, rightBtn); steer.hidden = true;
    leftBtn.setAttribute('aria-label', 'Steer left'); rightBtn.setAttribute('aria-label', 'Steer right');
    stage.append(canvas, banner, called, meterBox, steer, hint, results);
    var controls = el('div', 'dr-controls'), strength = el('div', 'dr-strength'), sTop = el('div', 'dr-strength-top'), sName = el('span', '', 'Spin strength'), sVal = el('span', '', '—');
    var bar = el('div', 'dr-bar'), barFill = el('i'), sNote = el('small', '', 'Flick faster and straighter to spin longer.');
    sTop.append(sName, sVal); bar.append(barFill); strength.append(sTop, bar, sNote);
    var modes = el('div', 'dr-modes'), flickBtn = el('button', '', '👆 Flick'), meterBtn = el('button', '', '🎚️ Power meter'); flickBtn.type = meterBtn.type = 'button';
    modes.append(flickBtn, meterBtn);
    var stopBtn = el('button', 'dr-stop', '✋ STOP'); stopBtn.type = 'button'; stopBtn.hidden = mode !== 'dreidel-letter';
    controls.append(strength, mode === 'dreidel-letter' ? stopBtn : modes);
    var log = el('div', 'dr-log', ''); log.setAttribute('aria-live', 'polite');
    wrap.append(hud, stage, controls, log); mount.append(wrap);
    function setInputMode(m) {
      inputMode = m; try { localStorage.setItem('fttDreidelInput', m); } catch (e) {}
      flickBtn.setAttribute('aria-pressed', m === 'flick'); meterBtn.setAttribute('aria-pressed', m === 'meter'); meter = null;
    }
    flickBtn.addEventListener('click', function () { setInputMode('flick'); });
    meterBtn.addEventListener('click', function () { setInputMode('meter'); });

    // 3D
    var renderer, scene, camera, ctl = null, dre = {}, world, clock = 0, raf = 0, lastTs = 0, glOk = true;
    try {
      renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      scene = new T.Scene(); camera = new T.PerspectiveCamera(46, 1, 0.1, 100); world = new T.Group(); scene.add(world);
    } catch (e) { glOk = false; }
    if (!glOk) {
      stage.replaceChildren(el('div', 'dr-fallback', 'The 3D table could not start on this device. Try a different browser or device to play Dreidel.'));
    }

    function nameOf(id) { return names[id] || 'A classmate'; }
    function colorOf(id) { var i = order.indexOf(id); return COLORS[(i < 0 ? 0 : i) % COLORS.length]; }
    function amPlayer() { return !!(room && (room.players || []).some(function (p) { return p.studentId === me; })); }
    function nowMs() { return performance.now(); }
    function w(x, y) { return { x: x * S, z: -y * S }; }
    function disposeGroup(g) {
      g.traverse(function (o) {
        if (o.userData && o.userData.keep) return;
        if (o.geometry && !(pinParts && Object.keys(pinParts).some(function (k) { return pinParts[k] === o.geometry; }))) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { if (!(pinParts && Object.keys(pinParts).some(function (k) { return pinParts[k] === m; }))) m.dispose(); });
      });
      while (g.children.length) g.remove(g.children[0]);
    }

    // ── Decoration shared by all modes: stars, a menorah, warm light ──
    function addDecor() {
      scene.add(new T.AmbientLight(0xffffff, 0.75));
      var sun = new T.DirectionalLight(0xfff3d0, 0.95); sun.position.set(4, 9, 6); scene.add(sun);
      var warm = new T.PointLight(0xffc34d, 0.8, 30); warm.position.set(-5, 3, -3); scene.add(warm);
      var pts = new T.BufferGeometry(), arr = [];
      for (var i = 0; i < 90; i += 1) arr.push((Math.random() - 0.5) * 40, 4 + Math.random() * 14, -12 - Math.random() * 12);
      pts.setAttribute('position', new T.Float32BufferAttribute(arr, 3));
      scene.add(new T.Points(pts, new T.PointsMaterial({ color: 0xfff1b0, size: 0.18 })));
      var men = new T.Group(), gold = new T.MeshStandardMaterial({ color: 0xe0a91c, metalness: 0.7, roughness: 0.3 });
      var base = new T.Mesh(new T.CylinderGeometry(0.5, 0.7, 0.18, 16), gold); men.add(base);
      var stem = new T.Mesh(new T.CylinderGeometry(0.07, 0.07, 1.4, 10), gold); stem.position.y = 0.8; men.add(stem);
      for (var k = -4; k <= 4; k += 1) {
        var h = k === 0 ? 1.9 : 1.35, x = k * 0.32;
        var cup = new T.Mesh(new T.CylinderGeometry(0.07, 0.07, 0.1, 8), gold); cup.position.set(x, h - 0.05, 0); men.add(cup);
        var candle = new T.Mesh(new T.CylinderGeometry(0.045, 0.045, 0.34, 8), new T.MeshStandardMaterial({ color: 0xffffff })); candle.position.set(x, h + 0.14, 0); men.add(candle);
        var flame = new T.Mesh(new T.SphereGeometry(0.075, 8, 6), new T.MeshBasicMaterial({ color: 0xffd45a })); flame.scale.y = 1.6; flame.position.set(x, h + 0.4, 0); flame.userData.flame = true; men.add(flame);
        if (k !== 0) { var arm = new T.Mesh(new T.BoxGeometry(0.34, 0.05, 0.05), gold); arm.position.set(x, 0.95, 0); }
      }
      var curve = new T.Mesh(new T.TorusGeometry(1.3, 0.04, 8, 30, Math.PI), gold); curve.position.y = 1.0; curve.rotation.z = Math.PI; men.add(curve);
      men.position.set(-5.4, 0, -5.2); men.scale.setScalar(mode === 'dreidel-bowling' ? 0.8 : 1.15); if (mode === 'dreidel-bowling') men.position.set(-9.5, 0, -8); scene.add(men); scene.userData.menorah = men;
    }

    // ── Mode scenes ──
    function discTable(radius, color) {
      var g = new T.Group();
      var top = new T.Mesh(new T.CylinderGeometry(radius, radius + 0.15, 0.3, 48), new T.MeshStandardMaterial({ color: color || 0x1f4fb8, roughness: 0.8 })); top.position.y = -0.15; g.add(top);
      var rim = new T.Mesh(new T.TorusGeometry(radius, 0.09, 10, 64), new T.MeshStandardMaterial({ color: 0xe0a91c, metalness: 0.35, roughness: 0.4, emissive: 0x4a3200, emissiveIntensity: 0.5 })); rim.rotation.x = Math.PI / 2; g.add(rim);
      return g;
    }
    function ring(r0, r1, color, y) {
      var m = new T.Mesh(new T.RingGeometry(r0, r1, 40), new T.MeshBasicMaterial({ color: color, side: T.DoubleSide })); m.rotation.x = -Math.PI / 2; m.position.y = y || 0.02; return m;
    }
    function idleSpin(d, dt, speed) { d.ang += (speed || 2) * dt; poseDreidel(d); }
    function poseDreidel(d) {
      d.spinner.rotation.y = -d.ang * 1;     // d.ang is in radians, the same turning direction as the engine's angle
      d.pivot.rotation.z = d.lie; d.pivot.rotation.x = d.wob;
      d.root.position.y = (d.lift || 0) + 0.3 * (d.lie / 1.45);
    }
    function ensureDreidels(ids, scale) {
      Object.keys(dre).forEach(function (id) { if (ids.indexOf(id) < 0) { world.remove(dre[id].root); delete dre[id]; } });
      ids.forEach(function (id, i) {
        if (!dre[id]) { var d = makeDreidel(COLORS[i % COLORS.length], scale); dre[id] = d; world.add(d.root); }
        if (!dre[id].label || dre[id].labelFor !== nameOf(id)) { setLabel(dre[id], nameOf(id) + (id === me ? ' (you)' : ''), id === me ? '#ffe066' : '#fff'); dre[id].labelFor = nameOf(id); }
      });
    }
    function resetDreidel(d) { d.lie = 0; d.wob = 0; d.lift = 0; d.alive = true; d.root.visible = true; d.root.scale.setScalar(d.baseScale || d.root.scale.x); if (d.badge) { d.root.remove(d.badge); d.badge = null; } }

    var geltCoinMeshes = [], pinMeshes = {}, targetGroup = null, arrow = null, centerCoins = null, geltLive = null, laneInfo = {};
    function buildScene() {
      if (!glOk) return;
      addDecor();
      if (mode === 'dreidel-bowling') { camera.position.set(0, 5.2, 7.5); camera.lookAt(0, 0.4, -3.2); }
      else if (mode === 'dreidel-longest') { camera.position.set(0, 4.8, 7.0); camera.lookAt(0, 0.7, 0); }
      else if (mode === 'dreidel-letter') { camera.position.set(0, 2.8, 6.4); camera.lookAt(0, 1.4, 0); }
      else if (mode === 'dreidel-classic') { camera.position.set(0, 5.0, 7.0); camera.lookAt(0, 0.5, 0); }
      else { camera.position.set(0, 7.0, 6.3); camera.lookAt(0, 0, -0.2); }
      if (mode === 'dreidel-bowling') {
        var floor = new T.Mesh(new T.PlaneGeometry(60, 40), new T.MeshStandardMaterial({ color: 0x14307d, roughness: 0.9 })); floor.rotation.x = -Math.PI / 2; floor.position.set(0, -0.3, -6); world.add(floor);
      } else {
        var tbl = discTable(mode === 'dreidel-longest' ? 3.4 : 3.5, mode === 'dreidel-battle' ? 0x2a3f8f : 0x1f4fb8); world.add(tbl);
        if (mode === 'dreidel-battle') {
          [0.25, 0.5, 0.75].forEach(function (f, i) { world.add(ring(S * f * 0.95 - 0.03, S * f * 0.95 + 0.03, 0x6d86e0, 0.02 + i * 0.001)); });
          var edge = new T.Mesh(new T.TorusGeometry(S * 0.95, 0.07, 8, 64), new T.MeshBasicMaterial({ color: 0xef4444 })); edge.rotation.x = Math.PI / 2; edge.position.y = 0.05; world.add(edge);
        }
      }
      arrow = new T.Mesh(new T.ConeGeometry(0.2, 0.7, 12), new T.MeshBasicMaterial({ color: 0xffe066 })); arrow.visible = false; world.add(arrow);
      if (mode === 'dreidel-classic') {
        centerCoins = new T.Group(); centerCoins.position.set(2.2, 0, 1.2); world.add(centerCoins);
      }
    }
    function ensureResize() {
      if (!glOk) return;
      var wpx = stage.clientWidth || 640, hpx = stage.clientHeight || 400;
      if (canvas.width !== Math.floor(wpx * renderer.getPixelRatio()) || canvas.height !== Math.floor(hpx * renderer.getPixelRatio())) {
        renderer.setSize(wpx, hpx, false); camera.aspect = wpx / hpx; camera.updateProjectionMatrix();
      }
    }

    // Per-round layout (what the table looks like while boys are spinning)
    function setupRound(round) {
      sceneRound = round; if (!glOk) return;
      var ids = order.slice(), n = ids.length, setup = E.roundSetup(mode, dd.seed, round);
      geltLive = null; meter = null; timingNote = '';
      if (mode === 'dreidel-classic') {
        ensureDreidels(['center'], 1.25); var c = dre.center; resetDreidel(c); c.baseScale = 1.25; c.root.position.set(0, 0, 0); c.ang = 0; poseDreidel(c);
        var turnName = (room.turn || dd.turn) ? nameOf((room.turn || dd.turn)) : ''; setLabel(c, turnName ? turnName + "'s spin" : 'Dreidel', '#ffe066'); drawPot(dd.pot);
      } else if (mode === 'dreidel-battle') {
        ensureDreidels(ids, 1); var starts = E.battleStarts(dd.seed, round, n);
        ids.forEach(function (id, i) { var d = dre[id]; resetDreidel(d); d.baseScale = 1; d.root.position.set(Math.cos(starts[i]) * 0.62 * S, 0, -Math.sin(starts[i]) * 0.62 * S); d.start = starts[i]; d.ang = Math.random() * TAU; poseDreidel(d); });
      } else if (mode === 'dreidel-target') {
        ensureDreidels(ids, 0.8);
        if (targetGroup) { world.remove(targetGroup); disposeGroup(targetGroup); }
        targetGroup = new T.Group(); var tp = w(setup.tx, setup.ty);
        for (var r = 3; r >= 0; r -= 1) targetGroup.add(ring(0.0001, setup.rings[r] * S, [0xef4444, 0xfacc15, 0x60a5fa, 0xffffff][r], 0.02 + (3 - r) * 0.004));
        targetGroup.position.set(tp.x, 0, tp.z); world.add(targetGroup);
        ids.forEach(function (id, i) { var d = dre[id]; resetDreidel(d); d.baseScale = 0.8; var sx = (i - (n - 1) / 2) * 0.5; d.root.position.set(sx, 0, 0.9 * S); d.ang = Math.random() * TAU; poseDreidel(d); });
      } else if (mode === 'dreidel-longest') {
        ensureDreidels(ids, 1);
        ids.forEach(function (id, i) { var d = dre[id]; resetDreidel(d); d.baseScale = 1; d.root.position.set((i - (n - 1) / 2) * Math.min(1.35, 5.4 / Math.max(n, 1)), 0, 0); d.ang = Math.random() * TAU; poseDreidel(d); });
      } else if (mode === 'dreidel-bowling') {
        buildLanes(ids, setup);
      } else if (mode === 'dreidel-gelt') {
        ensureDreidels(ids, 0.8); buildCoins(setup);
        ids.forEach(function (id, i) { var d = dre[id]; resetDreidel(d); d.baseScale = 0.8; d.root.position.set((i - (n - 1) / 2) * 0.35, 0, 0.85 * S); d.ang = Math.random() * TAU; poseDreidel(d); d.root.visible = id === me; });
      } else if (mode === 'dreidel-letter') {
        ensureDreidels([me], 1.9); var dm = dre[me]; resetDreidel(dm); dm.baseScale = 1.9; dm.root.position.set(0, 0, 0); dm.frozen = false; dm.root.visible = true;
        if (dm.label) dm.label.visible = false;
        letterT0 = nowMs(); called.hidden = false; called.replaceChildren(document.createTextNode(E.LETTERS[setup.letter]), el('small', '', E.LETTER_NAMES[setup.letter]));
      }
      refreshHud();
    }
    var letterT0 = 0, meter = null;
    function drawPot(n) {
      if (!centerCoins) return;
      disposeGroup(centerCoins); var gold = new T.MeshStandardMaterial({ color: 0xf5c518, metalness: 0.35, roughness: 0.35, emissive: 0x6b4a00, emissiveIntensity: 0.6 });
      for (var i = 0; i < Math.min(n, 40); i += 1) { var c = new T.Mesh(new T.CylinderGeometry(0.22, 0.22, 0.06, 18), gold); c.position.set((i % 4 - 1.5) * 0.02 + ((i / 12 | 0) * 0.5 - 0.25), 0.04 + (i % 12) * 0.065, 0); centerCoins.add(c); }
      var tag = textSprite('Pot: ' + n, '#ffe066', 1.6); tag.position.set(0, 1.0 + Math.min(n, 12) * 0.065, 0); centerCoins.add(tag);
    }
    var lanesKey = '', pinParts = null;
    function buildLanes(ids, setup) {
      var key = ids.join('|');
      if (key === lanesKey && Object.keys(dre).length === ids.length) {
        // Same boys as last round: only stand the pins and the dreidels up again (building the lanes is the heavy part).
        ids.forEach(function (id) {
          var d = dre[id]; resetDreidel(d); d.baseScale = 0.62; d.root.scale.setScalar(0.62);
          d.root.position.set(d.laneX, 0, 1.2); d.ang = Math.random() * TAU; poseDreidel(d);
          pinMeshes[id].forEach(function (pg) { pg.rotation.set(0, 0, 0); pg.position.copy(pg.userData.base); });
        });
        return;
      }
      lanesKey = key;
      Object.keys(dre).forEach(function (id) { world.remove(dre[id].root); }); dre = {}; pinMeshes = {};
      world.children.slice().forEach(function (c) { if (c.userData.lane) { world.remove(c); disposeGroup(c); } });
      if (!pinParts) {
        var white = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
        pinParts = { white: white, red: new T.MeshStandardMaterial({ color: 0xef4444 }), body: new T.CylinderGeometry(0.09, 0.13, 0.5, 8), head: new T.SphereGeometry(0.1, 8, 6), stripe: new T.CylinderGeometry(0.1, 0.1, 0.06, 8),
          lane: new T.BoxGeometry(1.9, 0.12, 8.6), gutter: new T.BoxGeometry(2.1, 0.1, 8.6), wood: new T.MeshStandardMaterial({ color: 0x9c6a38, roughness: 0.7 }), blue: new T.MeshStandardMaterial({ color: 0x1b2f78 }) };
      }
      var n = ids.length, spacing = 2.3; laneInfo = { spacing: spacing, n: n };
      ids.forEach(function (id, i) {
        var lx = (i - (n - 1) / 2) * spacing, g = new T.Group(); g.userData.lane = true;
        var lane = new T.Mesh(pinParts.lane, pinParts.wood); lane.position.set(lx, -0.06, -2.6); g.add(lane);
        var gut = new T.Mesh(pinParts.gutter, pinParts.blue); gut.position.set(lx, -0.12, -2.6); g.add(gut);
        var d = makeDreidel(COLORS[i % COLORS.length], 0.62); d.baseScale = 0.62; d.laneX = lx; d.root.position.set(lx, 0, 1.2); dre[id] = d; setLabel(d, nameOf(id) + (id === me ? ' (you)' : ''), id === me ? '#ffe066' : '#fff'); d.label.position.y = 2.6; g.add(d.root);
        var pins = []; setup.pins.forEach(function (p) {
          var pg = new T.Group(), body = new T.Mesh(pinParts.body, pinParts.white); body.position.y = 0.25;
          var head = new T.Mesh(pinParts.head, pinParts.white); head.position.y = 0.58; var stripe = new T.Mesh(pinParts.stripe, pinParts.red); stripe.position.y = 0.45;
          pg.add(body, head, stripe); pg.position.set(lx + p.x * 1.5, 0, -p.y * 1.5); pg.userData.base = pg.position.clone(); g.add(pg); pins.push(pg);
        });
        pinMeshes[id] = pins; world.add(g);
      });
      var span = Math.max(1, n - 1) * spacing; camera.position.set(0, 4.6 + span * 0.28, 7 + span * 0.45); camera.lookAt(0, 0.3, -3.0);
    }
    function buildCoins(setup) {
      geltCoinMeshes.forEach(function (m) { world.remove(m); m.geometry.dispose(); }); geltCoinMeshes = [];
      var gold = new T.MeshStandardMaterial({ color: 0xf5c518, metalness: 0.35, roughness: 0.35, emissive: 0x6b4a00, emissiveIntensity: 0.6 });
      var bright = new T.MeshStandardMaterial({ color: 0xffe066, metalness: 0.35, roughness: 0.3, emissive: 0xb07a00, emissiveIntensity: 0.8 });
      setup.coins.forEach(function (c) {
        var m = new T.Mesh(new T.CylinderGeometry(c.v === 3 ? 0.26 : 0.18, c.v === 3 ? 0.26 : 0.18, 0.07, 20), c.v === 3 ? bright : gold);
        var p = w(c.x, c.y); m.position.set(p.x, 0.32, p.z); m.rotation.x = Math.PI / 2.4; world.add(m); geltCoinMeshes.push(m);
      });
    }

    // ── Spin strength meter ──
    function showStrength(power, label) {
      var p = Math.round(clamp(power, 0, 1) * 100); barFill.style.width = p + '%'; sVal.textContent = p + '%'; sNote.textContent = label || strengthLabel(power);
    }
    function recordStrength(power, label) {
      lastPower = power; best = Math.max(best, power); showStrength(power, label);
      sName.textContent = 'Spin strength'; sNote.textContent = (label || strengthLabel(power)) + '  ·  Best this game: ' + Math.round(best * 100) + '%';
    }

    // ── Input: a flick, or the swinging power meter ──
    var drag = null, dbgFlick = null;
    function canSpin() {
      if (!room || !dd || room.state !== 'playing' || dd.finished || room.finished || !amPlayer() || anim || queue.length || submitting) return false;
      if (mode === 'dreidel-classic') return (room.turn || dd.turn) === me;
      return mySubmittedRound !== dd.round && (dd.submitted || []).indexOf(me) < 0 && sceneRound === dd.round;
    }
    var submitting = false, sendCounter = 0;
    function submit(move, onFail) {
      submitting = true;
      var roundAtSend = dd ? dd.round : 0, sendId = ++sendCounter;
      // A spin that gets no answer for a long time must not freeze the boy: he may try again (the server refuses a double spin).
      setTimeout(function () { if (submitting && sendId === sendCounter) { submitting = false; refreshHud(); } }, 20000);
      var p = Promise.resolve().then(function () { return opts.send(Object.assign({ type: 'spin' }, move)); });
      return p.then(function () { mySubmittedRound = roundAtSend; submitting = false; refreshHud(); }, function (error) {
        submitting = false; if (onFail) onFail();
        opts.notify(String(error && error.message || 'That spin could not be sent. Try again.'), true); refreshHud();
      });
    }
    function angleToAim(dx, dy) { return clamp(Math.atan2(dx, -dy) / 0.7, -1, 1); }
    function onDown(ev) {
      Sound.unlock();
      if (ev.target.closest && ev.target.closest('.dr-steer')) return;
      if (geltLive) return;
      if (!canSpin()) return;
      if (mode === 'dreidel-letter') { stopLetter(); return; }
      if (inputMode === 'meter') { meterTap(); return; }
      var r = stage.getBoundingClientRect();
      drag = { pts: [{ x: ev.clientX - r.left, y: ev.clientY - r.top, t: ev.timeStamp }], h: r.height };
      try { stage.setPointerCapture(ev.pointerId); } catch (e) {}
    }
    function flickStats(d) {
      var pts = d.pts, last = pts[pts.length - 1], cut = last.t - 130, first = pts[0];
      for (var i = pts.length - 1; i >= 0; i -= 1) { first = pts[i]; if (pts[i].t <= cut) break; }
      var dx = last.x - first.x, dy = last.y - first.y, dt = Math.max(16, last.t - first.t), dist = Math.hypot(dx, dy);
      var speed = dist / dt * 1000 / d.h;                    // stage heights per second
      var whole = { x: last.x - pts[0].x, y: last.y - pts[0].y }, len = Math.hypot(whole.x, whole.y) || 1, dev = 0;
      pts.forEach(function (p) { dev = Math.max(dev, Math.abs((p.x - pts[0].x) * whole.y - (p.y - pts[0].y) * whole.x) / len); });
      var steady = clamp(1 - (dev / len) * 3.2, 0, 1);
      return { dx: whole.x, dy: whole.y, len: len, speed: speed, power: clamp((speed - 0.35) / 2.0, 0, 1), steady: steady, aim: angleToAim(whole.x, whole.y), up: whole.y < -8 };
    }
    function onMove(ev) {
      if (!drag) return;
      var r = stage.getBoundingClientRect(); drag.pts.push({ x: ev.clientX - r.left, y: ev.clientY - r.top, t: ev.timeStamp });
      if (drag.pts.length > 60) drag.pts.shift();
      var s = flickStats(drag); showStrength(s.power, 'Flicking… ' + strengthLabel(s.power)); updateArrow(s.aim);
    }
    function onUp(ev) {
      if (!drag) return;
      var d = drag; drag = null; try { stage.releasePointerCapture(ev.pointerId); } catch (e) {}
      var s = flickStats(d); dbgFlick = { pts: d.pts.length, speed: s.speed, len: s.len, power: s.power, steady: s.steady, aim: s.aim, h: d.h };
      if (!s.up || s.len < 28) { showStrength(0, 'That was too short. Flick upward and let go!'); updateArrow(null); return; }
      Sound.whirr(s.power, 2.5); recordStrength(s.power, strengthLabel(s.power) + (s.steady > 0.8 ? ' · Nice and straight!' : s.steady < 0.45 ? ' · Wobbly — try a straighter flick' : ''));
      sendSpin({ power: s.power, aim: s.aim, steady: s.steady });
    }
    function sendSpin(input) {
      updateArrow(null);
      if (mode === 'dreidel-gelt') { startGeltLive(input); return; }
      submit(input, function () { /* he may try again */ });
    }
    stage.addEventListener('pointerdown', onDown); stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp); stage.addEventListener('pointercancel', function () { drag = null; updateArrow(null); });
    stopBtn.addEventListener('click', function () { Sound.unlock(); if (canSpin()) stopLetter(); });
    function updateArrow(aim) {
      if (!glOk || !arrow) return;
      if (aim == null || !dre[me] || mode === 'dreidel-classic' || mode === 'dreidel-longest' || mode === 'dreidel-letter' || mode === 'dreidel-gelt') { arrow.visible = false; return; }
      var d = dre[me], dx, dz, len = 1.3;
      if (mode === 'dreidel-battle') {
        var px = d.root.position.x / S, py = -d.root.position.z / S, h = Math.atan2(-py, -px) + aim * 0.9; dx = Math.cos(h); dz = -Math.sin(h);
      } else { var ang = aim * (mode === 'dreidel-target' ? 0.61 : 0.3); dx = Math.sin(ang); dz = -Math.cos(ang); }
      arrow.position.set(d.root.position.x + dx * len, 0.3, d.root.position.z + dz * len);
      arrow.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(dx, 0, dz).normalize()); arrow.visible = true;
    }

    // Power meter: tap to stop the swinging aim arrow, then the power meter. A golden zone gives the steadiest spin.
    var ZONE = [0.72, 0.92];
    function meterStages() { return info.aim ? ['aim', 'power'] : ['power']; }
    function meterValue(stage, t) {
      if (stage === 'aim') return Math.sin(t / 1.9 * TAU);
      var u = (t / 1.5) % 1; return u < 0.5 ? u * 2 : 2 - u * 2;
    }
    function meterTap() {
      if (!meter) startMeter();
      var st = meterStages()[meter.stage], v = meterValue(st, (nowMs() - meter.t0) / 1000); meter.values[st] = v;
      Sound.tick();
      if (meter.stage + 1 < meterStages().length) { meter.stage += 1; meter.t0 = nowMs(); return; }
      var power = meter.values.power, steady = power >= ZONE[0] && power <= ZONE[1] ? 1 : 0.7, aim = meter.values.aim || 0;
      meter = null; meterBox.hidden = true; Sound.whirr(power, 2.5);
      recordStrength(power, strengthLabel(power) + (steady === 1 ? ' · Golden zone!' : ' · Aim for the golden zone for a steadier spin'));
      sendSpin({ power: power, aim: aim, steady: steady });
    }
    function startMeter() { meter = { stage: 0, t0: nowMs(), values: {} }; }
    function updateMeterUi() {
      var show = glOk && inputMode === 'meter' && mode !== 'dreidel-letter' && canSpin() && !geltLive;
      if (!show) { meterBox.hidden = true; if (!canSpin()) meter = null; return; }
      if (!meter) startMeter();
      meterBox.hidden = false;
      var st = meterStages()[meter.stage], v = meterValue(st, (nowMs() - meter.t0) / 1000);
      meterTitle.textContent = st === 'aim' ? 'Tap to set your direction ➜' : 'Tap to set your power ➜ (aim for the gold)';
      zone.style.display = st === 'power' ? '' : 'none'; zone.style.left = ZONE[0] * 100 + '%'; zone.style.width = (ZONE[1] - ZONE[0]) * 100 + '%';
      needle.style.left = (st === 'aim' ? (v + 1) / 2 : v) * 100 + '%';
      if (st === 'aim') updateArrow(v); else if (meter.values.aim != null) updateArrow(meter.values.aim);
      if (st === 'power') showStrength(v, 'Meter: ' + Math.round(v * 100) + '%');
    }

    // Letter hunt: stop the turning dreidel
    function letterSetup() { return E.roundSetup(mode, dd.seed, dd.round); }
    function stopLetter() {
      var setup = letterSetup(), ms = Math.round(nowMs() - letterT0), d = dre[me];
      ms = clamp(ms, 0, 20000);
      var at = E.letterAt(setup, ms), hit = at.face === setup.letter, precision = Math.round((1 - Math.abs(at.offset) / 45) * 100) / 100;
      if (d) { d.frozen = true; d.ang = at.angle * DEG; poseDreidel(d); }
      timingNote = hit ? 'Great timing! ' + Math.round(precision * 100) + '% centered' : 'Missed it — that was the ' + E.LETTERS[at.face] + '.';
      recordStrength(hit ? precision : 0.05, hit ? 'Timing ' + Math.round(precision * 100) + '%' : 'Wrong face — try again next round');
      sName.textContent = 'Timing'; hit ? Sound.good() : Sound.bad(); Sound.clink();
      submit({ power: hit ? precision : 0, steady: 1, aim: 0, tapMs: ms });
    }

    // Gelt grab: live steering after the launch
    var holdL = false, holdR = false;
    function bindHold(btn, set) {
      ['pointerdown', 'touchstart'].forEach(function (n) { btn.addEventListener(n, function (e) { set(true); e.preventDefault(); e.stopPropagation(); }); });
      ['pointerup', 'pointerleave', 'pointercancel', 'touchend'].forEach(function (n) { btn.addEventListener(n, function () { set(false); }); });
    }
    bindHold(leftBtn, function (v) { holdL = v; }); bindHold(rightBtn, function (v) { holdR = v; });
    var keysDown = {};
    function onKey(ev) {
      var k = ev.key; if (k === 'ArrowLeft' || k === 'a' || k === 'A') keysDown.L = ev.type === 'keydown'; else if (k === 'ArrowRight' || k === 'd' || k === 'D') keysDown.R = ev.type === 'keydown'; else return;
      if (geltLive) ev.preventDefault();
    }
    window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKey);
    var pointerWorld = null, ray = glOk ? new T.Raycaster() : null, plane = glOk ? new T.Plane(new T.Vector3(0, 1, 0), -0.1) : null;
    function trackPointer(ev) {
      if (!geltLive || !glOk) return;
      var r = stage.getBoundingClientRect(), x = ((ev.clientX - r.left) / r.width) * 2 - 1, y = -((ev.clientY - r.top) / r.height) * 2 + 1;
      ray.setFromCamera({ x: x, y: y }, camera); var out = new T.Vector3();
      if (ray.ray.intersectPlane(plane, out)) pointerWorld = { x: out.x, z: out.z };
    }
    stage.addEventListener('pointermove', trackPointer); stage.addEventListener('pointerdown', trackPointer);
    function startGeltLive(input) {
      var setup = E.roundSetup(mode, dd.seed, dd.round), s = E.geltStart(setup, input);
      geltLive = { input: input, s: s, steer: '', next: nowMs() + 600, setup: setup, round: dd.round }; pointerWorld = null; meterBox.hidden = true;
      var d = dre[me]; resetDreidel(d); d.root.visible = true; d.live = true;
      var p = w(s.x, s.y); d.root.position.set(p.x, 0, p.z); steer.hidden = false;
      showBanner('Go! Steer to grab the gelt 🪙', 'Move your finger or mouse where you want to go, or use ◀ ▶ / arrow keys.', 2600);
      Sound.whirr(input.power, 3);
    }
    function geltStepLive(now) {
      var g = geltLive; if (!g) return;
      while (now >= g.next && g.s.t < g.s.ticks) {
        var ch = 'S';
        if (keysDown.L || holdL) ch = 'L'; else if (keysDown.R || holdR) ch = 'R';
        else if (pointerWorld) {
          var tx = pointerWorld.x / S, ty = -pointerWorld.z / S, diff = Math.atan2(tx - g.s.x, ty - g.s.y) - g.s.h;
          diff = Math.atan2(Math.sin(diff), Math.cos(diff)); ch = diff > 0.12 ? 'R' : diff < -0.12 ? 'L' : 'S';
        }
        var before = g.s.score; g.steer += ch; E.geltTick(g.s, ch); g.next += 100;
        if (g.s.score > before) { Sound.coin(); }
      }
      var d = dre[me], p = w(g.s.x, g.s.y);
      d.root.position.x = lerp(d.root.position.x, p.x, 0.35); d.root.position.z = lerp(d.root.position.z, p.z, 0.35); d.ang += 0.5; poseDreidel(d);
      geltCoinMeshes.forEach(function (m, i) { m.visible = g.s.got.indexOf(i) < 0; });
      var left = Math.max(0, Math.ceil((g.s.ticks - g.s.t) / 10));
      hint.hidden = false; hint.textContent = '⏱ ' + left + 's · Gelt: ' + g.s.score;
      if (g.s.t >= g.s.ticks) {
        var input = Object.assign({}, g.input, { steer: g.steer }); geltLive = null; steer.hidden = true;
        showBanner('Time! You grabbed ' + g.s.score + ' gelt', 'Waiting for your classmates…', 4000);
        submit(input);
      }
    }

    // ── Banner, HUD, hints ──
    var bannerTimer = 0;
    function showBanner(title, small, ms) {
      banner.replaceChildren(document.createTextNode(title)); if (small) banner.append(el('small', '', small)); banner.hidden = false;
      clearTimeout(bannerTimer); if (ms) bannerTimer = setTimeout(function () { banner.hidden = true; }, ms);
    }
    function refreshHud() {
      if (!dd) return;
      roundEl.textContent = dd.finished || room.finished ? 'Game over' : 'Round ' + Math.min(dd.round, dd.rounds) + ' of ' + dd.rounds;
      scoresEl.replaceChildren();
      (dd.order || order).forEach(function (id) {
        var chip = el('span', 'dr-chip' + (id === me ? ' me' : '') + (mode === 'dreidel-classic' && (room.turn || dd.turn) === id ? ' turn' : '') + ((dd.submitted || []).indexOf(id) >= 0 && mode !== 'dreidel-classic' ? ' done' : '')), dot = el('i');
        dot.style.background = colorOf(id); var who = el('b', '', nameOf(id) + (id === me ? ' (you)' : ''));
        chip.append(dot, who, el('span', '', ' ' + ((dd.scores || {})[id] || 0) + (mode === 'dreidel-classic' ? ' 🪙' : ' pts')));
        scoresEl.appendChild(chip);
      });
      var msg = '';
      if (!amPlayer()) msg = 'You are watching this game.';
      else if (dd.finished || room.finished) msg = '';
      else if (anim || queue.length) msg = '';
      else if (mode === 'dreidel-classic') msg = (room.turn || dd.turn) === me ? 'Your turn! ' + HINTS[mode] : 'Waiting for ' + nameOf((room.turn || dd.turn)) + ' to spin…';
      else if (geltLive) msg = '';
      else if (mySubmittedRound === dd.round || (dd.submitted || []).indexOf(me) >= 0) {
        var waiting = (dd.order || order).filter(function (id) { return (dd.submitted || []).indexOf(id) < 0 && id !== me && !/^computer_/.test(id); });
        msg = waiting.length ? 'Spin sent! Waiting for ' + waiting.map(nameOf).join(', ') + '…' : 'Spin sent!';
      } else if (mode === 'dreidel-letter') { var st = letterSetup(); msg = 'Called letter: ' + E.LETTERS[st.letter] + ' (' + E.LETTER_NAMES[st.letter] + '). Tap or press STOP when it faces you!'; }
      else msg = inputMode === 'meter' ? 'Tap the meter at the right moment. ' + (info.aim ? 'First the direction, then the power.' : '') : HINTS[mode];
      hint.hidden = !msg || !!geltLive; if (msg) hint.textContent = msg;
      called.hidden = !(mode === 'dreidel-letter' && glOk && !dd.finished && !room.finished);
    }

    // ── Replays: what the server settled ──
    function startReplay(rec) { queue.push(rec); }
    function nextAnim() {
      if (anim || !queue.length) return;
      var rec = queue.shift(), t0 = nowMs();
      if (rec.kind === 'spin') anim = animClassic(rec, t0);
      else if (mode === 'dreidel-battle') anim = animBattle(rec, t0);
      else if (mode === 'dreidel-target') anim = animTarget(rec, t0);
      else if (mode === 'dreidel-longest') anim = animLongest(rec, t0);
      else if (mode === 'dreidel-bowling') anim = animBowling(rec, t0);
      else if (mode === 'dreidel-gelt') anim = animGelt(rec, t0);
      else if (mode === 'dreidel-letter') anim = animLetter(rec, t0);
      if (anim) { banner.hidden = true; log.textContent = ''; }
      refreshHud();
    }
    function resultLine(rec, id) {
      var r = rec.results[id]; if (!r) return '';
      return nameOf(id) + ': ' + (r.points || 0) + ' pts';
    }
    function summarize(rec) {
      var ids = rec.order || Object.keys(rec.results);
      return ids.slice().sort(function (a, b) { return (rec.results[b].points || 0) - (rec.results[a].points || 0); }).map(function (id) { return nameOf(id) + ' +' + (rec.results[id].points || 0); }).join(' · ');
    }
    function myLine(rec, extra) {
      var r = rec.results[me]; if (!r) return 'Round ' + rec.round;
      return 'Round ' + rec.round + ': you scored ' + (r.points || 0) + (extra ? ' · ' + extra : '');
    }

    function animClassic(rec, t0) {
      var d = dre.center; if (!d || !glOk) return { end: t0 + 400, step: function () {}, done: function () { classicDone(rec); } };
      resetDreidel(d); d.baseScale = 1.25; d.root.scale.setScalar(1.25);
      var color = colorOf(rec.by); d.spinner.children[1].material.color.set(color); d.spinner.children[4].material.color.set(color);
      setLabel(d, nameOf(rec.by) + "'s spin", '#ffe066');
      var finalDeg = rec.letter * 90 + 360 * (6 + (rec.k)), dur = 3800; Sound.whirr(rec.power, 3.6);
      var cands = String(rec.cands).split(',').map(Number), shown = -1;
      return {
        end: t0 + dur + 1700,
        step: function (now) {
          var u = clamp((now - t0) / dur, 0, 1), deg = finalDeg * easeOut(u);
          d.ang = deg * DEG; d.wob = u > 0.72 && u < 1 ? Math.sin(u * 60) * 0.22 * (1 - (u - 0.72) / 0.28) : 0; d.lift = Math.sin(u * Math.PI) * 0.0;
          poseDreidel(d);
          if (u > 0.55 && shown < 0) { shown = 0; showBanner('Spin control: ' + rec.k + (rec.k === 1 ? ' face' : ' faces'), 'Seeing ' + cands.map(function (c) { return E.LETTERS[c]; }).join(' ') + ' … keeping the best!', 2600); }
          if (u >= 1 && shown < 1) {
            shown = 1; Sound.clink(); if (rec.delta > 0) setTimeout(Sound.coin, 250); else if (rec.delta < 0) Sound.bad();
            var effect = ['Nun: nothing happens', 'Gimmel: takes the whole pot! +' + rec.delta + ' 🪙', 'Hey: takes half the pot! +' + rec.delta + ' 🪙', rec.delta ? 'Shin: puts one in the pot' : 'Shin: nothing to put in'][rec.letter];
            showBanner(nameOf(rec.by) + ' spun ' + E.LETTERS[rec.letter] + ' (' + E.LETTER_NAMES[rec.letter] + ')', effect, 4200);
            drawPot(rec.pot);
          }
        },
        done: function () { classicDone(rec); }
      };
    }
    function classicDone(rec) {
      var d = dre.center; if (d) { setLabel(d, (room.turn || dd.turn) ? nameOf((room.turn || dd.turn)) + "'s spin" : 'Dreidel', '#ffe066'); d.wob = 0; }
      drawPot(dd.pot);
    }
    function animBattle(rec, t0) {
      var ids = rec.order, n = ids.length, frames = {}, hits = String(rec.hits || '').split(';').filter(Boolean).map(function (h) { return h.split(':'); });
      ids.forEach(function (id) { frames[id] = nums(rec.results[id].frames); });
      var end = Number(rec.end) || 5, played = 0, nextHit = 0, fell = {}, winner = ids.filter(function (id) { return rec.results[id].out.how === 'last'; })[0];
      ids.forEach(function (id) { var d = dre[id]; if (d) { resetDreidel(d); d.fx = 0; } });
      Sound.whirr(0.8, 3);
      var dur = end * 1000 + 800;
      return {
        end: t0 + dur + 2200,
        step: function (now) {
          var t = Math.min((now - t0) / 1000, end + 0.8), f = t / 0.2;
          ids.forEach(function (id) {
            var d = dre[id], fr = frames[id]; if (!d || !fr || fr.length < 2) return;
            var i0 = Math.min(Math.floor(f), fr.length / 2 - 1), i1 = Math.min(i0 + 1, fr.length / 2 - 1), u = f - Math.floor(f);
            var x = lerp(fr[i0 * 2], fr[i1 * 2], u), y = lerp(fr[i0 * 2 + 1], fr[i1 * 2 + 1], u), out = rec.results[id].out;
            d.root.position.x = x * S; d.root.position.z = -y * S;
            var gone = t >= out.t && out.how !== 'last' && out.how !== 'none';
            if (gone && out.how === 'fell') { d.root.position.y = -Math.min(2.2, (t - out.t) * 3); d.root.scale.setScalar(Math.max(0.01, d.baseScale * (1 - (t - out.t) * 0.7))); if (!fell[id]) { fell[id] = 1; Sound.fall(); } }
            else if (gone && out.how === 'stopped') { d.lie = Math.min(1.45, (t - out.t) * 5); d.wob = 0; d.ang += 0; if (!fell[id]) { fell[id] = 1; Sound.fall(); } }
            else { d.ang += (out.how === 'none' ? 0 : 0.7); d.wob = Math.sin(t * 9 + n) * 0.06; }
            if (out.how === 'fell' && gone) d.ang += 0.2;
            poseDreidel(d); d.root.position.y += 0;
          });
          while (nextHit < hits.length && Number(hits[nextHit][0]) <= t) { Sound.hit(); nextHit += 1; }
          if (t >= end + 0.4 && !played) { played = 1; Sound.win(); showBanner(winner ? nameOf(winner) + ' is the last one spinning! 🏆' : 'Round over', myLine(rec), 5000); log.textContent = summarize(rec); }
        },
        done: function () { }
      };
    }
    function animTarget(rec, t0) {
      var ids = rec.order, setup = E.roundSetup(mode, dd.seed, rec.round), flight = 1700, landed = {};
      ids.forEach(function (id) { var d = dre[id]; if (d) { resetDreidel(d); } });
      Sound.whirr(0.8, 3);
      return {
        end: t0 + flight + 3400,
        step: function (now) {
          var t = now - t0;
          ids.forEach(function (id, i) {
            var d = dre[id], r = rec.results[id]; if (!d || !r) return;
            var u = clamp(t / flight, 0, 1), sx = (i - (ids.length - 1) / 2) * 0.5, sz = 0.9 * S, p = w(r.lx, r.ly);
            d.root.position.x = lerp(sx, p.x, easeOut(u)); d.root.position.z = lerp(sz, p.z, easeOut(u));
            d.lift = Math.sin(u * Math.PI) * 1.4; d.ang += 0.6; d.wob = u < 1 ? 0.12 : Math.sin(now / 90) * 0.05;
            if (r.off && u >= 1) { d.root.position.y = -Math.min(2, (t - flight) / 250); d.root.visible = t - flight < 900; }
            poseDreidel(d);
            if (u >= 1 && !landed[id]) {
              landed[id] = 1; var badge = badgeSprite(r.off ? '✖' : '+' + r.points, r.points >= 7 ? '#7dffb0' : r.points >= 3 ? '#ffd45a' : '#cbd5e1'); badge.position.set(0, 2.4, 0); d.root.add(badge); d.badge = badge;
              if (id === me || ids.length < 3) r.points >= 5 ? Sound.good() : Sound.clink();
            }
          });
          if (t > flight + 400 && !rec._said) { rec._said = 1; var mine = rec.results[me]; showBanner(myLine(rec, mine ? (mine.off ? 'off the table!' : 'landed ' + Math.round(mine.dist * 100) / 100 + ' from the center') : ''), null, 4500); log.textContent = summarize(rec); }
        },
        done: function () { }
      };
    }
    function animLongest(rec, t0) {
      var ids = rec.order, maxS = 0, fell = {}, winner = null;
      ids.forEach(function (id) { var r = rec.results[id]; maxS = Math.max(maxS, r.seconds); if (r.rank === 1) winner = id; var d = dre[id]; if (d) resetDreidel(d); });
      Sound.whirr(0.9, 4);
      return {
        end: t0 + maxS * 1000 + 3500,
        step: function (now) {
          var t = (now - t0) / 1000;
          ids.forEach(function (id) {
            var d = dre[id], r = rec.results[id]; if (!d) return;
            var left = r.seconds - t;
            if (left > 0) { d.ang += 0.9 * clamp(left / 3, 0.3, 1); d.wob = left < 1.8 ? Math.sin(t * 22) * 0.18 * (1 - left / 1.8) : 0; d.lie = 0; }
            else { d.lie = Math.min(1.45, -left * 4); d.wob = 0; if (!fell[id]) { fell[id] = 1; Sound.fall(); } }
            poseDreidel(d);
          });
          if (!rec._said && t > maxS + 0.8) {
            rec._said = 1; Sound.win(); var r = rec.results[me];
            showBanner((winner ? nameOf(winner) : 'Someone') + ' spun the longest! 🏆', 'Round ' + rec.round + (r ? ': your spin lasted ' + r.seconds + 's (#' + r.rank + ')' : ''), 5000); log.textContent = summarize(rec);
          }
          hint.hidden = false; hint.textContent = '⏱ ' + Math.min(t, maxS).toFixed(1) + 's';
        },
        done: function () { hint.hidden = true; }
      };
    }
    function animBowling(rec, t0) {
      var ids = rec.order, setup = E.bowlingSetup(), maxEnd = 0, plans = {}, played = {};
      ids.forEach(function (id) {
        var r = rec.results[id], d = dre[id], pins = pinMeshes[id]; if (!d || !pins) return;
        resetDreidel(d); d.baseScale = 0.62; pins.forEach(function (pg) { pg.rotation.set(0, 0, 0); pg.position.copy(pg.userData.base); });
        var down = String(r.pins || '').split(',').filter(Boolean).map(Number), reach = r.reach, travel = 600 + reach * 700;
        var direct = {}; setup.pins.forEach(function (p, i) { if (down.indexOf(i) >= 0 && p.y <= reach + 0.05 && Math.abs(r.slope * p.y + r.curve * (p.y / 3) * (p.y / 3) - p.x) < 0.16) direct[i] = travel * Math.min(1, p.y / Math.max(reach, 0.1)); });
        var fallAt = {}; down.forEach(function (i, k) { fallAt[i] = direct[i] != null ? direct[i] : travel * 0.95 + 280 + (k % 5) * 90; });
        plans[id] = { travel: travel, down: down, fallAt: fallAt, r: r }; maxEnd = Math.max(maxEnd, travel, travel * 0.95 + 280 + 9 * 90 + 700);
      });
      Sound.whirr(0.8, 2.5);
      return {
        end: t0 + maxEnd + 2500,
        step: function (now) {
          var t = now - t0;
          ids.forEach(function (id, li) {
            var d = dre[id], pl = plans[id]; if (!d || !pl) return;
            var u = clamp(t / pl.travel, 0, 1), y = u * pl.r.reach, x = pl.r.slope * y + pl.r.curve * (y / 3) * (y / 3);
            var lx = (li - (ids.length - 1) / 2) * laneInfo.spacing;
            d.root.position.set(lx + x * 1.5, 0, 1.2 - y * 1.5 - (y > 0 ? 0 : 0)); d.ang += 0.8; d.wob = 0.05;
            if (u >= 1) { d.lie = Math.min(1.45, (t - pl.travel) / 160); }
            poseDreidel(d);
            pl.down.forEach(function (i) {
              var pg = pinMeshes[id][i], ft = pl.fallAt[i]; if (t < ft) return;
              var fu = clamp((t - ft) / 500, 0, 1); pg.rotation.z = fu * 1.5 * (i % 2 ? 1 : -1); pg.rotation.x = -fu * 0.4; pg.position.y = fu * 0.05;
              if (!played[id + i]) { played[id + i] = 1; if (Object.keys(played).length % 2) Sound.pin(); }
            });
          });
          if (t > maxEnd * 0.9 && !rec._said) {
            rec._said = 1; var m = rec.results[me]; var strike = m && m.n === 10; strike ? Sound.win() : Sound.good();
            showBanner(strike ? 'STRIKE! 🎳' : myLine(rec, m ? m.n + ' pins down' : ''), strike ? 'All ten pins!' : null, 4500); log.textContent = summarize(rec);
          }
        },
        done: function () { }
      };
    }
    function animGelt(rec, t0) {
      var ids = rec.order, paths = {}, maxLen = 0, setup = E.roundSetup(mode, dd.seed, rec.round), dur = 4200, gone = {};
      buildCoins(setup);
      ids.forEach(function (id) { var d = dre[id]; if (d) { resetDreidel(d); d.root.visible = true; } paths[id] = nums(rec.results[id].path); maxLen = Math.max(maxLen, paths[id].length / 2); });
      Sound.whirr(0.8, 3);
      return {
        end: t0 + dur + 3000,
        step: function (now) {
          var u = clamp((now - t0) / dur, 0, 1);
          ids.forEach(function (id) {
            var d = dre[id], p = paths[id]; if (!d || p.length < 2) return;
            var f = u * (p.length / 2 - 1), i0 = Math.floor(f), i1 = Math.min(i0 + 1, p.length / 2 - 1), k = f - i0, pos = w(lerp(p[i0 * 2], p[i1 * 2], k), lerp(p[i0 * 2 + 1], p[i1 * 2 + 1], k));
            d.root.position.x = pos.x; d.root.position.z = pos.z; d.ang += 0.5; d.wob = 0.06; poseDreidel(d);
            var got = String(rec.results[id].got || '').split(',').filter(Boolean).map(Number);
            got.forEach(function (ci, gi) { if (u >= (gi + 1) / (got.length + 1) && !gone[ci]) { gone[ci] = 1; if (geltCoinMeshes[ci]) geltCoinMeshes[ci].visible = false; Sound.coin(); } });
          });
          if (u >= 1 && !rec._said) { rec._said = 1; var m = rec.results[me]; showBanner(myLine(rec, m ? m.score + ' gelt grabbed' : ''), null, 4500); log.textContent = summarize(rec); Sound.good(); }
        },
        done: function () { }
      };
    }
    function animLetter(rec, t0) {
      var ids = rec.order, setup = E.roundSetup(mode, dd.seed, rec.round), n = ids.length;
      ensureDreidels(ids, 1.0); Object.keys(dre).forEach(function (id) { var d = dre[id]; resetDreidel(d); d.baseScale = 1.0; d.root.scale.setScalar(1.0); d.root.visible = true; if (d.label) d.label.visible = true; });
      ids.forEach(function (id, i) {
        var d = dre[id], r = rec.results[id]; if (!d) return;
        d.root.position.set((i - (n - 1) / 2) * Math.min(1.6, 6 / Math.max(n, 1)), 0, 0); d.root.scale.setScalar(Math.min(1.0, 3.2 / Math.max(n, 3)));
        d.ang = (r.tapMs >= 0 ? E.letterAt(setup, r.tapMs).angle : 0) * DEG; poseDreidel(d);
        var b = badgeSprite(r.hit ? '+' + r.points : '✖', r.hit ? '#7dffb0' : '#fca5a5'); b.position.set(0, 2.5, 0); d.root.add(b); d.badge = b;
      });
      called.hidden = false; var hitMe = rec.results[me] && rec.results[me].hit;
      showBanner('The letter was ' + E.LETTERS[setup.letter] + ' (' + E.LETTER_NAMES[setup.letter] + ')', myLine(rec, hitMe ? 'perfect timing!' : 'not this time'), 3400); log.textContent = summarize(rec);
      hitMe ? Sound.good() : Sound.bad();
      return { end: t0 + 3400, step: function () {}, done: function () { var m = dre[me]; if (m && m.badge) { m.root.remove(m.badge); m.badge = null; } } };
    }

    // ── Final results ──
    function showFinal() {
      if (finalShown) return; finalShown = true;
      var rows = (dd.order || order).slice().sort(function (a, b) { return ((dd.scores || {})[b] || 0) - ((dd.scores || {})[a] || 0); });
      var card = el('div', 'dr-results-card'), win = room.winner || dd.winner || rows[0];
      card.append(el('h3', '', win === me ? '🏆 You win!' : '🏆 ' + nameOf(win) + ' wins!'));
      card.append(el('div', '', mode === 'dreidel-classic' ? 'Final gelt' : 'Final points'));
      var ol = el('ol'); rows.forEach(function (id, i) {
        var li = el('li', (id === me ? 'me ' : '') + (id === win ? 'win' : '')); li.append(el('span', '', (i + 1) + '. ' + nameOf(id) + (id === me ? ' (you)' : '')), el('span', '', String((dd.scores || {})[id] || 0) + (mode === 'dreidel-classic' ? ' 🪙' : ' pts'))); ol.appendChild(li);
      });
      card.append(ol); results.replaceChildren(card); results.hidden = false; hint.hidden = true; Sound.win();
    }

    // ── Frame loop ──
    function frame(ts) {
      if (destroyed) return; raf = requestAnimationFrame(frame);
      var now = nowMs(), dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016); lastTs = ts;
      if (!dd) return;
      if (glOk) {
        ensureResize(); clock += dt;
        if (!anim && queue.length) nextAnim();
        if (anim) { anim.step(now); if (now >= anim.end) { var a = anim; anim = null; a.done(); banner.hidden = true; if (dd && !dd.finished && !room.finished) sceneRound = 0; refreshHud(); nextAnim(); } }
        if (!anim && !queue.length && dd && !dd.finished && !room.finished && sceneRound !== dd.round) setupRound(dd.round);
        if (!anim && mode === 'dreidel-classic' && dre.center && sceneRound) { idleSpin(dre.center, dt, 1.0); if (dre.center.label) dre.center.label.visible = true; }
        if (!anim && sceneRound) {
          Object.keys(dre).forEach(function (id) {
            var d = dre[id]; if (mode === 'dreidel-letter') {
              if (d.frozen) return; var setup = letterSetup(), ms = now - letterT0, a = (setup.phase0 + setup.omega * ms / 1000) % 360; d.ang = a * DEG; poseDreidel(d);
            } else if (mode !== 'dreidel-classic' && !(geltLive && id === me)) { if (!(mode === 'dreidel-gelt' && !d.root.visible)) idleSpin(d, dt, mySubmittedRound === dd.round || id !== me ? 3 : 1.4); }
          });
        }
        if (geltLive) geltStepLive(now);
        updateMeterUi();
        if (scene.userData.menorah) scene.userData.menorah.children.forEach(function (c) { if (c.userData.flame) c.scale.y = 1.5 + Math.sin(clock * 9 + c.position.x * 5) * 0.25; });
        if ((dd.finished || room.finished) && !anim && !queue.length) showFinal();
        renderer.render(scene, camera);
      }
      // A classmate who walked away must not hold the game: after the timer any screen may move it on.
      if (room && room.state === 'playing' && !dd.finished && !anim && !queue.length && now - lastTimeout > 3000) {
        var limit = mode === 'dreidel-classic' ? dd.turnEnds : dd.roundEnds;
        if (limit && opts.serverNow() > limit + 1200 && amPlayer()) { lastTimeout = now; Promise.resolve().then(function () { return opts.send({ type: 'timeout' }); }).catch(function () {}); }
      }
    }

    // ── Updates from the room ──
    function update(r) {
      room = r; dd = r && r.dreidel; if (!dd) return;
      names = {}; (r.players || []).forEach(function (p) { names[p.studentId] = p.name; });
      order = (dd.order || []).filter(Boolean);
      var recent = dd.recent ? Object.keys(dd.recent).map(function (k) { return dd.recent[k]; }).sort(function (a, b) { return a.seq - b.seq; }) : [];
      if (seenSeq === null) { seenSeq = dd.lastSeq || 0; if (!dd.finished && !r.finished) { /* joined mid-game: show the table as it is */ } else if (dd.last && glOk && dd.last.kind === 'round') { /* finished before we arrived */ } }
      else if (dd.lastSeq > seenSeq) {
        if (mode === 'dreidel-classic') recent.filter(function (s) { return s.seq > seenSeq; }).forEach(startReplay);
        else if (dd.last) startReplay(dd.last);
        seenSeq = dd.lastSeq;
      }
      if (glOk && !scene.userData.built) { scene.userData.built = true; buildScene(); setInputMode(inputMode); raf = requestAnimationFrame(frame); }
      if (glOk && !sceneRound && !anim && !queue.length && !dd.finished && !r.finished) setupRound(dd.round);
      if (glOk && sceneRound === dd.round && mode === 'dreidel-classic' && !anim) drawPotIf();
      if (!glOk) { raf = raf || requestAnimationFrame(frame); }
      refreshHud();
    }
    var potShown = -1;
    function drawPotIf() { if (potShown !== dd.pot) { potShown = dd.pot; drawPot(dd.pot); } }
    function destroy() {
      destroyed = true; cancelAnimationFrame(raf); window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey);
      try { if (renderer) renderer.dispose(); } catch (e) {} mount.replaceChildren();
    }
    flickBtn.setAttribute('aria-pressed', inputMode === 'flick'); meterBtn.setAttribute('aria-pressed', inputMode === 'meter');
    // A tiny hook so automated browser checks can read what the table shows.
    window.__dreidelDebug = { state: function () { return { mode: mode, round: dd && dd.round, sceneRound: sceneRound, animating: !!anim, queued: queue.length, canSpin: canSpin(), glOk: glOk, inputMode: inputMode, bestPower: best, lastPower: lastPower, submitted: dd && dd.submitted, finalShown: finalShown, flick: dbgFlick }; }, spin: function (input) { if (canSpin()) sendSpin(input); } };
    return { update: update, destroy: destroy };
  }

  window.FTT_DREIDEL_UI = { create: create, Sound: Sound, rules: HINTS };
})();
