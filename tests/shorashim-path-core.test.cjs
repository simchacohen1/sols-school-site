const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../shorashim/mastery-core.js');
const C = require('../shorashim/path-core.js');

const words = n => Array.from({ length: n }, (_, i) => ({ id: 'shorashim:w' + i, keys: ['shorashim:w' + i] }));
// A seeded random so the "random" picks can be checked.
const seeded = seed => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const opts = extra => ({ countFor: M.countFor, isLegacy: (r, w) => M.isLegacyMastered(r, { keys: w.keys }), batchSize: 5, rand: seeded(7), ...(extra || {}) });
const learn = (rec, w) => { rec.cards = rec.cards || {}; w.keys.forEach(k => { rec.cards[k] = { itemKey: k, learnedAt: 1000 }; }); };
const did = (rec, w, ...stages) => stages.forEach(s => M.recordPractice(rec, w.keys[0], s));
const SEVEN = ['match', 'mc', 'trace', 'g_match', 'g_shoot', 'g_whack', 'g_race'];

test('the path has the seven activities', () => {
  assert.deepEqual(C.STEP_IDS, SEVEN);
  assert.deepEqual(M.MASTERY_ACTIVITIES, SEVEN);
  assert.equal(C.MASTERY_NEEDED, 5);
  assert.equal(M.MASTERY_NEEDED, 5);
});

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

test('once the batch is learned, the activity is one of the seven', () => {
  const rec = {}, ws = words(20);
  C.nextStep(rec, ws, opts()); ws.slice(0, 5).forEach(w => learn(rec, w));
  const s = C.nextStep(rec, ws, opts());
  assert.equal(s.type, 'practice');
  assert.ok(SEVEN.includes(s.stage));
  assert.equal(s.focus.length, 5);
});

test('the pick is kept until the activity is finished, so the card and the button agree', () => {
  const rec = {}, ws = words(20), o = opts();
  C.nextStep(rec, ws, o); ws.slice(0, 5).forEach(w => learn(rec, w));
  const first = C.nextStep(rec, ws, o).stage;
  for (let i = 0; i < 20; i++) assert.equal(C.nextStep(rec, ws, opts({ rand: Math.random })).stage, first);
});

test('never the same activity twice in a row, and every activity gets picked sooner or later', () => {
  const rec = {}, ws = words(20), o = opts({ rand: seeded(3) });
  C.nextStep(rec, ws, o); ws.slice(0, 5).forEach(w => learn(rec, w));
  const seen = new Set(); let prev = null;
  for (let i = 0; i < 200; i++) {
    const s = C.nextStep(rec, ws, o);
    assert.equal(s.type, 'practice');
    assert.notEqual(s.stage, prev, 'repeated ' + s.stage);
    seen.add(s.stage); prev = s.stage;
    C.finishStage(rec, s.stage); // finished, but nothing credited, so every activity stays open
  }
  assert.equal(seen.size, 7);
});

test('the order is random, not a fixed list', () => {
  const orders = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const rec = {}, ws = words(20), o = opts({ rand: seeded(seed * 97) });
    C.nextStep(rec, ws, o); ws.slice(0, 5).forEach(w => learn(rec, w));
    const order = [];
    for (let i = 0; i < 4; i++) { const s = C.nextStep(rec, ws, o); order.push(s.stage); C.finishStage(rec, s.stage); }
    orders.add(order.join(','));
  }
  assert.ok(orders.size > 4, 'got ' + orders.size + ' different orders');
});

test('a word is mastered after 5 DIFFERENT activities, not before and not by repeating one', () => {
  const rec = {}, w = words(1)[0]; learn(rec, w);
  const st = () => C.wordStatus(rec, w, opts());
  ['match', 'mc', 'trace', 'g_match'].forEach(a => { did(rec, w, a); assert.equal(st().complete, false, a); });
  did(rec, w, 'g_match', 'g_match', 'match', 'match'); // repeats add nothing
  assert.equal(st().doneCount, 4);
  assert.equal(st().complete, false);
  did(rec, w, 'g_race');
  assert.equal(st().doneCount, 5);
  assert.equal(st().complete, true);
  assert.equal(M.isMasteredGroup(rec, { keys: w.keys }), true);
});

