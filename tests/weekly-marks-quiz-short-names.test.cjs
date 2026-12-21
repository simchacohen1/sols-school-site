'use strict';
// Weekly marks -> Nigri (20 Dec 2026, the owner): Posuk Practice is sent as a Quiz (Chidon and Rashi stay Classwork), and mark
// names fit Nigri's 30 characters ("Posuk Practice - week of 2026-12-13" was cut to "Posuk Practice - week of 2026-").
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const C = require('../shared/weekly-practice-marks-core.js');

test('Posuk Practice goes as Quiz; Chidon and Rashi as Classwork', () => {
  const r = C.weekRange('2026-12-13');
  assert.deepEqual(C.KIND_ORDER.map(k => [k, C.defaultFields(k, r, 'B3 ET').type]), [['posuk', 'quiz'], ['chidon', 'classwork'], ['rashi', 'classwork']]);
  const rows = [{ sid: 'a', id: 'a', result: { posuk: { n: 1, mark: 90 }, chidon: { n: 1, mark: 80 }, rashi: { n: 1, mark: 70 } } }];
  assert.deepEqual(C.nigriBodies(rows, r, 'B3 ET', { a: 'Boy A' }).map(b => [b.kind, b.body.type]), [['posuk', 'quiz'], ['chidon', 'classwork'], ['rashi', 'classwork']]);
});

test('the owner\'s example name, and a week that crosses a month', () => {
  assert.equal(C.markName('posuk', C.weekRange('2026-12-13')), 'Posuk Practice Dec 13-19');
  assert.equal(C.markName('chidon', C.weekRange('2026-12-13')), 'Chumash Chidon Dec 13-19');
  assert.equal(C.markName('rashi', C.weekRange('2026-12-13')), 'Rashi Reading Dec 13-19');
  assert.equal(C.markName('posuk', C.weekRange('2026-12-27')), 'Posuk Practice Dec 27-Jan 2');
});

test('every name, and every retry name, fits in 30 characters for every week of two years', () => {
  let day = '2026-08-30';
  for (let i = 0; i < 104; i++, day = C.addDays(day, 7)) {
    const r = C.weekRange(day);
    for (const k of C.KIND_ORDER) {
      const n = C.markName(k, r);
      assert.ok(n.length <= 30, n);
      assert.ok(C.retryName(n).length <= 30, C.retryName(n));
      assert.ok(C.retryName(n).startsWith(n), 'a retry keeps the whole short name: ' + C.retryName(n));
    }
  }
  assert.equal(C.NAME_MAX, 30);
  // a long name the teacher typed is shortened so the retry still fits
  assert.equal(C.retryName('A very long mark name typed by hand'), 'A very long mark name typed #2');
});

test('page: a name over 30 is refused before sending, the box stops at 30, and an old remembered Classwork no longer overrides Quiz', () => {
  const ui = fs.readFileSync(__dirname + '/../record_pesukim/weekly-nigri.js', 'utf8');
  assert.match(ui, /if \(b\.test_name\.length > C\.NAME_MAX\) return 'The mark name is too long/);
  assert.match(ui, /data-f="test_name" maxlength="' \+ C\.NAME_MAX \+ '"/);
  assert.match(ui, /if \(v\.v === 2 && typeof v\.type === 'string'/);
  assert.match(ui, /JSON\.stringify\(\{ v: 2, class_section/);
  assert.match(ui, /type ' \+ typeLabel/, 'the Save question says which type');
  const page = fs.readFileSync(__dirname + '/../sync-to-nigri/weekly-marks.html', 'utf8');
  assert.ok(page.includes('weekly-practice-marks-core.js?v=20261221-pasuk') && page.includes('weekly-nigri.js?v=20261221-pasuk'), 'new versions so no old copy runs');
});
