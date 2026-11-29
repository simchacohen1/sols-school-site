'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const G = require('../shared/grade-alerts-core.js');
const WM = require('../record_pesukim/posuk-word-marks-core.js');
const LM = require('../rashi-letters/rashi-letter-marks-core.js');

const TEXT = 'בְּרֵאשִׁית בָּרָא אֱלֹהִים אֵת הַשָּׁמַיִם';
const posukSub = (over) => Object.assign({
  id: 'sub1', status: 'scored', score: 8, pointsAwarded: 8, gradedAt: 1000, perek: 1, startPosuk: 1, endPosuk: 1,
  sefer: 'Bereishis', hebrewText: TEXT
}, over || {});

test('posuk: graded recordings become alert items with grade, points and link', () => {
  const [it] = G.fromPosuk({ a: posukSub() }, WM);
  assert.equal(it.key, 'posuk_sub1');
  assert.equal(it.gradeText, '8/10');
  assert.equal(it.pointsText, '+8 points');
  assert.equal(it.title, 'Perek 1 · Posuk 1');
  assert.equal(it.href, 'record_pesukim/student.html?sefer=Bereishis&perek=1&posuk=1&marks=sub1');
  assert.equal(it.hasMarks, false);
});

test('posuk: pending, deleted and ungraded recordings never alert', () => {
  const items = G.fromPosuk({
    a: posukSub({ id: 'p', status: 'pending', gradedAt: undefined }), b: posukSub({ id: 'd', status: 'deleted' }),
    c: posukSub({ id: 'n', gradedAt: undefined })
  }, WM);
  assert.deepEqual(items, []);
});

test('posuk: gold, a bonus, a range and a retry read correctly', () => {
  const items = G.fromPosuk({
    g: posukSub({ id: 'g', status: 'gold', score: 10, pointsAwarded: 12, bonus: 2, startPosuk: 3, endPosuk: 5 }),
    r: posukSub({ id: 'r', status: 'retry', score: undefined, pointsAwarded: 0 })
  }, WM);
  const g = items.find(i => i.key === 'posuk_g'), r = items.find(i => i.key === 'posuk_r');
  assert.equal(g.gradeText, '10/10 · Gold standard');
  assert.equal(g.pointsText, '+12 points (includes 2 bonus)');
  assert.equal(g.title, 'Perek 1 · Posuk 3–5');
  assert.match(g.href, /posuk=3&endPosuk=5&marks=g$/);
  assert.equal(r.gradeText, '0/10');
  assert.equal(r.pointsText, '+0 points');
});

test('posuk: the words marked wrong are listed as read wrong or translated wrong', () => {
  const wordReview = WM.build(TEXT, [1], [1, 3]);
  const [it] = G.fromPosuk({ a: posukSub({ wordReview: Object.assign({ markedAt: 2000 }, wordReview) }) }, WM);
  assert.equal(it.hasMarks, true);
  assert.deepEqual(it.readWrong, ['בָּרָא']);
  assert.deepEqual(it.translationWrong, ['בָּרָא', 'אֵת']);
  assert.equal(it.at, 2000);
  assert.equal(it.sig, '1000|2000');
});

test('posuk: marks that no longer match the posuk text are ignored, not shown wrong', () => {
  const wordReview = WM.build('אחר טקסט', [0], []);
  const [it] = G.fromPosuk({ a: posukSub({ wordReview }) }, WM);
  assert.equal(it.hasMarks, false);
  assert.deepEqual(it.readWrong, []);
});

test('posuk: a recording id that is not a safe key is skipped', () => {
  assert.deepEqual(G.fromPosuk({ a: posukSub({ id: 'a/b' }) }, WM), []);
});

const rashiEntry = (over) => Object.assign({ status: 'approved', reviewedAt: 5000, points: 3, letterMode: true, grade: null, feedback: '',
  review: { words: ['שָׁלוֹם בּוֹקֶר'], total: 9, missed: [0], partsClean: [false, true, true, true, true], points: 3, markedAt: 5000 } }, over || {});

test('rashi: a letter-marked reading shows points of 5 and the words with a missed letter', () => {
  const [it] = G.fromRashi({ zayin: rashiEntry() }, LM);
  assert.equal(it.key, 'rashi_zayin');
  assert.equal(it.gradeText, '3 of 5 points');
  assert.equal(it.pointsText, '');
  assert.equal(it.title, 'Mission 1 (ז) words');
  assert.deepEqual(it.missedWords, ['שָׁלוֹם']);
  assert.equal(it.href, 'rashi-letters/student.html?gradeAlert=zayin');
});

test('rashi: an older approval shows the grade and 2 points; a rejection says try again; waiting and none never alert', () => {
  const items = G.fromRashi({
    'vayeira-18-1': rashiEntry({ letterMode: false, review: null, grade: 90, points: 2 }),
    bet: { status: 'rejected', reviewedAt: 6000, feedback: 'Read slower' },
    alef: { status: 'pending' }, shin: { status: 'none' }
  }, LM);
  assert.equal(items.length, 2);
  const v = items.find(i => i.key === 'rashi_vayeira-18-1'), b = items.find(i => i.key === 'rashi_bet');
  assert.equal(v.title, 'Parshas Vayeira 18:1');
  assert.equal(v.gradeText, 'Grade 90/100');
  assert.equal(v.pointsText, '+2 points');
  assert.equal(b.gradeText, 'Try again');
  assert.equal(b.note, 'Read slower');
});

