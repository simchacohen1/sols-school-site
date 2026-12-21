'use strict';
// Weekly marks -> Nigri (20 Dec 2026, the owner): missed Posuk Practice pesukim count as 0, from the site's attendance, GOING BY
// PASUK (extra pesukim never make up for a missed one), recordings sent back for a redo show with their pasuk, and each boy's
// mark carries a short PDF for parents. These lock in the rules so a later change cannot quietly undo them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const C = require('../shared/weekly-practice-marks-core.js');

const range = C.weekRange('2026-12-13');                    // Sun Dec 13 - Sat Dec 19
const at = (day, h) => C.nyMidnightMs(day) + (h || 10) * 3600000;
// key(day, pasuk, status, score): score left out = 8, null = no grade
const key = (day, pasuk, status, score, extra) => Object.assign({ status: status || 'scored', score: score === undefined ? 8 : score === null ? undefined : score, submittedAt: at(day), posukKeys: ['ChayeiSarah_23_' + pasuk],
  sefer: 'Bereishis', perek: 23, startPosuk: pasuk, endPosuk: pasuk }, extra || {});
const rec = (day, score, extra) => Object.assign({ status: score === null ? 'pending' : 'scored', score: score === null ? undefined : score, submittedAt: at(day), gradedAt: score === null ? undefined : at(day, 18), sefer: 'Bereishis', perek: 23, startPosuk: 1, endPosuk: 1 }, extra || {});

test('attendance: dailyAttendance decides, a saved day with no attendance record is present, other classes and weeks ignored', () => {
  const att = { b3_et: { '2026-12-14': { status: 'present' }, '2026-12-15': { status: 'absent' }, '2026-12-01': { status: 'absent' } }, other: { '2026-12-16': { status: 'absent' } } };
  const aw = { b3_et: { '2026-12-16': { points: 5 }, '2026-12-15': { points: 0 } } };
  assert.deepEqual(C.presenceFrom(att, aw, ['b3_et'], range), { '2026-12-14': 'present', '2026-12-15': 'absent', '2026-12-16': 'present' });
  // absent anywhere (two Student Rewards records of the same boy) wins
  assert.equal(C.presenceFrom([att, { b3_et: { '2026-12-14': { status: 'absent' } } }], [], ['b3_et'], range)['2026-12-14'], 'absent');
});

test('by pasuk: the class recorded a pasuk on a day he was present and he did not = missed, even if he did more pesukim', () => {
  // A real pattern from a week of Dec 13: on Thursday he skipped 23:5 but did 23:6 and three pesukim of Vayeira. Still 1 missed.
  const P = { '2026-12-15': 'present', '2026-12-16': 'present', '2026-12-17': 'present' };
  const normal = () => ({ a: key('2026-12-15', 1), b: key('2026-12-16', 2), c: key('2026-12-16', 3), d: key('2026-12-17', 5), e: key('2026-12-17', 6) });
  const skipper = { a: key('2026-12-15', 1), b: key('2026-12-16', 2), c: key('2026-12-16', 3), e: key('2026-12-17', 6),
    x: key('2026-12-17', 8, null, 10, { posukKeys: ['Vayeira_21_8'] }), y: key('2026-12-17', 9, null, 10, { posukKeys: ['Vayeira_21_9'] }), z: key('2026-12-17', 10, null, 10, { posukKeys: ['Vayeira_21_10'] }) };
  const m = C.missedPesukim({ A: normal(), B: normal(), C: normal(), skipper }, { A: P, B: P, C: P, skipper: P }, range);
  assert.deepEqual(Object.fromEntries(Object.entries(m.classPesukim).map(([d, l]) => [d, l.map(x => x.key)])),
    { '2026-12-15': ['ChayeiSarah_23_1'], '2026-12-16': ['ChayeiSarah_23_2', 'ChayeiSarah_23_3'], '2026-12-17': ['ChayeiSarah_23_5', 'ChayeiSarah_23_6'] });
  assert.deepEqual(m.byBoy.skipper, [{ day: '2026-12-17', key: 'ChayeiSarah_23_5', label: 'Bereishis · Perek 23 · Pasuk 5' }]);
  assert.equal(m.byBoy.A, undefined);
});