test('a word that is not learned is never mastered', () => {
  const rec = {}, w = words(1)[0];
  SEVEN.forEach(a => did(rec, w, a));
  assert.equal(C.wordStatus(rec, w, opts()).complete, false);
});

test('the next batch unlocks only when every word of this one is mastered', () => {
  const rec = {}, ws = words(20);
  C.nextStep(rec, ws, opts()); ws.slice(0, 5).forEach(w => learn(rec, w));
  ws.slice(0, 4).forEach(w => did(rec, w, 'match', 'mc', 'trace', 'g_match', 'g_shoot'));
  did(rec, ws[4], 'match', 'mc', 'trace', 'g_match'); // only 4 different activities
  const s = C.nextStep(rec, ws, opts());
  assert.equal(s.type, 'practice'); assert.equal(s.batch, 1);
  assert.deepEqual(s.focus.map(w => w.id), [ws[4].id]);
  assert.ok(['g_shoot', 'g_whack', 'g_race'].includes(s.stage)); // the word still needs a new activity
  did(rec, ws[4], 'g_whack');
  const done = C.nextStep(rec, ws, opts());
  assert.equal(done.justFinished, true); assert.equal(done.batch, 2); assert.equal(done.type, 'learn');
  assert.equal(rec.path.doneBatches, 1);
});

test('only activities a word still needs are offered, so a finished word is not asked again', () => {
  const rec = {}, ws = words(20);
  C.nextStep(rec, ws, opts()); ws.slice(0, 5).forEach(w => learn(rec, w));
  ws.slice(0, 4).forEach(w => did(rec, w, 'match'));
  // word 4 has not done matching: matching is offered, and only for the words that still need it
  const o = opts({ rand: () => 0 }); // picks the first candidate
  const s = C.nextStep(rec, ws, o);
  assert.equal(s.stage, 'match');
  assert.deepEqual(s.focus.map(w => w.id), [ws[4].id]);
});

test('a missed word is not credited, so it comes back in the same batch until he gets it right', () => {
  const rec = {}, ws = words(20), o = opts({ rand: () => 0 });
  C.nextStep(rec, ws, o); ws.slice(0, 5).forEach(w => learn(rec, w));
  ws.slice(0, 5).forEach((w, i) => { if (i !== 2) did(rec, w, 'match'); });
  C.applyAnswer(rec, ws[2], false);
  const s = C.nextStep(rec, ws, o);
  assert.deepEqual([s.stage, s.focus.map(w => w.id)], ['match', [ws[2].id]]);
  did(rec, ws[2], 'match'); C.applyAnswer(rec, ws[2], true);
  assert.equal(C.weightOf(rec, ws[2]), 2); // still asked a bit more often, one right answer to go
});

test('a word is traced only once, ever: never asked again and never mixed in as review', () => {
  const rec = {}, ws = words(30), o = opts({ rand: () => 0.99 });
  C.nextStep(rec, ws, o);
  ws.slice(0, 5).forEach(w => { learn(rec, w); did(rec, w, 'match', 'mc', 'trace', 'g_match', 'g_shoot'); });
  C.nextStep(rec, ws, o); // batch 2
  ws.slice(5, 10).forEach(w => { learn(rec, w); did(rec, w, 'match', 'mc'); });
  C.applyAnswer(rec, ws[1], false);
  // force tracing as the pick
  rec.path.pending = 'trace';
  const s = C.nextStep(rec, ws, o);
  assert.equal(s.stage, 'trace');
  assert.equal(s.review.length, 0);
  assert.ok(s.focus.every(w => C.wordStatus(rec, w, o).need.includes('trace')));
  assert.ok(s.focus.every(w => !['shorashim:w0', 'shorashim:w1'].includes(w.id)));
});

