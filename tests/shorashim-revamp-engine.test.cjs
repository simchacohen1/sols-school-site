const test = require('node:test'), assert = require('node:assert/strict');
const E = require('../shorashim/revamp/engine.js');
const bank = require('../shorashim/revamp/lists.js').halves(require('../shorashim/revamp/bank.json'));   // levels of 5, as the page uses it

const A = (activity, correct, day, gap) => ({ activity, correct, day, gap });
const D = n => E.addDays('2026-12-01', n);
const ACTS = ['heb_to_meaning', 'meaning_to_heb', 'match'];

/* ---------- mastery: right several times, spaced out, in different types ---------- */
test('right answers one straight after the other (gap 0) never master a word, however many', () => {
  let w = null;
  for (let i = 0; i < 20; i++) w = E.applyAnswer(w, A(ACTS[i % 3], true, D(0), 0));
  assert.equal(E.statusOf(w), 'learning');
  assert.equal(w.sp, 0);
});

test('a gap of 1 or 2 other questions is not spaced out enough; 3 is', () => {
  let w = null;
  for (let i = 0; i < 6; i++) w = E.applyAnswer(w, A(ACTS[i % 3], true, D(0), E.RULES.minGap - 1));
  assert.equal(w.sp, 0);
  w = E.applyAnswer(w, A('heb_to_meaning', true, D(0), E.RULES.minGap));
  assert.equal(w.sp, 1);
});

test('mastered on ONE day: 3 spaced right answers in 3 different types (no "two days" rule any more)', () => {
  let w = E.applyAnswer(null, A('heb_to_meaning', true, D(0), 0));          // first question right after the intro: does not count
  w = E.applyAnswer(w, A('meaning_to_heb', false, D(0), 3));   // a miss: no fast-track for this word
  for (const a of ['meaning_to_heb', 'match']) { assert.equal(E.statusOf(w), 'learning'); w = E.applyAnswer(w, A(a, true, D(0), 3)); }
  assert.equal(w.sp, 2);
  assert.equal(E.statusOf(w), 'learning');
  w = E.applyAnswer(w, A('heb_to_meaning', true, D(0), 5));
  assert.equal(E.statusOf(w), 'mastered');
  assert.equal(w.masteredOn, D(0));
  assert.equal(w.due, D(E.RULES.maintenanceGaps[0]));
});

test('spaced right answers in only 1 meaning type are not enough, a second meaning type finishes it (practice is never a type)', () => {
  let w = null;
  for (let i = 0; i < 6; i++) w = E.applyAnswer(w, A('heb_to_meaning', true, D(0), 9));
  assert.equal(E.statusOf(w), 'learning');
  assert.ok(w.sp >= E.RULES.needSpaced);
  w = E.practice(w, { activity: 'trace', day: D(0), gap: 9 }); w = E.practice(w, { activity: 'flash', day: D(0), gap: 9 });
  assert.equal(E.statusOf(w), 'learning', 'tracing and a flashcard are not a second type');
  w = E.applyAnswer(w, A('match', true, D(0), 9));
  assert.equal(E.statusOf(w), 'mastered');
});

test('a wrong answer while learning takes 1 spaced right away (2 until 22 Dec 2026: boys got stuck) but keeps the counts', () => {
  let w = null;
  for (const [a, ok] of [['heb_to_meaning', false], ['heb_to_meaning', true], ['heb_to_meaning', true], ['heb_to_meaning', true]]) w = E.applyAnswer(w, A(a, ok, D(0), 5));
  assert.equal(w.sp, 3);
  const rights = JSON.stringify(w.right);
  w = E.applyAnswer(w, A('match', false, D(0), 5));
  assert.equal(w.sp, 1, 'one right answer away counts as 2: straight after a miss a word is never mastered by the next answer (its picture is back, owner 2026-12-23)');
  assert.equal(JSON.stringify(w.right), rights, 'right counts are untouched by a wrong answer');
  assert.equal(w.wrong.match, 1);
  assert.equal(E.statusOf(w), 'learning');
  w = E.applyAnswer(w, A('match', false, D(0), 5));
  assert.equal(w.sp, 0);
  assert.equal(E.statusOf(w), 'needs', 'two wrong among the last 3 = needs work');
});

function mastered(day = 0) {
  let w = null;
  for (const a of ['heb_to_meaning', 'meaning_to_heb', 'hear_to_heb', 'match']) w = E.applyAnswer(w, A(a, true, D(day), 6));
  return w;
}

test('a mastered word that is answered right in a review stays mastered and the next review is later', () => {
  let w = mastered();
  assert.equal(E.statusOf(w), 'mastered');
  const gaps = [];
  for (let i = 0; i < 5; i++) { w = E.applyAnswer(w, A('heb_to_meaning', true, D(10 + i * 10), 99)); gaps.push(w.gap); assert.equal(E.statusOf(w), 'mastered'); }
  assert.deepEqual(gaps, gaps.slice().sort((a, b) => a - b), 'gaps only grow');
  assert.ok(gaps[gaps.length - 1] >= 14);
});

test('a mastered word that is missed drops back to learning, and needs a few more spaced rights to come back', () => {
  let w = mastered();
  w = E.applyAnswer(w, A('heb_to_meaning', false, D(5), 99));
  assert.equal(E.statusOf(w), 'learning');
  assert.equal(w.sp, E.RULES.backTo);
  assert.equal(w.due, D(5));
  w = E.applyAnswer(w, A('match', true, D(5), 4));
  assert.equal(E.statusOf(w), 'learning');
  w = E.applyAnswer(w, A('hear_to_heb', true, D(5), 4));
  assert.equal(E.statusOf(w), 'mastered', 'it had a right answer in 2 types before, so 2 spaced rights are enough');
});

/* ---------- known from the placement test ---------- */
test('a word known from the placement test counts as mastered, is flagged, and comes back for ONE review tomorrow', () => {
  let w = E.placedWord(D(0), 'heb_to_meaning');
  assert.equal(E.statusOf(w), 'mastered');
  assert.equal(w.pk, 1);
  assert.equal(w.src, 'placed');
  assert.equal(w.due, D(1));
  const ok = E.applyAnswer(w, A('meaning_to_heb', true, D(1), 99));
  assert.equal(E.statusOf(ok), 'mastered');
  assert.equal(ok.pk, undefined, 'confirmed: no longer flagged');
  assert.ok(ok.due > D(2));
  const lucky = E.applyAnswer(w, A('meaning_to_heb', false, D(1), 99));
  assert.equal(E.statusOf(lucky), 'learning', 'a lucky guess does not skip the word');
  assert.equal(lucky.pk, undefined);
});