test('by pasuk: absent days never count; a pasuk he recorded on another day is not missed; a deleted one does not count as recorded', () => {
  const P = { '2026-12-15': 'present', '2026-12-16': 'present' };
  const base = () => ({ a: key('2026-12-15', 1), b: key('2026-12-16', 2) });
  const late = { a: key('2026-12-16', 1), b: key('2026-12-16', 2) };             // caught up on Tuesday's pasuk on Wednesday
  const del = { a: key('2026-12-15', 1, 'deleted'), b: key('2026-12-16', 2) };    // his only try at 23:1 was deleted
  const away = {};
  const m = C.missedPesukim({ A: base(), B: base(), C: base(), late, del, away }, { A: P, B: P, C: P, late: P, del: P, away: { '2026-12-15': 'absent', '2026-12-16': 'absent' } }, range);
  assert.equal(m.byBoy.late, undefined, 'recorded on another day: not missed');
  assert.deepEqual(m.byBoy.del.map(x => x.key), ['ChayeiSarah_23_1']);
  assert.equal(m.byBoy.away, undefined, 'absent: nothing counts');
  assert.deepEqual(C.missedPesukim({ A: base() }, {}, range), { classPesukim: {}, byBoy: {} }, 'no attendance: nothing missed');
  // a pasuk only a few boys did is not "the class's" pasuk
  const m2 = C.missedPesukim({ A: base(), B: { a: key('2026-12-15', 1) }, C: { a: key('2026-12-15', 1) }, D: { a: key('2026-12-15', 1) } }, { A: P, B: P, C: P, D: P }, range);
  assert.equal(m2.classPesukim['2026-12-16'], undefined);
});

test('the owner\'s example: each missed row names the pasuk, "Missed (present, didn\'t record)", and counts as 0', () => {
  const res = C.collectStudent({ submissions: { a: rec('2026-12-15', 7) }, missed: [{ day: '2026-12-16', key: 'ChayeiSarah_23_2', label: 'Bereishis · Perek 23 · Pasuk 2' }, { day: '2026-12-16', key: 'ChayeiSarah_23_3', label: 'Bereishis · Perek 23 · Pasuk 3' }] }, range);
  assert.deepEqual(res.posuk, { n: 3, mark: 23, done: 1, missed: 2, redoZero: 0, doneMark: 70 });
  assert.equal(C.markComment('posuk', res.posuk), "Did 1 of 3 recordings, which scored 70%. The 2 missed recordings count as 0, so this week's mark is 23%.");
  assert.deepEqual(res.details.posuk.filter(d => d.missed).map(d => [d.item, d.score]), [
    ["Bereishis · Perek 23 · Pasuk 2: Missed (present, didn't record)", 0], ["Bereishis · Perek 23 · Pasuk 3: Missed (present, didn't record)", 0]]);
  const body = C.nigriBodies([{ sid: 'x', id: 'x', result: res }], range, 'B3 ET', { x: 'Boy X' })[0].body;
  assert.equal(body.students[0].mark, 23);
  assert.equal(C.markComment('posuk', { n: 5, mark: 34, done: 2, missed: 3, redoZero: 0, doneMark: 85 }), "Did 2 of 5 recordings, which averaged 85%. The 3 missed recordings count as 0, so this week's mark is 34%.");
});

test('redos: graded -> its grade; never redone -> 0 with its pasuk; re-recorded -> the new recording\'s grade; deleted re-recording does not count', () => {
  const R = (subs) => C.collectStudent({ submissions: subs }, range);
  // A real pattern from the week of Dec 13: Tue 23:1 sent back for a redo (no grade), Wed re-recorded then deleted.
  const redoBoy = R({ r: key('2026-12-15', 1, 'redo', null), d: key('2026-12-16', 1, 'deleted'), b: key('2026-12-16', 2, 'scored', 9), c: key('2026-12-16', 3, 'gold', 10) });
  assert.deepEqual(redoBoy.posuk, { n: 3, mark: 63, done: 2, missed: 0, redoZero: 1, doneMark: 95 });
  assert.deepEqual(redoBoy.details.posuk.filter(d => d.redoZero).map(d => [d.item, d.score]), [['Bereishis · Perek 23 · Pasuk 1: Sent back for a redo, not redone', 0]]);
  assert.equal(C.markComment('posuk', redoBoy.posuk), "Did 2 of 3 recordings, which averaged 95%. The 1 recording sent back for a redo and not redone counts as 0, so this week's mark is 63%.");
  // graded redo: its own grade counts, shown with its pasuk
  const graded = R({ r: key('2026-12-15', 4, 'redo', 6) });
  assert.deepEqual([graded.posuk.mark, graded.posuk.redoZero], [60, 0]);
  assert.equal(graded.details.posuk[0].item, 'Bereishis · Perek 23 · Pasuk 4: Sent back for a redo (graded)');
  // re-recorded and graded: the new grade counts, the redo only shows
  const again = R({ r: key('2026-12-15', 4, 'redo', 6), n: key('2026-12-16', 4, 'scored', 9) });
  assert.deepEqual([again.posuk.mark, again.posuk.n, again.posuk.redoZero], [90, 1, 0]);
  assert.match(again.details.posuk.find(d => d.info).scoreText, /new recording counts \(90%, Wed Dec 16\)/);
  // re-recorded and waiting for a grade: nothing yet (not 0)
  const wait = R({ r: key('2026-12-15', 4, 'redo', null), n: key('2026-12-16', 4, 'pending', null) });
  assert.deepEqual([wait.posuk.mark, wait.posuk.redoZero], [null, 0]);
  // both missed and a redo
  assert.equal(C.markComment('posuk', { n: 4, mark: 20, done: 1, missed: 2, redoZero: 1, doneMark: 80 }),
    "Did 1 of 4 recordings, which scored 80%. The 2 missed recordings and the 1 recording sent back for a redo and not redone count as 0, so this week's mark is 20%.");
});

