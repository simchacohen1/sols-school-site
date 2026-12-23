'use strict';
// Bugs the boys said out loud in class on 21 and 22 Dec 2026. Each one stays fixed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');

/* ---------- Class Pointer: his taps landed beside what he meant ---------- */
function viewCode() {
  const s = read('class-pointer-prototype/interactive-view.js');
  const a = s.indexOf('  function frameSize('), b = s.indexOf('  let lastTap=0;');
  assert.ok(a > 0 && b > a);
  const ctx = vm.createContext({ Map, Number, Math, String, Array });
  vm.runInContext(s.slice(a, b) + ';this.api={fit,noteScroll,rescroll}', ctx);
  return ctx.api;
}
function fakeView() {
  const nodes = {};
  const box = nodeType => { const n = { nodeType, at: null, scrollTo(o) { n.at = o; } }; return n; };
  const win = box(0); nodes[1] = { nodeType: 9, defaultView: win }; nodes[7] = box(1);
  const attrs = {};
  const v = { w: 1000, h: 600, control: false, host: { clientWidth: 1000, clientHeight: 1000 },
    replayer: { wrapper: { style: {} }, iframe: { getAttribute: k => attrs[k], setAttribute: (k, x) => { attrs[k] = x; } }, getMirror: () => ({ getNode: id => nodes[id] || null }) } };
  return { v, win, inner: nodes[7], attrs };
}
test('Give control: when his copy takes the teacher\'s size, it also goes to the teacher\'s place on the page', () => {
  const api = viewCode(), { v, win, inner, attrs } = fakeView();
  api.noteScroll(v, [{ type: 2, data: { node: { id: 1, childNodes: [{ id: 7, attributes: { rr_scrollTop: 40 } }] }, initialOffset: { top: 500, left: 0 } } }]);
  api.fit(v);
  assert.equal(attrs.height, '1000', 'watching: as tall as his own window');
  api.noteScroll(v, [{ type: 3, data: { source: 3, id: 1, x: 0, y: 1300 } }, { type: 3, data: { source: 3, id: 7, x: 5, y: 90 } }]);
  win.at = inner.at = null;
  v.control = true; api.fit(v);
  assert.equal(attrs.height, '600');
  assert.deepEqual([win.at.left, win.at.top, win.at.behavior], [0, 1300, 'instant'], 'the page');
  assert.deepEqual([inner.at.left, inner.at.top], [5, 90], 'a box that scrolls inside the page');
  win.at = null; api.fit(v);
  assert.equal(win.at, null, 'same size: his copy is left alone');
});
test('A new picture of the teacher\'s page forgets the old places', () => {
  const api = viewCode(), { v } = fakeView();
  api.noteScroll(v, [{ type: 3, data: { source: 3, id: 99, x: 0, y: 5 } }]);
  api.noteScroll(v, [{ type: 2, data: { node: { id: 1 }, initialOffset: { top: 0, left: 0 } } }]);
  assert.deepEqual([...v.spots.keys()], [1]);
});

/* ---------- Races: "That game closed. Try another one." ---------- */
function race(rooms, href) {
  const make = tag => { const n = { tag, kids: [], className: '', textContent: '', attrs: {}, classList: { add() {}, remove() {} },
    append(...x) { n.kids.push(...x); }, appendChild(x) { n.kids.push(x); return x; }, replaceChildren(...x) { n.kids = x; }, replaceWith() {},
    setAttribute(k, v) { n.attrs[k] = v; }, hasAttribute: k => k in n.attrs, querySelector: () => null, querySelectorAll: () => [], get children() { return n.kids; } }; return n; };
  const get = p => p === 'rooms' ? rooms : p.startsWith('rooms/') ? p.split('/').slice(1).reduce((v, k) => v == null ? null : v[k], rooms) ?? null : null;
  const ref = p => ({ child: c => ref(p + '/' + c), once: async () => ({ val: () => get(p) }), on: (_e, cb) => { cb({ val: () => p === '.info/connected' ? true : get(p) }); return cb; }, off() {},
    set: async v => { if (/^rooms\/\d+$/.test(p)) rooms[p.slice(6)] = JSON.parse(JSON.stringify(v)); }, update: async () => {}, remove: async () => {}, onDisconnect: () => ({ remove() {}, update() {}, cancel() {} }) });
  const window = { firebase: { database: { ServerValue: { TIMESTAMP: Date.now() } } }, location: { href, search: new URL(href).search }, history: { replaceState(_a, _b, u) { window.location.href = u; window.location.search = new URL(u).search; } } };
  vm.runInContext(read('b3-race.js'), vm.createContext({ window, document: { getElementById: () => null, createElement: make, head: make('head') }, URL, URLSearchParams, setTimeout: () => 0, clearTimeout() {}, console }));
  const box = make('div');
  const r = window.B3Race.create({ container: box, db: { ref }, roomsPath: 'rooms', studentId: 'benny', studentName: 'Benny', centerUrl: '../multiplayer/index.html', makeQuestions: () => [{ prompt: 'q', big: '1', choices: ['1', '2'], answer: '1' }] });
  const all = n => [n, ...n.kids.flatMap(k => k && k.kids ? all(k) : [])];
  return { r, window, text: () => all(box).map(n => n.textContent).join(' | '), button: t => all(box).find(n => n.tag === 'button' && n.textContent === t), rooms };
}
const flush = () => new Promise(res => setImmediate(res));
const DEAD = 'https://example.test/gematria/index.html?b3Multiplayer=join&b3MultiplayerRoom=1234';
test('A closed race: its number is forgotten, and he can start a game himself', async () => {
  const x = race({}, DEAD);
  assert.equal(x.window.B3Race.launchFromUrl(x.r), true); await flush();
  assert.match(x.text(), /That game closed\./);
  assert.doesNotMatch(x.text(), /Try another one/, 'there is no other one');
  assert.ok(!/b3MultiplayerRoom/.test(x.window.location.href), 'a refresh does not go back to the dead game');
  assert.ok(x.button('Browse other games'));
  x.button('Start a new game').onclick(); await flush(); await flush();
  assert.equal(Object.keys(x.rooms).length, 1, 'his own game opened');
});
test('A closed race while a friend is waiting in another one: that one is offered at once', async () => {
  const x = race({ 5678: { host: 'avi', hostName: 'Avi', state: 'lobby', createdAt: Date.now(), players: { avi: { name: 'Avi' } } } }, DEAD);
  x.window.B3Race.launchFromUrl(x.r); await flush();
  assert.match(x.text(), /Avi wants to play!/);
  assert.match(x.text(), /That game closed\. Try another one\./);
  assert.ok(x.button('Join'));
});

