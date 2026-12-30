'use strict';
// Shorashim guided redesign, Phase 1 (owner 2026-12-26): simple home, Words I know as review words, Dictionary, print cards. Saved data never changes by itself.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const D = 'shorashim/revamp/', read = f => fs.readFileSync(D + f, 'utf8');
const E = require('../shorashim/revamp/engine.js'), L = require('../shorashim/revamp/lists.js'), WB = require('../shorashim/revamp/wordbook.js');
const vocab = JSON.parse(read('bank.json')), lists = JSON.parse(read('lists.json')).lists, perakim = JSON.parse(read('perakim.json'));
const words = WB.book({ vocab: vocab.entries, lists: lists.filter(l => l.entries), perakim });
const bank = L.halves(vocab), day = '2026-12-26';

test('a word he marks as known is a review word: never mastered by marking, and it never holds back new words', () => {
  const ids = bank.entries.map(e => e.id), marked = {}; ids.slice(0, 60).forEach(id => { marked[id] = E.pickKnown(null, day); });
  assert.ok(Object.values(marked).every(w => E.statusOf(w) !== 'mastered' && E.isKnown(w)));
  assert.deepEqual(E.tally(bank, marked, day), { learn: ids.length - 60, review: 60, mastered: 0 });
  const profile = E.updateProfile(bank, marked, { start: 1 }).profile;
  const q = E.pickNext({ bank, words: marked, profile, day, rand: E.mulberry32(1), hist: [], sinceMaint: 0, sinceGame: 0 });
  assert.equal(q.reason, 'new'); assert.ok(!marked[q.id], 'he learns a word he did not mark');
  const r = E.pickNext({ bank, words: marked, profile, day, rand: E.mulberry32(1), hist: [], sinceMaint: 99, sinceGame: 0 });
  assert.ok(r, 'always something to do');
  assert.equal(E.tally(bank, {}, day, 3).learn, ids.length - bank.levels[0].ids.length - bank.levels[1].ids.length, 'words before his starting place are not a pile to learn');
});
test('every marked word still comes up for review, and one miss makes it a word he is learning', () => {
  const all = {}; bank.entries.forEach(e => { all[e.id] = E.pickKnown(null, day); });
  const q = E.pickNext({ bank, words: all, profile: { start: 1 }, day, rand: E.mulberry32(3), hist: [], sinceMaint: 0, sinceGame: 0 });
  assert.equal(q.reason, 'review');
  const miss = E.applyAnswer(all[q.id], { activity: 'heb_to_meaning', correct: false, day });
  assert.equal(E.isKnown(miss), false); assert.notEqual(E.statusOf(miss), 'mastered');
});
test('a mastered word stays mastered, and marking or unmarking never takes away his answers', () => {
  const m = Object.assign(E.newWord('2026-12-01'), { s: 'mastered', due: '2099-01-01' });
  assert.equal(E.statusOf(E.pickKnown(m, day)), 'mastered'); assert.equal(E.isKnown(m), false);
  assert.deepEqual(E.tally(bank, { [bank.entries[0].id]: m }, day), { learn: bank.entries.length - 1, review: 0, mastered: 1 });
  const answered = E.applyAnswer(E.pickKnown(null, day), { activity: 'heb_to_meaning', correct: true, day });
  assert.ok(E.unpickKnown(answered), 'the record stays'); assert.equal(E.unpickKnown(answered).right.heb_to_meaning, 1);
});
test('the Dictionary has every word of every list, each once, and searches Hebrew without nekudos and English', () => {
  const ids = new Set(words.flatMap(c => c.ids));
  [...vocab.entries, ...lists.flatMap(l => l.entries || [])].forEach(e => assert.ok(ids.has(e.id), e.id));
  Object.values(perakim.perakim).flat().forEach(id => assert.ok(ids.has(id), id));
  assert.equal(new Set(words.map(c => c.he + '|' + c.en.toLowerCase())).size, words.length);
  assert.equal(words.reduce((n, c) => n + c.ids.length, 0), ids.size, 'no word is on two cards');
  const c = words[0]; assert.ok(WB.find(words, { q: WB.plain(c.he) }).includes(c)); assert.equal(WB.find(words, { q: c.en })[0].en.toLowerCase(), c.en.toLowerCase());
  assert.deepEqual(WB.find(words, { q: 'zzzz' }), []);
});
test('a perek in the Dictionary has exactly the words of that perek, in its order', () => {
  for (const n of ['1', '23', '50']) { const got = WB.find(words, { where: 'p' + n, order: perakim.perakim[n] }), want = perakim.perakim[n];
    assert.ok(want.every(id => got.some(c => c.ids.includes(id)))); assert.ok(got.every(c => c.ids.some(id => want.includes(id))));
    const at = got.map(c => Math.min(...c.ids.map(id => want.indexOf(id)).filter(i => i >= 0))); assert.deepEqual(at, at.slice().sort((a, b) => a - b)); }
});
test('print: with flip on long edge every English is exactly behind its own Hebrew, also on a page that is not full', () => {
  for (const n of [1, 7, 8, 11, 80, 81, words.length]) { const p = WB.sheets(words.slice(0, n)); assert.equal(p.length, 2 * Math.ceil(n / 8));
    for (let i = 0; i < p.length; i += 2) for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) assert.equal(p[i + 1].cards[r * 2 + (1 - c)], p[i].cards[r * 2 + c]); }
  assert.ok(words.length > 80); assert.deepEqual(WB.sheets(words).filter(p => p.side === 'front').flatMap(p => p.cards).filter(Boolean), words, 'every card is printed once, in order: no limit (owner 2026-12-28)');
  // the English side once took the look of the site's round Back button (class "back"), so it was rounded and shifted
  assert.match(read('app.js'), /class="psheet side-' \+ p\.side/); assert.doesNotMatch(read('style.css'), /\.psheet\.back/);
});
test('print: a range takes both ends, and numbers that do not fit give nothing instead of a quiet guess', () => {
  assert.deepEqual(WB.range(words, 1, 80), words.slice(0, 80)); assert.deepEqual(WB.range(words, '81', '160'), words.slice(80, 160)); assert.deepEqual(WB.range(words, 5, 5), [words[4]]); assert.deepEqual(WB.range(words, 1, words.length), words);
  for (const [a, b] of [[0, 5], [9, 3], [1, words.length + 1], ['', 5], [1, ''], [1.5, 4], ['x', 4]]) assert.equal(WB.range(words, a, b), null, a + ' to ' + b);
});
test('print: the parts of a big pile are whole sheets and together are all of it', () => {
  assert.deepEqual(WB.parts(80).length, 1); assert.deepEqual(WB.parts(0), []);
  for (const n of [81, 160, 161, 745]) { const p = WB.parts(n); assert.equal(p[0].from, 1); assert.equal(p[p.length - 1].to, n); assert.equal(p[p.length - 1].sheets[1], Math.ceil(n / 8)); p.forEach((x, i) => { assert.equal((x.from - 1) % 8, 0); if (i) { assert.equal(x.from, p[i - 1].to + 1); assert.equal(x.sheets[0], p[i - 1].sheets[1] + 1); } }); }
});
test('the page: one Continue Learning button, no Booklet tab, a link to SOLS Shoroshim, and no week setting for the teacher', () => {
  const html = read('index.html'), app = read('app.js'), home = html.slice(html.indexOf('id="v-home"'), html.indexOf('id="v-more"'));
  assert.match(home, />Continue Learning</); assert.doesNotMatch(home, /levelTitle|lvMap|retestBtn/);
  assert.doesNotMatch(html, /data-tab="booklet"/); assert.match(html, /href="\.\.\/\.\.\/sols-shoroshim\/index\.html"/);
  const th = read('teacher.html'); assert.doesNotMatch(th.slice(0, th.indexOf('id="oldModal"')), /weekSel|weekAuto/, 'a week only inside the Previous booklet window');
  assert.match(read('teacher.js'), /delete custom\[L\.WEEK_ID\]/);   // the saved week stays in the database and is not shown as a list
  const know = app.slice(app.indexOf('function knowTile'), app.indexOf('function renderWall()')); const tile = know.slice(0, know.indexOf('function paintKnowCount'));
  assert.doesNotMatch(tile, /\.en\b|Pics|say\(/, 'Words I know shows Hebrew only');
  const dict = app.slice(app.indexOf('async function openDict'), app.indexOf('/* ---------- Print cards')); assert.doesNotMatch(dict, /saveWord|removeWord|saveProfile|savePoints/);
});

test('a picture whose file is gone leaves just the word in the Dictionary and on printed cards', () => {
  const app = read('app.js');
  assert.match(app, /const dropPic = img =>[^\n]*'\.ppic, \.dictrow \.wpic'[^\n]*classList\.add\('nopic'\)/);
  assert.match(app, /addEventListener\('error', ev => dropPic\(ev\.target\), true\)/);
  assert.match(app, /if \(!x\.complete \|\| !x\.naturalWidth\) dropPic\(x\)/, 'also swept just before printing');
});

test('one question counts once: tapping a finished activity again gives no more points and skips nothing', () => {
  const app = read('app.js').replace(/\r\n/g, '\n'), body = app.slice(app.indexOf('function result(res) {'), app.indexOf('/* "Skip this activity"'));
  assert.ok(body.length > 50);
  const run = new Function('st', 'log', "const placeAnswered = () => log.push('place'), Rd = { countsTowardMastery: () => true }, $ = () => ({ dataset: {} }), effortDone = () => { st.resolved = true; log.push('effort'); }, record = () => { st.resolved = true; log.push('record'); }; " + body.slice(0, body.lastIndexOf('}') + 1) + ' return result;');
  for (const [res, name] of [[{ effort: true }, 'effort'], [{ ok: true }, 'record']]) {
    const st = { mode: 'learn', resolved: false }, log = [], result = run(st, log);
    result(res); result(res); result(res); assert.deepEqual(log, [name]);
    st.resolved = false; result(res); assert.deepEqual(log, [name, name], 'the next question counts again');
  }
});
