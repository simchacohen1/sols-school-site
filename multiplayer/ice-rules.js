/* Dreidel on Ice: the rules, as plain functions with no page, no database and no clock in them.
 * The page (ice.js) and the unit tests (tests/dreidel-ice.test.cjs) load this same file.
 *
 * The rink is a circle of radius RINK_R, centre (0, 0). Every boy runs his own dreidel on his own screen and tells the others where it is.
 *  - Charge and release: power p (0.1 .. 1) sets the spin and the slide speed together. A stronger spin lasts longer, but slides faster.
 *  - Spin only ever goes down: a steady loss every second, and a small extra loss for every nudge.
 *  - A nudge pushes the dreidel toward the centre of the rink, and costs a little spin.
 *  - Out: the dreidel crosses the edge ("edge"), or the spin runs out ("stopped").
 *  - Last one spinning on the ice wins.
 */
(function (root) {
  'use strict';
  var RULES = {
    RINK_R: 10,            // radius of the ice
    MAX_PLAYERS: 12,
    MIN_PLAYERS: 2,
    COUNTDOWN_MS: 3500,    // before anybody may charge
    LAUNCH_MS: 9000,       // a boy who has not let go by now is spun automatically
    GONE_GRACE_MS: 8000,   // a boy who never joined the round is counted out this long after the launch deadline
    CHARGE_MS: 1800,       // holding this long gives full power
    MIN_POWER: 0.1,
    AUTO_POWER: 0.25,
    SPIN_BASE: 0.3, SPIN_PER_POWER: 0.7,        // starting spin = 0.3 + 0.7 * power (0..1)
    SPIN_LOSS: 0.05,                            // spin lost every second
    STOP_AT: 0.06,                              // below this the dreidel falls over
    SLIDE_BASE: 1.1, SLIDE_PER_POWER: 4.2,      // starting slide speed (units / second) = 1.1 + 4.2 * power
    FRICTION: 0.16,                             // the ice slows the slide a little (1 / second)
    NUDGE_SPEED: 1.9,                           // each nudge adds this much speed toward the centre
    NUDGE_COST: 0.045,                          // ...and costs this much spin
    NUDGE_GAP_MS: 90,                           // fastest nudge rate
    WOBBLE_BELOW: 0.25                          // below this spin the dreidel starts to wander
  };

  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function powerFor(heldMs) { return clamp(RULES.MIN_POWER + (1 - RULES.MIN_POWER) * (heldMs / RULES.CHARGE_MS), RULES.MIN_POWER, 1); }
  function spinFor(power) { return RULES.SPIN_BASE + RULES.SPIN_PER_POWER * power; }
  function slideFor(power) { return RULES.SLIDE_BASE + RULES.SLIDE_PER_POWER * power; }
  // How long a spin lasts with no nudges, and how far the slide would go on endless ice: used to explain and to test the trade-off.
  function spinSeconds(power) { return (spinFor(power) - RULES.STOP_AT) / RULES.SPIN_LOSS; }
  function slideReach(power) { return slideFor(power) / RULES.FRICTION; }

  // Where boy number `index` of `total` starts (a ring around the middle, so nobody starts on top of anyone).
  function spawn(index, total) {
    var a = (index / Math.max(1, total)) * Math.PI * 2 - Math.PI / 2, r = 1.6 + Math.min(12, total) * 0.28;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  }
  function newSim(index, total) {
    var s = spawn(index, total);
    return { x: s.x, y: s.y, vx: 0, vy: 0, w: 0, launched: false, out: '', power: 0, lastNudge: -1e9, nudges: 0 };
  }
  // Let go: the dreidel spins and starts to slide in `angle`.
  function launch(sim, power, angle) {
    var p = clamp(power, RULES.MIN_POWER, 1);
    sim.launched = true; sim.power = p; sim.w = spinFor(p);
    var v = slideFor(p); sim.vx = Math.cos(angle) * v; sim.vy = Math.sin(angle) * v;
    return sim;
  }
  // One tap while spinning. Returns true when it happened (a dreidel that is out, not yet spinning or nudged a moment ago ignores it).
  function nudge(sim, nowMs) {
    if (!sim.launched || sim.out || sim.w <= RULES.STOP_AT) return false;
    if (nowMs - sim.lastNudge < RULES.NUDGE_GAP_MS) return false;
    var d = Math.hypot(sim.x, sim.y), ux = d > 0.05 ? -sim.x / d : 0, uy = d > 0.05 ? -sim.y / d : 0;
    sim.vx += ux * RULES.NUDGE_SPEED; sim.vy += uy * RULES.NUDGE_SPEED;
    sim.w = Math.max(0, sim.w - RULES.NUDGE_COST);
    sim.lastNudge = nowMs; sim.nudges++;
    return true;
  }
  // Move the dreidel by dt seconds. rnd() is a 0..1 random source (only used for the wobble of a nearly stopped dreidel).
  function step(sim, dt, rnd) {
    if (!sim.launched || sim.out) return sim;
    sim.w = Math.max(0, sim.w - RULES.SPIN_LOSS * dt);
    var k = Math.exp(-RULES.FRICTION * dt); sim.vx *= k; sim.vy *= k;
    if (sim.w < RULES.WOBBLE_BELOW) {
      var wob = (RULES.WOBBLE_BELOW - sim.w) / RULES.WOBBLE_BELOW * 2.2 * dt, r = rnd || Math.random;
      sim.vx += (r() - 0.5) * 2 * wob; sim.vy += (r() - 0.5) * 2 * wob;
    }
    sim.x += sim.vx * dt; sim.y += sim.vy * dt;
    if (Math.hypot(sim.x, sim.y) > RULES.RINK_R) sim.out = 'edge';
    else if (sim.w <= RULES.STOP_AT) sim.out = 'stopped';
    return sim;
  }

  // Who is still in, and has the round been won?
  //  ids:       the boys who were in the round when it started
  //  getPlayer: id -> null, or { present, r, o, ot } (present: still in the room; r: the round he is playing; o: out; ot: when he went out)
  //  A boy who has not joined this round yet (r differs) still counts as on the ice, until the launch deadline plus a grace period.
  function roundStatus(ids, getPlayer, round, nowMs, startedAt) {
    var alive = [], out = [], late = nowMs > startedAt + RULES.LAUNCH_MS + RULES.GONE_GRACE_MS;
    ids.forEach(function (id) {
      var p = getPlayer(id);
      if (!p || !p.present) { out.push({ id: id, ot: p && p.r === round ? (p.ot || 0) : 0, why: 'left' }); return; }
      if (p.r !== round) { if (late) out.push({ id: id, ot: 0, why: 'left' }); else alive.push(id); return; }
      if (p.o) out.push({ id: id, ot: p.ot || 0, why: p.why || 'edge' }); else alive.push(id);
    });
    out.sort(function (a, b) { return b.ot - a.ot || (a.id < b.id ? -1 : 1); });   // the last one out first
    var over = alive.length <= 1;
    var winner = over ? (alive.length ? alive[0] : (out.length ? out[0].id : '')) : '';
    return { over: over, winner: winner, alive: alive, out: out };
  }

  var api = { RULES: RULES, powerFor: powerFor, spinFor: spinFor, slideFor: slideFor, spinSeconds: spinSeconds, slideReach: slideReach,
    spawn: spawn, newSim: newSim, launch: launch, nudge: nudge, step: step, roundStatus: roundStatus };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DreidelIceRules = api;
})(typeof window !== 'undefined' ? window : globalThis);
