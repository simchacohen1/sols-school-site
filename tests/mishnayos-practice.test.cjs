'use strict';
// Mishnayos Practice (issue #634): the Silverstein translation is the teacher's
// answer key and must never reach a student. These tests check the data files,
// the pure helpers, the student page, and the Cloud Function handlers (with
// Firebase and the AI provider mocked).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const HE = require(path.join(ROOT, 'record-mishnayos/data/berachos.he.json'));
const EN = require(path.join(ROOT, 'backend/functions/_answer-key/mishnayos/berachos.en.json'));
const core = require(path.join(ROOT, 'backend/functions/mishnayos-practice-core.cjs'));
const studentHtml = fs.readFileSync(path.join(ROOT, 'record-mishnayos/student.html'), 'utf8');

test('the public Hebrew file has all 9 perakim of Berachos and no English', () => {
  assert.equal(HE.perakim.length, 9);
  assert.equal(HE.perakim.reduce((n, p) => n + p.mishnayos.length, 0), 57);
  const raw = JSON.stringify(HE.perakim);
  assert.ok(!/[A-Za-z]{4,}/.test(raw.replace(/"(mishnah|text|lines|sections|perek|name|mishnayos)"/g, '')),
    'no English words in the public Hebrew data');
  assert.ok(!fs.readdirSync(path.join(ROOT, 'record-mishnayos/data')).some(f => /\.en\./.test(f)),
    'the English answer key is not in the website folder');
});

// GitHub Pages (legacy Jekyll build) publishes the whole repository except
// paths with a folder or file name starting with "_" or ".". The English
// answer key must sit under such a folder so it is not downloadable from the
// website (issue #674: it used to be served from backend/functions/data/).
test('the English answer key is never in a folder GitHub Pages publishes', () => {
  const found = [];
  (function walk(dir, rel){
    for(const ent of fs.readdirSync(dir, { withFileTypes:true })){
      if(/^[._]/.test(ent.name) || ent.name === 'node_modules') continue;
      const r = rel ? rel + '/' + ent.name : ent.name;
      if(/^preview-/.test(r)) continue; // old preview copies, not this tool's data
      if(ent.isDirectory()) walk(path.join(dir, ent.name), r);
      else if(/\.en\.json$/.test(ent.name) && /mishn/i.test(r)) found.push(r);
    }
  })(ROOT, '');
  assert.deepEqual(found, [], 'Silverstein English would be public at funtorahtools.com/' + found[0]);
  assert.ok(path.relative(ROOT, require.resolve(path.join(ROOT, 'backend/functions/_answer-key/mishnayos/berachos.en.json')))
    .split(path.sep).some(part => part.startsWith('_')));
});

test('every Mishnah\'s lines and sections cover its whole text exactly', () => {
  HE.perakim.forEach(p => p.mishnayos.forEach(m => {
    assert.equal(m.lines.join(' '), m.text);
    const joined = m.sections.map(([a, b]) => m.lines.slice(a, b).join(' ')).join(' ');
    assert.equal(joined, m.text, `Berachos ${p.perek}:${m.mishnah}`);
    m.sections.forEach(([a, b]) => assert.ok(b > a));
  }));
});

test('server answer key matches the public Hebrew section by section', () => {
  HE.perakim.forEach((p, pi) => p.mishnayos.forEach((m, mi) => {
    const en = EN.perakim[pi].mishnayos[mi];
    assert.ok(en.translation.length > 20, `translation for ${p.perek}:${m.mishnah}`);
    assert.ok(!en.translation.includes('['), 'Bartenura brackets removed from the plain translation');
    assert.deepEqual(en.sections, m.sections.map(([a, b]) => m.lines.slice(a, b).join(' ')));
  }));
});

test('sections are numbered straight through a perek', () => {
  const s = core.resolveSection('berachos', 1, 4);
  assert.equal(s.key, 'Berachos_1_4');
  assert.equal(s.mishnah, 2);
  assert.equal(s.part, 1);
  assert.equal(core.resolveSection('berachos', 1, 999), null);
  assert.equal(core.resolveSection('notamasechta', 1, 1), null);
});

test('public views strip the hidden English', () => {
  const levels = [{ chunks: [{ hebrew: 'מֵאֵימָתַי', english: ['From when'] }] }];
  assert.deepEqual(core.publicTranslationLevels(levels), [{ chunks: [{ hebrew: 'מֵאֵימָתַי' }] }]);
  const items = [{ question: 'Q?', expectedAnswer: 'secret', sourceFact: 'secret', answerHebrewPhrases: ['א'], answerWordSets: [[0]] }];
  const pub = core.publicQuestionItems(items)[0];
  assert.equal(pub.expectedAnswer, undefined);
  assert.equal(pub.sourceFact, undefined);
});

