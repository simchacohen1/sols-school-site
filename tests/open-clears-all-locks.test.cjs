'use strict';
// OPEN must always clear every lock of the class. Two ways it used to stay "PARTLY LOCKED":
//  1. the OPEN button granted every tool first, and one refused tool ("Invalid tool setting") stopped it before the locks were cleared;
//  2. setAll(unlocked) only cleared the features this code lists, so a stored key it does not list stayed locked.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

function memoryStore(initial) {
  const data = JSON.parse(JSON.stringify(initial));
  const walk = (p, create) => { let n = data; for (const k of p.split('/').filter(Boolean)) { if (n[k] == null || typeof n[k] !== 'object') { if (!create) return undefined; n[k] = {}; } n = n[k]; } return n; };
  return {
    data,
    async get(p) { const parts = p.split('/').filter(Boolean), last = parts.pop(); const parent = walk(parts.join('/'), false); return parent ? parent[last] : undefined; },
    async update(updates) {
      for (const [p, v] of Object.entries(updates)) {
        const parts = p.split('/').filter(Boolean), last = parts.pop(); const parent = walk(parts.join('/'), true);
        if (v === null) delete parent[last]; else parent[last] = v;
      }
    },
  };
}

for (const dir of ['functions', 'functions-staging']) {
  test(`${dir}: setAll unlocked clears every stored feature lock, including a key the code does not list`, async () => {
    const { manageLocks } = require(path.join(root, 'backend', dir, 'student-locks-core.cjs'));
    const lockCore = require(path.join(root, 'backend', dir, 'student-lock-core.js'));
    const classId = 'TEST-OPEN-ALL';
    const features = {};
    for (const f of lockCore.FEATURES) features[f.id] = { locked: true, by: 'u1', at: 1 };
    features['retired-tool-key'] = { locked: true, by: 'u1', at: 1 };
    const store = memoryStore({ b3Games: { admins: {}, workspaces: { 'b3-2026': {
      teachers: { u1: { active: true, classIds: { [classId]: true } } },
      classes: { [classId]: { id: classId, active: true, teacherIds: { u1: true }, locks: { features } } },
    } } } });
    const result = await manageLocks(store, { uid: 'u1', email: 't@example.test' }, { classId, action: 'setAll', locked: false });
    assert.equal(result.ok, true);
    const left = await store.get(`b3Games/workspaces/b3-2026/classes/${classId}/locks/features`);
    assert.deepEqual(Object.keys(left || {}), [], 'no feature lock is left after OPEN');
  });
}

test('the OPEN button keeps clearing locks when one tool grant is refused, and says which tool', () => {
  const admin = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
  const i = admin.indexOf('panel.querySelectorAll("[data-cp-big]")');
  const block = admin.slice(i, i + 4200);
  assert.match(block, /Promise\.allSettled\(distinct\.map\(t=>api\.manageClassAccessAction\(id,"grant"/, 'grants never abort OPEN');
  assert.doesNotMatch(block, /await Promise\.all\(distinct\.map\(t=>api\.manageClassAccessAction\(id,"grant"/);
  assert.ok(block.indexOf('Promise.allSettled') < block.indexOf('action:"setAll",locked:false'), 'the locks are cleared after the grants are tried');
  assert.match(block, /could not be switched on: /);
});
