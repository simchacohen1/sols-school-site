'use strict';
// Runs the REAL record_pesukim/weekly-nigri.js with fake browser objects and checks which route a send takes.
// (A broken copy of this file once sent the owner with no sign-in and an empty key; a plain "text is in the file" test missed it.)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const src = read('record_pesukim/weekly-nigri.js');

test('the file defines each function once (no pasted-twice code)', () => {
  for (const name of ['injectUi', 'openModal', 'rashiForWeek', 'preview', 'render', 'send', 'retry', 'unlock', 'wakeNigri', 'deliver', 'matchNames', 'autoOpen', 'sendToNigri', 'isOwnerNow']) {
    const n = src.split('function ' + name + '(').length - 1;
    assert.equal(n, 1, name + ' appears ' + n + ' times');
  }
  assert.ok(!/WEEKLY_NIGRI_OWNER_KEY/.test(src));
});

function load({ role, gateReason, email, hasAuth = true, key = 'KEY123' }) {
  const stub = () => new Proxy(function () {}, { get: (t, k) => (k === 'then' ? undefined : stub()), set: () => true, apply: () => stub() });
  const calls = { auth: [], connect: [], fetch: [] };
  const window = {
    WeeklyPracticeMarks: require('../shared/weekly-practice-marks-core.js'),
    WEEKLY_NIGRI_ROSTER: { rosters: { et: [] }, names: {}, classSections: { et: 'B3 ET' }, syncKey: key },
    __WEEKLY_NIGRI_TEST__: true,
    NigriConnect: { state: { role }, sendMarks: async b => { calls.connect.push(b); return { response: { ok: true }, via: 'teacher' }; } },
    B3NigriGate: { result: gateReason ? { reason: gateReason } : {}, ready: Promise.resolve({ allowed: true }) },
    B3SchoolScope: { OWNER_EMAIL: 'owner@example.test' }
  };
  if (hasAuth) window.NigriAuth = { request: async (p, init, k) => { calls.auth.push({ p, init, k }); return { response: { ok: true }, via: 'key' }; } };
  const firebase = { auth: () => ({ currentUser: email ? { email, emailVerified: true } : null }), database: { ServerValue: {} } };
  const sandbox = { window, firebase, db: {}, document: stub(), location: { search: '' }, fetch: async (u, o) => { calls.fetch.push({ u, o }); return { ok: true }; },
    console, Date, Promise, studentsMap: {}, setTimeout, URLSearchParams, confirm: () => true };
  sandbox.window.document = sandbox.document;
  vm.runInNewContext(src, sandbox);
  return { api: window.__WEEKLY_NIGRI_TEST__, calls };
}

test('owner (by helper role) goes the owner route: sign-in first, old key only as fallback', async () => {
  const { api, calls } = load({ role: 'owner' });
  const r = await api.sendToNigri({ a: 1 });
  assert.equal(calls.auth.length, 1); assert.equal(calls.auth[0].p, '/sync-marks'); assert.equal(calls.auth[0].k, 'KEY123');
  assert.equal(calls.connect.length, 0); assert.equal(r.via, 'key');
});
test('owner is recognised even if the helper says teacher (by gate result or by verified owner email)', async () => {
  for (const opts of [{ role: 'teacher', gateReason: 'owner' }, { role: 'teacher', email: 'OWNER@example.test' }]) {
    const { api, calls } = load(opts);
    await api.sendToNigri({ a: 1 });
    assert.equal(calls.auth.length, 1, JSON.stringify(opts)); assert.equal(calls.connect.length, 0);
  }
});
test('owner still sends with the key if the sign-in helper is missing', async () => {
  const { api, calls } = load({ role: 'owner', hasAuth: false });
  await api.sendToNigri({ a: 1 });
  assert.equal(calls.fetch.length, 1);
  assert.equal(calls.fetch[0].o.headers['X-Sync-Key'], 'KEY123');
  assert.notEqual(calls.fetch[0].o.headers['X-Sync-Key'], '');
});
test('a teacher uses only his own Nigri login, never the key', async () => {
  const { api, calls } = load({ role: 'teacher', email: 'teacher@example.test' });
  const r = await api.sendToNigri({ a: 1 });
  assert.equal(calls.connect.length, 1); assert.equal(calls.auth.length, 0); assert.equal(calls.fetch.length, 0); assert.equal(r.via, 'teacher');
});
test('page pins script versions so stale cached copies cannot run', () => {
  const page = read('sync-to-nigri/weekly-marks.html');
  for (const f of ['weekly-practice-marks-core.js', 'weekly-nigri-roster.js', 'weekly-nigri.js']) assert.match(page, new RegExp(f.replace('.', '[.]') + '[?]v=[0-9]'));
});

