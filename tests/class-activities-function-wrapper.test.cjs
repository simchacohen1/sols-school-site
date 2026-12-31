'use strict';
// The real classActivities function files, live and staging, with a stand-in for Firebase. The other tests hand the core a ready database;
// this one runs the wrapper itself, so a helper it cannot reach (issue #1633: the class list crashed on staging) is found here.
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), Module = require('node:module');
const { world, owner, teacher } = require('./helpers/class-activities-owner-world.cjs');
function load(folder, ownerEmail) {
  const file = path.join(__dirname, '..', folder, 'class-activities.js'), w = world(ownerEmail), who = { now: null }, asked = [];
  const ref = p => ({ get: async () => { const v = await w.get(p); return { val: () => v }; } });
  const admin = { apps: [{ options: {} }], database: () => ({ ref }), storage: () => ({ bucket: () => ({}) }), auth: () => ({ verifyIdToken: async () => who.now }) };
  const stubs = { 'firebase-functions/v2/https': { onRequest: (_, fn) => fn }, 'firebase-admin': admin, './firebase-resource-targets.cjs': { assertNoProductionFirebaseTarget() {} },
    './student-directory.cjs': { adminShallowKeys: async p => { asked.push(p); return Object.keys(await w.get(p) || {}); } }, './teacher-labs-core.cjs': {} };
  const real = Module._load, before = process.env.CLASS_ACTIVITIES_OWNER_EMAIL;
  Module._load = function (name, parent, ...rest) { return parent && parent.filename === file && name in stubs ? stubs[name] : real.call(this, name, parent, ...rest); };
  process.env.CLASS_ACTIVITIES_OWNER_EMAIL = ownerEmail; delete require.cache[file];
  try { var fns = require(file); } finally { Module._load = real; delete require.cache[file]; if (before === undefined) delete process.env.CLASS_ACTIVITIES_OWNER_EMAIL; else process.env.CLASS_ACTIVITIES_OWNER_EMAIL = before; }
  const call = async (identity, body) => {
    who.now = identity; const out = { status: 0, data: null }, res = { set() { return res; }, status(s) { out.status = s; return res; }, json(d) { out.data = d; return res; }, end() { return res; } };
    await fns.classActivities({ method: 'POST', headers: { authorization: 'Bearer x' }, body }, res); return out;
  };
  return { call, asked };
}
for (const [folder, email] of [['backend/functions', 'owner@example.test'], ['backend/functions-staging', 'owner@funtorahtools-staging.test']]) {
  test(folder + ': the owner gets the class list from the real function, a teacher does not', async t => {
    t.mock.method(console, 'info', () => {}); const errors = t.mock.method(console, 'error', () => {});
    const f = load(folder, email), r = await f.call({ ...owner, email }, { action: 'distribution' });
    assert.equal(errors.mock.callCount(), 0, String(errors.mock.calls[0] && errors.mock.calls[0].arguments[1]));
    assert.equal(r.status, 200); assert.ok(r.data.classes.some(c => c.id === 'b4et')); assert.equal(f.asked.length, 1); assert.match(f.asked[0], /\/classes$/);
    assert.equal((await f.call(teacher('tB4'), { action: 'distribution' })).status, 403);
    assert.equal((await f.call({ ...owner, email }, { action: 'mine' })).data.owner, true);
  });
}