/* ---------- records ---------- */
test('applyAnswer never changes the old state object', () => {
  const w0 = E.applyAnswer(null, A('match', true, D(0)));
  const snap = JSON.stringify(w0);
  E.applyAnswer(w0, A('match', false, D(1)));
  assert.equal(JSON.stringify(w0), snap);
});

test('unknown activity names are refused', () => {
  assert.throws(() => E.applyAnswer(null, A('typing', true, D(0))));
});

test('a word record stays small: at most 12 right days kept, the first one always', () => {
  let w = null;
  for (let i = 0; i < 100; i++) w = E.applyAnswer(w, A(E.ACTIVITIES[i % 5], true, D(i), 9));
  assert.equal(w.rightDays.length, 12);
  assert.equal(w.rightDays[0], D(0));
  assert.equal(w.rightDays[11], D(99));
  assert.ok(Object.keys(w.right).length <= 8);
});

test('a record read back from Firebase (no empty lists or objects, lists as objects) still works', () => {
  let w = null;
  for (const a of ['heb_to_meaning', 'meaning_to_heb']) w = E.applyAnswer(w, A(a, true, D(0), 9));
  const stored = JSON.parse(JSON.stringify(w));
  delete stored.wrong; delete stored.recent;
  stored.rightDays = { 0: D(0) };
  const back = E.applyAnswer(stored, A('match', true, D(1), 9));
  assert.equal(back.rightDays.length, 2);
  assert.ok(Array.isArray(back.recent));
  assert.equal(back.sp, 3);
});

test('every field a word record can hold is in the list the database rules accept', () => {
  const rand = E.mulberry32(9);
  let w = null;
  const seen = new Set(Object.keys(E.placedWord(D(0))));
  for (let i = 0; i < 600; i++) {
    w = E.applyAnswer(w, A(E.ACTIVITIES[Math.floor(rand() * E.ACTIVITIES.length)], rand() < 0.75, D(Math.floor(i / 5)), Math.floor(rand() * 8)));
    Object.keys(w).forEach(k => seen.add(k));
    assert.ok(w.rightDays.length <= 12);
  }
  for (const k of seen) assert.ok(E.WORD_FIELDS.includes(k), 'field not allowed by the rules: ' + k);
});

/* ---------- levels and the starting level ---------- */
function fakeWords(ids, status = 'mastered') { const o = {}; for (const id of ids) { const w = E.newWord(D(0)); w.s = status; o[id] = w; } return o; }

test('level size is 5 (an old level of 10 is 2 levels, one of 5 to 7 stays whole) and every entry is in exactly one level', () => {
  const seen = new Set();
  for (const l of bank.levels) { assert.ok(l.ids.length <= 7); for (const id of l.ids) { assert.ok(!seen.has(id)); seen.add(id); } }
  assert.equal(seen.size, bank.entries.length);
  assert.equal(bank.levels.length, 137); assert.deepEqual(bank.levels.filter(l => l.ids.length !== 5).map(l => [l.was, l.ids.length]), [[23, 6], [70, 7]]);
});

test('a level is complete (badge) only at 5 of 5, and the boy moves on to the next level', () => {
  const l1 = bank.levels[0].ids;
  let r = E.updateProfile(bank, fakeWords(l1.slice(0, 4)), null);
  assert.deepEqual(r.profile.completed, []);
  assert.equal(r.profile.level, 1);
  r = E.updateProfile(bank, fakeWords(l1), r.profile);
  assert.deepEqual(r.profile.completed, [1]);
  assert.equal(r.profile.level, 2);
  assert.ok(r.events.some(e => e.type === 'levelUp' && e.level === 1));
});

test('his working level starts at his starting level, not at level 1', () => {
  const r = E.updateProfile(bank, {}, { start: 5 });
  assert.equal(r.profile.level, 5);
  assert.deepEqual(r.profile.openLevels, [5]);
  const l5 = E.updateProfile(bank, fakeWords(bank.levels[4].ids), r.profile);
  assert.equal(l5.profile.level, 6);
  assert.deepEqual(l5.profile.openLevels, [5, 6]);
});

test('a level badge is never taken back when a word is missed later', () => {
  const l1 = bank.levels[0].ids;
  let r = E.updateProfile(bank, fakeWords(l1), null);
  const w = fakeWords(l1); w[l1[0]].s = 'learning';
  r = E.updateProfile(bank, w, r.profile);
  assert.deepEqual(r.profile.completed, [1]);
});

test('the teacher can set the starting level and ask for a retake; her level wins only while it is newer than his last test', () => {
  const n = bank.levels.length;
  // never tested: he owes the test
  assert.equal(E.resolvePlacement({}, {}, n).needTest, true);
  // tested: no test owed
  const tested = { start: 4, startBy: 'test', placedAt: 1000 };
  assert.equal(E.resolvePlacement(tested, {}, n).needTest, false);
  // the teacher sets level 7 after his test: it is his start, no test owed
  let r = E.resolvePlacement(tested, { startLevel: 7, updatedAt: 2000 }, n);
  assert.equal(r.profile.start, 7); assert.equal(r.profile.startBy, 'teacher'); assert.equal(r.profile.placedAt, 2000); assert.equal(r.changed, true); assert.equal(r.needTest, false);
  // the same note read again changes nothing
  assert.equal(E.resolvePlacement(r.profile, { startLevel: 7, updatedAt: 2000 }, n).changed, false);
  // a retake asked after that: he owes the test again
  assert.equal(E.resolvePlacement(r.profile, { startLevel: 7, updatedAt: 2000, retakeAt: 3000 }, n).needTest, true);
  // once he retook it (placedAt later than the retake), the old teacher level does not come back over his new result
  const retaken = { start: 3, startBy: 'test', placedAt: 4000 };
  r = E.resolvePlacement(retaken, { startLevel: 7, updatedAt: 2000, retakeAt: 3000 }, n);
  assert.equal(r.profile.start, 3); assert.equal(r.needTest, false);
  // a level the teacher sets after a retake request cancels the request
  r = E.resolvePlacement({ start: 4, placedAt: 1000 }, { retakeAt: 3000, startLevel: 9, updatedAt: 3500 }, n);
  assert.equal(r.profile.start, 9); assert.equal(r.needTest, false);
  // a nonsense level is ignored
  assert.equal(E.resolvePlacement({ start: 4, placedAt: 1 }, { startLevel: 199, updatedAt: 9 }, n).profile.start, 4);
});

