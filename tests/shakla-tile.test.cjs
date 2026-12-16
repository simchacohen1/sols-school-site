// Shakla v'Tarya (Rabbi Litvin's separate site): the tile is for B5 ET Morning only, starts closed, and goes on to the site only
// when the gate says open.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8');
require('../shared/home-tool-registry.js');
const R = globalThis.B3HomeToolRegistry, policy = require('../arcade-open-policy.js'), allow = require('../lock-allow-core.js');
const { decide } = require('../shakla/open.js');
const ID = 'lab-shaklavtarya';

test('only B5 ET Morning has the tile; no other class, no guest, not B5 ET Afternoon', () => {
  assert.equal(R.classHasTile(ID, 'b5_et_morning'), true);
  for (const c of ['b5_et_afternoon', 'et', 'wt', 'b5_wt', 'TEST-ALEF', 'xb5_et_morning', '', undefined]) assert.equal(R.classHasTile(ID, c), false, String(c));
  assert.deepEqual(R.classItems('b5_et_morning').map(i => [i.id, i.name]), [[ID, "Shakla v'Tarya"]]);
  assert.deepEqual(R.classItems('et'), []);
  assert.equal(R.classHasTile('halacha', 'et'), true, 'normal tiles are not affected');
  const draw = classId => R.renderMap({ audience: 'teacher', classId, isOn: () => true });
  assert.match(draw('b5_et_morning'), /Shakla v'Tarya/); assert.doesNotMatch(draw('et'), /Shakla/);
});

test('closed until the teacher opens it, then closed again; "Allow now" knows it; not in the list every class gets', () => {
  const now = Date.now(), at = w => { const s = { openUntil: {}, closedUntil: {} }; for (const k in w) { const p = k.split('/'); s[p[1]][p[2]] = w[k]; } return { itemAccess: s }; };
  assert.equal(policy.evaluate({}, ID, now).open, false);
  assert.equal(policy.evaluate(at(policy.openWrites([ID], now, 10)), ID, now).open, true);
  assert.equal(policy.evaluate(at(policy.openWrites([ID], now, 10)), ID, now + 11 * 60000).open, false);
  assert.equal(policy.evaluate(at(policy.closeWrites([ID], now)), ID, now).open, false);
  assert.equal(policy.isArcadeOnly(ID), true);
  assert.ok(Object.keys(allow.allowWrites([ID], now, 10)).length);
  assert.ok(!policy.ITEMS.some(i => i.id === ID));
});

test('the door page: no gate, still checking, closed and other classes never go on to the site', () => {
  const doc = (...ids) => ({ getElementById: id => ids.includes(id) ? {} : null });
  const win = (search, stored, gate = {}) => ({ B3GameGate: gate, B3HomeToolRegistry: R, location: { search }, sessionStorage: { getItem: () => stored } });
  assert.equal(decide(doc(), win('', 'b5_et_morning', null)), 'wait');
  assert.equal(decide(doc('b3-gate-hide-style'), win('', 'b5_et_morning')), 'wait');
  assert.equal(decide(doc('b3-gate-overlay'), win('', 'b5_et_morning')), 'wait');
  assert.equal(decide(doc(), win('', 'b5_et_morning')), 'go');
  assert.equal(decide(doc(), win('?class=b5_et_morning', '')), 'go');
  assert.equal(decide(doc(), win('?class=et', 'b5_et_morning')), 'other-class');
  assert.equal(decide(doc(), win('', '')), 'other-class');
  const gate = read('game-gate.js');
  assert.ok(gate.includes('"b3-gate-hide-style"') && gate.includes('"b3-gate-overlay"'), 'the gate still uses these two ids');
});

test('kept separate: the site gets its plain address and nothing about the boy', () => {
  assert.equal(R.SHAKLA_SITE, 'https://b5etm.sols.tools/');
  assert.match(read('shakla/open.js'), /location\.replace\(root\.B3HomeToolRegistry\.SHAKLA_SITE\)/);
  assert.match(read('shakla/index.html'), /name="referrer" content="no-referrer"/);
  for (const f of ['backend/functions', 'firebase-rules.json']) {
    const files = f.endsWith('.json') ? [f] : fs.readdirSync(path.join(root, f)).filter(x => /\.c?js$/.test(x)).map(x => f + '/' + x);
    for (const x of files) assert.doesNotMatch(read(x), /b5etm/, x + ' must not accept the separate site');
  }
});

test('every page that decides asks the one-class rule', () => {
  const home = read('index.html');
  assert.ok(home.split('B3HomeToolRegistry.classHasTile(').length >= 4);
  assert.equal(home.split('if(B3HomeToolRegistry.classTile(game.id))game.element.classList.add("hidden")').length, 3, 'guest and signed-in teacher views');
  assert.match(read('teacher-home.html'), /t\.classes\?!R\.classHasTile\(t\.id,id\):!isOn\(t\.id\)/);
  assert.match(read('multiplayer/center.js'), /classItems\(cid\)/);
});
