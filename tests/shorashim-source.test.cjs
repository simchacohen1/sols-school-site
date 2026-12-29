'use strict';
// Shorashim: the teacher alone chooses the class's one learning source (owner 2026-12-28), and switching it never touches what a boy has.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Src = require('../shorashim/revamp/source.js');
const L = require('../shorashim/revamp/lists.js');
const E = require('../shorashim/revamp/engine.js');
const vocab = require('../shorashim/revamp/bank.json'), perakim = require('../shorashim/revamp/perakim.json'), builtin = require('../shorashim/revamp/lists.json').lists;
const read = f => fs.readFileSync('shorashim/revamp/' + f, 'utf8').replace(/\r\n/g, '\n');
const T = 1766900000000, H = 3600000;

/* a class as it is in the database, and the teacher's switch exactly as store.switchSource writes it */
const cls = (listKey, updatedAt) => ({ settings: listKey ? { listKey, updatedAt } : {}, log: null });
const go = (c, to, at) => { const from = c.settings.listKey || 'vocab1', e = Src.entry(from, to, at, c.settings.updatedAt); return { settings: { listKey: to, updatedAt: at }, log: { words: Object.assign({}, (c.log || {}).words, { [e.id]: e.word }) } }; };
const view = (c, data) => Src.view({ data, settings: c.settings, log: c.log });
const boy = () => ({ profile: { start: 21.5, startBy: 'test', placedAt: T, theme: 'sky', completed: [1.5, 2.5], totalActiveSeconds: 900 }, teacher: {}, points: { total: 480, unlocked: { 'badge:m5': T, 'retestb:2026-12-20-n1-21-25': T + H } }, words: { 'cv-l1-001': Object.assign(E.newWord('2026-12-01'), { s: 'mastered', sp: 3, due: '2027-01-01' }) } });

test('every one of the 50 perakim can be a class source under the key rule that is live today', () => {
  const rule = /^(vocab1|booklet|perek18|perek19|c-[a-z0-9]{3,38})$/, rules = fs.readFileSync('firebase-rules.hardened.json', 'utf8');
  assert.ok(rules.includes(rule.source), 'the rule in the rules file is still this one');
  for (let n = 1; n <= 50; n++) {
    const key = Src.perekKey(n); assert.match(key, rule); assert.equal(Src.perekOf(key), String(n));
    const act = L.activeFor({ settings: { listKey: key }, vocabBank: vocab, builtin, perakim });
    assert.equal(act.name, 'Perek ' + n); assert.equal(L.validate(act.bank.entries).ok, true, 'perek ' + n);
    assert.equal(act.count, new Set(act.bank.entries.map(e => e.id)).size);
  }
  for (const bad of ['c-perek0', 'c-perek51', 'c-perek012', 'c-perek1x', 'perek12', 'b12', '']) assert.equal(Src.perekOf(bad), '');
  assert.throws(() => Src.perekKey(51)); for (let i = 0; i < 200; i++) assert.equal(Src.perekOf(L.newListId()), '', 'a list of his own is never taken for a perek');
});

test('two classes on different sources: each one gets only its own words, and an unknown source is an error, never the regular path', () => {
  const bank = key => L.activeFor({ settings: { listKey: key }, vocabBank: vocab, builtin, perakim, custom: null });
  const a = bank(Src.perekKey(12)), b = bank('vocab1');
  assert.notDeepEqual(a.bank.entries.map(e => e.id), b.bank.entries.map(e => e.id));
  assert.deepEqual(new Set(a.bank.entries.map(e => e.id)), new Set(L.perekBank(perakim, '12', L.halves(vocab).entries).entries.map(e => e.id)));
  assert.ok(bank('c-gone1234').error && !bank('c-gone1234').bank); assert.ok(bank('zzz').error);
  assert.ok(L.activeFor({ settings: { listKey: 'c-perek12' }, vocabBank: vocab, builtin }).error, 'no perakim file = an error');
});