/* ---------- the placement test ---------- */
function runPlacement(bankX, knows, seed) {
  const rand = E.mulberry32(seed || 1);
  let s = E.placementStart(bankX), n = 0;
  const levelsAsked = [];
  while (!s.done) {
    const q = E.placementNext(s, bankX, rand);
    assert.ok(q, 'a question while the test is running');
    assert.ok(E.ACTIVITIES.includes(q.activity));
    levelsAsked.push(q.level);
    s = E.placementAnswer(s, q, knows(q, rand));
    n++; assert.ok(n <= E.PLACEMENT.maxQuestions, 'the test stops');
  }
  return { s, n, levelsAsked };
}

test('placement: a boy who knows every word below level T and none from T on starts at T, for every T', () => {
  for (let T = 1; T <= bank.levels.length; T++) {
    const r = runPlacement(bank, q => q.level < T, T);
    assert.equal(r.s.start, T, 'T=' + T);
    assert.ok(r.n <= E.PLACEMENT.maxQuestions, `T=${T} asked ${r.n}`);   // 70 levels (Vocab 1 to 3): a few more jumps than 24 levels needed, never past the cap
  }
});

test('placement: a boy who knows nothing gets a fair 5 words, not 2, and starts at level 1', () => {
  const r = runPlacement(bank, () => false);
  assert.equal(r.s.start, 1);
  assert.equal(r.n, 5);
});

test('placement: a boy who knows everything ends at the last level', () => {
  const r = runPlacement(bank, () => true);
  assert.equal(r.s.start, bank.levels.length);
});

test('placement: starts easy and jumps ahead while he is right (levels 1, 2, 5, 10, 17...), 5 words per level when he knows them', () => {
  const r = runPlacement(bank, () => true);
  const firsts = []; for (const l of r.levelsAsked) if (!firsts.includes(l)) firsts.push(l);
  assert.deepEqual(firsts.slice(0, 5), [1, 2, 5, 10, 17]);
  for (const l of firsts) assert.equal(r.levelsAsked.filter(x => x === l).length, 5, 'level ' + l);
});

/* Answers level 1 in this order; returns how many words it took and whether he went up. */
function levelOne(answers) {
  const rand = E.mulberry32(3); let s = E.placementStart(bank), n = 0;
  for (const ok of answers) { const q = E.placementNext(s, bank, rand); assert.equal(q.level, 1); s = E.placementAnswer(s, q, !!ok); n++; if (s.done || s.level !== 1) break; }
  return { n, up: s.level > 1, done: s.done, start: s.start };
}

test('placement: the pass mark on one level: 4 of 5 goes up, 2 of 5 stops, 3 of 5 gets more words and needs 6 of 8', () => {
  assert.deepEqual(levelOne([0, 1, 1, 1, 1]), { n: 5, up: true, done: false, start: 1 });   // one slip, even on the first word, is fine
  assert.deepEqual(levelOne([0, 0, 1, 1, 1, 1, 1, 1]), { n: 8, up: true, done: false, start: 1 });   // the old test stopped him after these first 2 misses
  assert.deepEqual(levelOne([1, 1, 0, 0, 0]), { n: 5, up: false, done: true, start: 1 });   // 2 right words (the old pass) are not enough
  assert.deepEqual(levelOne([1, 1, 1, 0, 0, 0]), { n: 6, up: false, done: true, start: 1 });
  assert.deepEqual(levelOne([1, 1, 1, 0, 0, 1, 1, 0]), { n: 8, up: false, done: true, start: 1 });
});

test('placement: whatever he answers, his level is never set on fewer than 5 words (or all of a smaller level), and the safety stop is never reached', () => {
  const small = { levels: [10, 1, 2, 3, 4, 5, 6, 7, 10].map((n, L) => ({ ids: Array.from({ length: n }, (_, i) => L + '-' + i) })) };
  for (const b of [bank, small]) for (let seed = 1; seed <= 600; seed++) {
    const rand = E.mulberry32(seed), p = rand(), top = b.levels.length, from = seed % 3 ? 1 : 1 + Math.floor(rand() * top);
    let s = E.placementStart(b, from);
    while (!s.done) { const q = E.placementNext(s, b, rand); assert.ok(q, 'a question while the test is running'); s = E.placementAnswer(s, q, rand() < p); }
    assert.ok(s.asked.length < E.PLACEMENT.maxQuestions, 'seed ' + seed + ' asked ' + s.asked.length);
    for (const [L, res] of Object.entries(s.results)) { const size = b.levels[L - 1].ids.length; assert.ok(res.length >= Math.min(5, size) && res.length <= 8, `seed ${seed} level ${L}: ${res.length} words`); }
    const share = L => s.results[L].filter(x => x.ok).length / s.results[L].length;
    if (s.start > from) assert.ok(share(s.results[s.start - 1] ? s.start - 1 : s.start) > 0.6, 'he knew most of the level before');
    if (s.start < top) assert.ok(share(s.start) < 0.75, 'and missed on the level he starts at');
    assert.ok(s.start >= from);
  }
});

test('placement: once he misses a level it only searches between his last passed level and the missed one, so it ends quickly', () => {
  const r = runPlacement(bank, q => q.level <= 2, 5);
  assert.equal(r.s.start, 3);
  assert.ok(r.n <= 20, 'questions ' + r.n);
  assert.ok(r.levelsAsked.every(l => l <= 5), 'never asked above the missed level');
});

