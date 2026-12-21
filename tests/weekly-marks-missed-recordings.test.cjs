'use strict';
// Weekly marks -> Nigri (20 Dec 2026): missed Posuk Practice recordings count as 0, from the site's attendance, and each boy's
// mark carries a short PDF for parents. These lock in the rules so a later change cannot quietly undo them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const C = require('../shared/weekly-practice-marks-core.js');

const range = C.weekRange('2026-12-13');                    // Sun Dec 13 - Sat Dec 19
const at = (day, h) => C.nyMidnightMs(day) + (h || 10) * 3600000;
const rec = (day, score, extra) => Object.assign({ status: score === null ? 'pending' : 'scored', score: score === null ? undefined : score, submittedAt: at(day), gradedAt: score === null ? undefined : at(day, 18), sefer: 'Bereishis', perek: 23, startPosuk: 1, endPosuk: 1 }, extra || {});

test('attendance: dailyAttendance decides, a saved day with no attendance record is present, other classes and weeks ignored', () => {
  const att = { b3_et: { '2026-12-14': { status: 'present' }, '2026-12-15': { status: 'absent' }, '2026-12-01': { status: 'absent' } }, other: { '2026-12-16': { status: 'absent' } } };
  const aw = { b3_et: { '2026-12-16': { points: 5 }, '2026-12-15': { points: 0 } } };
  assert.deepEqual(C.presenceFrom(att, aw, ['b3_et'], range), { '2026-12-14': 'present', '2026-12-15': 'absent', '2026-12-16': 'present' });
  // absent anywhere (two Student Rewards records of the same boy) wins
  assert.equal(C.presenceFrom([att, { b3_et: { '2026-12-14': { status: 'absent' } } }], [], ['b3_et'], range)['2026-12-14'], 'absent');
});

test('recordings count on the day he recorded them; deleted ones do not count; ones waiting for a grade do', () => {
  const days = C.recordingDays({ a: rec('2026-12-15', 7), b: rec('2026-12-15', null, { startPosuk: 2, endPosuk: 2 }), c: rec('2026-12-16', 9, { status: 'deleted' }), d: rec('2026-12-20', 9) }, range);
  assert.deepEqual(days, { '2026-12-15': 2 });
});

test('each pasuk counts once, on the first day he recorded it: a re-recording after a redo is not a new recording', () => {
  // Levi, week of Dec 13: Tue 23:1; Wed redo-again of 23:1 + 23:2 + 23:3; Thu 23:4-6 + again 23:3.
  const k = (day, key, status) => ({ status: status || 'scored', score: 8, submittedAt: at(day), posukKeys: [key] });
  const subs = { a: k('2026-12-15', 'ChayeiSarah_23_1', 'redo'), b: k('2026-12-16', 'ChayeiSarah_23_1', 'redo'), c: k('2026-12-16', 'ChayeiSarah_23_2'), d: k('2026-12-16', 'ChayeiSarah_23_3'),
    e: k('2026-12-17', 'ChayeiSarah_23_4', 'redo'), f: k('2026-12-17', 'ChayeiSarah_23_5', 'redo'), g: k('2026-12-17', 'ChayeiSarah_23_6', 'redo'), h: k('2026-12-17', 'ChayeiSarah_23_3', 'redo'),
    old: k('2026-12-10', 'ChayeiSarah_22_20'), again: k('2026-12-15', 'ChayeiSarah_22_20') };
  assert.deepEqual(C.recordingDays(subs, range), { '2026-12-15': 1, '2026-12-16': 2, '2026-12-17': 3 });
  // a deleted first try does not hold the pasuk: the kept recording counts on its own day
  assert.deepEqual(C.recordingDays({ x: k('2026-12-15', 'P_1_1', 'deleted'), y: k('2026-12-16', 'P_1_1') }, range), { '2026-12-16': 1 });
});

