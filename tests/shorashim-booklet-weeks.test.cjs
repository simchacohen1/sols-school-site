'use strict';
// Shorashim Booklet by week (owner 2026-12-23): the teacher sets the week, it moves up every Sunday, this week's words come first and then every earlier week's.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const L = require('../shorashim/revamp/lists.js');
const E = require('../shorashim/revamp/engine.js');
const Q = require('../shorashim/revamp/quiz.js');
const booklet = require('../shorashim/revamp/lists.json').lists.find(l => l.key === 'booklet').entries;
const read = f => fs.readFileSync('shorashim/revamp/' + f, 'utf8').replace(/\r\n/g, '\n');
const mastered = (day, due) => Object.assign(E.newWord('2026-11-01'), { s: 'mastered', sp: 3, right: { heb_to_meaning: 2, meaning_to_heb: 1 }, last: day, due: due || '2099-01-01', masteredOn: day });
const weekOf = id => Number(/^bk-w(\d\d)/.exec(id)[1]);

test('the week bank: only words up to this week, this week first, then 1, 2, 3...; 6 words a week, 30 weeks', () => {
  const b = L.weekBank(booklet, 12);
  assert.equal(b.week, 12); assert.equal(b.weeks, 30); assert.equal(b.entries.length, 72);
  assert.deepEqual(b.levels.map(l => l.week), [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.ok(b.levels.every((l, i) => l.n === i + 1 && l.ids.length === 6 && l.ids.every(id => weekOf(id) === l.week)));
  assert.ok(b.entries.every(e => b.levels[e.level - 1].ids.includes(e.id)));
  assert.equal(L.weekBank(booklet, 99).week, 30); assert.equal(L.weekBank(booklet, 1).entries.length, 6);
});

test('every week gives fair questions: 4 different choices for every word, already in Week 1', () => {
  for (let w = 1; w <= 30; w++) { const b = L.weekBank(booklet, w);
    b.levels[0].ids.forEach(id => ['heb_to_meaning', 'meaning_to_heb'].forEach(activity => { const q = Q.build({ bank: b, words: {}, id, activity, rand: E.mulberry32(w) }); assert.equal(new Set(q.choices.map(c => c.label)).size, 4, 'week ' + w + ' ' + id); })); }
});

test('the week moves up by itself every Sunday, not on the day the teacher set it, and never past the last', () => {
  const rec = L.weekStored(12, true, '2026-12-23');   // a Wednesday
  const at = d => L.weekNow(rec, d, 30);
  assert.deepEqual(at('2026-12-23'), { set: true, week: 12, auto: true, next: '2026-12-27' });
  assert.equal(at('2026-12-26').week, 12, 'Shabbos: still the same week'); assert.equal(at('2026-12-27').week, 13, 'Sunday'); assert.equal(at('2027-01-10').week, 15);
  assert.equal(at('2028-01-01').week, 30); assert.equal(at('2028-01-01').next, ''); assert.equal(at('2026-12-01').week, 12, 'a wrong clock never moves it down');
  const stay = L.weekStored(12, false, '2026-12-23'); assert.deepEqual(L.weekNow(stay, '2027-02-01', 30), { set: true, week: 12, auto: false, next: '' });
  for (const bad of [null, {}, { words: {} }, { words: { 'booklet-week': { en: 'x', o: 3 } } }]) assert.deepEqual(L.weekNow(bad, '2026-12-23', 30), { set: false, week: 1, auto: true, next: '' });
});

test('the saved week fits what the live database rules accept for a teacher list (no rules change)', () => {
  const r = L.weekStored(30, true, '2026-12-23'), w = r.words['booklet-week'];
  assert.match(L.WEEK_ID, /^c-[a-z0-9]{3,38}$/); assert.deepEqual(Object.keys(r).sort(), ['name', 'updatedAt', 'words']); assert.deepEqual(Object.keys(w).sort(), ['en', 'he', 'o']);
  assert.ok(w.o >= 0 && w.o <= 299 && w.en.length <= 80 && w.he.length <= 60 && r.name.length <= 60);
  const t = read('teacher.js'); assert.ok(t.indexOf('delete custom[L.WEEK_ID]') < t.indexOf('L.activeFor('), 'the teacher never sees it as a list');
});

test('practice: this week first; earlier unfinished words wait; then all the earlier ones, each at least once a week', () => {
  const b = L.weekBank(booklet, 12), day = '2026-12-23', words = {};
  words['bk-w03-1'] = E.newWord('2026-12-01');                    // still learning, from an earlier week
  words['bk-w04-1'] = mastered('2026-12-22'); words['bk-w05-1'] = mastered('2026-12-10');
  let v = L.weekWords(b, words, { done: false, day });
  assert.deepEqual(Object.keys(v).sort(), ['bk-w04-1', 'bk-w05-1']); assert.equal(v['bk-w05-1'].due, '2099-01-01');
  v = L.weekWords(b, words, { done: true, day });
  assert.equal(Object.keys(v).length, 3); assert.equal(v['bk-w04-1'].due, '2099-01-01', 'seen this week already'); assert.ok(v['bk-w05-1'].due <= day, 'not seen since Sunday: due');
  assert.equal(words['bk-w05-1'].due, '2099-01-01', 'his saved record is not changed');
  b.levels[0].ids.forEach(id => { words[id] = Object.assign(E.newWord(day), { s: 'needs', wrong: { heb_to_meaning: 10 } }); });
  assert.ok(L.weekWords(b, words, { done: false, day })['bk-w03-1'], 'a boy stuck on this week still gets his earlier words');
});

test('a whole run: a boy new to the booklet in Week 5 learns Week 5, then 1, 2, 3, 4, and never sees Week 6', () => {
  const b = L.weekBank(booklet, 5), rand = E.mulberry32(7), day = '2026-12-23', words = {}, hist = [], first = [];
  let profile = E.updateProfile(b, words, { start: 1 }).profile, since = 0;
  for (let i = 0; i < 400 && !b.entries.every(e => E.statusOf(words[e.id]) === 'mastered'); i++) {
    const q = E.pickNext({ bank: b, words: L.weekWords(b, words, { done: profile.completed.includes(1), day }), profile, day, rand, hist, sinceMaint: since, sinceGame: 0 });
    assert.ok(q, 'always something to do'); const w = weekOf(q.id); assert.ok(w <= 5); if (!first.includes(w)) first.push(w);
    words[q.id] = E.applyAnswer(words[q.id] || null, { activity: q.activity, correct: true, day, gap: E.gapSince(hist, q.id) }); hist.push({ id: q.id, ok: true });
    since = q.reason === 'review' ? 0 : since + 1; profile = E.updateProfile(b, words, profile).profile;
  }
  assert.deepEqual(first, [5, 1, 2, 3, 4]); assert.ok(b.entries.every(e => E.statusOf(words[e.id]) === 'mastered'));
});

test('the page: weeks in the Booklet, no level shown anywhere else (owner 2026-12-28); same saved words; no word check', () => {
  const app = read('app.js'), html = read('teacher.html'), tl = read('teacher-lists.js');
  assert.ok(app.includes("const topName = () => 'Week ' + st.bank.week;") && app.includes("byWeek() ? topName() : ''"));
  assert.ok(app.includes('if (st.side || byWeek() || st.main.saved) {'), 'a week is never saved as his level on My Path');
  assert.ok(app.includes('kept = weekly || v.keep;') && app.includes('if (kept) res.needTest = res.changed = false;') && app.includes('words: practiceWords()'));
  assert.ok(app.includes('L.perekBank(perakim, perek, st.main.full)'), 'Perakim still knows every word of the class list');
  // owner 2026-12-26: SOLS Shoroshim owns the weekly booklet, so the page itself has no week box; the saved week is only in the "Previous booklet" window (2026-12-27)
  assert.ok(!html.slice(0, html.indexOf('id="oldModal"')).includes('id="weekSel"') && html.includes('id="weekSel"')); assert.ok(!html.includes('id="weekWords"') && tl.includes("$('oldModal')") === false);
  assert.ok(app.includes('L.weekNow(await st.readWeek()'));
  assert.ok(!L.weekBank(booklet, 3).levels.some(l => l.was));
});

test('the week buttons do not share a style name with the Whack-a-word field (.wk), which broke that game', () => {
  const css = read('style.css'); assert.ok(css.includes('.weekbtn{') && read('games.js').includes('<div class="wk">'));
  assert.equal((css.match(/^\.wk\{/gm) || []).length, 1, 'one .wk rule: the whack field'); assert.ok(!/class="wk[ "']/.test(read('app.js')));
});
