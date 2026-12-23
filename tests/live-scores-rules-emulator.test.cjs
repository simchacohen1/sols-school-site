'use strict';
// Live competition scores (liveScores/<workspace>/<class>/<board>), HIGH RISK rules:
//   state, names: only a teacher of THAT class (or the owner / admins) writes them, and only for an activity given to the class.
//   scores/<boy>: each active boy writes only his own, only in the running round, only between Start and Stop (3 seconds for the last points to
//   arrive); the teacher can only clear. Boys read the others' scores and the names only while the teacher shows them.
// The static check always runs; the emulator part needs B3_RUN_RTDB_EMULATOR_TESTS=1.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const enabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const port = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const FILES = ['firebase-rules.json', 'firebase-rules.hardened.json', 'staging/database.rules.json'];
const AD = 'ad_abcdefgh12345678', OTHER = 'ad_zzzzzzzz99999999', CP = 'cp_file-1';
const at = (rest = '', cls = 'alpha', board = AD) => `liveScores/b3-2026/${cls}/${board}` + (rest ? '/' + rest : '');

test('liveScores is in all three rules files and nothing in it is open', () => {
  for (const file of FILES) {
    const n = JSON.parse(fs.readFileSync(file, 'utf8')).rules.liveScores;
    assert.ok(n, file);
    const board = n.$workspaceId.$classId.$boardId;
    for (const x of [n, n.$workspaceId, n.$workspaceId.$classId, board]) { assert.equal(x['.read'], undefined, file); assert.equal(x['.write'], undefined, file); }
    assert.deepEqual(Object.keys(board).sort(), ['names', 'scores', 'state'], file);
    assert.ok(board.scores['.write'].endsWith('!newData.exists()'), file + ': a teacher can clear scores, never write one');
    assert.ok(board.scores.$studentId['.write'].startsWith('auth != null && auth.token.b3StudentId == $studentId'), file);
  }
});