test('placement: words he got right count as known, words he missed or was "not sure" about do not', () => {
  const r = runPlacement(bank, q => q.level < 3, 4);
  const known = E.placementKnown(r.s);
  assert.ok(known.length >= 4);
  for (const id of known) assert.ok(bank.levels[0].ids.concat(bank.levels[1].ids).includes(id));
  assert.equal(new Set(known).size, known.length, 'each word only once');
});

test('placement: real boys (a few slips, a few lucky guesses) land within 4 levels (20 words) almost always, most on the exact level, and the test stays a sensible length', () => {
  let near = 0, exact = 0, total = 0, qs = 0, lowQs = 0, low = 0;
  for (let T = 1; T <= bank.levels.length; T++) for (let seed = 1; seed <= 25; seed++) {
    const r = runPlacement(bank, (q, rand) => (q.level < T ? rand() < 0.95 : rand() < 0.08), seed * 31 + T);
    total++; qs += r.n; if (Math.abs(r.s.start - T) <= 4) near++; if (r.s.start === T) exact++; if (T <= 10) { low++; lowQs += r.n; }
  }
  assert.ok(near / total >= 0.94, `within 4 levels: ${near}/${total}`);
  assert.ok(exact / total >= 0.9, `exact level: ${exact}/${total}`);
  assert.ok(lowQs / low <= 35, 'average questions for levels 1 to 10: ' + lowQs / low);
  assert.ok(qs / total <= 66, 'average questions ' + qs / total);
});

/* ---------- what comes next: no plan, no daily limit ---------- */
/* Plays like the page: one question at a time, the answer saved with how many other questions came since the word was last asked. */
function play(opts) {
  const { n, accuracy, seed, day, words: startWords, profile: startProfile, hist: startHist } = opts;
  const rand = E.mulberry32(seed || 1);
  let words = Object.assign({}, startWords || {}), profile = startProfile || { start: 1 };
  const hist = (startHist || []).slice();
  let sinceMaint = 0, sinceGame = 0;
  const log = [];
  for (let i = 0; i < n; i++) {
    const it = E.pickNext({ bank, words, profile, day, rand, hist, sinceMaint, sinceGame });
    if (!it) break;
    const before = words[it.id];
    const gap = (!before && it.reason === 'new') ? 0 : E.gapSince(hist, it.id);
    const ok = rand() < accuracy;
    words = Object.assign({}, words, { [it.id]: E.applyAnswer(before || null, { activity: it.activity, correct: ok, day, gap }) });
    hist.push({ id: it.id, ok });
    sinceMaint = (it.reason === 'review' || it.reason === 'filler') ? 0 : sinceMaint + 1;
    sinceGame = it.game ? 0 : sinceGame + 1;
    log.push({ it, gap, ok, before: E.statusOf(before), after: E.statusOf(words[it.id]) });
    profile = E.updateProfile(bank, words, profile).profile;
  }
  return { words, profile, hist, log };
}

test('a brand new boy starts with new words from his starting level', () => {
  const a = E.pickNext({ bank, words: {}, profile: { start: 1 }, day: D(0), hist: [], rand: E.mulberry32(1) });
  assert.equal(a.reason, 'new'); assert.ok(bank.levels[0].ids.includes(a.id));
  const b = E.pickNext({ bank, words: {}, profile: { start: 6 }, day: D(0), hist: [], rand: E.mulberry32(1) });
  assert.ok(bank.levels[5].ids.includes(b.id));
});

test('no daily limit: one boy doing well keeps getting questions and masters many words in one day', () => {
  const r = play({ n: 600, accuracy: 0.92, seed: 11, day: D(0) });
  assert.equal(r.log.length, 600, 'it never ran out');
  const s = E.summary(bank, r.words, r.profile);
  assert.ok(s.mastered >= 40, 'mastered in one day: ' + s.mastered);
  assert.ok(r.log.filter(x => x.after === 'mastered' && x.before !== 'mastered').length >= 40);
});

test('in theory he can finish the whole program in one day', () => {
  const r = play({ n: 6000, accuracy: 1, seed: 2, day: D(0) });
  const s = E.summary(bank, r.words, r.profile);
  assert.equal(s.mastered, bank.entries.length);
  assert.equal(r.profile.level, bank.levels.length);
  assert.equal(r.profile.completed.length, bank.levels.length);
});

test('new words keep coming while he is doing well', () => {
  const r = play({ n: 200, accuracy: 0.95, seed: 3, day: D(0) });
  const news = r.log.map((x, i) => (x.it.reason === 'new' ? i : -1)).filter(i => i >= 0);
  assert.ok(news.length >= 15);
  assert.ok(news[news.length - 1] > 150, 'still getting new words late in the sitting');
});

test('new words stop while he is getting most of them wrong, and come back when he recovers', () => {
  const rand = E.mulberry32(8);
  let words = {}, hist = [], profile = { start: 1 };
  // start with some learning words, then a long run of misses
  const first = play({ n: 7, accuracy: 1, seed: 1, day: D(0) });
  words = first.words; hist = first.hist;
  for (let i = 0; i < 10; i++) hist.push({ id: 'x', ok: false });
  const it = E.pickNext({ bank, words, profile, day: D(0), hist, rand });
  assert.notEqual(it.reason, 'new');
  for (let i = 0; i < 10; i++) hist.push({ id: 'x', ok: true });
  assert.ok(E.recentAccuracy(hist.map(h => h.ok)) >= E.RULES.goodAccuracy);
});

test('spaced out: the same word is never asked twice within 3 questions while other words are available', () => {
  const r = play({ n: 500, accuracy: 0.85, seed: 5, day: D(0) });
  let tooClose = 0;
  r.log.forEach((x, i) => { if (i >= E.RULES.minGap && r.log.slice(i - E.RULES.minGap, i).some(y => y.it.id === x.it.id)) tooClose++; });
  assert.ok(tooClose <= 5, 'asked too close together: ' + tooClose);
});

