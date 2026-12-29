'use strict';
// Shorashim stars are added to what is saved, never written as this tab's own total (owner 2026-12-28: a tab left open took away stars earned elsewhere),
// and one save counts exactly once, however often it is sent (review 2026-12-28).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const dir = path.join(__dirname, '..', 'shorashim', 'revamp'), app = fs.readFileSync(path.join(dir, 'app.js'), 'utf8'), html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
require('../shorashim/revamp/store.js'); const S = globalThis.ShorashimStore, { KEY_RE } = require('../shorashim/revamp/rewards.js');
const A = S.newMark(), B = S.newMark(), save = (was, mark, sent, unlocked) => S.starsAfter(was, { mark, sent, unlocked }) || was;

test('two tabs that both opened at 1234: everything earned in both is kept', () => {
  let r = save({ total: 1234 }, B, 500, { 'theme:space': 7 }); r = save(r, A, 10, {});
  assert.equal(r.total, 1744); assert.equal(r.unlocked['theme:space'], 7); assert.equal(S.starsOf(r), 1744);
});
test('the same save twice, a late one and a refused one: counted once, nothing lost', () => {
  const one = save({ total: 1000 }, A, 10); assert.equal(one.total, 1010);
  assert.equal(S.starsAfter(one, { mark: A, sent: 10 }), undefined, 'sent again after the answer got lost');
  const later = save(one, A, 30); assert.equal(later.total, 1030, 'the next save carries only the rest');
  assert.equal(S.starsAfter(later, { mark: A, sent: 10 }), undefined, 'an earlier save that arrives late');
  assert.equal(save({ total: 1000 }, A, 30).total, 1030, 'the first was refused: the next one carries both');
});
test('a page from before this fix writes its old total: the stars come back, and it cannot undo the marks', () => {
  const now = save({ total: 1234, unlocked: { 'theme:ocean': 5 } }, A, 500), old = JSON.parse(JSON.stringify(now)); old.total = 1244;   // the old page: 1234 + its own 10
  assert.equal(S.starsOf(old), 1734); assert.equal(save(old, A, 510).total, 1744);
  assert.ok(Object.keys(now.unlocked).filter(k => k !== 'theme:ocean').every(k => /^best:/.test(k) && KEY_RE.test(k)), 'the old page never writes a best: key back, and the live rules allow these');
});
test('never a negative number, NaN or a lost reward', () => {
  for (const bad of [NaN, -5, undefined, null, 'x', Infinity]) { assert.equal(S.starsAfter({ total: 7 }, { mark: A, sent: bad }), undefined); assert.equal(save({ total: bad }, A, 3).total, 3); assert.equal(S.starsOf({ total: bad }), 0); }
  assert.equal(save(null, A, 3).total, 3); assert.equal(S.starsOf(null), 0); assert.equal(save({ total: 99999998 }, A, 10).total, 99999999);
  const r = save({ total: 5, spent: 2, unlocked: { 'best:match-6': 300, 'theme:ocean': 9 } }, A, 1, { 'best:match-6': 900, 'theme:ocean': 4, 'theme:sunset': 8 });
  assert.equal(r.spent, 2); assert.equal(r.unlocked['best:match-6'], 300); assert.equal(r.unlocked['theme:ocean'], 9); assert.equal(r.unlocked['theme:sunset'], 8);
});
test('marks older than 30 days are cleared away, the own mark and newer ones stay', () => {
  const old = 'best:s20260101-abcdefgh', r = save({ total: 5, unlocked: { [old]: 3, [B]: 2 } }, A, 1);
  assert.ok(!(old in r.unlocked)); assert.equal(r.unlocked[B], 2); assert.equal(r.unlocked[A], 1); assert.equal(S.markAge(A), 0); assert.ok(S.markAge(old) > 300);
});
test('a tab closed right after an answer: the stars wait on this computer, are sent once more, and count once', () => {
  const m = new Map(), box = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k), key: i => [...m.keys()][i], get length() { return m.size; } };
  const me = S.unsaved(box, 'w/c/me'), other = S.unsaved(box, 'w/c/other'), old = 'best:s20260101-abcdefgh';
  me.keep(A, 10); me.keep(A, 30); other.keep(B, 5); me.keep(old, 9); m.set('something else', '1');
  assert.deepEqual(me.list(), [{ mark: A, sent: 30 }], 'only his own, and nothing older than its mark'); assert.ok(m.has('something else')); assert.equal(m.size, 3);
  me.done(A, 10); assert.equal(me.list().length, 1, 'an earlier save does not clear a newer award'); me.done(A, 30); assert.deepEqual(me.list(), []); assert.equal(other.list().length, 1);
  const one = save({ total: 100 }, A, 30); assert.equal(S.starsAfter(one, { mark: A, sent: 30 }), undefined, 'it had arrived after all: not counted again');
  const none = S.unsaved(null, 'x'); none.keep(A, 1); none.done(A, 1); assert.deepEqual(none.list(), [], 'a computer without storage');
  assert.ok(app.indexOf('st.store.finishPoints()') > 0 && app.indexOf('st.store.finishPoints()') < app.indexOf('st.store.load()'), 'sent before his stars are read');
});
test('the page never sends a total, tries again by itself, and no screen starts with a made-up 0', () => {
  assert.doesNotMatch(app, /savePoints\(\{ total/); assert.match(app, /savePoints\(\{ mark, sent, unlocked/); assert.match(app, /setTimeout\(savePoints, s\.wait\)/);
  assert.match(html, /id="topPts"[^>]*>&#11088;<\/span>/);
  assert.ok(app.indexOf("$('topPts').textContent", app.indexOf('starsFrom(data.points)')) < app.indexOf('else renderHome();', app.indexOf('starsFrom(data.points)')), 'the stars are there before his first screen opens');
  assert.doesNotMatch(app, /res\.needTest\) \{ show\('v-pintro'\)/, 'no word check stands in front of him any more');
});
