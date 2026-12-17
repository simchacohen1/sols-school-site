// The once-a-day setup step at the owner's sign-in (migrateWorkspaceData) used to write whole records and so erased
// everything else saved in them: the owner's class list (classIds) and the owner's own Halacha lesson copy.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs');

const WS = 'b3Games/workspaces/b3-2026';
const FILES = ['site-settings.js', 'preview-pointer-repair/site-settings.js'];

// A small in-memory database that applies a multi-path update the way Firebase does: each path is REPLACED.
function database(tree) {
  const keys = p => String(p || '').split('/').filter(Boolean);
  const get = p => keys(p).reduce((n, k) => (n == null ? undefined : n[k]), tree);
  const put = (p, value) => {
    const k = keys(p), last = k.pop();
    let n = tree;
    for (const x of k) { if (n[x] === null || typeof n[x] !== 'object') n[x] = {}; n = n[x]; }
    n[last] = value;
  };
  const updates = [];
  return {
    tree, updates,
    ref: base => ({
      once: async () => ({ val: () => { const v = get(base); return v === undefined ? null : structuredClone(v); } }),
      update: async values => { updates.push(values); for (const k of Object.keys(values)) put([base, k].filter(Boolean).join('/'), structuredClone(values[k])); },
    }),
  };
}

function load(file) {
  const window = {};
  const source = fs.readFileSync(file, 'utf8');
  const hooked = source.replace('  window.B3SiteSettings = {', '  window.migrateForTest=migrateWorkspaceData;window.ownerForTest=BOOTSTRAP_ADMIN_EMAIL;\n  window.B3SiteSettings = {');
  assert.notEqual(hooked, source, file + ': test hook not inserted');
  vm.runInNewContext(hooked, { window, localStorage: { getItem: () => null, setItem() {} }, document: { readyState: 'complete', addEventListener() {} }, console, Intl, Date });
  return window;
}

for (const file of FILES) {
  test(file + ': the owner\'s saved class list and other saved fields survive the sign-in setup step', async () => {
    const w = load(file), uid = 'owner-uid';
    const lesson = { siman1: { version: 1, state: { done: true } } };
    const db = database({ b3Games: {
      admins: { [uid]: { active: true, note: 'keep' } },
      teachers: { [uid]: { displayName: 'Old name', halacha: lesson } },
      workspaces: { 'b3-2026': { teachers: { [uid]: { role: 'owner', active: true, classIds: { alpha: true, beta: true }, title: 'rabbi' }, other: { active: true, classIds: { gamma: true } } } } },
    } });
    await w.migrateForTest({ db }, { uid, email: w.ownerForTest, displayName: 'New name' });
    assert.equal(db.updates.length, 1, 'the setup step really ran');
    const b3 = db.tree.b3Games, teachers = b3.workspaces['b3-2026'].teachers;
    assert.deepEqual(teachers[uid], { role: 'owner', active: true, classIds: { alpha: true, beta: true }, title: 'rabbi' });
    assert.deepEqual(teachers.other, { active: true, classIds: { gamma: true } });
    assert.deepEqual(b3.teachers[uid].halacha, lesson, 'the owner\'s own Halacha lesson copy is kept');
    assert.equal(b3.teachers[uid].displayName, 'New name');
    assert.equal(b3.teachers[uid].role, 'teacher');
    assert.equal(b3.admins[uid].note, 'keep');
    assert.equal(b3.admins[uid].role, 'admin');
    assert.equal(b3.admins[uid].active, true);
  });

  test(file + ': a first sign-in still creates the owner\'s records', async () => {
    const w = load(file), db = database({});
    await w.migrateForTest({ db }, { uid: 'new-owner', email: w.ownerForTest });
    assert.deepEqual(db.tree.b3Games.workspaces['b3-2026'].teachers['new-owner'], { role: 'owner', active: true });
    assert.equal(db.tree.b3Games.admins['new-owner'].active, true);
    assert.equal(db.tree.b3Games.teachers['new-owner'].active, true);
    for (const p of ['b3Games/admins/new-owner', 'b3Games/teachers/new-owner', WS + '/teachers/new-owner'])
      assert.equal(p in db.updates[0], false, p + ' must never be written as a whole record');
  });
}