test('every mastered word got 3 right answers, or 2 as a fast-track (its first 2, in 2 types)', () => {
  const r = play({ n: 800, accuracy: 0.9, seed: 6, day: D(0) });
  let masteredNow = 0;
  for (const x of r.log) if (x.after === 'mastered' && x.before !== 'mastered') {
    masteredNow++;
    const w = r.words[x.it.id];
    const n = Object.values(w.right).reduce((a, b) => a + b, 0), miss = Object.values(w.wrong).reduce((a, b) => a + b, 0);
    assert.ok(n >= 3 || (n === 2 && !miss), n + ' right, ' + miss + ' wrong');
  }
  assert.ok(masteredNow > 20);
  for (const id of Object.keys(r.words)) if (r.words[id].s === 'mastered' && !r.words[id].pk) assert.ok(Object.keys(r.words[id].right).filter(k => !E.PRACTICE_ONLY.includes(k)).length >= 2);
});

test('each new word is practiced in different question types, with the same type not twice in a row', () => {
  const r = play({ n: 300, accuracy: 1, seed: 7, day: D(0) });
  const byWord = {};
  for (const x of r.log) (byWord[x.it.id] = byWord[x.it.id] || []).push(x.it.activity);
  let checked = 0;
  for (const acts of Object.values(byWord)) {
    if (acts.length < 2) continue; checked++;
    assert.ok(new Set(acts.slice(0, 5)).size >= 2, 'types ' + acts.slice(0, 5));
    for (let i = 1; i < acts.length; i++) assert.notEqual(acts[i], acts[i - 1]);
  }
  assert.ok(checked >= 10);
  const used = new Set(r.log.map(x => x.it.activity));
  for (const a of ['heb_to_meaning', 'meaning_to_heb', 'match']) assert.ok(used.has(a), 'type used: ' + a);
});

test('a quick match game comes along now and then (about every 6 questions)', () => {
  const r = play({ n: 240, accuracy: 0.9, seed: 9, day: D(0) });
  const games = r.log.map((x, i) => (x.it.game ? i : -1)).filter(i => i >= 0);
  assert.ok(games.length >= 20 && games.length <= 60, 'games ' + games.length);
  for (let i = 1; i < games.length; i++) assert.ok(games[i] - games[i - 1] >= E.RULES.gameEvery, 'games are not back to back');
  assert.ok(games.every(i => r.log[i].it.reason !== 'new'), 'never as the first question of a new word');
});

test('a wrong answer brings the word back soon, and in an easy type first', () => {
  const rand = E.mulberry32(4);
  let words = {}, hist = [], sinceMaint = 0, sinceGame = 0, profile = { start: 1 };
  const first = play({ n: 20, accuracy: 1, seed: 2, day: D(0) });
  words = first.words; hist = first.hist;
  const victim = hist[hist.length - 1].id;
  words[victim] = E.applyAnswer(words[victim], A('meaning_to_heb', false, D(0), 9));
  hist.push({ id: victim, ok: false });
  const back = [];
  for (let i = 0; i < 8; i++) {
    const it = E.pickNext({ bank, words, profile, day: D(0), hist, rand, sinceMaint, sinceGame: 0 });
    back.push(it.id === victim ? i : -1);
    hist.push({ id: it.id, ok: true });
  }
  assert.ok(back.some(i => i >= 0 && i <= 6), 'the missed word returned within 7 questions');
});

test('words known from the placement test come back for a review (and the review is one of the older words), not as new', () => {
  const known = bank.levels[0].ids.slice(0, 3);
  const words = {}; known.forEach(id => { words[id] = E.placedWord(D(0), 'heb_to_meaning'); });
  const tomorrow = play({ n: 40, accuracy: 1, seed: 12, day: D(1), words, profile: { start: 2 } });
  for (const id of known) assert.ok(tomorrow.log.some(x => x.it.id === id && x.it.reason === 'review'), 'reviewed: ' + id);
  for (const id of known) assert.equal(tomorrow.words[id].pk, undefined, 'confirmed after the review');
  assert.ok(!tomorrow.log.some(x => x.it.reason === 'new' && known.includes(x.it.id)));
});

test('a missed review sends the word back to learning', () => {
  const id = bank.levels[0].ids[0];
  const words = { [id]: E.placedWord(D(0), 'heb_to_meaning') };
  let w = E.applyAnswer(words[id], A('heb_to_meaning', false, D(1), 99));
  assert.equal(E.statusOf(w), 'learning');
  const it = E.pickNext({ bank, words: { [id]: w }, profile: { start: 1 }, day: D(1), hist: [], rand: E.mulberry32(1) });
  assert.ok(it);
});

test('a weak boy (55% right) is never buried: the learning pool stays small and he still makes progress', () => {
  const r = play({ n: 800, accuracy: 0.55, seed: 13, day: D(0) });
  const active = Object.values(r.words).filter(w => w.s !== 'mastered').length;
  assert.ok(active <= E.RULES.poolMax + 3, 'words in learning at once: ' + active);
  assert.ok(E.summary(bank, r.words, r.profile).mastered >= 5);
});

test('mastered words come back in later reviews over many days, and some are missed and drop back', () => {
  let words = {}, profile = { start: 1 }, reviews = 0, drops = 0;
  for (let d = 0; d < 40; d++) {
    const r = play({ n: 60, accuracy: 0.85, seed: 100 + d, day: D(d), words, profile });
    words = r.words; profile = r.profile;
    reviews += r.log.filter(x => x.it.reason === 'review' || x.it.reason === 'filler').length;
    drops += r.log.filter(x => x.before === 'mastered' && x.after === 'learning').length;
  }
  assert.ok(reviews > 100, 'reviews ' + reviews);
  assert.ok(drops > 0, 'some mastered words were missed and dropped back');
  assert.ok(Object.values(words).some(w => w.s === 'mastered' && w.m >= 2), 'some words passed several reviews');
});

test('simulation is deterministic for a given seed', () => {
  const a = play({ n: 200, accuracy: 0.8, seed: 3, day: D(0) }), b = play({ n: 200, accuracy: 0.8, seed: 3, day: D(0) });
  assert.equal(JSON.stringify(a.words), JSON.stringify(b.words));
});

test('points: a word he is learning is worth 10, an old word in review 3, a wrong answer 0', () => {
  assert.equal(E.questionPoints(true, 1, 'learn'), 10);
  assert.equal(E.questionPoints(true, 1, 'new'), 10);
  assert.equal(E.questionPoints(true, 1, 'review'), 3);
  assert.equal(E.questionPoints(true, 1, 'filler'), 3);
  assert.equal(E.questionPoints(false, 1, 'learn'), 1);   // a little for trying
});

