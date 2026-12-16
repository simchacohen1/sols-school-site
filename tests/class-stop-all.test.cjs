'use strict';
// 15 Dec 2026, B5 ET Morning: boys were held in an Interactive whose file the teacher had deleted. Now: deleting the file, Stop and
// End Class always close it for every boy, and "Stop everything for this class" frees the class from any computer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const StopAll = require('../class-stop-all.js');
const mode = read('class-pointer-prototype/interactive-mode.js');

function fakeDb(data, refuse) {
  const listeners = {};
  const get = p => p.split('/').reduce((n, k) => (n == null ? null : n[k] ?? null), data);
  const put = (p, v) => {
    const k = p.split('/'), last = k.pop(); let n = data;
    for (const x of k) n = n[x] = n[x] || {};
    if (v === null) delete n[last]; else n[last] = v;
    (listeners[p] || []).forEach(f => f({ val: () => get(p) }));
  };
  const guard = p => { if (refuse && p.includes(refuse)) throw new Error('PERMISSION_DENIED'); };
  return { data, ref: p => ({
    once: async () => { guard(p); const v = structuredClone(get(p)); return { val: () => v }; },
    set: async v => { guard(p); put(p, v); },
    remove: async () => { guard(p); put(p, null); },
    update: async v => { guard(p); for (const k of Object.keys(v)) put(p + '/' + k, v[k]); },
    on: (e, f) => { (listeners[p] = listeners[p] || []).push(f); f({ val: () => get(p) }); },
    off: (e, f) => { listeners[p] = (listeners[p] || []).filter(x => x !== f); }
  }) };
}
const fixture = () => ({ b3Games: { workspaces: { 'b3-2026': { classes: {
  mine: {
    classPointerSessions: { r1: { roomId: 'r1', teacherUid: 't', createdAt: Date.now(), lastSeenAt: Date.now() }, stub: { lastSeenAt: 5 } },
    access: { mode: 'open', followTeacher: { mode: 'locked', destination: 'chazara', revision: 'a', teacherUid: 'k' } },
    locks: { features: { chazara: { locked: true } } }
  },
  other: { classPointerSessions: { r2: { roomId: 'r2', teacherUid: 't', createdAt: 77 } } }
} } } } });
const classes = db => db.data.b3Games.workspaces['b3-2026'].classes;

test('it expires every lesson of that class only, turns Follow off, and leaves the locks and other classes alone', async () => {
  const db = fakeDb(fixture()), before = fixture().b3Games.workspaces['b3-2026'].classes;
  const done = await StopAll.run(db, 'b3-2026', 'mine', 123), c = classes(db);
  assert.deepEqual(done, { lessons: 2, follow: true });
  assert.equal(c.mine.classPointerSessions.r1.createdAt, 1);
  assert.ok(c.mine.classPointerSessions.r1.roomId, 'kept: an open lesson page writes a missing record back');
  assert.ok(!c.mine.classPointerSessions.stub);
  assert.equal(c.mine.access.followTeacher.mode, 'independent');
  assert.equal(c.mine.access.stopAll, 123);
  assert.equal(c.mine.access.mode, 'open');
  assert.deepEqual(c.mine.locks, before.mine.locks);
  assert.deepEqual(c.other, before.other);
});

test('a refused part does not stop the others, and is reported', async () => {
  const db = fakeDb(fixture(), 'classPointerSessions');
  await assert.rejects(StopAll.run(db, 'b3-2026', 'mine', 5), /PERMISSION_DENIED/);
  assert.equal(classes(db).mine.access.followTeacher.mode, 'independent');
  assert.equal(classes(db).mine.access.stopAll, 5);
  await assert.rejects(StopAll.run(db, 'b3-2026', 'a/b', 5), /Choose a class/);
});

test('an open page hears each press once, and not an old one', async () => {
  const data = fixture();
  data.b3Games.workspaces['b3-2026'].classes.mine.access.stopAll = 1;
  const db = fakeDb(data);
  let n = 0;
  const off = StopAll.watch(db, 'b3-2026', 'mine', () => { n += 1; });
  assert.equal(n, 0);
  await StopAll.run(db, 'b3-2026', 'mine', 2); assert.equal(n, 1);
  await StopAll.run(db, 'b3-2026', 'mine', 3); assert.equal(n, 2);
  off();
  await StopAll.run(db, 'b3-2026', 'mine', 4); assert.equal(n, 2);
});

test('an expired record is not a lesson on the boys’ pages', () => {
  assert.match(read('class-pointer-prototype/activity-share.js'), /Date\.now\(\)-v\.createdAt<14400000/);
  assert.match(read('game-gate.js'), /now - row\.createdAt >= 14400000\) return false/);
});

