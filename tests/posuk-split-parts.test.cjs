// Posuk Practice "Split into parts": where the posuk is cut, and that one send carries every part with ONE 5-point fee.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const split = require('../record_pesukim/posuk-split-parts.js');
const core = require('../backend/functions/posuk-review-core.cjs');

const BERESHIS_1_1 = 'בְּרֵאשִׁ֖ית בָּרָ֣א אֱלֹהִ֑ים אֵ֥ת הַשָּׁמַ֖יִם וְאֵ֥ת הָאָֽרֶץ׃';
const BERESHIS_1_4 = 'וַיַּ֧רְא אֱלֹהִ֛ים אֶת־הָא֖וֹר כִּי־ט֑וֹב וַיַּבְדֵּ֣ל אֱלֹהִ֔ים בֵּ֥ין הָא֖וֹר וּבֵ֥ין הַחֹֽשֶׁךְ׃';
const words = t => t.trim().split(/\s+/);

test('a posuk is cut at the esnachta first', () => {
  const parts = split.splitPosuk(BERESHIS_1_1);
  assert.equal(parts.length, 2);
  assert.match(parts[0], /אֱלֹהִ֑ים$/);       // ends on the word with the esnachta
  assert.match(parts[1], /^אֵ֥ת/);
});

test('the parts are the same words in the same order, 2 to 4 of them, never tiny', () => {
  const long = Array.from({ length: 33 }, (_, i) => 'מִלָּה' + i + (i % 7 === 6 ? '֔' : '')).join(' ');
  for(const text of [BERESHIS_1_1, BERESHIS_1_4, long]){
    const parts = split.splitPosuk(text);
    assert.ok(parts.length >= 2 && parts.length <= 4, 'parts: ' + parts.length);
    assert.deepEqual(words(parts.join(' ')), words(text));
    parts.forEach(p => assert.ok(words(p).length >= 3, 'tiny part: ' + p));
  }
  assert.equal(split.splitPosuk(long).length, 4);
});

test('a text with no trop is cut into even parts, and a very short posuk cannot be split', () => {
  const plain = Array.from({ length: 16 }, (_, i) => 'מילה' + i).join(' ');
  assert.deepEqual(split.splitPosuk(plain).map(p => words(p).length), [8, 8]);
  assert.equal(split.canSplit('אֶחָד שְׁנַיִם שְׁלֹשָׁה'), false);
  assert.equal(split.splitPosuk('אֶחָד שְׁנַיִם שְׁלֹשָׁה'), null);
  assert.equal(split.canSplit(BERESHIS_1_1), true);
});

test('a lopsided cut is balanced: Bereishis 22:6 splits into 3 parts, not 11 + 3', () => {
  const text = 'וַיִּקַּ֨ח אַבְרָהָ֜ם אֶת־עֲצֵ֣י הָעֹלָ֗ה וַיָּ֙שֶׂם֙ עַל־יִצְחָ֣ק בְּנ֔וֹ וַיִּקַּ֣ח בְּיָד֔וֹ אֶת־הָאֵ֖שׁ וְאֶת־הַֽמַּאֲכֶ֑לֶת וַיֵּלְכ֥וּ שְׁנֵיהֶ֖ם יַחְדָּֽו׃';
  const parts = split.splitPosuk(text);
  assert.deepEqual(parts.map(p => words(p).length), [7, 4, 3]);
  assert.match(parts[0], /בְּנ֔וֹ$/); assert.match(parts[1], /^וַיִּקַּ֣ח/); assert.match(parts[1], /הַֽמַּאֲכֶ֑לֶת$/); assert.match(parts[2], /^וַיֵּלְכ֥וּ/);
  assert.deepEqual(words(parts.join(' ')), words(text));
});

