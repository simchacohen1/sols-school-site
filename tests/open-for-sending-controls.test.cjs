'use strict';
// Teachers open pesukim / Rashi for recordings right on the items: a lock button on each one and "Open up to here".
// Regression tests for the shared module (shared/open-for-sending-ui.js) and the pages that use it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ui = require('../shared/open-for-sending-ui.js');

const perek = (prefix, p, n) => Array.from({ length: n }, (_, i) => `p:${prefix}_${p}_${i + 1}-${i + 1}`);
const view = (rules, all) => ({ all: !!all, rules });
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('Open up to here: every item from the first shown up to the tapped one, in display order', () => {
  const list = perek('Vayeira', 18, 6);
  assert.deepEqual(ui.leavesUpTo(list, 'p:Vayeira_18_3-3'), list.slice(0, 3));
  assert.deepEqual(ui.leavesUpTo(list, 'p:Vayeira_18_1-1'), [list[0]]);
  assert.deepEqual(ui.leavesUpTo(list, 'p:Vayeira_19_1-1'), [], 'an item that is not shown opens nothing');
  // opening them skips what is already open and becomes ranges
  assert.deepEqual(ui.computeOps(ui.leavesUpTo(list, 'p:Vayeira_18_4-4'), true, view(['p:Vayeira_18_2-2']), []).ops,
    [{ op: 'open', rule: 'p:Vayeira_18_1-1' }, { op: 'open', rule: 'p:Vayeira_18_3-4' }]);
  const rashi = ['r:vayeira-18-1', 'r:vayeira-18-2', 'r:vayeira-18-3'];
  assert.deepEqual(ui.leavesUpTo(rashi, 'r:vayeira-18-2'), rashi.slice(0, 2));
});

test('the class comes from the class tag: the link first, then the tag, never "all"', () => {
  const win = (search, tag) => ({ location: { search }, document: { documentElement: { getAttribute: () => tag } } });
  assert.equal(ui.pageClassId(win('?class=et', 'wt')), 'et');
  assert.equal(ui.pageClassId(win('', 'wt')), 'wt');
  assert.equal(ui.pageClassId(win('', 'all')), '');
  assert.equal(ui.pageClassId(win('', '')), '');
  assert.equal(ui.pageClassId(win('?class=../x', '')), '');
});

test('regression: only teacher mode gets the per-item controls; Posuk and Rashi both use them; the old panel stays', () => {
  const mod = read('shared/open-for-sending-ui.js');
  assert.match(mod, /const inline = teacher && opts\.controls !== false/, 'boys (student mode) must never get the buttons');
  assert.match(mod, /data-ofs-act="toggle"/);
  assert.match(mod, /data-ofs-act="upto"/);
  assert.match(mod, /Choose what/, 'the existing "Choose what is open" panel stays');
  assert.match(read('record_pesukim/student.html'), /B3OpenForSending\.pageClassId\(\)/);
  assert.match(read('record_pesukim/student.html'), /ofs = B3OpenForSending\.create\(Object\.assign\(\{ mode:'teacher'/);
  assert.match(read('rashi-letters/recordings.js'), /controlStyle:'wide'/);
  assert.match(read('rashi-letters/student.html'), /B3OpenForSending\.pageClassId\(\)/);
});

test('regression: a tap made while a save is running waits its turn instead of being dropped', () => {
  assert.match(read('shared/open-for-sending-ui.js'), /S\.queue\.then\(\(\) => controlAct\(item, act, true\)\)/);
});
