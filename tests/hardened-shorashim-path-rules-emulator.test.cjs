'use strict';
// HARDENED-FILE COPY of the open PR test (so this PR stays green before that PR merges). // Shorashim revamp student data (shorashimPath): the database rules, run against the real Realtime Database emulator,
// on all three rules files. Runs in CI with B3_RUN_RTDB_EMULATOR_TESTS=1; skipped otherwise.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { get, ref, set, update, remove } = require('firebase/database');

const emulatorEnabled = process.env.B3_RUN_RTDB_EMULATOR_TESTS === '1';
const emulatorPort = Number(process.env.FIREBASE_DATABASE_EMULATOR_PORT || 19100);
const SUITES = [
  ['firebase-rules.hardened.json', 'simcha5770@gmail.com'],
];
const WS = 'b3-2026';
const node = (cls, sid, rest) => `shorashimPath/${WS}/${cls}/students/${sid}${rest ? '/' + rest : ''}`;

// A word record exactly as the engine (shorashim/revamp/engine.js) writes it.
const word = (extra) => ({
  s: 'learning', right: { heb_to_meaning: 2, match: 1 }, wrong: { match: 1 }, rightDays: ['2026-12-08', '2026-12-09'], recheck: 1,
  due: '2026-12-10', gap: 1, recent: [1, 0], first: '2026-12-08', last: '2026-12-09', lastAct: 'match', m: 0, src: 'new', ...extra,
});

