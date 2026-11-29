const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { authenticate, reserve, LIMITS } = require('../backend/functions/paid-api-core.cjs');

function store(rows = {}) {
  const values = new Map(Object.entries(rows));
  let queue = Promise.resolve();
  return {
    values,
    get: async p => structuredClone(values.get(p) ?? null),
    tx(p, fn) {
      const result = queue.then(() => {
        const next = fn(structuredClone(values.get(p) ?? null));
        if (next !== undefined) { if (next === null) values.delete(p); else values.set(p, next); }
        return { committed: next !== undefined, snapshot: { val: () => structuredClone(values.get(p) ?? null) } };
      });
      queue = result.catch(() => {});
      return result;
    }
  };
}
const student = () => store({
  'b3Games/students/alice/profile': { active: true },
  'b3Private/passcodes/alice': { passcode: 'individual-test-passcode' }
});
const headers = { 'x-b3-student-id': 'alice', 'x-b3-student-pin': 'individual-test-passcode' };
const response = () => ({ statusCode: 200, set() {}, status(n) { this.statusCode = n; return this; }, json(v) { this.value = v; this.headersSent = true; return this; } });
function runtime(s) {
  const admin = { apps: [{}], database: () => ({ ref: p => ({
    get: async () => ({ val: () => s.values.get(p) ?? null }),
    transaction: fn => s.tx(p, fn), set: async value => s.values.set(p, value)
  }) }), auth: () => ({ verifyIdToken: async () => { throw Error('invalid'); } }) };
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync('backend/functions/paid-api.js', 'utf8'), {
    module, require: name => name === 'firebase-admin' ? admin : require(name === './paid-api-core.cjs' ? '../backend/functions/paid-api-core.cjs' : name),
    console, Buffer, Date, Map
  });
  return module.exports;
}

