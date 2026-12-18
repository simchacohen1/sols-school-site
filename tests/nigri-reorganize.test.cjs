'use strict';
// Nigri syncing reorganised: quiz marks live in Weekly Quiz, Weekly marks and A Chossid is a Lamdan are their own cards.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const L = require('../shared/chossid-lamdan-marks.js');

test('Sync to Nigri shows only Attendance, Weekly marks, A Chossid is a Lamdan and Classtime', () => {
  const html = read('sync-to-nigri/index.html');
  const cards = [...html.matchAll(/<(?:a|button) class="mode-choice"[^>]*>[\s\S]*?<span class="title">([^<]+)<\/span>/g)].map(m => m[1]);
  assert.deepEqual(cards, ['Attendance', 'Weekly marks', 'A Chossid is a Lamdan', 'Classtime']);
  assert.doesNotMatch(html, /Quiz History|school-marks/);
  assert.doesNotMatch(read('sync-to-nigri/school-marks.html'), /Quiz History|sync-marks/);   // only a redirect now
});

test('weekly marks left Posuk Practice and the reminder opens the new page', () => {
  assert.doesNotMatch(read('record_pesukim/teacher.html'), /weekly-nigri/);
  const page = read('sync-to-nigri/weekly-marks.html');
  assert.match(page, /WEEKLY_NIGRI_INLINE=true/); assert.match(page, /id="weeklyMarksHost"/);
  assert.match(read('record_pesukim/weekly-nigri.js'), /INLINE/);
  assert.match(read('teacher-home.html'), /sync-to-nigri\/weekly-marks\.html\?class=/);
});

test('Weekly Quiz Given list: sent / not sent, Send to Nigri, Hide and Delete; no Sync to Nigri link to School Marks', () => {
  const b = read('weekly-quiz/teacher-builder.js'), t = read('weekly-quiz/teacher.html'), n = read('weekly-quiz/nigri-sync.js');
  assert.match(b, /Sent to Nigri ✓/); assert.match(b, /Not sent to Nigri/);
  // Since 18 Dec 2026 the Home list sends with "Send marks to Nigri" (never a second mark), from the quiz's Results page.
  assert.match(b, /window\.sendQuizMarksToNigri\(id, 'resultsNigriStatus'\)/); assert.match(b, /hiddenFromList/); assert.match(b, /deleteGivenQuiz/);
  assert.match(n, /window\.B3QuizNigri = /); assert.match(n, /would make a second mark/);
  assert.doesNotMatch(t, /openSyncToNigri|school-marks/);
  assert.match(t, /Marks already sent to Nigri are not touched/);
  // Deleting never writes to Nigri.
  assert.doesNotMatch(t.slice(t.indexOf('async function deleteLaunch'), t.indexOf('// ---------- Pending individual assignments')), /sync-marks|NigriAuth|NigriConnect/);
});

test('A Chossid is a Lamdan: week, parsha text, mark curve and comments', () => {
  assert.equal(L.fridayOf('2026-11-29'), '2026-12-04');   // Sunday -> that week's Friday
  assert.equal(L.fridayOf('2026-12-05'), '2026-12-04');   // Saturday belongs to the week just ended
  assert.equal(L.fridayOf('2026-12-04'), '2026-12-04');
  assert.deepEqual(L.weekDates('2026-12-04'), ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  assert.equal(L.parshaName('Parshas Vayeshev'), 'Parshas Vayeshev'); assert.equal(L.parshaName('Parashat Noach'), 'Parshas Noach'); assert.equal(L.parshaName(''), '');
  assert.equal(L.markFromPoints(4), 100); assert.equal(L.markFromPoints(3), 95); assert.equal(L.markFromPoints(2), 86); assert.equal(L.markFromPoints(1), 78);
  assert.ok(L.markFromPoints(3.5) > 95 && L.markFromPoints(3.5) < 100); assert.equal(L.markFromPoints(null), null);
  assert.equal(L.keyOfName('A.B #C'), 'A_B _C');
});

test('A Chossid is a Lamdan: only Learning and Participation count, absent days are skipped', () => {
  const r = (category, rating) => ({ category, rating });
  const ratings = {
    '2026-11-30': { Learning: r('Learning', 'Excellent'), Participation: r('Participation', 'Good'), Davening: r('Davening', 'Needs Improvement') },
    '2026-12-01': { Learning: r('Learning', 'Good'), Participation: r('Participation', 'Good') },
    '2026-12-02': { Learning: r('Learning', 'Needs Improvement'), Participation: r('Participation', 'Needs Improvement') }
  };
  const s = L.summarize(ratings, L.weekDates('2026-12-04'), { '2026-12-02': true });
  assert.equal(s.learning, 3.5); assert.equal(s.participation, 3); assert.equal(s.points, 3.25);
  assert.equal(s.mark, L.markFromPoints(3.25));
  assert.equal(L.summarize({}, L.weekDates('2026-12-04'), {}).mark, null);
  const c = L.commentFor(3.25, 3.5, 3, 'Name2026-12-04');
  assert.ok(c.length > 10 && c.length < 160); assert.equal(c, L.commentFor(3.25, 3.5, 3, 'Name2026-12-04'));
});

test('A Chossid is a Lamdan page: starts a draft for this Friday, saves as you edit, lists past weeks, per class', () => {
  const p = read('sync-to-nigri/chossid-lamdan.html');
  assert.doesNotMatch(p, /2026-10-15|Parshas Noach|DEFAULT_DATA/);
  assert.match(p, /L\.fridayOf\(L\.nyToday\(\)\)/); assert.match(p, /parshaFor/); assert.match(p, /queueSave/); assert.match(p, /Past weeks/);
  assert.match(p, /Not sent|Sent ✓/); assert.match(p, /id="classSel"/); assert.match(p, /b3Quiz\/chossidLamdan/);
  assert.doesNotMatch(p, /Chaikin|Gourarie|Huebner|Oirechman|Schtroks/);        // no real names in the page; the roster file supplies them
  for (const f of ['firebase-rules.json', 'firebase-rules.hardened.json', 'staging/database.rules.json']) {
    const r = JSON.parse(read(f)).rules.b3Quiz.chossidLamdan.$classId;
    assert.match(r['.read'], /classIds/); assert.match(r.$week['.write'], /classIds/); assert.ok(r.$week['.validate']);
  }
});

test('the owner sees the weekly-marks reminder on the main Home page, only for the owner account', () => {
  const j = read('owner-weekly-reminder.js');
  assert.match(read('index.html'), /owner-weekly-reminder\.js/);
  assert.match(j, /simcha5770@gmail\.com/); assert.match(j, /emailVerified !== true/); assert.match(j, /sync-to-nigri\/weekly-marks\.html\?class=/);
  assert.doesNotMatch(j, /sync-marks|fetch\(/);
});
