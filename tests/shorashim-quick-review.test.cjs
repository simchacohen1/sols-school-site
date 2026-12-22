'use strict';
// Quick review (owner 2026-12-22): 10 to 15 old words, fast. One wrong tap on a mastered word there never sends it back to learning; missing it again later does.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const dir = path.join(__dirname, '..', 'shorashim', 'revamp');
const E = require(path.join(dir, 'engine.js')), bank = JSON.parse(fs.readFileSync(path.join(dir, 'bank.json'), 'utf8'));
const DAY = '2026-12-22', ids = bank.entries.slice(0, 40).map(e => e.id);
const mastered = (over) => Object.assign(E.newWord('2026-12-01'), { s: 'mastered', sp: 4, right: { heb_to_meaning: 2, meaning_to_heb: 2 }, due: '2027-01-20', gap: 30, m: 4, masteredOn: '2026-12-02' }, over);
const tap = (w, correct, quick, day) => E.applyAnswer(w, { activity: 'heb_to_meaning', correct, day: day || DAY, quick });

test('one wrong tap in Quick review keeps the word mastered and brings it back sooner', () => {
  const w = tap(mastered(), false, true);
  assert.equal(w.s, 'mastered'); assert.equal(w.due, DAY); assert.equal(w.masteredOn, '2026-12-02'); assert.equal(w.wrong.heb_to_meaning, 1); assert.ok(E.missedOnce(w));
  const words = Object.fromEntries(ids.slice(0, 30).map(id => [id, mastered({ last: '2026-12-01' })])); words[ids[29]] = w;
  for (let s = 1; s < 20; s++) assert.ok(E.quickQueue({ bank, words, rand: E.mulberry32(s) }).includes(ids[29]), 'it is in the next Quick review, though he saw it today');
});
test('wrong again in a later round sends it back to learning, wherever that is', () => {
  const once = tap(mastered(), false, true);
  assert.equal(tap(once, false, true).s, 'learning', 'in another Quick review');
  assert.equal(tap(once, false, false).s, 'learning', 'in a normal round or a speed run');
  // also after it was saved and read back (Firebase turns lists into objects)
  assert.equal(tap(E.normalizeWord(Object.assign({}, once, { recent: { 0: 0 } })), false, true).s, 'learning');
});
test('a right answer in between clears the miss', () => {
  for (const quick of [true, false]) {
    const ok = tap(tap(mastered(), false, true), true, quick, '2026-12-23');
    assert.equal(ok.s, 'mastered'); assert.ok(!E.missedOnce(ok)); assert.ok(ok.due > '2026-12-23');
    assert.equal(tap(ok, false, true).s, 'mastered', 'he starts fresh');
  }
});
test('the mastery rules everywhere else are the same: a wrong answer on a mastered word drops it at once', () => {
  assert.equal(tap(mastered(), false, false).s, 'learning'); assert.equal(tap(mastered(), false).s, 'learning');
  const l = E.newWord('2026-12-01'); l.sp = 3; l.right = { heb_to_meaning: 3 };
  for (const c of [true, false]) assert.deepEqual(tap(l, c, true), tap(l, c, false), 'a word he is learning is answered like in a speed run');
  assert.equal(tap(l, true, true).s, 'learning', 'one meaning type is still not enough');
});
test('a word known only from the placement test stays unconfirmed after one miss', () => { const w = tap(E.placedWord('2026-12-01'), false, true); assert.equal(w.s, 'mastered'); assert.equal(w.pk, 1); });
test('the words: 10 to 15 old ones, none new, waits below 10', () => {
  const words = Object.fromEntries(ids.slice(0, 9).map(id => [id, mastered()])); words[ids[20]] = E.newWord(DAY);   // met, never answered: not an old word
  assert.deepEqual(E.quickQueue({ bank, words }), []);
  words[ids[9]] = mastered(); const ten = E.quickQueue({ bank, words }); assert.equal(ten.length, 10); assert.ok(!ten.includes(ids[20]));
  ids.forEach(id => { words[id] = mastered(); }); const q = E.quickQueue({ bank, words }); assert.equal(q.length, 15); assert.equal(new Set(q).size, 15);
});
test('slow and wrong words come, at most 7, and the rest are the ones not seen for the longest time', () => {
  const words = Object.fromEntries(ids.map((id, i) => [id, mastered({ last: E.addDays('2026-10-01', i) })]));
  const slow = ids.slice(30, 33), oldest = ids.slice(0, 12); words[ids[35]] = Object.assign(E.newWord(DAY), { s: 'needs', wrong: { match: 2 }, recent: [0, 0], last: DAY });
  const q = E.quickQueue({ bank, words, slow, rand: E.mulberry32(3) });
  assert.deepEqual(q.slice().sort(), slow.concat(ids[35], oldest.slice(0, 11)).sort());
  const many = E.quickQueue({ bank, words, slow: ids.slice(20), rand: E.mulberry32(4) });
  assert.equal(many.filter(id => ids.indexOf(id) >= 20).length, 7); assert.equal(many.length, 15);
});
test('nothing saved outside the fields the database accepts', () => { for (const w of [tap(mastered(), false, true), tap(tap(mastered(), false, true), true, true)]) assert.deepEqual(Object.keys(w).filter(k => !E.WORD_FIELDS.includes(k)), []); });