test('anonymous and incorrect passcode requests cannot reach paid services', async () => {
  const s = student();
  await assert.rejects(authenticate(s, () => {}, {}), e => e.code === 401);
  await assert.rejects(authenticate(s, () => {}, { ...headers, 'x-b3-student-pin': 'wrong' }), e => e.code === 401);
  assert.deepEqual(await authenticate(s, () => {}, headers), { id: 'student:alice' });
});
test('disabled central student cannot fall back to an active legacy record', async () => {
  const s = student();
  s.values.set('b3Games/students/alice/profile', { active: false });
  s.values.set('posukPractice/allowedStudents/alice', { active: true, passcode: 'individual-test-passcode' });
  await assert.rejects(authenticate(s, () => {}, headers), e => e.code === 403);
});
test('bearer tokens require an authorized verified Google teacher or active student', async () => {
  const s = student();
  const bearer = { authorization: 'Bearer test' };
  const token = { uid: 'teacher', email: 'teacher@example.test', email_verified: true, firebase: { sign_in_provider: 'google.com' } };
  await assert.rejects(authenticate(s, async () => token, bearer), e => e.code === 403);
  s.values.set('b3Games/workspaces/b3-2026/teachers/teacher', { active: true });
  assert.equal((await authenticate(s, async () => token, bearer)).id, 'teacher:teacher');
  await assert.rejects(authenticate(s, async () => ({ ...token, email_verified: false }), bearer), e => e.code === 403);
  await assert.rejects(authenticate(s, async () => { throw new Error('revoked'); }, bearer), e => e.code === 401);
  assert.equal((await authenticate(s, async () => ({ b3StudentId: 'alice' }), bearer)).id, 'student:alice');
});
test('concurrent function instances cannot exceed the shared daily allowance', async () => {
  const s = store(), now = Date.UTC(2026, 9, 8, 12);
  s.values.set('b3Private/paidApiUsage/generation', { day: '2026-10-08', month: '2026-10', dayCount: LIMITS.generation.day - 1 });
  const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => reserve(s, 'generation', { id: 'student:' + i }, 0, now)));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.ok(results.filter(r => r.status === 'rejected').every(r => r.reason.code === 429));
});
test('daily reset preserves monthly usage; monthly rollover resets characters', async () => {
  const s = store();
  s.values.set('b3Private/paidApiUsage/speech', { day: '2026-10-07', month: '2026-10', dayCount: 3000, monthChars: 999990 });
  const actor = { id: 'student:alice' };
  await assert.rejects(reserve(s, 'speech', actor, 11, Date.UTC(2026, 9, 8)), e => e.code === 429);
  await reserve(s, 'speech', actor, 10, Date.UTC(2026, 9, 8));
  await reserve(s, 'speech', actor, 20, Date.UTC(2026, 10, 1));
  assert.equal(s.values.get('b3Private/paidApiUsage/speech').monthChars, 20);
});
test('a cached shared result needs authentication and bypasses a second paid call', async () => {
  const s = student();
  let calls = 0;
  const handler = runtime(s).paidHandler('generateWeeklyQuiz', 'generation', async (req, res) => { calls++; res.status(200).json({ questions: ['test'] }); });
  const req = { method: 'POST', ip: 'test', headers, body: { sourceText: 'test source' } };
  const first = response(), second = response(), anonymous = response();
  await handler(req, first); await handler(req, second); await handler({ ...req, headers: {} }, anonymous);
  assert.equal(calls, 1); assert.equal(first.statusCode, 200); assert.equal(second.statusCode, 200); assert.equal(anonymous.statusCode, 401);
  assert.equal(s.values.get('b3Private/paidApiUsage/generation').dayCount, 1);
});
for (const category of ['generation', 'speech']) test(category + ' duplicate requests cannot clear another request\'s lock or trigger a second provider call', async () => {
  const s = student(), api = runtime(s);
  let start, finish, calls = 0;
  const started = new Promise(resolve => { start = resolve; });
  const completed = new Promise(resolve => { finish = resolve; });
  const handler = api.paidHandler(category === 'speech' ? 'synthesizeSpeech' : 'generateWeeklyQuiz', category, async (req, res) => {
    calls++; start(); await completed; res.status(200).json({ audioContent: 'test', items: ['test'] });
  });
  const req = { method: 'POST', ip: 'test', headers, body: { text: 'test' } };
  const first = response(), second = response(), third = response(), cached = response();
  const pending = handler(req, first); await started;
  await handler(req, second); await handler(req, third);
  assert.equal(second.statusCode, 409); assert.equal(third.statusCode, 409);
  finish(); await pending; await handler(req, cached);
  assert.equal(calls, 1); assert.equal(cached.statusCode, 200);
  assert.equal(s.values.get('b3Private/paidApiUsage/' + category).dayCount, 1);
});
test('repeated bad passcodes are blocked before reaching providers', async () => {
  const s = student(); let calls = 0;
  const handler = runtime(s).paidHandler('synthesizeSpeech', 'speech', async () => { calls++; });
  const req = { method: 'POST', ip: 'test', headers: { ...headers, 'x-b3-student-pin': 'wrong' }, body: { text: 'test' } };
  for (let n = 0; n < 20; n++) { const r = response(); await handler(req, r); assert.equal(r.statusCode, 401); }
  const r = response(); await handler(req, r); assert.equal(r.statusCode, 429); assert.equal(calls, 0);
});
test('students cannot invoke the restored teacher-only picture helper', async () => {
  const s = student(); let calls = 0;
  const handler = runtime(s).paidHandler('generateShorashimArt', 'generation', async () => { calls++; });
  const r = response(); await handler({ method: 'POST', ip: 'test', headers, body: { items: [] } }, r);
  assert.equal(r.statusCode, 403); assert.equal(calls, 0);
});
test('browser keeps student identity per tab and never sends credentials to other URLs', async () => {
  const data = new Map([['b3Games_studentId', 'alice'], ['b3Games_classPin', 'individual-test-passcode']]);
  let sent;
  const window = { location: { pathname: '/B3-games/record_pesukim/student.html' },
    firebase: { auth: () => ({ currentUser: { getIdToken: async () => 'teacher-token' } }) },
    fetch: async (url, options) => { sent = options; return { ok: true }; } };
  vm.runInNewContext(fs.readFileSync('paid-api.js', 'utf8'), { window, Headers, sessionStorage: { getItem: k => data.get(k) } });
  const url = 'https://us-central1-b3-games.cloudfunctions.net/synthesizeSpeech';
  await window.B3PaidApi.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
  assert.equal(sent.headers.get('X-B3-Student-Id'), 'alice'); assert.equal(sent.headers.get('Authorization'), null);
  await assert.rejects(window.B3PaidApi.fetch('https://example.test/synthesizeSpeech', {}));
  window.location.pathname = '/B3-games/weekly-quiz/teacher.html';
  await window.B3PaidApi.fetch(url, { method: 'POST' });
  assert.equal(sent.headers.get('Authorization'), 'Bearer teacher-token'); assert.equal(sent.headers.get('X-B3-Student-Pin'), null);
});
test('translation results populate the student cache, including existing private results', async () => {
  const s = student(); let calls = 0;
  const levels = [{ chunks: [{ hebrew: 'שלום', translations: ['peace'] }] }];
  const handler = runtime(s).paidHandler('generateTranslationChunks', 'generation', async (req, res) => {
    calls++; res.status(200).json({ levels });
  });
  const req = { method: 'POST', ip: 'test', headers, body: { posukText: 'שלום', posukTranslation: 'peace' } };
  await handler(req, response());
  const key = 'Vayeira_19_1', path = 'posukPractice/translationChunks/' + key;
  await handler({ ...req, body: { ...req.body, translationCacheKey: key } }, response());
  assert.equal(calls, 1);
  assert.deepEqual(s.values.get(path).levels, levels);
  s.values.delete(path);
  await handler({ ...req, headers: {}, body: { ...req.body, translationCacheKey: key } }, response());
  assert.equal(s.values.has(path), false);
});
test('empty comprehension results cannot permanently block generation retries',async()=>{
 const s=student();let calls=0;
 const req={method:'POST',ip:'test',headers,body:{posukText:'test'}};
 const {hash}=require('../backend/functions/paid-api-core.cjs');
 const key=hash('generateComprehensionQuestions:phrases_v7:'+JSON.stringify(req.body));
 s.values.set('b3Private/paidApiCache/generateComprehensionQuestions/'+key,{value:{items:[]}});
 const handler=runtime(s).paidHandler('generateComprehensionQuestions','generation',async(req,res)=>{
  calls++;res.status(200).json({items:calls===1?[]:[{question:'Who?'}]});
 });
 await handler(req,response());await handler(req,response());await handler(req,response());
 assert.equal(calls,2);
});

