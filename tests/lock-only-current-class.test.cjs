'use strict';
// Most boys are in two or more classes, and no class needs a schedule. A lock in one class used to cover its boys in ALL their classes
// ("one boy is always blocked although his class is open"). Only the class he is signed in to right now decides (a live lesson's class
// first; the class meeting now when he is signed in to none), and the cover names the class. Runs the real student-lock.js.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const core = require('../student-lock-core.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const tick = () => new Promise(r => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 30; i++) await tick(); };
const locked = () => ({ features: Object.fromEntries(core.FEATURES.map(f => [f.id, { locked: true }])) });
const allDay = { u: { name: 'T', rules: { a: { days: core.DAYS.slice(), start: '00:00', end: '23:59', targets: ['gematria'] } } } };

// classes: { id: locks, or undefined = its locks have not arrived yet }
async function boy({ classes, signedIn, names = {}, feature = 'multiplayer-center', live = '', allow = undefined }) {
  const store = { b3Games_studentId: 'boy1' }; if (signedIn) store.b3Games_studentClass = signedIn;
  const el = () => {
    const e = { style: {}, children: [], hidden: false, isConnected: true, textContent: '', setAttribute() {}, removeAttribute() {}, hasAttribute: () => false, remove() {},
      append(...k) { e.children.push(...k); }, appendChild(k) { e.children.push(k); return k; }, querySelector: s => e.children.find(c => '#' + c.id === s) || null };
    return e;
  };
  const root = el(), intervals = [], events = [];
  const memberships = Object.fromEntries(Object.keys(classes).map(c => ['b3-2026_' + c, { workspaceId: 'b3-2026', classId: c, active: true }]));
  const answer = p => {
    if (p.endsWith('/memberships')) return memberships;
    const m = /classes\/([^/]+)\/(locks|name)$/.exec(p); if (!m) return null;
    if (m[2] === 'locks') return classes[m[1]] === undefined ? new Promise(() => {}) : classes[m[1]];
    if (m[1] !== signedIn) throw new Error('permission_denied');   // the live rule: only the signed-in class's name
    return names[m[1]] || null;
  };
  const db = { ref: p => ({
    once: async () => { const v = await answer(p); return { val: () => v }; }, off() {},
    on: (_e, cb) => { const c = /classes\/([^/]+)\/locks/.exec(p); if (c && classes[c[1]] !== undefined) setTimeout(() => cb({ val: () => classes[c[1]] }), 0); return cb; }
  }) };
  const window = { B3StudentLockCore: core, B3ClassTimerStudent: { start() {} }, FTTArcadeInvites: { start() {} }, B3_FIREBASE_CONFIG: {}, ClassPointerLiveClass: live, B3LockAllow: allow, B3ArcadeOpen: require('../arcade-open-policy.js'), addEventListener() {}, dispatchEvent: e => events.push(e.type) };
  window.top = window;
  window.firebase = { apps: [{}], database: () => db, auth: () => ({}) };
  const document = { currentScript: { src: 'https://x.test/student-lock.js', getAttribute: a => a === 'data-feature' ? feature : '' }, documentElement: root, head: root, body: Object.assign(el(), { inert: false }),
    visibilityState: 'visible', createElement: el, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
  const sessionStorage = { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = String(v); } };
  vm.runInNewContext(read('student-lock.js'), { window, document, firebase: window.firebase, sessionStorage, location: { href: 'https://x.test/multiplayer/index.html', search: '' }, URL, URLSearchParams, Event, CustomEvent, console,
    setTimeout, clearTimeout, setInterval: fn => { intervals.push(fn); return intervals.length; }, clearInterval() {}, MutationObserver: class { observe() {} }, Intl, Date });
  await settle();
  const cover = () => root.children.find(c => c.id === 'b3StudentLockCover');
  return { window, store, events, secondPasses: async () => { intervals.forEach(f => f()); await settle(); },
    covered: () => !!cover() && cover().hidden === false, text: () => cover() ? cover().children.map(c => c.textContent).join(' | ') : '' };
}