/* ---------- Shorashim: stuck on Level 11 "for a long time" ---------- */
const E = require('../shorashim/revamp/engine.js');
const BANK = JSON.parse(read('shorashim/revamp/bank.json'));
// One boy on level 11 who is right `accuracy` of the time: how many questions until the level is done (0 = never within `most`).
function questionsToFinish(accuracy, seed, most) {
  const rand = E.mulberry32(seed), day = '2026-12-22', words = {}, hist = [];
  let profile = E.updateProfile(BANK, words, { start: 11 }).profile;
  for (let i = 1; i <= most; i++) {
    const q = E.pickNext({ bank: BANK, words, profile, day, hist, rand });
    if (!q) return 0;
    const last = hist.map(h => h.id).lastIndexOf(q.id);
    words[q.id] = E.applyAnswer(words[q.id], { activity: q.activity, correct: rand() < accuracy, day, gap: last < 0 ? undefined : hist.length - 1 - last });
    hist.push({ id: q.id, activity: q.activity });
    profile = E.updateProfile(BANK, words, profile).profile;
    if (profile.completed.includes(11)) return i;
  }
  return 0;
}
test('Shorashim: a boy who is right only 6 times out of 10 still finishes his level', () => {
  const runs = Array.from({ length: 40 }, (_, i) => questionsToFinish(0.6, i + 1, 300)), done = runs.filter(Boolean).length;
  assert.ok(done >= 34, `${done} of 40 finished within 300 questions`);
});
test('Shorashim: a boy who does not know the words cannot get through quickly', () => {
  const runs = Array.from({ length: 20 }, (_, i) => questionsToFinish(0.3, i + 1, 150));
  assert.equal(runs.filter(Boolean).length, 0);
});
test('Shorashim: the last stubborn words let him go on, but they are not called mastered', () => {
  const day = '2026-12-22', words = {}, ids = BANK.levels[0].ids;
  ids.forEach(id => { words[id] = Object.assign(E.newWord(day), { s: 'mastered', sp: 4 }); });
  const stubborn = n => Object.assign(E.newWord(day), { s: 'needs', sp: 1, right: { heb_to_meaning: Math.floor(n / 2) }, wrong: { heb_to_meaning: Math.ceil(n / 2) } });
  words[ids[0]] = stubborn(E.RULES.lastWordsAsked - 1);
  assert.deepEqual(E.updateProfile(BANK, words, { start: 1 }).profile.completed, [], 'not asked often enough yet');
  words[ids[0]] = stubborn(E.RULES.lastWordsAsked);
  const up = E.updateProfile(BANK, words, { start: 1 });
  assert.deepEqual(up.profile.completed, [1]); assert.equal(up.profile.level, 2);
  assert.equal(E.statusOf(words[ids[0]]), 'needs');
  words[ids[1]] = stubborn(40); words[ids[2]] = stubborn(40);
  assert.deepEqual(E.updateProfile(BANK, words, { start: 1 }).profile.completed, [], 'three words left is too many');
});

/* ---------- Rashi: the sign-in file it asks for ---------- */
test('every Firebase version a page loads from our own copy has its sign-in file there too', () => {
  const dir = path.join(root, 'vendor/firebase');
  for (const v of fs.readdirSync(dir)) assert.ok(fs.readdirSync(path.join(dir, v)).some(f => /^firebase-auth(-compat)?\.js$/.test(f)), v + ' has no sign-in file');
  assert.match(read('rashi-letters/student.html'), /vendor\/firebase\/8\.10\.1\/firebase-app\.js/);
});