// Spoken AI grading switch: off unless b3Private/settings/spokenAiGrading is true.
const SPOKEN = ['gradeComprehension', 'gradeTranslationChunk', 'gradeMishnahTranslationChunk', 'gradeMishnahExplanation'];
const spokenReq = { method: 'POST', ip: 'test', headers, body: {} };
for (const name of SPOKEN) {
  test(name + ' does nothing and costs nothing while the spoken AI grading switch is off', async () => {
    const s = student(); let calls = 0;
    const res = response();
    await runtime(s).paidHandler(name, 'grading', async () => { calls++; })(spokenReq, res);
    assert.equal(calls, 0);
    assert.equal(res.statusCode, 200);
    assert.equal(res.value.aiGrading, 'off');
    assert.equal(res.value.verdict, 'teacher_review');
    assert.equal(s.values.has('b3Private/paidApiUsage/grading'), false, 'no paid usage is reserved');
  });
}
test('anything other than true keeps spoken AI grading off', async () => {
  for (const value of [false, 'true', 1, 'on', {}]) {
    const s = student(); let calls = 0;
    s.values.set('b3Private/settings/spokenAiGrading', value);
    await runtime(s).paidHandler('gradeComprehension', 'grading', async () => { calls++; })(spokenReq, response());
    assert.equal(calls, 0, String(value));
  }
});
test('setting the switch to true turns spoken AI grading back on', async () => {
  const s = student(); let calls = 0;
  s.values.set('b3Private/settings/spokenAiGrading', true);
  const res = response();
  await runtime(s).paidHandler('gradeMishnahExplanation', 'grading', async (req, r) => { calls++; r.status(200).json({ verdict: 'correct' }); })(spokenReq, res);
  assert.equal(calls, 1);
  assert.equal(res.value.verdict, 'correct');
});
test('the switch does not touch tapped-word grading, generation, speech, Weekly Quiz or Shorashim art', async () => {
  for (const [name, category] of [['gradeQuestionAnswer', 'grading'], ['gradeMishnahQuestionAnswer', 'grading'],
    ['generateTranslationChunks', 'generation'], ['generateWeeklyQuiz', 'generation'], ['synthesizeSpeech', 'speech']]) {
    const s = student(); let calls = 0;
    const body = category === 'speech' ? { text: 'hello' } : {};
    await runtime(s).paidHandler(name, category, async (req, r) => { calls++; r.status(200).json({ ok: true }); })({ ...spokenReq, body }, response());
    assert.equal(calls, 1, name);
  }
});
test('a switch that cannot be read stays off', async () => {
  const s = student(); let calls = 0;
  const api = (() => {
    const admin = { apps: [{}], database: () => ({ ref: () => ({ get: async () => { throw Error('down'); } }) }), auth: () => ({}) };
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync('backend/functions/paid-api.js', 'utf8'), {
      module, require: n => n === 'firebase-admin' ? admin : require(n === './paid-api-core.cjs' ? '../backend/functions/paid-api-core.cjs' : n),
      console: { error() {}, log() {} }, Buffer, Date, Map });
    return module.exports;
  })();
  await api.paidHandler('gradeComprehension', 'grading', async () => { calls++; })(spokenReq, response());
  assert.equal(calls, 0);
});
test('student pages show a teacher-will-mark message instead of a score when AI grading is off', () => {
  for (const page of ['record_pesukim/student.html', 'record-mishnayos/student.html']) {
    const html = fs.readFileSync(page, 'utf8');
    for (const text of ["teacher_review: '📤 Sent to your teacher'", "verdict === 'teacher_review'", 'your teacher will mark them'])
      assert.ok(html.includes(text), page + ' is missing: ' + text);
  }
});

