'use strict';
// Features that work on the live rules and must keep working on the hardened rules.
// Each case is a path a page really reads or writes, tried with the sign-in that page uses.
// Run: B3_RUN_RTDB_EMULATOR_TESTS=1 firebase emulators:exec --config firebase.security-test.json --project demo-b3-security --only database "node --test tests/hardened-rules-feature-gaps-emulator.test.cjs"
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const { get, ref, set } = require('firebase/database');

const projectId = 'demo-b3-feature-gaps';
const rules = fs.readFileSync('firebase-rules.hardened.json', 'utf8');
const emulatorEnabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const emulatorPort = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const testEmulator = emulatorEnabled ? test : test.skip;
const W = 'b3Games/workspaces/b3-2026';
let env;

const ok = p => assert.doesNotReject(p);
const denied = p => assert.rejects(p, /permission[ _]denied/i);
const as = (uid, claims) => env.authenticatedContext(uid, claims).database();
const studentAlpha = () => as('s-one', { b3StudentId: 'synthetic_one', b3ClassId: 'alpha', b3StudentRole: 'student' });
const studentBeta = () => as('s-two', { b3StudentId: 'synthetic_two', b3ClassId: 'beta', b3StudentRole: 'student' });
const teacherAlpha = () => as('teacher_alpha', { email: 'alpha@example.test', email_verified: true });
const teacherBeta = () => as('teacher_beta', { email: 'beta@example.test', email_verified: true });
const owner = () => as('owner', { email: 'simcha5770@gmail.com', email_verified: true });

test.before(async () => {
  if (!emulatorEnabled) return;
  env = await initializeTestEnvironment({ projectId, database: { host: '127.0.0.1', port: emulatorPort, rules } });
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.database();
    const data = {
      'b3Games/students/synthetic_one/profile': { name: 'Synthetic One', active: true },
      'b3Games/students/synthetic_two/profile': { name: 'Synthetic Two', active: true },
      [`${W}/classes/alpha`]: { name: 'Alpha', active: true, members: { synthetic_one: { active: true } }, toolGrants: { 'class-pointer': true, chazara: true } },
      [`${W}/classes/beta`]: { name: 'Beta', active: true, members: { synthetic_two: { active: true } }, toolGrants: { 'class-pointer': true } },
      [`${W}/teachers/teacher_alpha`]: { active: true, classIds: { alpha: true } },
      [`${W}/teachers/teacher_beta`]: { active: true, classIds: { beta: true } },
      [`${W}/teacherStudentIndex/teacher_alpha/synthetic_one`]: true,
      [`${W}/teacherStudentIndex/teacher_beta/synthetic_two`]: true,
      'posukPractice/translationAudio/alpha/Bereishis_1_1': { audio: 'data:audio/webm;base64,AAAA', mime: 'audio/webm', updatedAt: 1 },
    };
    for (const [p, v] of Object.entries(data)) await set(ref(db, p), v);
  });
});
test.after(async () => { if (env) await env.cleanup(); });

testEmulator('Class Pointer folders: the class teacher saves them, the class students read them, nobody else', async () => {
  const folders = { folders: { f1: { name: 'Chumash', order: 1, createdAt: 1700000000000 } }, saveTarget: 'f1' };
  await ok(set(ref(teacherAlpha(), `${W}/classes/alpha/pointerFileFolders`), folders));
  await ok(get(ref(teacherAlpha(), `${W}/classes/alpha/pointerFileFolders`)));
  await ok(get(ref(studentAlpha(), `${W}/classes/alpha/pointerFileFolders`)));
  await denied(set(ref(studentAlpha(), `${W}/classes/alpha/pointerFileFolders`), folders));
  await denied(get(ref(studentBeta(), `${W}/classes/alpha/pointerFileFolders`)));
  await denied(get(ref(teacherBeta(), `${W}/classes/alpha/pointerFileFolders`)));
  await denied(set(ref(teacherBeta(), `${W}/classes/alpha/pointerFileFolders`), folders));
  await denied(get(ref(env.unauthenticatedContext().database(), `${W}/classes/alpha/pointerFileFolders`)));
  await ok(set(ref(owner(), `${W}/classes/alpha/pointerFileFolders`), folders));
});

