'use strict';
// Regression tests for the REBUILT hardened rules (PR #1133, rebuilt 2026-12-08 on top of the live rules downloaded that day).
// They stop a later session from (a) dropping a rule that is live today, (b) taking owner/admin access away, or
// (c) opening something to the public again. Static checks always run; the emulator checks need:
// B3_RUN_RTDB_EMULATOR_TESTS=1 firebase emulators:exec --config firebase.security-test.json --project demo-b3-security --only database "node --test tests/hardened-rules-live-parity-emulator.test.cjs"
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { parse } = require('../scripts/rules-additive-check.cjs');

const rulesText = fs.readFileSync('firebase-rules.hardened.json', 'utf8');
const rules = parse(rulesText).rules;
const get_ = (tree, p) => p.split('/').reduce((a, k) => a && a[k], tree);

// ---------- static: nothing live today may be missing (this was the #1133 problem: it was built on an old copy) ----------
const MUST_EXIST = [
  'b3UsageLog/$workspaceId/$classId/$eventId',            // usage log (+ #1253 lesson end)
  'b3Games/workspaces/$workspaceId/teacherHomeLayout/$uid',  // #1276
  'shorashimPath/$workspaceId/$classId/students/$studentId/skips/$style', // #1227 skips
  'studentRewards/meta',                                   // Student Rewards meta node
  'studentRewards/classRewardContributionsByStudent', 'studentRewards/refundRequests', 'studentRewards/pointRequests',
  'multiplayerCenter/workspaces/$workspaceId/classes/$classId/gamesLocked',
  'multiplayerCenter/workspaces/$workspaceId/classes/$classId/strategyRooms',
  'multiplayerCenter/workspaces/$workspaceId/classes/$classId/itemAccess',   // #1255
  'multiplayerCenter/workspaces/$workspaceId/classes/$classId/gameTime',     // #1255
  'multiplayerCenter/workspaces/$workspaceId/gameGroups', 'multiplayerCenter/workspaces/$workspaceId/schoolDefaults', // #1255
  'classActivityProgress/$workspaceId/$classId/$activityId/$studentId',      // #1266
  'shorashimPath', 'shorashimPictures',                                      // #1227
  'teacherAddons', 'shorashimLibraries', 'shorashimSharedLists', 'classGalleryStars', 'b3Quiz', 'b3Private',
  'b3Games/workspaces/$workspaceId/classes/$classId/locks', 'b3Games/workspaces/$workspaceId/daveningLive',
  'b3Games/workspaces/$workspaceId/classes/$classId/classPointerSessions',
  'posukPractice/translationAudio', 'posukPractice/submissions', 'posukPractice/reviews',
];
test('hardened rules still contain every node that is live today and every open PR node', () => {
  for (const p of MUST_EXIST) assert.ok(get_(rules, p) !== undefined, 'missing from the hardened rules: /' + p);
});
test('the root is closed, and the only public grants left are the two the sign-in pages need', () => {
  assert.equal(rules['.read'], false);
  assert.equal(rules['.write'], false);
  const open = [];
  (function walk(n, p) {
    for (const [k, v] of Object.entries(n)) {
      if ((k === '.read' || k === '.write') && (v === true || (typeof v === 'string' && !/auth/.test(v)))) open.push(p + '/' + k);
      else if (v && typeof v === 'object') walk(v, p + '/' + k);
    }
  })(rules, '');
  // The two shorashimLearning studentSiteOpen flags are public on live now (they are carried from live: a single open/closed switch, nothing private).
  assert.deepEqual(open.sort(), ['/b3Games/siteSettings/.read', '/posukPractice/shorashimLearning/classes/$classId/settings/studentSiteOpen/.read', '/posukPractice/shorashimLearning/settings/studentSiteOpen/.read', '/studentRewards/settings/studentWebsiteEnabled/.read']);
});

// ---------- emulator ----------
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const { get, ref, set, remove } = require('firebase/database');
const emulatorEnabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const emulatorPort = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const testEmulator = emulatorEnabled ? test : test.skip;
const W = 'b3Games/workspaces/b3-2026';
const MC = 'multiplayerCenter/workspaces/b3-2026';
let env;
const ok = p => assert.doesNotReject(p);
const denied = p => assert.rejects(p, /permission[ _]denied/i);
const as = (uid, claims) => env.authenticatedContext(uid, claims).database();
const studentAlpha = () => as('s-one', { b3StudentId: 'synthetic_one', b3ClassId: 'alpha', b3StudentRole: 'student' });
const studentBeta = () => as('s-two', { b3StudentId: 'synthetic_two', b3ClassId: 'beta', b3StudentRole: 'student' });
const teacherAlpha = () => as('teacher_alpha', { email: 'alpha@example.test', email_verified: true });
const teacherBeta = () => as('teacher_beta', { email: 'beta@example.test', email_verified: true });
const teacherEt = () => as('teacher_et', { email: 'et@example.test', email_verified: true });
const owner = () => as('owner', { email: 'simcha5770@gmail.com', email_verified: true });
const admin = () => as('admin_one', { email: 'admin@example.test', email_verified: true });
const anon = () => env.unauthenticatedContext().database();

