'use strict';
// Owner, 23 Dec 2026: Manhunt was unfair (hiders saw every seeker at any distance, through walls, and on the map). Now the same
// sight rule holds for both sides, nobody is on the map, steps are heard, a bush hides only a boy who stands still, and in the
// last 30 seconds hiders flash on the seekers' map. Real-browser proof: e2e-staging/manhunt-fair-sight.spec.ts.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const js = fs.readFileSync(path.join(__dirname, '..', 'multiplayer', 'playground.js'), 'utf8');
function grab(name) {
  const m = new RegExp('function ' + name + '\\(').exec(js); assert.ok(m, name + ' exists');
  let i = js.indexOf('{', m.index), depth = 0, j = i;
  for (; j < js.length; j++) { if (js[j] === '{') depth++; else if (js[j] === '}') { depth--; if (!depth) break; } }
  return js.slice(m.index, j + 1);
}
const consts = /var SIGHT = [^;]*;/.exec(js)[0];
function game(L, others, { walls = [], bushes = [] } = {}) {
  const T = 1e6, P = new Map(others.map(p => [p.id, { r: 1, ...p }]));
  const ctx = vm.createContext({ Math, L: { mode: 'manhunt', phase: 'play', over: false, round: 1, startedAt: T - 100000, roundMs: 180000, ...L }, P, me: { id: 'me' }, YS: 0.78, CLOSE_SIGHT: 1.9, view: '2d', camYaw: 0,
    BUSHES: bushes, SOLIDS: walls, now: () => T, active: () => true, dist: (a, b, c, d) => Math.hypot(a - c, b - d) });
  vm.runInContext(consts, ctx);
  for (const f of ['inRound', 'inBush', 'segCircle', 'segRect', 'sightBlocked', 'stillInBush', 'canSee', 'heardSteps', 'stepAngle', 'hidersFlash']) vm.runInContext(grab(f), ctx);
  return { sees: id => ctx.canSee(P.get(id)), steps: () => ctx.heardSteps(), angle: s => ctx.stepAngle(s), flash: ctx.hidersFlash, T, ctx };
}
const other = { h: 's', s: 'h' };
for (const tm of ['h', 's']) {
  const at = (x, extra) => ({ id: 'a', tm: other[tm], rx: x, ry: 0, v: 0, movedAt: 0, ...extra });
  test((tm === 'h' ? 'a hider' : 'a seeker') + ' does not see the other side far away, behind a wall or still in a bush', () => {
    const range = tm === 's' ? 11 : 9;
    assert.equal(game({ x: 0, y: 0, tm }, [at(range - 0.5)]).sees('a'), true);
    assert.equal(game({ x: 0, y: 0, tm }, [at(range + 0.5)]).sees('a'), false);
    assert.equal(game({ x: 0, y: 0, tm }, [at(6)], { walls: [{ x: 3, y: 0, w: 1, d: 4, los: 1 }] }).sees('a'), false);
    const bushes = [{ x: 6, y: 0, r: 1.5 }];
    assert.equal(game({ x: 0, y: 0, tm }, [at(6)], { bushes }).sees('a'), false, 'still in a bush');
    assert.equal(game({ x: 0, y: 0, tm }, [at(6, { v: 1, movedAt: 1e6 - 50 })], { bushes }).sees('a'), true, 'moving in a bush');
  });
}
test('boys on the same side see each other', () => assert.equal(game({ x: 0, y: 0, tm: 'h' }, [{ id: 'a', tm: 'h', rx: 40, ry: 0 }]).sees('a'), true));
test('steps: only a runner of the other side who is near, louder when closer; standing still is silent', () => {
  const g = game({ x: 0, y: 0, tm: 'h' }, [{ id: 'far', tm: 's', rx: 15, ry: 0, v: 1 }, { id: 'near', tm: 's', rx: 0, ry: 3, v: 1 }, { id: 'mid', tm: 's', rx: -12, ry: 0, v: 1 }, { id: 'still', tm: 's', rx: 2, ry: 0, v: 0 }, { id: 'mate', tm: 'h', rx: 2, ry: 0, v: 1 }]);
  const s = g.steps();
  assert.deepEqual([...s].map(x => x.id), ['near', 'mid']); assert.ok(s[0].near > s[1].near);
  assert.equal(g.angle(s[0]), Math.PI / 2, 'below him'); assert.equal(Math.abs(g.angle(s[1])), Math.PI, 'left of him');
});
test('in 3D the footprint follows the way he looks', () => {
  const g = game({ x: 0, y: 0, tm: 'h' }, []); g.ctx.view = '3d';
  assert.ok(Math.abs(g.angle({ dx: 0, dy: -5 }) + Math.PI / 2) < 1e-9, 'ahead = up');
  g.ctx.camYaw = Math.PI / 2;
  assert.ok(Math.abs(g.angle({ dx: 5, dy: 0 }) + Math.PI / 2) < 1e-9, 'after turning right, east is ahead');
});
test('the flash comes only in the last 30 seconds, for a moment every 6 seconds', () => {
  const g = game({ x: 0, y: 0, tm: 's' }, []), end = g.T + 80000;
  assert.equal(g.flash(end - 31000), false); assert.equal(g.flash(end - 29500), true); assert.equal(g.flash(end - 27000), false); assert.equal(g.flash(end - 23500), true);
});
test('the map shows no players in Manhunt except the flash', () => {
  assert.match(grab('drawMinimap'), /if \(L\.mode === 'manhunt'\) \{ if \(flash && p\.tm === 'h'\) dot\([^;]*;[^}]*return; \}/);
  assert.match(grab('drawMinimap'), /flash = L\.tm === 's' && hidersFlash/);
});
// Staging, 23 Dec 2026: "Last 30 seconds!" sat on the View button in 3D once the Steps button made that row wider.
test('messages show below the row of view buttons', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'multiplayer', 'playground.css'), 'utf8');
  const top = c => Number(new RegExp('\\.' + c + '\\{position:absolute;top:(\\d+)px').exec(css)[1]);
  assert.ok(top('pg-toasts') >= top('pg-viewbar') + 34);
});
