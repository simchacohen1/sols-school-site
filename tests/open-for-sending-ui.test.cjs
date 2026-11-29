'use strict';
// The shared "Open for sending" grid module (shared/open-for-sending-ui.js): colours and teacher open/lock logic.
const test = require('node:test');
const assert = require('node:assert/strict');
const ui = require('../shared/open-for-sending-ui.js');

const perek = (prefix, p, n) => Array.from({ length: n }, (_, i) => `p:${prefix}_${p}_${i + 1}-${i + 1}`);
const view = (rules, all) => ({ all: !!all, rules });

test('a whole-perek or whole-parsha rule covers posuk items; ranges cover only their posukim', () => {
  assert.ok(ui.covers('p:Vayeira_18', 'p:Vayeira_18_3-3'));
  assert.ok(ui.covers('p:Vayeira', 'p:Vayeira_19_3-3'));
  assert.ok(ui.covers('p:Vayeira_18_2-4', 'p:Vayeira_18_3-3'));
  assert.ok(!ui.covers('p:Vayeira_18_2-4', 'p:Vayeira_18_5-5'));
  assert.ok(!ui.covers('p:Vayeira_18', 'p:Vayeira_19_1-1'));
  assert.ok(ui.covers('p:Berachos_1', 'p:Berachos_1_3-3'), 'mishnayos reuse the posuk key format');
  assert.ok(ui.covers('r:vayeira-18', 'r:vayeira-18-2'));
  assert.ok(ui.covers('r:zayin', 'r:zayin'));
  assert.ok(!ui.covers('r:zayin', 'r:bet'));
});

test('neighbouring items become one range rule', () => {
  assert.deepEqual(ui.groupRules(perek('Vayeira', 18, 5)), ['p:Vayeira_18_1-5']);
  assert.deepEqual(ui.groupRules(['p:Vayeira_18_5-5', 'p:Vayeira_18_1-1', 'p:Vayeira_18_2-2', 'p:Vayeira_19_1-1', 'r:zayin']),
    ['r:zayin', 'p:Vayeira_18_1-2', 'p:Vayeira_18_5-5', 'p:Vayeira_19_1-1']);
});

test('opening skips what is already open', () => {
  const r = ui.computeOps(perek('Vayeira', 18, 6), true, view(['p:Vayeira_18_1-3']), []);
  assert.deepEqual(r.ops, [{ op: 'open', rule: 'p:Vayeira_18_4-6' }]);
  assert.deepEqual(ui.computeOps(perek('Vayeira', 18, 3), true, view([], true), []).ops, []);
});

test('locking one posuk inside an open range splits the range', () => {
  const r = ui.computeOps(['p:Vayeira_18_3-3'], false, view(['p:Vayeira_18_1-5']), []);
  assert.deepEqual(r.ops, [{ op: 'open', rule: 'p:Vayeira_18_1-2' }, { op: 'open', rule: 'p:Vayeira_18_4-5' }, { op: 'close', rule: 'p:Vayeira_18_1-5' }]);
});

test('locking one posuk inside a whole-perek rule splits it using the items on screen', () => {
  const items = perek('Vayeira', 18, 4);
  const r = ui.computeOps(['p:Vayeira_18_2-2'], false, view(['p:Vayeira_18']), items);
  assert.deepEqual(r.ops, [{ op: 'open', rule: 'p:Vayeira_18_1-1' }, { op: 'open', rule: 'p:Vayeira_18_3-4' }, { op: 'close', rule: 'p:Vayeira_18' }]);
});

test('a whole-parsha rule and Open all cannot be split, with a clear message', () => {
  assert.match(ui.computeOps(['p:Vayeira_18_2-2'], false, view(['p:Vayeira']), perek('Vayeira', 18, 4)).error, /Lock all/);
  assert.match(ui.computeOps(['p:Vayeira_18_2-2'], false, view([], true), []).error, /Open all/);
});

test('locking a Rashi section inside a group opens the others in the group', () => {
  const all = ['r:vayeira-18-1', 'r:vayeira-18-2', 'r:vayeira-19-1'];
  const r = ui.computeOps(['r:vayeira-18-2'], false, view(['r:vayeira-18']), all);
  assert.deepEqual(r.ops, [{ op: 'open', rule: 'r:vayeira-18-1' }, { op: 'close', rule: 'r:vayeira-18' }]);
  assert.deepEqual(ui.computeOps(['r:zayin'], false, view(['r:zayin']), ['r:zayin']).ops, [{ op: 'close', rule: 'r:zayin' }]);
});

test('every rule the module produces is valid for the server', () => {
  const core = require('../backend/functions/submission-open-core.cjs');
  const r = ui.computeOps(['p:Berachos_1_3-3'], false, view(['p:Berachos_1_1-9']), []);
  r.ops.forEach(o => assert.equal(core.checkRule(o.rule, () => true), ''));
});

test('applyOp keeps a local copy in step', () => {
  const v = view([]);
  ui.applyOp(v, { op: 'open', rule: 'r:zayin' }); assert.deepEqual(v.rules, ['r:zayin']);
  ui.applyOp(v, { op: 'close', rule: 'r:zayin' }); assert.deepEqual(v.rules, []);
  ui.applyOp(v, { op: 'openAll' }); assert.equal(v.all, true);
  ui.applyOp(v, { op: 'closeAll' }); assert.equal(v.all, false);
});

test('Rashi passages that fill a perek (or the whole book) collapse into one group rule', () => {
  const uni = ['r:vayeira-18-1', 'r:vayeira-18-2', 'r:vayeira-19-1', 'r:zayin'];
  assert.deepEqual(ui.groupRules(['r:vayeira-18-1', 'r:vayeira-18-2'], uni), ['r:vayeira-18']);
  assert.deepEqual(ui.groupRules(['r:vayeira-18-1', 'r:vayeira-18-2', 'r:vayeira-19-1'], uni), ['r:vayeira']);
  assert.deepEqual(ui.groupRules(['r:vayeira-18-1'], uni), ['r:vayeira-18-1']);
  assert.deepEqual(ui.computeOps(uni.slice(0, 2), true, view([]), uni).ops, [{ op: 'open', rule: 'r:vayeira-18' }]);
});