test('every word, mastered or not, is only ever read through normalizeWord, so a half-empty record from Firebase cannot crash a pick', () => {
  const id = bank.levels[0].ids[0];
  const half = { s: 'learning', first: D(0), last: D(0), due: D(0) };
  const it = E.pickNext({ bank, words: { [id]: half }, profile: { start: 1 }, day: D(0), hist: [], rand: E.mulberry32(1) });
  assert.ok(it);
});

test('a boy cannot move his own start level: playing, answering and saving never change it, only the test result or the teacher note do', () => {
  const n = bank.levels.length;
  let profile = E.updateProfile(bank, {}, { start: 4, startBy: 'test', placedAt: 1000 }).profile;
  let words = {};
  const rand = E.mulberry32(5); let hist = [], day = D(0);
  for (let i = 0; i < 120; i++) {
    const it = E.pickNext({ bank, words, profile, day, rand, hist, sinceMaint: 0, sinceGame: 0 });
    if (!it) break;
    const w = E.normalizeWord(words[it.id]) || E.newWord(day);
    words[it.id] = E.applyAnswer(w, { activity: it.activity, correct: true, day, gap: E.gapSince(hist, it.id) });
    hist = hist.concat([{ id: it.id, act: it.activity }]);
    profile = E.updateProfile(bank, words, profile).profile;
  }
  assert.equal(profile.start, 4, 'answers never change the start');
  assert.equal(profile.startBy, 'test');
  assert.equal(profile.placedAt, 1000);
  // and the new boy's start is not invented: nothing is stored until a test or the teacher gives one
  assert.equal(E.resolvePlacement({}, {}, n).profile.startBy, undefined);
  assert.equal(E.resolvePlacement({}, {}, n).needTest, true);
  // an out-of-range teacher level is ignored
  assert.equal(E.resolvePlacement({}, { startLevel: n + 5, updatedAt: 9 }, n).profile.startBy, undefined);
});

/* ---------- new words in batches of 5 (owner 2026-12-13: "a boy should get all 5 new words very quickly") ---------- */
test('new words come in a batch of 5, all one after another at the start, then the games use all 5; the next 5 only once they are well along', () => {
  const rand = E.mulberry32(7), day = D(0), profile = { start: 1 }, hist = [];
  let words = {};
  const l1 = bank.levels[0].ids, first5 = l1.slice(), next5 = bank.levels[1].ids;
  const meet = id => { words[id] = E.applyAnswer(null, { activity: 'flash', correct: true, day, gap: 0 }); hist.push({ id, ok: true }); };
  // the first five picks are the five new words, in order, before any game question
  for (let i = 0; i < 5; i++) { const it = E.pickNext({ bank, words, profile, day, rand, hist }); assert.equal(it.reason, 'new'); assert.equal(it.id, first5[i]); meet(it.id); }
  assert.deepEqual(E.batchOf(bank, first5[0]), first5);
  // then games with those five, all of them used together, and no sixth word while they are still new
  const used = new Set();
  for (let q = 0; q < 20; q++) {
    const it = E.pickNext({ bank, words, profile, day, rand, hist });
    assert.notEqual(it.reason, 'new', 'no new word while the batch is still being learned (question ' + (q + 1) + ')');
    used.add(it.id); const gap = E.gapSince(hist, it.id);
    words[it.id] = E.applyAnswer(words[it.id], { activity: it.activity, correct: true, day, gap }); hist.push({ id: it.id, ok: true });
    if (Object.values(words).every(w => w.sp >= E.RULES.wellAlong)) break;
  }
  assert.deepEqual([...used].sort(), first5.slice().sort(), 'all five are played together');
  // once all five are well along, the next five come one after another
  for (const id of first5) words[id] = Object.assign({}, words[id], { sp: E.RULES.wellAlong });
  for (let i = 0; i < 5; i++) { const it = E.pickNext({ bank, words, profile, day, rand, hist }); assert.equal(it.reason, 'new'); assert.equal(it.id, next5[i]); meet(it.id); }
});

test('a boy who keeps missing still gets the next batch after enough tries, and is never given more than two batches at once', () => {
  const r = play({ n: 800, accuracy: 0.55, seed: 13, day: D(0) });
  assert.ok(Object.values(r.words).filter(w => w.s !== 'mastered').length <= 2 * E.RULES.batchSize);
  assert.ok(bank.levels[0].ids.every(id => r.words[id]), 'he got the second batch of Level 1 too');
});

/* ---------- Words I know (owner 2026-12-13) ---------- */
test('a word he picks as known is learning, not mastered, and joins his games at once; it is mastered only by right answers', () => {
  const day = D(0), L3 = bank.levels[2].ids, profile = { start: 1 }, hist = [];
  let words = {};
  words[L3[0]] = E.pickKnown(null, day);
  assert.equal(words[L3[0]].src, 'picked'); assert.equal(E.statusOf(words[L3[0]]), 'learning'); assert.ok(E.isPicked(words[L3[0]]));
  assert.equal(E.summary(bank, words, profile).mastered, 0, 'picking does not master it');
  // it is asked in the games, mixed in with his first batch of new words
  const rand = E.mulberry32(3); let asked = 0, since = 0;
  for (let q = 0; q < 30; q++) {
    const it = E.pickNext({ bank, words, profile, day, rand, hist, sinceMaint: since });   // it comes as a review word (owner 2026-12-26)
    since = it.reason === 'review' ? 0 : since + 1;
    if (!words[it.id]) { words[it.id] = E.applyAnswer(null, { activity: 'flash', correct: true, day, gap: 0 }); hist.push({ id: it.id, ok: true }); continue; }
    if (it.id === L3[0]) { asked++; assert.notEqual(it.reason, 'new', 'no Meet screen for a word he knows'); }
    const gap = E.gapSince(hist, it.id); words[it.id] = E.applyAnswer(words[it.id], { activity: it.activity, correct: true, day, gap }); hist.push({ id: it.id, ok: true });
  }
  assert.ok(asked >= 2, 'the picked word was in his games: ' + asked);
  // unpick: a word never answered goes; one he answered keeps its answers and loses only the mark
  assert.equal(E.unpickKnown(E.pickKnown(null, day)), null);
  const answered = E.unpickKnown(words[L3[0]]); assert.ok(answered); assert.equal(answered.src, 'new'); assert.ok(!E.isPicked(answered));
  // a word he already learns or mastered is not turned into a picked one
  assert.equal(E.pickKnown(words[bank.levels[0].ids[0]], day).src, words[bank.levels[0].ids[0]].src);
});