test('chunk levels must tile the exact section', () => {
  const s = core.resolveSection('berachos', 1, 4);
  const words = s.hebrew.split(' ');
  const good = [{ chunks: [{ hebrew: words.slice(0, 3).join(' '), english: ['x'] }, { hebrew: words.slice(3).join(' '), english: ['y'] }] },
    { chunks: [{ hebrew: s.hebrew, english: ['z'] }] }];
  assert.ok(core.validTranslationLevels(good, s.hebrew));
  const missing = [{ chunks: [{ hebrew: words.slice(1).join(' '), english: ['x'] }] }];
  assert.ok(!core.validTranslationLevels(missing, s.hebrew));
});

test('feedback that quotes the hidden translation is detected', () => {
  const t = 'From which time may the Shema be recited in the evenings?';
  assert.ok(core.feedbackLeaksTranslation('It means from which time may the Shema be recited.', t));
  assert.ok(!core.feedbackLeaksTranslation('Look again at the first word.', t));
});

test('the student page never fetches Sefaria or sends a translation', () => {
  assert.ok(!/sefaria\.org\/api/.test(studentHtml), 'no live Sefaria calls');
  assert.ok(!/acceptedTranslations/.test(studentHtml), 'chunk English is never sent from the browser');
  assert.ok(!/formData\.append\('posukTranslation'/.test(studentHtml));
  assert.ok(!/posukTranslation:\s*\(part/.test(studentHtml));
  assert.ok(/generateMishnahTranslationChunks/.test(studentHtml));
  assert.ok(/'posukPractice\/mishnayos\/attempts\/'/.test(studentHtml));
  // Since the Posuk-style recording (one clip per line, one send) the draft lines live where the shared send function reads them.
  const sharedAttempts = studentHtml.match(/'posukPractice\/attempts\//g) || [];
  assert.ok(sharedAttempts.length >= 1 && sharedAttempts.length <= 4, 'only the line-recording code uses the shared attempts path');
});

/* ---------- Cloud Function handlers, with Firebase + AI mocked ---------- */
function loadHandlers({ aiReplies, dbInit = {}, tokens = {} }) {
  const dbData = JSON.parse(JSON.stringify(dbInit));
  const get = p => p.split('/').reduce((o, k) => (o == null ? undefined : o[k]), dbData);
  const set = (p, v) => {
    const keys = p.split('/'); const last = keys.pop(); let o = dbData;
    keys.forEach(k => { o = o[k] ??= {}; }); o[last] = JSON.parse(JSON.stringify(v));
  };
  const fakeAdmin = { apps: [1], initializeApp() {}, database: () => ({ ref: p => ({ get: async () => ({ val: () => get(p) ?? null }), set: async v => set(p, v),
    remove: async () => { const keys = p.split('/'); const last = keys.pop(); const o = keys.reduce((a, k) => (a == null ? undefined : a[k]), dbData); if (o) delete o[last]; } }) }),
    auth: () => ({ verifyIdToken: async t => { if (!tokens[t]) throw new Error('bad token'); return tokens[t]; } }) };
  const replies = [...aiReplies];
  const prompts = [];
  global.fetch = async (url, opts) => {
    prompts.push(JSON.parse(opts.body));
    const value = replies.shift();
    return { ok: true, json: async () => ({ content: [{ type: 'text', text: JSON.stringify(value) }] }) };
  };
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'firebase-admin') return fakeAdmin;
    if (request === 'firebase-functions/v2/https') return { onRequest: (_, h) => h };
    if (request === './paid-api') return { paidHandler: (_, __, h) => h, ALLOWED_ORIGINS: [], paidCacheKey: (n, b) => n + ':' + JSON.stringify(b) };
    return origLoad.apply(this, arguments);
  };
  const modPath = path.join(ROOT, 'backend/functions/mishnayos-practice.js');
  delete require.cache[modPath];
  let factory;
  try { factory = require(modPath); } finally { Module._load = origLoad; }
  const handlers = factory({
    ANTHROPIC_API_KEY: { value: () => 'test' }, setCors() {},
    parseMultipart: async req => req.multipart,
    transcribeAudio: async (_b, _f, _e, opts) => opts && opts.nameAware ? { transcript: req0.said, segments: [], nameHints: [] } : req0.said
  });
  const req0 = { said: '' };
  return { handlers, dbData, prompts, req0 };
}
function call(handler, req) {
  return new Promise(resolve => {
    const res = { statusCode: 200, status(n) { this.statusCode = n; return this; }, json(v) { this.value = v; resolve(this); return this; }, send() { resolve(this); return this; }, set() {} };
    Promise.resolve(handler({ method: 'POST', headers: {}, ...req }, res));
  });
}

test('chunk generation returns Hebrew only and keeps the English in the teacher answer key', async () => {
  const s = core.resolveSection('berachos', 1, 4);
  const w = s.hebrew.split(' ');
  const levels = [{ chunks: [{ hebrew: w.slice(0, 4).join(' '), english: ['SECRET ONE'] }, { hebrew: w.slice(4).join(' '), english: ['SECRET TWO'] }] },
    { chunks: [{ hebrew: s.hebrew, english: ['SECRET ALL'] }] }];
  const { handlers, dbData, prompts } = loadHandlers({ aiReplies: [{ levels }] });
  const res = await call(handlers.generateMishnahTranslationChunks, { body: { maseches: 'berachos', perek: 1, section: 4 } });
  assert.equal(res.statusCode, 200);
  assert.ok(!JSON.stringify(res.value).includes('SECRET'), 'student response has no English');
  assert.ok(prompts[0].messages[0].content.includes(s.translation.slice(0, 30)), 'AI is grounded in Silverstein');
  const pub = dbData.posukPractice.mishnayos.translationChunks.Berachos_1_4;
  assert.ok(!JSON.stringify(pub).includes('SECRET'));
  assert.ok(JSON.stringify(dbData.posukPractice.mishnayos.answerKey.translationChunks.Berachos_1_4).includes('SECRET ONE'));
});

test('question generation hides expected answers from students', async () => {
  const s = core.resolveSection('berachos', 1, 1);
  const phrase = s.hebrew.split(' ').slice(0, 1).join(' ');
  const { handlers, dbData } = loadHandlers({ aiReplies: [{ items: [{ question: 'When may Shema be said?', expectedAnswer: 'SECRET ANSWER', sourceFact: 'SECRET FACT', answerHebrewPhrases: [phrase] }] }] });
  const res = await call(handlers.generateMishnahQuestions, { body: { maseches: 'berachos', perek: 1, section: 1 } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.value.items.length, 1);
  assert.deepEqual(res.value.items[0].answerWordSets, [[0]]);
  assert.ok(!JSON.stringify(res.value).includes('SECRET'));
  assert.ok(!JSON.stringify(dbData.posukPractice.mishnayos.generatedQuestions).includes('SECRET'));
  assert.ok(JSON.stringify(dbData.posukPractice.mishnayos.answerKey.generatedQuestions).includes('SECRET ANSWER'));
});

test('a failed question generation is a 422 so the page uses its fallback question', async () => {
  const { handlers } = loadHandlers({ aiReplies: [{ items: [{ question: 'Q?', expectedAnswer: 'a', sourceFact: 'f', answerHebrewPhrases: ['לא בפסוק'] }] }] });
  const res = await call(handlers.generateMishnahQuestions, { body: { maseches: 'berachos', perek: 1, section: 1 } });
  assert.equal(res.statusCode, 422);
});

test('grading replaces feedback that would reveal the hidden translation', async () => {
  const s = core.resolveSection('berachos', 1, 1);
  const leaking = 'It means: ' + s.translation.split(' ').slice(0, 10).join(' ');
  const { handlers } = loadHandlers({ aiReplies: [{ verdict: 'incorrect', feedback: leaking, answerHebrewPhrases: [] }] });
  const res = await call(handlers.gradeMishnahQuestionAnswer, { body: { maseches: 'berachos', perek: 1, section: 1, question: 'Who?', selectionIndices: [0] } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.value.verdict, 'incorrect');
  assert.ok(!res.value.feedback.includes(s.translation.split(' ').slice(0, 6).join(' ')));
});

test('a translation piece is graded against the server answer key, not the request', async () => {
  const s = core.resolveSection('berachos', 1, 4);
  const w = s.hebrew.split(' ');
  const levels = [{ chunks: [{ hebrew: w.slice(0, 4).join(' '), english: ['KEYED ANSWER'] }, { hebrew: w.slice(4).join(' '), english: ['b'] }] },
    { chunks: [{ hebrew: s.hebrew, english: ['c'] }] }];
  const { handlers, prompts, req0 } = loadHandlers({
    aiReplies: [{ verdict: 'correct', feedback: 'You got it!' }],
    dbInit: { posukPractice: { mishnayos: { answerKey: { translationChunks: { Berachos_1_4: { version: 'c_v1', levels } } } } } }
  });
  req0.said = 'whatever he said';
  const res = await call(handlers.gradeMishnahTranslationChunk, { multipart: {
    fields: { maseches: 'berachos', perek: '1', section: '4', chunkHebrew: w.slice(0, 4).join(' '), levelIndex: '0', chunkIndex: '0', acceptedTranslations: '["FAKE"]' },
    audioBuffer: Buffer.from('x'), audioFilename: 'a.webm' } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.value.verdict, 'correct');
  assert.ok(prompts[0].messages[0].content.includes('KEYED ANSWER'));
  assert.ok(!prompts[0].messages[0].content.includes('FAKE'), 'browser-sent answers are ignored');
});

/* ---------- all 63 masechtos ---------- */
const CATALOG = require(path.join(ROOT, 'record-mishnayos/data/masechtos.json'));

test('the catalog lists 63 masechtos in seder order, with an identical copy for the Cloud Functions', () => {
  assert.equal(CATALOG.length, 63);
  assert.deepEqual(CATALOG, require(path.join(ROOT, 'backend/functions/_answer-key/mishnayos/masechtos.json')));
  assert.deepEqual([...new Set(CATALOG.map(m => m.seder))], ['Zeraim', 'Moed', 'Nashim', 'Nezikin', 'Kodashim', 'Tahorot']);
  assert.equal(new Set(CATALOG.map(m => m.key)).size, 63, 'keys are unique');
  assert.equal(new Set(CATALOG.map(m => m.english.replace(/[^A-Za-z0-9]/g, ''))).size, 63, 'section-key labels are unique');
  CATALOG.forEach(m => {
    assert.match(m.key, /^[a-z]+$/);
    assert.ok(m.hebrew && m.sederHebrew && m.sefariaTitle && m.perakim > 0, m.key);
    assert.equal(m.file, m.key + '.he.json');
  });
  assert.ok(CATALOG.some(m => m.sefariaTitle === 'Pirkei Avot'));
});

test('every masechta resolves a section with a safe key and matching public/server data', () => {
  CATALOG.forEach(m => {
    const he = require(path.join(ROOT, 'record-mishnayos/data', m.file));
    assert.equal(he.perakim.length, m.perakim, m.key);
    const s = core.resolveSection(m.key, 1, 1);
    assert.ok(s, m.key + ' section 1:1');
    assert.match(s.key, /^[A-Za-z0-9]+_1_1$/, m.key);
    assert.equal(s.maseches, m.key);
    assert.ok(s.hebrew.length > 2, m.key);
    // The student's Hebrew and the server's Hebrew are the same words.
    const m1 = he.perakim[0].mishnayos[0];
    const [a, b] = m1.sections[0];
    assert.equal(s.hebrew, m1.lines.slice(a, b).join(' '), m.key);
    // Last perek, last section resolves too.
    const last = core.sectionsOfPerek(m.key, m.perakim);
    assert.ok(last.length, m.key + ' last perek');
    assert.ok(core.resolveSection(m.key, m.perakim, last.length), m.key + ' last section');
  });
});

test('section keys stay letters-only and Berachos keeps its original keys', () => {
  assert.equal(core.resolveSection('berachos', 1, 4).key, 'Berachos_1_4');
  assert.equal(core.resolveSection('bavakamma', 1, 1).key, 'BavaKamma_1_1');
  assert.equal(core.resolveSection('taanis', 1, 1).key, 'Taanis_1_1');
});

/* ---------- teacher-only regenerate ---------- */
const TEACHER = { uid: 't1', email: 'simcha5770@gmail.com', email_verified: true, firebase: { sign_in_provider: 'google.com' } };
function regenSetup() {
  const s = core.resolveSection('berachos', 1, 1);
  const phrase = s.hebrew.split(' ').slice(0, 1).join(' ');
  const reply = { items: [{ question: 'NEW question?', expectedAnswer: 'SECRET NEW', sourceFact: 'f', answerHebrewPhrases: [phrase] }] };
  const oldPaidKey = 'generateMishnahQuestions:' + JSON.stringify({ maseches: 'berachos', perek: 1, section: 1, questionLimit: 5 });
  return loadHandlers({
    aiReplies: [reply],
    tokens: { teacher: TEACHER, student: { b3StudentId: 's1' } },
    dbInit: {
      b3Games: { students: { s1: { profile: { active: true } } } },
      posukPractice: { mishnayos: {
        answerKey: { generatedQuestions: { Berachos_1_1_q_v1: { items: [{ question: 'OLD?', expectedAnswer: 'old', answerHebrewPhrases: ['x'], answerWordSets: [[0]] }], generatedAt: 1 } } },
        generatedQuestions: { Berachos_1_1_q_v1: { items: [{ question: 'OLD?', answerHebrewPhrases: ['x'], answerWordSets: [[0]] }], generatedAt: 1 } } } },
      b3Private: { paidApiCache: { generateMishnahQuestions: { [oldPaidKey]: { value: { items: [{ question: 'OLD?' }] } } } } }
    }
  });
}

test('regenerateMishnahQuestions refuses students and anonymous callers and keeps the saved set', async () => {
  const { handlers, dbData, prompts } = regenSetup();
  for (const headers of [{}, { authorization: 'Bearer student' }, { authorization: 'Bearer nobody' }]) {
    const res = await call(handlers.regenerateMishnahQuestions, { headers, body: { maseches: 'berachos', perek: 1, section: 1 } });
    assert.ok([401, 403].includes(res.statusCode), JSON.stringify(headers) + ' -> ' + res.statusCode);
  }
  assert.equal(prompts.length, 0, 'no AI call was made');
  assert.equal(dbData.posukPractice.mishnayos.generatedQuestions.Berachos_1_1_q_v1.items[0].question, 'OLD?');
});

test('regenerateMishnahQuestions replaces the saved set for a teacher without leaking the answers', async () => {
  const { handlers, dbData, prompts } = regenSetup();
  const res = await call(handlers.regenerateMishnahQuestions, { headers: { authorization: 'Bearer teacher' }, body: { maseches: 'berachos', perek: 1, section: 1 } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.value.regenerated, true);
  assert.equal(res.value.key, 'Berachos_1_1_q_v1');
  assert.equal(res.value.items[0].question, 'NEW question?');
  assert.ok(!JSON.stringify(res.value).includes('SECRET'));
  assert.equal(prompts.length, 1);
  const pub = dbData.posukPractice.mishnayos.generatedQuestions.Berachos_1_1_q_v1;
  assert.equal(pub.items[0].question, 'NEW question?');
  assert.ok(!JSON.stringify(pub).includes('SECRET'));
  assert.ok(pub.generatedAt > 1, 'students can tell the set changed');
  const key = dbData.posukPractice.mishnayos.answerKey.generatedQuestions.Berachos_1_1_q_v1;
  assert.equal(key.items[0].expectedAnswer, 'SECRET NEW');
  assert.equal(Object.keys(dbData.b3Private.paidApiCache.generateMishnahQuestions).length, 0, 'generic paid cache entry dropped');
});

test('regenerateMishnahQuestions keeps the old set when generation produces nothing', async () => {
  const { dbData } = regenSetup();
  const loaded = loadHandlers({ aiReplies: [{ items: [] }], tokens: { teacher: TEACHER }, dbInit: JSON.parse(JSON.stringify(dbData)) });
  const res = await call(loaded.handlers.regenerateMishnahQuestions, { headers: { authorization: 'Bearer teacher' }, body: { maseches: 'berachos', perek: 1, section: 1 } });
  assert.equal(res.statusCode, 422);
  assert.equal(loaded.dbData.posukPractice.mishnayos.generatedQuestions.Berachos_1_1_q_v1.items[0].question, 'OLD?');
});

test('a student opening an already saved Mishnah set costs no AI call', async () => {
  const { handlers, prompts } = regenSetup();
  const res = await call(handlers.generateMishnahQuestions, { body: { maseches: 'berachos', perek: 1, section: 1 } });
  assert.equal(res.value.items[0].question, 'OLD?');
  assert.equal(prompts.length, 0);
});

test('a masechta other than Berachos generates and saves under its own key', async () => {
  const s = core.resolveSection('bavakamma', 1, 1);
  const phrase = s.hebrew.split(' ').slice(0, 1).join(' ');
  const { handlers, dbData } = loadHandlers({ aiReplies: [{ items: [{ question: 'Q?', expectedAnswer: 'a', sourceFact: 'f', answerHebrewPhrases: [phrase] }] }] });
  const res = await call(handlers.generateMishnahQuestions, { body: { maseches: 'bavakamma', perek: 1, section: 1 } });
  assert.equal(res.statusCode, 200);
  assert.ok(dbData.posukPractice.mishnayos.generatedQuestions.BavaKamma_1_1_q_v1);
});

// All 63 masechtos have an English answer key: Silverstein where Sefaria has him, Dr. Kulp's Mishnah Yomit where it does not.
test('every mishnah of all 63 masechtos has an English answer key, labelled Silverstein or Kulp', () => {
  assert.equal(CATALOG.length, 63);
  let kulp = 0;
  CATALOG.forEach(m => {
    const en = require(path.join(ROOT, 'backend/functions/_answer-key/mishnayos', m.key + '.en.json'));
    en.perakim.forEach(p => p.mishnayos.forEach(x => {
      assert.ok(x.translation && x.translation.trim(), m.key + ' ' + p.perek + ':' + x.mishnah + ' has no English');
      assert.ok(!/<[a-z]/i.test(x.translation), 'no HTML left in ' + m.key);
      if (x.translationSource === 'kulp') kulp++;
    }));
  });
  assert.ok(kulp > 1000, 'Kulp fills the masechtos Silverstein does not cover');
  const s = core.resolveSection('peah', 1, 1);
  assert.equal(s.translator, 'Dr. Joshua Kulp');
  assert.equal(core.resolveSection('berachos', 1, 1).translator, 'Rabbi Shraga Silverstein');
  assert.match(core.creditOfPerek('peah', 1), /Kulp/);
});

test('the quiz page lists every masechta (no hasEnglish filter) and the credit line moved to About', () => {
  assert.ok(!/hasEnglish\)return false/.test(studentHtml), 'the quiz no longer hides masechtos without English');
  assert.ok(!/Text: Sefaria \(Torat Emet\)/.test(studentHtml), 'credit line removed from the footer');
  assert.match(studentHtml, /id="aboutLink"/);
  assert.match(studentHtml, /id="pkInline"/);
});

/* ---------- Answer-word grading: no AI call when the question has stored answer words ---------- */
function keyedDb(answerWordSets) {
  return { posukPractice: { mishnayos: { answerKey: { generatedQuestions: { Berachos_1_1_q_v1: { items: [{ question: 'Who?', expectedAnswer: 'SECRET', sourceFact: 'f', answerHebrewPhrases: ['x'], answerWordSets }] } } } } } };
}
const gradeBody = sel => ({ body: { maseches: 'berachos', perek: 1, section: 1, question: 'Who?', questionIndex: 0, selectionIndices: sel } });

test('answer words: exact match is correct with full credit and makes no AI call', async () => {
  const { handlers, prompts } = loadHandlers({ aiReplies: [], dbInit: keyedDb([[0, 1]]) });
  const res = await call(handlers.gradeMishnahQuestionAnswer, gradeBody([1, 0]));
  assert.equal(res.statusCode, 200);
  assert.equal(res.value.verdict, 'correct');
  assert.equal(res.value.credit, 1);
  assert.equal(res.value.gradedBy, 'answer-words');
  assert.deepEqual(res.value.answerWordSets, [[0, 1]]);
  assert.equal(prompts.length, 0, 'no AI call');
  assert.ok(!JSON.stringify(res.value).includes('SECRET'));
});

test('answer words: overlap is partial credit, little or no overlap is incorrect, still no AI call', async () => {
  const { handlers, prompts } = loadHandlers({ aiReplies: [], dbInit: keyedDb([[0, 1]]) });
  const partial = await call(handlers.gradeMishnahQuestionAnswer, gradeBody([0, 1, 2]));
  assert.equal(partial.value.verdict, 'correct');
  assert.equal(partial.value.partial, true);
  assert.ok(partial.value.credit > 0 && partial.value.credit < 1);
  const wrong = await call(handlers.gradeMishnahQuestionAnswer, gradeBody([3]));
  assert.equal(wrong.value.verdict, 'incorrect');
  assert.deepEqual(wrong.value.answerWordSets, []);
  assert.equal(prompts.length, 0);
});

test('answer words: a question with no stored answer words falls back to the AI', async () => {
  const { handlers, prompts } = loadHandlers({ aiReplies: [{ verdict: 'correct', feedback: 'Nice!', answerHebrewPhrases: [] }], dbInit: keyedDb([]) });
  const res = await call(handlers.gradeMishnahQuestionAnswer, gradeBody([0]));
  assert.equal(res.value.verdict, 'correct');
  assert.equal(prompts.length, 1, 'AI used only as the fallback');
  assert.equal(res.value.gradedBy, undefined);
});