for (const [rulesFile, ownerEmail] of SUITES) {
  const suite = emulatorEnabled ? test : test.skip;
  suite(`shorashimPath rules: ${rulesFile}`, async (t) => {
    const env = await initializeTestEnvironment({ projectId: 'demo-b3-shorashim-path', database: { host: '127.0.0.1', port: emulatorPort, rules: fs.readFileSync(rulesFile, 'utf8') } });
    try {
      await env.clearDatabase();
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.database();
        const rows = {
          [`b3Games/workspaces/${WS}/teachers/t_alpha`]: { active: true, classIds: { alpha: true } },
          [`b3Games/workspaces/${WS}/teachers/t_beta`]: { active: true, classIds: { beta: true } },
          [`b3Games/workspaces/${WS}/teachers/t_off`]: { active: false, classIds: { alpha: true } },
          [`b3Games/workspaces/${WS}/teachers/p_one`]: { active: true, accountType: 'principal', classIds: { alpha: true } },
          'b3Games/admins/admin_one': { active: true },
          [`b3Games/workspaces/${WS}/classes/alpha`]: { active: true, members: { s_a: { active: true }, s_a2: { active: true }, s_off: { active: false } } },
          [`b3Games/workspaces/${WS}/classes/beta`]: { active: true, members: { s_b: { active: true } } },
        };
        for (const [p, v] of Object.entries(rows)) await set(ref(db, p), v);
        await set(ref(db, node('alpha', 's_a2', 'summary')), { mastered: 3, learning: 2, needsWork: 0, level: 1 });
      });
      const dbOf = (uid, claims) => (uid ? env.authenticatedContext(uid, claims || {}).database() : env.unauthenticatedContext().database());
      const teacher = (uid) => dbOf(uid);
      const student = (sid, cls) => dbOf('stu_uid_' + sid, { b3StudentId: sid, b3ClassId: cls });
      const owner = dbOf('owner_uid', { email: ownerEmail, email_verified: true });

      await t.test('a boy writes his own words, profile, daily, points and summary, field by field', async () => {
        const db = student('s_a', 'alpha');
        await assertSucceeds(set(ref(db, node('alpha', 's_a', 'words/cv-l1-001')), word()));
        await assertSucceeds(set(ref(db, node('alpha', 's_a', 'words/bk-w01-1')), word({ s: 'mastered', masteredOn: '2026-12-09', recent: [], sl: { right: 1, days: ['2026-12-09'], acts: ['match'] }, pic: { kind: 'emoji', ref: 'house' } })));
        await assertSucceeds(set(ref(db, node('alpha', 's_a', 'profile')), { level: 2, openLevels: [1, 2], completed: [1], lastActive: 1790000000000, totalActiveSeconds: 900, theme: 'ocean', audioOn: true }));
        await assertSucceeds(set(ref(db, node('alpha', 's_a', 'daily/2026-12-09')), { planned: 14, done: 14, right: 11, seconds: 480, points: 130 }));
        await assertSucceeds(set(ref(db, node('alpha', 's_a', 'points')), { total: 130, spent: 40, unlocked: { 'game:word-race': 1790000000000 } }));
        await assertSucceeds(set(ref(db, node('alpha', 's_a', 'summary')), { mastered: 1, learning: 1, needsWork: 0, level: 2, lastActive: 1790000000000, totalActiveSeconds: 900, gamesPlayed: 1 }));
        await assertSucceeds(update(ref(db, node('alpha', 's_a')), { 'words/cv-l1-002': word() }));
      });
      await t.test('a boy cannot write another boy, another class, or when not an active member', async () => {
        await assertFails(set(ref(student('s_a', 'alpha'), node('alpha', 's_a2', 'words/cv-l1-001')), word()));
        await assertFails(set(ref(student('s_a', 'alpha'), node('beta', 's_a', 'words/cv-l1-001')), word()));
        await assertFails(set(ref(student('s_off', 'alpha'), node('alpha', 's_off', 'words/cv-l1-001')), word()));
        await assertFails(set(ref(student('s_ghost', 'alpha'), node('alpha', 's_ghost', 'words/cv-l1-001')), word()));
        await assertFails(set(ref(dbOf(null), node('alpha', 's_a', 'words/cv-l1-001')), word()));
        await assertFails(remove(ref(student('s_a', 'alpha'), node('alpha', 's_a2'))));
      });
      await t.test('teachers and principals cannot write a boy\'s record', async () => {
        await assertFails(set(ref(teacher('t_alpha'), node('alpha', 's_a', 'words/cv-l1-003')), word()));
        await assertFails(set(ref(dbOf('p_one'), node('alpha', 's_a', 'words/cv-l1-003')), word()));
        await assertFails(remove(ref(teacher('t_alpha'), node('alpha', 's_a'))));
      });
      await t.test('owner and admin can write (support, reset, carry-over)', async () => {
        await assertSucceeds(set(ref(owner, node('alpha', 's_a', 'words/cv-l1-004')), word({ src: 'migrated', mig: 'mastered', rightDays: ['2026-12-08'] })));
        await assertSucceeds(set(ref(dbOf('admin_one'), node('alpha', 's_a', 'words/cv-l1-005')), word()));
        await assertSucceeds(remove(ref(owner, node('alpha', 's_a', 'words/cv-l1-005'))));
      });
      await t.test('reading: the boy himself, the class teachers, owner and admin; nobody else', async () => {
        await assertSucceeds(get(ref(student('s_a', 'alpha'), node('alpha', 's_a'))));
        await assertSucceeds(get(ref(teacher('t_alpha'), node('alpha', 's_a'))));
        await assertSucceeds(get(ref(teacher('t_alpha'), node('alpha', 's_a2', 'summary'))));
        await assertSucceeds(get(ref(dbOf('p_one'), node('alpha', 's_a'))));
        await assertSucceeds(get(ref(owner, node('alpha', 's_a'))));
        await assertSucceeds(get(ref(dbOf('admin_one'), node('alpha', 's_a'))));
        await assertFails(get(ref(student('s_a', 'alpha'), node('alpha', 's_a2'))));      // another boy
        await assertFails(get(ref(student('s_b', 'beta'), node('alpha', 's_a'))));
        await assertFails(get(ref(teacher('t_beta'), node('alpha', 's_a'))));              // a teacher of another class
        await assertFails(get(ref(teacher('t_off'), node('alpha', 's_a'))));               // inactive teacher
        await assertFails(get(ref(dbOf(null), node('alpha', 's_a'))));
      });
      await t.test('nobody can read a whole class or the whole node at once (no bulk read)', async () => {
        for (const who of [student('s_a', 'alpha'), teacher('t_alpha'), dbOf('p_one'), dbOf(null)]) {
          await assertFails(get(ref(who, `shorashimPath/${WS}/alpha/students`)));
          await assertFails(get(ref(who, `shorashimPath/${WS}`)));
          await assertFails(get(ref(who, 'shorashimPath')));
        }
        await assertFails(set(ref(owner, `shorashimPath/${WS}/alpha`), { x: 1 }));
      });
      await t.test('word records only accept real engine fields and sane values', async () => {
        const db = student('s_a', 'alpha');
        const w = (k, extra) => set(ref(db, node('alpha', 's_a', `words/${k}`)), extra);
        await assertFails(w('cv-l1-001', word({ s: 'known' })));
        await assertFails(w('cv-l1-001', word({ hack: 1 })));
        await assertFails(w('cv-l1-001', word({ due: 'tomorrow' })));
        await assertFails(w('cv-l1-001', word({ recheck: 99 })));
        await assertFails(w('cv-l1-001', word({ right: { ['x'.repeat(40)]: 1 } })));
        await assertFails(w('cv-l1-001', word({ right: { match: -1 } })));
        await assertFails(w('cv-l1-001', word({ src: 'hacked' })));
        await assertFails(w('cv-l1-001', word({ pic: { kind: 'video', ref: 'x' } })));
        await assertFails(w('cv-l1-001', word({ rightDays: Array.from({ length: 100 }, () => '2026-12-09') })));   // a record cannot grow without end
        await assertFails(w('Not A Valid Id!', word()));
        await assertFails(w('cv-l1-001', { s: 'learning' }));
      });
      await t.test('profile, daily, points and summary only accept their own fields and sane numbers', async () => {
        const db = student('s_a', 'alpha');
        await assertFails(set(ref(db, node('alpha', 's_a', 'profile')), { level: 0 }));
        await assertFails(set(ref(db, node('alpha', 's_a', 'profile')), { level: 2, email: 'x@y.z' }));
        await assertFails(set(ref(db, node('alpha', 's_a', 'profile')), { level: 2, theme: 'x'.repeat(30) }));
        await assertFails(set(ref(db, node('alpha', 's_a', 'daily/yesterday')), { planned: 1 }));
        await assertFails(set(ref(db, node('alpha', 's_a', 'daily/2026-12-09')), { planned: 1, name: 'Moshe' }));
        await assertFails(set(ref(db, node('alpha', 's_a', 'points')), { total: -5 }));
        await assertFails(set(ref(db, node('alpha', 's_a', 'points')), { total: 1, unlocked: { 'BAD KEY': 1 } }));
        await assertFails(set(ref(db, node('alpha', 's_a', 'summary')), { mastered: 1, level: 1, extra: 1 }));
        await assertFails(set(ref(db, node('alpha', 's_a', 'notes')), { text: 'hi' }));
      });
      await t.test('class switch (settings): teachers of the class and owner write it, boys of the class and teachers read it, nobody else', async () => {
        const path = `shorashimPath/${WS}/alpha/settings`;
        const on = { enabled: true, updatedAt: 1790000000000 };
        await assertSucceeds(set(ref(teacher('t_alpha'), path), on));
        await assertSucceeds(set(ref(teacher('p_one'), path), on));
        await assertSucceeds(set(ref(owner, path), { enabled: false, updatedAt: 1790000000001 }));
        await assertSucceeds(set(ref(dbOf('admin_one'), path), on));
        await assertFails(set(ref(teacher('t_beta'), path), on));
        await assertFails(set(ref(teacher('t_off'), path), on));
        await assertFails(set(ref(student('s_a', 'alpha'), path), on));
        await assertFails(set(ref(dbOf(null), path), on));
        await assertSucceeds(get(ref(student('s_a', 'alpha'), path)));
        await assertSucceeds(get(ref(teacher('t_alpha'), path)));
        await assertSucceeds(get(ref(owner, path)));
        await assertFails(get(ref(student('s_b', 'beta'), path)));
        await assertFails(get(ref(student('s_off', 'alpha'), path)));
        await assertFails(get(ref(teacher('t_beta'), path)));
        await assertFails(get(ref(dbOf(null), path)));
        await assertFails(set(ref(teacher('t_alpha'), path), { enabled: 'yes' }));
        await assertFails(set(ref(teacher('t_alpha'), path), { enabled: true, note: 'x' }));
        await assertFails(set(ref(teacher('t_alpha'), path), { enabled: true, updatedAt: -1 }));
      });
      await t.test('placement: a boy saves his start level and known words; the teacher saves a note (start level, retake) that the boy reads', async () => {
        const db = student('s_a', 'alpha');
        await assertSucceeds(set(ref(db, node('alpha', 's_a', 'profile')), { level: 4, start: 4, startBy: 'test', placedAt: 1790000000000, openLevels: [4], completed: [] }));
        await assertSucceeds(set(ref(db, node('alpha', 's_a', 'words/cv-l1-010')), word({ s: 'mastered', src: 'placed', pk: 1, sp: 0, masteredOn: '2026-12-09' })));
        await assertSucceeds(update(ref(db, node('alpha', 's_a', 'words')), { 'cv-l1-011': word({ sp: 3 }), 'cv-l1-012': word({ s: 'mastered', src: 'placed', pk: 1 }) }));
        await assertFails(set(ref(db, node('alpha', 's_a', 'profile')), { level: 4, start: 0 }));
        await assertFails(set(ref(db, node('alpha', 's_a', 'profile')), { level: 4, startBy: 'x'.repeat(20) }));
        await assertFails(set(ref(db, node('alpha', 's_a', 'words/cv-l1-013')), word({ sp: 999 })));
        await assertFails(set(ref(db, node('alpha', 's_a', 'words/cv-l1-013')), word({ pk: 2 })));
        // Test my level again (owner 2026-12-16): the retest is a dated entry next to his rewards; his saved start level still cannot be raised by him
        await assertSucceeds(update(ref(db, node('alpha', 's_a', 'points')), { total: 10, 'unlocked/retest:2026-12-16-4': 1790000000001 }));
        await assertSucceeds(set(ref(db, node('alpha', 's_a', 'points/unlocked/retest:2026-12-16-4-70')), 1790000000002));
        await assertSucceeds(set(ref(db, node('alpha', 's_a', 'profile')), { level: 70, start: 4, startBy: 'test', placedAt: 1790000000000, openLevels: [70], completed: [] }));
        await assertFails(set(ref(db, node('alpha', 's_a', 'profile')), { level: 70, start: 70, startBy: 'test', placedAt: 1790000000002 }));
        await assertFails(set(ref(student('s_a2', 'alpha'), node('alpha', 's_a', 'points/unlocked/retest:2026-12-17-4-70')), 1790000000002));
        // Words I know (owner 2026-12-13): a word he says he knows is saved as learning with src 'picked', and he can take it off again
        await assertSucceeds(set(ref(db, node('alpha', 's_a', 'words/cv-l3-001')), word({ src: 'picked', right: {}, wrong: {}, sp: 0, lastAct: '' })));
        await assertSucceeds(remove(ref(db, node('alpha', 's_a', 'words/cv-l3-001'))));
        await assertFails(set(ref(db, node('alpha', 's_a', 'words/cv-l3-002')), word({ src: 'known' })));
        await assertFails(set(ref(student('s_b', 'alpha'), node('alpha', 's_a', 'words/cv-l3-003')), word({ src: 'picked' })));
        const note = { startLevel: 7, retakeAt: 1790000000500, updatedAt: 1790000000400 };
        await assertSucceeds(set(ref(teacher('t_alpha'), node('alpha', 's_a', 'teacher')), note));
        await assertSucceeds(set(ref(dbOf('p_one'), node('alpha', 's_a', 'teacher')), { startLevel: 8, updatedAt: 1790000000600 }));
        await assertSucceeds(set(ref(owner, node('alpha', 's_a', 'teacher')), note));
        await assertSucceeds(set(ref(dbOf('admin_one'), node('alpha', 's_a', 'teacher')), note));
        await assertSucceeds(get(ref(student('s_a', 'alpha'), node('alpha', 's_a', 'teacher'))));
        await assertSucceeds(get(ref(teacher('t_alpha'), node('alpha', 's_a', 'teacher'))));
        await assertFails(get(ref(student('s_a2', 'alpha'), node('alpha', 's_a', 'teacher'))));      // another boy cannot read it
        await assertFails(set(ref(teacher('t_beta'), node('alpha', 's_a', 'teacher')), note));        // a teacher of another class
        await assertFails(set(ref(teacher('t_off'), node('alpha', 's_a', 'teacher')), note));         // an inactive teacher
        await assertFails(set(ref(dbOf(null), node('alpha', 's_a', 'teacher')), note));
        await assertFails(set(ref(teacher('t_alpha'), node('alpha', 's_a', 'teacher')), { startLevel: 0 }));
        await assertFails(set(ref(teacher('t_alpha'), node('alpha', 's_a', 'teacher')), { startLevel: 3, grade: 'A' }));
        await assertFails(set(ref(teacher('t_alpha'), node('alpha', 's_a', 'teacher')), { retakeAt: 'now' }));
        // a teacher still cannot write the boy's own words or profile, even in the same call
        await assertFails(set(ref(teacher('t_alpha'), node('alpha', 's_a', 'profile')), { level: 9, start: 9 }));
        await assertFails(update(ref(teacher('t_alpha'), node('alpha', 's_a')), { 'teacher/startLevel': 5, 'words/cv-l1-020': word() }));
      });
      await t.test('a boy cannot set his own start level: only a first test, an owed retake, or the teacher level', async () => {
        const b = student('s_a2', 'alpha'), tdb = teacher('t_alpha'), P = node('alpha', 's_a2', 'profile'), N = node('alpha', 's_a2', 'teacher');
        const prof = (o) => Object.assign({ level: 1, openLevels: [1], completed: [], start: 3, startBy: 'test', placedAt: 1790000001000 }, o || {});
        await assertFails(set(ref(b, P), { level: 1, start: 12 }));                                       // a start with no source is refused
        await assertSucceeds(set(ref(b, P), prof()));                                                    // first test result
        await assertSucceeds(set(ref(b, P), prof({ level: 2 })));                                        // same start, other fields move on
        await assertFails(set(ref(b, P), prof({ start: 15 })));                                          // raising it himself
        await assertFails(set(ref(b, P + '/start'), 15));
        await assertFails(set(ref(b, P), prof({ start: 15, placedAt: 1790000009000 })));                 // even with a newer date
        await assertFails(set(ref(b, P), prof({ start: 15, startBy: 'teacher' })));                      // pretending the teacher did it
        await assertFails(set(ref(b, P), { level: 1, openLevels: [1], completed: [] }));                 // erasing it to test again
        await assertFails(set(ref(b, P + '/start'), null));
        await assertSucceeds(set(ref(tdb, N), { startLevel: 6, updatedAt: 1790000002000 }));            // the teacher sets 6
        await assertFails(set(ref(b, P), prof({ start: 9, startBy: 'teacher', placedAt: 1790000002000 })));  // not the teacher's level
        await assertFails(set(ref(b, P), prof({ start: 6, startBy: 'test', placedAt: 1790000002000 })));     // 6 but claimed as a test: no retake owed
        await assertSucceeds(set(ref(b, P), prof({ start: 6, startBy: 'teacher', placedAt: 1790000002000 })));  // he takes the teacher's level
        await assertFails(set(ref(b, P), prof({ start: 11, startBy: 'test', placedAt: 1790000003000 })));    // still no retake owed
        await assertSucceeds(set(ref(tdb, N), { startLevel: 6, retakeAt: 1790000004000, updatedAt: 1790000002000 })); // teacher asks a retake
        await assertFails(set(ref(b, P), prof({ start: 11, startBy: 'test', placedAt: 1790000003000 })));    // placedAt older than the ask
        await assertSucceeds(set(ref(b, P), prof({ start: 11, startBy: 'test', placedAt: 1790000005000 }))); // the retake result
        await assertFails(set(ref(b, P), prof({ start: 14, startBy: 'test', placedAt: 1790000006000 })));    // retake is used up
        await assertSucceeds(set(ref(tdb, N), { startLevel: 2, retakeAt: 1790000004000, updatedAt: 1790000007000 })); // teacher changes level again
        await assertSucceeds(set(ref(b, P), prof({ start: 2, startBy: 'teacher', placedAt: 1790000007000 })));
      });
      await t.test('word lists: the teacher picks the class list and makes his own lists; boys only read; the shapes are checked', async () => {
        const S = `shorashimPath/${WS}/alpha/settings`, LIST = (id) => `shorashimPath/${WS}/alpha/lists/${id}`;
        const good = { name: 'Week 3', updatedAt: 1790000000000, words: { 'x-0a1b2c3d': { he: 'הָלַךְ', en: 'walked', o: 0 }, 'cv-l1-001': { he: 'אֵת', en: 'the', o: 1 } } };
        for (const key of ['vocab1', 'booklet', 'perek18', 'perek19', 'c-abc123def']) await assertSucceeds(update(ref(teacher('t_alpha'), S), { listKey: key, listName: 'A list', updatedAt: 1790000000000 }));
        for (const bad of ['', 'vocab2', 'c-', 'c-ABC123', 'perek20', 'x'.repeat(50), 7]) await assertFails(update(ref(teacher('t_alpha'), S), { listKey: bad }));
        await assertFails(update(ref(teacher('t_alpha'), S), { listName: '' }));
        await assertFails(update(ref(teacher('t_alpha'), S), { listName: 'n'.repeat(61) }));
        await assertFails(update(ref(student('s_a', 'alpha'), S), { listKey: 'booklet' }));          // a boy cannot choose the list
        await assertFails(update(ref(teacher('t_beta'), S), { listKey: 'booklet' }));                 // nor a teacher of another class
        await assertSucceeds(update(ref(owner, S), { listKey: 'vocab1' }));
        // the teacher's own lists
        await assertSucceeds(set(ref(teacher('t_alpha'), LIST('c-abc123def')), good));
        await assertSucceeds(set(ref(owner, LIST('c-owner01')), good));
        await assertSucceeds(get(ref(student('s_a', 'alpha'), LIST('c-abc123def'))));                 // the boys of the class read it
        await assertSucceeds(get(ref(teacher('t_alpha'), LIST('c-abc123def'))));
        await assertFails(get(ref(student('s_b', 'beta'), LIST('c-abc123def'))));                      // another class cannot
        await assertFails(get(ref(dbOf(null), LIST('c-abc123def'))));
        await assertFails(set(ref(student('s_a', 'alpha'), LIST('c-abc123def')), good));               // a boy cannot write one
        await assertFails(set(ref(teacher('t_beta'), LIST('c-abc123def')), good));
        await assertFails(remove(ref(student('s_a', 'alpha'), LIST('c-abc123def'))));
        await assertSucceeds(remove(ref(owner, LIST('c-owner01'))));
        // the shape
        await assertFails(set(ref(teacher('t_alpha'), LIST('bad')), good));                            // the list id must look like c-...
        await assertFails(set(ref(teacher('t_alpha'), LIST('c-ABC')), good));
        await assertFails(set(ref(teacher('t_alpha'), LIST('c-shape01')), { name: 'No words' }));
        await assertFails(set(ref(teacher('t_alpha'), LIST('c-shape01')), { ...good, name: '' }));
        await assertFails(set(ref(teacher('t_alpha'), LIST('c-shape01')), { ...good, name: 'n'.repeat(61) }));
        await assertFails(set(ref(teacher('t_alpha'), LIST('c-shape01')), { ...good, extra: 1 }));
        await assertFails(set(ref(teacher('t_alpha'), LIST('c-shape01')), { ...good, words: {} }));
        await assertFails(set(ref(teacher('t_alpha'), LIST('c-shape01')), { ...good, words: { 'X!': { he: 'א', en: 'a', o: 0 } } }));
        await assertFails(set(ref(teacher('t_alpha'), LIST('c-shape01')), { ...good, words: { 'x-aaa111': { he: 'א', en: 'a' } } }));
        await assertFails(set(ref(teacher('t_alpha'), LIST('c-shape01')), { ...good, words: { 'x-aaa111': { he: 'א', en: 'a', o: 0, z: 1 } } }));
        await assertFails(set(ref(teacher('t_alpha'), LIST('c-shape01')), { ...good, words: { 'x-aaa111': { he: 'א'.repeat(61), en: 'a', o: 0 } } }));
        await assertFails(set(ref(teacher('t_alpha'), LIST('c-shape01')), { ...good, words: { 'x-aaa111': { he: 'א', en: 'a'.repeat(81), o: 0 } } }));
        const many = { 'x-aaa111': { he: 'א', en: 'a', o: 300 } };     // an order number past 299
        await assertFails(set(ref(teacher('t_alpha'), LIST('c-shape01')), { ...good, words: many }));
        const max = {}; for (let i = 0; i < 300; i++) max['x-w' + String(i).padStart(4, '0')] = { he: 'א', en: 'w' + i, o: i };
        await assertSucceeds(set(ref(teacher('t_alpha'), LIST('c-shape01')), { ...good, words: max }));
        await assertSucceeds(remove(ref(teacher('t_alpha'), LIST('c-shape01'))));
      });
      await t.test('changing the class list owes every boy a new word check: the retake note lets him save a new start level, once, and he still cannot choose it', async () => {
        const P = node('alpha', 's_a', 'profile'), N = node('alpha', 's_a', 'teacher'), b = student('s_a', 'alpha'), tc = teacher('t_alpha');
        await env.withSecurityRulesDisabled(async (ctx) => { await remove(ref(ctx.database(), node('alpha', 's_a'))); });   // a clean boy (the rules themselves never let a boy erase his start level)
        const prof = (o) => ({ level: 1, openLevels: [1], completed: [], ...o });
        await assertSucceeds(set(ref(b, P), prof({ start: 4, startBy: 'test', placedAt: 1790000100000 })));       // his first test, on the old list
        await assertFails(set(ref(b, P), prof({ start: 7, startBy: 'test', placedAt: 1790000200000 })));          // no retake owed: he cannot change it
        await assertSucceeds(update(ref(tc, `shorashimPath/${WS}/alpha/settings`), { listKey: 'booklet', listName: '3rd grade booklet', updatedAt: 1790000300000 }));
        await assertSucceeds(set(ref(tc, N), { retakeAt: 1790000300000, updatedAt: 1790000300000 }));
        await assertFails(set(ref(b, P), prof({ start: 7, startBy: 'test', placedAt: 1790000250000 })));          // a test dated before the list change is not accepted
        await assertSucceeds(set(ref(b, P), prof({ start: 7, startBy: 'test', placedAt: 1790000400000 })));       // the new test, for the new list
        await assertFails(set(ref(b, P), prof({ start: 9, startBy: 'test', placedAt: 1790000500000 })));          // used up: he cannot move it again
        await assertFails(set(ref(b, P), prof({ start: 4, startBy: 'test', placedAt: 1790000500000 })));
        await assertSucceeds(update(ref(tc, `shorashimPath/${WS}/alpha/settings`), { listKey: 'vocab1', listName: 'Vocab Level 1' }));
      });
      await t.test('the old Shorashim node is left as it was (this rule is a separate path)', async () => {
        const rules = JSON.parse(fs.readFileSync(rulesFile, 'utf8')).rules;
        assert.ok(rules.posukPractice && rules.posukPractice.shorashimLearning, 'old node still present');
        assert.ok(rules.shorashimPath, 'new node present');
      });
    } finally {
      await env.cleanup();
    }
  });
}