test('a recording graded the next week still counts in the week it was recorded (same days as the missed count)', () => {
  const r = rec('2026-12-17', 10, { gradedAt: at('2026-12-20', 19) });
  assert.equal(C.collectStudent({ submissions: { r } }, range).posuk.mark, 100);
  assert.equal(C.collectStudent({ submissions: { r } }, C.weekRange('2026-12-20')).posuk.mark, null);
});

test('no missed recordings: comment and mark unchanged from before', () => {
  const res = C.collectStudent({ submissions: { a: rec('2026-12-15', 9), b: rec('2026-12-16', 10) } }, range);
  assert.equal(res.posuk.mark, 95);
  assert.equal(C.markComment('posuk', res.posuk), '2 graded posukim averaged');
});

test('parents\' PDF text: each pasuk with its score; missed and redo rows name the pasuk; plain words', () => {
  const res = C.collectStudent({ submissions: { a: rec('2026-12-15', 7), r: key('2026-12-17', 4, 'redo', null) }, missed: [{ day: '2026-12-16', key: 'ChayeiSarah_23_3', label: 'Bereishis · Perek 23 · Pasuk 3' }] }, range);
  const r = C.parentReport({ kind: 'posuk', result: res.posuk, details: res.details.posuk, range, name: 'Boy X', classTitle: 'B3 ET' });
  assert.deepEqual(r.rows.map(x => [x.date, x.item, x.score, x.missed]), [
    ['Tue Dec 15', 'Bereishis · Perek 23 · Pasuk 1', '70%', false],
    ['Wed Dec 16', "Bereishis · Perek 23 · Pasuk 3: Missed (present, didn't record)", '0', true],
    ['Thu Dec 17', 'Bereishis · Perek 23 · Pasuk 4: Sent back for a redo, not redone', '0', true]]);
  assert.equal(r.summary[0], 'He did 1 of 3 recordings, which scored 70%.');
  assert.equal(r.summary[1], "The 1 missed recording and the 1 recording sent back for a redo and not redone count as 0, so this week's mark is 23%.");
  assert.match(r.summary.join(' '), /Extra pesukim do not make up for it/);
  assert.match(r.summary.join(' '), /sent back for a redo that he did not record again counts as 0/);
  assert.match(r.summary.join(' '), /Days he was absent do not count/);
  assert.equal(r.filename, 'Boy X - Posuk Practice week of 2026-12-13.pdf');
  assert.ok(!/Firebase|API|median/i.test(JSON.stringify(r)), 'no technical words for parents');
});

test('wiring: the page loads jsPDF and the PDF drawer, and every send and retry attaches each boy\'s PDF', () => {
  const page = fs.readFileSync(__dirname + '/../sync-to-nigri/weekly-marks.html', 'utf8');
  assert.ok(page.indexOf('jspdf') < page.indexOf('weekly-marks-report-pdf.js') && page.indexOf('weekly-marks-report-pdf.js') < page.indexOf('weekly-nigri.js'));
  const ui = fs.readFileSync(__dirname + '/../record_pesukim/weekly-nigri.js', 'utf8');
  assert.match(ui, /const b = item\.body, noPdf = attachReports\(b, kind\);/);
  assert.match(ui, /C\.retryBody\(item\.body, prior\.failed\);\s*if \(b\) attachReports\(b, kind\);/);
  assert.match(ui, /report_base64: pdf, report_filename: rep\.filename/);
  assert.match(ui, /missed: missed\.byBoy\[p\.id\] \|\| \[\]/);
  assert.match(ui, /C\.missedPesukim\(bySub, attendance\.presence, range[,)]/);
  // reading attendance never writes anything
  const load = ui.slice(ui.indexOf('async function loadPresence'), ui.indexOf('async function attendanceFor'));
  assert.ok(!/\)\s*\.(set|update|remove|push|transaction)\(/.test(load.replace(/\b(att|aw)\.push\(/g, '')), 'no database writes');
  assert.ok(!/rewardsCall\('(?!load')/.test(load), 'only the read-only load call');
});