// ---- name matching: uses the Student Rewards saved matches (the same ones Attendance uses) ----
function loadMatching(matches) {
  const roster = { rosters: { et: ['leib_wolf', 'ari_greenberg'] }, names: { leib_wolf: 'Wolf Yisroel Arye Leib', ari_greenberg: 'Greenberg Ari' }, classSections: { et: 'B3 ET' }, syncKey: 'k' };
  const stub = () => new Proxy(function () {}, { get: (t, k) => (k === 'then' ? undefined : stub()), set: () => true, apply: () => stub() });
  const calls = [];
  const rewards = { classes: { et: { name: 'B3 ET' } }, enrollments: { et: { rs1: true, rs2: true } }, students: { rs1: { name: 'Leib Wolf', active: true }, rs2: { name: 'Zev R', active: true } } };
  const window = { WeeklyPracticeMarks: require('../shared/weekly-practice-marks-core.js'), NigriNameMatch: require('../sync-to-nigri/nigri-name-match.js'), WEEKLY_NIGRI_ROSTER: roster, __WEEKLY_NIGRI_TEST__: true };
  const fetch = async (u, o) => {
    const body = JSON.parse(o.body); calls.push(body.action);
    const data = body.action === 'load' ? { root: rewards } : body.action === 'getNigriMatches' ? { matches } : { ok: true };
    return { ok: true, json: async () => data };
  };
  const sandbox = { window, firebase: { auth: () => ({ currentUser: { getIdToken: async () => 't' } }), database: { ServerValue: {} } }, db: {}, document: stub(), location: { search: '' }, fetch, console, Date, Promise, studentsMap: {}, setTimeout, URLSearchParams, confirm: () => true };
  window.document = sandbox.document;
  vm.runInNewContext(src, sandbox);
  return { matchNames: window.__WEEKLY_NIGRI_TEST__.matchNames, NM: window.NigriNameMatch, calls };
}
test('a central saved match links a Student Rewards boy to his Posuk Practice record (by name) with no question asked', async () => {
  const NM = require('../sync-to-nigri/nigri-name-match.js');
  const { matchNames, calls } = loadMatching({ [NM.storeKey('Wolf Yisroel Arye Leib')]: { studentId: 'rs1' } });
  const people = [{ id: 'ari_greenberg', sid: 'ari_greenberg' }];
  const r = await matchNames('et', people, [{ id: 'p9', name: 'Wolf Leib' }]);   // same words as the Student Rewards name "Leib Wolf"
  assert.equal(r.pending.length, 0); assert.deepEqual(people.map(x => x.id), ['ari_greenberg', 'p9']);
  assert.ok(calls.includes('load') && calls.includes('getNigriMatches'));
});
test('with no saved match, a differently spelled boy is only a guess to confirm, never used on its own', async () => {
  const { matchNames } = loadMatching({});
  const people = [{ id: 'ari_greenberg', sid: 'ari_greenberg' }];
  const r = await matchNames('et', people, [{ id: 'p9', name: 'Leib Wolf' }, { id: 'p10', name: 'Totally Different' }]);
  assert.equal(r.pending.length, 1); assert.equal(r.pending[0].sid, 'leib_wolf'); assert.equal(r.pending[0].id, 'p9');
  assert.deepEqual(r.unmatched, ['Totally Different']); assert.equal(people.length, 1);
});
test('the page no longer keeps matches in this browser', () => {
  // Name matches live in the database for the whole class. (Only the teacher's last form choices are kept in the browser.)
  assert.ok(!src.split(/\r?\n/).some(line => /localStore|localStorage/.test(line) && /match/i.test(line)));
  assert.ok(!/localStorage\.setItem\(['"]nigri/i.test(src));
});
