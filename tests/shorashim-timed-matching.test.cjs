'use strict';
/* Owner 2026-12-24: the timed Matching game, an extra game only: 6, 9 or 12 pairs, a timer, his best time saved, never part of the path. */
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const M = require('../shorashim/revamp/match.js'), Rw = require('../shorashim/revamp/rewards.js'), E = require('../shorashim/revamp/engine.js'), Rd = require('../shorashim/revamp/rounds.js');
const read = f => fs.readFileSync('shorashim/revamp/' + f, 'utf8').replace(/\r\n/g, '\n'), app = read('app.js'), html = read('index.html');
const w = (id, he, en) => ({ id, he: he || 'he' + id, en: en || 'en' + id }), list = (p, n) => Array.from({ length: n }, (_, i) => w(p + i));

test('only the sizes he has enough words for are open, and the others say how many more words they need', () => {
  assert.deepEqual(M.sizes(0).map(s => s.more), [6, 9, 12]);
  assert.deepEqual(M.sizes(9), [{ n: 6, more: 0 }, { n: 9, more: 0 }, { n: 12, more: 3 }]);
  assert.deepEqual(M.sizes(40).map(s => s.more), [0, 0, 0]);
});
test('a game mixes the words he is learning with review words, and either side fills in for the other', () => {
  for (let s = 1; s < 60; s++) {
    const rand = E.mulberry32(s), mine = got => got.filter(x => x.id[0] === 'l').length;
    for (const n of M.SIZES) {
      const both = M.pick(list('l', 20), list('r', 20), n, rand); assert.equal(both.length, n); assert.equal(mine(both), Math.ceil(n * 2 / 3)); assert.equal(new Set(both.map(x => x.id)).size, n);
      assert.equal(M.pick(list('l', 20), [], n, rand).length, n); assert.equal(M.pick([], list('r', 20), n, rand).length, n);
      assert.equal(mine(M.pick(list('l', 20), list('r', 1), n, rand)), n - 1); assert.equal(mine(M.pick(list('l', 1), list('r', 20), n, rand)), 1);
    }
  }
});
test('two words written the same are never on one board', () => {
  const got = M.pick([w('a', 'אב', 'father'), w('b', 'אב', 'month')], [w('c', 'בן', 'son')], 6, E.mulberry32(3));
  assert.equal(got.filter(x => x.he === 'אב').length, 1); assert.equal(M.distinct([w('a', 'אב', 'x'), w('b', 'אב', 'y'), { id: 'c', he: 'בן', en: '' }]).length, 1);
});
test('every word gives one Hebrew and one English card; words with the same meaning fit either card', () => {
  const cards = M.cards([w('a', 'אמר', 'said'), w('b', 'דבר', 'Said '), w('c', 'הלך', 'went')], E.mulberry32(5)), c = k => cards.find(x => x.key === k);
  assert.equal(cards.length, 6);
  assert.ok(M.isMatch(c('ha'), c('ea')) && M.isMatch(c('ha'), c('eb')) && M.isMatch(c('ea'), c('hb')));
  assert.ok(!M.isMatch(c('ha'), c('ec')) && !M.isMatch(c('ha'), c('hb')) && !M.isMatch(c('ea'), c('eb')) && !M.isMatch(c('ha'), null));
});
test('the clock, and only a faster time is a record', () => {
  assert.equal(M.clock(0), '0:00.0'); assert.equal(M.clock(345), '0:34.5'); assert.equal(M.clock(1234), '2:03.4');
  assert.ok(M.beats(300, 0) && M.beats(299, 300)); assert.ok(!M.beats(300, 300) && !M.beats(301, 300) && !M.beats(0, 300) && !M.beats(36000, 0));
  assert.equal(M.bestOf({ 'best:match-9': 412 }, 9), 412); assert.equal(M.bestOf({ 'best:match-9': 412 }, 6), 0); assert.equal(M.bestOf(null, 6), 0);
});
test('best times fit the live rule, and are never read as a reward, a level test or a perek check', () => {
  const saved = Object.fromEntries(M.SIZES.map(n => [M.bestKey(n), 345]));
  for (const k of Object.keys(saved)) { assert.match(k, Rw.KEY_RE); assert.ok(M.isBest(k)); }
  assert.ok(![...Rw.catalog().map(x => x.id)].some(M.isBest)); assert.deepEqual(Rw.unlockedGames({ total: 0 }, saved), Rw.unlockedGames({ total: 0 }, {}));
  assert.deepEqual(E.retests(saved), []); assert.deepEqual(E.perekCheck(saved, '23'), E.perekCheck({}, '23'));
});
test('saving: a slower time never replaces a faster one, and saving points does not write a best time back', async () => {
  require('../shorashim/revamp/store.js'); const make = globalThis.ShorashimStore.forStudent;
  const data = {}, writes = [];
  const db = { ref: p => ({ update: async u => { writes.push(u); }, set: async () => {}, transaction: async fn => { const v = fn(data[p] === undefined ? null : data[p]); if (v !== undefined) data[p] = v; return { snapshot: { val: () => data[p] } }; } }) };
  const store = make(db, 'ws', 'cls', 'boy'), key = M.bestKey(6);
  assert.equal(await store.saveBest(key, 400), 400); assert.equal(await store.saveBest(key, 500), 400); assert.equal(await store.saveBest(key, 350), 350);
  assert.equal(Object.values(data)[0], 350);
  await store.savePoints({ mark: globalThis.ShorashimStore.newMark(), sent: 5, unlocked: { 'badge:x': 1, [key]: 900 } });
  const pts = Object.entries(data).find(([k]) => /points$/.test(k))[1]; assert.equal(pts.total, 5); assert.equal(pts.unlocked['badge:x'], 1); assert.ok(!(key in pts.unlocked)); assert.deepEqual(writes, []);
});
test('it is an extra game only: not in a round, and it gives no answers, points or mastery', () => {
  assert.ok(!Object.keys(Rd.GAMES).some(g => /pair|timed/.test(g))); assert.match(html, /id="pairsBtn"/);
  const code = app.slice(app.indexOf('Timed Matching (match.js)'), app.indexOf('const hasFresh')); assert.ok(code.length > 1000);
  assert.doesNotMatch(code, /applyAnswer|saveWord|pointsTotal|savePoints|questionPoints|saveProfile|tick\(\)/);
  assert.match(code, /if \(record\) st\.store\.saveBest/); assert.match(code, /demo = st\.demo \|\| st\.readOnly, record = !demo &&/); assert.match(code, /textContent = demo \? 'This is a demo: no time is saved\.'/);   // a demo game once ended with "Your best time: NaN"
  assert.ok(html.indexOf('match.js?v=') < html.indexOf('app.js?v='));
});
