'use strict';
// B3 ET and B3 WT get an afternoon class of their own (owner, 23 Dec 2026). 'et' and 'wt' stay the MORNING classes with all their history;
// b3_et_afternoon and b3_wt_afternoon are new. This pins what that needs: the hours, the closed break, who decides when, and Nigri.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const D = require('../class-day.js'), L = require('../shared/one-lock.js'), M = require('../class-meeting.js'), MS = require('../master-schedule.js');
const ny = (t, day = '14') => Date.parse(`2026-12-${day}T${t}:00-05:00`);   // the 14th is a Monday, the 18th a Friday
const DAYS = ['mon', 'tue', 'wed', 'thu'], yes = by => ({ on: true, at: 1, by });
// The morning times as the Class times page saves them for B3, and the times the new classes take from the Master Schedule.
const morning = (id, key) => {
  const first = MS.timesOf(key, 'first'), lockWindows = {};
  ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].forEach(d => { lockWindows[d] = first[d] || 'none'; });
  return D.timesOf(id, { settings: { classAccess: { [id]: { lockWindows } } } });
};
const CASES = [
  { id: 'et', pm: 'b3_et_afternoon', key: 'b3-et', first: '08:45', noon: '12:00', start: '12:45', end: '15:15', inAm: '09:00', gap: '12:20', inPm: '13:00' },
  { id: 'wt', pm: 'b3_wt_afternoon', key: 'b3-wt', first: '12:20', noon: '15:35', start: '16:15', end: '18:45', inAm: '13:00', gap: '15:50', inPm: '16:30' }
];
const everything = by => ({ class: { every: Object.fromEntries(['p1', 'b1', 'p2', 'b2', 'p3'].map(k => [k, { open: { tools: yes(by), recess: yes(by) } }])) } });

for (const c of CASES) {
  const am = morning(c.id, c.key), pm = MS.timesOf(c.key, 'second');
  const boy = (amRec, pmRec, classes = ['am', 'pm']) => ({ emergency: false, studentId: 's', classes: Object.fromEntries(classes.map(k => k === 'am' ? [c.id, L.withTimes(amRec, am)] : [c.pm, L.withTimes(pmRec, pm)])) });

  test(`${c.id}: the morning ends at ${c.noon}, the afternoon is ${c.start}-${c.end}, and Friday has no afternoon`, () => {
    for (const d of DAYS) {
      assert.equal(am[d][0].start, c.first); assert.equal(am[d].at(-1).end, c.noon);
      assert.equal(pm[d][0].start, c.start); assert.equal(pm[d].at(-1).end, c.end);
    }
    assert.ok(am.fri.length > 0); assert.equal(pm.fri, undefined);
    assert.equal(D.isB3(c.pm), false, 'an ordinary class with its own schedule');
  });

  test(`${c.id}: each teacher decides only in his own hours`, () => {
    const pmOnly = boy(null, everything('Hall')), amOnly = boy(everything('Cohen'), null);
    assert.equal(L.isOpen(pmOnly, 'chazara', ny(c.inPm)), true);
    assert.equal(L.isOpen(pmOnly, 'chazara', ny(c.inAm)), false, 'the afternoon plan does not reach into the morning');
    assert.equal(L.isOpen(amOnly, 'chazara', ny(c.inAm)), true);
    assert.equal(L.isOpen(amOnly, 'chazara', ny(c.inPm)), false, 'the morning plan does not reach into the afternoon');
  });

  test(`${c.id}: the break between the two classes is closed, also with both plans and an after-school time open`, () => {
    const free = { free: { every: { s: { start: '06:00', end: '22:00', open: { tools: yes('x'), recess: yes('x') } } } } };
    const o = boy({ ...everything('Cohen'), ...free }, { ...everything('Hall'), ...free });
    for (const item of ['chazara', 'checkers']) assert.equal(L.isOpen(o, item, ny(c.gap)), false, item);
    assert.equal(L.isOpen(o, 'chazara', ny(c.end.slice(0, 2) + ':59')), true, 'after his last class the after-school time counts');
  });

  test(`${c.id}: left on the old full-day times the afternoon teacher could open nothing`, () => {
    const o = boy(null, everything('Hall')); o.classes[c.id] = L.withTimes(null, D.timesOf(c.id, {}));
    assert.equal(L.isOpen(o, 'chazara', ny(c.inPm)), false, 'so the morning times must be shortened in the same step');
  });

  test(`${c.id}: a boy in both classes is taken to the one that meets now`, () => {
    const by = { [c.id]: { enabled: true, days: am }, [c.pm]: M.usualHours(c.pm) };
    assert.equal(M.pick(by, c.pm, ny(c.inAm)), c.id);
    assert.equal(M.pick(by, c.id, ny(c.inPm)), c.pm);
    assert.equal(M.pick(by, c.id, ny(c.gap)), '');
  });
}