test('plan: a new grade alerts once, the badge stays until it is opened, a regrade alerts again', () => {
  const [it] = G.fromPosuk({ a: posukSub() }, WM);
  let p = G.plan([it], {}, 0);
  assert.equal(p.badge.length, 1); assert.equal(p.popup.length, 1);
  p = G.plan([it], { [it.key]: { sig: it.sig, shown: true, viewed: false } }, 0);
  assert.equal(p.badge.length, 1); assert.equal(p.popup.length, 0);
  p = G.plan([it], { [it.key]: { sig: it.sig, shown: true, viewed: true } }, 0);
  assert.equal(p.badge.length, 0); assert.equal(p.popup.length, 0);
  const regraded = G.fromPosuk({ a: posukSub({ gradedAt: 9000, score: 10, status: 'gold' }) }, WM)[0];
  p = G.plan([regraded], { [it.key]: { sig: it.sig, shown: true, viewed: true } }, 0);
  assert.equal(p.badge.length, 1); assert.equal(p.popup.length, 1);
});

test('plan: grades older than the first-run window are not announced, newest first', () => {
  const now = Date.UTC(2026, 10, 29);
  const since = G.firstRunSince(now);
  assert.equal(now - since, 7 * G.DAY);
  const old = G.fromPosuk({ a: posukSub({ id: 'old', gradedAt: since - 1 }) }, WM)[0];
  const a = G.fromPosuk({ a: posukSub({ id: 'a', gradedAt: since + 10 }) }, WM)[0];
  const b = G.fromPosuk({ a: posukSub({ id: 'b', gradedAt: since + 20 }) }, WM)[0];
  const p = G.plan([old, a, b], {}, since);
  assert.deepEqual(p.popup.map(i => i.key), ['posuk_b', 'posuk_a']);
  assert.equal(G.countFor(p.badge, 'posuk'), 2);
  assert.equal(G.countFor(p.badge, 'rashi'), 0);
});

test('home page loads the alert scripts after the marks helpers, and the tool pages read the deep links', () => {
  const home = fs.readFileSync('index.html', 'utf8');
  for (const f of ['record_pesukim/posuk-word-marks-core.js', 'rashi-letters/rashi-letter-marks-core.js', 'shared/grade-alerts-core.js', 'grade-alerts.js']) {
    assert.ok(home.includes('src="' + f), f + ' is loaded on the home page');
  }
  assert.ok(home.indexOf('shared/grade-alerts-core.js') < home.indexOf('src="grade-alerts.js'));
  assert.match(fs.readFileSync('record_pesukim/student.html', 'utf8'), /get\('marks'\)/);
  assert.match(fs.readFileSync('rashi-letters/student.html', 'utf8'), /get\('gradeAlert'\)/);
});

test('opening a graded piece in the tool saves a note that clears its badge', () => {
  const sub = posukSub({ wordReview: Object.assign({ markedAt: 2000 }, WM.build(TEXT, [1], [])) });
  const [it] = G.fromPosuk({ a: sub }, WM);
  const note = G.posukSeen(sub, 7);
  assert.equal(note.key, it.key);
  assert.deepEqual(G.plan([it], { [note.key]: note.value }, 0), { badge: [], popup: [] });
  const [r] = G.fromRashi({ zayin: rashiEntry() }, LM);
  const rn = G.rashiSeen('zayin', rashiEntry(), 7);
  assert.equal(rn.key, r.key);
  assert.deepEqual(G.plan([r], { [rn.key]: rn.value }, 0), { badge: [], popup: [] });
  assert.equal(G.posukSeen(posukSub({ status: 'pending' }), 7), null);
  assert.equal(G.rashiSeen('zayin', { status: 'pending' }, 7), null);
});

test('more than 5 new grades are summarised; the tool pages mark pieces as opened', () => {
  assert.equal(G.SUMMARY_OVER, 5);
  const page = fs.readFileSync('grade-alerts.js', 'utf8');
  assert.match(page, /items\.length > Core\.SUMMARY_OVER/);
  assert.match(fs.readFileSync('record_pesukim/student.html', 'utf8'), /B3GradeSeen\.markOpened/);
  assert.match(fs.readFileSync('rashi-letters/recordings.js', 'utf8'), /markOpened/);
});

test('mishnayos: a graded Mishnah part alerts under Mishnayos Practice and opens the Mishnayos page', () => {
  const sub = posukSub({ id: 'm1', unit: 'mishnah', sefer: 'Berachos', perek: 2, startPosuk: 3, endPosuk: 3 });
  const [it] = G.fromPosuk({ a: sub, b: posukSub({ id: 'p1' }) }, WM).filter(i => i.kind === 'mishnayos');
  assert.equal(it.key, 'mishnayos_m1');
  assert.equal(it.tool, 'Mishnayos Practice');
  assert.equal(it.title, 'Berachos · Perek 2 · Mishnah part 3');
  assert.equal(it.href, 'record-mishnayos/student.html?sefer=Berachos&perek=2&posuk=3&marks=m1');
  const items = G.fromPosuk({ a: sub, b: posukSub({ id: 'p1' }) }, WM);
  assert.equal(G.countFor(items, 'mishnayos'), 1);
  assert.equal(G.countFor(items, 'posuk'), 1);
  // the note saved when the boy opens it uses the same key and signature as the alert
  assert.equal(G.posukSeen(sub, 5).key, it.key);
  assert.equal(G.posukSeen(sub, 5).value.sig, it.sig);
  const home = fs.readFileSync('grade-alerts.js', 'utf8');
  assert.match(home, /data-tile-key="record-mishnayos"/);
  const page = fs.readFileSync('record-mishnayos/student.html', 'utf8');
  assert.match(page, /get\('marks'\)/);
  assert.match(page, /grade-alerts-seen\.js/);
});
