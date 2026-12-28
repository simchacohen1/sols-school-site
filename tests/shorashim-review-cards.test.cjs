/* Shorashim: Continue Learning starts with review cards (owner 2026-12-26, phase 2), one race over several words and the robot's bonus (owner 2026-12-27). */
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const E = require('../shorashim/revamp/engine.js'), C = require('../shorashim/revamp/cards.js'), R = require('../shorashim/revamp/rounds.js'), Q = require('../shorashim/revamp/quiz.js');
const bank = JSON.parse(fs.readFileSync('shorashim/revamp/bank.json', 'utf8')), ALL = bank.levels.flatMap(l => l.ids), DAY = '2026-12-27';
const app = fs.readFileSync('shorashim/revamp/app.js', 'utf8').replace(/\r\n/g, '\n');
const word = o => Object.assign(E.newWord('2026-12-01'), { s: 'mastered', sp: 4, right: { heb_to_meaning: 2, meaning_to_heb: 1 }, due: '2099-01-01', last: '2026-12-01' }, o);
const boy = (n, o = () => ({})) => Object.fromEntries(ALL.slice(0, n).map((id, i) => [id, word(o(i, id))]));
const start = (words, more = {}) => C.start({ bank, words, day: DAY, rand: E.mulberry32(3), ...more });