// ---- the server: one send, every part, one fee ----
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
const SID = 'stu1', KEY = 'Bereishis_1_1';
function setup(attemptFields){
  const init = { studentRewards: { students: { rw1: { rewardBalance: 0, name: 'Dovid' } } }, posukPractice: { attempts: { [SID]: { [KEY]: { a1: attemptFields } } } } };
  const db = fakeDb(init);
  const review = core.createPosukReview({ rtdb: db, now: () => 5_000_000, resolveRewardStudentId: async () => 'rw1',
    studentInfo: async () => ({ name: 'Dovid', classId: 'et' }), fileExists: async () => true });
  return { db, review };
}
const part = n => ({ path: `posukPractice/${SID}/${KEY}_part${n}_a1_1.webm`, mime: 'audio/webm', durationMs: 4000 });
const send = s => s.review.submit({ studentId: SID, classId: 'et', selectionKey: KEY, attemptId: 'a1', hebrewText: BERESHIS_1_1, sefer: 'Bereishis' });

test('one send carries every part in order, costs 5 points once (not per part), and waits for one grade', async () => {
  const texts = split.splitPosuk(BERESHIS_1_1);
  const s = setup({ combinedSubmitted: false, partsCount: 2, partTexts: texts, partAudio: { 2: part(2), 1: part(1) } });
  const r = await send(s);
  assert.equal(r.ok, true); assert.equal(r.pointsCharged, 5);
  const sub = s.db.root.posukPractice.submissions[SID].a1;
  assert.deepEqual(sub.partAudio.map(p => p.part), [1, 2]);
  assert.equal(sub.partsCount, 2); assert.deepEqual(sub.partTexts, texts);
  assert.equal(sub.audioStoragePath, part(1).path);
  assert.equal(sub.durationMs, 8000);
  assert.equal(s.db.root.studentRewards.students.rw1.rewardBalance, -5);
  assert.equal(s.db.root.posukPractice.reviews[SID][KEY].status, 'pending');
  // sending it again is a no-op: no second fee
  const again = await send(s);
  assert.equal(again.alreadySubmitted, true);
  assert.equal(s.db.root.studentRewards.students.rw1.rewardBalance, -5);
});

test('grading a split send works like any other: 10 is gold and locks the posuk', async () => {
  const s = setup({ partsCount: 2, partTexts: split.splitPosuk(BERESHIS_1_1), partAudio: { 1: part(1), 2: part(2) } });
  await send(s);
  const scope = { students: { [SID]: { classId: 'et', classIds: ['et'] } }, selected: 'et', owner: false };
  const g = await s.review.grade({ teacherEmail: 't@x', scope, studentId: SID, submissionId: 'a1', points: 10 });
  assert.equal(g.status, 'gold');
  assert.equal(s.db.root.studentRewards.students.rw1.rewardBalance, 5);   // -5 to send, +10 gold
});

test('a send with a part missing is refused and nothing is charged', async () => {
  const s = setup({ partsCount: 3, partTexts: ['a b c', 'd e f', 'g h i'], partAudio: { 1: part(1), 3: part(3) } });
  await assert.rejects(() => send(s), /Record every section/);
  assert.equal(s.db.root.studentRewards.students.rw1.rewardBalance, 0);
  assert.equal(s.db.root.posukPractice.submissions, undefined);
});

test('more than 40 parts, or a part outside the student\'s own folder, is refused', async () => {
  await assert.rejects(() => send(setup({ partsCount: 41, partAudio: { 1: part(1) } })), /not saved/);
  await assert.rejects(() => send(setup({ partsCount: 2, partAudio: { 1: part(1), 2: { path: 'posukPractice/someoneElse/x.webm' } } })), /does not belong to you/);
});

test('a normal one-recording send is unchanged', async () => {
  const s = setup({ combinedSubmitted: false, combinedAudioStoragePath: part(1).path, combinedAudioMimeType: 'audio/webm', combinedDurationMs: 9000 });
  const r = await send(s);
  assert.equal(r.ok, true); assert.equal(r.pointsCharged, 5);
  const sub = s.db.root.posukPractice.submissions[SID].a1;
  assert.equal(sub.partAudio, undefined); assert.equal(sub.durationMs, 9000);
});

test('the staging copy of the review core is the same file', () => {
  assert.equal(fs.readFileSync(require.resolve('../backend/functions-staging/posuk-review-core.cjs'), 'utf8'), fs.readFileSync(require.resolve('../backend/functions/posuk-review-core.cjs'), 'utf8'));
});