test('regular path -> perek -> own list -> perek -> regular path: his level comes back exactly, nobody is asked for a word check, and his record is never changed', () => {
  const data = boy(), before = JSON.stringify(data); let c = cls('', 0);
  assert.equal(view(c, data).own, true);
  let at = T + 10 * H;
  for (const key of ['c-perek12', 'c-mylist1234', 'c-perek50', 'perek18']) {
    c = go(c, key, at += H); const v = view(c, data), res = E.resolvePlacement(v.profile, v.teacher, L.halves(vocab), v.unlocked);
    assert.equal(v.own, false, key); assert.equal(v.keep, true, key); assert.equal(v.profile.start, 1, key + ': his level on the regular path is not a level here'); assert.equal(v.profile.theme, 'sky');
    assert.equal(res.needTest, false, key); assert.ok(!Object.keys(v.unlocked).some(k => /^retest/.test(k)), key); assert.ok(v.unlocked['badge:m5']);
  }
  c = go(c, 'vocab1', at += H); const v = view(c, data), res = E.resolvePlacement(v.profile, v.teacher, L.halves(vocab), v.unlocked);
  assert.equal(v.own, true); assert.equal(res.needTest, false); assert.equal(E.savedProfile(res.profile).start, 21.5); assert.equal(res.profile.start, 25, 'and what he moved up by himself');
  assert.deepEqual(res.profile.completed, [1, 2]); assert.equal(JSON.stringify(data), before);
});

test('nobody is asked for a word check (issue 1606): a boy with no level starts at the beginning on every list, and no level is written for him', () => {
  const fresh = { points: { total: 5 } }; let c = cls('', 0), at = T;
  for (const key of ['', 'c-perek3', 'c-mylist1234', 'vocab1']) {
    if (key) c = go(c, key, at += H); const v = view(c, fresh), res = E.resolvePlacement(v.profile, v.teacher, L.halves(vocab), v.unlocked);
    assert.deepEqual([v.keep, v.profile.start, res.needTest, res.changed], [true, 1, false, false], key);
  }
  const app = read('app.js'), html = read('index.html'), t = read('teacher.js') + read('teacher.html');
  assert.doesNotMatch(app + html, /needTest|v-pintro|pstartBtn/); assert.doesNotMatch(t, /startsel|class="[^"]*retake|Starts at|writeTeacherNote/);
  assert.match(html, /id="retestBtn"/, 'he may still check what he knows, when he wants to');
});

test('a level found on a list of the old kind belongs to that list: it is not used on the regular path, not lost, and good again when the class goes back', () => {
  const data = boy(); let c = cls('c-mylist1234', T - H); assert.equal(view(c, data).own, true, 'a class that has not switched stays exactly as it is');
  c = go(c, 'vocab1', T + H); let v = view(c, data); assert.deepEqual([v.own, v.keep, v.profile.start], [false, true, 1]);
  c = go(c, 'c-mylist1234', T + 2 * H); assert.equal(view(c, data).own, true);
});

test('a retake the teacher once asked for is not asked any more and moves nobody; a level he once set still counts on the regular path', () => {
  const data = boy(), c = cls('vocab1', T - H), was = view(c, data); data.teacher = { retakeAt: T + H, updatedAt: T + H };
  const now = view(c, data); assert.deepEqual(now, was, 'his place is as it was'); assert.equal(E.resolvePlacement(now.profile, now.teacher, L.halves(vocab), now.unlocked).needTest, false);
  const old = cls('c-mylist1234', T + H), v = view(old, data); assert.deepEqual([v.own, v.keep, v.teacher.retakeAt], [false, true, undefined], 'the same time as the setting = the old switch wrote it');
  const back = go(old, 'vocab1', T + 5 * H); assert.deepEqual([view(back, data).keep, view(back, data).teacher.retakeAt], [true, undefined]);
  data.teacher = { startLevel: 30.5, updatedAt: T + 6 * H }; const set = view(back, data); assert.equal(set.keep, false);
  assert.equal(E.resolvePlacement(set.profile, set.teacher, L.halves(vocab), {}).profile.start, 30);
  assert.equal(view(go(back, 'c-perek9', T + 7 * H), data).teacher.startLevel, undefined, 'a level on the path is not a level on a perek');
});