for (const file of FILES) (enabled ? test : test.skip)(`liveScores rules: ${file}`, async t => {
  const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
  const { get, ref, set, update, remove, serverTimestamp } = require('firebase/database');
  const env = await initializeTestEnvironment({ projectId: 'demo-b3-live-scores', database: { host: '127.0.0.1', port, rules: fs.readFileSync(file, 'utf8') } });
  const state = x => ({ on: true, running: false, show: false, round: 1, startAt: 0, endedAt: 0, at: serverTimestamp(), ...x });
  const running = x => state({ running: true, startAt: Date.now() - 5000, ...x });
  const score = x => ({ s: 10, r: 1, at: serverTimestamp(), ...x });
  try {
    await env.clearDatabase();
    const raw = fn => env.withSecurityRulesDisabled(ctx => fn(ctx.database()));
    await raw(async db => {
      const w = 'b3Games/workspaces/b3-2026/';
      for (const [c, s, a] of [['alpha', 's_a', true], ['alpha', 's_b', true], ['alpha', 's_gone', false], ['beta', 's_c', true]]) await set(ref(db, `${w}classes/${c}/members/${s}`), { active: a });
      await set(ref(db, w + 'teachers/t_alpha'), { active: true, classIds: { alpha: true } });
      await set(ref(db, w + 'teachers/t_beta'), { active: true, classIds: { beta: true } });
      await set(ref(db, w + 'teachers/t_off'), { active: false, classIds: { alpha: true } });
      await set(ref(db, `teacherAddons/byClass/alpha/${AD}`), true);
    });
    const as = (uid, claims) => uid ? env.authenticatedContext(uid, claims || {}).database() : env.unauthenticatedContext().database();
    const teacher = as('t_alpha'), a = as('u_a', { b3StudentId: 's_a', b3ClassId: 'alpha' }), b = as('u_b', { b3StudentId: 's_b', b3ClassId: 'alpha' });
    const c = as('u_c', { b3StudentId: 's_c', b3ClassId: 'beta' }), gone = as('u_g', { b3StudentId: 's_gone', b3ClassId: 'alpha' });
    const strangers = [c, gone, as('t_beta'), as('t_off'), as('nobody'), as(null)];
    const put = s => raw(db => set(ref(db, at('state')), { ...s, at: Date.now() }));

    await t.test('the class teacher opens, starts, resets and closes in one write; nobody else can', async () => {
      await assertSucceeds(update(ref(teacher, at()), { state: state(), scores: null, names: { s_a: 'Avi' } }));
      await assertSucceeds(update(ref(teacher, at()), { state: state({ running: true, startAt: Date.now() + 3500 }) }));
      await assertSucceeds(set(ref(teacher, at('state/away')), serverTimestamp()));
      await assertSucceeds(remove(ref(teacher, at('state/away'))));
      await assertSucceeds(update(ref(teacher, at()), { state: state({ on: false }), scores: null, names: null }));
      await assertSucceeds(set(ref(teacher, at('state', 'alpha', CP)), state()));
      await assertFails(set(ref(teacher, at('state', 'alpha', OTHER)), state()));
      await assertFails(set(ref(teacher, at('state', 'alpha', 'zz_bad')), state()));
      for (const db of [a, ...strangers]) { await assertFails(set(ref(db, at('state')), state())); await assertFails(set(ref(db, at('names/s_a')), 'x')); await assertFails(remove(ref(db, at('scores')))); }
      await assertFails(set(ref(teacher, at('state')), state({ url: 'x' })));
      await assertFails(set(ref(teacher, at('names/s_a')), { a: 1 }));
    });
    await t.test('a boy\'s score counts only between Start and Stop', async () => {
      await put(state()); await assertSucceeds(set(ref(a, at('scores/s_a')), score({ s: 0 }))); await assertFails(set(ref(a, at('scores/s_a')), score()));
      await put(running({ startAt: Date.now() + 3500 })); await assertFails(set(ref(a, at('scores/s_a')), score()));
      await put(running()); await assertSucceeds(set(ref(a, at('scores/s_a')), score())); await assertFails(set(ref(a, at('scores/s_a')), score({ r: 2 })));
      await put(running({ running: false, endedAt: Date.now() - 500 })); await assertSucceeds(set(ref(a, at('scores/s_a')), score({ s: 20 })));
      await put(running({ running: false, endedAt: Date.now() - 6000 })); await assertFails(set(ref(a, at('scores/s_a')), score({ s: 30 })));
      await put(running({ on: false })); await assertFails(set(ref(a, at('scores/s_a')), score()));
    });
    await t.test('a boy writes only his own score, in the right shape; the teacher never writes one', async () => {
      await put(running());
      await assertFails(set(ref(a, at('scores/s_b')), score()));
      await assertFails(remove(ref(a, at('scores/s_a'))));
      for (const bad of [{ s: 100001 }, { s: -1 }, { s: 'x' }, { name: 'x' }, { at: Date.now() - 60000 }]) await assertFails(set(ref(a, at('scores/s_a')), score(bad)));
      await assertFails(set(ref(gone, at('scores/s_gone')), score())); await assertFails(set(ref(c, at('scores/s_c')), score()));
      await assertFails(set(ref(teacher, at('scores/s_a')), score()));
      await assertSucceeds(remove(ref(teacher, at('scores'))));
    });
    await t.test('boys see the others only while the teacher shows the board', async () => {
      await put(running()); await assertSucceeds(set(ref(b, at('scores/s_b')), score()));
      await assertSucceeds(get(ref(a, at('state')))); await assertSucceeds(get(ref(b, at('scores/s_b')))); await assertSucceeds(get(ref(teacher, at('scores')))); await assertSucceeds(get(ref(teacher, at('names'))));
      for (const p of ['scores', 'names', 'scores/s_b']) await assertFails(get(ref(a, at(p))));
      await put(running({ show: true }));
      for (const p of ['scores', 'names']) { await assertSucceeds(get(ref(a, at(p)))); for (const db of strangers) await assertFails(get(ref(db, at(p)))); }
      for (const db of strangers) await assertFails(get(ref(db, at('state'))));
    });
  } finally { await env.cleanup(); }
});
