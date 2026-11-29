'use strict';
// Chumash chidun questions: saved once for every student, and a teacher-only
// regenerate. The Anthropic call (fetch) and Firebase are mocked.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { resolveAnswerWordSets } = require('../backend/functions/question-answer-spans.cjs');
const { authenticate } = require('../backend/functions/paid-api-core.cjs');

const text = fs.readFileSync('backend/functions/index.js', 'utf8');
const start = text.indexOf('exports.generateComprehensionQuestions =');
const end = text.indexOf('exports.gradeQuestionAnswer =', start);
const KEY = 'Vayeira_18_2_phrases_v7';
const TEACHER = { uid: 't1', email: 'simcha5770@gmail.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } };

function setup(items) {
  const db = { 'b3Games/students/s1/profile': { active: true } };
  let aiCalls = 0;
  const admin = {
    database: () => ({ ref: p => ({
      get: async () => ({ val: () => db[p] ?? null }),
      set: async v => { db[p] = JSON.parse(JSON.stringify(v)); }
    }) }),
    auth: () => ({ verifyIdToken: async t => {
      if (t === 'teacher') return TEACHER;
      if (t === 'student') return { b3StudentId: 's1' };
      throw new Error('bad');
    } })
  };
  const ctx = {
    exports: {}, onRequest: (_, handler) => handler, paidHandler: (_, __, handler) => handler,
    ANTHROPIC_API_KEY: { value: () => 'test' }, PAID_ORIGINS: [], setCors() {}, resolveAnswerWordSets,
    applyFrumBiblicalNames: x => x, console, admin, authenticatePaidApi: authenticate,
    paidCacheKey: (n, b) => n + ':' + JSON.stringify(b),
    validQuestionMirrorKey: k => typeof k === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(k) && k.endsWith('_phrases_v7'),
    fetch: async (_, opts) => {
      const body = JSON.parse(opts.body);
      const reviewing = body.max_tokens === 1200;
      if (!reviewing) aiCalls++;
      const value = reviewing ? { approvedIndices: items.map((_, i) => i) } : { items };
      return { ok: true, json: async () => ({ content: [{ type: 'text', text: JSON.stringify(value) }] }) };
    }
  };
  vm.runInNewContext(text.slice(start, end), ctx);
  return { ctx, db, calls: () => aiCalls };
}
function call(handler, req) {
  const res = { statusCode: 200, set() {}, status(n) { this.statusCode = n; return this; }, json(v) { this.value = v; return this; }, send() { return this; } };
  return Promise.resolve(handler({ method: 'POST', headers: {}, ...req }, res)).then(() => res);
}
const GOOD = [{ question: 'Who came to Sedom?', sourceFact: 'The two angels came.', expectedAnswer: 'The two angels', answerHebrewPhrases: ['שני המלאכים'] }];
const body = { posukText: 'ויבאו שני המלאכים סדמה בערב', posukTranslation: 'The two angels came to Sedom in the evening.', questionCacheKey: KEY };

test('regenerateComprehensionQuestions refuses students and anonymous callers', async () => {
  const { ctx, db, calls } = setup(GOOD);
  for (const headers of [{}, { authorization: 'Bearer student' }, { authorization: 'Bearer nobody' }]) {
    const res = await call(ctx.exports.regenerateComprehensionQuestions, { headers, body });
    assert.ok([401, 403].includes(res.statusCode), JSON.stringify(headers) + ' -> ' + res.statusCode);
  }
  assert.equal(calls(), 0);
  assert.equal(db['posukPractice/generatedQuestions/' + KEY], undefined);
});

test('regenerateComprehensionQuestions needs the question cache key', async () => {
  const { ctx, calls } = setup(GOOD);
  const res = await call(ctx.exports.regenerateComprehensionQuestions, { headers: { authorization: 'Bearer teacher' }, body: { ...body, questionCacheKey: '../bad' } });
  assert.equal(res.statusCode, 400);
  assert.equal(calls(), 0);
});

test('a teacher regeneration overwrites the shared student copy and the private cache', async () => {
  const { ctx, db, calls } = setup(GOOD);
  db['posukPractice/generatedQuestions/' + KEY] = { items: [{ question: 'OLD?' }], generatedAt: 1 };
  const res = await call(ctx.exports.regenerateComprehensionQuestions, { headers: { authorization: 'Bearer teacher' }, body });
  assert.equal(res.statusCode, 200);
  assert.equal(res.value.regenerated, true);
  assert.equal(JSON.stringify(res.value.items[0].answerWordSets), '[[1,2]]');
  assert.equal(calls(), 1);
  const saved = db['posukPractice/generatedQuestions/' + KEY];
  assert.equal(saved.items[0].question, 'Who came to Sedom?');
  assert.ok(saved.generatedAt > 1);
  assert.equal(saved.regeneratedBy, 'teacher:t1');
  const privateKey = 'b3Private/paidApiCache/generateComprehensionQuestions/generateComprehensionQuestions:' +
    JSON.stringify(body);
  assert.equal(db[privateKey].value.items[0].question, 'Who came to Sedom?');
});

test('a failed regeneration keeps the old saved set', async () => {
  const { ctx, db } = setup([]);
  db['posukPractice/generatedQuestions/' + KEY] = { items: [{ question: 'OLD?' }], generatedAt: 1 };
  const res = await call(ctx.exports.regenerateComprehensionQuestions, { headers: { authorization: 'Bearer teacher' }, body });
  assert.equal(res.statusCode, 422);
  assert.equal(db['posukPractice/generatedQuestions/' + KEY].items[0].question, 'OLD?');
});

test('the student-facing generator still works through the shared helper', async () => {
  const { ctx } = setup(GOOD);
  const res = await call(ctx.exports.generateComprehensionQuestions, { body });
  assert.equal(res.statusCode, 200);
  assert.equal(res.value.items.length, 1);
});