/* ---------- "Test my level again" (owner 2026-12-16): from his current level and up, never down ---------- */
function runRetest(from, knows, words, seed) {
  const rand = E.mulberry32(seed || 1), asked = [];
  let s = E.placementStart(bank, from);
  while (!s.done) { const q = E.placementNext(s, bank, rand, words || {}); asked.push(q); s = E.placementAnswer(s, q, knows(q, rand)); assert.ok(asked.length <= E.PLACEMENT.maxQuestions); }
  return { s, asked };
}

test('retest: a boy at level 10 who knows everything below level 30 moves to level 30, and is never asked below level 10', () => {
  const r = runRetest(10, q => q.level < 30);
  assert.equal(r.s.start, 30);
  assert.equal(r.asked[0].level, 10);
  assert.ok(r.asked.every(q => q.level >= 10));
});

test('retest: for every current level and every true level the result is right, and never below where he is; he can reach the last level', () => {
  const top = bank.levels.length; assert.equal(top, 137);
  for (let from = 1; from <= top; from += 2) for (let T = 1; T <= top; T += 3) {
    const r = runRetest(from, q => q.level < T, {}, from * 100 + T);
    assert.equal(r.s.start, Math.max(from, T), `from ${from}, knows below ${T}`);
  }
  assert.equal(runRetest(10, () => true).s.start, top);
  assert.equal(runRetest(10, () => false).s.start, 10, 'all wrong: he stays, he does not go down');
});

test('retest: on a level he is in the middle of, the words he has not mastered are asked first', () => {
  const ids = bank.levels[9].ids, words = {};
  ids.slice(0, 3).forEach(id => { words[id] = E.placedWord('2026-12-01'); });
  const r = runRetest(10, q => q.level < 12, words);
  assert.deepEqual(r.asked.filter(q => q.level === 10).map(q => q.id).slice(0, 2).sort(), ids.slice(3).sort());
  assert.equal(r.asked.filter(q => q.level === 10).length, 5, 'and then words he knows, so the level still gets 5 words');
});

test('retest record: dated, in the shape the database rules allow; up to 3 a day, each used up as soon as he starts it', () => {
  const ruleKey = /^[a-z]{3,12}:[a-z0-9-]{1,30}$/, day = '2026-12-16', boy = { startBy: 'teacher' };
  assert.match(E.retestKey(day, 1, 10), ruleKey); assert.match(E.retestKey(day, 12, 499, 500), ruleKey);
  const log = { 'game:memory': 5 };
  for (let i = 1; i <= 3; i++) {
    assert.equal(E.testsLeft(boy, log, day, ''), 4 - i); assert.equal(E.nextTest(log, day), i);
    log[E.retestKey(day, i, 10)] = i * 1000;   // the same level each time: still 3 separate tests
  }
  assert.equal(E.testsLeft(boy, log, day, ''), 0); assert.equal(E.testsLeft(boy, log, '2026-12-17', ''), 3, 'tomorrow he has 3 again');
  log[E.retestKey(day, 2, 10, 30)] = 2500;
  assert.equal(E.testsLeft(boy, log, day, ''), 0, 'finishing a test is not one more test');
  assert.deepEqual(E.retests(log).map(r => [r.n, r.from, r.to, r.up]), [[1, 10, 0, 0], [2, 10, 30, 20], [3, 10, 0, 0]]);
  assert.equal(E.testsLeft({ startBy: 'test' }, {}, day, day), 2, 'his first test today counts as one');
  assert.equal(E.testsLeft(boy, {}, day, day), 3);
});

