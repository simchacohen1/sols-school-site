'use strict';
// A teacher may read ONE thing about a school: his own school's "Syncs to Nigri" setting. Real rules, Realtime Database emulator, fictional people.
// Runs in CI with B3_RUN_RTDB_EMULATOR_TESTS=1; skipped otherwise.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const Scope = require('../school-scope.js');
const on = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1', port = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const W = 'b3Games/workspaces/b3-2026/', FLAG = id => W + 'schools/' + id + '/syncsToNigri';
const mail = id => id + '@example.test', key = id => Scope.inviteKey(mail(id));
// person: [changes to the teacher record, changes to the invitation]; null = no such record
const PEOPLE = {
  good: [{}, {}], offschool: [{}, { schoolId: 'school_off' }], noactive: [{}, { active: null }],
  gone: [{ active: false }, {}], cancelled: [{}, { active: false }], removed: [{}, null], unclaimed: [{}, { claimedUid: null }], taken: [{}, { claimedUid: 'someone_else' }],
  othermail: [{}, { email: 'else@example.test' }], norecord: [null, {}], noinviteid: [{ inviteId: null }, {}], noschool: [{}, { schoolId: null }],
  principal: [{ accountType: 'principal' }, { accountType: 'principal' }], principal2: [{}, { accountType: 'principal' }], principal3: [{ role: 'principal' }, {}], principal4: [{}, { role: 'principal' }]
};
for (const [file, ownerEmail] of [['firebase-rules.json', 'simcha5770@gmail.com'], ['firebase-rules.hardened.json', 'simcha5770@gmail.com'], ['staging/database.rules.json', 'owner@funtorahtools-staging.test']]) (on ? test : test.skip)('own school setting: ' + file, async () => {
  const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
  const text = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const start = rules => initializeTestEnvironment({ projectId: 'demo-b3-ownschool', database: { host: '127.0.0.1', port, rules } });
  let env = await start(text);
  const GOOGLE = { firebase: { sign_in_provider: 'google.com' } };
  const as = (uid, claims) => env.authenticatedContext(uid, claims).database();
  const teacher = (id, claims) => as(id, { email: mail(id), email_verified: true, ...GOOGLE, ...claims });
  const get = (db, p) => db.ref(p).once('value');
  try {
    await env.clearDatabase();
    await env.withSecurityRulesDisabled(async c => {
      const db = c.database(), all = { teachers: {}, teacherInvites: {}, schools: {} };
      for (const [id, [t, i]] of Object.entries(PEOPLE)) {
        if (t) all.teachers[id] = { uid: id, email: mail(id), role: 'teacher', accountType: 'teacher', active: true, inviteId: key(id), classIds: { alpha: true }, ...t };
        if (i) all.teacherInvites[key(id)] = { email: mail(id), name: 'Fictional ' + id, active: true, claimedUid: id, schoolId: 'school_on', classIds: { alpha: true }, ...i };
      }
      for (const [id, syncsToNigri] of [['school_on', true], ['school_off', false]]) all.schools[id] = { name: 'Fictional ' + id, syncsToNigri, createdAt: 1, updatedAt: 1 };
      await db.ref(W).set(all);
      await db.ref('b3Games/admins').set({ adm: { active: true }, exadm: { active: false } });
    });
    // Allowed: his own school's setting, on or off. An invitation with no "active" field counts as active, the same as at sign-in.
    assert.equal((await assertSucceeds(get(teacher('good'), FLAG('school_on')))).val(), true);
    assert.equal((await assertSucceeds(get(teacher('offschool'), FLAG('school_off')))).val(), false);
    await assertSucceeds(get(teacher('noactive'), FLAG('school_on')));
    // Nothing else about schools: not the name, not the record, not the list, not another school.
    for (const p of ['schools', 'schools/school_on', 'schools/school_on/name', 'schools/school_on/createdAt', 'schools/school_off', 'schools/school_off/syncsToNigri', 'schools/no_such/syncsToNigri', 'teachers', 'teacherInvites', 'teacherInvites/' + key('offschool')]) await assertFails(get(teacher('good'), W + p));
    await assertFails(get(teacher('offschool'), FLAG('school_on')));
    await assertFails(get(teacher('good'), FLAG('school_on').replace('b3-2026', 'other-ws')));
    // Everyone else is refused.
    for (const id of Object.keys(PEOPLE).filter(x => !['good', 'offschool', 'noactive'].includes(x))) for (const s of ['school_on', 'school_off']) await assertFails(get(teacher(id), FLAG(s)));
    for (const db of [env.unauthenticatedContext().database(), as('boy', { b3StudentId: 'fict_boy', b3ClassId: 'alpha', b3StudentRole: 'student' }), as('good', {}), teacher('good', { email_verified: false }), as('stranger', { email: mail('stranger'), email_verified: true, ...GOOGLE }),
      as('stranger', { email: mail('good'), email_verified: true, ...GOOGLE }), as('good', { email: mail('offschool'), email_verified: true, ...GOOGLE }), teacher('exadm')]) await assertFails(get(db, FLAG('school_on')));
    // The right teacher, signed in some other way than Google.
    for (const p of ['password', 'phone', 'anonymous', 'custom', 'github.com', 'microsoft.com', 'apple.com', 'facebook.com', 'emailLink', 'google.com.example', '']) await assertFails(get(teacher('good', { firebase: { sign_in_provider: p } }), FLAG('school_on')));
    await assertFails(get(as('good', { email: mail('good'), email_verified: true }), FLAG('school_on')));
    // No writes, and no way to give himself another school.
    const g = teacher('good');
    for (const [p, v] of [['schools/school_on/syncsToNigri', false], ['schools/school_on/syncsToNigri', null], ['schools/school_on/name', 'X'], ['schools/school_on', null], ['schools/new_one', { name: 'N', syncsToNigri: true }], ['teacherInvites/' + key('good') + '/schoolId', 'school_off'], ['teacherInvites/' + key('good') + '/claimedUid', 'x'], ['teachers/good/inviteId', key('offschool')], ['teachers/good/active', true]]) await assertFails(g.ref(W + p).set(v));
    // The owner and an active admin keep everything they had.
    for (const db of [as('own', { email: ownerEmail, email_verified: true }), as('adm', { email: mail('adm'), email_verified: true })]) {
      await assertSucceeds(get(db, W + 'schools')); await assertSucceeds(get(db, FLAG('school_off')));
      await assertSucceeds(db.ref(FLAG('school_off')).set(false));
    }
    // The page's own check, run against these rules.
    const check = async id => { const r = await Scope.checkNigri({ db: teacher(id), user: { uid: id, email: mail(id), emailVerified: true } }); return [r.allowed, r.reason]; };
    assert.deepEqual(await check('good'), [true, 'ok']); assert.deepEqual(await check('offschool'), [false, 'school-off']);
    for (const id of Object.keys(PEOPLE).filter(x => !['good', 'noactive'].includes(x))) assert.equal((await check(id))[0], false, id);
    // Without the new rule the same teacher is refused: the 28 Dec 2026 report.
    await env.cleanup();
    const before = JSON.parse(text); delete before.rules.b3Games.workspaces.$workspaceId.schools.$schoolId;
    env = await start(JSON.stringify(before));
    await assertFails(get(teacher('good'), FLAG('school_on'))); assert.deepEqual(await check('good'), [false, 'check-failed']);
  } finally { await env.cleanup(); }
});

test('the school rule reads one setting and gives no write', () => {
  for (const f of ['firebase-rules.json', 'firebase-rules.hardened.json', 'staging/database.rules.json']) {
    const s = JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).rules.b3Games.workspaces.$workspaceId.schools;
    assert.deepEqual(Object.keys(s).sort(), ['$schoolId', '.read', '.write']); assert.deepEqual(Object.keys(s.$schoolId), ['syncsToNigri']); assert.deepEqual(Object.keys(s.$schoolId.syncsToNigri), ['.read']);
  }
});