testEmulator('Posuk Practice teacher translation audio: the class teacher records it, the class students hear it', async () => {
  const audio = { audio: 'data:audio/webm;base64,AAAA', mime: 'audio/webm', updatedAt: 2 };
  await ok(set(ref(teacherAlpha(), 'posukPractice/translationAudio/alpha/Bereishis_1_2'), audio));
  await ok(get(ref(studentAlpha(), 'posukPractice/translationAudio/alpha/Bereishis_1_1')));
  await denied(get(ref(studentBeta(), 'posukPractice/translationAudio/alpha/Bereishis_1_1')));
  await denied(set(ref(studentAlpha(), 'posukPractice/translationAudio/alpha/Bereishis_1_3'), audio));
  await denied(set(ref(teacherBeta(), 'posukPractice/translationAudio/alpha/Bereishis_1_4'), audio));
  await denied(get(ref(env.unauthenticatedContext().database(), 'posukPractice/translationAudio/alpha/Bereishis_1_1')));
});

testEmulator('Halacha: a student saves and reads only their own progress, their teacher reads it', async () => {
  const p = id => `b3Games/students/${id}/halacha/siman1`;
  await ok(set(ref(studentAlpha(), p('synthetic_one')), { done: true }));
  await ok(get(ref(studentAlpha(), p('synthetic_one'))));
  await denied(set(ref(studentAlpha(), p('synthetic_two')), { done: true }));
  await denied(get(ref(studentAlpha(), p('synthetic_two'))));
  await ok(get(ref(teacherAlpha(), p('synthetic_one'))));
  await denied(get(ref(teacherAlpha(), p('synthetic_two'))));
});

testEmulator('Gematria: a student saves and reads only their own progress, their class teacher reads it', async () => {
  const p = id => `${W}/classes/alpha/resources/gematria/progress/${id}`;
  await ok(set(ref(studentAlpha(), p('synthetic_one')), { stars: 3 }));
  await ok(get(ref(studentAlpha(), p('synthetic_one'))));
  await denied(set(ref(studentAlpha(), p('synthetic_two')), { stars: 3 }));
  await denied(get(ref(studentAlpha(), p('synthetic_two'))));
  await denied(get(ref(studentBeta(), p('synthetic_one'))));
  await ok(get(ref(teacherAlpha(), p('synthetic_one'))));
  await denied(get(ref(teacherBeta(), p('synthetic_one'))));
});

testEmulator('Owner and admin screens that list a whole collection still work; teachers and students cannot list them', async () => {
  const admin = as('admin_one', { email: 'admin@example.test', email_verified: true });
  await env.withSecurityRulesDisabled(async ctx => { await set(ref(ctx.database(), 'b3Games/admins/admin_one'), { active: true }); });
  const lists = [
    `${W}/classes`, `${W}/teachers`, 'b3Games/students', 'posukPractice/attempts', 'posukPractice/allowedStudents',
    'posukPractice/shorashimLearning/recordingEvents', 'classGallery/posts',
  ];
  for (const path of lists) {
    await ok(get(ref(owner(), path)));
    await ok(get(ref(admin, path)));
    await denied(get(ref(teacherAlpha(), path)));
    await denied(get(ref(studentAlpha(), path)));
    await denied(get(ref(env.unauthenticatedContext().database(), path)));
  }
});

testEmulator('Class Dashboard private settings are owner only', async () => {
  const data = { note: 'synthetic' };
  await ok(set(ref(owner(), 'studentRewards/privateClassDashboard'), data));
  await ok(get(ref(owner(), 'studentRewards/privateClassDashboard')));
  await denied(get(ref(teacherAlpha(), 'studentRewards/privateClassDashboard')));
  await denied(set(ref(teacherAlpha(), 'studentRewards/privateClassDashboard'), data));
  await denied(get(ref(studentAlpha(), 'studentRewards/privateClassDashboard')));
});

