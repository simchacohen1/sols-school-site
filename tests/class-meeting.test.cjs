'use strict';
// The class that is meeting NOW decides a boy's locks, whatever class he picked ("Change class" was a way around a lock). Outside every
// meeting time the class he is signed in to decides, as before. class-meeting.js, and how the gate, the lock check and home use it.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const M = require('../class-meeting.js'), core = require('../student-lock-core.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise(r => setTimeout(r, 0)); };
const ny = t => Date.parse('2026-12-14T' + t + ':00-05:00');   // a Monday
const D = require('../class-day.js');
const mon = (start, end, enabled = true) => ({ enabled, days: { mon: { a: { start, end } } } });
const MORNING = mon('08:45', '12:00'), AFTERNOON = mon('13:00', '15:35');
const allDay = { enabled: true, days: Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map(d => [d, { a: { start: '00:00', end: '23:59' } }])) };

test('the meeting class wins over the class he picked; between meetings nobody wins', () => {
  const both = { am: MORNING, pm: AFTERNOON };
  assert.equal(M.pick(both, 'pm', ny('09:00')), 'am');
  assert.equal(M.pick(both, 'am', ny('13:00')), 'pm');
  assert.equal(M.pick(both, 'pm', ny('12:30')), '', 'lunch: the signed-in class decides, as before');
  assert.equal(M.pick(both, 'pm', ny('20:00')), '');
});
test('saved times nobody chose to keep to are never a meeting; nor are no times or broken times', () => {
  assert.equal(M.pick({ am: mon('08:45', '12:00'), x: null }, 'x', ny('09:00')), 'am');
  assert.equal(M.pick({ am: mon('08:45', '12:00', false), x: null }, 'x', ny('09:00')), '', 'not in use');
  for (const bad of [null, {}, 'text', { enabled: true }, { enabled: true, days: { mon: { a: { start: 'x', end: 'y' } } } }]) assert.equal(M.pick({ one: bad, two: null }, 'two', ny('09:00')), '');
});
test('two classes meeting at once: his own pick if it is one of them, else the one that began last', () => {
  const two = { a: mon('09:00', '11:00'), b: mon('10:00', '11:00'), c: null };
  assert.equal(M.pick(two, 'a', ny('10:30')), 'a'); assert.equal(M.pick(two, 'c', ny('10:30')), 'b');
});
test('B3 ET and WT meet by their own timetable in the site settings, every other class by its Class times', async () => {
  const asked = [], at = ny('13:00');   // Monday 1 pm: ET 12:45-1:30 and WT 12:20-1:52 both run
  M.reset();
  await M.refresh(['et', 'c1'], async (id, path) => { asked.push(path); return id === 'et' ? { mode: 'auto', lockWindows: { mon: [{ start: '00:00', end: '23:59' }], tue: [{ start: '00:00', end: '23:59' }], wed: [{ start: '00:00', end: '23:59' }], thu: [{ start: '00:00', end: '23:59' }], fri: [{ start: '00:00', end: '23:59' }], sat: [{ start: '00:00', end: '23:59' }], sun: [{ start: '00:00', end: '23:59' }] } } : null; });
  assert.deepEqual(asked.sort(), ['b3Games/siteSettings/classAccess/et', 'multiplayerCenter/workspaces/b3-2026/classes/c1/schedule']);
  assert.equal(M.known(['et', 'c1'], 'c1'), 'et');
  assert.ok(D.running(D.timesOf('wt', {}), at));
  M.reset();
});
test('times he may not read change nothing; no answer at all is an error, never "no meeting"', async () => {
  M.reset();
  await M.refresh(['a', 'b'], async id => { if (id === 'b') throw new Error('HTTP 401'); return null; });
  assert.equal(M.known(['a', 'b'], 'a'), '');
  M.reset();
  await assert.rejects(M.refresh(['a', 'b'], async () => { throw new Error('Access check timed out'); }));
  M.reset();
  await M.refresh(['a', 'b'], async id => id === 'b' ? allDay : null);
  assert.equal(M.known(['a', 'b'], 'a'), 'b'); assert.equal(M.known(['b'], 'b'), '', 'a boy in one class has nothing to work out');
  M.reset();
});
test('the address follows him into the class', () => {
  assert.equal(M.address('https://x.test/h/index.html?class=a&q=1', 'a', 'b'), 'https://x.test/h/index.html?class=b&q=1');
  assert.equal(M.address('https://x.test/h/index.html?q=1', 'a', 'b'), '');
});

