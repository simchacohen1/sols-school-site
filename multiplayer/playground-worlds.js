/* The worlds of the Playground Games (Regular Tag, Reverse Tag, Manhunt): Playground, Space, Desert, Underwater and City.
 *
 * A world is only a place: its map (obstacles, hiding spots, one slow patch), its ground, its sky and how its things look.
 * The games, the speeds, the tag rules and the network are in playground.js and are the same in every world.
 * The boy who starts the game picks the world; it is saved in the room (m/world) and every screen builds the same map from it.
 *
 * An object: k = what it is (and which picture), x/y = its middle on the 54 x 36 map (spread out when the map grows),
 *   w/d = size of a box, r = size of a round thing, solid: 'rect' | 'circle' | 'posts' = boys cannot walk through it,
 *   los: true = you cannot see through it, hide: true = a hiding spot for Manhunt, slow: true = flat, boys run slower on it.
 * extras: what is added when the map grows: [object without x/y, how many for each extra map area, free space around it].
 * The order of objects and extras must never depend on anything but the map size: every boy has to get the identical map.
 */
(function (root) {
  'use strict';
  var DEFAULT = 'playground';
  function many(proto, spots) { return spots.map(function (p) { return thing(proto, p[0], p[1]); }); }
  function thing(proto, x, y) { var o = {}; for (var k in proto) o[k] = proto[k]; o.x = x; o.y = y; return o; }

  // ---------- small drawing helpers ----------
  function blob(c, x, y, rx, ry, fill) { if (fill) c.fillStyle = fill; c.beginPath(); c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, 7); c.fill(); }
  function poly(c, pts, fill) { c.fillStyle = fill; c.beginPath(); pts.forEach(function (p, i) { if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }); c.closePath(); c.fill(); }
  function line(c, pts, color, width) { c.strokeStyle = color; c.lineWidth = width; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); pts.forEach(function (p, i) { if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }); c.stroke(); }
  function round(c, x, y, w, h, r, fill) {
    r = Math.max(0, Math.min(r, w / 2, h / 2)); c.fillStyle = fill; c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); c.fill();
  }
  function seeded(seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
  // A box seen from the front and a little from above: f = its front line on the ground, dp = its depth on the screen.
  function box(c, x, f, w, dp, h, front, top) { c.fillStyle = top; c.fillRect(x - w / 2, f - h - dp, w, dp + 1); c.fillStyle = front; c.fillRect(x - w / 2, f - h, w, h); }
  // Same look for a number between 0 and n-1 that belongs to this one thing (the color of a car, for example).
  function pick(o, n) { return Math.abs(Math.round(o.x * 7 + o.y * 13)) % n; }

  // ---------- the original playground (its pictures are in playground.js) ----------
  var TREE = { k: 'tree', r: 0.75, solid: 'circle', los: true }, BUSH = { k: 'bush', r: 1.35, hide: true }, ROCK = { k: 'rock', r: 0.55, solid: 'circle' };
  var SLIDE = { k: 'slide', w: 4.4, d: 2.4, solid: 'rect', los: true }, HOUSE = { k: 'house', w: 5.2, d: 3.4, solid: 'rect', los: true };
  var SWING = { k: 'swing', w: 5.2, d: 0.7, solid: 'posts' }, SEESAW = { k: 'seesaw', w: 5, d: 0.9, solid: 'rect' }, FRAME = { k: 'frame', w: 5, d: 4, solid: 'rect', los: true };
  var playground = {
    id: 'playground', name: 'Playground', icon: '🌳', hidden: '🌿 hidden', floor: '#79c455', mini: 'rgba(30,70,20,.55)',
    fence: { post: '#d99b5b', dark: '#c4844a', rail: '#b97a43', edge: '#a8683a' },
    objects: [
      thing(SLIDE, 12, 9), thing(SLIDE, 42, 27), thing(SWING, 27, 7.5), thing(FRAME, 10, 27),
      { k: 'frame', x: 45, y: 10, w: 4, d: 4, solid: 'rect', los: true }, thing(HOUSE, 27, 20.5), { k: 'sand', x: 27, y: 29.5, w: 9, d: 5, slow: true }, thing(SEESAW, 37, 24),
      { k: 'fence', x: 40.5, y: 18, w: 0.4, d: 6, solid: 'rect', los: true }, { k: 'fence', x: 7, y: 21.5, w: 6, d: 0.4, solid: 'rect', los: true }, { k: 'fence', x: 19, y: 33, w: 6, d: 0.4, solid: 'rect', los: true }
    ].concat(
      many(TREE, [[5, 6], [6, 18], [5, 31], [20, 20], [34, 17], [50, 5], [51, 20], [48, 32], [17, 31], [35, 5], [15, 15], [32, 13], [22, 5], [44, 18.5]]),
      many(BUSH, [[9, 15], [19, 25], [23, 33], [33, 25], [47, 16], [16, 4], [40, 5], [22, 12], [31, 12], [52, 28], [3, 25], [38, 31], [12, 20], [28, 14], [47, 24]]),
      many(ROCK, [[6, 12], [44, 22], [24, 26]])),
    extras: [[SLIDE, 1.3, 6], [FRAME, 1.1, 6], [HOUSE, 0.9, 7], [SWING, 0.9, 5], [SEESAW, 0.9, 5], [TREE, 14, 2.6], [BUSH, 15, 2.6], [ROCK, 4, 2.2]]
  };

  // ---------- space ----------
  var ROCKET = { k: 'rocket', w: 2.8, d: 2.4, solid: 'rect', los: true }, DOME = { k: 'dome', w: 5.4, d: 3.6, solid: 'rect', los: true }, LANDER = { k: 'lander', w: 4, d: 3.2, solid: 'rect', los: true };
  var ROVER = { k: 'rover', w: 3.4, d: 1.8, solid: 'rect' }, SOLAR = { k: 'solar', w: 5, d: 0.9, solid: 'rect' }, CRYSTAL = { k: 'crystal', r: 0.75, solid: 'circle', los: true };
  var GLOW = { k: 'glow', r: 1.35, hide: true }, MOONROCK = { k: 'moonrock', r: 0.6, solid: 'circle' };
  var space = {
    id: 'space', name: 'Space', icon: '🚀', hidden: '✨ hidden', floor: '#5b5878', mini: 'rgba(20,18,50,.65)', out: '#3b3956', sky: ['#05051a', '#2a2358'],
    fence: { post: '#94a3b8', dark: '#64748b', rail: '#38bdf8', edge: '#475569' },
    objects: [
      thing(ROCKET, 11, 9), thing(ROCKET, 43, 27), thing(DOME, 27, 21.5), thing(SOLAR, 27, 6), thing(LANDER, 45, 10), thing(LANDER, 10, 27),
      { k: 'crater', x: 27, y: 30, w: 9, d: 5, slow: true }, thing(ROVER, 36.5, 23.5),
      { k: 'fence', x: 40, y: 17.5, w: 0.4, d: 6, solid: 'rect', los: true }, { k: 'fence', x: 7, y: 20.5, w: 6, d: 0.4, solid: 'rect', los: true }, { k: 'fence', x: 18.5, y: 33, w: 6, d: 0.4, solid: 'rect', los: true }
    ].concat(
      many(CRYSTAL, [[5, 5.5], [4.5, 15], [5, 32], [19, 19], [34, 18], [50, 5], [51, 19], [49, 32], [16.5, 29], [36, 6], [15, 14.5], [33, 12], [20, 5], [45, 20]]),
      many(GLOW, [[9, 14], [19, 24.5], [23.5, 34], [33, 26], [47, 15.5], [16, 5], [40.5, 5], [21, 12], [29, 12.5], [51.5, 27], [3.5, 24.5], [37.5, 31], [12.5, 18], [48, 23], [32, 33]]),
      many(MOONROCK, [[7, 11.5], [42, 22], [22.5, 27], [39, 12]])),
    extras: [[ROCKET, 1.3, 6], [LANDER, 1.1, 6], [DOME, 0.9, 7], [ROVER, 1, 5], [SOLAR, 0.9, 5], [CRYSTAL, 14, 2.6], [GLOW, 15, 2.6], [MOONROCK, 5, 2.2]],
    paint: function (g) {   // moon dust with craters and a landing pad
      for (var i = 0, n = Math.round(46 * g.area); i < n; i++) {
        var x = g.rnd() * g.W, y = g.rnd() * g.H, r = 0.5 + g.rnd() * 1.5;
        g.disc(x, y, r, r, 'rgba(30,27,58,.34)'); g.disc(x + r * 0.12, y + r * 0.14, r * 0.8, r * 0.78, 'rgba(133,128,168,.5)');
      }
      g.disc(g.W / 2, g.H * 0.375, 3.6, 3.6, '#7dd3fc'); g.disc(g.W / 2, g.H * 0.375, 3.3, 3.3, '#4a4768'); g.disc(g.W / 2, g.H * 0.375, 1.5, 1.5, '#7dd3fc'); g.disc(g.W / 2, g.H * 0.375, 1.25, 1.25, '#4a4768');
      g.slow(function (s) { g.disc(s.x, s.y, s.w / 2 + 0.4, s.d / 2 + 0.4, '#8f8ab0'); g.disc(s.x, s.y, s.w / 2, s.d / 2, '#34314f'); g.disc(s.x, s.y + 0.3, s.w * 0.36, s.d * 0.34, '#2a2742'); });
    },
    horizon: function (h) {
      var rnd = seeded(91); h.c.fillStyle = '#fff';
      for (var i = 0; i < 150; i++) { var a = rnd() * Math.PI * 2, up = rnd(), sz = 1 + rnd() * 1.6, x = h.at(a); if (x != null) h.c.fillRect(x, h.y * up, sz, sz); }
      var e = h.at(0.35); if (e != null) { var ey = h.y * 0.42, r = h.u * 0.085; blob(h.c, e, ey, r, r, '#2f7fd6'); blob(h.c, e - r * 0.25, ey - r * 0.2, r * 0.45, r * 0.3, '#57b26a'); blob(h.c, e + r * 0.35, ey + r * 0.3, r * 0.32, r * 0.22, '#57b26a'); }
      var s = h.at(3.3); if (s != null) { var sr = h.u * 0.06, sy = h.y * 0.45; blob(h.c, s, sy, sr * 1.9, sr * 0.42, '#e9c98f'); blob(h.c, s, sy, sr, sr, '#e0a75a'); }
    },
    draw: {
      rocket: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, h = u * 4.6; d.shadow(u * 1.6, d.v * 1.1);
        poly(c, [[x - u * 0.8, f - u * 1.5], [x - u * 1.5, f], [x - u * 0.6, f - u * 0.35]], '#dc2626'); poly(c, [[x + u * 0.8, f - u * 1.5], [x + u * 1.5, f], [x + u * 0.6, f - u * 0.35]], '#b91c1c');
        c.fillStyle = '#475569'; c.fillRect(x - u * 0.45, f - u * 0.45, u * 0.9, u * 0.4);
        c.fillStyle = '#f1f5f9'; c.beginPath(); c.moveTo(x, f - h); c.bezierCurveTo(x + u * 1.5, f - h * 0.68, x + u * 1.05, f - h * 0.25, x + u * 0.7, f - u * 0.35); c.lineTo(x - u * 0.7, f - u * 0.35); c.bezierCurveTo(x - u * 1.05, f - h * 0.25, x - u * 1.5, f - h * 0.68, x, f - h); c.fill();
        c.fillStyle = 'rgba(100,116,139,.28)'; c.beginPath(); c.moveTo(x, f - h); c.bezierCurveTo(x + u * 1.5, f - h * 0.68, x + u * 1.05, f - h * 0.25, x + u * 0.7, f - u * 0.35); c.lineTo(x + u * 0.2, f - u * 0.35); c.bezierCurveTo(x + u * 0.55, f - h * 0.3, x + u * 0.65, f - h * 0.7, x, f - h); c.fill();
        poly(c, [[x, f - h], [x + u * 0.5, f - h * 0.81], [x - u * 0.5, f - h * 0.81]], '#ef4444');
        blob(c, x, f - h * 0.58, u * 0.42, u * 0.42, '#64748b'); blob(c, x, f - h * 0.58, u * 0.31, u * 0.31, '#7dd3fc'); blob(c, x - u * 0.1, f - h * 0.61, u * 0.1, u * 0.1, '#e0f2fe');
      },
      dome: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w; d.shadow(w * 0.6, d.dp * 0.65);
        c.fillStyle = '#cbd5e1'; c.beginPath(); c.ellipse(x, f - u * 0.7, w / 2, u * 2.5, 0, Math.PI, 0); c.fill(); c.fillStyle = 'rgba(255,255,255,.45)'; c.beginPath(); c.ellipse(x - w * 0.12, f - u * 0.8, w * 0.28, u * 2, 0, Math.PI, 0); c.fill();
        c.fillStyle = '#94a3b8'; c.fillRect(x - w / 2, f - u * 0.75, w, u * 0.75); c.fillStyle = '#38bdf8'; c.fillRect(x - w / 2, f - u * 0.75, w, u * 0.14);
        round(c, x - u * 0.6, f - u * 1.5, u * 1.2, u * 1.5, u * 0.5, '#334155'); round(c, x - u * 0.45, f - u * 1.35, u * 0.9, u * 1.35, u * 0.4, '#fbbf24');
        [-1, 1].forEach(function (s) { blob(c, x + s * w * 0.3, f - u * 1.5, u * 0.34, u * 0.34, '#475569'); blob(c, x + s * w * 0.3, f - u * 1.5, u * 0.25, u * 0.25, '#7dd3fc'); });
        line(c, [[x + w * 0.2, f - u * 2.8], [x + w * 0.2, f - u * 3.9]], '#94a3b8', Math.max(1, u * 0.08)); blob(c, x + w * 0.2, f - u * 3.95, u * 0.13, u * 0.13, Math.sin(d.time * 4) > 0 ? '#f87171' : '#7f1d1d');
      },
      lander: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w; d.shadow(w * 0.6, d.dp * 0.6);
        [-1, 1].forEach(function (s) { line(c, [[x + s * w * 0.28, f - u * 1.1], [x + s * w * 0.46, f]], '#94a3b8', Math.max(1.5, u * 0.14)); blob(c, x + s * w * 0.46, f, u * 0.34, u * 0.13, '#cbd5e1'); });
        box(c, x, f - u * 0.55, w * 0.78, d.dp * 0.4, u * 1.15, '#d9a441', '#f2cb74'); c.fillStyle = '#b7832c'; for (var i = 1; i < 4; i++) c.fillRect(x - w * 0.39 + i * w * 0.195, f - u * 1.7, Math.max(1, u * 0.06), u * 1.15);
        poly(c, [[x - w * 0.3, f - u * 1.95], [x - w * 0.2, f - u * 3.1], [x + w * 0.2, f - u * 3.1], [x + w * 0.3, f - u * 1.95]], '#e2e8f0'); poly(c, [[x - u * 0.45, f - u * 2.3], [x, f - u * 2.85], [x + u * 0.45, f - u * 2.3]], '#334155');
        line(c, [[x + w * 0.12, f - u * 3.1], [x + w * 0.12, f - u * 3.6]], '#94a3b8', Math.max(1, u * 0.07)); blob(c, x + w * 0.12, f - u * 3.65, u * 0.36, u * 0.14, '#cbd5e1');
      },
      rover: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w; d.shadow(w * 0.55, d.dp * 0.7);
        box(c, x, f - u * 0.4, w * 0.92, d.dp * 0.6, u * 0.45, '#e2e8f0', '#f8fafc'); c.fillStyle = '#f97316'; c.fillRect(x - w * 0.46, f - u * 0.62, w * 0.92, u * 0.12);
        [-0.34, 0, 0.34].forEach(function (p) { blob(c, x + p * w, f - u * 0.22, u * 0.33, u * 0.33, '#1e293b'); blob(c, x + p * w, f - u * 0.22, u * 0.14, u * 0.14, '#94a3b8'); });
        line(c, [[x + w * 0.28, f - u * 1], [x + w * 0.28, f - u * 1.75]], '#94a3b8', Math.max(1.5, u * 0.1)); round(c, x + w * 0.28 - u * 0.32, f - u * 2, u * 0.64, u * 0.34, u * 0.08, '#334155'); blob(c, x + w * 0.28 + u * 0.12, f - u * 1.83, u * 0.1, u * 0.1, '#7dd3fc');
      },
      solar: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w; d.shadow(w * 0.52, d.v * 0.5);
        [-0.3, 0.3].forEach(function (p) { c.fillStyle = '#94a3b8'; c.fillRect(x + p * w - u * 0.07, f - u * 0.7, u * 0.14, u * 0.7); });
        poly(c, [[x - w / 2, f - u * 0.5], [x - w / 2 + u * 0.3, f - u * 1.6], [x + w / 2 + u * 0.1, f - u * 1.6], [x + w / 2, f - u * 0.5]], '#1d4ed8');
        for (var i = 1; i < 6; i++) line(c, [[x - w / 2 + i * w / 6, f - u * 0.5], [x - w / 2 + i * w / 6 + u * 0.2, f - u * 1.6]], '#93c5fd', 1.2); line(c, [[x - w / 2 + u * 0.15, f - u * 1.05], [x + w / 2 + u * 0.05, f - u * 1.05]], '#93c5fd', 1.2);
      },
      crystal: function (d) {
        var c = d.c, u = d.u, x = d.x, y = d.y, pal = [['#a78bfa', '#7c3aed', '#ddd6fe'], ['#5eead4', '#0d9488', '#ccfbf1'], ['#f0abfc', '#c026d3', '#fae8ff']][pick(d.o, 3)]; d.shadow(u * 1.1, d.v * 0.7);
        var shard = function (dx, w, h, lean) { poly(c, [[x + dx - w, y + u * 0.1], [x + dx - w * 0.8 + lean, y - h * 0.7], [x + dx + lean, y - h], [x + dx + w * 0.8 + lean, y - h * 0.65], [x + dx + w, y + u * 0.1]], pal[0]); poly(c, [[x + dx, y + u * 0.15], [x + dx + lean, y - h], [x + dx + w * 0.8 + lean, y - h * 0.65], [x + dx + w, y + u * 0.1]], pal[1]); line(c, [[x + dx - w * 0.5 + lean * 0.8, y - h * 0.62], [x + dx - w * 0.6, y - h * 0.2]], pal[2], Math.max(1, u * 0.07)); };
        shard(-u * 0.55, u * 0.35, u * 1.9, -u * 0.35); shard(u * 0.55, u * 0.36, u * 2.2, u * 0.35); shard(0, u * 0.5, u * 3.3, 0);
      },
      glow: function (d) {
        var c = d.c, u = d.u, x = d.x, y = d.y, r = d.o.r * u, b = 0.75 + 0.25 * Math.sin(d.time * 2 + d.o.x);
        blob(c, x, y + d.v * 0.3, r * 1.05, d.o.r * d.v * 0.8, 'rgba(15,12,40,.35)');
        [[-0.7, 0.75, '#0f766e'], [0.7, 0.8, '#0f766e'], [-0.3, 1.05, '#14857b'], [0.35, 1.1, '#14857b'], [0, 1.25, '#1a9c8f']].forEach(function (q) { blob(c, x + q[0] * r, y - r * q[1] * 0.35, r * 0.42, r * q[1] * 0.75, q[2]); });
        c.globalAlpha = b; [[-0.7, 0.8], [0.7, 0.85], [-0.3, 1.1], [0.35, 1.15], [0, 1.3]].forEach(function (q) { blob(c, x + q[0] * r, y - r * q[1] * 0.82, u * 0.2, u * 0.2, '#a7f3d0'); blob(c, x + q[0] * r, y - r * q[1] * 0.82, u * 0.1, u * 0.1, '#ffffff'); }); c.globalAlpha = 1;
      },
      moonrock: function (d) { var r = d.o.r * d.u; d.shadow(r * 1.3, d.o.r * d.v); blob(d.c, d.x, d.y - d.u * 0.2, r * 1.2, r * 0.95, '#8b87a8'); blob(d.c, d.x - d.u * 0.12, d.y - d.u * 0.36, r * 0.75, r * 0.5, '#aaa6c4'); blob(d.c, d.x + r * 0.4, d.y - d.u * 0.15, r * 0.2, r * 0.16, '#6c688a'); }
    }
  };

  // ---------- desert ----------
  var CACTUS = { k: 'cactus', r: 0.7, solid: 'circle', los: true }, PALM = { k: 'palm', r: 0.6, solid: 'circle', los: true }, TENT = { k: 'tent', w: 4.8, d: 3.2, solid: 'rect', los: true };
  var PYRAMID = { k: 'pyramid', w: 5.6, d: 4, solid: 'rect', los: true }, RUIN = { k: 'ruin', w: 4.2, d: 1.8, solid: 'rect', los: true }, CAMEL = { k: 'camel', w: 3, d: 1, solid: 'rect' }, WELL = { k: 'well', r: 1, solid: 'circle' };
  var GRASS = { k: 'grass', r: 1.35, hide: true }, STONE = { k: 'stone', r: 0.6, solid: 'circle' };
  var desert = {
    id: 'desert', name: 'Desert', icon: '🏜️', hidden: '🌾 hidden', floor: '#ecc982', mini: 'rgba(120,75,20,.6)', out: '#dfb56a', sky: ['#4fb3ea', '#fde9c0'],
    fence: { post: '#c98f55', dark: '#a86f3a', rail: '#8d5a2c', edge: '#8d5a2c' },
    objects: [
      thing(PYRAMID, 11, 8.5), thing(PYRAMID, 43, 27.5), thing(TENT, 27, 21), thing(CAMEL, 27, 6), thing(RUIN, 45, 10), thing(TENT, 10, 27.5),
      { k: 'oasis', x: 27, y: 30, w: 9, d: 5, slow: true }, thing(WELL, 36.5, 23.5), thing(CAMEL, 46, 22),
      { k: 'fence', x: 40, y: 17.5, w: 0.4, d: 6, solid: 'rect', los: true }, { k: 'fence', x: 7, y: 20.5, w: 6, d: 0.4, solid: 'rect', los: true }, { k: 'fence', x: 18.5, y: 33, w: 6, d: 0.4, solid: 'rect', los: true }
    ].concat(
      many(CACTUS, [[4.5, 15], [5, 33], [19, 19], [34, 17.5], [50, 5], [51, 18], [49.5, 32], [36, 6], [15, 14.5], [33, 12]]),
      many(PALM, [[21, 27.5], [33.5, 28], [20, 5], [16.5, 29]]),
      many(GRASS, [[9, 14], [19, 24], [23.5, 34], [33.5, 32], [47, 15.5], [16, 5], [40.5, 5], [21, 12], [29, 12.5], [51.5, 27], [3.5, 24.5], [37.5, 31.5], [12.5, 18], [50, 12], [30, 25.5]]),
      many(STONE, [[6, 12], [41.5, 22], [23, 25], [39, 12]])),
    extras: [[PYRAMID, 1.1, 7], [RUIN, 1.3, 5], [TENT, 1, 6], [CAMEL, 1, 4.5], [WELL, 0.8, 4], [CACTUS, 10, 2.6], [PALM, 4, 2.6], [GRASS, 15, 2.6], [STONE, 5, 2.2]],
    paint: function (g) {   // wind ripples, pebbles and an oasis
      for (var i = 0, n = Math.round(60 * g.area); i < n; i++) {
        var x = g.rnd() * g.W, y = g.rnd() * g.H, w = 1.5 + g.rnd() * 3;
        g.disc(x, y, w, 0.2, 'rgba(196,143,66,.4)'); g.disc(x, y - 0.16, w * 0.95, 0.13, 'rgba(255,240,200,.55)');
      }
      for (var p = 0, m = Math.round(40 * g.area); p < m; p++) g.disc(g.rnd() * g.W, g.rnd() * g.H, 0.12, 0.1, '#b98a4a');
      g.slow(function (s) { g.disc(s.x, s.y, s.w / 2 + 0.7, s.d / 2 + 0.6, '#8fbf5a'); g.disc(s.x, s.y, s.w / 2 + 0.2, s.d / 2 + 0.2, '#c9a35c'); g.disc(s.x, s.y, s.w / 2, s.d / 2, '#3fb3d6'); g.disc(s.x - 0.6, s.y - 0.4, s.w * 0.3, s.d * 0.22, '#7fd3ea'); });
    },
    horizon: function (h) {
      var s = h.at(0.5); if (s != null) { blob(h.c, s, h.y * 0.35, h.u * 0.075, h.u * 0.075, 'rgba(255,236,150,.5)'); blob(h.c, s, h.y * 0.35, h.u * 0.05, h.u * 0.05, '#ffe27a'); }
      [[-0.5, 0.2], [0.1, 0.13], [1.3, 0.22], [2.4, 0.16], [3.6, 0.22], [4.7, 0.15]].forEach(function (p) {
        var x = h.at(p[0]), r = p[1] * h.u; if (x == null) return; poly(h.c, [[x - r, h.y + 2], [x, h.y - r * 0.62], [x + r, h.y + 2]], '#d9b06c'); poly(h.c, [[x, h.y - r * 0.62], [x + r, h.y + 2], [x + r * 0.2, h.y + 2]], '#c0934f');
      });
    },
    draw: {
      cactus: function (d) {
        var c = d.c, u = d.u, x = d.x, y = d.y; d.shadow(u * 1, d.v * 0.6);
        var arm = function (s, y0, out, up) { line(c, [[x, y - u * y0], [x + s * u * out, y - u * y0], [x + s * u * out, y - u * (y0 + up)]], '#2f8a4c', u * 0.42); line(c, [[x + s * u * out, y - u * (y0 + 0.1)], [x + s * u * out, y - u * (y0 + up)]], '#49a865', u * 0.1); };
        arm(-1, 1.2, 0.95, 0.95); arm(1, 1.6, 0.9, 0.8); line(c, [[x, y - u * 0.1], [x, y - u * 2.9]], '#2f8a4c', u * 0.7); line(c, [[x - u * 0.14, y - u * 0.2], [x - u * 0.14, y - u * 2.85]], '#49a865', u * 0.1); line(c, [[x + u * 0.12, y - u * 0.2], [x + u * 0.12, y - u * 2.85]], '#24703c', u * 0.08);
        blob(c, x, y - u * 3.25, u * 0.2, u * 0.16, '#f472b6'); blob(c, x, y - u * 3.27, u * 0.08, u * 0.07, '#fde68a');
      },
      palm: function (d) {
        var c = d.c, u = d.u, x = d.x, y = d.y, sway = Math.sin(d.time * 1.1 + d.o.x) * u * 0.1; d.shadow(u * 1.5, d.v * 0.8);
        line(c, [[x, y], [x + u * 0.1, y - u * 1.3], [x + u * 0.35, y - u * 2.7]], '#8a5f34', u * 0.4); for (var i = 1; i < 6; i++) line(c, [[x - u * 0.13 + i * u * 0.05, y - i * u * 0.45], [x + u * 0.18 + i * u * 0.05, y - i * u * 0.45]], '#6b4725', Math.max(1, u * 0.06));
        var tx = x + u * 0.38, ty = y - u * 2.85; [[-1.7, 0.5], [-1.35, -0.45], [-0.5, -0.95], [0.5, -0.95], [1.35, -0.45], [1.7, 0.5]].forEach(function (q, n) {
          c.fillStyle = n % 2 ? '#3f9b46' : '#2f8339'; c.beginPath(); c.moveTo(tx, ty); c.quadraticCurveTo(tx + q[0] * u * 0.5 + sway, ty + q[1] * u - u * 0.55, tx + q[0] * u + sway, ty + q[1] * u); c.quadraticCurveTo(tx + q[0] * u * 0.5 + sway, ty + q[1] * u * 0.6 + u * 0.1, tx, ty); c.fill();
        }); [-0.2, 0.05, 0.25].forEach(function (p) { blob(c, tx + p * u, ty + u * 0.2, u * 0.14, u * 0.14, '#7c4a1e'); });
      },
      tent: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w, h = u * 2.7, i; d.shadow(w * 0.6, d.dp * 0.6);
        poly(c, [[x - w / 2, f], [x - w * 0.42, f - u * 1.2], [x, f - h], [x + w * 0.42, f - u * 1.2], [x + w / 2, f]], '#f5e6c8');
        [[-0.5, -0.3], [-0.12, 0.12], [0.3, 0.5]].forEach(function (s) { poly(c, [[x + s[0] * w, f], [x, f - h], [x + s[1] * w, f]], '#c2410c'); });
        poly(c, [[x - u * 0.6, f], [x, f - u * 1.7], [x + u * 0.6, f]], '#5b2c12'); line(c, [[x, f - h], [x, f - h - u * 0.6]], '#7c4a1e', Math.max(1.5, u * 0.09)); poly(c, [[x, f - h - u * 0.6], [x + u * 0.7, f - h - u * 0.42], [x, f - h - u * 0.22]], '#facc15');
      },
      pyramid: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w, h = u * 3.7; d.shadow(w * 0.62, d.dp * 0.6);
        poly(c, [[x - w / 2, f], [x + w * 0.06, f - h], [x + w * 0.2, f]], '#e3b768'); poly(c, [[x + w * 0.2, f], [x + w * 0.06, f - h], [x + w / 2, f - d.dp * 0.35]], '#b98a43');
        for (var i = 1; i < 6; i++) { var k = i / 6, l = x - w / 2 + (w * 0.56) * k, r = x + w * 0.2 - w * 0.14 * k; line(c, [[l, f - h * k], [r, f - h * k]], '#c99c50', Math.max(1, u * 0.05)); }
        poly(c, [[x - w * 0.22, f], [x - w * 0.19, f - u * 0.95], [x - w * 0.07, f - u * 0.95], [x - w * 0.04, f]], '#6b4a1f');
      },
      ruin: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w; d.shadow(w * 0.55, d.dp * 0.7); box(c, x, f, w, d.dp * 0.8, u * 0.35, '#cfa765', '#ecd09a');
        [[-0.4, 2.5], [-0.13, 1.7], [0.14, 2.7], [0.4, 2.1]].forEach(function (p) { var px = x + p[0] * w, h = u * p[1]; c.fillStyle = '#e8cd98'; c.fillRect(px - u * 0.3, f - u * 0.3 - h, u * 0.6, h); c.fillStyle = '#c9a263'; c.fillRect(px + u * 0.1, f - u * 0.3 - h, u * 0.2, h); c.fillStyle = '#d8b577'; c.fillRect(px - u * 0.4, f - u * 0.5 - h, u * 0.8, u * 0.24); });
        c.fillStyle = '#dcbb80'; c.fillRect(x + 0.05 * w, f - u * 3.35, w * 0.44, u * 0.35);
      },
      camel: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, nod = Math.sin(d.time * 0.9 + d.o.x) * u * 0.06; d.shadow(u * 1.5, d.v * 0.5);
        [-0.75, -0.45, 0.35, 0.65].forEach(function (p) { line(c, [[x + p * u, f - u * 1.1], [x + p * u, f - u * 0.05]], '#a9743b', u * 0.2); });
        blob(c, x, f - u * 1.35, u * 1.15, u * 0.5, '#c98f4e'); blob(c, x - u * 0.05, f - u * 1.8, u * 0.55, u * 0.55, '#c98f4e'); line(c, [[x + u * 0.95, f - u * 1.35], [x + u * 1.3, f - u * 1.55], [x + u * 1.4, f - u * 2.25 + nod]], '#c98f4e', u * 0.3);
        blob(c, x + u * 1.58, f - u * 2.35 + nod, u * 0.36, u * 0.21, '#c98f4e'); blob(c, x + u * 1.5, f - u * 2.43 + nod, u * 0.05, u * 0.06, '#1f2937'); line(c, [[x - u * 1.1, f - u * 1.4], [x - u * 1.3, f - u * 0.9]], '#a9743b', u * 0.09);
        poly(c, [[x - u * 0.5, f - u * 2.0], [x + u * 0.4, f - u * 2.0], [x + u * 0.5, f - u * 1.2], [x - u * 0.6, f - u * 1.2]], '#b91c1c'); c.fillStyle = '#facc15'; c.fillRect(x - u * 0.58, f - u * 1.32, u * 1.06, u * 0.12);
      },
      well: function (d) {
        var c = d.c, u = d.u, x = d.x, y = d.y, r = d.o.r * u, v = d.o.r * d.v; d.shadow(r * 1.2, v);
        c.fillStyle = '#b08a56'; c.fillRect(x - r, y - u * 0.7, r * 2, u * 0.7); blob(c, x, y, r, v * 0.8, '#b08a56'); blob(c, x, y - u * 0.7, r, v * 0.8, '#d9b883'); blob(c, x, y - u * 0.7, r * 0.72, v * 0.55, '#1e5f7a');
        [-0.85, 0.85].forEach(function (p) { c.fillStyle = '#7c4a1e'; c.fillRect(x + p * r - u * 0.07, y - u * 2.2, u * 0.14, u * 1.6); }); poly(c, [[x - r * 1.15, y - u * 2.1], [x, y - u * 2.8], [x + r * 1.15, y - u * 2.1]], '#9a5a24'); line(c, [[x, y - u * 2.1], [x, y - u * 1.2]], '#e7d3a6', 1.5); c.fillStyle = '#64748b'; c.fillRect(x - u * 0.16, y - u * 1.25, u * 0.32, u * 0.3);
      },
      grass: function (d) {
        var c = d.c, u = d.u, x = d.x, y = d.y, r = d.o.r * u, i; blob(c, x, y + d.v * 0.3, r * 1.05, d.o.r * d.v * 0.8, 'rgba(120,80,30,.28)');
        for (i = 0; i < 17; i++) { var p = (i - 8) / 8, h = r * (1.35 - Math.abs(p) * 0.5) * (i % 2 ? 1 : 0.85), b = Math.sin(d.time * 1.4 + i + d.o.x) * u * 0.07; poly(c, [[x + p * r - u * 0.16, y + u * 0.25 - Math.abs(p) * u * 0.1], [x + p * r * 1.2 + b, y - h], [x + p * r + u * 0.16, y + u * 0.25 - Math.abs(p) * u * 0.1]], ['#a8a03c', '#c2b74c', '#8c8a30'][i % 3]); }
      },
      stone: function (d) { var r = d.o.r * d.u; d.shadow(r * 1.3, d.o.r * d.v); blob(d.c, d.x, d.y - d.u * 0.2, r * 1.2, r * 0.9, '#b07a46'); blob(d.c, d.x - d.u * 0.12, d.y - d.u * 0.36, r * 0.75, r * 0.48, '#d09a62'); }
    }
  };

  // ---------- underwater ----------
  var SHIP = { k: 'ship', w: 6, d: 2.8, solid: 'rect', los: true }, SUB = { k: 'sub', w: 5, d: 2.4, solid: 'rect', los: true }, ARCH = { k: 'arch', w: 5, d: 0.8, solid: 'posts' }, CASTLE = { k: 'castle', w: 4.6, d: 3.2, solid: 'rect', los: true };
  var CHEST = { k: 'chest', w: 2, d: 1.2, solid: 'rect' }, CORAL = { k: 'coral', r: 0.75, solid: 'circle', los: true }, KELP = { k: 'kelp', r: 1.35, hide: true }, SHELL = { k: 'shell', r: 0.6, solid: 'circle' };
  var underwater = {
    id: 'underwater', name: 'Underwater', icon: '🐠', hidden: '🫧 hidden', floor: '#4fa9b8', mini: 'rgba(5,50,90,.62)', out: '#2b7d97', sky: ['#0a4f8c', '#39a9cf'],
    fence: { post: '#f08a7a', dark: '#d46a5e', rail: '#f7b3a6', edge: '#b9574d' },
    objects: [
      thing(SHIP, 12, 8.5), thing(SUB, 42.5, 27), thing(CASTLE, 27, 21), thing(ARCH, 27, 6.5), thing(SUB, 45, 10), thing(SHIP, 10, 27.5),
      { k: 'whirl', x: 27, y: 30, w: 9, d: 5, slow: true }, thing(CHEST, 36.5, 23.5), thing(CHEST, 15, 22.5),
      { k: 'fence', x: 40, y: 17.5, w: 0.4, d: 6, solid: 'rect', los: true }, { k: 'fence', x: 6.5, y: 20.5, w: 6, d: 0.4, solid: 'rect', los: true }, { k: 'fence', x: 18.5, y: 33, w: 6, d: 0.4, solid: 'rect', los: true }
    ].concat(
      many(CORAL, [[5, 5], [4.5, 15], [5, 33], [20, 18.5], [34, 17.5], [50, 5], [51, 18], [49.5, 32], [16.5, 29], [36, 6], [15, 14.5], [33, 12], [20, 5], [45, 20]]),
      many(KELP, [[9, 14], [19.5, 24.5], [23.5, 34], [33.5, 32.5], [47, 15.5], [17, 4], [40.5, 5], [21, 12], [29, 12.5], [51.5, 27], [3.5, 24], [37.5, 31.5], [12, 18], [49, 23], [32, 26]]),
      many(SHELL, [[6, 12], [41.5, 22], [23, 26], [39, 12]])),
    extras: [[SHIP, 1.1, 7], [SUB, 1.2, 6], [CASTLE, 0.9, 6.5], [ARCH, 0.9, 5], [CHEST, 1.4, 4], [CORAL, 14, 2.6], [KELP, 15, 2.6], [SHELL, 5, 2.2]],
    paint: function (g) {   // sea floor with ripples of light
      for (var i = 0, n = Math.round(50 * g.area); i < n; i++) {
        var x = g.rnd() * g.W, y = g.rnd() * g.H, w = 0.9 + g.rnd() * 2.4;
        g.disc(x, y, w, w * 0.45, 'rgba(215,250,245,.2)'); g.disc(x, y, w * 0.8, w * 0.31, 'rgba(79,169,184,.75)');
      }
      for (var p = 0, m = Math.round(46 * g.area); p < m; p++) { var sx = g.rnd() * g.W, sy = g.rnd() * g.H; g.disc(sx, sy, 0.17, 0.14, ['#fde68a', '#fecaca', '#e9d5ff', '#f8fafc'][p % 4]); }
      g.slow(function (s) { [['#2f86a3', 1], ['#57b4c6', 0.82], ['#2a7896', 0.64], ['#57b4c6', 0.44], ['#205f80', 0.28]].forEach(function (q) { g.disc(s.x, s.y, s.w / 2 * q[1], s.d / 2 * q[1], q[0]); }); });
    },
    horizon: function (h) {
      for (var i = 0; i < 9; i++) { var a = h.at(i * 0.7); if (a == null) continue; poly(h.c, [[a, 0], [a + h.u * 0.03, 0], [a + h.u * 0.16, h.y], [a + h.u * 0.06, h.y]], 'rgba(200,245,255,.13)'); }
      [[0.3, 0.45, '#fbbf24'], [1.2, 0.6, '#fb7185'], [2.3, 0.4, '#a78bfa'], [3.4, 0.55, '#fbbf24'], [4.5, 0.42, '#fb7185'], [5.6, 0.62, '#a78bfa']].forEach(function (f, n) {
        var x = h.at(f[0] + Math.sin(h.time * 0.12 + n) * 0.5); if (x != null) fish(h.c, x, h.y * f[1], h.u * 0.018, f[2], Math.cos(h.time * 0.12 + n) > 0 ? 1 : -1);
      });
    },
    overlay: function (c, w, h, time) {   // the blue of the water and a few rising bubbles
      c.fillStyle = 'rgba(10,90,160,.12)'; c.fillRect(0, 0, w, h); c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 1.5;
      for (var i = 0; i < 12; i++) { var p = (time * (0.05 + (i % 4) * 0.013) + i * 0.137) % 1, r = 3 + (i % 4) * 2; c.beginPath(); c.arc(((i * 97) % 100) / 100 * w + Math.sin(time + i) * 8, h * (1.05 - p * 1.1), r, 0, 7); c.stroke(); }
    },
    draw: {
      ship: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w; d.shadow(w * 0.55, d.dp * 0.6);
        line(c, [[x + w * 0.05, f - u * 1.6], [x + w * 0.12, f - u * 4.3]], '#6b4423', u * 0.22); line(c, [[x - w * 0.12, f - u * 3.2], [x + w * 0.32, f - u * 3.5]], '#6b4423', u * 0.13); poly(c, [[x - w * 0.1, f - u * 3.15], [x + w * 0.3, f - u * 3.4], [x + w * 0.26, f - u * 2.1], [x + w * 0.12, f - u * 2.5], [x - w * 0.04, f - u * 1.95]], 'rgba(226,240,235,.85)');
        poly(c, [[x - w * 0.52, f - u * 1.9], [x + w * 0.52, f - u * 2.2], [x + w * 0.42, f], [x - w * 0.36, f]], '#8a5a2f'); poly(c, [[x - w * 0.52, f - u * 1.9], [x + w * 0.52, f - u * 2.2], [x + w * 0.5, f - u * 1.85], [x - w * 0.5, f - u * 1.55]], '#b07a45');
        [0.5, 1.0].forEach(function (p) { line(c, [[x - w * 0.42, f - u * p], [x + w * 0.46, f - u * (p + 0.15)]], '#6b4423', Math.max(1, u * 0.06)); });
        [-0.25, 0.02, 0.28].forEach(function (p) { blob(c, x + p * w, f - u * 1.15, u * 0.24, u * 0.24, '#e0b66f'); blob(c, x + p * w, f - u * 1.15, u * 0.17, u * 0.17, '#12384a'); }); blob(c, x - w * 0.3, f - u * 0.2, u * 0.55, u * 0.3, '#3d8f5f');
      },
      sub: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w; d.shadow(w * 0.55, d.dp * 0.6);
        round(c, x - u * 0.7, f - u * 3.0, u * 1.4, u * 1.2, u * 0.25, '#f59e0b'); line(c, [[x + u * 0.2, f - u * 3], [x + u * 0.2, f - u * 3.75], [x + u * 0.6, f - u * 3.75]], '#b45309', u * 0.16);
        var t = Math.sin(d.time * 5) * u * 0.6; line(c, [[x - w * 0.52, f - u * 1.25 - t], [x - w * 0.52, f - u * 1.25 + t]], '#b45309', u * 0.2);
        round(c, x - w / 2, f - u * 2.3, w, u * 2.2, u * 1.1, '#fbbf24'); round(c, x - w / 2 + u * 0.2, f - u * 0.85, w - u * 0.4, u * 0.7, u * 0.35, '#e29a0c');
        [-0.22, 0.04, 0.3].forEach(function (p) { blob(c, x + p * w, f - u * 1.35, u * 0.4, u * 0.4, '#b45309'); blob(c, x + p * w, f - u * 1.35, u * 0.29, u * 0.29, '#a5f3fc'); blob(c, x + p * w - u * 0.09, f - u * 1.45, u * 0.09, u * 0.09, '#fff'); });
      },
      castle: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w; d.shadow(w * 0.58, d.dp * 0.6); box(c, x, f, w * 0.8, d.dp * 0.4, u * 1.7, '#e7c98b', '#f5e0b3');
        [-1, 1].forEach(function (s) { var tx = x + s * w * 0.4; c.fillStyle = '#dcb974'; c.fillRect(tx - u * 0.55, f - u * 2.7, u * 1.1, u * 2.7); c.fillStyle = '#c9a35c'; c.fillRect(tx + u * 0.2, f - u * 2.7, u * 0.35, u * 2.7); poly(c, [[tx - u * 0.75, f - u * 2.65], [tx, f - u * 3.8], [tx + u * 0.75, f - u * 2.65]], '#e879a6'); round(c, tx - u * 0.2, f - u * 2.1, u * 0.4, u * 0.6, u * 0.2, '#12384a'); });
        for (var i = -2; i <= 2; i++) { c.fillStyle = '#f5e0b3'; c.fillRect(x + i * u * 0.5 - u * 0.15, f - u * 2 - d.dp * 0.4, u * 0.3, u * 0.34); } round(c, x - u * 0.5, f - u * 1.2, u, u * 1.4, u * 0.45, '#12384a'); c.fillStyle = '#4fa9b8'; c.fillRect(x - u * 0.6, f, u * 1.2, u * 0.22);
      },
      arch: function (d) {
        var c = d.c, u = d.u, x = d.x, y = d.y, s = d.w / 2; d.shadow(s * 1.1, d.v * 0.5); line(c, [[x - s, y], [x - s * 0.98, y - u * 1.5], [x - s * 0.6, y - u * 2.6], [x, y - u * 3], [x + s * 0.6, y - u * 2.6], [x + s * 0.98, y - u * 1.5], [x + s, y]], '#c2557a', u * 0.75); line(c, [[x - s * 1.02, y - u * 0.2], [x - s, y - u * 1.6], [x - s * 0.6, y - u * 2.72], [x, y - u * 3.12]], '#e27ba0', u * 0.2);
        [[-0.95, 1.1, '#fde68a'], [-0.5, 2.8, '#fb923c'], [0.15, 3.2, '#fde68a'], [0.75, 2.4, '#fb923c'], [1, 0.8, '#fde68a']].forEach(function (p) { blob(c, x + p[0] * s, y - u * p[1], u * 0.2, u * 0.2, p[2]); });
      },
      chest: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w; d.shadow(w * 0.6, d.dp * 0.7); blob(c, x, f - u * 0.95 - d.dp * 0.3, w * 0.4, u * 0.35, '#facc15'); [-0.25, 0, 0.22].forEach(function (p, i) { blob(c, x + p * w, f - u * 1.15 - d.dp * 0.3, u * 0.15, u * 0.13, ['#fde68a', '#f87171', '#fde68a'][i]); });
        poly(c, [[x - w / 2, f - u * 1.3 - d.dp * 0.5], [x - w * 0.42, f - u * 1.95 - d.dp * 0.5], [x + w * 0.42, f - u * 1.95 - d.dp * 0.5], [x + w / 2, f - u * 1.3 - d.dp * 0.5]], '#7c4a1e'); box(c, x, f, w, 0, u * 0.9, '#9a5f2a', '#9a5f2a'); c.fillStyle = '#e0b040'; [-0.42, 0.34].forEach(function (p) { c.fillRect(x + p * w, f - u * 0.9, w * 0.08, u * 0.9); }); c.fillRect(x - u * 0.15, f - u * 0.75, u * 0.3, u * 0.35);
      },
      coral: function (d) {
        var c = d.c, u = d.u, x = d.x, y = d.y, p = [['#fb7185', '#e11d48'], ['#fb923c', '#ea580c'], ['#c084fc', '#9333ea']][pick(d.o, 3)]; d.shadow(u * 1.2, d.v * 0.7);
        [[-1.0, 1.9], [1.0, 2.1]].forEach(function (b) { line(c, [[x, y - u * 0.6], [x + b[0] * u * 0.8, y - u * 1.2], [x + b[0] * u, y - u * b[1]]], p[1], u * 0.38); blob(c, x + b[0] * u, y - u * b[1], u * 0.28, u * 0.28, p[0]); });
        line(c, [[x, y], [x - u * 0.05, y - u * 2.9]], p[0], u * 0.62); [[-0.55, 2.7, 1.7], [0.5, 3.1, 2.0]].forEach(function (b) { line(c, [[x, y - u * b[2]], [x + b[0] * u, y - u * b[1]]], p[0], u * 0.34); blob(c, x + b[0] * u, y - u * b[1], u * 0.24, u * 0.24, '#fff3'); }); blob(c, x - u * 0.05, y - u * 2.95, u * 0.36, u * 0.36, p[0]);
        [[0, 0.8], [-0.12, 1.5], [0.1, 2.2]].forEach(function (b) { blob(c, x + b[0] * u, y - u * b[1], u * 0.09, u * 0.09, '#fff8'); });
      },
      kelp: function (d) {
        var c = d.c, u = d.u, x = d.x, y = d.y, r = d.o.r * u, i; blob(c, x, y + d.v * 0.3, r * 1.05, d.o.r * d.v * 0.8, 'rgba(5,50,70,.35)');
        for (i = 0; i < 9; i++) { var p = (i - 4) / 4, h = r * (1.7 - Math.abs(p) * 0.6), s = Math.sin(d.time * 1.6 + i * 0.8 + d.o.x) * u * 0.18; c.strokeStyle = ['#166a43', '#22915c', '#1c7d4f'][i % 3]; c.lineWidth = u * 0.36; c.lineCap = 'round'; c.beginPath(); c.moveTo(x + p * r * 0.95, y + u * 0.25); c.bezierCurveTo(x + p * r + s, y - h * 0.35, x + p * r - s, y - h * 0.65, x + p * r * 1.05 + s, y - h); c.stroke(); }
      },
      shell: function (d) { var c = d.c, r = d.o.r * d.u, x = d.x, y = d.y; d.shadow(r * 1.3, d.o.r * d.v); c.fillStyle = '#fbcfe8'; c.beginPath(); c.ellipse(x, y, r * 1.15, r * 1.35, 0, Math.PI, 0); c.fill(); blob(c, x, y, r * 1.15, r * 0.35, '#f9a8d4'); for (var i = -2; i <= 2; i++) line(c, [[x, y + r * 0.2], [x + i * r * 0.42, y - r * (1.2 - Math.abs(i) * 0.22)]], '#ec4899', Math.max(1, d.u * 0.05)); }
    }
  };
  function fish(c, x, y, r, color, dir) { poly(c, [[x - dir * r * 1.2, y], [x - dir * r * 2.4, y - r], [x - dir * r * 2.4, y + r]], color); blob(c, x, y, r * 1.5, r, color); blob(c, x + dir * r * 0.8, y - r * 0.2, r * 0.2, r * 0.2, '#0f172a'); }

  // ---------- city ----------
  var TOWER = { k: 'tower', w: 4.8, d: 3.4, solid: 'rect', los: true }, SHOP = { k: 'shop', w: 5.4, d: 3, solid: 'rect', los: true }, CAR = { k: 'car', w: 3.6, d: 1.7, solid: 'rect', los: true }, BUS = { k: 'bus', w: 6, d: 2, solid: 'rect', los: true };
  var LIGHT = { k: 'light', r: 0.35, solid: 'circle' }, STREETTREE = { k: 'streettree', r: 0.6, solid: 'circle', los: true }, HEDGE = { k: 'hedge', r: 1.35, hide: true }, HYDRANT = { k: 'hydrant', r: 0.45, solid: 'circle' };
  var city = {
    id: 'city', name: 'City', icon: '🚗', hidden: '🌿 hidden', floor: '#b9bec8', mini: 'rgba(35,42,55,.66)', out: '#8f96a3', sky: ['#6db7ee', '#e8f1f8'],
    fence: { post: '#e5e7eb', dark: '#9ca3af', rail: '#ef4444', edge: '#6b7280' },
    objects: [
      thing(TOWER, 12, 9), thing(SHOP, 42.5, 27), thing(SHOP, 27, 21), thing(CAR, 27, 4), thing(TOWER, 45, 10), thing(TOWER, 10, 27),
      { k: 'fountain', x: 27, y: 28.5, w: 8, d: 3.6, slow: true }, thing(CAR, 36.5, 23.5), thing(CAR, 20, 32), thing(BUS, 37, 32), thing(CAR, 18, 4), thing(CAR, 38, 4),
      { k: 'fence', x: 40, y: 17.5, w: 0.4, d: 6, solid: 'rect', los: true }, { k: 'fence', x: 6.5, y: 20.5, w: 6, d: 0.4, solid: 'rect', los: true }
    ].concat(
      many(STREETTREE, [[5, 8.8], [4.5, 15], [19, 19], [34, 17.5], [50.5, 8.8], [51, 18], [16.5, 27], [34, 8.8], [15.5, 15], [33, 12.5], [20.5, 8.8], [46, 20]]),
      many(LIGHT, [[24, 7], [30, 7], [24, 34.5], [31, 34.5]]),
      many(HEDGE, [[9, 14.5], [19, 24], [14, 22.5], [33, 26.5], [47, 15.5], [7, 12], [39, 8.5], [21, 12], [31, 15], [51.5, 27], [3.5, 24.5], [37, 20], [12, 18], [50, 22.5], [4, 28]]),
      many(HYDRANT, [[4, 12], [41.5, 22], [22.5, 25.5], [39, 12]])),
    extras: [[TOWER, 1.1, 6], [SHOP, 1.1, 6.5], [BUS, 0.8, 5.5], [CAR, 4, 4], [LIGHT, 2, 2.2], [STREETTREE, 10, 2.6], [HEDGE, 15, 2.6], [HYDRANT, 4, 2.2]],
    // The streets stay clear: nothing that is added when the map grows may stand on one, or just below one where its picture would
    // reach up over it. Cars and buses may, but not across the street that runs up and down. (S = map size; streets as in paint.)
    keepOff: function (o, x, y, S) {
      var half = 2.6, wide = (o.w ? o.w / 2 : Math.max(o.r, 1.2)) + 0.2, deep = o.d ? o.d / 2 : o.r, tall = { tower: 4.5, shop: 2.5, streettree: 4.3, light: 3, hedge: 1.9 }[o.k] || 1;
      if (Math.abs(x - 27 * S) < half + wide && y - deep < 17 * S + tall && y + deep > 4 * S) return true;
      return o.k !== 'car' && o.k !== 'bus' && [4, 32].some(function (r) { return y + deep > r * S - half && y - Math.min(deep, tall) < r * S + half + Math.max(0, tall - deep); });
    },
    paint: function (g) {   // sidewalks, two wide streets and a cross street with lines and crosswalks
      var s = g.S, i, x0 = 1, x1 = g.W - 1, road = '#565c68', curb = '#8b919c';
      for (i = 0; i < g.W; i += 3) g.rect(i, 0, i + 0.06, g.H, 'rgba(90,98,112,.28)'); for (i = 0; i < g.H; i += 3) g.rect(0, i, g.W, i + 0.06, 'rgba(90,98,112,.28)');
      [4, 32].forEach(function (y) { g.rect(x0, y * s - 2.6, x1, y * s + 2.6, curb); }); g.rect(27 * s - 2.6, 4 * s, 27 * s + 2.6, 17 * s, curb);
      [4, 32].forEach(function (y) { g.rect(x0, y * s - 2.3, x1, y * s + 2.3, road); }); g.rect(27 * s - 2.3, 4 * s, 27 * s + 2.3, 17 * s, road);
      [4, 32].forEach(function (y) { for (i = 2; i < g.W - 3; i += 3) g.rect(i, y * s - 0.09, i + 1.5, y * s + 0.09, '#fde047'); }); for (i = 4 * s + 3; i < 17 * s - 2; i += 3) g.rect(27 * s - 0.09, i, 27 * s + 0.09, i + 1.5, '#fde047');
      for (i = 0; i < 6; i++) { g.rect(27 * s - 2 + i * 0.75, 4 * s + 2.7, 27 * s - 1.6 + i * 0.75, 4 * s + 4.3, '#f8fafc'); [16, 38].forEach(function (cx) { g.rect(cx * s, 32 * s - 2 + i * 0.75, cx * s + 1.7, 32 * s - 1.6 + i * 0.75, '#f8fafc'); }); }
      g.slow(function (o) { g.disc(o.x, o.y, o.w / 2 + 0.5, o.d / 2 + 0.5, '#e5e7eb'); g.disc(o.x, o.y, o.w / 2, o.d / 2, '#4cb3e0'); g.disc(o.x, o.y, o.w * 0.3, o.d * 0.3, '#8fd6f2'); g.disc(o.x, o.y, o.w * 0.12, o.d * 0.13, '#e0f5fd'); });
    },
    horizon: function (h) {
      var rnd = seeded(37); for (var i = 0; i < 46; i++) {
        var a = i / 46 * Math.PI * 2, hh = h.u * (0.05 + rnd() * 0.13), w = h.u * (0.06 + rnd() * 0.05), x = h.at(a), col = ['#8fa3b8', '#7d92a9', '#a3b4c6'][i % 3]; if (x == null) continue;
        h.c.fillStyle = col; h.c.fillRect(x - w / 2, h.y - hh, w, hh + 2); h.c.fillStyle = 'rgba(255,245,190,.65)'; for (var r = 0; r < 4; r++) for (var q = 0; q < 3; q++) if (rnd() > 0.45 && (r + 1) * h.u * 0.026 < hh) h.c.fillRect(x - w * 0.34 + q * w * 0.27, h.y - hh + (r + 0.4) * h.u * 0.026, w * 0.13, h.u * 0.012);
      }
    },
    draw: {
      tower: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w, h = u * 4.4, p = [['#c97b5a', '#e0a184'], ['#7c93b2', '#a7b9d0'], ['#b9a27c', '#d8c6a4']][pick(d.o, 3)]; d.shadow(w * 0.6, d.dp * 0.6); box(c, x, f, w, d.dp * 0.5, h, p[0], p[1]); c.fillStyle = 'rgba(0,0,0,.14)'; c.fillRect(x - w / 2, f - h, w, u * 0.2);
        for (var r = 0; r < 3; r++) for (var q = 0; q < 4; q++) { c.fillStyle = (r * 3 + q * 5 + pick(d.o, 4)) % 4 ? '#cfeafb' : '#fde68a'; c.fillRect(x - w * 0.42 + q * w * 0.225, f - h + u * (0.5 + r * 0.9), w * 0.14, u * 0.55); }
        c.fillStyle = '#4b3425'; c.fillRect(x - u * 0.45, f - u * 1.15, u * 0.9, u * 1.15); c.fillStyle = '#15803d'; c.fillRect(x - u * 0.8, f - u * 1.4, u * 1.6, u * 0.28);
      },
      shop: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w, h = u * 2.5, p = [['#f4d9a8', '#ef4444'], ['#cfe6d2', '#16a34a'], ['#d6dcf5', '#2563eb']][pick(d.o, 3)], i; d.shadow(w * 0.6, d.dp * 0.6); box(c, x, f, w, d.dp * 0.6, h, p[0], '#9ca3af');
        c.fillStyle = '#bfe6f7'; c.fillRect(x - w * 0.43, f - u * 1.35, w * 0.5, u * 0.95); c.fillStyle = '#6b4423'; c.fillRect(x + w * 0.18, f - u * 1.45, u * 0.9, u * 1.45); c.fillStyle = '#fde68a'; c.fillRect(x + w * 0.18 + u * 0.15, f - u * 1.3, u * 0.6, u * 0.6);
        for (i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#ffffff' : p[1]; var ax = x - w / 2 + i * w / 8; poly(c, [[ax, f - u * 1.95], [ax + w / 8, f - u * 1.95], [ax + w / 8, f - u * 1.45], [ax, f - u * 1.45]], c.fillStyle); } round(c, x - w * 0.3, f - h + u * 0.07, w * 0.6, u * 0.42, u * 0.08, p[1]); [-0.2, -0.07, 0.06, 0.19].forEach(function (q) { c.fillStyle = '#fff'; c.fillRect(x + q * w - u * 0.14, f - h + u * 0.2, u * 0.3, u * 0.15); });
      },
      car: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w, col = [['#ef4444', '#b91c1c'], ['#3b82f6', '#1d4ed8'], ['#facc15', '#ca8a04'], ['#22c55e', '#15803d'], ['#f8fafc', '#cbd5e1']][pick(d.o, 5)]; d.shadow(w * 0.54, d.dp * 0.7);
        poly(c, [[x - w * 0.3, f - u * 0.95], [x - w * 0.2, f - u * 1.65], [x + w * 0.16, f - u * 1.65], [x + w * 0.31, f - u * 0.95]], col[1]); poly(c, [[x - w * 0.25, f - u * 1], [x - w * 0.17, f - u * 1.54], [x - w * 0.03, f - u * 1.54], [x - w * 0.03, f - u * 1]], '#cdeefb'); poly(c, [[x + w * 0.01, f - u * 1], [x + w * 0.01, f - u * 1.54], [x + w * 0.14, f - u * 1.54], [x + w * 0.25, f - u * 1]], '#cdeefb');
        round(c, x - w / 2, f - u * 1.05, w, u * 0.75, u * 0.25, col[0]); c.fillStyle = col[1]; c.fillRect(x - w * 0.47, f - u * 0.52, w * 0.94, u * 0.16); blob(c, x + w * 0.47, f - u * 0.75, u * 0.11, u * 0.13, '#fef9c3'); blob(c, x - w * 0.47, f - u * 0.75, u * 0.09, u * 0.13, '#7f1d1d');
        [-0.29, 0.29].forEach(function (p) { blob(c, x + p * w, f - u * 0.28, u * 0.34, u * 0.34, '#1f2937'); blob(c, x + p * w, f - u * 0.28, u * 0.17, u * 0.17, '#d1d5db'); });
      },
      bus: function (d) {
        var c = d.c, u = d.u, x = d.x, f = d.f, w = d.w; d.shadow(w * 0.53, d.dp * 0.7); box(c, x, f - u * 0.3, w, d.dp * 0.4, u * 2, '#f5b301', '#fbd04d'); c.fillStyle = '#1f2937'; c.fillRect(x - w / 2, f - u * 0.95, w, u * 0.1); c.fillRect(x - w / 2, f - u * 0.7, w, u * 0.07);
        for (var i = 0; i < 6; i++) { c.fillStyle = '#cdeefb'; c.fillRect(x - w * 0.46 + i * w * 0.135, f - u * 2.05, w * 0.105, u * 0.75); } c.fillStyle = '#8fcbe6'; c.fillRect(x + w * 0.37, f - u * 2.05, w * 0.1, u * 1.65); blob(c, x + w * 0.485, f - u * 0.6, u * 0.12, u * 0.14, '#fef9c3');
        [-0.3, 0.26].forEach(function (p) { blob(c, x + p * w, f - u * 0.32, u * 0.42, u * 0.42, '#1f2937'); blob(c, x + p * w, f - u * 0.32, u * 0.2, u * 0.2, '#d1d5db'); });
      },
      light: function (d) {
        var c = d.c, u = d.u, x = d.x, y = d.y, on = Math.floor(d.time / 3 + d.o.x) % 3; d.shadow(u * 0.5, d.v * 0.3); c.fillStyle = '#374151'; c.fillRect(x - u * 0.09, y - u * 2.3, u * 0.18, u * 2.3); blob(c, x, y, u * 0.28, u * 0.14, '#374151'); round(c, x - u * 0.32, y - u * 3.6, u * 0.64, u * 1.5, u * 0.14, '#1f2937');
        [['#ef4444', '#5b1a1a'], ['#facc15', '#5a4a10'], ['#22c55e', '#12451f']].forEach(function (p, i) { blob(c, x, y - u * (3.33 - i * 0.45), u * 0.18, u * 0.18, i === on ? p[0] : p[1]); });
      },
      streettree: function (d) { var c = d.c, u = d.u, x = d.x, y = d.y; d.shadow(u * 1.2, d.v * 0.7); box(c, x, y + u * 0.2, u * 1.1, u * 0.3, u * 0.35, '#9ca3af', '#6b4a2b'); c.fillStyle = '#7c5230'; c.fillRect(x - u * 0.14, y - u * 1.6, u * 0.28, u * 1.4); blob(c, x, y - u * 2.4, u * 1.15, u * 1.1, '#3b9a4a'); blob(c, x - u * 0.3, y - u * 2.7, u * 0.7, u * 0.62, '#57b765'); },
      hedge: function (d) {
        var c = d.c, u = d.u, x = d.x, y = d.y, r = d.o.r * u; blob(c, x, y + d.v * 0.35, r * 1.08, d.o.r * d.v * 0.75, 'rgba(30,35,45,.28)'); round(c, x - r, y - r * 0.75, r * 2, r * 1.15, u * 0.3, '#2f7d3c'); round(c, x - r, y - r * 0.95, r * 2, r * 0.6, u * 0.3, '#46a155'); [[-0.6, 0.65, '#fbcfe8'], [-0.1, 0.8, '#fde68a'], [0.45, 0.6, '#fbcfe8'], [0.75, 0.85, '#fde68a'], [-0.35, 0.25, '#fde68a'], [0.3, 0.2, '#fbcfe8']].forEach(function (p) { blob(c, x + p[0] * r, y - p[1] * r, u * 0.1, u * 0.1, p[2]); });
      },
      hydrant: function (d) { var c = d.c, u = d.u, x = d.x, y = d.y; d.shadow(u * 0.5, d.v * 0.35); round(c, x - u * 0.28, y - u * 0.95, u * 0.56, u * 1, u * 0.1, '#dc2626'); blob(c, x, y - u * 0.95, u * 0.3, u * 0.24, '#ef4444'); c.fillStyle = '#991b1b'; c.fillRect(x - u * 0.38, y - u * 0.05, u * 0.76, u * 0.14); blob(c, x - u * 0.34, y - u * 0.6, u * 0.12, u * 0.13, '#fbbf24'); blob(c, x + u * 0.34, y - u * 0.6, u * 0.12, u * 0.13, '#fbbf24'); }
    }
  };

  var LIST = [playground, space, desert, underwater, city], BY_ID = {};
  LIST.forEach(function (w) { BY_ID[w.id] = w; });
  var api = {
    DEFAULT: DEFAULT, list: LIST, thing: thing, seeded: seeded,
    has: function (id) { return Object.prototype.hasOwnProperty.call(BY_ID, id); },
    // An unknown or missing world (a game started by a page from before the worlds) is the playground.
    get: function (id) { return api.has(id) ? BY_ID[id] : playground; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.B3PlaygroundWorlds = api;
})(typeof window !== 'undefined' ? window : null);