test('a word with no letters to trace needs 5 of the other 6 and does not hold the batch open', () => {
  const rec = {}, ws = words(8).map((w, i) => i === 1 ? { ...w, traceable: false } : w), o = opts();
  C.nextStep(rec, ws, o); ws.slice(0, 5).forEach(w => learn(rec, w));
  ws.slice(0, 5).forEach((w, i) => did(rec, w, ...(i === 1 ? ['match', 'mc', 'g_match', 'g_shoot', 'g_whack'] : ['match', 'mc', 'trace', 'g_match', 'g_shoot'])));
  assert.equal(C.nextStep(rec, ws, o).batch, 2);
  assert.ok(!C.wordStatus(rec, ws[1], o).available.includes('trace'));
});

test('words that are already partly done keep their progress', () => {
  const rec = {}, ws = words(10), o = opts();
  // what the old rule called "mastered": learned + tracing + multiple choice + matching = 3 activities
  ws.slice(0, 3).forEach(w => { learn(rec, w); did(rec, w, 'match', 'mc', 'trace'); });
  const st = C.wordStatus(rec, ws[0], o);
  assert.equal(st.doneCount, 3);
  assert.equal(st.complete, false);
  assert.deepEqual(st.need, ['g_match', 'g_shoot', 'g_whack', 'g_race']); // 2 more different ones are needed
  const s = C.nextStep(rec, ws, o);
  assert.equal(s.words[0].id, 'shorashim:w0'); // still in the batch, with the 3 activities it already has
  assert.ok(C.progress(rec, ws, o).percent > 0);
});

test('progress bar and chips follow the 5-activity rule', () => {
  const rec = {}, ws = words(12), o = opts();
  C.nextStep(rec, ws, o);
  assert.equal(C.progress(rec, ws, o).percent, 0);
  ws.slice(0, 5).forEach(w => learn(rec, w));
  // learned = 1 of 6 steps for every word (learn + 5 activities)
  assert.equal(C.progress(rec, ws, o).percent, Math.round(1 / 6 * 100));
  ws.slice(0, 5).forEach(w => did(rec, w, 'match'));
  assert.equal(C.progress(rec, ws, o).percent, Math.round(2 / 6 * 100));
  const p = C.progress(rec, ws, o);
  assert.equal(p.stages.length, 7);
  const m = p.stages.find(x => x.id === 'match'); assert.deepEqual([m.done, m.count, m.of], [true, 5, 5]);
  assert.equal(p.stages.find(x => x.id === 'mc').done, false);
  // repeating an activity does not move the bar
  ws.slice(0, 5).forEach(w => did(rec, w, 'match', 'match'));
  assert.equal(C.progress(rec, ws, o).percent, Math.round(2 / 6 * 100));
  ws.slice(0, 5).forEach(w => did(rec, w, 'mc', 'trace', 'g_match', 'g_shoot'));
  assert.equal(C.nextStep(rec, ws, o).batch, 2);
});

test('earlier words are mixed in for review, missed ones first', () => {
  const rec = {}, ws = words(30), o = opts({ rand: () => 0 });
  C.nextStep(rec, ws, o); ws.slice(0, 5).forEach(w => { learn(rec, w); did(rec, w, ...SEVEN.slice(0, 5)); });
  C.nextStep(rec, ws, o); // moves to batch 2
  ws.slice(5, 10).forEach(w => learn(rec, w));
  C.applyAnswer(rec, ws[3], false);
  const s = C.nextStep(rec, ws, o);
  assert.equal(s.batch, 2); assert.equal(s.type, 'practice');
  assert.equal(s.review.length, 2);
  assert.equal(s.review[0].id, ws[3].id);
  assert.ok(s.review.every(w => !s.focus.includes(w)));
});

test('when everything is mastered the path says so', () => {
  const rec = {}, ws = words(2);
  ws.forEach(w => { learn(rec, w); did(rec, w, 'match', 'mc', 'trace', 'g_match', 'g_race'); });
  assert.equal(C.nextStep(rec, ws, opts()).type, 'allDone');
});