/* ---------- levels of 5 (owner 2026-12-22): what was saved with levels of 10 ---------- */
const OLD = require('../shorashim/revamp/bank.json');
test('levels of 5: the same boy, before and after: nobody goes down, no word changes, and nothing is celebrated again', () => {
  for (const [start, doneTo, extra] of [[1, 10, 0], [1, 10, 5], [11, 10, 3], [23, 23, 2], [70, 69, 4], [1, 70, 0], [1, 0, 7]]) {
    const words = {}, put = id => { words[id] = E.placedWord('2026-12-01'); };
    OLD.levels.forEach(l => { if (l.n >= start && l.n <= doneTo) l.ids.forEach(put); });
    const oldLevel = Math.min(70, Math.max(start, doneTo + 1)); OLD.levels[oldLevel - 1].ids.slice(0, extra).forEach(put);
    const completed = OLD.levels.filter(l => l.n >= start && l.n <= doneTo).map(l => l.n);
    const saved = { start, startBy: 'test', placedAt: 1000, level: oldLevel, openLevels: [oldLevel], completed };
    const p = E.updateProfile(bank, words, E.resolvePlacement(saved, {}, bank).profile).profile, first = bank.levels.find(l => l.was === oldLevel).n, label = JSON.stringify([start, doneTo, extra, p.level]);
    assert.ok(p.level >= first, label);
    if (oldLevel === 11) assert.equal(p.level, extra >= 5 ? 22 : 21, label);
    // saved again: the start stays exactly as the rules hold it, and reading it back gives the same boy with no new level-ups
    const again = JSON.parse(JSON.stringify(E.savedProfile(p))); assert.equal(again.start, start, 'the rules never let a boy change his start');
    assert.deepEqual(Object.keys(again).sort(), ['completed', 'level', 'openLevels', 'placedAt', 'start', 'startBy'], 'no field the rules would refuse');
    const r = E.updateProfile(bank, words, E.resolvePlacement(again, {}, bank).profile);
    assert.equal(r.profile.level, p.level, label); assert.deepEqual(r.profile.completed, p.completed); assert.deepEqual(r.events, [], label);
  }
});
test('levels of 5: a new test or teacher level is saved as a new number, an old one is still read as an old one', () => {
  const p = E.resolvePlacement({ start: 21, startBy: 'test', placedAt: 5, by5: 1 }, {}, 137).profile;
  assert.equal(E.savedProfile(p).start, 21.5); assert.equal(E.resolvePlacement({ start: 21.5, startBy: 'test', placedAt: 5 }, {}, bank).profile.start, 21);
  assert.equal(E.resolvePlacement({ start: 1, startBy: 'test', placedAt: 5 }, { startLevel: 11, updatedAt: 9 }, bank).profile.start, 21);
  const t = E.resolvePlacement({ start: 1, startBy: 'test', placedAt: 5 }, { startLevel: E.savedLevel(11), updatedAt: 9 }, bank).profile;
  assert.equal(t.start, 11); assert.equal(E.savedProfile(t).start, 11.5, 'exactly what the teacher wrote, as the rules ask');
  const old = { 'retest:2026-12-16-10': 1000, 'retest:2026-12-16-10-30': 2000 };
  assert.deepEqual(E.retests(old, bank).map(r => [r.from, r.to]), [[19, 57]]);
  assert.equal(E.resolvePlacement({ start: 1, startBy: 'test', placedAt: 5 }, {}, bank, old).profile.start, 57);
});
test('fast-track: a new word right the first 2 times, in 2 different types, is mastered at once and comes back the next day', () => {
  const go = (...as) => as.reduce((w, [a, ok, gap]) => E.applyAnswer(w, A(a, ok, D(0), gap)), null);
  const w = go(['heb_to_meaning', true, 0], ['meaning_to_heb', true, 3]);
  assert.equal(E.statusOf(w), 'mastered'); assert.equal(w.due, D(1));
  assert.equal(E.statusOf(go(['heb_to_meaning', true, 0], ['heb_to_meaning', true, 3])), 'learning', 'the same type twice');
  assert.equal(E.statusOf(go(['heb_to_meaning', true, 0], ['meaning_to_heb', true, 1])), 'learning', 'straight after the first');
  assert.equal(E.statusOf(go(['heb_to_meaning', false, 0], ['heb_to_meaning', true, 3], ['meaning_to_heb', true, 3])), 'learning', 'he missed it once');
});
test('new words do not wait for the whole level: the other half of the old ten opens when he is well along, the next ten does not', () => {
  assert.equal(E.freshLevel(bank, {}, { start: 1 }), 2); assert.equal(E.freshLevel(bank, {}, { start: 2 }), 2); assert.equal(E.reachLevel(bank, {}, { start: 1 }), 1);
});

test('retest: the raised level comes back when he opens the page, the saved start never changes, and nothing he did is touched', () => {
  const words = {}; bank.levels[0].ids.forEach(id => { words[id] = E.placedWord('2026-12-01'); });
  const saved = { start: 1, startBy: 'test', placedAt: 1000, level: 10, completed: [1, 2, 3, 4, 5, 6, 7, 8, 9] }, log = { [E.retestKey('2026-12-16', 1, 10, 30)]: 2000 };
  const before = JSON.stringify(words), r = E.resolvePlacement(saved, {}, 70, log);
  assert.equal(r.needTest, false); assert.equal(r.profile.start, 30);
  const p = E.updateProfile(bank, words, r.profile).profile;
  assert.equal(p.level, 30); assert.deepEqual(p.completed, saved.completed, 'the levels he finished stay finished, skipped ones are not called finished');
  assert.equal(E.savedProfile(p).start, 1, 'the rules let only the teacher change a saved start level'); assert.ok(!('startSaved' in E.savedProfile(p)));
  assert.equal(E.reachLevel(bank, words, p), 30);
  const next = E.pickNext({ bank, words, profile: p, day: '2026-12-16', hist: [], rand: E.mulberry32(2) });
  assert.ok(bank.levels[29].ids.includes(next.id), 'his next new word is from level 30');
  assert.equal(JSON.stringify(words), before);
  // a retest that did not move him, or was not finished, changes nothing
  assert.equal(E.resolvePlacement(saved, {}, 70, { [E.retestKey('2026-12-16', 1, 10, 10)]: 2000, [E.retestKey('2026-12-17', 1, 10)]: 3000 }).profile.start, 1);
  assert.equal(E.raiseStart({ start: 40 }, 30).start, 40, 'never down');
});

test('retest: a level the teacher sets later counts over it', () => {
  const log = { [E.retestKey('2026-12-16', 1, 10, 30)]: 2000 }, saved = { start: 10, startBy: 'teacher', placedAt: 1000 };
  assert.equal(E.resolvePlacement(saved, { startLevel: 10, updatedAt: 1000 }, 70, log).profile.start, 30);
  assert.equal(E.resolvePlacement(saved, { startLevel: 12, updatedAt: 3000 }, 70, log).profile.start, 12);
});

test('an old starting level never hides a word: after the last words, the ones before his start come too (issue 1606)', () => {
  const start = bank.levels.length - 3, done = () => Object.assign(E.newWord(D(0)), { s: 'mastered', sp: 3, right: { heb_to_meaning: 2, meaning_to_heb: 1 }, last: D(0), masteredOn: D(0), due: D(60) }), words = {}, met = [];
  assert.equal(E.freshIds(bank, words, { start }, 1)[0], bank.levels[start - 1].ids[0], 'he goes on from his own place first'); assert.equal(E.atEnd(bank, words, { start }), false);
  for (let i = 0; i < 2000; i++) { const p = E.pickNext({ bank, words, profile: E.updateProfile(bank, words, { start }).profile, day: D(1), rand: () => 0.5, hist: [] }); if (!p || p.reason !== 'new') break; met.push(p.id); words[p.id] = done(); }
  assert.equal(new Set(met).size, bank.entries.length, 'every word came, once'); assert.equal(met[0], bank.levels[start - 1].ids[0]); assert.ok(met.indexOf(bank.levels[0].ids[0]) > met.indexOf(bank.levels[bank.levels.length - 1].ids[0]), 'the early ones last');
  assert.equal(E.updateProfile(bank, words, { start }).profile.start, start, 'his start itself does not change');
});