test('missed = short of what the class usually did that day (median of boys present); absent days and days with no attendance never count', () => {
  const classDays = { A: { '2026-12-15': 1 }, B: { '2026-12-15': 1, '2026-12-16': 2 }, C: { '2026-12-15': 1, '2026-12-16': 2 }, D: { '2026-12-16': 3 } };
  const P = { '2026-12-15': 'present', '2026-12-16': 'present' };
  const presence = { A: P, B: P, C: P, D: { '2026-12-15': 'absent', '2026-12-16': 'present' } };
  const m = C.missedRecordings(classDays, presence, range);
  assert.deepEqual(m.usual, { '2026-12-15': 1, '2026-12-16': 2 });
  assert.deepEqual(m.byBoy.A, [{ day: '2026-12-16', usual: 2, did: 0, missed: 2 }]);
  assert.equal(m.byBoy.D, undefined, 'D was absent on Tuesday, so Tuesday never counts for him');
  assert.deepEqual(C.missedRecordings(classDays, {}, range), { usual: {}, byBoy: {} }, 'no attendance: nothing missed');
});

test('the owner\'s example: did 1 of 3 (70%), the 2 missed count as 0, and the comment says so', () => {
  const res = C.collectStudent({ submissions: { a: rec('2026-12-15', 7) }, missed: [{ day: '2026-12-16', usual: 2, did: 0, missed: 2 }] }, range);
  assert.deepEqual(res.posuk, { n: 3, mark: 23, done: 1, missed: 2, doneMark: 70 });
  assert.equal(C.markComment('posuk', res.posuk), "Did 1 of 3 recordings, which scored 70%. The 2 missed recordings count as 0, so this week's mark is 23%.");
  const missedLines = res.details.posuk.filter(d => d.missed);
  assert.equal(missedLines.length, 2);
  assert.ok(missedLines.every(d => d.score === 0 && d.scoreText === "0 (present, didn\u2019t record)"));
  const body = C.nigriBodies([{ sid: 'x', id: 'x', result: res }], range, 'B3 ET', { x: 'Boy X' })[0].body;
  assert.equal(body.students[0].mark, 23);
  assert.equal(body.students[0].comment, "Did 1 of 3 recordings, which scored 70%. The 2 missed recordings count as 0, so this week's mark is 23%.");
  assert.equal(C.markComment('posuk', { n: 1, mark: 0, done: 0, missed: 1, doneMark: null }), "Did 0 of 1 recording. The 1 missed recording counts as 0, so this week's mark is 0%.");
  // the owner's wording (Arik, week of Dec 13)
  assert.equal(C.markComment('posuk', { n: 5, mark: 34, done: 2, missed: 3, doneMark: 85 }), "Did 2 of 5 recordings, which averaged 85%. The 3 missed recordings count as 0, so this week's mark is 34%.");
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

test('parents\' PDF text: each pasuk with its score, missed recordings as 0 (present, didn\'t record), plain words', () => {
  const res = C.collectStudent({ submissions: { a: rec('2026-12-15', 7) }, missed: [{ day: '2026-12-16', usual: 2, did: 0, missed: 2 }] }, range);
  const r = C.parentReport({ kind: 'posuk', result: res.posuk, details: res.details.posuk, range, name: 'Boy X', classTitle: 'B3 ET' });
  assert.deepEqual(r.rows.map(x => [x.date, x.item, x.score]), [
    ['Tue Dec 15', 'Bereishis · Perek 23 · Posuk 1', '70%'],
    ['Wed Dec 16', 'Missed recording', "0 (present, didn\u2019t record)"],
    ['Wed Dec 16', 'Missed recording', "0 (present, didn\u2019t record)"]]);
  assert.equal(r.summary[0], 'He did 1 of 3 recordings, which scored 70%.');
  assert.equal(r.summary[1], "The 2 missed recordings count as 0, so this week's mark is 23%.");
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
  // reading attendance never writes anything
  const load = ui.slice(ui.indexOf('async function loadPresence'), ui.indexOf('async function attendanceFor'));
  assert.ok(!/\)\s*\.(set|update|remove|push|transaction)\(/.test(load.replace(/\b(att|aw)\.push\(/g, '')), 'no database writes');
  assert.ok(!/rewardsCall\('(?!load')/.test(load), 'only the read-only load call');
});
