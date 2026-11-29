#!/usr/bin/env node
/* Runs the REAL Mishnayos חידון answer grader (gradeMishnahQuestionAnswer, same prompt and code as production) on 10 tapped answers
   with two models and prints them side by side. Needs your own key in the environment; nothing is written anywhere:
     $env:ANTHROPIC_API_KEY='sk-ant-...'; node scripts/compare-mishnah-grading.cjs [oldModel] [newModel] */
const path = require('path'), Module = require('module');
const key = process.env.ANTHROPIC_API_KEY;
if (!key) { console.error('Set ANTHROPIC_API_KEY first.'); process.exit(1); }
const OLD = process.argv[2] || 'claude-sonnet-4-6', NEW = process.argv[3] || 'claude-haiku-4-5-20251001';
const core = require('../backend/functions/mishnayos-practice-core.cjs');
const sec = core.resolveSection('berachos', 1, 1), words = core.hebrewWords(sec.hebrew);
const r = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const CASES = [
  ['Until when does Rabbi Eliezer say the Shema may be read in the evening?', r(10, 13), 'correct'],
  ['Until when does Rabbi Eliezer say the Shema may be read in the evening?', r(19, 20), 'incorrect (that is the Sages)'],
  ['Who says the Shema may be read until midnight?', r(17, 18), 'correct'],
  ['Who says the Shema may be read until midnight?', r(21, 22), 'incorrect (Rabban Gamliel)'],
  ['Until when does Rabban Gamliel say the Shema may be read?', r(25, 27), 'correct'],
  ['Until when does Rabban Gamliel say the Shema may be read?', r(26, 27), 'correct (shorter tap)'],
  ['What did his sons say when they came back?', r(35, 38), 'correct'],
  ['What did his sons say when they came back?', r(28, 32), 'incorrect (unrelated)'],
  ['Who said until the end of the first watch?', r(15, 16), 'correct'],
  ['From what time may the Shema be recited in the evening?', r(5, 9), 'correct'],
];
const fakeAdmin = { apps: [1], initializeApp() {}, database: () => ({ ref: () => ({ get: async () => ({ val: () => null }) }) }), auth: () => ({}) };
const origLoad = Module._load;
Module._load = function (request) {
  if (request === 'firebase-admin') return fakeAdmin;
  if (request === 'firebase-functions/v2/https') return { onRequest: (_, h) => h };
  if (request === './paid-api') return { paidHandler: (_, __, h) => h, ALLOWED_ORIGINS: [] };
  return origLoad.apply(this, arguments);
};
function load(model) {
  process.env.MISHNAH_ANSWER_MODEL = model;
  const p = path.join(__dirname, '../backend/functions/mishnayos-practice.js'); delete require.cache[p];
  return require(p)({ ANTHROPIC_API_KEY: { value: () => key }, setCors() {}, parseMultipart: async () => ({}), transcribeAudio: async () => '' }).gradeMishnahQuestionAnswer;
}
const call = (h, body) => new Promise(resolve => { const res = { status() { return this; }, json(v) { resolve(v); }, set() {}, send() { resolve({}); } }; h({ method: 'POST', headers: {}, body }, res); });
(async () => {
  const hOld = load(OLD), hNew = load(NEW);
  let agree = 0;
  for (const [i, [q, sel, expect]] of CASES.entries()) {
    const body = { maseches: 'berachos', perek: 1, section: 1, question: q, selectionIndices: sel, questionIndex: 0 };
    const [a, b] = await Promise.all([call(hOld, body), call(hNew, body)]);
    if (a.verdict === b.verdict) agree++;
    console.log(`\n#${i + 1} Q: ${q}\n   tapped: ${sel.map(n => words[n]).join(' ')}   (expected: ${expect})\n   OLD ${OLD}: ${a.verdict || a.error} — ${a.feedback || ''}\n   NEW ${NEW}: ${b.verdict || b.error} — ${b.feedback || ''}`);
  }
  console.log(`\nSame verdict on ${agree} of ${CASES.length}.`);
})();
