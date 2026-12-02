'use strict';
// Dreidel physics: a small, real simulation of a spinning top on a table. Pure functions, no clock, no database.
// One file, two homes (like dreidel-engine.js): the Cloud Function settles rounds with it, and the browser loads it to show each
// dreidel's bars, to steer live in Gelt Grab and to time Letter Hunt.
//
// What is simulated (SI units, 1 table unit = 0.5 m):
//   * Spin: the hand gives the dreidel a spin ω0. It slows down by tip friction (torque (2/3)·μ·m·g·r_tip on a flat tip, so the spin
//     rate falls by (4/3)·μ·g·r_tip/R²) and by air drag (α = k·R³·ω²/m). Wobble makes it lose spin faster.
//   * Standing up: a top stays upright only while it spins faster than the gyroscopic limit ω_c = 2·sqrt(m·g·h·I₁)/I₃
//     (I₃ about the axis, I₁ across it, h = height of the centre of mass above the tip). Below ω_c it falls over.
//   * Wobble and walking: an off-centre dreidel (imbalance e) wobbles and drifts sideways, more as it slows towards ω_c; the drift
//     turns at the precession rate m·g·h/(I₃·ω).
//   * Sliding: the felt of the table drags harder on a heavy dreidel (it presses deeper) and on a wide tip (more felt under it).
//   * The hand: a boy can give only so much push (impulse) and so much twist (angular impulse), so a heavy or big dreidel
//     leaves slower and spins up less than a small one.
//   * Collisions: momentum is shared by mass, so a heavy dreidel sends a light one flying and keeps going; every hit also drains
//     some spin (Δω = 2·μ_c·j/(m·R): a small light dreidel loses more).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FTT_DREIDEL_PHYSICS = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const G = 9.81;
  const UNIT = 0.5;                      // metres per table unit
  const TAU = Math.PI * 2;
  const P = Object.freeze({
    muSlide: 0.11, massExp: 0.35, tipExp: 0.3,       // sliding friction on felt: μ = μ0·(m/30 g)^0.35·(r_tip/1.5 mm)^0.3
    muSpin: 0.6,                                    // friction of the tip turning on the table
    airK: 0.8,                                      // air drag on the spin: α = airK·R³·ω²/m
    comRatio: 1.6,                                   // h = 1.6·R
    handImpulse: 0.12,                               // N·s a boy can push with
    handTwist: 4.5e-3,                               // N·m·s he can twist with
    vMax: 1.9, wCap: 900,                            // the fastest a throw can be (m/s) and the fastest a hand can spin anything (rad/s)
    wander: 0.7, wobble0: 0.12,                      // sideways walking and wobble caused by imbalance
    restitution: 0.7, hitDrain: 0.35,                // collisions
    refMass: 0.03, refTip: 0.0015,
  });

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const clamp01 = v => clamp(v, 0, 1);
  const r2 = v => Math.round(v * 100) / 100;
  const r3 = v => Math.round(v * 1000) / 1000;

  // A dreidel is { m kg, R m (half-width of the body), rt m (tip radius), e m (how far its centre of mass is off the axis) }.
  const bodyCache = new WeakMap();
  function body(d) {
    if (bodyCache.has(d)) return bodyCache.get(d);
    const m = d.m, R = d.R, h = P.comRatio * R;
    const I3 = 0.5 * m * R * R, I1 = m * (R * R / 4 + h * h / 3);
    const b = {
      m, R, rt: d.rt, e: d.e, h, I3, I1,
      wCrit: 2 * Math.sqrt(m * G * h * I1) / I3,
      mu: P.muSlide * Math.pow(m / P.refMass, P.massExp) * Math.pow(d.rt / P.refTip, P.tipExp),
      aTip: (4 / 3) * P.muSpin * G * d.rt / (R * R),
      kAir: P.airK * R * R * R / m,
      rc: 0.035 + 0.6 * R,                           // collision radius
    };
    bodyCache.set(d, b);
    return b;
  }

  // What the boy's push (bar level `power`, steadiness `steady`) gives this dreidel. `vScale` scales the speed for the arena.
  function launch(d, input, vScale) {
    const b = body(d), p = clamp01(input.power), st = clamp01(input.steady);
    const v0 = Math.min((vScale || 1) * P.vMax * (0.12 + 0.88 * p), P.handImpulse / b.m);
    // The twist the hand gives is the same for every dreidel (angular impulse H), so a small dreidel (little rotational inertia I3) spins up much
    // faster than a big one; no hand can spin anything faster than wCap, so the gain flattens out.
    const H = P.handTwist * (0.25 + 0.75 * p * (0.7 + 0.3 * st));
    const w0 = P.wCap * (1 - Math.exp(-H / (b.I3 * P.wCap)));
    return { v0, w0 };
  }
  // Wobble angle (0 = none, 1 = about to fall) when the dreidel spins at w.
  const wobbleAt = (b, w) => clamp(P.wobble0 * (b.e / 0.001) * Math.pow(b.wCrit / Math.max(w, 1), 2), 0, 1.1);
  // One small step of the spin. Returns the new spin rate.
  function spinStep(b, w, dt) {
    const th = wobbleAt(b, w);
    return w - (b.aTip + b.kAir * w * w) * (1 + 6 * th * th) * dt;
  }
  // How long it spins upright (until it drops below the gyroscopic limit) and how much it wobbles on the way.
  function spinTime(d, w0) {
    const b = body(d); let w = w0, t = 0, wob = 0;
    while (w > b.wCrit && t < 40) { w = spinStep(b, w, 0.02); t += 0.02; wob = Math.max(wob, wobbleAt(b, w)); }
    return { T: t, wobble: r3(Math.min(1, wob)) };
  }

  // The body drifts as it wobbles: a sideways acceleration that turns at the precession rate.
  function drift(b, w, phi) {
    const mag = P.wander * (b.e / b.h) * G * Math.min(4, Math.pow(b.wCrit / Math.max(w, 1), 2));
    return { ax: Math.cos(phi) * mag, ay: Math.sin(phi) * mag, dphi: clamp(b.m * G * b.h / (b.I3 * Math.max(w, 1)), 0, 60) };
  }
  // How far off line a throw can go: the tip rolls over the felt fibres and the imbalance shakes it (radians, 1 sigma).
  const headingError = (b, steady) => (0.02 * Math.sqrt(b.rt / P.refTip) + 0.02 * Math.pow(b.e / 0.0006, 0.7)) * (1 + 1.5 * (1 - clamp01(steady)));

  // A dreidel on the table, ready to be stepped. opts: { vScale, start:{x,y} (table units), heading (rad from +y, before the throw's own error),
  // roll:[r1,r2,r3] in 0..1 (the random part of the throw, always drawn by the caller) }. Positions are in metres.
  function makeBody(d, input, opts) {
    const b = body(d), L = launch(d, input, opts.vScale), roll = opts.roll || [0.5, 0.5, 0.5];
    const heading = opts.heading + (roll[0] + roll[1] + roll[2] - 1.5) * 2 * headingError(b, input.steady);
    return { d, b, m: b.m, x: opts.start.x * UNIT, y: opts.start.y * UNIT, vx: Math.sin(heading) * L.v0, vy: Math.cos(heading) * L.v0,
      w: L.w0, w0: L.w0, v0: L.v0, t: 0, phi: roll[2] * TAU, heading, wob: 0, spinEnd: -1, slideStop: -1, spinEndPos: null, slideStopPos: null };
  }
  // One small step: the spin slows down, the table drags, the imbalance makes it walk. extra: { pull (1/s², towards the centre), drag (1/s) } for a bowl.
  function stepBody(s, dt, surface, extra) {
    const b = s.b, speed = Math.hypot(s.vx, s.vy), fallen = s.w <= b.wCrit;
    if (!fallen) { s.w = spinStep(b, s.w, dt); s.wob = Math.max(s.wob, wobbleAt(b, s.w)); }
    if (s.spinEnd < 0 && s.w <= b.wCrit) { s.spinEnd = s.t; s.spinEndPos = { x: s.x / UNIT, y: s.y / UNIT }; }
    if (speed > 0) {
      const a = (surface || 1) * b.mu * G * (fallen ? 4 : 1) * dt, k = Math.max(0, speed - a) / speed;
      s.vx *= k; s.vy *= k;
      if (k === 0 && s.slideStop < 0) { s.slideStop = s.t; s.slideStopPos = { x: s.x / UNIT, y: s.y / UNIT }; }
    }
    if (!fallen) { const dr = drift(b, s.w, s.phi); s.vx += dr.ax * dt; s.vy += dr.ay * dt; s.phi += dr.dphi * dt; }
    if (extra) {
      if (extra.pull) { s.vx -= extra.pull * s.x * dt; s.vy -= extra.pull * s.y * dt; }
      if (extra.drag) { const k = Math.max(0, 1 - extra.drag * dt); s.vx *= k; s.vy *= k; }
    }
    s.x += s.vx * dt; s.y += s.vy * dt; s.t += dt;
  }

  // A free throw over a flat table. opts as for makeBody, plus { surface, maxT, dt, pathEvery, stopAt(x, y) (table units) }.
  // Returns where it ended up, when it stopped sliding / spinning (and where), and the path.
  function shot(d, input, opts) {
    const s = makeBody(d, input, opts), dt = opts.dt || 0.01, maxT = opts.maxT || 12, every = opts.pathEvery || 0.1;
    const path = [r3(s.x / UNIT), r3(s.y / UNIT)];
    let nextPath = every;
    while (s.t < maxT) {
      stepBody(s, dt, opts.surface);
      if (s.t >= nextPath) { path.push(r3(s.x / UNIT), r3(s.y / UNIT)); nextPath += every; }
      if (opts.stopAt && opts.stopAt(s.x / UNIT, s.y / UNIT)) break;
      if (Math.hypot(s.vx, s.vy) < 0.004 && (s.slideStop >= 0 || s.w <= s.b.wCrit)) { if (s.slideStop < 0) { s.slideStop = s.t; s.slideStopPos = { x: s.x / UNIT, y: s.y / UNIT }; } break; }
    }
    path.push(r3(s.x / UNIT), r3(s.y / UNIT));
    return { x: s.x / UNIT, y: s.y / UNIT, t: s.t, slideStop: s.slideStop < 0 ? s.t : s.slideStop, spinEnd: s.spinEnd < 0 ? s.t : s.spinEnd, fell: s.spinEnd >= 0,
      slideStopPos: s.slideStopPos, spinEndPos: s.spinEndPos, v0: s.v0, w0: s.w0, wobble: r3(Math.min(1, s.wob)), path, heading: s.heading };
  }

  // Elastic-ish collision between two moving discs a and b ({x,y,vx,vy,m} in metres). Returns the impulse j (kg·m/s) or 0.
  function collide(a, b2, e) {
    const dx = b2.x - a.x, dy = b2.y - a.y, dist = Math.hypot(dx, dy);
    if (!dist) return 0;
    const nx = dx / dist, ny = dy / dist, rel = (a.vx - b2.vx) * nx + (a.vy - b2.vy) * ny;
    if (rel <= 0) return 0;
    const j = (1 + e) * rel / (1 / a.m + 1 / b2.m);
    a.vx -= j / a.m * nx; a.vy -= j / a.m * ny; b2.vx += j / b2.m * nx; b2.vy += j / b2.m * ny;
    return j;
  }

  return { G, UNIT, TAU, P, clamp, clamp01, r2, r3, body, launch, wobbleAt, spinStep, spinTime, drift, headingError, makeBody, stepBody, shot, collide };
});