// The browser part, with a small fake page.
function page({ store, claims = { b3StudentRole: 'student', b3StudentId: 'boy1' }, answer = { ok: true, status: 200 } }) {
  const log = { calls: [], signedIn: [], went: [] };
  const auth = Object.assign(() => ({ currentUser: { getIdTokenResult: async () => ({ claims }), getIdToken: async () => 't' }, setPersistence: async () => {}, signInWithCustomToken: async t => { log.signedIn.push(t); } }), { Auth: { Persistence: { SESSION: 's' } } });
  const window = { B3ClassDay: require('../class-day.js'), firebase: { auth, app: () => ({ options: { projectId: 'p', databaseURL: 'https://db.test' } }) } };
  const sessionStorage = { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = String(v); } };
  vm.runInNewContext(read('class-meeting.js'), { window, sessionStorage, URL, AbortSignal, console: { warn() {} }, setTimeout: () => 0, Date, JSON, encodeURIComponent,
    location: { href: 'https://x.test/h/index.html?class=a', replace: u => log.went.push(u), reload: () => log.went.push('reload') },
    fetch: async (u, o) => { const b = JSON.parse(o.body); log.calls.push(b); return { ...answer, json: async () => ({ customToken: 'tok-' + b.classId, classId: b.classId }) }; } });
  return { M: window.B3ClassMeeting, log, store };
}
const boyStore = extra => ({ b3Games_studentId: 'boy1', b3Games_studentName: 'Test Boy', b3Games_classPin: '1', b3Games_studentClass: 'a', ...extra });
test('moving: one sign-in to the meeting class, then the page loads again in that class', async () => {
  const p = page({ store: boyStore() });
  assert.equal(await p.M.move('b'), 'moved');
  assert.deepEqual(p.log.signedIn, ['tok-b']); assert.equal(p.store.b3Games_studentClass, 'b'); assert.deepEqual(p.log.went, ['https://x.test/h/index.html?class=b']);
});
test('moving never loops, and without his passcode he is asked to sign in again', async () => {
  const p = page({ store: boyStore({ b3MeetingMoves: JSON.stringify([Date.now(), Date.now(), Date.now()]) }) });
  assert.equal(await p.M.move('b'), 'failed'); assert.deepEqual(p.log.went, []);
  assert.equal(await page({ store: boyStore({ b3Games_classPin: '' }) }).M.move('b'), 'signin');
  assert.equal(await page({ store: boyStore(), answer: { ok: false, status: 403 } }).M.move('b'), 'signin');
});
test('only a boy\'s own sign-in is moved: not a teacher, and not a teacher signed in as a student', async () => {
  assert.equal(await page({ store: boyStore() }).M.isBoy('boy1'), true);
  assert.equal(await page({ store: boyStore(), claims: {} }).M.isBoy('boy1'), false);
  assert.equal(await page({ store: boyStore({ b3ActingAsStudent: '{}' }) }).M.isBoy('boy1'), false);
});

