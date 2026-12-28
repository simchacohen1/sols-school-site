'use strict';
// Shorashim "My previous booklet words" (owner 2026-12-27): SOLS Shoroshim owns the weekly booklet; what a boy saved here before stays his, and nothing new is opened.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const L = require('../shorashim/revamp/lists.js');
const E = require('../shorashim/revamp/engine.js');
const Q = require('../shorashim/revamp/quiz.js');
const booklet = require('../shorashim/revamp/lists.json').lists.find(l => l.key === 'booklet').entries;
const perakim = require('../shorashim/revamp/perakim.json');
const read = f => fs.readFileSync('shorashim/revamp/' + f, 'utf8').replace(/\r\n/g, '\n');
const day = '2026-12-27', learning = () => E.newWord('2026-12-01');
const mastered = () => Object.assign(E.newWord('2026-11-01'), { s: 'mastered', sp: 3, right: { heb_to_meaning: 2, meaning_to_heb: 1 }, last: '2026-12-01', due: '2099-01-01' });
const saved = ids => Object.fromEntries(ids.map((id, i) => [id, i % 2 ? mastered() : learning()]));

test('only a boy with real booklet words has the entry; the few cards Perakim saves too do not count by themselves', () => {
  const own = Object.values(perakim.perakim).flat().filter(id => L.bookletWeekOf(id));
  assert.deepEqual([...L.PEREK_CARDS].sort(), [...new Set(own)].sort(), 'the list matches perakim.json');
  assert.equal(L.hasOldBooklet({}), false); assert.equal(L.hasOldBooklet(null), false); assert.equal(L.hasOldBooklet({ 'cv-l1-001': learning() }), false);
  assert.equal(L.hasOldBooklet(saved([...L.PEREK_CARDS])), false); assert.equal(L.hasOldBooklet({ 'bk-w01-1': learning() }), true);
});

test('all his saved words show, by week; only those in the weeks his class has open can be practiced', () => {
  const words = saved(['bk-w12-2', 'bk-w01-1', 'bk-w01-4', 'bk-w04-1', 'cv-l1-001']);
  let o = L.oldBooklet(booklet, words, 1);   // no week set = Week 1, as before
  assert.deepEqual(o.weeks.map(w => [w.week, w.open, w.words.map(e => e.id)]), [[1, true, ['bk-w01-1', 'bk-w01-4']], [4, false, ['bk-w04-1']], [12, false, ['bk-w12-2']]]);
  assert.deepEqual(o.open, ['bk-w01-1', 'bk-w01-4']);
  o = L.oldBooklet(booklet, words, 5); assert.deepEqual(o.open, ['bk-w01-1', 'bk-w01-4', 'bk-w04-1']);
  assert.equal(L.oldBookletBank(booklet, saved(['bk-w04-1']), 1), null, 'nothing he may practice now');
});

test('practice never brings a word he did not save, whatever he answers, and the other answers are only from open weeks', () => {
  for (const [ids, week] of [[['bk-w01-1'], 1], [['bk-w01-1', 'bk-w01-4', 'bk-w04-1', 'bk-w12-2'], 5], [booklet.slice(0, 20).map(e => e.id), 6]]) {
    const words = saved(ids), bank = L.oldBookletBank(booklet, words, week), rand = E.mulberry32(week), hist = [], may = new Set(ids.filter(id => L.bookletWeekOf(id) <= week));
    const profile = E.updateProfile(bank, words, { start: 1 }).profile; let asked = 0;
    Object.keys(words).forEach(id => { if (!may.has(id)) delete words[id]; });
    for (let i = 0; i < 200; i++) {
      const q = E.pickNext({ bank, words, profile, day, rand, hist, sinceMaint: i % 5, sinceGame: i % 7 }); if (!q) { hist.length = 0; continue; }
      asked++; assert.notEqual(q.reason, 'new'); assert.ok(may.has(q.id), q.id);
      for (const activity of ['heb_to_meaning', 'meaning_to_heb', 'match']) { const b = Q.build({ bank, words, id: q.id, activity, rand }); assert.ok((b.choices || b.pairs).length === 4 && (b.choices || b.pairs).every(c => L.bookletWeekOf(c.id) <= week)); }
      const ok = rand() > .3; words[q.id] = E.applyAnswer(words[q.id], { activity: 'heb_to_meaning', correct: ok, day, gap: E.gapSince(hist, q.id) }); hist.push({ id: q.id, ok });
    }
    assert.ok(asked > 20); assert.deepEqual(Object.keys(words).sort(), [...may].sort(), 'no new record'); assert.ok(Object.keys(E.playCounts(bank, words, profile, day)).length > 0);
  }
});

test('part of a week is not a finished week (no week bonus he could not get before)', () => {
  const all = booklet.slice(0, 6).map(e => e.id), b = L.oldBookletBank(booklet, saved(all.concat('bk-w02-1')), 2);
  assert.deepEqual(b.levels.map(l => [l.week, l.ids.length, l.part]), [[1, 6, false], [2, 1, true]]);
  assert.match(read('app.js'), /up\.events = up\.events\.filter\(ev => !\(ev\.type === 'levelUp' && \(st\.bank\.levels\[ev\.level - 1\] \|\| \{\}\)\.part\)\)/);
});

test('the page: the entry is on More and hidden until needed; looking saves nothing; no lock is touched', () => {
  const html = read('index.html'), app = read('app.js'), home = html.slice(html.indexOf('id="v-home"'), html.indexOf('id="v-more"'));
  assert.doesNotMatch(home, /previous booklet/i); assert.match(html, /class="[^"]*\bhidden\b[^"]*" id="oldBtn"/); assert.doesNotMatch(html, /data-tab="booklet"/);
  const look = app.slice(app.indexOf('const hasOld'), app.indexOf('  /* A normal round with only these words')); assert.ok(look.length > 500);
  assert.doesNotMatch(look, /save(Word|Words|Profile|Points|Daily|Summary)|removeWord|writeList|OneLock/);
  const teacher = read('teacher.html'), tl = read('teacher-lists.js'); assert.match(teacher, /class="btn ghost hidden" id="oldBookBtn"/);
  assert.match(tl, /\$\('oldBookBtn'\)\.classList\.toggle\('hidden', !\(saved\.length \|\| weekRec \|\| current\(\) === 'booklet'\)\)/);
  assert.match(teacher, /now in <b>SOLS Shoroshim<\/b>/);
});
