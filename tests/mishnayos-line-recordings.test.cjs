// Mishnayos Practice works like Posuk Practice: one recording per line, ONE send, the teacher grades 0-10.
// The server side is the same posuk-review-core; these tests cover what is different (several line recordings).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const core = require('../backend/functions/posuk-review-core.cjs');
const stagingCore = fs.readFileSync(require.resolve('../backend/functions-staging/posuk-review-core.cjs'), 'utf8');

function fakeDb(initial = {}){
  const root = JSON.parse(JSON.stringify(initial));
  const parts = p => p.split('/').filter(Boolean);
  const read = p => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), root);
  const write = (p, v) => {
    const ks = parts(p); let o = root;
    ks.slice(0, -1).forEach(k => { if(o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; });
    if(v === null || v === undefined) delete o[ks[ks.length - 1]]; else o[ks[ks.length - 1]] = JSON.parse(JSON.stringify(v));
  };
  const snap = v => ({ val: () => (v === undefined ? null : JSON.parse(JSON.stringify(v))), exists: () => v !== undefined && v !== null });
  return { root, ref(p){ return {
    async get(){ return snap(read(p)); },
    async set(v){ write(p, v); },
    async update(v){ Object.entries(v).forEach(([k, x]) => write(p + '/' + k, x)); },
    async transaction(fn){
      const cur = read(p);
      const next = fn(cur === undefined ? null : JSON.parse(JSON.stringify(cur)));
      if(next === undefined) return { committed:false, snapshot: snap(read(p)) };
      write(p, next); return { committed:true, snapshot: snap(read(p)) };
    }
  }; } };
}

const SID = 'stu1', KEY = 'Berachos_1_2';
function setup(attemptFields){
  const init = { studentRewards: { students: { rw1: { rewardBalance: 0, name: 'Dovid' } } }, posukPractice: { attempts: { [SID]: { [KEY]: { a1: attemptFields } } } } };
  const db = fakeDb(init);
  const review = core.createPosukReview({ rtdb: db, now: () => 5_000_000, resolveRewardStudentId: async () => 'rw1',
    studentInfo: async () => ({ name: 'Dovid', classId: 'et' }), fileExists: async () => true });
  return { db, review };
}
const line = n => ({ path: `posukPractice/${SID}/${KEY}_line${n}_a1_1.webm`, mime: 'audio/webm', durationMs: 4000 });

test('one send carries every recorded line, costs 5 points once, and waits for one grade', async () => {
  const s = setup({ unit: 'mishnah', combinedSubmitted: false, combinedAudioStoragePath: line(1).path, lineAudio: { 1: line(1), 3: line(3), 2: line(2) } });
  const r = await s.review.submit({ studentId: SID, classId: 'et', selectionKey: KEY, attemptId: 'a1', hebrewText: 'מֵאֵימָתַי', sefer: 'Berachos' });
  assert.equal(r.ok, true); assert.equal(r.pointsCharged, 5);
  const sub = s.db.root.posukPractice.submissions[SID].a1;
  assert.equal(sub.unit, 'mishnah');
  assert.deepEqual(sub.lineAudio.map(l => l.line), [1, 2, 3]);
  assert.equal(sub.audioStoragePath, line(1).path);
  assert.equal(sub.durationMs, 12000);
  assert.equal(s.db.root.studentRewards.students.rw1.rewardBalance, -5);
  assert.match(s.db.root.studentRewards.pointRequests[`posuksubmit_${SID}_a1`].reason, /Mishnayos Practice submitted/);
  assert.equal(s.db.root.posukPractice.reviews[SID][KEY].status, 'pending');
});

test('grading a Mishnayos send works like Posuk Practice: 10 is gold and locks the part for a month', async () => {
  const s = setup({ unit: 'mishnah', lineAudio: { 1: line(1) } });
  await s.review.submit({ studentId: SID, classId: 'et', selectionKey: KEY, attemptId: 'a1' });
  const scope = { students: { [SID]: { classId: 'et', classIds: ['et'] } }, selected: 'et', owner: false };
  const g = await s.review.grade({ teacherEmail: 't@x', scope, studentId: SID, submissionId: 'a1', points: 10 });
  assert.equal(g.status, 'gold'); assert.equal(g.pointsTotal, 10);
  const review = s.db.root.posukPractice.reviews[SID][KEY];
  assert.equal(review.status, 'gold'); assert.equal(review.lockedUntil, 5_000_000 + 30 * 24 * 60 * 60 * 1000);
  assert.equal(s.db.root.studentRewards.students.rw1.rewardBalance, 5);   // -5 to send, +10 gold
  assert.match(s.db.root.studentRewards.pointRequests[`posukgrade_${SID}_a1_1`].reason, /Mishnayos Practice grade 10\/10/);
});

test('a Mishnayos send with no saved line recording is refused', async () => {
  const s = setup({ unit: 'mishnah', combinedSubmitted: false });
  await assert.rejects(() => s.review.submit({ studentId: SID, classId: 'et', selectionKey: KEY, attemptId: 'a1' }), /not saved/);
});

test("a line recording that is not in the student's own folder is refused", async () => {
  const s = setup({ unit: 'mishnah', lineAudio: { 1: { path: 'posukPractice/someoneElse/x.webm' } } });
  await assert.rejects(() => s.review.submit({ studentId: SID, classId: 'et', selectionKey: KEY, attemptId: 'a1' }), /does not belong to you/);
});

test('the staging copy of the review core is the same file', () => {
  assert.equal(stagingCore, fs.readFileSync(require.resolve('../backend/functions/posuk-review-core.cjs'), 'utf8'));
});
