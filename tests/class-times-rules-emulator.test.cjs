'use strict';
// Class times (multiplayerCenter/workspaces/<w>/classes/<c>/schedule): who may read and save them, against the real rules in the emulator.
// Run: B3_RUN_RTDB_EMULATOR_TESTS=1 firebase emulators:exec --config firebase.security-test.json --project demo-ftt-security --only database "node --test tests/class-times-rules-emulator.test.cjs"
const test = require('node:test');
const fs = require('node:fs');
const enabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const port = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const W = 'b3Games/workspaces/b3-2026', M = 'multiplayerCenter/workspaces/b3-2026/classes';
const times = { enabled: false, days: { mon: { a: { start: '09:00', end: '12:00' } } } };
const at = (c) => `${M}/${c}/schedule`;

for (const file of ['firebase-rules.json', 'firebase-rules.hardened.json']) {
  (enabled ? test : test.skip)(`class times rules: ${file}`, async (t) => {
    const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
    const { get, ref, set } = require('firebase/database');
    const env = await initializeTestEnvironment({ projectId: 'demo-b3-class-times', database: { host: '127.0.0.1', port, rules: fs.readFileSync(file, 'utf8') } });
    try {
      await env.clearDatabase();
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.database(), on = { active: true };
        const data = {
          // No Arcade (multiplayer-center) anywhere: class times must not depend on it.
          [`${W}/classes/am`]: { name: 'Am', active: true, teacherIds: { t_am: true }, members: { both: on, left: { active: false }, dropped: on } },
          [`${W}/classes/pm`]: { name: 'Pm', active: true, teacherIds: { t_pm: true }, members: { both: on, pmonly: on, left: on, dropped: on } },
          [`${W}/classes/old`]: { name: 'Old', active: false, teacherIds: { t_am: true }, members: { both: on } },
          [`${W}/teachers/t_am`]: { active: true, role: 'teacher', classIds: { am: true } },
          [`${W}/teachers/t_pm`]: { active: true, role: 'teacher', classIds: { pm: true } },
          [`${W}/teachers/t_off`]: { active: false, role: 'teacher', classIds: { am: true } },
          'b3Games/admins/boss': { active: true }, 'b3Games/admins/exboss': { active: false },
          'b3Games/students/both/memberships': { 'b3-2026_am': on, 'b3-2026_pm': on, 'b3-2026_old': on },
          'b3Games/students/pmonly/memberships': { 'b3-2026_pm': on },
          'b3Games/students/left/memberships': { 'b3-2026_am': on, 'b3-2026_pm': on },
          'b3Games/students/dropped/memberships': { 'b3-2026_am': { active: false }, 'b3-2026_pm': on },
          [at('am')]: times, [at('pm')]: times, [at('old')]: times,
          [`${M}/am/itemAccess/defaultOn/chess`]: true, [`${M}/am/gamesLocked`]: true,
        };
        for (const [p, v] of Object.entries(data)) await set(ref(db, p), v);
      });
      const as = (uid, claims) => env.authenticatedContext(uid, claims || {}).database();
      const boy = (id, cls = 'pm') => as('u_' + id, { b3StudentId: id, b3ClassId: cls, b3StudentRole: 'student' });
      const visitor = env.unauthenticatedContext().database();

      await t.test('a boy signed in to one class reads the times of his other class too', async () => {
        await assertSucceeds(get(ref(boy('both'), at('am'))));
        await assertSucceeds(get(ref(boy('both'), at('pm'))));
        await assertSucceeds(get(ref(boy('both', 'am'), at('pm'))));
      });
      await t.test('never a class he is not in, left, or that is closed; and nothing else of the other class', async () => {
        await assertFails(get(ref(boy('pmonly'), at('am'))));
        await assertFails(get(ref(boy('left'), at('am'))));
        await assertFails(get(ref(boy('dropped'), at('am'))));
        await assertFails(get(ref(boy('both'), at('old'))));
        await assertFails(get(ref(visitor, at('am'))));
        await assertFails(get(ref(as('nobody'), at('am'))));
        for (const k of ['itemAccess', 'gamesLocked']) await assertFails(get(ref(boy('both'), `${M}/am/${k}`)));
        await assertFails(get(ref(boy('both'), `${M}/am`)));
      });
      await t.test('a teacher sees and saves his own classes only, without the Arcade', async () => {
        await assertSucceeds(get(ref(as('t_am'), at('am'))));
        await assertSucceeds(set(ref(as('t_am'), at('am')), times));
        await assertFails(get(ref(as('t_am'), at('pm'))));
        await assertFails(set(ref(as('t_am'), at('pm')), times));
        await assertFails(get(ref(as('t_off'), at('am'))));
        await assertFails(set(ref(as('t_off'), at('am')), times));
      });
      await t.test('owner and admins set any class that exists; a switched-off admin cannot', async () => {
        for (const c of ['am', 'pm']) { await assertSucceeds(set(ref(as('boss'), at(c)), times)); await assertSucceeds(get(ref(as('boss'), at(c)))); }
        await assertFails(set(ref(as('boss'), at('no_such_class')), times));
        await assertFails(set(ref(as('boss'), at('am')), { enabled: 'yes' }));
        await assertFails(set(ref(as('exboss'), at('am')), times));
      });
      // The one choice, "Close until recess" (locked + modeUntil) and the whole-site switch live in the class's access record.
      await t.test('the class choice and the whole-site switch: the teacher of the class, owner and admins; never a boy', async () => {
        const access = (c) => `${W}/classes/${c}/access`, choice = { mode: 'locked', modeUntil: Date.now() + 600000, wholeSite: true };
        for (const who of ['t_am', 'boss']) { await assertSucceeds(set(ref(as(who), access('am')), choice)); await assertSucceeds(set(ref(as(who), access('am') + '/wholeSite'), null)); }
        await assertSucceeds(get(ref(boy('both', 'am'), access('am'))));
        await assertFails(get(ref(boy('both', 'pm'), access('am'))));
        for (const db of [boy('both', 'am'), boy('both', 'pm'), as('t_pm'), as('t_off'), as('exboss'), visitor]) {
          await assertFails(set(ref(db, access('am')), { mode: 'open' }));
          await assertFails(set(ref(db, access('am') + '/wholeSite'), null));
          await assertFails(set(ref(db, access('am') + '/modeUntil'), 1));
        }
        // B3 ET and B3 WT keep theirs in the site settings: a teacher's change goes through the class access server function.
        for (const db of [boy('both', 'am'), as('t_am'), visitor]) await assertFails(set(ref(db, 'b3Games/siteSettings/classAccess/et/wholeSite'), true));
        await assertFails(set(ref(boy('both', 'am'), 'b3Games/siteSettings/siteEnabled'), true));
      });
      await t.test('a boy never saves times', async () => {
        for (const c of ['am', 'pm']) await assertFails(set(ref(boy('both'), at(c)), times));
        await assertFails(set(ref(visitor, at('am')), times));
      });
    } finally { await env.cleanup(); }
  });
}
