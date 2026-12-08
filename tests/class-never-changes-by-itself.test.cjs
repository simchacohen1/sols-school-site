// Regression: a teacher page opened on its own (a link with ?class=et, a stale bookmark, a panel that defaults
// to the first class) must never change the shared "current class". Only the teacher switching classes does.
// (Bug on live: pages kept jumping to B3 ET while the teacher was working in B3 WT.)
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
// each test is a fresh page load, so load a fresh copy of the gate (it remembers its answer per page load)
let gate;
const freshGate = () => { delete require.cache[require.resolve('../class-confirm-gate.js')]; gate = require('../class-confirm-gate.js'); };

function withBrowser(search, saved, fn) {
  const store = Object.assign({}, saved), writes = [];
  freshGate();
  global.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { writes.push(k); store[k] = String(v); } };
  global.location = { search, href: 'https://sols.tools/chazara/teacher.html' + search };
  return Promise.resolve(fn(store, writes)).finally(() => { delete global.localStorage; delete global.location; });
}

test('opening a page with ?class=et does not change the shared class from wt', () => withBrowser('?class=et',
  { 'b3TeacherClass:*': 'wt', 'b3TeacherClassLast:*': 'wt' }, async (store, writes) => {
    const id = await gate.choose({ ids: ['et', 'wt'], names: {} });
    assert.equal(id, 'et', 'this page opens on the class in its link');
    assert.equal(store['b3TeacherClass:*'], 'wt', 'the shared class is still wt');
    assert.equal(store['b3TeacherClassLast:*'], 'wt');
    assert.deepEqual(writes, [], 'loading the page wrote nothing');
  }));

test('a page with no class in the link opens on the shared class and writes nothing', () => withBrowser('',
  { 'b3TeacherClass:*': 'wt' }, async (store, writes) => {
    assert.equal(await gate.choose({ ids: ['et', 'wt'], names: {} }), 'wt');
    assert.deepEqual(writes, []);
  }));

test('requireInUrl with ?class=et leaves the shared class alone', () => withBrowser('?class=et',
  { 'b3TeacherClass:*': 'wt', 'b3TeacherClassLast:*': 'wt' }, async (store, writes) => {
    const q = await gate.requireInUrl(async () => ({}), { role: 'admin', classIds: [] }, 'b3-2026', false);
    assert.equal(q, 'et');
    assert.equal(store['b3TeacherClass:*'], 'wt');
    assert.deepEqual(writes, []);
  }));

test('two tabs: a page on a linked class does not move the other tab; only an explicit switch does', () => withBrowser('?class=et',
  { 'b3TeacherClass:*': 'wt' }, async (store) => {
    await gate.choose({ ids: ['et', 'wt'], names: {} });
    assert.equal(gate.getSite(), 'wt');
    gate.setSite('et');   // the teacher really switches (class button / picker)
    assert.equal(gate.getSite(), 'et');
  }));

test('the toolbar never writes the shared class just because a page loaded with ?class=', () => {
  const src = read('teacher-global-controls.js');
  const m = src.match(/function adoptLinkClass\(\)\s*\{([^}]*)\}/);
  assert.ok(m, 'adoptLinkClass exists');
  assert.doesNotMatch(m[1], /setSite/, 'adoptLinkClass must not write the shared class');
  // The only setSite calls are from switching (class button) or a picker the teacher uses.
  const writers = src.split('\n').filter(l => /\.setSite\(/.test(l));
  assert.equal(writers.length, 1, 'one writer: switchClass');
});

test('the class gate writes the shared class only for a chosen / first-ever class, never for a link', () => {
  const src = read('class-confirm-gate.js');
  assert.doesNotMatch(src, /if \(p\.mode === 'explicit'\) setSite/);
  assert.match(src, /if \(p\.mode !== 'explicit' && !readSite\(\)\) setSite\(p\.id\)/);
  const req = src.slice(src.indexOf('function requireInUrl'), src.indexOf('Pages with their own class dropdown'));
  assert.doesNotMatch(req, /setSite\(/, 'requireInUrl never writes the shared class');
});

test('Davening share panel: opening the page does not write the class; only the teacher picking one does', () => {
  const src = read('davening-sync/sync.js');
  assert.match(src, /async function select\(classId, fromUser\)/);
  assert.match(src, /if \(fromUser\) \{ try \{ if \(window\.B3ClassGate/);
  assert.match(src, /sel\.onchange = \(\) => select\(sel\.value, true\)/);
  assert.match(src, /await select\(sel\.value\);/, 'the first call on load is not a user pick');
});

test('Owner Class Access panel: the embedded page tells Teacher Home its class, but only a click changes the shared class', () => {
  const admin = read('admin.html'), home = read('index.html');
  assert.match(admin, /function cpTellHost\(userPicked\)/);
  assert.match(admin, /cpTellHost\(true\);\s*\r?\n\s*renderOwnerControl\(\)/);
  assert.match(home, /e\.data\.user===true&&window\.B3ClassGate&&window\.B3ClassGate\.getSite\(\)!==id\)window\.B3ClassGate\.setSite\(id\)/);
});

test('no teacher page calls setSite on load: every call is inside a user event or the class gate itself', () => {
  const files = ['class-dashboard/index.html', 'sync-to-nigri/index.html', 'teacher-home.html', 'class-pointer-prototype/dashboard-session.js', 'index.html', 'admin.html'];
  for (const f of files) {
    read(f).split('\n').forEach((line, i) => {
      if (!/B3ClassGate\??\.setSite\(|G\.setSite\(|\bg\.setSite\(/.test(line)) return;
      // allowed shapes found today: change/click handlers and the message-from-user guard
      assert.match(line, /onchange|onclick|addEventListener|pickTab|e\.data\.user===true|if\s*\(id && window\.B3ClassGate|picked|if\s*\(window\.B3ClassGate|try\{window\.B3ClassGate|try\{if\(window\.self===window\.top/,
        f + ':' + (i + 1) + ' calls setSite outside a clear user action: ' + line.trim().slice(0, 120));
    });
  }
});