// PRODUCTION-SHAPED DATA. Production profiles have no classId and 98 students are in several classes, so the hardened
// rules test one key the backend keeps up to date: teacherStudentIndex/<teacherUid>/<studentId>.
// These cases build data the way production has it, run the real index code (backend/functions/teacher-student-index-core.cjs)
// against the emulator the way the database triggers do, and then check what each teacher can and cannot read.
const index = require('../backend/functions/teacher-student-index-core.cjs');
const adminStore = db => ({
  get: async p => (await get(ref(db, p))).val(),
  update: async u => { for (const [p, v] of Object.entries(u)) await set(ref(db, p), v); },
});
const asAdmin = fn => env.withSecurityRulesDisabled(ctx => fn(adminStore(ctx.database()), ctx.database()));
const teacherRead = (t, id) => [
  `b3Games/students/${id}/profile`, `posukPractice/attempts/${id}`, `b3Games/students/${id}/halacha/siman1`,
  `posukPractice/chazara/students/${id}`, `rashiLetters/progress/${id}`,
].map(p => get(ref(t, p)));
const allOk = ps => Promise.all(ps.map(ok));
const allDenied = ps => Promise.all(ps.map(denied));

testEmulator('PRODUCTION-SHAPED DATA: a class teacher reads their student records when the profile has no classId', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.database();
    await set(ref(db, 'b3Games/students/prod_shaped/profile'), { id: 'prod_shaped', name: 'Synthetic', active: true });
    await set(ref(db, 'b3Games/students/prod_shaped/memberships/b3-2026_alpha'), { classId: 'alpha', workspaceId: 'b3-2026', active: true });
    await set(ref(db, `${W}/classes/alpha/members/prod_shaped`), { active: true, name: 'Synthetic', studentId: 'prod_shaped' });
    await set(ref(db, 'posukPractice/attempts/prod_shaped/a1'), { score: 1 });
  });
  // Before the index exists the teacher is refused (this is what production would do without the backfill).
  await allDenied(teacherRead(teacherAlpha(), 'prod_shaped'));
  await asAdmin(store => index.reconcileTeacher(store, 'teacher_alpha'));
  await allOk(teacherRead(teacherAlpha(), 'prod_shaped'));
  await allDenied(teacherRead(teacherBeta(), 'prod_shaped'));
  await allDenied(teacherRead(studentBeta(), 'prod_shaped'));
});

testEmulator('Index: a student in two classes is visible to both teachers, and leaving one class only cuts that teacher off', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.database();
    await set(ref(db, 'b3Games/students/multi/profile'), { id: 'multi', name: 'Synthetic Multi', active: true });
    await set(ref(db, `${W}/classes/alpha/members/multi`), { active: true, studentId: 'multi' });
    await set(ref(db, `${W}/classes/beta/members/multi`), { active: true, studentId: 'multi' });
    await set(ref(db, 'posukPractice/attempts/multi/a1'), { score: 1 });
  });
  await asAdmin(async store => { await index.reconcileStudent(store, 'alpha', 'multi'); await index.reconcileStudent(store, 'beta', 'multi'); });
  await allOk(teacherRead(teacherAlpha(), 'multi'));
  await allOk(teacherRead(teacherBeta(), 'multi'));
  // Removed from alpha (the roster tools set the member inactive or delete it). Beta keeps access, alpha loses it.
  await asAdmin(async (store, db) => { await set(ref(db, `${W}/classes/alpha/members/multi/active`), false); await index.reconcileStudent(store, 'alpha', 'multi'); });
  await allDenied(teacherRead(teacherAlpha(), 'multi'));
  await allOk(teacherRead(teacherBeta(), 'multi'));
  await asAdmin(async (store, db) => { await set(ref(db, `${W}/classes/beta/members/multi`), null); await index.reconcileStudent(store, 'beta', 'multi'); });
  await allDenied(teacherRead(teacherBeta(), 'multi'));
});