/* ---------- Rashi: "Sign in once" to a boy who is signed in ---------- */
function rashiGate({ account, id, checks }) {
  const s = read('rashi-letters/student.html');
  const a = s.indexOf('let teacherPreview = false;'), b = s.indexOf('// Opened from a grade alert on the home page');
  const node = () => ({ hidden: false, textContent: '', kids: [], style: {}, append(...x) { this.kids.push(...x); }, replaceChildren(...x) { this.kids = x; }, querySelector: () => null, setAttribute() {} });
  const nodes = { nameGate: node(), gateMsg: node(), gateTitle: node(), gateSignIn: node() };
  nodes.gateTitle.textContent = 'Checking your account…'; nodes.gateSignIn.hidden = true;
  let turn = 0, opened = 0;
  const window = { B3SiteSettings: { onAuthStateChanged: cb => account(cb), getActingStudent: () => null } };
  const ctx = vm.createContext({ window, document: { getElementById: k => nodes[k] || null, createElement: node, createTextNode: t => ({ textContent: t }), querySelector: node }, location: { reload() {} }, URLSearchParams, Promise, Date, Error, console: { warn() {}, error() {} },
    setTimeout: (f, ms) => (ms >= 8000 ? 0 : setImmediate(f)), sessionStorage: { getItem: k => k === 'b3Games_studentId' ? id : null, setItem() {} }, el: node,
    checkSavedAccess: async () => { const c = checks[Math.min(turn++, checks.length - 1)]; if (c instanceof Error) throw c; return c; }, loadProgress: async () => {}, updateRewardHud() {}, showModeGate() { opened++; }, openGradeAlertFromUrl() {}, studentId: '', studentName: '' });
  vm.runInContext(s.slice(a, b), ctx);
  return { nodes, turns: () => turn, opened: () => opened };
}
const settle = async () => { for (let i = 0; i < 12; i++) await flush(); };
const OK = { ok: true, slug: 'b1', displayName: 'Test Boy' };
test('Rashi: the card starts as "Checking your account", with the sign-in words hidden', () => {
  const s = read('rashi-letters/student.html');
  assert.match(s, /id="gateTitle">Checking your account…</); assert.match(s, /id="gateSignIn" hidden>[\s\S]{0,200}Sign in once on Fun Torah Tools/);
});
test('Rashi: a signed-in boy on a bad line gets in on the second try, and is never told to sign in', async () => {
  const x = rashiGate({ account: cb => cb(null, false), id: 'b1', checks: [new Error('permission denied'), OK] });
  await settle();
  assert.equal(x.turns(), 2); assert.equal(x.opened(), 1); assert.equal(x.nodes.gateSignIn.hidden, true);
});
test('Rashi: after three failed tries it offers Try again, not a sign-in', async () => {
  const x = rashiGate({ account: cb => cb(null, false), id: 'b1', checks: [new Error('offline')] });
  await settle();
  assert.equal(x.turns(), 3); assert.equal(x.nodes.gateTitle.textContent, 'We could not check your account'); assert.equal(x.nodes.gateSignIn.hidden, true);
});
test('Rashi: a teacher whose sign-in is restored a moment late still gets the teacher preview', async () => {
  const x = rashiGate({ account: cb => { cb(null, false); setImmediate(() => cb({ uid: 't' }, true)); }, id: '', checks: [OK] });
  await settle();
  assert.equal(x.opened(), 1); assert.equal(x.turns(), 0); assert.equal(x.nodes.gateSignIn.hidden, true);
});

/* ---------- Shorashim Back, Posuk Practice closed, Homework send more ---------- */
test('Shorashim: the arrow and the browser\'s Back go to his levels, and the word check is left alone', () => {
  const s = read('shorashim/revamp/app.js');
  assert.match(s, /backLink\.addEventListener\('click', ev => \{ if \(backToLevels\(\)\) ev\.preventDefault\(\); \}\)/);
  assert.match(s, /addEventListener\('popstate'/); assert.match(s, /st\.mode !== 'place'/);
});
test('Posuk Practice says it is closed instead of doing nothing', () => {
  const s = read('record_pesukim/student.html');
  assert.equal((s.match(/toolIsLockedNow\(\)\)\s*\{[^}]*sayClosed\(\)/g) || []).length, 2);
  assert.match(s, /Posuk Practice is closed right now\. Ask your teacher\./);
});
test('Homework: handed in, the button says he can send more', () => {
  assert.match(read('assignment-center/homework-files.js'), /options\.handedIn \? '📎 Forgot a page\? Send more'/);
  assert.match(read('assignment-center/student.html'), /canChange:true,handedIn:a\.status==='submitted'/);
});

/* ---------- The lock: who closed it, and a question during a break ---------- */
test('What\'s open, when: closing during a break asks first', () => {
  const s = read('one-lock-editor.js');
  assert.match(s, /if \(g\.state === 'open' && !breakNow\(\)\) \{ setGroup\(cat, false, 0\); return; \}/);
  assert.match(s, /'It is break until ' \+ when\(endsNow\(\)\)/);
});