test('a switch made by an older page that is still open writes no line: it is worked out from the setting', () => {
  let c = go(cls('', 0), 'c-perek12', T + H); c = { settings: { listKey: 'vocab1', updatedAt: T + 3 * H }, log: c.log };
  assert.equal(view(c, boy()).own, true); assert.equal(Src.readLog(c.log, c.settings).length, 2);
});

test('the switch is one all-or-nothing write to the class only, never to a boy, and fits the live rules', async () => {
  let wrote = null; const sandbox = { window: {} }; require('node:vm').runInNewContext(read('store.js'), Object.assign(sandbox, { Intl, Date, Object, Promise, Number, String }));
  const S = sandbox.window.ShorashimStore, e = Src.entry('vocab1', 'c-perek12', T, 0);
  await S.switchSource({ ref: p => ({ update: v => { assert.equal(p, undefined); wrote = v; return Promise.resolve(); } }) }, 'ws', 'c1', { key: 'c-perek12', name: 'Perek 12', at: T, logId: Src.LOG_ID, entry: e });
  const keys = Object.keys(wrote); assert.equal(keys.length, 6); assert.ok(keys.every(k => /^shorashimPath\/ws\/c1\/(settings|lists\/c-sourcelog)\//.test(k))); assert.ok(!keys.some(k => k.includes('students')));
  assert.match(Src.LOG_ID, /^c-[a-z0-9]{3,38}$/); assert.match(e.id, /^[a-z0-9-]{3,40}$/); assert.ok(e.word.en.length <= 80 && e.word.he.length <= 60 && e.word.o === 0);
  const tl = read('teacher-lists.js'); assert.doesNotMatch(tl, /writeTeacherNote|retakeAt/); assert.match(tl, /S\.switchSource\(/);
  assert.doesNotMatch(read('teacher.js'), /readSettings\([^)]*\)\.catch/, 'a setting that cannot be read is never taken for the regular path');
});

test('a boy has nothing to choose a source, a level or skipping the review with', () => {
  const html = read('index.html'), app = read('app.js');
  for (const x of ['data-tab', 'perakimBox', 'v-perakim', 'cdSkip', 'sideLvl', 'sideChips', 'My Path']) assert.ok(!html.includes(x), x);
  assert.doesNotMatch(html.replace(/<!--[\s\S]*?-->/g, ''), />[^<]*\blevels?\b[^<]*</i, 'no level anywhere on the page');
  assert.doesNotMatch(app, /shorashimPerek|openPerakim|tabClick/); assert.match(html, /id="solsLink"/);
  const used = (app.match(/URLSearchParams\(location\.search\)[^;]*?\.get\('(\w+)'\)/g) || []).join(); assert.doesNotMatch(used, /perek|list|source|tab/i, 'no address picks a source');
  assert.match(app, /if \(!moved\) begin\(\)/); assert.match(app, /else renderHome\(\);\n/);
});

test('a finished set of words on a perek or a list pays once, even after a word slipped and the page was opened again', () => {
  const app = read('app.js'); assert.match(app, /const setKey = n => 'done:'/); assert.match(app, /if \(st\.unlocked\[k\]\) return false; st\.unlocked\[k\] = Date\.now\(\)/);
  assert.match('done:' + L.hash8('a|b'), /^[a-z]{3,12}:[a-z0-9-]{1,30}$/);
});

test('a class still on the booklet: the row of weeks may wrap, so no week is cut off on a small screen', () => {
  const read = f => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'shorashim', 'revamp', f), 'utf8');
  assert.match(read('app.js'), /function weekMap\(box, short\) \{\s*box\.classList\.toggle\('weeks', !short\)/);
  assert.match(read('style.css'), /\.home \.lvmap\.weeks\{display:grid;[^}]*height:auto;overflow:visible\}/);
});

test('the Weekly booklet link does not throw a boy out of a speed run, a review, a check or a round', () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'shorashim', 'revamp', 'app.js'), 'utf8');
  const guard = app.slice(app.indexOf("$('solsLink').addEventListener")).slice(0, 700);
  for (const m of ["'speed'", "'review'", "'cards'", "'place' || st.round"]) assert.ok(guard.includes('st.mode === ' + m), m);
  assert.match(guard, /if \(busy\) \{ ev\.preventDefault\(\); status\(busy/);
});
