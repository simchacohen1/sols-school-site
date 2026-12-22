/* Owner 2026-12-22: while a boy learns words, practice asks only about the meaning. shoresh, spot_base, word_family and fill_pasuk are a separate
   mode he opens himself, only after he mastered the words. These tests keep them out of normal practice. */
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const E = require('../shorashim/revamp/engine.js'), R = require('../shorashim/revamp/rounds.js'), L = require('../shorashim/revamp/lists.js'), B = require('../shorashim/shoresh-bank.js');
const fresh = f => JSON.parse(fs.readFileSync('shorashim/revamp/' + f, 'utf8'));
const mark = bank => { bank.entries.forEach(e => { const r = B.rootOfItem({ front: e.he, english: e.en }); if (r) e.root = r.id; }); return bank; };
const main = mark(fresh('bank.json')), perek = mark(L.perekBank(fresh('perakim.json'), '23', main.entries));
const FOUR = ['shoresh', 'spot_base', 'word_family', 'fill_pasuk'], NORMAL = ['heb_to_meaning', 'meaning_to_heb', 'match', 'odd_one_out', 'trace', 'flash'], DAY = '2026-12-22';
const mastered = () => Object.assign(E.newWord('2026-12-01'), { s: 'mastered', sp: 4, right: { heb_to_meaning: 2, meaning_to_heb: 2 }, due: '2099-01-01' });
const app = fs.readFileSync('shorashim/revamp/app.js', 'utf8');

test('normal practice never offers the four types, even for a word that could play all of them', () => {
  const rich = { id: 'x', he: 'x', en: 'x', root: 'r', forms: [{}, {}, {}], perek: ['1'], look: ['y'] };
  assert.deepEqual([...E.SHORESH_MODE].sort(), [...FOUR].sort());
  assert.deepEqual(E.availableActivities(rich).sort(), [...NORMAL].sort());
  assert.deepEqual(E.shoreshActivities(rich).sort(), [...FOUR].sort());
  for (const bank of [main, perek]) for (const e of bank.entries) for (const a of E.availableActivities(e)) assert.ok(NORMAL.includes(a), a);
  for (let s = 1; s < 80; s++) for (const easy of [true, false]) assert.ok(!FOUR.includes(E.chooseActivity(rich, null, E.mulberry32(s), easy, null, FOUR)), 'not even when a round asks for them');
});

test('a whole sitting on My Path and on a perek: no shoresh game is planned, skipped into or asked, and words still get mastered', () => {
  for (const bank of [main, perek]) {
    let done = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const rand = E.mulberry32(seed), words = {}, hist = []; let plan = null, n = 0;
      for (let q = 0; q < 120; q++) {
        if (!plan || n >= R.planSize(plan)) { plan = R.planRound({ total: 9999, rand, counts: E.playCounts(bank, words, { start: 1 }, DAY) }); n = 0; }
        n++;
        if (q % 9 === 0) plan = R.skipBlock(plan, n, { total: 9999, rand });
        const style = R.blockAt(plan, n).game, it = E.pickNext({ bank, words, profile: { start: 1 }, day: DAY, rand, hist, sinceMaint: q % 5, sinceGame: q % 7, allowed: R.STYLE_ACTIVITIES[style] });
        if (!it) break;
        const game = R.gameFor({ style, activity: it.activity, total: 9999, rand });
        assert.ok(NORMAL.includes(it.activity), it.activity);
        assert.ok(!R.SHORESH_GAMES.includes(style) && !R.SHORESH_GAMES.includes(game), style + ' ' + game);
        words[it.id] = E.applyAnswer(words[it.id] || null, { activity: it.activity, correct: true, day: DAY, gap: E.gapSince(hist, it.id) });
        hist.push({ id: it.id, ok: true });
      }
      done += Object.values(words).filter(w => w.s === 'mastered').length;
    }
    assert.ok(done / 12 >= 5, 'words are still mastered: ' + done / 12);
  }
});

test('mastery needs right answers in 2 MEANING types: an old shoresh answer does not count as one', () => {
  const old = Object.assign(E.newWord(DAY), { sp: 9, right: { heb_to_meaning: 3, shoresh: 5, spot_base: 2, word_family: 1, fill_pasuk: 1 } });
  assert.equal(E.meetsMastery(old), false);
  const w = E.applyAnswer(old, { activity: 'heb_to_meaning', correct: true, day: DAY, gap: 9 });
  assert.equal(w.s, 'learning');
  assert.equal(E.applyAnswer(w, { activity: 'match', correct: true, day: DAY, gap: 9 }).s, 'mastered');
});