testEmulator('Index: a teacher with a second class sees both; a class taken away, a revoked or a deleted teacher sees nothing', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.database();
    await set(ref(db, 'b3Games/students/only_beta/profile'), { id: 'only_beta', name: 'Synthetic Beta', active: true });
    await set(ref(db, `${W}/classes/beta/members/only_beta`), { active: true, studentId: 'only_beta' });
    await set(ref(db, 'posukPractice/attempts/only_beta/a1'), { score: 1 });
    await set(ref(db, `${W}/teachers/teacher_both`), { active: true, classIds: { alpha: true, beta: true } });
  });
  const both = () => as('teacher_both', { email: 'both@example.test', email_verified: true });
  await asAdmin(store => index.reconcileTeacher(store, 'teacher_both'));
  await allOk(teacherRead(both(), 'only_beta'));
  await allDenied(teacherRead(teacherAlpha(), 'only_beta'));
  // Class taken away: the trigger recomputes the row.
  await asAdmin(async (store, db) => { await set(ref(db, `${W}/teachers/teacher_both/classIds/beta`), null); await index.reconcileTeacher(store, 'teacher_both'); });
  await allDenied(teacherRead(both(), 'only_beta'));
  // Revoked: the rules also check active, so access ends at once, before the index catches up; then the row is cleared.
  await asAdmin(async (store, db) => { await set(ref(db, `${W}/teachers/teacher_both/classIds/beta`), true); await index.reconcileTeacher(store, 'teacher_both'); });
  await allOk(teacherRead(both(), 'only_beta'));
  await asAdmin(async (_s, db) => { await set(ref(db, `${W}/teachers/teacher_both/active`), false); });
  await allDenied(teacherRead(both(), 'only_beta'));
  await asAdmin(store => index.reconcileTeacher(store, 'teacher_both'));
  await asAdmin(async store => assert.equal(await store.get(`${W}/teacherStudentIndex/teacher_both`), null));
  // A teacher record deleted outright (Owner Admin "remove teacher") also clears the row.
  await asAdmin(async (store, db) => {
    await set(ref(db, `${W}/teachers/teacher_gone`), { active: true, classIds: { beta: true } });
    await index.reconcileTeacher(store, 'teacher_gone');
    assert.equal(await store.get(`${W}/teacherStudentIndex/teacher_gone/only_beta`), true);
    await set(ref(db, `${W}/teachers/teacher_gone`), null);
    await index.reconcileTeacher(store, 'teacher_gone');
    assert.equal(await store.get(`${W}/teacherStudentIndex/teacher_gone`), null);
  });
});

testEmulator('Index node: teachers read only their own row; nobody but the backend writes it; owner and admin can read it', async () => {
  const idx = u => `${W}/teacherStudentIndex/${u}`;
  await ok(get(ref(teacherAlpha(), idx('teacher_alpha'))));
  await denied(get(ref(teacherAlpha(), idx('teacher_beta'))));
  await denied(get(ref(teacherAlpha(), `${W}/teacherStudentIndex`)));
  await denied(get(ref(studentAlpha(), idx('teacher_alpha'))));
  await denied(get(ref(env.unauthenticatedContext().database(), idx('teacher_alpha'))));
  await ok(get(ref(owner(), idx('teacher_alpha'))));
  for (const who of [teacherAlpha(), studentAlpha(), owner(), as('admin_one', { email: 'admin@example.test', email_verified: true })]) {
    await denied(set(ref(who, idx('teacher_alpha') + '/synthetic_two'), true));
    await denied(set(ref(who, idx('teacher_alpha')), null));
  }
});