test('summary for the teacher page', () => {
  const rec = {}, ws = words(20);
  const s = C.summaryFor(rec, ws, opts(), 123);
  assert.equal(s.batch, 1); assert.equal(s.size, 5); assert.equal(s.step, 'Learning new words'); assert.equal(s.at, 123);
});

test('Find the Shoresh and Spot the Words are no longer path steps', () => {
  assert.ok(!C.STEP_IDS.includes('shoresh') && !C.STEP_IDS.includes('spot'));
  const rec = {}, w = words(1)[0]; learn(rec, w);
  did(rec, w, 'shoresh', 'spot', 'match');
  assert.equal(C.wordStatus(rec, w, opts()).doneCount, 1); // only the seven count toward mastery
});

const BEFORE = M.LEGACY_CUTOFF - 86400000, AFTER = M.LEGACY_CUTOFF + 86400000;
const oldMastered = (rec, w, when) => ['trace', 'mc', 'match'].forEach(s => M.recordPractice(rec, w.keys[0], s, when));

test('words mastered under the OLD rule stay mastered, in the path and everywhere else', () => {
  const rec = {}, ws = words(12), o = opts();
  ws.slice(0, 3).forEach(w => { learn(rec, w); oldMastered(rec, w, BEFORE); });
  assert.equal(C.wordStatus(rec, ws[0], o).complete, true);
  assert.equal(C.wordStatus(rec, ws[0], o).legacy, true);
  assert.equal(M.isMasteredGroup(rec, { keys: ws[0].keys }), true);
  assert.equal(M.groupProgress(rec, { keys: ws[0].keys }).mastered, true);
  const s = C.nextStep(rec, ws, o);
  assert.equal(s.words[0].id, 'shorashim:w3'); // already mastered words are not asked again
  assert.equal(C.progress(rec, ws, o).batch, 1);
});

test('a word that reaches trace + multiple choice + matching only AFTER the change is not mastered yet', () => {
  const rec = {}, w = words(1)[0], o = opts(); learn(rec, w); oldMastered(rec, w, AFTER);
  assert.equal(C.wordStatus(rec, w, o).complete, false);
  assert.equal(M.isMasteredGroup(rec, { keys: w.keys }), false);
  assert.deepEqual(C.wordStatus(rec, w, o).need, ['g_match', 'g_shoot', 'g_whack', 'g_race']);
});

test('practising an old-mastered word again later does not take its mastery away (it is flagged on the first load)', () => {
  const rec = {}, w = words(1)[0]; learn(rec, w); oldMastered(rec, w, BEFORE);
  assert.equal(M.grandfather(rec), 1);
  assert.equal(rec.practice[w.keys[0]].legacy, 1);
  assert.equal(M.grandfather(rec), 0); // only once
  M.recordPractice(rec, w.keys[0], 'g_race', AFTER); // practised again after the change: last is now later than the cutoff
  assert.equal(M.isMasteredGroup(rec, { keys: w.keys }), true);
  assert.equal(C.wordStatus(rec, w, opts()).complete, true);
  // but a word that only got there after the change is never flagged
  const r2 = {}; learn(r2, w); oldMastered(r2, w, AFTER);
  assert.equal(M.grandfather(r2), 0);
});

test('no boy\'s mastered count drops: old-rule mastered words are all still mastered', () => {
  const rec = {}, ws = words(10);
  const groups = M.groupWords(ws.map((w, i) => ({ key: w.keys[0], front: 'א'.repeat(i + 1), english: 'e' + i })));
  ws.forEach((w, i) => { learn(rec, w); if (i < 6) oldMastered(rec, w, BEFORE - i * 1000); else if (i < 8) M.recordPractice(rec, w.keys[0], 'mc', BEFORE); });
  assert.equal(M.summarizeStudent(rec, groups).mastered, 6);
  M.grandfather(rec);
  ws.slice(0, 6).forEach(w => M.recordPractice(rec, w.keys[0], 'match', AFTER)); // keeps practising them
  assert.equal(M.summarizeStudent(rec, groups).mastered, 6);
});