test('Nigri: the afternoon lists point to the same Nigri classes, and hold only boys of that morning class', () => {
  const w = {}; vm.runInNewContext(fs.readFileSync(__dirname + '/../record_pesukim/weekly-nigri-roster.js', 'utf8'), { window: w });
  const R = w.WEEKLY_NIGRI_ROSTER;
  for (const [am, pm, section, title] of [['et', 'b3_et_afternoon', 'B3 ET', 'B3 ET Afternoon'], ['wt', 'b3_wt_afternoon', 'B3 WT', 'B3 WT Afternoon']]) {
    assert.equal(R.classSections[pm], section); assert.equal(R.classSections[am], section);
    assert.equal(R.classTitles[pm], title);
    for (const id of R.rosters[pm]) { assert.ok(R.rosters[am].includes(id) || id === 'nissan_eber', id); assert.ok(R.names[id], id); }
    for (const id of R.rosters[am]) assert.ok(R.rosters[pm].includes(id), id);
  }
  // The owner's spelling (23 Dec 2026), last name first like the rest. Nissan Eber is afternoon only: never on the morning list.
  assert.equal(R.names.sholom_levertov, 'Levertov Sholom'); assert.equal(R.names.nissan_eber, 'Eber Nissan');
  assert.ok(R.rosters.et.includes('sholom_levertov') && !R.rosters.et.includes('nissan_eber'));
  assert.equal(R.rosters.b3_et_afternoon.length, 13); assert.equal(R.rosters.b3_wt_afternoon.length, 6);
  // Their site names find these entries.
  const NM = require('../sync-to-nigri/nigri-name-match.js');
  assert.equal(NM.nameKey('Sholom Levertov'), NM.nameKey(R.names.sholom_levertov)); assert.equal(NM.nameKey('Nissan Eber'), NM.nameKey(R.names.nissan_eber));
  const quiz = fs.readFileSync(__dirname + '/../weekly-quiz/nigri-sync.js', 'utf8');
  assert.match(quiz, /student_314b354d2ed2417693d2747f871b116b: 'Levertov Sholom'/);
  assert.doesNotMatch(quiz, /'Eber|nissan_eber|student_1940a6f7/, 'the morning quiz list never has the afternoon-only boy');
});

test('Sholom Levertov (morning and afternoon) is on the typed-in morning lists; Nissan Eber (afternoon only) is not', () => {
  const LEVERTOV = 'student_314b354d2ed2417693d2747f871b116b', NISSAN = 'student_1940a6f742b84938b8d97d7904a51f12';
  const B = require('../assignment-center/boy-progress.js');
  assert.equal(B.inClass('et', LEVERTOV), true); assert.equal(B.inClass('et', NISSAN), false);
  const quiz = /\n  et:\{label:'B3 ET',students:\[([^\]]*)\]/.exec(fs.readFileSync(__dirname + '/../weekly-quiz/teacher.html', 'utf8'))[1];
  assert.ok(quiz.includes(LEVERTOV) && !quiz.includes(NISSAN));
});