test('an answer in the Shoresh mode never changes a word: a wrong one keeps it mastered, a right one is no step to mastery', () => {
  for (const a of FOUR) {
    for (const correct of [true, false]) assert.deepEqual(E.applyAnswer(mastered(), { activity: a, correct, day: DAY, gap: 9 }), mastered());
    assert.equal(E.applyAnswer(null, { activity: a, correct: true, day: DAY }), null);
  }
  assert.ok(E.statusOf(Object.assign(mastered(), { right: { heb_to_meaning: 1, shoresh: 3 } })) === 'mastered', 'a word already mastered stays mastered');
  const rec = app.slice(app.indexOf('function record(ok, res)'), app.indexOf('/* only time he was really practising'));
  assert.ok(rec.includes('const w = R0.sh ? before : E.applyAnswer(') && rec.includes('if (!R0.sh) st.words[item.id] = w;') && rec.includes('if (!R0.sh) st.store.saveWord('), 'the page does not touch or save the word');
});

test('a perek: the Shoresh games open only when EVERY word of it is mastered, also the words without a shoresh', () => {
  const words = {}, ids = perek.entries.map(e => e.id), noRoot = perek.entries.find(e => !e.root).id;
  let m = E.shoreshMode(perek, words, {}, true);
  assert.deepEqual([m.show, m.open, m.left], [true, false, 74]);
  ids.forEach(id => { words[id] = mastered(); }); words[noRoot] = E.newWord(DAY);
  m = E.shoreshMode(perek, words, { completed: [1, 2, 3] }, true);
  assert.deepEqual([m.open, m.left], [false, 1], 'one word left keeps it closed');
  words[noRoot] = mastered();
  m = E.shoreshMode(perek, words, {}, true);
  assert.ok(m.open && m.left === 0); assert.deepEqual(m.ids, perek.entries.filter(e => e.root).map(e => e.id));
});

test('My Path: opens with his first finished level that has shoresh words, and uses only his finished levels', () => {
  const words = {}, rooted = id => !!main.entries.find(e => e.id === id).root, finish = n => main.levels[n - 1].ids.forEach(id => { words[id] = mastered(); });
  const first = main.levels.find(l => l.ids.some(rooted)).n, before = main.levels.slice(0, first);
  const mode = () => E.shoreshMode(main, words, E.updateProfile(main, words, { start: 1 }).profile, false);
  assert.equal(mode().open, false); assert.equal(mode().left, before.reduce((t, l) => t + l.ids.length, 0));
  for (let n = 1; n < first; n++) finish(n);
  assert.equal(mode().open, false, 'a finished level without shoresh words does not open an empty mode'); assert.equal(mode().left, main.levels[first - 1].ids.length);
  finish(first);
  const m = mode(); assert.ok(m.open); assert.deepEqual(m.ids, main.levels[first - 1].ids.filter(rooted));
  assert.equal(E.shoreshMode({ entries: [{ id: 'a' }], levels: [{ n: 1, ids: ['a'] }] }, {}, {}, false).show, false, 'no button for a list without shoresh words');
});

test('a Shoresh round: Find the shoresh then Spot the words, up to 5 each, no shoresh twice in a game, new ones first next time', () => {
  const pool = perek.entries.filter(e => e.root).map(e => ({ id: e.id, root: e.root }));
  const items = R.planShoresh(pool, { rand: E.mulberry32(3) });
  assert.deepEqual(R.planOf(items), [{ game: 'findshoresh', n: 5 }, { game: 'spotwords', n: 5 }]);
  assert.equal(new Set(items.map(x => x.root)).size, 10);
  const seen = {}; items.forEach(x => { seen[x.root] = 1; });
  assert.ok(R.planShoresh(pool, { seen, rand: E.mulberry32(4) }).every(x => !seen[x.root]), 'the next round brings other shorashim');
  const few = R.planShoresh([{ id: 'a', root: 'r1' }, { id: 'b', root: 'r2' }, { id: 'c', root: 'r2' }], { rand: E.mulberry32(1) });
  assert.deepEqual(R.planOf(few), [{ game: 'findshoresh', n: 2 }, { game: 'spotwords', n: 2 }]);
  assert.deepEqual(R.planOf(R.skipShoresh(items, 3)), [{ game: 'findshoresh', n: 2 }, { game: 'spotwords', n: 5 }]);
  assert.deepEqual(R.planOf(R.skipShoresh(items, 6)), [{ game: 'findshoresh', n: 5 }]);
  for (const x of items) { assert.ok(B.buildFindQuestion({ learned: [x.root] })); assert.ok(B.buildSpotRound({ rootId: x.root })); }
});
