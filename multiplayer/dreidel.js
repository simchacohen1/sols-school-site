(function () {
  'use strict';
  // Dreidel arcade screen: a 3D Chanukah table, ONE simple control (aim with the pointer, hold to charge the power bar, let go to spin), sound, and the seven modes.
  // The server settles every round with FTT_DREIDEL (backend/functions/dreidel-engine.js); this file only draws what it settled.
  var E = window.FTT_DREIDEL, T = window.THREE;
  var COLORS = ['#2563eb', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#f97316'];
  var TAU = Math.PI * 2, S = 3.0, DEG = Math.PI / 180;
  var HINTS = {
    'dreidel-classic': 'Hold the mouse button, your finger or the space bar to charge, then let go! A stronger, steadier spin lets you see more faces and keep the best one.',
    'dreidel-battle': 'Aim at your rivals, hold to charge, let go! Hit them to drain their spin, but a spin that is too wild can send you off the edge!',
    'dreidel-target': 'Aim at the bullseye, hold to charge, let go! A stronger spin lands farther away, a steadier one lands closer to where you aim.',
    'dreidel-longest': 'Hold to charge, let go in the golden zone: the stronger and steadier the spin, the longer it lasts.',
    'dreidel-bowling': 'Aim down the lane, hold to charge, let go! Hit the front pin and let the pins fall!',
    'dreidel-gelt': 'Aim, hold, let go to launch your dreidel, then steer it with your finger, mouse or the arrow keys to grab the gelt.',
    'dreidel-letter': 'Watch the dreidel turn. Tap when the called letter faces you!',
    'dreidel-distance': 'Aim down the runway, hold to charge, let go! The dreidel that travels farthest while still spinning wins.',
    'dreidel-championship': 'Pick three dreidels. Each round is a different game: the dreidel that finishes last is out. Last boy with a dreidel left wins!'
  };
  var strengthLabel = function (power) {
    var p = Math.round(Math.max(0, Math.min(1, power)) * 100);
    return p >= 90 ? 'Amazing spin! 🌟' : p >= 75 ? 'Strong spin!' : p >= 50 ? 'Good spin' : p >= 25 ? 'Gentle spin: let the bar rise higher' : 'Weak spin: hold longer before you let go';
  };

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
  var faceTextures = null, streakTex = null, shadowTex = null, glowTex = null;
  function streakTexture() {
    var c = document.createElement('canvas'); c.width = 256; c.height = 64; var g = c.getContext('2d');
    for (var i = 0; i < 16; i += 1) { g.fillStyle = 'rgba(255,255,255,' + (i % 2 ? 0.6 : 0.2) + ')'; g.fillRect(i * 16, 0, 9, 64); }
    var tex = new T.CanvasTexture(c); tex.wrapS = T.RepeatWrapping; return tex;
  }
  function radialTexture(inner, outer) {
    var c = document.createElement('canvas'); c.width = c.height = 128; var g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, inner); gr.addColorStop(1, outer); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c);
  }
  // A real dreidel: a cube with a letter on each side, a pyramid that ends in a tip below it, a sloped shoulder and a handle above it.
  // Its shape follows the dreidel type: the width of its body from its size, a sharp, rounded or wide blunt tip from its tip radius, and
  // the heavy iron ones are shiny metal.
  function makeDreidel(colorHex, scale, typeId, trimHex) {
    if (!faceTextures) { faceTextures = E.LETTERS.map(letterTexture); streakTex = streakTexture(); shadowTex = radialTexture('rgba(0,0,0,0.5)', 'rgba(0,0,0,0)'); }
    var dt = E.dreidelOf(typeId || 'classic'), wk = clamp(Math.pow(dt.R / 0.02, 0.85), 0.7, 1.45), metal = dt.id === 'anvil' || dt.id === 'tank';
    var face = function (i) { return new T.MeshStandardMaterial({ map: faceTextures[i], roughness: 0.4, metalness: 0.05 }); };
    var plain = new T.MeshStandardMaterial({ color: 0xf6dd8a, roughness: 0.5 });
    var tint = new T.MeshStandardMaterial({ color: new T.Color(colorHex), roughness: metal ? 0.28 : 0.3, metalness: metal ? 0.85 : 0.2 });
    var gold = new T.MeshStandardMaterial({ color: 0xe0a91c, metalness: 0.6, roughness: 0.3, emissive: 0x4a3200, emissiveIntensity: 0.4 });
    var trim = trimHex ? new T.MeshStandardMaterial({ color: new T.Color(trimHex), metalness: 0.4, roughness: 0.35 }) : gold;
    var TIP = dt.tip === 'sharp' ? 0.95 : dt.tip === 'wide' ? 0.45 : 0.7, BODY = 0.72 * wk, HALF = BODY / 2, DIAG = HALF * Math.SQRT2;
    var tipR = dt.tip === 'sharp' ? 0.012 : dt.tip === 'wide' ? 0.16 * wk : 0.05;
    // Box faces are +x, -x, +y, -y, +z, -z. In front (+z) נ, then clockwise ג (+x), ה (-z), ש (-x), so angle 0/90/180/270 shows נ ג ה ש.
    var body = new T.Mesh(new T.BoxGeometry(BODY, BODY, BODY), [face(1), face(3), plain, plain, face(0), face(2)]); body.position.y = TIP + HALF;
    var point = new T.Mesh(new T.CylinderGeometry(DIAG, tipR, TIP, 4, 1), tint); point.rotation.y = Math.PI / 4; point.position.y = TIP / 2;
    var tipBall = new T.Mesh(new T.SphereGeometry(Math.max(0.03, tipR * 0.95), 10, 6), gold); tipBall.position.y = Math.max(0.02, tipR * 0.5);
    var lowerBand = new T.Mesh(new T.BoxGeometry(BODY + 0.03, 0.05, BODY + 0.03), trim); lowerBand.position.y = TIP + 0.01;
    var upperBand = new T.Mesh(new T.BoxGeometry(BODY + 0.03, 0.05, BODY + 0.03), trim); upperBand.position.y = TIP + BODY - 0.01;
    var shoulder = new T.Mesh(new T.CylinderGeometry(0.15, DIAG, 0.22, 4, 1), tint); shoulder.rotation.y = Math.PI / 4; shoulder.position.y = TIP + BODY + 0.11;
    var stem = new T.Mesh(new T.CylinderGeometry(0.05, 0.065, 0.5, 12), gold); stem.position.y = TIP + BODY + 0.22 + 0.25;
    var cap = new T.Mesh(new T.SphereGeometry(0.1, 14, 10), gold); cap.position.y = TIP + BODY + 0.22 + 0.52;
    // A faint striped sleeve that fades in when the dreidel turns fast, so a quick spin reads as motion instead of a flicker.
    var blurMat = new T.MeshBasicMaterial({ map: streakTex, color: 0xfff6c8, transparent: true, opacity: 0, side: T.DoubleSide, depthWrite: false });
    var blur = new T.Mesh(new T.CylinderGeometry(DIAG + 0.06, DIAG + 0.06, BODY + 0.2, 28, 1, true), blurMat); blur.position.y = TIP + HALF;
    var blurPoint = new T.Mesh(new T.CylinderGeometry(DIAG + 0.04, 0.03, TIP, 28, 1, true), blurMat); blurPoint.position.y = TIP / 2;
    var spinner = new T.Group(); spinner.add(body, point, tipBall, lowerBand, upperBand, shoulder, stem, cap, blur, blurPoint);
    var pivot = new T.Group(); pivot.add(spinner); pivot.scale.setScalar(0.82);
    var ringMat = new T.MeshBasicMaterial({ color: 0xfff1b0, transparent: true, opacity: 0, side: T.DoubleSide, depthWrite: false });
    var ring = new T.Mesh(new T.RingGeometry(0.12 * wk, 0.5 * wk, 28), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03;
    var shadow = new T.Mesh(new T.CircleGeometry(0.62 * wk, 24), new T.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })); shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.012;
    var root = new T.Group(); root.add(shadow, ring, pivot); root.scale.setScalar(scale || 1);
    return { root: root, pivot: pivot, spinner: spinner, blur: blurMat, ring: ringMat, shadow: shadow, tint: tint, trim: trim, typeId: dt.id, height: (TIP + BODY + 0.22 + 0.62) * 0.82,
      ang: 0, omega: 0, lie: 0, wob: 0, color: colorHex, label: null, badge: null, alive: true };
  }
  function setLabel(d, text, color) {
    if (d.label) { d.root.remove(d.label); d.label.material.map.dispose(); d.label.material.dispose(); }
    d.label = textSprite(text, color || '#fff', 2.3); d.label.position.set(0, (d.height || 1.9) + 0.55, 0); d.root.add(d.label);
  }

  // ── The screen ────────────────────────────────────────────────────────────────────────────────────────────────
  function createInner(opts) {
    var mount = opts.mount, mode = opts.gameKey, me = opts.me, info = E.MODES[mode];
    var room = null, dd = null, names = {}, order = [];
    var seenSeq = null, queue = [], anim = null, sceneRound = 0, mySubmittedRound = 0, destroyed = false, lastTimeout = 0, finalShown = false;
    var best = 0, lastPower = null, timingNote = '', typeOverride = {};
    var embedded = opts.embedded === true;     // inside the Championship screen: that screen shows the results and the round headings

    // DOM
    mount.replaceChildren();
    var wrap = el('div', 'dr-wrap'), hud = el('div', 'dr-hud'), roundEl = el('span', 'dr-round', ''), scoresEl = el('div', 'dr-scores');
    var muteBtn = el('button', 'dr-mute', Sound.isMuted() ? '🔇 Sound off' : '🔊 Sound on'); muteBtn.type = 'button';
    muteBtn.addEventListener('click', function () { Sound.setMuted(!Sound.isMuted()); muteBtn.textContent = Sound.isMuted() ? '🔇 Sound off' : '🔊 Sound on'; Sound.unlock(); Sound.tick(); });
    hud.append(roundEl, scoresEl, muteBtn);
    var stage = el('div', 'dr-stage'), canvas = el('canvas'); canvas.setAttribute('aria-label', 'Dreidel table. Point where you want to go, hold to charge the power bar, and let go to spin.');
    var banner = el('div', 'dr-banner'), hint = el('div', 'dr-hint'), called = el('div', 'dr-called'), results = el('div', 'dr-results');
    banner.hidden = true; called.hidden = true; results.hidden = true;
    banner.setAttribute('role', 'status'); banner.setAttribute('aria-live', 'polite');
    var meterBox = el('div', 'dr-meter'), meterTitle = el('b', '', ''), track = el('div', 'dr-track'), fill = el('i', 'dr-fill'), zone = el('div', 'dr-zone'), needle = el('div', 'dr-needle');
    track.append(fill, zone, needle); meterBox.append(meterTitle, track); meterBox.hidden = true;
    var steer = el('div', 'dr-steer'), leftBtn = el('button', '', '◀'), rightBtn = el('button', '', '▶'); leftBtn.type = rightBtn.type = 'button'; steer.append(leftBtn, rightBtn); steer.hidden = true;
    leftBtn.setAttribute('aria-label', 'Steer left'); rightBtn.setAttribute('aria-label', 'Steer right');
    var intro = el('div', 'dr-intro'); intro.hidden = true; intro.setAttribute('role', 'status');
    stage.append(canvas, banner, called, meterBox, steer, intro, hint, results);
    var controls = el('div', 'dr-controls'), strength = el('div', 'dr-strength'), sTop = el('div', 'dr-strength-top'), sName = el('span', '', 'Spin strength'), sVal = el('span', '', '—');
    var bar = el('div', 'dr-bar'), barFill = el('i'), sNote = el('small', '', 'Hold to charge the bar, let go to spin.');
    sTop.append(sName, sVal); bar.append(barFill); strength.append(sTop, bar, sNote);
    var stopBtn = el('button', 'dr-stop', '✋ STOP'); stopBtn.type = 'button'; stopBtn.hidden = mode !== 'dreidel-letter';
    controls.append(strength); if (mode === 'dreidel-letter') controls.append(stopBtn);
    var log = el('div', 'dr-log', ''); log.setAttribute('aria-live', 'polite');
    wrap.append(hud, stage, controls, log); mount.append(wrap);
    // 3D
    var renderer, scene, camera, ctl = null, dre = {}, world, clock = 0, raf = 0, lastTs = 0, glOk = true, fdt = 0.016, frameNo = 0, slowSum = 0, slowFrames = 0, slowLast = 0;
    try {
      renderer = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      scene = new T.Scene(); camera = new T.PerspectiveCamera(46, 1, 0.1, 100); world = new T.Group(); scene.add(world);
    } catch (e) { glOk = false; }
    if (!glOk) {
      stage.replaceChildren(el('div', 'dr-fallback', 'The 3D table could not start on this device. Try a different browser or device to play Dreidel.'));
    }

    function nameOf(id) { return names[id] || 'A classmate'; }
    // The dreidel a boy plays: chosen before the game (and, in the Championship, revealed in the replay of the round).
    function typeOf(id) { if (typeOverride[id]) return typeOverride[id]; var p = dd && dd.picks && dd.picks[id]; return (p && p[0]) || E.DEFAULT_DREIDEL; }
    function typeName(id) { return E.dreidelOf(typeOf(id)).name; }
    function labelOf(id) { return nameOf(id) + (id === me ? ' (you)' : '') + ' · ' + typeName(id); }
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
      var men = new T.Group(), gold = new T.MeshStandardMaterial({ color: 0xe8b420, metalness: 0.75, roughness: 0.28, emissive: 0x3d2a00, emissiveIntensity: 0.35 });
      var wax = new T.MeshStandardMaterial({ color: 0xfff7e0, roughness: 0.6 });
      if (!glowTex) glowTex = radialTexture('rgba(255,220,120,0.95)', 'rgba(255,140,0,0)');
      // Chabad style: a straight central stem, eight straight diagonal arms (no curves) that all end at the same height so the
      // eight lights stand in one even row, and the shamash set apart on top of the stem, higher than the row.
      var ROW_Y = 1.75, SPACING = 0.4, SLOPE = 0.55, STEM_TOP = ROW_Y + 0.5;
      var foot = new T.Mesh(new T.CylinderGeometry(0.62, 0.74, 0.14, 24), gold); foot.position.y = 0.07; men.add(foot);
      var foot2 = new T.Mesh(new T.CylinderGeometry(0.3, 0.5, 0.18, 24), gold); foot2.position.y = 0.23; men.add(foot2);
      var stem = new T.Mesh(new T.CylinderGeometry(0.06, 0.09, STEM_TOP - 0.3, 12), gold); stem.position.y = 0.3 + (STEM_TOP - 0.3) / 2; men.add(stem);
      var knob = new T.Mesh(new T.SphereGeometry(0.13, 12, 8), gold); knob.position.y = 0.85; men.add(knob);
      // one straight bar from (x1,y1) to (x2,y2)
      var bar = function (x1, y1, x2, y2) {
        var dx = x2 - x1, dy = y2 - y1, len = Math.sqrt(dx * dx + dy * dy);
        var m = new T.Mesh(new T.CylinderGeometry(0.04, 0.04, len, 8), gold);
        m.position.set((x1 + x2) / 2, (y1 + y2) / 2, 0); m.rotation.z = -Math.atan2(dx, dy); men.add(m);
      };
      var candle = function (x, y, h) {
        var cup = new T.Mesh(new T.CylinderGeometry(0.11, 0.05, 0.1, 12), gold); cup.position.set(x, y + 0.02, 0); men.add(cup);
        var wick = new T.Mesh(new T.CylinderGeometry(0.045, 0.045, h, 10), wax); wick.position.set(x, y + 0.07 + h / 2, 0); men.add(wick);
        var flame = new T.Mesh(new T.SphereGeometry(0.08, 10, 8), new T.MeshBasicMaterial({ color: 0xffd45a })); flame.scale.y = 1.7; flame.position.set(x, y + 0.07 + h + 0.12, 0); flame.userData.flame = true; men.add(flame);
        var glow = new T.Sprite(new T.SpriteMaterial({ map: glowTex, blending: T.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.85 })); glow.scale.set(0.55, 0.55, 1); glow.position.set(x, y + 0.07 + h + 0.14, 0); glow.userData.glow = true; men.add(glow);
      };
      for (var k = 0; k < 4; k += 1) {
        var r = SPACING * (k + 0.5);   // lights at ±0.2, ±0.6, ±1.0, ±1.4: eight, evenly spaced
        var startY = ROW_Y - r * SLOPE;   // each straight arm leaves the stem lower the farther out it goes
        bar(0, startY, -r, ROW_Y); bar(0, startY, r, ROW_Y);
        candle(-r, ROW_Y, 0.4); candle(r, ROW_Y, 0.4);
      }
      candle(0, STEM_TOP, 0.5);       // the shamash, the helper candle, stands apart on top of the stem, above the row
      men.rotation.y = 0.35; scene.add(men); scene.userData.menorah = men;
    }

    // Put the menorah where the picture has room: try a few spots around the table, shrink it until all of it is inside the
    // picture (any screen shape), and keep the spot where it can be the biggest. First try to keep clear of the power bar at the
    // top; if a small screen has no room for that, allow it up there.
    var menorahState = { fits: false, scale: 0 };
    function fitMenorah() {
      var men = scene && scene.userData.menorah; if (!men || !glOk) return;
      var spots = mode === 'dreidel-bowling' || mode === 'dreidel-distance' ? [[-6.2, -7.2], [6.2, -7.2], [0, -9.6], [-8, -4]] : [[-4.7, -3.3], [-5.9, -1.2], [-6.8, 1], [0, -5.4], [4.7, -3.3], [5.9, -1.2], [-5.6, 2.4], [5.6, 2.4]];
      camera.updateMatrixWorld(true); camera.updateProjectionMatrix();
      var topStrict = clamp(1 - 2 * ((stage.clientWidth < 520 ? 70 : 66) + 18) / (stage.clientHeight || 400), -0.3, 0.7);   // keep clear of the power bar
      var v = new T.Vector3(), pts = [[-1.6, 0, 0], [1.6, 0, 0], [-1.6, 2.6, 0], [1.6, 2.6, 0], [0, 3.4, 0]], best = null;
      [{ x: 0.92, top: topStrict, min: 0.3 }, { x: 0.98, top: 0.8, min: 0.22 }].forEach(function (lim) {
        if (best) return;
        spots.forEach(function (spot) {
          for (var s = 1.15; s >= lim.min; s *= 0.95) {
            men.scale.setScalar(s); men.position.set(spot[0], 0, spot[1]); men.updateMatrixWorld(true);
            var ok = pts.every(function (p) { v.set(p[0], p[1], p[2]).applyMatrix4(men.matrixWorld).project(camera); return v.x > -lim.x && v.x < lim.x && v.y > -0.98 && v.y < lim.top; });
            if (ok) { if (!best || s > best.s * 1.02) best = { s: s, x: spot[0], z: spot[1] }; return; }
          }
        });
      });
      if (best) { men.scale.setScalar(best.s); men.position.set(best.x, 0, best.z); men.rotation.y = Math.atan2(camera.position.x - best.x, camera.position.z - best.z); }   // turn it to face the camera
      men.visible = !!best;
      menorahState = { fits: !!best, scale: best ? Math.round(best.s * 100) / 100 : 0 };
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
    // Spin at a rate in radians per second, the same on every screen whatever its frame rate.
    function turn(d, rate) { d.ang += rate * fdt; }
    function poseDreidel(d) {
      d.spinner.rotation.y = -d.ang;     // d.ang is in radians, the same turning direction as the engine's angle
      d.pivot.rotation.z = d.lie; d.pivot.rotation.x = d.wob;
      d.root.position.y = (d.lift || 0) + 0.3 * (d.lie / 1.45);
      if (d.poseFrame !== frameNo) {
        d.poseFrame = frameNo;
        var da = d.prevAng == null ? 0 : Math.abs(d.ang - d.prevAng) % TAU; if (da > Math.PI) da = TAU - da; d.prevAng = d.ang;
        var rate = fdt > 0 ? da / fdt : 0; d.rateS = d.rateS == null ? 0 : d.rateS + (rate - d.rateS) * 0.3;
        var k = clamp((d.rateS - 9) / 12, 0, 1) * (d.lie > 0.3 ? 0 : 1);    // fast spin: show the blur sleeve and a ring of dust at the tip
        d.blur.opacity = 0.8 * k; d.ring.opacity = 0.7 * k;
      }
      var up = d.root.position.y / (d.root.scale.x || 1);
      d.shadow.position.y = 0.012 - up; d.shadow.scale.setScalar(1 / (1 + Math.max(0, up) * 0.5));
    }
    function ensureDreidels(ids, scale) {
      Object.keys(dre).forEach(function (id) { if (ids.indexOf(id) < 0) { world.remove(dre[id].root); delete dre[id]; } });
      ids.forEach(function (id, i) {
        if (!dre[id]) { var d = makeDreidel(E.dreidelOf(typeOf(id)).color, scale, typeOf(id), colorOf(id)); dre[id] = d; world.add(d.root); }
        if (!dre[id].label || dre[id].labelFor !== labelOf(id)) { setLabel(dre[id], labelOf(id), id === me ? '#ffe066' : '#fff'); dre[id].labelFor = labelOf(id); }
      });
    }
    // A boy's dreidel type changed (he picked another, or a classmate's choice was revealed): rebuild its model in place.
    function rebuildDreidel(id) {
      var old = dre[id]; if (!old) return;
      var parent = old.root.parent, nd = makeDreidel(E.dreidelOf(typeOf(id)).color, old.baseScale || old.root.scale.x, typeOf(id), colorOf(id));
      nd.baseScale = old.baseScale; nd.laneX = old.laneX; nd.root.position.copy(old.root.position); nd.root.scale.copy(old.root.scale); nd.root.visible = old.root.visible;
      if (parent) { parent.remove(old.root); parent.add(nd.root); }
      disposeGroup(old.root); dre[id] = nd; setLabel(nd, labelOf(id), id === me ? '#ffe066' : '#fff'); nd.labelFor = labelOf(id);
      if (old.laneLabelY) nd.label.position.y = old.laneLabelY, nd.laneLabelY = old.laneLabelY;
    }
    function syncTypes() { Object.keys(dre).forEach(function (id) { if (id !== 'center' && dre[id].typeId !== typeOf(id)) rebuildDreidel(id); }); }
    function resetDreidel(d) { d.lie = 0; d.wob = 0; d.lift = 0; d.prevAng = null; d.rateS = 0; d.alive = true; d.root.visible = true; d.root.scale.setScalar(d.baseScale || d.root.scale.x); if (d.badge) { d.root.remove(d.badge); d.badge = null; } }

    // The camera for each mode, pulled back a little on a narrow screen so the table, the dreidels and the menorah all fit.
    var camBase = null;
    function setCam(px, py, pz, lx, ly, lz) { camBase = [px, py, pz, lx, ly, lz]; applyCam(); }
    function applyCam() {
      if (!camBase) return;
      var f = 1 + clamp(1.7 - camera.aspect, 0, 1) * 0.7;
      camera.position.set(camBase[3] + (camBase[0] - camBase[3]) * f, camBase[4] + (camBase[1] - camBase[4]) * f, camBase[5] + (camBase[2] - camBase[5]) * f);
      camera.lookAt(camBase[3], camBase[4], camBase[5]);
    }
    var geltCoinMeshes = [], pinMeshes = {}, targetGroup = null, arrow = null, centerCoins = null, geltLive = null, laneInfo = {};
    function buildScene() {
      if (!glOk) return;
      addDecor();
      if (mode === 'dreidel-bowling') { setCam(0, 5.2, 7.5, 0, 0.4, -3.2); }
      else if (mode === 'dreidel-longest') { setCam(0, 4.8, 7.0, 0, 0.7, 0); }
      else if (mode === 'dreidel-letter') { setCam(0, 2.8, 6.4, 0, 1.4, 0); }
      else if (mode === 'dreidel-distance') { setCam(0, 5.6, 8.8, 0, 0.2, -3.6); }
      else if (mode === 'dreidel-classic') { setCam(0, 5.0, 7.0, 0, 0.5, 0); }
      else { setCam(0, 7.0, 6.3, 0, 0, -0.2); }
      if (mode === 'dreidel-bowling' || mode === 'dreidel-distance') {
        var floor = new T.Mesh(new T.PlaneGeometry(60, 40), new T.MeshStandardMaterial({ color: 0x14307d, roughness: 0.9 })); floor.rotation.x = -Math.PI / 2; floor.position.set(0, -0.3, -6); world.add(floor);
      } else {
        var tbl = discTable(mode === 'dreidel-longest' ? 3.4 : 3.5, mode === 'dreidel-battle' ? 0x2a3f8f : 0x1f4fb8); world.add(tbl);
        if (mode === 'dreidel-battle') {
          [0.25, 0.5, 0.75].forEach(function (f, i) { world.add(ring(S * f * 0.95 - 0.03, S * f * 0.95 + 0.03, 0x6d86e0, 0.02 + i * 0.001)); });
          var edge = new T.Mesh(new T.TorusGeometry(S * 0.95, 0.07, 8, 64), new T.MeshBasicMaterial({ color: 0xef4444 })); edge.rotation.x = Math.PI / 2; edge.position.y = 0.05; world.add(edge);
        }
      }
      // The aim arrow lies flat on the table and points from the boy's dreidel where he is aiming; it stretches while he charges.
      arrow = new T.Group(); var aMat = new T.MeshBasicMaterial({ color: 0xffe066 });
      var shaft = new T.Mesh(new T.CylinderGeometry(0.07, 0.07, 1.0, 10), aMat); shaft.position.y = 0.5;
      var head = new T.Mesh(new T.ConeGeometry(0.22, 0.5, 14), aMat); head.position.y = 1.25;
      arrow.add(shaft, head); arrow.visible = false; world.add(arrow);
      if (mode === 'dreidel-classic') {
        centerCoins = new T.Group(); centerCoins.position.set(2.2, 0, 1.2); world.add(centerCoins);
      }
      fitMenorah();
    }
    function ensureResize() {
      if (!glOk) return;
      var wpx = stage.clientWidth || 640, hpx = stage.clientHeight || 400;
      if (canvas.width !== Math.floor(wpx * renderer.getPixelRatio()) || canvas.height !== Math.floor(hpx * renderer.getPixelRatio())) {
        renderer.setSize(wpx, hpx, false); camera.aspect = wpx / hpx; applyCam(); camera.updateProjectionMatrix(); fitMenorah();
      }
    }

    // Per-round layout (what the table looks like while boys are spinning)
    function setupRound(round) {
      sceneRound = round; if (!glOk) return;
      var ids = order.slice(), n = ids.length, setup = E.roundSetup(mode, dd.seed, round);
      geltLive = null; charge = null; timingNote = '';
      if (mode === 'dreidel-classic') {
        var turnId = (room.turn || dd.turn) || order[0]; typeOverride.center = typeOf(turnId); ensureDreidels(['center'], 1.25); if (dre.center.typeId !== typeOverride.center) rebuildDreidel('center');
        var c = dre.center; resetDreidel(c); c.baseScale = 1.25; if (c.trim && c.trim.color) c.trim.color.set(colorOf(turnId)); c.root.position.set(0, 0, 0); c.ang = 0; poseDreidel(c);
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
      } else if (mode === 'dreidel-distance') {
        buildRunways(ids);
      } else if (mode === 'dreidel-gelt') {
        ensureDreidels(ids, 0.8); buildCoins(setup);
        ids.forEach(function (id, i) { var d = dre[id]; resetDreidel(d); d.baseScale = 0.8; d.root.position.set((i - (n - 1) / 2) * 0.35, 0, 0.85 * S); d.ang = Math.random() * TAU; poseDreidel(d); d.root.visible = id === me; });
      } else if (mode === 'dreidel-letter') {
        ensureDreidels([me], 1.5); var dm = dre[me]; resetDreidel(dm); dm.baseScale = 1.5; dm.root.position.set(0, 0, 0); dm.frozen = false; dm.root.visible = true;
        if (dm.label) dm.label.visible = false;
        letterT0 = nowMs(); called.hidden = false; called.replaceChildren(document.createTextNode(E.LETTERS[setup.letter]), el('small', '', E.LETTER_NAMES[setup.letter]));
      }
      refreshHud();
    }
    var letterT0 = 0;
    function drawPot(n) {
      if (!centerCoins) return;
      disposeGroup(centerCoins); var gold = new T.MeshStandardMaterial({ color: 0xf5c518, metalness: 0.35, roughness: 0.35, emissive: 0x6b4a00, emissiveIntensity: 0.6 });
      for (var i = 0; i < Math.min(n, 40); i += 1) { var c = new T.Mesh(new T.CylinderGeometry(0.22, 0.22, 0.06, 18), gold); c.position.set((i % 4 - 1.5) * 0.02 + ((i / 12 | 0) * 0.5 - 0.25), 0.04 + (i % 12) * 0.065, 0); centerCoins.add(c); }
      var tag = textSprite('Pot: ' + n, '#ffe066', 1.6); tag.position.set(0, 1.0 + Math.min(n, 12) * 0.065, 0); centerCoins.add(tag);
    }
    var lanesKey = '', pinParts = null;
    function buildLanes(ids, setup) {
      var key = ids.map(function (id) { return id + ':' + typeOf(id); }).join('|');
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
        var d = makeDreidel(E.dreidelOf(typeOf(id)).color, 0.62, typeOf(id), colorOf(id)); d.baseScale = 0.62; d.laneX = lx; d.root.position.set(lx, 0, 1.2); dre[id] = d; setLabel(d, labelOf(id), id === me ? '#ffe066' : '#fff'); d.labelFor = labelOf(id); d.label.position.y = 2.95; d.laneLabelY = 2.95; g.add(d.root);
        var pins = []; setup.pins.forEach(function (p) {
          var pg = new T.Group(), body = new T.Mesh(pinParts.body, pinParts.white); body.position.y = 0.25;
          var head = new T.Mesh(pinParts.head, pinParts.white); head.position.y = 0.58; var stripe = new T.Mesh(pinParts.stripe, pinParts.red); stripe.position.y = 0.45;
          pg.add(body, head, stripe); pg.position.set(lx + p.x * 1.5, 0, -p.y * 1.5); pg.userData.base = pg.position.clone(); g.add(pg); pins.push(pg);
        });
        pinMeshes[id] = pins; world.add(g);
      });
      var span = Math.max(1, n - 1) * spacing; setCam(0, 4.6 + span * 0.28, 7 + span * 0.45, 0, 0.3, -3.0); fitMenorah();
    }
    // Distance: every boy has his own runway with a start line and a marker every half metre; the dreidel goes away from the camera.
    var runKey = '', runParts = null, DZ = 1.45;
    function runZ(y) { return 1.2 - (y + 1) * DZ; }
    function buildRunways(ids) {
      var key = ids.map(function (id) { return id + ':' + typeOf(id); }).join('|'), n = ids.length, spacing = 2.3;
      if (key === runKey && Object.keys(dre).length === n) {
        ids.forEach(function (id) { var d = dre[id]; resetDreidel(d); d.baseScale = 0.8; d.root.scale.setScalar(0.8); d.root.position.set(d.laneX, 0, 1.2); d.ang = Math.random() * TAU; poseDreidel(d); });
        return;
      }
      runKey = key;
      Object.keys(dre).forEach(function (id) { var p = dre[id].root.parent; if (p) p.remove(dre[id].root); }); dre = {};
      world.children.slice().forEach(function (c) { if (c.userData.lane) { world.remove(c); disposeGroup(c); } });
      if (!runParts) runParts = { lane: new T.BoxGeometry(1.9, 0.12, 12.5), gutter: new T.BoxGeometry(2.1, 0.1, 12.5), mark: new T.BoxGeometry(1.9, 0.02, 0.06), wood: new T.MeshStandardMaterial({ color: 0xb5834a, roughness: 0.7 }),
        blue: new T.MeshStandardMaterial({ color: 0x1b2f78 }), line: new T.MeshBasicMaterial({ color: 0xffffff }), start: new T.MeshBasicMaterial({ color: 0xffd45a }) };
      laneInfo = { spacing: spacing, n: n };
      ids.forEach(function (id, i) {
        var lx = (i - (n - 1) / 2) * spacing, g = new T.Group(); g.userData.lane = true;
        function shared(mesh) { mesh.userData.keep = true; return mesh; }
        var lane = shared(new T.Mesh(runParts.lane, runParts.wood)); lane.position.set(lx, -0.06, -3.8); g.add(lane);
        var gut = shared(new T.Mesh(runParts.gutter, runParts.blue)); gut.position.set(lx, -0.12, -3.8); g.add(gut);
        for (var k = 0; k <= 7; k += 1) {
          var mk = shared(new T.Mesh(runParts.mark, k === 0 ? runParts.start : runParts.line)); mk.position.set(lx, 0.01, runZ(-1 + k)); g.add(mk);
          if (k >= 2 && k % 2 === 0) { var lab = textSprite((k / 2) + ' m', '#fff', 1.1); lab.position.set(lx + 1.2, 0.35, runZ(-1 + k)); g.add(lab); }
        }
        var d = makeDreidel(E.dreidelOf(typeOf(id)).color, 0.8, typeOf(id), colorOf(id)); d.baseScale = 0.8; d.laneX = lx; d.root.position.set(lx, 0, 1.2); dre[id] = d;
        setLabel(d, labelOf(id), id === me ? '#ffe066' : '#fff'); d.labelFor = labelOf(id); g.add(d.root);
        world.add(g);
      });
      var span = Math.max(1, n - 1) * spacing; setCam(0, 5.6 + span * 0.3, 8.8 + span * 0.5, 0, 0.2, -3.8); fitMenorah();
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

    // ── Input: point to aim, hold to charge the power bar, let go to spin ──
    var charge = null, aimNow = 0, dbgRelease = null, introUntil = 0, introShown = false, introTimer = 0;
    var ZONE = [0.72, 0.92], PERIOD = 1.6;       // the golden zone on the bar, and the seconds the bar takes to fill and empty once
    var AIM_RANGE = { 'dreidel-battle': 0.9, 'dreidel-target': 0.61, 'dreidel-bowling': 0.3, 'dreidel-gelt': 0.7, 'dreidel-distance': 0.3 };
    var groundPlane = glOk ? new T.Plane(new T.Vector3(0, 1, 0), -0.05) : null, aimRay = glOk ? new T.Raycaster() : null, aimHit = glOk ? new T.Vector3() : null;
    function canSpin() {
      if (!room || !dd || room.state !== 'playing' || dd.finished || room.finished || !amPlayer() || anim || queue.length || submitting || nowMs() < introUntil) return false;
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
    function sendSpin(input) {
      if (mode === 'dreidel-gelt') { startGeltLive(input); return; }
      submit(input, function () { /* he may try again */ });
    }
    function wrapPi(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
    // Aim: where the pointer is on the table, seen from the boy's dreidel, as a number from -1 (far left) to 1 (far right).
    function aimFromPointer(ev) {
      if (!glOk || !info.aim || !dre[me]) return;
      var r = stage.getBoundingClientRect();
      aimRay.setFromCamera({ x: ((ev.clientX - r.left) / r.width) * 2 - 1, y: -((ev.clientY - r.top) / r.height) * 2 + 1 }, camera);
      if (!aimRay.ray.intersectPlane(groundPlane, aimHit)) return;
      var d = dre[me], px = d.root.position.x / S, py = -d.root.position.z / S, vx = aimHit.x / S - px, vy = -aimHit.z / S - py;
      if (Math.hypot(vx, vy) < 0.08) return;                     // right on top of the dreidel: no direction to read
      var hp = Math.atan2(vy, vx), off = mode === 'dreidel-battle' ? wrapPi(hp - Math.atan2(-py, -px)) : wrapPi(Math.PI / 2 - hp);
      aimNow = clamp(off / AIM_RANGE[mode], -1, 1);
    }
    // The power bar fills up and down while he holds; the level at the moment he lets go is the spin strength.
    function chargeLevel() { if (!charge) return 0; var u = ((nowMs() - charge.t0) / 1000 / PERIOD) % 1; return u < 0.5 ? u * 2 : 2 - u * 2; }
    function startCharge(src, ev) {
      Sound.unlock();
      if (geltLive || !canSpin()) return false;
      if (mode === 'dreidel-letter') { stopLetter(); return true; }
      charge = { t0: nowMs(), src: src, id: ev ? ev.pointerId : null };
      if (ev) { aimFromPointer(ev); try { stage.setPointerCapture(ev.pointerId); } catch (e) {} }
      Sound.tick(); return true;
    }
    function releaseCharge() {
      if (!charge) return;
      var level = chargeLevel(), held = nowMs() - charge.t0; charge = null;
      if (!canSpin()) return;
      if (held < 160) { showStrength(0, 'Hold a little longer, watch the bar, then let go!'); return; }
      var steady = level >= ZONE[0] && level <= ZONE[1] ? 1 : 0.7, aim = info.aim ? aimNow : 0;
      dbgRelease = { power: level, aim: aim, steady: steady, heldMs: Math.round(held) };
      Sound.whirr(level, 2.5);
      recordStrength(level, strengthLabel(level) + (steady === 1 ? ' · Golden zone!' : ' · Let go in the golden zone for a steadier spin'));
      sendSpin({ power: level, aim: aim, steady: steady });
    }
    function onDown(ev) {
      if (ev.target.closest && ev.target.closest('.dr-steer')) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      Sound.unlock();
      if (geltLive) return;
      startCharge('pointer', ev);
    }
    function onMove(ev) {
      if (geltLive) return;
      if (charge && charge.src === 'pointer') { if (ev.pointerId === charge.id) aimFromPointer(ev); }
      else if (ev.pointerType === 'mouse' && canSpin()) aimFromPointer(ev);
    }
    function onUp(ev) {
      if (!charge || charge.src !== 'pointer' || ev.pointerId !== charge.id) return;
      try { stage.releasePointerCapture(ev.pointerId); } catch (e) {}
      aimFromPointer(ev); releaseCharge();
    }
    stage.addEventListener('pointerdown', onDown); stage.addEventListener('pointermove', onMove); stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', function () { charge = null; });
    stage.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    stopBtn.addEventListener('click', function () { Sound.unlock(); if (canSpin()) stopLetter(); });
    function updateArrow() {
      if (!glOk || !arrow) return;
      var d = dre[me];
      if (!d || !info.aim || !canSpin() || geltLive || !d.root.visible) { arrow.visible = false; return; }
      var dx, dz;
      if (mode === 'dreidel-battle') { var px = d.root.position.x / S, py = -d.root.position.z / S, h = Math.atan2(-py, -px) + aimNow * AIM_RANGE[mode]; dx = Math.cos(h); dz = -Math.sin(h); }
      else { var ang = aimNow * AIM_RANGE[mode]; dx = Math.sin(ang); dz = -Math.cos(ang); }
      var sc = clamp(d.baseScale || 1, 0.75, 1.25), pulse = 1 + Math.sin(clock * 6) * 0.05, gap = 0.45 + 0.5 * sc;
      arrow.position.set(d.root.position.x + dx * gap, 0.1, d.root.position.z + dz * gap);
      arrow.scale.set(sc * pulse, sc * (0.7 + 0.6 * chargeLevel()) * pulse, sc * pulse);
      arrow.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(dx, 0, dz).normalize()); arrow.visible = true;
    }
    // The bar on the stage: always there while it is his turn, filling up and down while he holds.
    var meterText = '';
    function updateMeterUi() {
      var show = glOk && mode !== 'dreidel-letter' && canSpin() && !geltLive;
      if (!show) { meterBox.hidden = true; if (charge && !canSpin()) charge = null; return; }
      meterBox.hidden = false;
      var lvl = chargeLevel(), text = charge ? 'Let go in the gold!' : info.aim ? 'Aim, then hold to charge' : 'Hold to charge';
      if (text !== meterText) { meterText = text; meterTitle.textContent = text; }
      zone.style.left = ZONE[0] * 100 + '%'; zone.style.width = (ZONE[1] - ZONE[0]) * 100 + '%';
      fill.style.width = lvl * 100 + '%'; needle.style.left = lvl * 100 + '%';
      if (charge) showStrength(lvl, 'Charging: ' + Math.round(lvl * 100) + '%');
    }
    // A two-second hint before the first turn.
    function showIntro() {
      var title = mode === 'dreidel-letter' ? 'Watch, then tap!' : info.aim ? 'Aim, hold, let go!' : 'Hold, let go!';
      var steps = mode === 'dreidel-letter' ? ['👀 Watch the letter', '👆 Tap!'] : info.aim ? ['🎯 Aim', '✋ Hold', '🚀 Let go!'] : ['✋ Hold', '🚀 Let go!'];
      var row = el('div', 'dr-intro-steps');
      steps.forEach(function (t, i) { var chip = el('span', 'dr-intro-step', t); chip.style.animationDelay = i * 0.55 + 's'; row.appendChild(chip); });
      intro.replaceChildren(el('div', 'dr-intro-title', title), row); intro.hidden = false;
      introUntil = nowMs() + 2000; clearTimeout(introTimer);
      introTimer = setTimeout(function () { intro.hidden = true; refreshHud(); }, 2000);
    }

    // Letter hunt: stop the turning dreidel
    function letterSetup() { return E.roundSetup(mode, dd.seed, dd.round); }
    function stopLetter() {
      var setup = letterSetup(), ms = Math.round(nowMs() - letterT0), d = dre[me];
      ms = clamp(ms, 0, 20000);
      var at = E.letterAt(setup, ms, E.dreidelOf(typeOf(me))), hit = at.face === setup.letter, precision = Math.round((1 - Math.abs(at.offset) / 45) * 100) / 100;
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
    function typingTarget(t) { var n = t && t.tagName; return n === 'INPUT' || n === 'TEXTAREA' || n === 'SELECT' || n === 'BUTTON' || !!(t && t.isContentEditable); }
    function onKey(ev) {
      var k = ev.key;
      if (k === ' ' || k === 'Spacebar') {
        if (typingTarget(ev.target)) return;
        if (ev.type === 'keydown') { if (canSpin() || charge) { ev.preventDefault(); if (!ev.repeat && !charge) startCharge('key', null); } }
        else if (charge && charge.src === 'key') { ev.preventDefault(); releaseCharge(); }
        return;
      }
      if (k === 'ArrowLeft' || k === 'a' || k === 'A') keysDown.L = ev.type === 'keydown'; else if (k === 'ArrowRight' || k === 'd' || k === 'D') keysDown.R = ev.type === 'keydown'; else return;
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
      var setup = E.roundSetup(mode, dd.seed, dd.round), s = E.geltStart(setup, input, E.dreidelOf(typeOf(me)));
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
      d.root.position.x = lerp(d.root.position.x, p.x, 0.35); d.root.position.z = lerp(d.root.position.z, p.z, 0.35); turn(d, 24); poseDreidel(d);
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
      roundEl.textContent = opts.title || (dd.finished || room.finished ? 'Game over' : 'Round ' + Math.min(dd.round, dd.rounds) + ' of ' + dd.rounds);
      scoresEl.replaceChildren();
      (dd.order || order).forEach(function (id) {
        var chip = el('span', 'dr-chip' + (id === me ? ' me' : '') + (mode === 'dreidel-classic' && (room.turn || dd.turn) === id ? ' turn' : '') + ((dd.submitted || []).indexOf(id) >= 0 && mode !== 'dreidel-classic' ? ' done' : '')), dot = el('i');
        dot.style.background = colorOf(id); var who = el('b', '', nameOf(id) + (id === me ? ' (you)' : ''));
        chip.title = typeName(id); chip.append(dot, who, el('span', '', ' ' + ((dd.scores || {})[id] || 0) + (opts.scoreUnit || (mode === 'dreidel-classic' ? ' 🪙' : ' pts'))));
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
      else msg = HINTS[mode];
      hint.hidden = !msg || !!geltLive; if (msg) hint.textContent = msg;
      called.hidden = !(mode === 'dreidel-letter' && glOk && !dd.finished && !room.finished);
    }

    // ── Replays: what the server settled ──
    function startReplay(rec) { queue.push(rec); }
    function nextAnim() {
      if (anim || !queue.length) return;
      var rec = queue.shift(), t0 = nowMs();
      if (rec.results) Object.keys(rec.results).forEach(function (id) { if (rec.results[id] && rec.results[id].dreidel) typeOverride[id] = rec.results[id].dreidel; });
      syncTypes();
      if (rec.kind === 'spin') anim = animClassic(rec, t0);
      else if (mode === 'dreidel-battle') anim = animBattle(rec, t0);
      else if (mode === 'dreidel-target') anim = animTarget(rec, t0);
      else if (mode === 'dreidel-longest') anim = animLongest(rec, t0);
      else if (mode === 'dreidel-bowling') anim = animBowling(rec, t0);
      else if (mode === 'dreidel-distance') anim = animDistance(rec, t0);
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
      var color = colorOf(rec.by);
      typeOverride.center = (rec.dreidel || typeOf(rec.by)); if (dre.center.typeId !== typeOverride.center) { rebuildDreidel('center'); d = dre.center; }
      d.tint.color.set(E.dreidelOf(typeOverride.center).color); if (d.trim && d.trim.color) d.trim.color.set(color);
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
            else { turn(d, out.how === 'none' ? 0 : 22); d.wob = Math.sin(t * 9 + n) * 0.06; }
            if (out.how === 'fell' && gone) turn(d, 12);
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
            d.lift = Math.sin(u * Math.PI) * 1.4; turn(d, 24); d.wob = u < 1 ? 0.12 : Math.sin(now / 90) * 0.05;
            if (r.off && u >= 1) { d.root.position.y = -Math.min(2, (t - flight) / 250); d.root.visible = t - flight < 900; }
            poseDreidel(d);
            if (u >= 1 && !landed[id]) {
              landed[id] = 1; var badge = badgeSprite(r.off ? '✖' : '+' + r.points, r.points >= 7 ? '#7dffb0' : r.points >= 3 ? '#ffd45a' : '#cbd5e1'); badge.position.set(0, 2.85, 0); d.root.add(badge); d.badge = badge;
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
            if (left > 0) { turn(d, 26 * clamp(left / 3, 0.25, 1)); d.wob = left < 1.8 ? Math.sin(t * 22) * 0.18 * (1 - left / 1.8) : 0; d.lie = 0; }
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
            d.root.position.set(lx + x * 1.5, 0, 1.2 - y * 1.5 - (y > 0 ? 0 : 0)); turn(d, 26); d.wob = 0.05;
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
    function animDistance(rec, t0) {
      var ids = rec.order, paths = {}, maxT = 0, done = {}, winner = null;
      ids.forEach(function (id) {
        var d = dre[id], r = rec.results[id]; if (!d || !r) return;
        resetDreidel(d); d.baseScale = 0.8; d.root.scale.setScalar(0.8); paths[id] = nums(r.path); if (r.rank === 1) winner = id;
        maxT = Math.max(maxT, (paths[id].length / 2 - 1) * 0.2);
      });
      Sound.whirr(0.8, 3);
      return {
        end: t0 + maxT * 1000 + 3600,
        step: function (now) {
          var t = (now - t0) / 1000;
          ids.forEach(function (id) {
            var d = dre[id], p = paths[id], r = rec.results[id]; if (!d || !p || p.length < 2) return;
            var last = p.length / 2 - 1, f = clamp(t / 0.2, 0, last), i0 = Math.floor(f), i1 = Math.min(i0 + 1, last), k = f - i0;
            var x = lerp(p[i0 * 2], p[i1 * 2], k), y = lerp(p[i0 * 2 + 1], p[i1 * 2 + 1], k);
            d.root.position.set(d.laneX + x * 1.5, 0, runZ(y));
            var moving = f < last; if (moving) turn(d, 24); else { d.wob = 0.05 + (r.wobble || 0) * 0.3 * Math.min(1, (t - last * 0.2) / 1.5); turn(d, 8); }
            if (!moving && r.fellFirst) d.lie = Math.min(1.45, (t - last * 0.2) * 2);
            poseDreidel(d);
            if (!moving && !done[id]) { done[id] = 1; var b = badgeSprite(r.none ? '✖' : r.meters + ' m', r.rank === 1 ? '#7dffb0' : '#ffd45a'); b.scale.set(1.5, 1.5, 1); b.position.set(0, d.height + 0.9, 0); d.root.add(b); d.badge = b; if (id === me || ids.length < 3) Sound.clink(); }
          });
          if (!rec._said && t > maxT + 0.6) {
            rec._said = 1; Sound.win(); var m = rec.results[me];
            showBanner((winner ? nameOf(winner) : 'Someone') + ' threw it farthest! 🏆', myLine(rec, m ? (m.none ? 'no throw' : m.meters + ' m' + (m.fellFirst ? ' (it fell over first)' : '')) : ''), 5000); log.textContent = summarize(rec);
          }
        },
        done: function () { ids.forEach(function (id) { var d = dre[id]; if (d && d.badge) { d.root.remove(d.badge); d.badge = null; } }); }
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
            d.root.position.x = pos.x; d.root.position.z = pos.z; turn(d, 24); d.wob = 0.06; poseDreidel(d);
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
        d.ang = (r.tapMs >= 0 ? E.letterAt(setup, r.tapMs, E.dreidelOf(r.dreidel || typeOf(id))).angle : 0) * DEG; poseDreidel(d);
        var b = badgeSprite(r.hit ? '+' + r.points : '✖', r.hit ? '#7dffb0' : '#fca5a5'); b.position.set(0, 2.9, 0); d.root.add(b); d.badge = b;
      });
      called.hidden = false; var hitMe = rec.results[me] && rec.results[me].hit;
      showBanner('The letter was ' + E.LETTERS[setup.letter] + ' (' + E.LETTER_NAMES[setup.letter] + ')', myLine(rec, hitMe ? 'perfect timing!' : 'not this time'), 3400); log.textContent = summarize(rec);
      hitMe ? Sound.good() : Sound.bad();
      return { end: t0 + 3400, step: function () {}, done: function () { var m = dre[me]; if (m && m.badge) { m.root.remove(m.badge); m.badge = null; } } };
    }

    // ── Final results ──
    function showFinal() {
      if (finalShown || embedded) return; finalShown = true;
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
      var now = nowMs(), dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016); lastTs = ts; fdt = dt; frameNo += 1;
      // A slow machine (a Chromebook): if frames take too long, draw at a lower pixel density so it stays smooth.
      slowSum += Math.min(0.2, (ts - (slowLast || ts)) / 1000); slowLast = ts; slowFrames += 1;
      if (slowFrames >= 90) { if (glOk && slowSum / slowFrames > 0.034 && renderer.getPixelRatio() > 1) renderer.setPixelRatio(1); slowSum = 0; slowFrames = 0; }
      if (!dd) return;
      if (glOk) {
        ensureResize(); clock += dt;
        if (!anim && queue.length) nextAnim();
        if (anim) { anim.step(now); if (now >= anim.end) { var a = anim; anim = null; a.done(); banner.hidden = true; if (dd && !dd.finished && !room.finished) sceneRound = 0; refreshHud(); nextAnim(); } }
        if (!anim && !queue.length && dd && !dd.finished && !room.finished && sceneRound !== dd.round) setupRound(dd.round);
        if (!anim && mode === 'dreidel-classic' && dre.center && sceneRound) { idleSpin(dre.center, dt, charge ? 2 + 16 * chargeLevel() : 1.0); if (dre.center.label) dre.center.label.visible = true; }
        if (!anim && sceneRound) {
          Object.keys(dre).forEach(function (id) {
            var d = dre[id]; if (mode === 'dreidel-letter') {
              if (d.frozen) return; var setup = letterSetup(), ms = now - letterT0, a = E.letterAt(setup, ms, E.dreidelOf(typeOf(id))).angle; d.ang = a * DEG; poseDreidel(d);
            } else if (mode !== 'dreidel-classic' && !(geltLive && id === me)) { if (!(mode === 'dreidel-gelt' && !d.root.visible)) idleSpin(d, dt, id === me && charge ? 2 + 16 * chargeLevel() : (mySubmittedRound === dd.round || id !== me ? 3 : 1.4)); }
          });
        }
        if (geltLive) geltStepLive(now);
        if (!introShown && sceneRound && !anim && !queue.length && amPlayer() && !dd.finished && !room.finished) { introShown = true; if (!opts.noIntro) showIntro(); }
        if (!geltLive && info.aim && canSpin() && (keysDown.L || keysDown.R)) aimNow = clamp(aimNow + (keysDown.R ? 1 : -1) * 1.3 * dt, -1, 1);
        updateMeterUi(); updateArrow();
        if (scene.userData.menorah) scene.userData.menorah.children.forEach(function (c) { var f = Math.sin(clock * 9 + c.position.x * 5); if (c.userData.flame) c.scale.y = 1.6 + f * 0.25; else if (c.userData.glow) { var g = 0.55 + f * 0.06; c.scale.set(g, g, 1); } });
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
      if (glOk && !scene.userData.built) { scene.userData.built = true; buildScene(); raf = requestAnimationFrame(frame); }
      if (glOk && !sceneRound && !anim && !queue.length && !dd.finished && !r.finished) setupRound(dd.round);
      if (glOk && sceneRound === dd.round && mode === 'dreidel-classic' && !anim) drawPotIf();
      if (!glOk) { raf = raf || requestAnimationFrame(frame); }
      refreshHud();
    }
    var potShown = -1;
    function drawPotIf() { if (potShown !== dd.pot) { potShown = dd.pot; drawPot(dd.pot); } }
    function destroy() {
      destroyed = true; cancelAnimationFrame(raf); clearTimeout(introTimer); window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey);
      try { if (renderer) { renderer.dispose(); if (renderer.forceContextLoss) renderer.forceContextLoss(); } } catch (e) {} mount.replaceChildren();
    }
    // A tiny hook so automated browser checks can read what the table shows.
    window.__dreidelDebug = { state: function () { return { mode: mode, myType: typeOf(me), round: dd && dd.round, sceneRound: sceneRound, animating: !!anim, queued: queue.length, canSpin: canSpin(), glOk: glOk, charging: !!charge, level: chargeLevel(), aim: aimNow, intro: nowMs() < introUntil, introShown: introShown, introText: intro.hidden ? '' : intro.textContent, bestPower: best, lastPower: lastPower, submitted: dd && dd.submitted, finalShown: finalShown, release: dbgRelease, arrowVisible: !!(arrow && arrow.visible), meterVisible: !meterBox.hidden, menorah: menorahState, blur: dre[me] ? Math.round(dre[me].blur.opacity * 100) / 100 : 0 }; }, spin: function (input) { if (canSpin()) sendSpin(input); } };
    // The Championship screen asks whether the replay has played out, and changes which of a boy's dreidels is on the table.
    function idle() { return !anim && !queue.length; }
    function setMyType(typeId) { typeOverride[me] = typeId; syncTypes(); }
    return { update: update, destroy: destroy, idle: idle, setMyType: setMyType };
  }


  // ── Choosing dreidels ─────────────────────────────────────────────────────────────────────────────────────────────
  var BARS = [['spin', 'Spin', '#a78bfa'], ['power', 'Power', '#f87171'], ['aim', 'Aim', '#4ade80'], ['speed', 'Speed', '#38bdf8']];
  var MODE_ICON = function (key) { return (E.MODES[key] || {}).icon || '🎲'; };
  var MODE_NAME = function (key) { return (E.MODES[key] || {}).name || key; };
  // A small drawing of the dreidel: its width from its size, its tip from its tip.
  function dreidelIcon(typeId) {
    var d = E.dreidelOf(typeId), ns = 'http://www.w3.org/2000/svg', wk = clamp(Math.pow(d.R / 0.02, 0.85), 0.7, 1.45), W = 34 * wk, tipH = d.tip === 'sharp' ? 34 : d.tip === 'wide' ? 14 : 24;
    var tipW = d.tip === 'sharp' ? 2 : d.tip === 'wide' ? W * 0.42 : W * 0.14, bodyTop = 34, bodyH = W * 0.85, cx = 40, tipTop = bodyTop + bodyH;
    var svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 80 100'); svg.setAttribute('class', 'dr-icon'); svg.setAttribute('aria-hidden', 'true');
    var add = function (tag, attrs) { var n = document.createElementNS(ns, tag); Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); }); svg.appendChild(n); return n; };
    add('rect', { x: cx - 2.5, y: 6, width: 5, height: 20, rx: 2, fill: '#d9a520' }); add('circle', { cx: cx, cy: 6, r: 5, fill: '#e0a91c' });
    add('polygon', { points: (cx - 6) + ',26 ' + (cx + 6) + ',26 ' + (cx + W / 2) + ',' + bodyTop + ' ' + (cx - W / 2) + ',' + bodyTop, fill: d.color });
    add('rect', { x: cx - W / 2, y: bodyTop, width: W, height: bodyH, fill: '#fff4c2', stroke: '#c9a227', 'stroke-width': 1.5 });
    var t = add('text', { x: cx, y: bodyTop + bodyH * 0.72, 'text-anchor': 'middle', 'font-size': Math.round(bodyH * 0.8), 'font-weight': 900, fill: '#14296b' }); t.textContent = 'ש';
    add('polygon', { points: (cx - W / 2) + ',' + tipTop + ' ' + (cx + W / 2) + ',' + tipTop + ' ' + (cx + tipW / 2) + ',' + (tipTop + tipH) + ' ' + (cx - tipW / 2) + ',' + (tipTop + tipH), fill: d.color });
    add('rect', { x: cx - W / 2, y: tipTop - 2, width: W, height: 3, fill: '#e0a91c' });
    return svg;
  }
  function barsEl(bars) {
    var box = el('div', 'dr-card-bars');
    BARS.forEach(function (b) {
      var row = el('div', 'dr-bar-row'), track = el('span', 'dr-bar-track'), fill = el('i'); fill.style.width = (bars[b[0]] || 0) + '%'; fill.style.background = b[2];
      row.title = b[1] + ' ' + (bars[b[0]] || 0); track.appendChild(fill); row.append(el('em', '', b[1]), track); box.appendChild(row);
    });
    return box;
  }
  function dreidelCardEl(typeId, state, onPick) {
    var c = E.dreidelCard(typeId), b = el('button', 'dr-card' + (state.on ? ' on' : '') + (state.small ? ' small' : '')); b.type = 'button';
    b.setAttribute('aria-pressed', state.on ? 'true' : 'false'); b.setAttribute('aria-label', c.name + '. ' + c.blurb);
    b.append(dreidelIcon(typeId), el('b', '', c.name));
    if (!state.small) b.append(el('small', '', c.blurb));
    b.append(barsEl(c.bars));
    if (!state.small) b.append(el('span', 'dr-card-facts', c.grams + ' g · ' + c.mm + ' mm wide · tip ' + c.tipMm + ' mm · off-centre ' + c.offMm + ' mm'));
    if (onPick) b.addEventListener('click', function () { onPick(typeId); });
    return b;
  }
  // What a boy sees before a game: the dreidels to choose from (one for a regular game, three for the Championship, with the rounds coming up).
  // Re-run with every room update; the boy's unsent choice is kept on the host element in between.
  function renderLobby(host, ctx) {
    host.__ctx = ctx;     // handlers redraw from the newest room data, never from the one they were created with
    var room = ctx.room, dd = room && room.dreidel, key = ctx.gameKey, champ = key === E.CHAMP_KEY, me = ctx.me, menu = ctx.menu === true;   // menu: before a room exists
    var st = host.__draft = host.__draft || { list: [], slot: 0, sending: false, locked: false, error: '' };
    var saved = dd && dd.picks && dd.picks[me] ? dd.picks[me].slice() : [];
    var picked = champ ? (menu ? !![0, 1, 2].every(function (i) { return st.list[i]; }) : !!(dd && (dd.picked || []).indexOf(me) >= 0)) : saved.length > 0 || menu;
    if (!champ) st.list = menu ? (st.list.length ? st.list : [E.DEFAULT_DREIDEL]) : (saved.length ? saved : [E.DEFAULT_DREIDEL]);
    else if (picked && !st.list.length && !menu) st.list = saved.slice(0, 3);
    host.replaceChildren();
    var box = el('div', 'dr-lobby');
    box.append(el('h3', '', champ ? 'Pick your three dreidels' : 'Choose your dreidel'));
    if (champ) {
      var seq = dd && dd.champ ? dd.champ.seq.slice(0, 7) : E.CHAMP_MODES.slice(), mods = el('div', 'dr-modes-up');
      mods.append(el('b', '', dd && dd.champ ? 'The rounds coming up: ' : 'The rounds (you will see their order before it starts): '));
      seq.forEach(function (k, i) { mods.append(el('span', 'dr-mode-chip', (i + 1) + ' ' + MODE_ICON(k) + ' ' + MODE_NAME(k))); });
      mods.append(el('small', '', dd && dd.champ ? 'then it goes round again in a new order' : 'then it goes round again in a new order'));
      box.append(mods, el('p', 'dr-champ-rules', 'Each round you play one of your dreidels. The dreidel that finishes last is out (with more boys, the bottom half). When all three of a boy\'s dreidels are out, he is out. The last boy with a dreidel left wins. Pick any mix, or the same dreidel three times.'));
      var slots = el('div', 'dr-slots');
      for (var i = 0; i < 3; i += 1) (function (i) {
        var id = st.list[i], slot = el('button', 'dr-slot' + (st.slot === i ? ' active' : '') + (id ? ' filled' : '')); slot.type = 'button';
        slot.append(el('small', '', 'Dreidel ' + (i + 1)), id ? dreidelIcon(id) : el('span', 'dr-slot-empty', '?'), el('b', '', id ? E.dreidelOf(id).name : 'Pick one below'));
        slot.addEventListener('click', function () { st.slot = i; renderLobby(host, host.__ctx || ctx); });
        slots.appendChild(slot);
      })(i);
      box.append(slots);
    } else if (!champ) {
      box.append(el('p', 'dr-champ-rules', 'Each dreidel has real properties: its weight, size, tip and balance decide how long it spins, how hard it hits, how well it aims and how far it travels. No dreidel is best at everything.'));
    }
    var grid = el('div', 'dr-cards');
    E.DREIDEL_IDS.forEach(function (id) {
      var on = champ ? st.list[st.slot] === id : st.list[0] === id;
      grid.appendChild(dreidelCardEl(id, { on: on }, function (typeId) {
        if (menu) { if (champ) { st.list[st.slot] = typeId; var nxt = [0, 1, 2].filter(function (i) { return !st.list[i]; })[0]; st.slot = nxt == null ? st.slot : nxt; } else st.list = [typeId]; renderLobby(host, host.__ctx || ctx); return; }
        if (!champ) { st.list = [typeId]; st.sending = true; renderLobby(host, host.__ctx || ctx); ctx.pick([typeId]).then(function () { st.sending = false; renderLobby(host, host.__ctx || ctx); }, function () { st.sending = false; renderLobby(host, host.__ctx || ctx); }); return; }
        st.list[st.slot] = typeId; st.locked = false;
        var next = [0, 1, 2].filter(function (i) { return !st.list[i]; })[0];
        st.slot = next == null ? st.slot : next; renderLobby(host, host.__ctx || ctx);
      }));
    });
    box.append(grid);
    if (champ) {
      var row = el('div', 'dr-lobby-actions'), same = el('button', 'dr-btn quiet', 'Use the selected dreidel 3 times'); same.type = 'button';
      same.addEventListener('click', function () { var id = st.list[st.slot] || st.list[0]; if (id) { st.list = [id, id, id]; renderLobby(host, host.__ctx || ctx); } });
      var ready = st.list[0] && st.list[1] && st.list[2], lock = el('button', 'dr-btn', picked ? '✓ Locked in. Change my dreidels' : 'Lock in my 3 dreidels'); lock.type = 'button'; lock.disabled = !ready || st.sending; lock.hidden = menu;
      lock.addEventListener('click', function () { if (!ready) return; st.sending = true; renderLobby(host, host.__ctx || ctx); ctx.pick(st.list.slice(0, 3)).then(function () { st.sending = false; renderLobby(host, host.__ctx || ctx); }, function () { st.sending = false; renderLobby(host, host.__ctx || ctx); }); });
      row.append(same, lock); box.append(row);
      if (menu) box.append(el('p', 'dr-champ-rules', ready ? '✓ Your three dreidels are chosen. Now choose how to play.' : 'Choose all three dreidels, then choose how to play.'));
    }
    var who = el('div', 'dr-ready');
    ((room && room.players) || []).forEach(function (p) {
      var list = dd && dd.picks && dd.picks[p.studentId], ok = champ ? !!(dd && (dd.picked || []).indexOf(p.studentId) >= 0) || /^computer_/.test(p.studentId) : true;
      who.append(el('span', 'dr-ready-chip' + (ok ? ' ok' : ''), (ok ? '✓ ' : '… ') + p.name + (p.studentId === me ? ' (you)' : '') + (!champ && list && list[0] ? ' · ' + E.dreidelOf(list[0]).name : '')));
    });
    if (!menu) box.append(who);
    host.append(box);
  }
  // What the boy chose on the start menu, ready to send when he opens a room (null when the Championship's three are not all chosen).
  function draftPicks(host, gameKey) {
    var st = host && host.__draft, champ = gameKey === E.CHAMP_KEY;
    if (champ) return st && [0, 1, 2].every(function (i) { return st.list[i]; }) ? st.list.slice(0, 3) : null;
    return [st && st.list[0] ? st.list[0] : E.DEFAULT_DREIDEL];
  }

  // ── The Championship screen ───────────────────────────────────────────────────────────────────────────────────────
  // One regular round screen per round (a different game each time), with the Championship's own heading, the boy's three dreidels to
  // choose from, and what happens to the dreidels that lost.
  function createChampionship(opts) {
    var mount = opts.mount, me = opts.me, room = null, dd = null, inner = null, viewIdx = -1, mySlot = -1, destroyed = false, advancing = false, replayStarted = false, shownSeq = null;
    var wrap = el('div', 'dr-champ'), head = el('div', 'dr-champ-head'), hold = el('div', 'dr-champ-inner'), tray = el('div', 'dr-champ-tray'), overlay = el('div', 'dr-champ-overlay');
    overlay.hidden = true; wrap.append(head, hold, tray, overlay); mount.replaceChildren(wrap);
    function nameOf(id) { var p = ((room && room.players) || []).filter(function (x) { return x.studentId === id; })[0]; return p ? p.name : 'A classmate'; }
    function aliveSlots(id) { var a = (dd && dd.champ && dd.champ.alive[id]) || []; return [0, 1, 2].filter(function (i) { return a[i]; }); }
    function boysIn() { return ((dd && dd.order) || []).filter(function (id) { return aliveSlots(id).length > 0; }); }
    function myType() { var p = dd && dd.picks && dd.picks[me]; return p && p[mySlot] ? p[mySlot] : E.DEFAULT_DREIDEL; }
    function ensureSlot() { var al = aliveSlots(me); if (al.length && al.indexOf(mySlot) < 0) mySlot = al[0]; }
    function leftCount() { return boysIn().length; }
    function counts() { var out = {}; ((dd && dd.order) || []).forEach(function (id) { out[id] = aliveSlots(id).length; }); return out; }
    function players(ids) { return ((room && room.players) || []).filter(function (p) { return ids.indexOf(p.studentId) >= 0; }); }
    // What the round screen is shown: the round about to be played, or (once the server settled it) the round with its results.
    function adapt(kind) {
      var c = dd.champ, ids = kind === 'result' ? (dd.last.order || []).slice() : boysIn(), picks = {};
      ids.forEach(function (id) {
        var list = dd.picks[id] || [], first = aliveSlots(id)[0];
        picks[id] = [id === me && mySlot >= 0 ? myType() : (list[first == null ? 0 : first] || E.DEFAULT_DREIDEL)];
      });
      var view = { mode: kind === 'result' ? dd.last.mode : c.roundMode, seed: dd.seed, turn: '', round: kind === 'result' ? 2 : 1, rounds: 1, turnEnds: 0, roundEnds: dd.roundEnds, submitted: (dd.submitted || []).filter(function (id) { return ids.indexOf(id) >= 0; }),
        pot: 0, gelt: {}, last: kind === 'result' ? dd.last : null, lastSeq: kind === 'result' ? 1 : 0, recent: null, scores: counts(), order: ids, picks: picks, finished: kind === 'result' };
      return { dreidel: view, players: players(ids), state: 'playing', turn: '', finished: false, winner: null };
    }
    function startInner(idx) {
      if (inner) { inner.destroy(); inner = null; }
      hold.replaceChildren();
      viewIdx = idx; advancing = false; replayStarted = false; ensureSlot();
      inner = createInner({ mount: hold, gameKey: dd.champ.roundMode, me: me, serverNow: opts.serverNow,
        send: function (move) { return opts.send(Object.assign({}, move, { slot: mySlot })); }, notify: opts.notify, embedded: true, noIntro: idx > 0, scoreUnit: ' 🎲', title: 'Round ' + (idx + 1) });
      inner.update(adapt('play'));
      if (mySlot >= 0) inner.setMyType(myType());
    }
    function drawHead() {
      head.replaceChildren();
      if (!dd || !dd.champ) return;
      var c = dd.champ, idx = Math.min(viewIdx < 0 ? c.idx : viewIdx, c.seq.length - 1), now = c.seq[idx];
      var top = el('div', 'dr-champ-title'); top.append(el('b', '', '🏆 Championship · Round ' + (idx + 1)), el('span', 'dr-mode-chip now', MODE_ICON(now) + ' ' + MODE_NAME(now)), el('span', '', leftCount() + (leftCount() === 1 ? ' boy' : ' boys') + ' still in'));
      var next = el('div', 'dr-champ-next'); next.append(el('small', '', 'Coming up: '));
      c.seq.slice(idx + 1, idx + 4).forEach(function (k) { next.append(el('span', 'dr-mode-chip', MODE_ICON(k) + ' ' + MODE_NAME(k))); });
      head.append(top, next);
    }
    // The boy's own three dreidels: pick which one plays this round. Knocked-out ones are crossed out.
    function drawTray() {
      tray.replaceChildren();
      if (!dd || !dd.champ || !dd.picks[me]) return;
      var al = aliveSlots(me); if (!al.length || (dd.finished || (room && room.finished))) return;
      var canChange = !advancing && (dd.submitted || []).indexOf(me) < 0;
      tray.append(el('b', '', 'Your dreidels: choose the one for this round'));
      var row = el('div', 'dr-tray-row');
      [0, 1, 2].forEach(function (i) {
        var id = dd.picks[me][i], out = al.indexOf(i) < 0, chip = dreidelCardEl(id, { on: i === mySlot && !out, small: true }, null);
        chip.classList.toggle('out', out); chip.disabled = out || !canChange;
        if (out) chip.append(el('span', 'dr-out-mark', '✖ out'));
        chip.addEventListener('click', function () { if (out || !canChange) return; mySlot = i; if (inner) inner.setMyType(myType()); drawTray(); });
        row.appendChild(chip);
      });
      tray.append(row);
    }
    function showOverlay(rec, done) {
      var box = el('div', 'dr-champ-card');
      box.append(el('h3', '', '💥 Out this round'));
      var ul = el('ul');
      (rec.eliminated || []).forEach(function (o) {
        var left = aliveSlots(o.id).length;
        ul.append(el('li', o.id === me ? 'me' : '', nameOf(o.id) + (o.id === me ? ' (you)' : '') + ': ' + E.dreidelOf(o.dreidel).name + ' is out' + (left === 0 ? ' · and that was the last one: ' + (o.id === me ? 'you are' : 'he is') + ' out of the Championship!' : ' · ' + left + ' left')));
      });
      box.append(ul); overlay.replaceChildren(box); overlay.hidden = false;
      setTimeout(function () { overlay.hidden = true; done(); }, 3200);
    }
    function showFinalCard() {
      var c = dd.champ, rows = ((dd.order) || []).slice().sort(function (a, b) { return aliveSlots(b).length - aliveSlots(a).length || (c.outRound[b] || 0) - (c.outRound[a] || 0); });
      var box = el('div', 'dr-champ-card final'), win = dd.winner || (room && room.winner) || rows[0];
      box.append(el('h3', '', win === me ? '🏆 You are the Dreidel Champion!' : '🏆 ' + nameOf(win) + ' is the Dreidel Champion!'));
      var ol = el('ol');
      rows.forEach(function (id, i) {
        var li = el('li', (id === me ? 'me ' : '') + (id === win ? 'win' : '')), alive = aliveSlots(id).length;
        li.append(el('span', '', (i + 1) + '. ' + nameOf(id) + (id === me ? ' (you)' : '')), el('span', '', alive ? '🎲'.repeat(alive) + ' left' : 'out in round ' + (c.outRound[id] || '?')));
        ol.appendChild(li);
      });
      box.append(ol); overlay.replaceChildren(box); overlay.hidden = false; Sound.win();
    }
    function tick() {
      if (destroyed || !advancing || !inner) return;
      if (inner.idle() && replayStarted) {
        advancing = false; var rec = dd.last, idx = dd.champ.idx, finished = dd.finished || (room && room.finished);
        showOverlay(rec, function () {
          if (destroyed) return;
          if (finished) { if (inner) { inner.destroy(); inner = null; } hold.replaceChildren(); showFinalCard(); drawHead(); drawTray(); return; }
          startInner(idx); drawHead(); drawTray();
        });
      }
    }
    var timer = setInterval(tick, 250);
    function update(r) {
      room = r; dd = r && r.dreidel; if (!dd || !dd.champ) return;
      var c = dd.champ; ensureSlot();
      if (shownSeq === null) shownSeq = dd.lastSeq || 0;
      var finished = dd.finished || r.finished;
      if (!inner && !advancing) {
        if (finished) { hold.replaceChildren(); if (overlay.hidden) showFinalCard(); drawHead(); drawTray(); return; }
        startInner(c.idx);
      } else if (inner && !advancing && c.idx > viewIdx && dd.last && dd.last.kind === 'round') {
        // The server settled the round we are looking at: play it back, then show who is out.
        advancing = true; replayStarted = false; inner.update(adapt('result')); setTimeout(function () { replayStarted = true; }, 300);
      } else if (inner && !advancing) {
        inner.update(adapt('play'));
      }
      drawHead(); drawTray();
    }
    function destroy() { destroyed = true; clearInterval(timer); if (inner) { inner.destroy(); inner = null; } mount.replaceChildren(); }
    window.__dreidelChamp = { state: function () { return { idx: viewIdx, serverIdx: dd && dd.champ && dd.champ.idx, roundMode: dd && dd.champ && dd.champ.roundMode, mySlot: mySlot, advancing: advancing, alive: dd && dd.champ && dd.champ.alive, finished: !!(dd && dd.finished) || !!(room && room.finished), overlay: !overlay.hidden, overlayText: overlay.hidden ? '' : overlay.textContent, boysIn: boysIn().length }; },
      pickSlot: function (i) { mySlot = i; if (inner) inner.setMyType(myType()); drawTray(); } };
    return { update: update, destroy: destroy };
  }

  function create(opts) { return opts.gameKey === E.CHAMP_KEY ? createChampionship(opts) : createInner(opts); }

  window.FTT_DREIDEL_UI = { create: create, renderLobby: renderLobby, draftPicks: draftPicks, Sound: Sound, rules: HINTS };
})();