test('50 cards a day when he knows at least 50 words, else all of them; only words he mastered or says he knows', () => {
  assert.equal(start(boy(80)).queue.length, 50); assert.equal(start(boy(50)).queue.length, 50); assert.equal(start(boy(7)).queue.length, 7); assert.equal(start({}).queue.length, 0);
  const words = boy(3); words[ALL[10]] = E.newWord('2026-12-01');   // still learning: not a review card
  assert.deepEqual(start(words).queue.slice().sort(), ALL.slice(0, 3).sort());
  assert.equal(C.step(start({})), 'end', 'a new boy goes straight to new words');
});
test('hard and missed words first, then the ones that are due, then the ones not seen longest; answered right today = not again today', () => {
  const w = boy(6, i => ({ last: '2026-12-0' + (9 - i) })); const [a, b, c, d, e, f] = ALL;
  w[c].due = '2026-12-20'; w[d].rightDays = [DAY];
  assert.deepEqual(start(w, { again: [b] }).queue, [b, c, f, e, a]);
});
test('Got it finishes a card; Practice again brings it back after a few cards, at most twice, and it comes first the next day', () => {
  let s = start(boy(12)); const id = s.queue[0];
  s = C.answer(s, false); assert.equal(s.queue.indexOf(id), C.CARDS.backAfter); assert.deepEqual(s.again, [id]);
  let seen = 1; for (let i = 0; i < 200 && C.step(s) !== 'end'; i++) { if (C.step(s) === 'check') { s = C.checked(s, []); continue; } if (s.queue[0] === id) seen++; s = C.answer(s, s.queue[0] !== id); }
  assert.equal(C.step(s), 'end'); assert.equal(seen, 3); assert.equal(s.done.length, 12); assert.equal(s.total, 12);
  assert.equal(start(boy(12), { again: s.again }).queue[0], id);
});
test('a check after every 10 cards, 6 pairs then multiple choice in turn; missed words come back; a review always ends', () => {
  let s = start(boy(80)), checks = [], n = 0; const pair = (ids, k) => Q.distinct(bank, ids, k);
  while (C.step(s) !== 'end' && n++ < 1000) { if (C.step(s) === 'card') { s = C.answer(s, true); continue; }
    const c = C.check(s, pair); checks.push(c.kind); assert.ok(c.ids.every(id => s.seen.includes(id))); assert.equal(c.ids.length, c.kind === 'pairs' ? 6 : Math.min(4, s.seen.length)); s = C.checked(s, c.ids); }   // even when he misses everything
  assert.ok(n < 1000, 'it ends'); assert.equal(checks[0], 'pairs'); assert.equal(checks[1], 'choice'); assert.equal(s.done.length, 50);
});
test('stop and go on the same day; a new day starts a new list; a word that is not his any more is left out', () => {
  const w = boy(20); let s = start(w); s = C.answer(C.answer(s, true), false); const kept = JSON.parse(JSON.stringify(s)), o = { bank, words: w, day: DAY };
  assert.deepEqual(C.resume(kept, o).queue, s.queue); assert.equal(C.resume(kept, { ...o, day: '2026-12-28' }), null); assert.equal(C.resume(null, o), null); assert.equal(C.resume({ day: DAY }, o), null);
  const less = { ...w }; delete less[s.queue[2]]; assert.ok(!C.resume(kept, { ...o, words: less }).queue.includes(s.queue[2]));
});
test('saying "Got it" is never an answer: the cards never touch his saved words or points', () => {
  const said = app.slice(app.indexOf('function cardSaid('), app.indexOf('/* A short check'));
  assert.doesNotMatch(said, /saveWord|applyAnswer|checkAnswer|questionPoints|pointsTotal|savePoints/);
  assert.doesNotMatch(fs.readFileSync('shorashim/revamp/cards.js', 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''), /saveWord|applyAnswer|points/);
});
test('a check is a real answer, but with its pictures it never masters a word, and one miss never takes a mastered word away', () => {
  let w = E.newWord('2026-12-01'); for (let i = 0; i < 12; i++) w = E.checkAnswer(w, { activity: i % 2 ? 'match' : 'heb_to_meaning', correct: true, day: '2026-12-' + String(10 + i) });
  assert.notEqual(E.statusOf(w), 'mastered');
  const m = E.checkAnswer(word({}), { activity: 'match', correct: false, day: DAY }); assert.equal(E.statusOf(m), 'mastered');
  assert.equal(E.statusOf(E.checkAnswer(word({}), { activity: 'match', correct: true, day: DAY })), 'mastered');
});
test('the old booklet and a class that goes by booklet weeks keep their own practice: no review cards there', () => {
  assert.match(app, /function cardsToday\(\) \{\n\s+if \(byWeek\(\) \|\| st\.side === 'booklet'\) return null;/);
});
test('6 pairs never hold two words with the same meaning or spelling', () => {
  const by = new Map(bank.entries.map(e => [e.id, e])), ids = Q.distinct(bank, ALL, 40);
  assert.equal(new Set(ids.map(i => by.get(i).en)).size, 40); assert.equal(Q.distinct(bank, [ALL[0], ALL[0]], 2), null);
});

test('a race: words picked before it starts, none twice, no word he has not met; fewer words = a shorter race', () => {
  const words = Object.fromEntries(ALL.slice(0, 8).map(id => [id, Object.assign(E.newWord('2026-12-01'), { due: '2020-01-01' })]));
  const more = had => E.pickNext({ bank, words, profile: { start: 1 }, day: DAY, rand: E.mulberry32(had.length + 1), noNew: true, allowed: R.STYLE_ACTIVITIES.race, hist: had.map(x => ({ id: x.id, ok: true })), sinceMaint: 0, sinceGame: 0, skipIds: had.map(x => x.id) });
  const items = R.raceItems({ id: ALL[0], activity: 'heb_to_meaning' }, 5, more);
  assert.equal(items.length, 5); assert.equal(new Set(items.map(x => x.id)).size, 5); assert.ok(items.every(x => words[x.id] && ['heb_to_meaning', 'meaning_to_heb'].includes(x.activity)));
  const list = [ALL[1], ALL[2]]; assert.equal(R.raceItems({ id: ALL[0], activity: 'match' }, 5, () => (list.length ? { id: list.shift(), activity: 'match' } : null)).length, 3);
  assert.equal(R.raceItems({ id: ALL[0], activity: 'match' }, 5, () => ({ id: ALL[0], activity: 'match' })).length, 1, 'the same word is not taken twice');
});
test('a shorter race or no race changes only its own turn of the round', () => {
  const plan = [{ game: 'mc', n: 5 }, { game: 'race', n: 5 }];
  assert.deepEqual(R.setBlock(plan, 6, 3), [{ game: 'mc', n: 5 }, { game: 'race', n: 3 }]); assert.deepEqual(R.setBlock(plan, 6, 5, 'mc'), [{ game: 'mc', n: 5 }, { game: 'mc', n: 5 }]);
  assert.deepEqual(R.setBlock(plan, 8, 3, 'mc'), [{ game: 'mc', n: 5 }, { game: 'race', n: 2 }, { game: 'mc', n: 3 }]); assert.equal(plan[1].n, 5, 'the plan it was given is not changed');
});
test('a race is never one question on its own, and winning gives its bonus once', () => {
  for (let i = 1; i < 300; i++) assert.notEqual(R.chooseGame({ activity: i % 2 ? 'heb_to_meaning' : 'meaning_to_heb', used: [], total: 9999, rand: E.mulberry32(i) }), 'race');
  const g = fs.readFileSync('shorashim/revamp/games.js', 'utf8'), race = g.slice(g.indexOf('function race('), g.indexOf('const RACE ='));
  assert.equal(R.RACE.winBonus, 5); assert.match(race, /won = end && ran < limit/); assert.match(race, /bonus: won \? RACE\.winBonus : 0/); assert.match(race, /ok: mistakes === 0/);
});
