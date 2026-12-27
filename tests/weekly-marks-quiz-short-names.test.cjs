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

test('the name is the parsha (the owner, 26 Dec 2026), with the short tool name when it is too long', () => {
  const r = Object.assign(C.weekRange('2026-12-20'), { parsha: 'Vayechi' });
  assert.deepEqual(C.KIND_ORDER.map(k => C.markName(k, r)), ['Posuk Practice Vayechi', 'Chumash Chidon Vayechi', 'Rashi Reading Vayechi']);
  assert.equal(C.markName('posuk', Object.assign({}, r, { parsha: 'Nitzavim-Vayeilech' })), 'Posuk Nitzavim-Vayeilech');
});

test('a retry keeps the whole name and fits in 30 (every parsha is in weekly-marks-hebrew-dates.test.cjs)', () => {
  const r = Object.assign(C.weekRange('2026-12-20'), { parsha: 'Achrei Mos-Kedoshim' });
  for (const k of C.KIND_ORDER) { const n = C.markName(k, r); assert.equal(C.retryName(n), n + ' #2'); assert.ok(C.retryName(n).length <= 30); }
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
  assert.ok(page.includes('weekly-practice-marks-core.js?v=20261226-parsha2') && page.includes('weekly-nigri.js?v=20261226-parsha2'), 'new versions so no old copy runs');
});