test('comprehension questions are mirrored once to the student-readable path and reused by the next student', async () => {
  const s = student(); let calls = 0;
  const key = 'Vayeira_18_2_phrases_v7';
  const body = { posukText: 't', posukTranslation: 'x', questionCacheKey: key };
  const mod = runtime(s);
  const handler = mod.paidHandler('generateComprehensionQuestions', 'generation', async (req, res) => { calls++; res.status(200).json({ items: [{ question: 'Who?' }] }); });
  await handler({ method: 'POST', ip: 'a', headers, body }, response());
  assert.equal(s.values.get('posukPractice/generatedQuestions/' + key).items[0].question, 'Who?');
  await handler({ method: 'POST', ip: 'b', headers, body }, response());
  assert.equal(calls, 1, 'second student reuses the saved set');
  // the mirror key is metadata, it does not change the private cache key
  assert.equal(mod.paidCacheKey('generateComprehensionQuestions', body), mod.paidCacheKey('generateComprehensionQuestions', { posukText: 't', posukTranslation: 'x' }));
  // a bad key never writes a student-readable path
  const s2 = student();
  await runtime(s2).paidHandler('generateComprehensionQuestions', 'generation', async (req, res) => { res.status(200).json({ items: [{ question: 'Q?' }] }); })
    ({ method: 'POST', ip: 'c', headers, body: { ...body, questionCacheKey: '../x_phrases_v7' } }, response());
  assert.equal([...s2.values.keys()].some(k => k.startsWith('posukPractice/')), false);
});
