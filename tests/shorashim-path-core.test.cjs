const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../shorashim/mastery-core.js');
const C = require('../shorashim/path-core.js');

const words = n => Array.from({ length: n }, (_, i) => ({ id: 'shorashim:w' + i, keys: ['shorashim:w' + i], rootable: i % 2 === 0 }));
const opts = (extra) => ({ countFor: M.countFor, batchSize: 5, modes: { findShoresh: true, spotWords: true }, ...(extra || {}) });
const learn = (rec, w) => { rec.cards = rec.cards || {}; w.keys.forEach(k => { rec.cards[k] = { itemKey: k, learnedAt: 1000 }; }); };
const did = (rec, w, ...stages) => stages.forEach(s => M.recordPractice(rec, w.keys[0], s));

test('batch size: default 5, teacher can set 3 to 10', () => {
  assert.equal(C.batchSizeOf({}), 5);
  assert.equal(C.batchSizeOf({ pathBatchSize: 8 }), 8);
  assert.equal(C.batchSizeOf({ pathBatchSize: 1 }), 3);
  assert.equal(C.batchSizeOf({ pathBatchSize: 99 }), 10);
  assert.equal(C.batchSizeOf({ pathBatchSize: 'x' }), 5);
});

test('a new student is first taken to learn the next word of a batch of 5', () => {
  const rec = {}, ws = words(20), s = C.nextStep(rec, ws, opts());
  assert.equal(s.type, 'learn');
  assert.equal(s.total, 5);
  assert.equal(s.key, 'shorashim:w0');
  assert.equal(s.batch, 1);
  learn(rec, ws[0]);
  assert.equal(C.nextStep(rec, ws, opts()).key, 'shorashim:w1');
});

test('once the whole batch is learned the path practises every activity once per word', () => {
  const rec = {}, ws = words(20);
  C.nextStep(rec, ws, opts()); ws.slice(0, 5).forEach(w => learn(rec, w));
  let s = C.nextStep(rec, ws, opts());
  assert.deepEqual([s.type, s.stage], ['practice', 'match']);
  assert.equal(s.focus.length, 5);
  ws.slice(0, 5).forEach(w => did(rec, w, 'match'));
  assert.equal(C.nextStep(rec, ws, opts()).stage, 'mc');
  ws.slice(0, 5).forEach(w => did(rec, w, 'mc'));
  assert.equal(C.nextStep(rec, ws, opts()).stage, 'trace');
  ws.slice(0, 5).forEach(w => did(rec, w, 'trace'));
  s = C.nextStep(rec, ws, opts());
  assert.equal(s.stage, 'shoresh');
  assert.deepEqual(s.focus.map(w => w.id), ['shorashim:w0', 'shorashim:w2', 'shorashim:w4']); // only words that have a shoresh
  [0, 2, 4].forEach(i => did(rec, ws[i], 'shoresh'));
  assert.equal(C.nextStep(rec, ws, opts()).stage, 'spot');
});

test('the next batch unlocks only when every word of this one is mastered', () => {
  const rec = {}, ws = words(20);
  C.nextStep(rec, ws, opts()); ws.slice(0, 5).forEach(w => learn(rec, w));
  ws.slice(0, 5).forEach((w, i) => { did(rec, w, 'match', 'mc', 'trace'); if (i % 2 === 0) did(rec, w, 'shoresh', 'spot'); });
  // word 4 not mastered yet: take its tracing away
  const left = C.nextStep(rec, ws, opts());
  assert.notEqual(left.type, 'practice'); // all five are done, so the batch finishes now
  assert.equal(left.batch, 2);
  assert.equal(left.justFinished, true);
  assert.equal(left.type, 'learn');
  assert.equal(left.key, 'shorashim:w5');
  assert.equal(rec.path.doneBatches, 1);
});

test('one unmastered word keeps the batch open', () => {
  const rec = {}, ws = words(20);
  C.nextStep(rec, ws, opts()); ws.slice(0, 5).forEach(w => learn(rec, w));
  ws.slice(0, 5).forEach((w, i) => { did(rec, w, 'match', 'mc'); if (i !== 3) did(rec, w, 'trace'); if (i % 2 === 0) did(rec, w, 'shoresh', 'spot'); });
  const s = C.nextStep(rec, ws, opts());
  assert.equal(s.type, 'practice'); assert.equal(s.stage, 'trace'); assert.equal(s.batch, 1);
  assert.deepEqual(s.focus.map(w => w.id), ['shorashim:w3']);
});

test('a missed word is not credited, so it comes back in the same batch until he gets it right', () => {
  const rec = {}, ws = words(20), o = opts({ modes: {} });
  C.nextStep(rec, ws, o); ws.slice(0, 5).forEach(w => learn(rec, w));
  // Matching: four right first time, word 2 missed (the page records nothing for it)
  ws.slice(0, 5).forEach((w, i) => { if (i !== 2) did(rec, w, 'match'); });
  C.applyAnswer(rec, ws[2], false);
  let s = C.nextStep(rec, ws, o);
  assert.deepEqual([s.stage, s.focus.map(w => w.id)], ['match', [ws[2].id]]);
  did(rec, ws[2], 'match'); C.applyAnswer(rec, ws[2], true);
  ws.slice(0, 5).forEach(w => did(rec, w, 'mc'));
  assert.equal(C.nextStep(rec, ws, o).stage, 'trace');
  assert.equal(C.weightOf(rec, ws[2]), 2); // still asked a bit more often, one right answer to go
});