// The real student-lock.js: he picked the open class b, his class a is locked.
async function lockPage({ times, feature = 'gematria' }) {
  const store = boyStore({ b3Games_studentClass: 'b' }), moves = [], intervals = [];
  const el = () => { const e = { style: {}, children: [], hidden: false, isConnected: true, textContent: '', setAttribute() {}, removeAttribute() {}, hasAttribute: () => false, append(...k) { e.children.push(...k); }, appendChild(k) { e.children.push(k); return k; }, querySelector: s => e.children.find(c => '#' + c.id === s) || null }; return e; };
  const root = el(), locks = { a: { features: Object.fromEntries(core.FEATURES.map(f => [f.id, { locked: true }])) }, b: {} };
  const value = p => p.endsWith('/memberships') ? Object.fromEntries(['a', 'b'].map(c => [c, { workspaceId: 'b3-2026', classId: c, active: true }])) : (m => m ? locks[m[1]] : null)(/classes\/([^/]+)\/locks/.exec(p));
  const db = { ref: p => ({ once: async () => ({ val: () => value(p) }), off() {}, on: (_e, cb) => { setTimeout(() => cb({ val: () => value(p) }), 0); return cb; } }) };
  M.reset(); await M.refresh(['a', 'b'], async id => times[id] || null);
  const window = { B3ClassDay: require('../class-day.js'), B3ClassMeeting: { ...M, isBoy: async () => true, refresh: async () => {}, move: async id => { moves.push(id); return 'moved'; } }, B3StudentLockCore: core, B3ClassTimerStudent: { start() {} }, FTTArcadeInvites: { start() {} }, B3_FIREBASE_CONFIG: {}, addEventListener() {}, dispatchEvent() {} };
  window.top = window; window.firebase = { apps: [{}], database: () => db, auth: () => ({}) };
  const document = { currentScript: { src: 'https://x.test/student-lock.js', getAttribute: a => a === 'data-feature' ? feature : '' }, documentElement: root, head: root, body: Object.assign(el(), { inert: false }), visibilityState: 'visible', createElement: el, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
  vm.runInNewContext(read('student-lock.js'), { window, document, firebase: window.firebase, sessionStorage: { getItem: k => store[k] ?? null, setItem() {} }, location: { href: 'https://x.test/', search: '' }, URL, URLSearchParams, Event, CustomEvent, console, setTimeout, clearTimeout, setInterval: f => intervals.push(f), clearInterval() {}, MutationObserver: class { observe() {} }, Intl, Date });
  await settle(); intervals.forEach(f => f()); await settle();
  const cover = root.children.find(c => c.id === 'b3StudentLockCover');
  return { moves, window, covered: !!cover && !cover.hidden, text: cover ? cover.children.map(c => c.textContent).join(' | ') : '' };
}
test('student-lock.js: his locked class is meeting, so picking the other class does not help', async () => {
  const p = await lockPage({ times: { a: allDay } });
  assert.equal(p.covered, true); assert.match(p.text, /Locked for class: A \| This class is meeting now\./); assert.deepEqual([...new Set(p.moves)], ['a']);
});
test('student-lock.js: no meeting now, the class he is signed in to decides, as before', async () => {
  const p = await lockPage({ times: {} });
  assert.equal(p.covered, false); assert.deepEqual(p.moves, []);
});
test('student-lock.js: the home page is told the meeting class and moves him by itself, without loading again', async () => {
  const p = await lockPage({ times: { a: allDay }, feature: 'home' });
  assert.equal(p.window.B3CurrentClassId, 'a'); assert.deepEqual(p.moves, []);
});

test('the gate works out the meeting class before it opens anything, and says why while it moves him', () => {
  const gate = read('game-gate.js');
  const at = gate.indexOf('window.B3ClassMeeting.current({'), open = gate.indexOf('    studentActive=true;\n');
  assert.ok(at > 0 && at < open, 'asked before he counts as let in');
  assert.match(gate, /if\(meeting&&meeting!==studentClassId&&!\(window\.B3ClassMeeting\.busy&&window\.B3ClassMeeting\.busy\(\)\)\)\{\n\s+meetingMove=meeting;studentClassId="";/);
  assert.ok(gate.indexOf('if(meetingMove){') < gate.indexOf('if(!studentActive){\n      // A missing'), 'checked before every "open" rule');
});
test('home: no "Change class" while a class of his is meeting, and a pick cannot keep him out of it', () => {
  const home = read('index.html');
  assert.match(home, /filter\(c=>c\.id!==myClassId&&!meets\)/); assert.match(home, /studentClassChoices\.length<2\|\|!!meets/); assert.match(home, /if\(!manualClassPick\|\|meets\)autoPickCurrentClass\(\)/);
});

// 17 Dec 2026: B5 ET Afternoon was Locked but had no class times, so it never counted as meeting. Its boys stayed signed in to B5 ET Morning,
// which was over and open, and played all afternoon.
const thu = t => Date.parse('2026-12-17T' + t + ':00-05:00');
const week = (...times) => ({ enabled: true, days: Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map(d => [d, Object.fromEntries(times.map(([start, end], i) => ['abc'[i], { start, end }]))])) });
const at = async (time, schedules, signedIn) => {
  const ids = Object.keys(schedules), real = Date.now;
  M.reset(); Date.now = () => thu(time);
  try { await M.refresh(ids, async id => schedules[id]); return M.known(ids, signedIn); } finally { Date.now = real; M.reset(); }
};
const B5 = { b5_et_morning: week(['08:45', '10:30'], ['10:45', '12:00']), b5_et_afternoon: null };
test('an afternoon class with no class times still counts as meeting in its usual hours', async () => {
  for (const t of ['12:45', '13:50', '14:00', '15:14']) assert.equal(await at(t, B5, 'b5_et_morning'), 'b5_et_afternoon', t);
  for (const t of ['12:30', '15:15', '20:00']) assert.equal(await at(t, B5, 'b5_et_morning'), '', t + ': nobody meets, the signed-in class decides');
  assert.equal(await at('11:00', B5, 'b5_et_afternoon'), 'b5_et_morning', 'its lock does not reach into the morning class');
  assert.equal(await at('10:35', B5, 'b5_et_morning'), '', 'nor into the morning recess');
});
test('times saved but not in use count as none; a class\'s own times in use are the only ones that count for it', async () => {
  assert.equal(await at('14:30', { ...B5, b5_et_afternoon: { ...week(['09:00', '09:30']), enabled: false } }, 'b5_et_morning'), 'b5_et_afternoon');
  assert.equal(await at('14:30', { ...B5, b5_et_afternoon: week(['13:00', '14:00']) }, 'b5_et_morning'), '');
});
test('a class\'s own times win over another class\'s usual hours, also when he is signed in to the other', async () => {
  assert.equal(await at('14:30', { b5_et_morning: week(['14:00', '15:00']), b5_et_afternoon: null }, 'b5_et_afternoon'), 'b5_et_morning');
});
test('usual hours need an id that says which class and which half of the day', () => {
  assert.deepEqual(M.usualHours('b5_et_afternoon').days.thu, { a: { start: '12:45', end: '15:15' } });
  assert.deepEqual(M.usualHours('b4_et_1_2_afternoon').days.thu, { a: { start: '12:45', end: '15:15' } });
  for (const id of ['b6_wt_boys', 'b7_wt', 'b8_combined_afternoon', 'ygoodman', 'et', '']) assert.equal(M.usualHours(id), null, id);
});
test('times he may not read still change nothing for that class', async () => {
  const real = Date.now; M.reset(); Date.now = () => thu('14:30');
  try {
    await M.refresh(Object.keys(B5), async id => { if (id === 'b5_et_afternoon') throw new Error('HTTP 401'); return B5[id]; });
    assert.equal(M.known(Object.keys(B5), 'b5_et_morning'), '');
  } finally { Date.now = real; M.reset(); }
});