test('the open lesson ends itself when Stop everything is pressed anywhere', () => {
  assert.match(read('class-pointer-prototype/dashboard-session.js'), /watchConnection\(context\);watchStopAll\(context\);/);
  assert.match(read('class-pointer-prototype/classroom.js'), /'class-pointer-stop-all',\(\)=>\{\n  if\(!isTeacher\|\|!started&&!openingClass\)return;\n  void endClass\(\);showTakenOver\(\{stopped:true\}\);/);
  assert.match(read('class-pointer-prototype/classroom.js'), /back\.textContent='Start the class again'/);
  assert.match(read('labs/view.html'), /B3StopAll\.watch\([^\n]*follow\.setOn\(false\)/);
});

test('End Class closes the Interactive, before the boys are disconnected', () => {
  const s = read('class-pointer-prototype/classroom.js'), fn = s.slice(s.indexOf('function endClass()'));
  const stop = fn.indexOf('ClassPointerInteractive?.stop?.(true)');
  assert.ok(stop > 0 && stop < fn.indexOf("{type:'ended'}"));
});

// fileGone and checkFile, run for real with a stand-in for the page around them.
function fileWatch(getMetadata) {
  const part = mode.slice(mode.indexOf('  const FILE_CHECK_MS'), mode.indexOf('  // ---------- Boys in the lesson'));
  const heard = [], removed = [];
  class Channel { addEventListener(_, f) { heard.push(f); } postMessage(data) { heard.forEach(f => f({ data })); } close() {} }
  const window = { FTTSavedWork: { store: { remove: async f => { if (f.id === 'refused') throw new Error('no'); removed.push(f.id); } } } };
  const box = new Function('firebase', 'BroadcastChannel', 'window', 'document', `let state={active:true,saved:'f1'},stops=0;const active=()=>state.active,say=()=>{},
    stop=()=>{stops++;state={active:false}},me=async()=>({prefix:'p/'}),SWC=()=>({objectName:id=>id+'.json'});${part}
    return {checkFile,stops:()=>stops}`)({ storage: () => ({ ref: () => ({ getMetadata }) }) }, Channel, window, { addEventListener: (type, f) => { assert.equal(type, 'DOMContentLoaded'); f(); } });
  return { ...box, heard, removed, store: window.FTTSavedWork.store };
}
test('a deleted file ends the activity; a lost connection or another file does not', async () => {
  const fail = code => async () => { throw Object.assign(new Error(code), { code }); };
  const gone = fileWatch(fail('storage/object-not-found'));
  await gone.checkFile();
  assert.equal(gone.stops(), 1);
  for (const code of ['storage/retry-limit-exceeded', 'storage/unauthorized']) {
    const w = fileWatch(fail(code));
    await w.checkFile();
    assert.equal(w.stops(), 0, code);
  }
  const here = fileWatch(async () => ({}));
  await here.checkFile();
  assert.equal(here.stops(), 0);
  here.heard[0]({ data: { type: 'deleted', id: 'f2' } });
  assert.equal(here.stops(), 0);
  here.heard[0]({ data: { type: 'deleted', id: 'f1' } });
  assert.equal(here.stops(), 1);
});

test('every way of deleting an Interactive goes through store.remove, which tells the lesson', async () => {
  const w = fileWatch(async () => ({}));
  await w.store.remove({ id: 'f1', kind: 'board' });
  assert.equal(w.stops(), 0, 'another kind of file');
  await assert.rejects(w.store.remove({ id: 'refused', kind: 'interactive' }));
  assert.equal(w.stops(), 0, 'nothing was deleted');
  await w.store.remove({ id: 'f1', kind: 'interactive' });
  assert.equal(w.stops(), 1);
  assert.deepEqual(w.removed, ['f1', 'f1']);
  const html = read('class-pointer-prototype/classroom.html');
  for (const file of ['saved-work', 'interactive-mode']) assert.match(html, new RegExp('<script defer src="' + file + '\\.js'), 'deferred: run before DOMContentLoaded');
  const files = read('class-pointer-prototype/teacher-files.js');
  assert.match(files.slice(files.indexOf('async function deletePicked')), /item\.source==='board'\|\|item\.source==='interactive'\)\{await SW\(\)\.store\.remove/);
});

test('the file is known in both modes, and Stop while it is opening really stops it', () => {
  assert.match(mode, /copy,saved:file\.id\}\);/);
  assert.match(mode, /if\(active\(\)&&state\.copyId===id\)state\.saved=id;/);
  assert.match(mode, /await startOwn\(html,id\);\n    if\(state\.id!==id\)return false;/);
  assert.match(mode, /const packed=await packText\(html\);if\(state\.id!==id\)return;/);
});

test('the button is on Teacher Home for the chosen class and in the Class Pointer menu', () => {
  const home = read('teacher-home.html');
  assert.match(home, /id="thStopAll" type="button" hidden/);
  assert.match(home, /stopAll\.hidden=!id\|\|previewActive/);
  assert.match(read('class-pointer-prototype/teacher-dashboard.js'), /Stop everything for this class/);
});