test.before(async () => {
  if (!emulatorEnabled) return;
  env = await initializeTestEnvironment({ projectId: 'demo-b3-live-parity', database: { host: '127.0.0.1', port: emulatorPort, rules: rulesText } });
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.database();
    const data = {
      'b3Games/admins/admin_one': { active: true },
      'b3Games/students/synthetic_one/profile': { name: 'Synthetic One', active: true },
      'b3Games/students/synthetic_two/profile': { name: 'Synthetic Two', active: true },
      [`${W}/classes/alpha`]: { name: 'Alpha', active: true, teacherIds: { teacher_alpha: true }, members: { synthetic_one: { active: true } }, toolGrants: { 'multiplayer-center': true } },
      [`${W}/classes/beta`]: { name: 'Beta', active: true, teacherIds: { teacher_beta: true }, members: { synthetic_two: { active: true } }, toolGrants: { 'multiplayer-center': true } },
      [`${W}/teachers/teacher_alpha`]: { active: true, role: 'teacher', classIds: { alpha: true } },
      [`${W}/teachers/teacher_beta`]: { active: true, role: 'teacher', classIds: { beta: true } },
      [`${W}/teachers/teacher_et`]: { active: true, role: 'teacher', classIds: { et: true } },
      [`${W}/teacherStudentIndex/teacher_alpha/synthetic_one`]: true,
      [`${W}/teacherStudentIndex/teacher_beta/synthetic_two`]: true,
      'posukPractice/attempts/synthetic_one/a1': { at: 1 },
      'posukPractice/attempts/synthetic_two/a1': { at: 1 },
      'posukPractice/students/synthetic_one': { name: 'Synthetic One' },
      'posukPractice/students/synthetic_two': { name: 'Synthetic Two' },
      'studentRewards/meta/version': 3,
    };
    for (const [p, v] of Object.entries(data)) await set(ref(db, p), v);
  });
});
test.after(async () => { if (env) await env.cleanup(); });

testEmulator('anonymous visitors cannot read anything private', async () => {
  for (const p of ['b3Games/students', 'b3Games/students/synthetic_one', 'b3Games/workspaces', W, `${W}/classes/alpha`, 'b3Games/teachers', 'b3Games/admins',
    'posukPractice', 'posukPractice/attempts/synthetic_one', 'posukPractice/students', 'rashiLetters', 'rashiLetters/progress', 'classGallery', 'studentRewards',
    'studentRewards/students/synthetic_one', 'studentRewards/meta', MC, `${MC}/classes/alpha`, 'b3UsageLog', 'questionSets', 'tentTrailTrivia', 'b3Quiz',
    'b3Private', 'teacherAddons', 'shorashimPath', 'classActivityProgress', 'shorashimLibraries']) {
    await denied(get(ref(anon(), p)));
  }
  await ok(get(ref(anon(), 'b3Games/siteSettings')));   // the sign-in pages read this one on purpose
});

testEmulator('owner and admins keep their live write access (students, teachers, workspace, settings, Student Rewards, Posuk, Rashi)', async () => {
  for (const who of [owner(), admin()]) {
    await ok(set(ref(who, 'b3Games/students/synthetic_one/memberships/m1'), { classId: 'alpha' }));
    await ok(set(ref(who, 'b3Games/students/synthetic_one/profile/note'), 'x'));
    await ok(set(ref(who, `${W}/teachers/teacher_alpha/classIds/beta`), true));
    await ok(set(ref(who, `${W}/teachers/teacher_alpha/classIds/beta`), null));
    await ok(set(ref(who, `${W}/teacherInvites/inv1`), { email: 'x@example.test' }));
    await ok(set(ref(who, `${W}/schools/s1`), { name: 'S' }));
    await ok(set(ref(who, `${W}/daveningLive/alpha/synthetic_one`), null));
    await ok(set(ref(who, 'b3Games/teachers/t1'), { name: 'T' }));
    await ok(set(ref(who, 'b3Games/siteSettings/games/chess'), true));
    await ok(set(ref(who, 'studentRewards/students/synthetic_one/rewardBalance'), 5));
    await ok(set(ref(who, 'studentRewards/pointAdjustments/k1'), { amount: 1 }));
    await ok(set(ref(who, 'studentRewards/meta/version'), 4));
    await ok(set(ref(who, 'studentRewards/dailyAttendance/synthetic_one/d1'), { present: true }));
    await ok(set(ref(who, 'posukPractice/settings/practiceLimit'), { startSefer: 'Bereishis' }));
    await ok(get(ref(who, 'posukPractice/submissions')));
    await ok(get(ref(who, 'posukPractice/reviews')));
    await ok(set(ref(who, 'rashiLetters/settings/accessLocked'), false));
    await ok(get(ref(who, 'b3Games/workspaces')));
    await ok(get(ref(who, 'b3Games/students')));
  }
  await ok(set(ref(owner(), 'b3Games/admins/admin_two'), { active: true }));       // only the owner makes admins
  await denied(set(ref(admin(), 'b3Games/admins/admin_three'), { active: true }));
  await denied(set(ref(owner(), 'studentRewards/privateAuth/x'), 1));              // server only, as before
  await denied(set(ref(owner(), `${W}/teacherStudentIndex/teacher_alpha/synthetic_two`), true)); // backend only, as before
  await denied(set(ref(admin(), `${W}/teacherStudentIndex/teacher_alpha/synthetic_two`), true));
});

