// A comment with any grade in Posuk Practice Marking (not only with a redo): what the server saves and what the boy is shown.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const core = require('../backend/functions/posuk-review-core.cjs');
const alerts = require('../shared/grade-alerts-core.js');

const SID = 'stu1', KEY = 'Vayeitzei_29_5';
function setup(){
  const root = { studentRewards: { students: { rw1: { rewardBalance: 0, name: 'Dovid' } } },
    posukPractice: { attempts: { [SID]: { [KEY]: { a1: { combinedAudioStoragePath: `posukPractice/${SID}/a1.webm` } } } } } };
  const copy = v => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));
  const at = p => p.split('/').filter(Boolean);
  const read = p => at(p).reduce((o, k) => (o == null ? undefined : o[k]), root);
  const write = (p, v) => {
    const ks = at(p), last = ks.pop(), o = ks.reduce((x, k) => (x[k] && typeof x[k] === 'object' ? x[k] : (x[k] = {})), root);
    if(v === null || v === undefined) delete o[last]; else o[last] = copy(v);
  };
  const snap = v => ({ val: () => copy(v), exists: () => v !== undefined && v !== null });
  const rtdb = { ref: p => ({
    get: async () => snap(read(p)), set: async v => write(p, v),
    update: async v => Object.entries(v).forEach(([k, x]) => write(p + '/' + k, x)),
    transaction: async fn => { const next = fn(copy(read(p))); if(next === undefined) return { committed: false, snapshot: snap(read(p)) }; write(p, next); return { committed: true, snapshot: snap(read(p)) }; }
  }) };
  let t = 1_000_000;
  const review = core.createPosukReview({ rtdb, now: () => (t += 1000), resolveRewardStudentId: async () => 'rw1', studentInfo: async () => ({}), fileExists: async () => true });
  const ids = { studentId: SID, submissionId: 'a1' };
  return { sub: () => read(`posukPractice/submissions/${SID}/a1`), balance: () => read('studentRewards/students/rw1/rewardBalance'),
    send: () => review.submit({ studentId: SID, classId: 'et', selectionKey: KEY, attemptId: 'a1', hebrewText: 'x', sefer: 'Bereishis' }),
    grade: o => review.grade({ teacherEmail: 't@x', ...ids, ...o }), comment: text => review.saveComment({ ...ids, comment: text }) };
}
const alertOf = sub => alerts.fromPosuk({ a1: sub }, null)[0];

for(const points of [0, 7, 10]) test(`a comment with a plain ${points}/10 is saved and shown to the boy with his grade`, async () => {
  const s = setup(); await s.send();
  await s.grade({ points, comment: '  Very <b>clear</b> reading  ' });
  assert.equal(s.sub().teacherNote, 'Very bclear/b reading');
  assert.equal(s.sub().score, points); assert.equal(s.sub().redo, false);
  assert.equal(alertOf(s.sub()).note, 'Very bclear/b reading');
});

test('the comment is optional, and an older page that does not send one never wipes it', async () => {
  const s = setup(); await s.send();
  await s.grade({ points: 7 });
  assert.equal(s.sub().teacherNote ?? null, null);
  await s.grade({ points: 7, comment: 'Nice' });
  await s.grade({ points: 8 });
  assert.equal(s.sub().teacherNote, 'Nice');
  await s.grade({ points: 8, comment: '' });
  assert.equal(s.sub().teacherNote ?? null, null);
});

test('a comment added later changes only the comment: grade, points, lock and date stay, and the boy is told once', async () => {
  const s = setup(); await s.send(); await s.grade({ points: 10 });
  const before = s.sub(), paid = s.balance(), first = alertOf(before);
  await s.comment('Beautiful');
  const { teacherNote, commentedAt, ...rest } = s.sub();
  const { teacherNote: _none, ...old } = before;
  assert.deepEqual(rest, old); assert.equal(s.balance(), paid);
  assert.equal(teacherNote, 'Beautiful'); assert.ok(commentedAt > before.gradedAt);
  assert.notEqual(alertOf(s.sub()).sig, first.sig, 'a new alert');
  assert.equal(alerts.posukSeen(s.sub(), 1).value.sig, alertOf(s.sub()).sig, 'opening the posuk clears it');
  const sig = alertOf(s.sub()).sig;
  await s.comment('Beautiful'); await s.comment('');
  assert.equal(alertOf(s.sub()).sig, sig, 'the same comment, or taking it away, does not alert again');
  assert.equal(alertOf(s.sub()).note, '');
});

test('a comment alone never grades a waiting recording', async () => {
  const s = setup(); await s.send();
  await assert.rejects(s.comment('Hi'), /grade first/);
  assert.equal(s.sub().status, 'pending');
});

test('both function folders and the pages are wired', () => {
  for(const dir of ['functions', 'functions-staging']){
    const api = fs.readFileSync(`backend/${dir}/student-rewards-auto-award.js`, 'utf8');
    assert.match(api, /action==="posuk-comment"/);
    // A class teacher may use it, not only the owner, and it is checked against his own students.
    assert.match(/const actions=\[[^\]]*\]/.exec(api)[0], /'posuk-comment'/);
    assert.match(api, /action==='posuk-comment'\|\|[^{]*return; \/\/ posuk-review-core checks the student/);
    assert.match(api, /comment:body\.comment\}\)/);
  }
  assert.equal(fs.readFileSync('backend/functions/posuk-review-core.cjs', 'utf8'), fs.readFileSync('backend/functions-staging/posuk-review-core.cjs', 'utf8'));
  const teacher = fs.readFileSync('record_pesukim/teacher.html', 'utf8');
  const box = /<input type="text" class="redo-note"[^>]*>/.exec(teacher)[0];
  assert.match(box, /Comment for him \(optional\)/); assert.doesNotMatch(box, / hidden/);
  assert.match(teacher, /action:'posuk-comment'/);
  for(const p of ['record_pesukim', 'record-mishnayos']) assert.equal(fs.readFileSync(p + '/student.html', 'utf8').split('Your teacher wrote: “').length - 1, 2, 'gold shows the comment too');
});
