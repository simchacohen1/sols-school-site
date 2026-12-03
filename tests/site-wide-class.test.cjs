// One class choice for the whole teacher site: other tabs hear about a switch, a live
// Class Pointer lesson holds its class, and every page starts on the shared class.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function fakeBrowser() {
  const store = {}, listeners = {}, seen = [];
  global.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  global.addEventListener = (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); };
  global.dispatchEvent = e => { seen.push(e); (listeners[e.type] || []).forEach(fn => fn(e)); return true; };
  return { store, seen, fire: (key, newValue) => (listeners.storage || []).forEach(fn => fn({ key, newValue })), done() { delete global.localStorage; delete global.addEventListener; delete global.dispatchEvent; delete global.__b3ClassStorageWatch; } };
}
const loadGate = () => { delete require.cache[require.resolve('../class-confirm-gate.js')]; return require('../class-confirm-gate.js'); };

test('a class switch in another tab is announced to this page, once', () => {
  const b = fakeBrowser(), gate = loadGate();
  gate.watchOtherTabs();
  // The other tab's setSite writes the account key and the newest-teacher key: two storage events, one announcement.
  b.fire('b3TeacherClass:*', 'wt'); b.fire('b3TeacherClass:*', 'wt');
  const remote = b.seen.filter(e => e.type === 'b3-class-changed');
  assert.equal(remote.length, 1);
  assert.deepEqual(remote[0].detail, { id: 'wt', remote: true });
  b.done();
});
test('only this account\'s choice counts, and nonsense values are ignored', () => {
  const b = fakeBrowser(), gate = loadGate();
  gate.watchOtherTabs();
  b.fire('b3TeacherClass:someone-else', 'wt');
  b.fire('b3TeacherClass:*', '<script>');
  b.fire('b3TeacherClass:*', null);
  b.fire('somethingElse', 'wt');
  assert.equal(b.seen.filter(e => e.type === 'b3-class-changed').length, 0);
  b.done();
});
test('a choice made here is not echoed back, and a later change from elsewhere is news again', () => {
  const b = fakeBrowser(), gate = loadGate();
  gate.watchOtherTabs();
  b.fire('b3TeacherClass:*', 'wt');         // other tab -> wt
  gate.setSite('et');                         // this tab -> et
  b.fire('b3TeacherClass:*', 'wt');         // other tab -> wt again: must be announced
  assert.equal(b.seen.filter(e => e.type === 'b3-class-changed' && e.detail.remote).length, 2);
  b.done();
});
test('every class switch keeps the old home/admin memory in step (no page can land on a stale class)', () => {
  const b = fakeBrowser(), gate = loadGate();
  gate.setSite('wt');
  assert.equal(b.store.b3ControlClass, 'wt');
  assert.equal(gate.current(), 'wt');
  gate.setSite('all');
  assert.equal(gate.current(), 'wt');       // "All classes" is not one class: the latest single class
  b.done();
});
test('the shared-class reader gives a single class, never "all", and ignores junk', () => {
  const b = fakeBrowser();
  delete require.cache[require.resolve('../site-class.js')];
  const sc = require('../site-class.js');
  b.store['b3TeacherClass:*'] = 'wt'; assert.equal(sc.get(), 'wt');
  b.store['b3TeacherClass:*'] = 'all'; b.store['b3TeacherClassLast:*'] = 'et'; assert.equal(sc.get(), 'et');
  b.store['b3TeacherClass:*'] = '../x'; assert.equal(sc.get(), '');
  b.done();
});

test('the teacher bar shows a big coloured class tag and follows other tabs', () => {
  const s = read('teacher-global-controls.js');
  assert.match(s, /TONES = \{et: '#1d4ed8', wt: '#15803d'/, 'ET blue, WT green');
  assert.match(s, /addEventListener\('b3-class-changed', onClassChanged\)/);
  assert.match(s, /goToClass\(id\)/, 'a changed class reloads the page onto it');
  assert.match(s, /LIVE LESSON/);
});
test('a live Class Pointer lesson holds its class; once it ends it follows again', () => {
  const s = read('teacher-global-controls.js');
  // remote change while live -> hold, no navigation
  assert.match(s, /if \(lessonIsLive\(\)\) \{ held = true; syncClassButton\(\); return; \}/);
  assert.match(s, /followAfterLesson\(\); \}, 500\)/);
  // switching on the live tab itself is allowed (after a confirmation); the button is no longer disabled on that page
  assert.doesNotMatch(s, /classBtn\.disabled = onPointerPage\(\)/);
  assert.match(s, /This ends the live lesson/);
  const c = read('class-pointer-prototype/classroom.js');
  assert.match(c, /window\.__b3LessonLive=\(\)=>!!isTeacher&&!!\(started\|\|openingClass\|\|state\.sharing\|\|state\.pdf===true\)/);
});
test('pages that kept their own class memory now start on the shared class', () => {
  assert.match(read('multiplayer/identity.js'), /requestedClassId \|\| siteClass\(user\.uid, assigned, ownerMode\)/);
  assert.match(read('admin.html'), /b3TeacherClass:\*/);
  assert.match(read('index.html'), /siteClassNow\(\)\|\|/);
  assert.doesNotMatch(read('chavrusa/index.html'), /chavrusaClass_/);
  assert.doesNotMatch(read('davening-sync/sync.js'), /daveningClass_/);
  for (const f of ['game-show/teacher.html', 'mishnayos/teacher.html', 'word-bank/teacher.html', 'class-gallery/index.html', 'class-activities/teacher.html', 'sync-to-nigri/chossid-lamdan.html']) {
    const h = read(f);
    assert.match(h, /site-class\.js/, f + ' loads the shared-class reader');
    assert.match(h, /B3SiteClass/, f + ' uses it');
  }
});
