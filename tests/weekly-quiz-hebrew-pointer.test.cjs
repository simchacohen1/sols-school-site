'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

globalThis.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'weekly-quiz', 'hebrew-speech-fixes.js'), 'utf8'));
const H = require('../weekly-quiz/hebrew-speech.js');
const P = require('../weekly-quiz/hebrew-pointer.js');
const WQT = require('../weekly-quiz/question-types.js');

const tiny = { books: { Genesis: [[
  'וַיֵּרָא אֵלָיו יְהֹוָה בְּאֵלֹנֵי מַמְרֵא וְהוּא יֹשֵׁב פֶּתַח־הָאֹהֶל כְּחֹם הַיּוֹם׃',
  'וַיִּשָּׂא עֵינָיו וַיַּרְא וְהִנֵּה שְׁלשָׁה אֲנָשִׁים נִצָּבִים עָלָיו'
]] } };

test('Torah words are pointed in context and the pointed form is what gets read', async () => {
  const q = { q: 'איפה ישב אברהם?', type: 'highlight', text: 'והוא ישב פתח האהל כחם היום', correctWords: [1] };
  const report = await P.addSpeech([q], { torah: P.buildIndex(tiny), loadTorah: false });
  assert.ok(q.speech.some(x => x.o === 'פתח' && x.p === 'פֶּתַח'), 'pasuk words get their pasuk pointing');
  assert.ok(report.fromTorah >= 6);
  // students' view carries the pairs, the teacher's text is untouched
  const view = WQT.publicQuestion(q, {});
  assert.equal(view.text, 'והוא ישב פתח האהל כחם היום');
  assert.ok(view.speech.length >= 6);
  H.addPairs(view.speech);
  assert.equal(H.transliterate('פתח'), 'pesakh');
  assert.equal(H.transliterate('ישב'), 'yoyshayv');
  assert.equal(H.speakable('והוא ישב'), 'vehoo yoyshayv');
});

test('words the Torah does not know go to the AI, and an answer that changes any letter is rejected', async () => {
  const q = { q: 'מה זה שלום עליכם', choices: ['כן', 'לא'], correctIndex: 0 };
  const asked = [];
  const ask = async texts => { asked.push(...texts); return [{ input: 'מה זה שלום עליכם', pointed: 'מָה זֶה שָׁלוֹם עֲלֵיכֶם' }, { input: 'bad', pointed: 'x' }]; };
  const report = await P.addSpeech([q], { torah: P.buildIndex(tiny), loadTorah: false, ask });
  assert.ok(asked.length >= 1);
  assert.ok(report.fromAI >= 3);
  assert.ok(q.speech.some(x => x.o === 'שלום' && x.p === 'שָׁלוֹם'));
  const q2 = { q: 'מה זה שלום' };
  await P.addSpeech([q2], { torah: P.buildIndex(tiny), loadTorah: false, ask: async () => [{ input: 'מה זה שלום', pointed: 'מָה זֶה שָׁלוֹמוֹ' }] });
  assert.equal(q2.speech, undefined, 'letters changed -> nothing stored');
});

test('a failing AI helper never breaks saving; pointed text is left alone', async () => {
  const q = { q: 'שָׁלוֹם and שלום' };
  await P.addSpeech([q], { torah: P.buildIndex(tiny), loadTorah: false, ask: async () => { throw new Error('down'); } });
  assert.ok(!q.speech || q.speech.every(x => x.o !== 'שָׁלוֹם'));
});

test('the server answer for nekudos is only accepted when the letters match', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'backend', 'functions', 'index.js'), 'utf8');
  assert.match(src, /String\(body\.task \|\| ""\) === "nekudos"/);
  assert.match(src, /stripPoints\(pointed\) === stripPoints\(texts\[idx\]\)/);
});