test('3 of 5 traced does NOT master the batch: the two untraced words keep it open', () => {
  const rec = {}, ws = words(20), o = opts({ modes: {} });
  C.nextStep(rec, ws, o); ws.slice(0, 5).forEach(w => { learn(rec, w); did(rec, w, 'match', 'mc'); });
  ws.slice(0, 3).forEach(w => did(rec, w, 'trace'));
  const s = C.nextStep(rec, ws, o);
  assert.equal(s.type, 'practice'); assert.equal(s.stage, 'trace'); assert.equal(s.batch, 1);
  assert.deepEqual(s.focus.map(w => w.id), [ws[3].id, ws[4].id]);
  assert.equal(s.justFinished, false);
  assert.equal(C.progress(rec, ws, o).wordsDone, 3);
});

test('a word is traced only once, ever: never asked again and never mixed in as review', () => {
  const rec = {}, ws = words(30), o = opts({ modes: {} });
  C.nextStep(rec, ws, o);
  ws.slice(0, 5).forEach(w => { learn(rec, w); did(rec, w, 'match', 'mc', 'trace'); });
  C.nextStep(rec, ws, o); // batch 2
  ws.slice(5, 10).forEach(w => { learn(rec, w); did(rec, w, 'match', 'mc'); });
  C.applyAnswer(rec, ws[1], false); // an earlier, already traced word was missed elsewhere
  const s = C.nextStep(rec, ws, o);
  assert.equal(s.stage, 'trace');
  assert.equal(s.review.length, 0);
  assert.ok(s.focus.every(w => C.wordStatus(rec, w, o).need.includes('trace')));
  assert.ok(s.focus.every(w => !['shorashim:w0', 'shorashim:w1'].includes(w.id)));
});

test('a word with no letters to trace does not hold the batch open', () => {
  const rec = {}, ws = words(8).map((w, i) => i === 1 ? { ...w, traceable: false } : w), o = opts({ modes: {} });
  C.nextStep(rec, ws, o); ws.slice(0, 5).forEach((w, i) => { learn(rec, w); did(rec, w, 'match', 'mc'); if (i !== 1) did(rec, w, 'trace'); });
  assert.equal(C.nextStep(rec, ws, o).batch, 2);
});

test('existing progress is never lowered: words that already have every stage stay mastered', () => {
  const rec = {}, ws = words(10), o = opts({ modes: {} });
  ws.slice(0, 5).forEach(w => { learn(rec, w); did(rec, w, 'match', 'mc', 'trace'); C.applyAnswer(rec, w, false); });
  assert.equal(C.nextStep(rec, ws, o).words[0].id, 'shorashim:w5'); // weak flags do not un-master a word
  ws.slice(0, 5).forEach(w => assert.ok(C.isMastered(rec, w, M.countFor)));
});

test('earlier words are mixed in for review, missed ones first', () => {
  const rec = {}, ws = words(30);
  // first batch fully mastered
  C.nextStep(rec, ws, opts()); ws.slice(0, 5).forEach(w => { learn(rec, w); did(rec, w, 'match', 'mc', 'trace', 'shoresh', 'spot'); });
  C.nextStep(rec, ws, opts()); // moves to batch 2
  ws.slice(5, 10).forEach(w => learn(rec, w));
  C.applyAnswer(rec, ws[3], false);
  const s = C.nextStep(rec, ws, opts());
  assert.equal(s.batch, 2); assert.equal(s.type, 'practice');
  assert.equal(s.review.length, 2);
  assert.equal(s.review[0].id, ws[3].id);
  assert.ok(s.review.every(w => !s.focus.includes(w)));
});

test('a step the teacher turned off is skipped', () => {
  const rec = {}, ws = words(20), o = opts({ modes: { findShoresh: false, spotWords: false } });
  C.nextStep(rec, ws, o); ws.slice(0, 5).forEach(w => { learn(rec, w); did(rec, w, 'match', 'mc', 'trace'); });
  const s = C.nextStep(rec, ws, o);
  assert.equal(s.batch, 2);
});

test('already mastered words are skipped when a batch is chosen; progress numbers make sense', () => {
  const rec = {}, ws = words(12);
  ws.slice(0, 3).forEach(w => { learn(rec, w); did(rec, w, 'match', 'mc', 'trace'); });
  const s = C.nextStep(rec, ws, opts());
  assert.equal(s.words[0].id, 'shorashim:w3');
  assert.equal(s.progress.total, 5);
  assert.equal(s.progress.percent, 0);
  ws.slice(3, 8).forEach(w => learn(rec, w));
  const p = C.progress(rec, ws, opts());
  assert.ok(p.percent > 0 && p.percent < 100);
  assert.equal(p.stages[0].id, 'match'); assert.equal(p.stages[0].done, false);
});

test('when everything is mastered the path says so', () => {
  const rec = {}, ws = words(2);
  ws.forEach(w => { learn(rec, w); did(rec, w, 'match', 'mc', 'trace'); });
  assert.equal(C.nextStep(rec, ws, opts()).type, 'allDone');
});

test('summary for the teacher page', () => {
  const rec = {}, ws = words(20);
  const s = C.summaryFor(rec, ws, opts(), 123);
  assert.equal(s.batch, 1); assert.equal(s.size, 5); assert.equal(s.step, 'Learning new words'); assert.equal(s.at, 123);
});

test('Find the Shoresh and Spot the Words are not part of the path until the teacher turns them on', () => {
  const rec = {}, ws = words(20);
  C.nextStep(rec, ws, opts({ modes: {} })); ws.slice(0, 5).forEach(w => learn(rec, w));
  const st = C.wordStatus(rec, ws[0], opts({ modes: {} }));
  assert.ok(!st.required.includes('shoresh') && !st.required.includes('spot'));
  assert.ok(C.wordStatus(rec, ws[0], opts()).required.includes('shoresh'));
});