testEmulator('Weekly Quiz class pointer: the class teacher sets it, the class students read it, other classes cannot', async () => {
  const p = c => `b3Quiz/settings/activeLaunchByClass/${c}`;
  await ok(set(ref(teacherAlpha(), p('alpha')), 'launch_1'));
  await ok(get(ref(teacherAlpha(), p('alpha'))));
  await ok(get(ref(studentAlpha(), p('alpha'))));
  await denied(set(ref(studentAlpha(), p('alpha')), 'forged'));
  await denied(get(ref(studentBeta(), p('alpha'))));
  await denied(get(ref(teacherBeta(), p('alpha'))));
  await denied(set(ref(teacherBeta(), p('alpha')), 'forged'));
  await denied(get(ref(env.unauthenticatedContext().database(), p('alpha'))));
  await ok(set(ref(owner(), p('alpha')), 'launch_2'));
});

// Found by the page sweep on 2026-12-02: these worked on the live rules and broke under the hardened ones.
testEmulator('Weekly Quiz assignments ("Give quiz"): the class teacher and owner save them, the boy reads only his own, nobody else', async () => {
  const p = id => `b3Quiz/classes/alpha/settings/studentAssignments/${id}`;
  const row = { launchId: 'launch1', assignedAt: 1700000000000 };
  await ok(set(ref(teacherAlpha(), p('synthetic_one')), row));
  await ok(get(ref(teacherAlpha(), 'b3Quiz/classes/alpha/settings/studentAssignments')));
  await ok(get(ref(studentAlpha(), p('synthetic_one'))));
  await denied(get(ref(studentAlpha(), p('synthetic_two'))));
  await denied(set(ref(studentAlpha(), p('synthetic_one')), row));
  await denied(get(ref(studentBeta(), p('synthetic_one'))));
  await denied(set(ref(teacherBeta(), p('synthetic_one')), row));
  await denied(get(ref(teacherBeta(), p('synthetic_one'))));
  await denied(get(ref(env.unauthenticatedContext().database(), p('synthetic_one'))));
  await ok(set(ref(owner(), p('synthetic_two')), row));
  await ok(get(ref(owner(), 'b3Quiz/classes/alpha/settings/studentAssignments')));
});

testEmulator('Weekly Quiz results: the class teacher, an admin and the owner read the class responses; boys and other classes cannot', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    await set(ref(ctx.database(), 'b3Quiz/classes/alpha/responses/launch1/synthetic_one'), { score: 3 });
    await set(ref(ctx.database(), 'b3Games/admins/admin_one'), { active: true });
  });
  const p = 'b3Quiz/classes/alpha/responses';
  await ok(get(ref(teacherAlpha(), p)));
  await ok(get(ref(owner(), p)));
  await ok(get(ref(as('admin_one', { email: 'admin@example.test', email_verified: true }), p)));
  await denied(get(ref(studentAlpha(), p)));
  await denied(get(ref(teacherBeta(), p)));
  await denied(get(ref(env.unauthenticatedContext().database(), p)));
});

testEmulator('Owner Admin: the owner and admins read and write the workspace schools list and student directory; teachers and boys cannot', async () => {
  const admin = as('admin_one', { email: 'admin@example.test', email_verified: true });
  await env.withSecurityRulesDisabled(async ctx => { await set(ref(ctx.database(), 'b3Games/admins/admin_one'), { active: true }); });
  for (const node of ['schools', 'students']) {
    const p = `${W}/${node}`;
    await ok(set(ref(owner(), `${p}/x1`), { name: 'X' }));
    await ok(get(ref(owner(), p)));
    await ok(get(ref(admin, p)));
    await denied(get(ref(teacherAlpha(), p)));
    await denied(get(ref(studentAlpha(), p)));
    await denied(set(ref(teacherAlpha(), `${p}/x2`), { name: 'Y' }));
    await denied(get(ref(env.unauthenticatedContext().database(), p)));
  }
});
