// Peek: one tab looks at another class while every other tab stays on the shared class (class-confirm-gate.js,
// teacher-global-controls.js). Two pretend tabs share localStorage, as real tabs do, and each has its own sessionStorage.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function browser() {
  const local = new Map(), tabs = [];
  function open(uid = 'teacher-1', session = new Map()) {
    const listeners = {}, heard = [];
    const win = {
      location: { search: '', href: 'https://x.test/', pathname: '/' }, URLSearchParams, URL, console, setTimeout, setInterval: () => 0, clearInterval() {},
      CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o && o.detail; } },
      addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); },
      dispatchEvent: e => { if (e.type === 'b3-class-changed') heard.push(e.detail); (listeners[e.type] || []).forEach(f => f(e)); return true; },
      firebase: { auth: () => ({ currentUser: tab.uid ? { uid: tab.uid } : null }) },
      sessionStorage: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) },
      localStorage: { getItem: k => local.has(k) ? local.get(k) : null,
        setItem: (k, v) => { if (local.get(k) === String(v)) return; local.set(k, String(v)); tabs.forEach(t => { if (t !== tab) t.storage(k, String(v)); }); } },
    };
    win.window = win.self = win.top = win;
    const tab = { uid, heard, win, session, storage: (key, newValue) => (listeners.storage || []).forEach(f => f({ key, newValue })) };
    vm.createContext(win);
    vm.runInContext(read('class-confirm-gate.js'), win); vm.runInContext(read('site-class.js'), win);
    win.B3ClassGate.watchOtherTabs();
    tab.gate = win.B3ClassGate; tab.reader = win.B3SiteClass;
    tabs.push(tab);
    return tab;
  }
  return { open, local };
}

test('Peek moves only this tab; the other tab hears nothing and stays on the shared class', () => {
  const b = browser(), a = b.open(), p = b.open();
  a.gate.setSite('et');
  const before = JSON.stringify([...b.local]); a.heard.length = 0; p.heard.length = 0;
  assert.equal(p.gate.startPeek('wt'), true);
  assert.equal(p.gate.peeking(), true);
  assert.equal(p.gate.getSite(), 'wt'); assert.equal(p.gate.current(), 'wt'); assert.equal(p.reader.get(), 'wt');
  assert.equal(p.gate.getShared(), 'et');
  assert.equal(JSON.parse(JSON.stringify(p.heard.at(-1))).id, 'wt', 'the page in this tab is told');
  assert.equal(a.gate.peeking(), false); assert.equal(a.gate.getSite(), 'et'); assert.equal(a.reader.get(), 'et');
  assert.deepEqual(a.heard, [], 'the other tab is not told, so it does not refresh');
  assert.equal(JSON.stringify([...b.local]), before, 'nothing shared between tabs is written');
});
test('Back returns to the shared class, also when that changed in the meantime, and listens to other tabs again', () => {
  const b = browser(), a = b.open(), p = b.open();
  a.gate.setSite('et'); p.gate.startPeek('wt'); p.heard.length = 0;
  a.gate.setSite('b5');
  assert.deepEqual(p.heard, [], 'a switch in another tab does not move the peeking tab');
  assert.equal(p.gate.getSite(), 'wt');
  p.gate.endPeek();
  assert.equal(p.gate.peeking(), false); assert.equal(p.gate.getSite(), 'b5'); assert.equal(p.reader.get(), 'b5');
  assert.equal(p.heard.at(-1).id, 'b5');
  p.heard.length = 0; a.gate.setSite('et');
  assert.equal(p.heard.length, 1, 'follows normal picking again'); assert.equal(p.heard[0].remote, true);
});
test('Peek lasts over a page change in the same tab and ends with the tab', () => {
  const b = browser(), a = b.open(); a.gate.setSite('et');
  const p = b.open(); p.gate.startPeek('wt');
  assert.equal(b.open('teacher-1', p.session).gate.getSite(), 'wt', 'next page in the same tab');
  assert.equal(b.open().gate.getSite(), 'et', 'a new tab starts on the shared class');
});
test('a class picked inside a page while peeking stays in this tab; picking the shared class ends the peek', () => {
  const b = browser(), a = b.open(), p = b.open();
  a.gate.setSite('et'); p.gate.startPeek('wt'); a.heard.length = 0;
  p.gate.setSite('b5'); assert.equal(p.gate.getSite(), 'b5');
  p.gate.setSite('all'); assert.equal(p.gate.getSite(), 'all'); assert.equal(p.gate.current(), 'b5');
  assert.equal(a.gate.getSite(), 'et'); assert.deepEqual(a.heard, []);
  p.gate.setSite('et'); assert.equal(p.gate.peeking(), false);
});
test('another account on the same tab never inherits the peek', () => {
  const b = browser(), p = b.open('teacher-1'); p.gate.setSite('et'); p.gate.startPeek('wt');
  p.uid = 'teacher-2';
  assert.equal(p.reader.get(), 'et'); assert.equal(p.gate.peeking(), false);
});
test('normal picking still switches every tab', () => {
  const b = browser(), a = b.open(), c = b.open();
  a.gate.setSite('wt');
  assert.equal(c.gate.getSite(), 'wt'); assert.equal(c.heard.length, 1); assert.equal(c.heard[0].remote, true);
});
test('a browser that blocks tab storage does not pretend to peek', () => {
  const b = browser(), p = b.open(); p.gate.setSite('et'); p.win.sessionStorage.setItem = () => { throw new Error('blocked'); };
  assert.equal(p.gate.startPeek('wt'), false); assert.equal(p.gate.getSite(), 'et');
});

test('the teacher bar: a Peek button per class, a "Peeking" tag with Back, and Peek groups in the two page pickers', () => {
  const s = read('teacher-global-controls.js');
  assert.match(s, /'👁 Peek'\)/); assert.match(s, /'Peeking:'/); assert.match(s, /'← Back'/);
  assert.match(s, /PEEK_SELECTS = \['homeClassPick', 'pointerClassChoice'\]/);
  assert.match(s, /window\.addEventListener\('change', onPeekPicked, true\)/, 'before any page handler sees the choice');
  assert.match(s, /if \(isPeeking\(\)\) return;\s+\/\/ a peek is this tab's only/, 'the quick panels do not write the shared memory while peeking');
  assert.match(s, /isPeeking\(\) \? 'classPointerPeek-' \+ id : 'classPointer'/, 'never takes over the Class Pointer tab already open');
  assert.match(s, /if \(peeked\) g\.endPeek\(true\);\r?\n\s+g\.setSite\(id\);/, 'a normal pick while peeking ends the peek and is for every tab');
});
test('every page that reads the shared class by itself reads the peek first', () => {
  for (const f of ['site-class.js', 'multiplayer/identity.js', 'class-schedule-editor.js', 'davening-sync/sync.js', 'admin.html'])
    assert.match(read(f), /sessionStorage\.getItem\(['"]b3PeekClass['"]\)/, f);
});
