'use strict';
// solsShoroshim (SOLS Shoroshim & Shas Milim) rules against the real Realtime Database emulator. Runs in CI with B3_RUN_RTDB_EMULATOR_TESTS=1.
const test = require('node:test');
const fs = require('node:fs');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { get, ref, set, remove, runTransaction, serverTimestamp } = require('firebase/database');
const suite = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1' ? test : test.skip;
const port = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const WS = 'b3-2026', N = `solsShoroshim/${WS}`, G = 'sols-shoroshim-B5-w13-matching-6';

for (const file of ['firebase-rules.json', 'firebase-rules.hardened.json', 'staging/database.rules.json']) suite(`solsShoroshim rules: ${file}`, async (t) => {
  const env = await initializeTestEnvironment({ projectId: 'demo-b3-sols-shoroshim', database: { host: '127.0.0.1', port, rules: fs.readFileSync(file, 'utf8') } });
  try {
    await env.clearDatabase();
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.database(), put = (p, v) => set(ref(db, p), v);
      await put(`b3Games/workspaces/${WS}/teachers/t_a`, { active: true, classIds: { alpha: true } });
      await put(`b3Games/workspaces/${WS}/teachers/t_b`, { active: true, classIds: { beta: true } });
      await put(`b3Games/workspaces/${WS}/teachers/t_ed`, { active: true, classIds: { beta: true } });
      await put(`b3Games/workspaces/${WS}/teachers/t_gone`, { active: false, classIds: { alpha: true } });
      await put('b3Games/admins/adm', { active: true });
      await put(`b3Games/workspaces/${WS}/classes/alpha`, { active: true, members: { s1: { active: true }, s2: { active: true }, s0: { active: false } } });
      await put(`${N}/editors`, { t_ed: true, t_gone: true });
    });
    const as = (uid, claims) => env.authenticatedContext(uid, claims || {}).database(), out = env.unauthenticatedContext().database();
    const boy = (id) => as('u_' + id, { b3StudentId: id, b3ClassId: 'alpha' });
    const wk = (by, x) => ({ week: 13, auto: true, at: serverTimestamp(), by, ...x });
    const sc = (x) => ({ best: 700, last: 700, plays: 1, at: serverTimestamp(), ...x });
    const at = (id, g = G, cls = 'alpha') => `${N}/scores/${cls}/${id}/${g}`;

    await t.test('the week: signed-in users read; only admins and ticked, active teachers change it', async () => {
      await assertSucceeds(set(ref(as('adm'), `${N}/week`), wk('adm')));
      await assertSucceeds(set(ref(as('t_ed'), `${N}/week`), wk('t_ed', { week: 12, auto: false })));
      await assertSucceeds(get(ref(boy('s1'), `${N}/week`)));
      await assertFails(get(ref(out, `${N}/week`)));
      for (const [db, by] of [[as('t_a'), 't_a'], [as('t_gone'), 't_gone'], [boy('s1'), 'u_s1'], [out, 'x']]) await assertFails(set(ref(db, `${N}/week`), wk(by)));
      for (const bad of [{ week: 31 }, { week: 0 }, { week: 1.5 }, { auto: 'yes' }, { at: 5 }, { by: 'other' }, { more: 1 }]) await assertFails(set(ref(as('adm'), `${N}/week`), wk('adm', bad)));
    });
    await t.test('who may change the week: only admins set it; a teacher sees only his own tick', async () => {
      await assertSucceeds(set(ref(as('adm'), `${N}/editors/t_a`), true));
      await assertSucceeds(remove(ref(as('adm'), `${N}/editors/t_a`)));
      await assertFails(set(ref(as('t_b'), `${N}/editors/t_b`), true));
      await assertFails(set(ref(as('t_ed'), `${N}/editors/t_b`), true));
      await assertFails(set(ref(boy('s1'), `${N}/editors/u_s1`), true));
      await assertSucceeds(get(ref(as('t_ed'), `${N}/editors/t_ed`)));
      await assertFails(get(ref(as('t_ed'), `${N}/editors`)));
    });
    await t.test('a boy saves only his own score, one game at a time', async () => {
      const db = boy('s1');
      await assertSucceeds(runTransaction(ref(db, at('s1')), () => sc()));
      await assertSucceeds(runTransaction(ref(db, at('s1')), (b) => sc({ best: 700, last: 300, plays: (b ? b.plays : 1) + 1 })));
      await assertFails(set(ref(db, at('s1')), sc({ best: 600, last: 600, plays: 3 })));
      await assertFails(set(ref(db, at('s1')), sc({ plays: 9 })));
      await assertFails(remove(ref(db, at('s1'))));
      await assertFails(set(ref(db, at('s2')), sc()));
      await assertFails(set(ref(db, at('s1', G, 'beta')), sc()));
      await assertFails(set(ref(boy('s0'), at('s0')), sc()));
      await assertFails(set(ref(as('t_a'), at('s2')), sc()));
      await assertFails(set(ref(out, at('s1')), sc()));
      const other = at('s1', 'sols-shas-milim-B8-cum13-multiple-choice-20');
      for (const bad of [{ best: 6751, last: 6751 }, { last: -1 }, { best: 1, last: 2 }, { at: 5 }, { name: 'x' }, { best: '7' }]) await assertFails(set(ref(db, other), sc(bad)));
      await assertSucceeds(set(ref(db, other), sc({ best: 6750, last: 6750 })));
      await assertFails(set(ref(db, at('s1', 'sols-shoroshim-B7-w1-matching-6')), sc()));
    });
    await t.test('scores are read by the boy himself and by his own class\'s teacher', async () => {
      await assertSucceeds(get(ref(boy('s1'), `${N}/scores/alpha/s1`)));
      await assertSucceeds(get(ref(as('t_a'), `${N}/scores/alpha`)));
      await assertSucceeds(get(ref(as('adm'), `${N}/scores/alpha`)));
      for (const db of [as('t_b'), as('t_gone'), boy('s1'), out]) await assertFails(get(ref(db, `${N}/scores/alpha`)));
      await assertFails(get(ref(boy('s2'), `${N}/scores/alpha/s1`)));
      await assertFails(get(ref(as('adm'), N)));
    });
  } finally { await env.cleanup(); }
});