test('signed in to the open class: a lock in his other class does not cover him', async () => {
  const b = await boy({ classes: { b5_et_morning: {}, b5_wt_afternoon: locked() }, signedIn: 'b5_et_morning' });
  assert.equal(b.covered(), false);
  assert.equal(b.window.B3StudentLock.isLocked('gematria'), false);
});
test('signed in to the locked class: covered, and the cover names that class and how to change class', async () => {
  const b = await boy({ classes: { b5_et_morning: {}, b5_wt_afternoon: locked() }, signedIn: 'b5_wt_afternoon', names: { b5_wt_afternoon: 'B5 WT - Rabbi Test' } });
  assert.equal(b.covered(), true);
  assert.match(b.text(), /Games are locked right now \| Locked for class: B5 WT - Rabbi Test \| In a different class now\?.*Change class/);
});
test('changing class opens or covers the page by itself within a second', async () => {
  const b = await boy({ classes: { one: {}, two: locked() }, signedIn: 'two' });
  assert.equal(b.covered(), true);
  b.store.b3Games_studentClass = 'one'; await b.secondPasses(); assert.equal(b.covered(), false);
  b.store.b3Games_studentClass = 'two'; await b.secondPasses(); assert.equal(b.covered(), true);
});
test('his own class\'s locks have not arrived yet: he is not judged by another class', async () => {
  const b = await boy({ classes: { one: undefined, two: locked() }, signedIn: 'one' });
  assert.equal(b.covered(), false);
});
test('a live lesson\'s class still comes first', async () => {
  const b = await boy({ classes: { one: {}, two: locked() }, signedIn: 'one', live: 'two' });
  assert.equal(b.covered(), true); assert.match(b.text(), /Locked for class: Two/);
});
test('signed in to no known class: the class meeting now decides; with none meeting, any lock still covers (and is named)', async () => {
  assert.equal((await boy({ classes: { one: { schedules: allDay }, two: locked() }, signedIn: '' })).covered(), false);
  const b = await boy({ classes: { one: {}, b5_wt_afternoon: locked() }, signedIn: '' });
  assert.equal(b.covered(), true); assert.match(b.text(), /Locked for class: B5 WT Afternoon/);
  assert.equal((await boy({ classes: { one: {}, two: locked() }, signedIn: 'not_his_class' })).covered(), true, 'a class he is not in cannot open the page');
});
test('the home page is still told the class that is meeting now, not just the signed-in one', async () => {
  const b = await boy({ classes: { one: {}, two: { schedules: allDay } }, signedIn: 'one', feature: 'home' });
  assert.equal(b.window.B3CurrentClassId, 'two'); assert.ok(b.events.includes('b3:current-class'));
});
test('one class only: locked is locked, with no "different class" hint', async () => {
  const b = await boy({ classes: { et: locked() }, signedIn: 'et' });
  assert.equal(b.covered(), true); assert.match(b.text(), /Locked for class: B3 ET/); assert.doesNotMatch(b.text(), /different class/);
});

test('the page gate\'s closed cover names the class; waiting, the emergency lock and used-up minutes do not', () => {
  const gate = read('game-gate.js'), body = gate.slice(gate.indexOf('  var classNames = {}, classNameAsked'), gate.indexOf('  var lastClosed = null;'));
  const run = (title, isLock, waiting, count) => {
    const line = { style: {}, textContent: '' };
    new Function('overlay', 'fetchJson', 'databaseUrl', 'WORKSPACE_ID', 'lastClosed', 'studentActive', 'studentClassId', 'T', body + ';studentClassCount=T.count;nameClosedClass(T.title,T.isLock,T.waiting);')(
      { querySelector: () => line }, () => new Promise(() => {}), () => '', 'b3-2026', null, true, 'b5_wt_afternoon', { title, isLock, waiting, count });
    return line;
  };
  const closed = run('Games are closed right now', true, undefined, 2);
  assert.equal(closed.style.display, 'block'); assert.match(closed.textContent, /^Closed for class: B5 WT Afternoon\. In a different class now\?/);
  assert.equal(run('Closed right now', true, undefined, 1).textContent, 'Closed for class: B5 WT Afternoon');
  assert.equal(run('Checking…', true, 'waiting', 2).style.display, 'none');
  assert.equal(run('Fun Torah Tools is closed', true, undefined, 2).style.display, 'none');
  assert.equal(run("You've used your 5 minutes of Chess today", true, undefined, 2).style.display, 'none');
  assert.match(gate, /nameClosedClass\(title, isLock, waiting\);\n  \}/);
});
test('the home page\'s locked card names the class', () => {
  assert.match(read('index.html'), /"Your class is locked";el\("lockedMessage"\)\.textContent=\(inClassText\|\|String\(myClassRecord\?\.name\|\|myClassId\)\+" is locked right now/);
});

// Allow now after the big LOCK button (15 Dec 2026): it locks the class AND every tool, and the cover stayed up over the allowed tool.
test('Allow now takes the cover off the allowed tool only', async () => {
  const on = (feature, ids, more = {}) => boy({ classes: { one: locked() }, signedIn: 'one', feature, allow: { locked: true, ids }, ...more });
  assert.equal((await on('gematria', ['gematria'])).covered(), false);
  const other = await on('halacha', ['gematria']);
  assert.equal(other.covered(), true);
  assert.deepEqual(core.FEATURES.filter(f => !other.window.B3StudentLock.isLocked(f.id)).map(f => f.id), ['gematria'], 'every other tool stays locked');
  assert.equal((await on('multiplayer-center', ['gematria'])).covered(), true, 'a game with a page of its own does not open the Arcade');
  assert.equal((await on('multiplayer-center', ['connect-four'])).covered(), false, 'an Arcade game opens the Arcade (the gate keeps the other games shut)');
  assert.equal((await on('record-mishnayos-quiz', ['posuk-practice-scroll'])).covered(), false, 'one item, four tiles');
  assert.equal((await on('chayus-meter', ['davening'])).covered(), false);
});
test('Allow now counts only while the class is locked, and only for the class he is signed in to', async () => {
  assert.equal((await boy({ classes: { one: locked() }, signedIn: 'one', feature: 'gematria', allow: { locked: false, ids: ['gematria'] } })).covered(), true);
  assert.equal((await boy({ classes: { one: {}, two: locked() }, signedIn: 'one', live: 'two', feature: 'gematria', allow: { locked: true, ids: ['gematria'] } })).covered(), true);
});
test('Allow now and Stop allowing reach an open page by themselves', async () => {
  const b = await boy({ classes: { one: locked() }, signedIn: 'one', feature: 'gematria' });
  assert.equal(b.covered(), true);
  b.window.B3LockAllow = { locked: true, ids: ['gematria'] }; await b.secondPasses(); assert.equal(b.covered(), false);
  b.window.B3LockAllow = { locked: true, ids: [] }; await b.secondPasses(); assert.equal(b.covered(), true);
});