testEmulator('a teacher writes only his own class and his own students; other classes and boys cannot', async () => {
  // reads
  await ok(get(ref(teacherAlpha(), 'b3Games/students/synthetic_one')));
  await denied(get(ref(teacherAlpha(), 'b3Games/students/synthetic_two')));
  await denied(get(ref(teacherBeta(), 'b3Games/students/synthetic_one')));
  await ok(get(ref(studentAlpha(), 'b3Games/students/synthetic_one')));            // a boy reads his own whole record (live allowed it)
  await denied(get(ref(studentAlpha(), 'b3Games/students/synthetic_two')));
  // Posuk Practice teacher page: Reset progress / Remove student
  await ok(remove(ref(teacherAlpha(), 'posukPractice/attempts/synthetic_one')));
  await denied(remove(ref(teacherAlpha(), 'posukPractice/attempts/synthetic_two')));
  await denied(remove(ref(teacherBeta(), 'posukPractice/attempts/synthetic_one')));
  await ok(remove(ref(teacherAlpha(), 'posukPractice/students/synthetic_one')));
  await denied(remove(ref(teacherAlpha(), 'posukPractice/students/synthetic_two')));
  await denied(remove(ref(studentBeta(), 'posukPractice/students/synthetic_one')));
  // Shorashim (live tool): the class teacher may rewrite his own boys' cards, nobody else's
  await ok(set(ref(teacherAlpha(), 'posukPractice/shorashimLearning/classes/alpha/students/synthetic_one/cards'), { a: 1 }));
  await denied(set(ref(teacherBeta(), 'posukPractice/shorashimLearning/classes/alpha/students/synthetic_one/cards'), { a: 1 }));
  await ok(set(ref(teacherAlpha(), 'posukPractice/shorashimLearning/students/synthetic_one/cards'), { a: 1 }));
  await denied(set(ref(teacherAlpha(), 'posukPractice/shorashimLearning/students/synthetic_two/cards'), { a: 1 }));
  // the Posuk default limit belongs to the ET/WT teachers (and owner/admin) only
  await ok(set(ref(teacherEt(), 'posukPractice/settings/practiceLimit'), { startSefer: 'Bereishis' }));
  await denied(set(ref(teacherAlpha(), 'posukPractice/settings/practiceLimit'), { startSefer: 'Bereishis' }));
  await denied(set(ref(studentAlpha(), 'posukPractice/settings/practiceLimit'), { startSefer: 'Bereishis' }));
  // Rashi: the close-practice switch is the owner's
  await denied(set(ref(teacherAlpha(), 'rashiLetters/settings/accessLocked'), true));
});

testEmulator('Student Rewards: teachers, boys and the public cannot write the rewards data directly (owner/admin and the server can)', async () => {
  for (const who of [teacherAlpha(), studentAlpha(), anon()]) {
    await denied(set(ref(who, 'studentRewards/students/synthetic_one/rewardBalance'), 999));
    await denied(set(ref(who, 'studentRewards/pointAdjustments/k2'), { amount: 99 }));
    await denied(set(ref(who, 'studentRewards/meta/version'), 9));
  }
});

testEmulator('Multiplayer Center: the class teacher, the class boys, owner and admin; nobody from another class', async () => {
  const rooms = `${MC}/classes/alpha`;
  await ok(get(ref(teacherAlpha(), rooms)));
  await ok(get(ref(studentAlpha(), rooms)));
  await denied(get(ref(teacherBeta(), rooms)));
  await denied(get(ref(studentBeta(), rooms)));
  await denied(get(ref(anon(), rooms)));
  await ok(set(ref(teacherAlpha(), `${rooms}/gamesLocked`), true));         // the teacher's game lock switch (live behaviour)
  await denied(set(ref(teacherBeta(), `${rooms}/gamesLocked`), true));
  await denied(set(ref(studentAlpha(), `${rooms}/gamesLocked`), true));
  await ok(set(ref(studentAlpha(), `${rooms}/rooms/r1`), { host: 'synthetic_one', gameKey: 'word-race', createdAt: 1 }));
  await denied(set(ref(studentBeta(), `${rooms}/rooms/r2`), { host: 'synthetic_two', gameKey: 'word-race', createdAt: 1 }));
});
