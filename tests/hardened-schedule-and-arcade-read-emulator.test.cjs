'use strict';
// Hardened rules (PR #1133): (1) class schedules from #1282; (2) a boy reads his OWN class's arcade record (lock, item access,
// game time, schedule) without the class having the multiplayer-center grant. Rooms and everything else stay behind the grant.
// Run: B3_RUN_RTDB_EMULATOR_TESTS=1 firebase emulators:exec --config <emu.json> --project demo-b3-security --only database "node --test tests/hardened-schedule-and-arcade-read-emulator.test.cjs"
const test = require('node:test');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const { get, ref, set } = require('firebase/database');
const emulatorEnabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const testEmulator = emulatorEnabled ? test : test.skip;
const port = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const W = 'b3Games/workspaces/b3-2026';
const M = 'multiplayerCenter/workspaces/b3-2026/classes';
let env;
const ok = p => assert.doesNotReject(p);
const denied = p => assert.rejects(p, /permission[ _]denied/i);
const as = (uid, claims) => env.authenticatedContext(uid, claims).database();
const boyA = () => as('s_a', { b3StudentId: 'boy_a', b3ClassId: 'alpha', b3StudentRole: 'student' });
const boyB = () => as('s_b', { b3StudentId: 'boy_b', b3ClassId: 'beta', b3StudentRole: 'student' });
const tAlpha = () => as('teacher_alpha', { email: 'alpha@example.test', email_verified: true });
const tBeta = () => as('teacher_beta', { email: 'beta@example.test', email_verified: true });
const owner = () => as('owner', { email: 'simcha5770@gmail.com', email_verified: true });
const sched = { enabled: true, days: { mon: { a: { start: '09:00', end: '10:30' } }, fri: { b: { start: '08:00', end: '09:00' } } } };

test.before(async () => {
  if (!emulatorEnabled) return;
  env = await initializeTestEnvironment({ projectId: 'demo-b3-sched', database: { host: '127.0.0.1', port, rules: fs.readFileSync('firebase-rules.hardened.json', 'utf8') } });
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.database();
    const data = {
      [`${W}/classes/alpha`]: { name: 'Alpha', active: true, toolGrants: { 'class-pointer': true }, teacherIds: { teacher_alpha: true, owner: true }, members: { boy_a: { active: true } } },   // NO multiplayer-center grant
      [`${W}/classes/beta`]: { name: 'Beta', active: true, toolGrants: { 'class-pointer': true }, teacherIds: { teacher_beta: true }, members: { boy_b: { active: true } } },
      [`${W}/teachers/teacher_alpha`]: { active: true, role: 'teacher', classIds: { alpha: true } },
      [`${W}/teachers/teacher_beta`]: { active: true, role: 'teacher', classIds: { beta: true } },
      [`${W}/teachers/owner`]: { active: true, role: 'owner' },
      'b3Games/admins/owner': { active: true },
      [`${M}/alpha/gamesLocked`]: true,
      [`${M}/alpha/itemAccess/defaultOn/chess`]: true,
      [`${M}/alpha/gameTime/2026-12-09`]: { x: 1 },
      [`${M}/alpha/schedule`]: sched,
      [`${M}/alpha/rooms/r1`]: { host: 'boy_a' },
      [`${M}/beta/gamesLocked`]: false,
    };
    for (const [p, v] of Object.entries(data)) await set(ref(db, p), v);
  });
});
test.after(async () => { if (env) await env.cleanup(); });

testEmulator('a boy reads his own class\'s arcade record without the multiplayer-center grant, not another class\'s, and not the rooms', async () => {
  for (const k of ['gamesLocked', 'itemAccess', 'gameTime', 'schedule']) await ok(get(ref(boyA(), `${M}/alpha/${k}`)));
  assert.equal((await get(ref(boyA(), `${M}/alpha/schedule/enabled`))).val(), true);
  for (const k of ['gamesLocked', 'itemAccess', 'gameTime', 'schedule']) await denied(get(ref(boyB(), `${M}/alpha/${k}`)));
  await denied(get(ref(boyA(), `${M}/beta/gamesLocked`)));
  await denied(get(ref(boyA(), `${M}/alpha/rooms`)));        // play data still needs the grant
  await denied(get(ref(boyA(), `${M}/alpha`)));              // whole class record still needs the grant
  await denied(get(ref(as('anon', {}), `${M}/alpha/schedule`)));
  await denied(set(ref(boyA(), `${M}/alpha/gamesLocked`), false)); // reading never gives writing
  await denied(set(ref(boyA(), `${M}/alpha/schedule`), sched));
});

testEmulator('class schedule (#1282): the class\'s own teacher and the owner write it; another teacher, a boy and the public cannot; bad shapes are refused', async () => {
  await ok(set(ref(tAlpha(), `${M}/alpha/schedule`), sched));
  await ok(set(ref(owner(), `${M}/alpha/schedule`), sched));
  await ok(set(ref(tAlpha(), `${M}/alpha/schedule`), null));
  await denied(set(ref(tBeta(), `${M}/alpha/schedule`), sched));
  await denied(set(ref(boyA(), `${M}/alpha/schedule`), sched));
  await denied(set(ref(as('anon', {}), `${M}/alpha/schedule`), sched));
  await denied(set(ref(tAlpha(), `${M}/alpha/schedule`), { enabled: true, days: { mon: { a: { start: '25:00', end: '10:00' } } } }));
  await denied(set(ref(tAlpha(), `${M}/alpha/schedule`), { enabled: true, days: { xyz: { a: { start: '09:00', end: '10:00' } } } }));
  // Up to six class times a day (a to f, 17 Dec 2026); a seventh slot is refused.
  await ok(set(ref(tAlpha(), `${M}/alpha/schedule`), { enabled: true, days: { mon: { a: { start: '08:00', end: '08:40' }, b: { start: '09:00', end: '09:40' }, c: { start: '10:00', end: '10:40' }, d: { start: '11:00', end: '11:40' }, e: { start: '12:00', end: '12:40' }, f: { start: '13:00', end: '13:40' } } } }));
  await denied(set(ref(tAlpha(), `${M}/alpha/schedule`), { enabled: true, days: { mon: { g: { start: '09:00', end: '10:00' } } } }));
  await denied(set(ref(tAlpha(), `${M}/alpha/schedule`), { enabled: 'yes' }));
  await denied(set(ref(tAlpha(), `${M}/alpha/schedule`), { enabled: true, extra: 1 }));
});

testEmulator('Class Pointer lessons: a teacher stamps his own uid; the owner can write a lesson for another teacher (as live allows); another teacher cannot', async () => {
  const row = uid => ({ roomId: 'room1', teacherUid: uid, createdAt: 1 });
  const P = `${W}/classes/alpha/classPointerSessions/room1`;
  await ok(set(ref(tAlpha(), P), row('teacher_alpha')));
  await ok(set(ref(owner(), P), row('teacher_alpha')));      // owner plants/edits a lesson that carries another teacher's uid
  await ok(set(ref(owner(), P), row('someone_else')));
  await denied(set(ref(tAlpha(), P), row('a_third_uid')));  // a teacher cannot claim a lesson for another uid
  await denied(set(ref(tBeta(), P), row('teacher_beta')));    // not his class
});
