const test = require('node:test'), assert = require('node:assert/strict');
const L = require('../shared/teacher-home-layout.js');
const { createStore } = require('../shared/teacher-home-store.js');
function fakeStorage() { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, m }; }
function fakeDb(opts = {}) {
  const data = {}; const calls = [];
  return { data, calls, ref: path => ({
    once: async () => { if (opts.denyRead) throw new Error('PERMISSION_DENIED'); return { val: () => data[path] ?? null }; },
    set: async v => { calls.push(['set', path, v]); if (opts.denyWrite) throw new Error('PERMISSION_DENIED'); data[path] = v; },
    remove: async () => { calls.push(['remove', path]); if (opts.denyWrite) throw new Error('PERMISSION_DENIED'); delete data[path]; }
  }) };
}
const PATH = 'b3Games/workspaces/ws1/teacherHomeLayout/uid1';
test('layout is saved under the teacher\'s own id, and copied to the device', async () => {
  const db = fakeDb(), storage = fakeStorage(), s = createStore({ db, ws: 'ws1', uid: 'uid1', storage, layoutLib: L, now: () => 5 });
  const layout = L.hideTool(L.defaultLayout(), 'gematria');
  assert.equal(await s.save(layout), 'cloud');
  assert.equal(db.calls[0][1], PATH);
  assert.equal(db.data[PATH].updatedAt, 5);
  assert.ok(storage.m[s.key]);
  assert.ok((await s.load()).hidden.includes('gematria'));
});
test('it works on another device: the layout comes from the database', async () => {
  const db = fakeDb(); const a = createStore({ db, ws: 'ws1', uid: 'uid1', storage: fakeStorage(), layoutLib: L });
  await a.save(L.renameSection(L.defaultLayout(), 'live', 'Lesson'));
  const b = createStore({ db, ws: 'ws1', uid: 'uid1', storage: fakeStorage(), layoutLib: L });
  assert.equal((await b.load()).sections[0].title, 'Lesson');
});
test('while the database does not allow it yet, the layout is kept on this device and the page says so', async () => {
  const db = fakeDb({ denyRead: true, denyWrite: true }), storage = fakeStorage(), s = createStore({ db, ws: 'ws1', uid: 'uid1', storage, layoutLib: L });
  assert.equal(await s.save(L.addSection(L.defaultLayout(), 'Mine')), 'device');
  assert.equal((await s.load()).sections.at(-1).title, 'Mine');
});
test('reset removes the saved layout everywhere', async () => {
  const db = fakeDb(), storage = fakeStorage(), s = createStore({ db, ws: 'ws1', uid: 'uid1', storage, layoutLib: L });
  await s.save(L.defaultLayout()); assert.equal(await s.save(null), 'cloud');
  assert.equal(db.data[PATH], undefined); assert.equal(await s.load(), null);
});
test('a teacher with nothing saved gets null (the defaults); junk is ignored', async () => {
  const storage = fakeStorage(); const s = createStore({ db: fakeDb(), ws: 'w', uid: 'u', storage, layoutLib: L });
  assert.equal(await s.load(), null);
  storage.setItem(s.key, '{not json'); assert.equal(await s.load(), null);
});
test('a layout that was emptied completely stays empty (the database drops empty lists)', () => {
  const n = L.normalize({ v: 1, updatedAt: 3 });
  assert.deepEqual(n.sections, []); assert.deepEqual(n.pinned, L.DEFAULT_PINNED);
});
test('the saved layout holds no student or class data', async () => {
  const db = fakeDb(), s = createStore({ db, ws: 'ws1', uid: 'uid1', storage: fakeStorage(), layoutLib: L });
  await s.save({ ...L.defaultLayout(), toolGrants: { x: true }, members: { a: 1 } });
  assert.deepEqual(Object.keys(db.data[PATH]).sort(), ['hidden', 'pinned', 'sections', 'updatedAt', 'v']);
});
