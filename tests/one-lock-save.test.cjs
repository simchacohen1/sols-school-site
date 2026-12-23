'use strict';
// One lock: the teacher's page saves through oneLockSave (backend/functions/one-lock-save-core.cjs). Nothing obeys it yet.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { saveOneLock } = require('../backend/functions/one-lock-save-core.cjs');
const oneLock = require('../shared/one-lock.js');

const W = 'b3Games/workspaces/b3-2026';
const MON_1020 = Date.UTC(2026, 11, 21, 15, 20);   // Monday 21 Dec 2026, 10:20 am New York
const LATER = MON_1020 + 60000;
// Class times come from the Class times page (step 5). Am: 9:00–10:15 and 10:30–11:00, so 10:15–10:30 is its break (b1).
// Pm: 10:00–11:00. Monday to Friday.
const week = list => Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map(d => [d, Object.fromEntries(list.map((w, i) => ['abcdef'[i], { start: w[0], end: w[1] }]))]));
const AM_TIMES = week([['09:00', '10:15'], ['10:30', '11:00']]), PM_TIMES = week([['10:00', '11:00']]);
const timed = (rec, times = AM_TIMES) => oneLock.withTimes(rec, times);

function world() {
  const on = { active: true, name: 'A boy' };
  const data = {
    b3Games: {
      admins: { boss: { active: true }, exboss: { active: false } },
      workspaces: { 'b3-2026': {
        teachers: {
          t_am: { active: true, role: 'teacher', name: 'Rabbi Am', classIds: { am: true, old: true } },
          t_pm: { active: true, role: 'teacher', name: 'Rabbi Pm', classIds: { pm: true } },
          t_off: { active: false, role: 'teacher', classIds: { am: true } },
          t_half: { active: true, role: 'teacher', classIds: { am: true } },        // not in the class's teacherIds
        },
        classes: {
          am: { name: 'Am', active: true, teacherIds: { t_am: true, t_off: true }, members: { b1: on, b2: on, gone: { active: false } } },
          pm: { name: 'Pm', active: true, teacherIds: { t_pm: true }, members: { b3: on } },
          old: { name: 'Old', active: false, teacherIds: { t_am: true } },
        },
      } },
    },
    multiplayerCenter: { workspaces: { 'b3-2026': { classes: { am: { schedule: { days: AM_TIMES } }, pm: { schedule: { days: PM_TIMES } } } } } },
  };
  const walk = p => p.split('/').reduce((o, k) => (o == null ? undefined : o[k]), data);
  const reads = [];
  const store = {
    data,
    reads,
    get: async p => { reads.push(p); const v = walk(p); return v === undefined ? null : JSON.parse(JSON.stringify(v)); },
    change: async (p, mutate) => {
      const keys = p.split('/'), last = keys.pop();
      const parent = keys.reduce((o, k) => (o[k] = o[k] || {}), data);
      const out = mutate(parent[last] == null ? null : JSON.parse(JSON.stringify(parent[last]))) || {};
      if (out.record !== undefined) parent[last] = out.record;
      return out;
    },
  };
  return store;
}
const teacher = uid => ({ uid, email: uid + '@example.test', email_verified: true });
const record = (s, c = 'am') => s.data.b3Games.workspaces['b3-2026'].oneLock?.[c];
const recess = { b1: { open: { recess: true }, items: { checkers: false } } };
// A made-up owner address for these tests; the live and staging functions pass the real one.
const OWNER = 'owner@example.test';
// The teacher rules, for the later step that opens the page to teachers. Today only the owner may save (see the owner-only tests).
const TEACHERS_TOO = { ownerOnly: false, ownerEmail: OWNER };
const OWNER_ONLY = { ownerEmail: OWNER };
const save = (s, who, body, now = MON_1020) => saveOneLock(s, teacher(who), Object.assign({ classId: 'am' }, body), now, TEACHERS_TOO);
const code = async (p, c) => { await assert.rejects(p, e => e.code === c); };

test('a teacher saves a time slot once; it repeats every school day and the one lock reads it', async () => {
  const s = world();
  const r = await save(s, 't_am', { action: 'slots', part: 'class', day: 'every', slots: recess });
  assert.deepEqual(record(s), r.record);
  assert.deepEqual(record(s).class.every.b1, { open: { recess: { on: true, at: MON_1020, by: 'Rabbi Am' } }, items: { checkers: { on: false, at: MON_1020, by: 'Rabbi Am' } } });
  assert.deepEqual(record(s).changed, { at: MON_1020, by: 'Rabbi Am' });
  const o = { emergency: false, classes: { am: timed(record(s)) }, studentId: 'b1' };
  for (const week of [0, 1, 2]) {        // Monday 10:20 this week and the next two: still open, nothing redone
    assert.equal(oneLock.isOpen(o, 'tic-tac-toe', MON_1020 + week * 7 * 86400000), true);
    assert.equal(oneLock.isOpen(o, 'checkers', MON_1020 + week * 7 * 86400000), false, 'the exception');
  }
  assert.equal(oneLock.isOpen(o, 'tic-tac-toe', MON_1020 + 15 * 60000), false, 'after the slot');
});

test('an unchanged choice keeps who chose it and when; a changed one is the new teacher\'s', async () => {
  const s = world();
  await save(s, 't_am', { action: 'slots', part: 'class', day: 'every', slots: recess });
  const changed = { b1: { open: { recess: true, learning: true }, items: { checkers: true } } };
  await saveOneLock(s, { uid: 'boss', email: 'x@example.test' }, { classId: 'am', action: 'slots', part: 'class', day: 'every', slots: changed, seen: MON_1020 }, LATER, TEACHERS_TOO);
  const slot = record(s).class.every.b1;
  assert.deepEqual(slot.open.recess, { on: true, at: MON_1020, by: 'Rabbi Am' });
  assert.equal(slot.open.learning.at, LATER);
  assert.deepEqual(slot.items.checkers.on, true);
  assert.equal(slot.items.checkers.at, LATER);
});

test('after school, days off, and Friday choices of its own; days without class come from the Class times page', async () => {
  const s = world();
  const evening = { s1: { start: '17:00', end: '20:00', items: { homework: true } } };
  await save(s, 't_am', { action: 'slots', part: 'free', day: 'every', slots: evening });
  const lunch = { s1: { start: '12:00', end: '12:30', open: { recess: true }, early: true } };
  await save(s, 't_am', { action: 'slots', part: 'free', day: 'off', slots: lunch, seen: MON_1020 }, LATER);
  await code(save(s, 't_am', { action: 'slots', part: 'class', day: 'fri', slots: 'none', seen: LATER }, LATER + 1), 400);
  await save(s, 't_am', { action: 'slots', part: 'class', day: 'fri', slots: { p1: { open: { tools: true } } }, seen: LATER }, LATER + 1);
  const r = record(s);
  assert.equal(r.free.every.s1.items.homework.on, true);
  assert.equal(r.free.off.s1.early, true);
  assert.equal(r.class.fri.p1.open.tools.on, true);
  await save(s, 't_am', { action: 'slots', part: 'class', day: 'fri', slots: null, seen: LATER + 1 }, LATER + 2);
  assert.equal(record(s).class, undefined, 'Friday follows every school day again; nothing else was set');
  await code(save(s, 't_am', { action: 'slots', part: 'class', day: 'every', slots: 'none', seen: LATER + 2 }, LATER + 3), 400);
  await code(save(s, 't_am', { action: 'slots', part: 'free', day: 'fri', slots: 'none', seen: LATER + 2 }, LATER + 3), 400);
  await code(save(s, 't_am', { action: 'slots', part: 'class', day: 'off', slots: recess, seen: LATER + 2 }, LATER + 3), 400);
  await code(save(s, 't_am', { action: 'slots', part: 'class', day: 'every', slots: { p1: { early: true } }, seen: LATER + 2 }, LATER + 3), 400);
  await code(save(s, 't_am', { action: 'slots', part: 'class', day: 'every', slots: { s1: { start: '10:00', end: '11:00' } }, seen: LATER + 2 }, LATER + 3), 400, 'class time has no times of its own');
});

test('only the teachers of the class (both lists), admins and the owner; never a boy, a stranger or a switched-off account', async () => {
  const s = world(), body = { action: 'slots', part: 'class', day: 'every', slots: recess };
  for (const who of ['t_pm', 't_off', 't_half', 'exboss', 'nobody']) await code(save(world(), who, body), 403);
  await code(saveOneLock(s, { uid: 'u_b1', b3StudentId: 'b1' }, Object.assign({ classId: 'am' }, body), MON_1020, TEACHERS_TOO), 403);
  await code(saveOneLock(s, null, Object.assign({ classId: 'am' }, body), MON_1020, TEACHERS_TOO), 401);
  await code(save(s, 't_am', Object.assign({}, body, { classId: 'old' })), 404);
  await code(save(s, 'boss', Object.assign({}, body, { classId: 'nope' })), 404);
  await code(save(s, 't_am', Object.assign({}, body, { classId: '../x' })), 400);
  await save(world(), 'boss', body);
  await saveOneLock(world(), { uid: 'someone', email: OWNER, email_verified: true }, Object.assign({ classId: 'pm' }, body), MON_1020, TEACHERS_TOO);
  await code(saveOneLock(world(), { uid: 'someone', email: OWNER, email_verified: false }, Object.assign({ classId: 'pm' }, body), MON_1020, TEACHERS_TOO), 403);
});

test('it reads only small fields, never the whole class record', async () => {
  const s = world();
  await save(s, 't_am', { action: 'slots', part: 'class', day: 'every', slots: recess });
  await save(s, 't_am', { action: 'openNow', who: 'boys', boys: ['b1'], items: ['checkers'] });
  // The class's members list (name, active: small) is read for the clash warning; never the whole class record or a boy's own record.
  for (const p of s.reads) assert.ok(!/\/classes\/[^/]+$/.test(p) && !/^b3Games\/students\/[^/]+$/.test(p), p);
});

test('bad times, categories and items are refused, and nothing is saved', async () => {
  const bad = [
    { s1: { start: '10:30', end: '10:15' } }, { s1: { start: '25:00', end: '26:00' } }, { s1: { start: '10:00', end: '10:00' } },
    { s1: { start: '10:00', end: '11:00' }, s2: { start: '10:30', end: '12:00' } },
    { s1: { start: '10:00', end: '11:00', open: { games: true } } }, { s1: { start: '10:00', end: '11:00', open: { recess: 'yes' } } },
    { s1: { start: '10:00', end: '11:00', items: { 'not-a-game': true } } }, { s1: { start: '10:00', end: '11:00', items: { 'class-pointer': false } } },
    { '../x': { start: '10:00', end: '11:00' } }, Object.fromEntries(Array.from({ length: 13 }, (_, i) => ['s' + i, { start: String(i + 8).padStart(2, '0') + ':00', end: String(i + 8).padStart(2, '0') + ':30' }])),
    'all', [], { p7: {} }, { b6: {} }, { p1: { open: { games: true } } }, { b1: { items: { 'class-pointer': true } } },
  ];
  for (const slots of bad) {
    const s = world();
    await code(save(s, 't_am', { action: 'slots', part: 'class', day: 'every', slots }), 400);
    assert.equal(record(s), undefined, JSON.stringify(slots));
  }
  const s = world();
  await code(save(s, 't_am', { action: 'slots', part: 'lunch', day: 'every', slots: recess }), 400);
  await code(save(s, 't_am', { action: 'slots', part: 'class', day: 'someday', slots: recess }), 400);
  await code(save(s, 't_am', { action: 'wipe' }), 400);
  await save(s, 't_am', { action: 'slots', part: 'free', day: 'every', slots: { s1: { start: '16:00', end: '24:00', open: { tools: true } } } });
  assert.equal(record(s).free.every.s1.end, '24:00');
});

test('a teacher\'s save is refused if someone else saved after he opened the page; nothing is lost', async () => {
  const s = world();
  await save(s, 't_am', { action: 'slots', part: 'class', day: 'every', slots: recess });
  const before = JSON.stringify(record(s));
  await assert.rejects(saveOneLock(s, { uid: 'boss' }, { classId: 'am', action: 'slots', part: 'class', day: 'every', slots: {}, seen: MON_1020 - 1 }, LATER, TEACHERS_TOO),
    e => e.code === 409 && /Rabbi Am changed this page/.test(e.message));
  await code(saveOneLock(s, { uid: 'boss' }, { classId: 'am', action: 'slots', part: 'class', day: 'every', slots: {} }, LATER, TEACHERS_TOO), 409);
  assert.equal(JSON.stringify(record(s)), before);
  await saveOneLock(s, { uid: 'boss' }, { classId: 'am', action: 'slots', part: 'class', day: 'every', slots: {}, seen: MON_1020 }, LATER, TEACHERS_TOO);
  assert.equal(record(s).class, undefined);
});

test('Open now for the whole class ends with the slot that is running', async () => {
  const s = world();
  await save(s, 't_am', { action: 'slots', part: 'class', day: 'every', slots: { p1: { open: { tools: true } }, b1: {} } });
  const r = await save(s, 't_am', { action: 'openNow', who: 'class', items: ['checkers', 'set'] });
  const ends = Date.UTC(2026, 11, 21, 15, 30);
  assert.equal(r.until, ends);
  assert.deepEqual(record(s).now[r.id], { who: 'class', items: { checkers: true, set: true }, at: MON_1020, until: ends, by: 'Rabbi Am' });
  const o = { emergency: false, classes: { am: timed(record(s)) }, studentId: 'b2' };
  assert.equal(oneLock.isOpen(o, 'checkers', MON_1020), true);
  assert.equal(oneLock.isOpen(o, 'checkers', ends), false, 'it ran out with the slot');
  assert.equal(record(s).changed.at, MON_1020, 'Open now does not count as changing the page');
});

test('simple page: Open now for 5, 10, 15 or 20 minutes, never past the time that is running; a whole group in one tap', async () => {
  const policy = require('../arcade-open-policy.js');
  const recess = policy.ITEMS.map(i => i.id).filter(id => oneLock.categoryOf(id, null, null) === 'recess');
  assert.ok(recess.length > 12, 'the Recess games group is bigger than the old limit of 12');
  for (const at of [MON_1020 - 3600000, MON_1020, MON_1020 + 8 * 3600000]) {
    const plain = await save(world(), 't_am', { action: 'openNow', who: 'class', items: recess }, at);
    for (const minutes of [5, 10, 15, 20]) {
      const s = world();
      const r = await save(s, 't_am', { action: 'openNow', who: 'class', items: recess, minutes }, at);
      assert.equal(r.until, Math.min(plain.until, at + minutes * 60000), `${minutes} min at ${new Date(at).toISOString()}`);
      assert.equal(Object.keys(record(s).now[r.id].items).length, recess.length);
    }
  }
  for (const minutes of [3, 30, 60, '15', -15, 0.5]) await code(save(world(), 't_am', { action: 'openNow', who: 'class', items: ['set'], minutes }), 400);
});

test('one tap closes a group the plan opened, until the time that is running ends; the next tap opens it again; the record stays small', async () => {
  const policy = require('../arcade-open-policy.js');
  const recess = policy.ITEMS.map(i => i.id).filter(id => oneLock.categoryOf(id, null, null) === 'recess');
  const s = world();
  await save(s, 't_am', { action: 'slots', part: 'class', day: 'every', slots: { p1: { open: { recess: true } }, b1: { open: { recess: true } } } });
  const o = () => ({ emergency: false, classes: { am: timed(record(s)) }, studentId: 'b2' });
  assert.equal(oneLock.isOpen(o(), 'checkers', MON_1020), true, 'the plan opens it');
  const shut = await save(s, 't_am', { action: 'openNow', who: 'class', items: recess, on: false }, MON_1020);
  assert.equal(oneLock.isOpen(o(), 'checkers', MON_1020 + 1), false, 'closed now');
  assert.equal(oneLock.evaluate(o(), 'checkers', MON_1020 + 1).reason, 'closed');
  assert.equal(shut.until, Date.UTC(2026, 11, 21, 15, 30), 'it lasts until the time that is running ends');
  assert.equal(oneLock.isOpen(o(), 'checkers', shut.until - 1), false);
  const again = await save(s, 't_am', { action: 'openNow', who: 'class', items: recess }, MON_1020 + 60000);
  assert.equal(oneLock.isOpen(o(), 'checkers', MON_1020 + 60001), true, 'open again');
  assert.deepEqual(Object.keys(record(s).now), [again.id], 'the newer tap replaced the older one');
  await code(save(world(), 't_am', { action: 'openNow', who: 'class', items: ['set'], on: 'no' }), 400);
});

test('open for 5 minutes what the teacher had closed: it closes again after 5 minutes, also when the plan has it open', async () => {
  const s = world();
  await save(s, 't_am', { action: 'slots', part: 'class', day: 'every', slots: { p1: { open: { recess: true } }, b1: { open: { recess: true } } } });
  const open = ms => oneLock.isOpen({ emergency: false, classes: { am: timed(record(s)) }, studentId: 'b2' }, 'checkers', ms);
  const shut = await save(s, 't_am', { action: 'openNow', who: 'class', items: ['checkers'], on: false }, MON_1020);
  const r = await save(s, 't_am', { action: 'openNow', who: 'class', items: ['checkers'], minutes: 5 }, MON_1020 + 60000);
  assert.equal(r.until, MON_1020 + 6 * 60000);
  assert.equal(open(r.until - 1), true);
  assert.equal(open(r.until), false, 'closed again');
  assert.equal(open(shut.until - 1), false);
  // Closing it, or opening it until the end, replaces both: the record stays small.
  const last = await save(s, 't_am', { action: 'openNow', who: 'class', items: ['checkers'] }, MON_1020 + 120000);
  assert.deepEqual(Object.keys(record(s).now), [last.id]);
});

// Owner, 21 Dec 2026 (live bug): opening "Recess games" left most of its games shut, because the Arcade's old per-game
// "Lock game for students" switches (disabledGames) still had them off. Opening games here now takes those per-game locks off.
test('opening a group opens every game in it: the old per-game Arcade locks on those games come off', async () => {
  const policy = require('../arcade-open-policy.js');
  const switches = require('../backend/functions/multiplayer-game-switches-core.cjs');
  const games = cat => policy.ITEMS.map(i => i.id).filter(id => policy.isGame(id) && oneLock.categoryOf(id, null, null) === cat);
  const ids = cat => policy.ITEMS.map(i => i.id).filter(id => oneLock.categoryOf(id, null, null) === cat);
  const s = world(), base = s.data.multiplayerCenter = { workspaces: { 'b3-2026': { classes: { am: {}, pm: {} } } } };
  // Like Firebase: a transaction first runs on an empty copy; giving up there means it never sees the real data (the bug staging found).
  const change = s.change;
  s.change = async (p, mutate) => { const first = mutate(null) || {}; return first.record === undefined ? first : change(p, mutate); };
  const locks = c => base.workspaces['b3-2026'].classes[c].disabledGames;
  const allOff = () => Object.fromEntries(games('recess').concat(games('learning')).map(g => [g, true]));
  base.workspaces['b3-2026'].classes.am.disabledGames = allOff();
  base.workspaces['b3-2026'].classes.pm.disabledGames = allOff();
  // Closing a group leaves the per-game locks alone.
  const shut = await save(s, 't_am', { action: 'openNow', who: 'class', items: ids('recess'), on: false });
  assert.deepEqual(shut.unlocked, []);
  assert.deepEqual(locks('am'), allOff());
  // One tap on Recess games: every recess game comes off; the learning games and the other class keep theirs.
  const r = await save(s, 't_am', { action: 'openNow', who: 'class', items: ids('recess') });
  assert.deepEqual(r.unlocked.sort(), games('recess').sort());
  for (const g of games('recess')) assert.equal(switches.isDisabled(switches.normalize(locks('am')), g), false, g + ' is on again');
  for (const g of games('learning').filter(g => switches.ALL_GAME_KEYS.includes(g))) assert.equal(switches.isDisabled(switches.normalize(locks('am')), g), true, g + ' stays off');
  assert.equal(locks('am').gematria, true);
  assert.deepEqual(locks('pm'), allOff(), 'another class is never touched');
  // Learning games too: then nothing is left and the switch list is removed.
  await save(s, 't_am', { action: 'openNow', who: 'class', items: ids('learning') });
  assert.equal(locks('am'), null);
  // A plan that opens a group, or one game as an exception, takes their per-game locks off as well.
  base.workspaces['b3-2026'].classes.am.disabledGames = allOff();
  const plan = await save(s, 't_am', { action: 'slots', part: 'class', day: 'every', slots: { p1: { open: { learning: true } }, b1: { items: { checkers: true } } } });
  assert.deepEqual(plan.unlocked.sort(), games('learning').concat(['checkers']).sort());
  assert.equal(locks('am').checkers, undefined);
  assert.equal(locks('am').tag, true, 'a game the plan does not open keeps its lock');
  // One game for some boys: that game only.
  const one = await save(s, 't_am', { action: 'openNow', who: 'boys', boys: ['b1'], items: ['tag'] });
  assert.deepEqual(one.unlocked, ['tag']);
  // No per-game locks at all: nothing to do.
  assert.deepEqual((await save(world(), 't_am', { action: 'openNow', who: 'class', items: ids('recess') })).unlocked, []);
});

test('Open now for one boy or a few boys; only boys of this class', async () => {
  const s = world();
  const r = await save(s, 't_am', { action: 'openNow', who: 'boys', boys: ['b1'], items: ['homework'] });
  assert.deepEqual(record(s).now[r.id].boys, { b1: true });
  const o = id => ({ emergency: false, classes: { am: timed(record(s)) }, studentId: id });
  assert.equal(oneLock.isOpen(o('b1'), 'homework', MON_1020), true);
  assert.equal(oneLock.isOpen(o('b2'), 'homework', MON_1020), false);
  for (const boys of [['b3'], ['gone'], ['nobody'], [], ['../x']]) await code(save(world(), 't_am', { action: 'openNow', who: 'boys', boys, items: ['homework'] }), 400);
  for (const items of [[], ['class-pointer'], ['nope'], Array(61).fill('set')]) await code(save(world(), 't_am', { action: 'openNow', who: 'class', items }), 400);
  await code(save(world(), 't_am', { action: 'openNow', who: 'everyone', items: ['set'] }), 400);
  await code(save(world(), 't_pm', { action: 'openNow', who: 'class', items: ['set'] }), 403);
});

test('End now removes one Open now; ended ones are cleared on the next save', async () => {
  const s = world();
  const a = await save(s, 't_am', { action: 'openNow', who: 'class', items: ['set'] });
  const b = await save(s, 't_am', { action: 'openNow', who: 'class', items: ['bingo'] }, MON_1020 + 1);
  await save(s, 't_am', { action: 'endNow', id: a.id }, MON_1020 + 2);
  assert.deepEqual(Object.keys(record(s).now), [b.id]);
  await save(s, 't_am', { action: 'endNow', id: 'n0' }, b.until + 1);
  assert.equal(record(s).now, undefined);
  await code(save(s, 't_am', { action: 'endNow', id: '../x' }), 400);
});

test('the live and staging copies stay the same; the server copy of the one lock is the shared file', () => {
  const read = f => fs.readFileSync(f, 'utf8').replace(/\r/g, '');
  assert.equal(read('backend/functions/one-lock-save-core.cjs'), read('backend/functions-staging/one-lock-save-core.cjs'));
  const shared = read('shared/one-lock.js').replace("require('../arcade-open-policy.js')", "require('./arcade-open-policy.cjs')");
  assert.equal(read('backend/functions/one-lock.cjs'), shared);
  assert.equal(read('backend/functions-staging/one-lock.cjs'), shared);
  const live = read('backend/functions/one-lock-save.js'), staging = read('backend/functions-staging/one-lock-save.js');
  assert.match(live, /cors:\['https:\/\/simchacohen1\.github\.io','https:\/\/sols\.tools','https:\/\/www\.sols\.tools'\]/);
  assert.match(staging, /assertNoProductionFirebaseTarget/);
  assert.match(staging, /cors:STAGING_ORIGINS/);
  assert.ok(/exports\.oneLockSave\s*=\s*require\('\.\/one-lock-save'\)\.oneLockSave;/.test(read('backend/functions/index.js')));
  assert.ok(/exports\.oneLockSave\s*=\s*require\('\.\/one-lock-save'\)\.oneLockSave;/.test(read('backend/functions-staging/index.js')));
});

// Owner, 20 Dec 2026: the new lock goes on for every class, so every teacher may now save for his own classes (it was owner only).
test('open to teachers: a teacher saves for his own class; another class is refused; a boy never', async () => {
  const body = { classId: 'am', action: 'slots', part: 'class', day: 'every', slots: recess };
  const s = world();
  await saveOneLock(s, teacher('t_am'), body, MON_1020, OWNER_ONLY);
  assert.ok(record(s).class.every.b1, 'Rabbi Am saved his own class');
  await code(saveOneLock(world(), teacher('t_am'), Object.assign({}, body, { classId: 'pm' }), MON_1020, OWNER_ONLY), 403);
  await code(saveOneLock(world(), { uid: 'b1', b3StudentId: 'b1' }, body, MON_1020, OWNER_ONLY), 403);
  const read = f => fs.readFileSync(f, 'utf8');
  assert.match(read('backend/functions/one-lock-save-core.cjs'), /^const OWNER_ONLY = false;$/m, 'open to teachers');
  // Both servers pass an owner address (live: the owner; staging: the fictional staging owner), for the owner's switch.
  assert.match(read('backend/functions/one-lock-save.js'), /saveOneLock\(store,identity,req\.body\|\|\{\},Date\.now\(\),\{ownerEmail:'[^']+@[^']+'\}\)/);
  assert.match(read('backend/functions-staging/one-lock-save.js'), /const OWNER_EMAIL='[^']+@[^']+';/);
});

test('the page is for teachers: a boy or nobody sees nothing; a teacher gets his own classes; only the owner gets the site switch', () => {
  const js = fs.readFileSync('one-lock-editor.js', 'utf8'), html = fs.readFileSync('one-lock.html', 'utf8');
  assert.match(js, /var OWNER_EMAIL = '[^']+@[^']+';/);
  assert.match(js, /if \(claims\.b3StudentId\) return notOpen\('This page is for teachers\.'\);/);
  assert.match(js, /var ids = seesAll \? await allClassIds\(\) : await teacherClassIds\(\);/);
  assert.match(js, /box\.hidden = !isOwner \|\| switchOn === null;/);
  assert.match(html, /<body class="closed">/);
  // Until sign-in shows a teacher, nothing of the page shows: no class picker, no answer, no rows, no schedules, no switch.
  assert.match(html, /body\.closed #pickBox,body\.closed #mainView,body\.closed #planView,body\.closed #notYet,body\.closed #switchBox,body\.closed #notes\{display:none!important\}/);
  // The main screen is one big answer, four rows and one small link; Schedules is its own page.
  assert.match(html, /<h2 id="bannerTitle">/);
  assert.match(html, /body:not\(\.plan\) #notYet\{display:none!important\}/, '"Not in use yet" once only on the main screen');
  assert.match(html, /<button type="button" id="pickOne">Open one game for some boys…<\/button>/);
  assert.match(html, /<a id="planLink" href="one-lock\.html\?page=plan">/);
  assert.match(js, /'The site is OPEN for your boys right now' : 'The site is CLOSED for your boys right now'/);
  assert.match(js, /var GROUP_NAME = \{ tools: 'Learning' \};/);
  // Teacher Home links it, pinned first in the sidebar for every teacher.
  assert.match(fs.readFileSync('teacher-home.html', 'utf8'), /side\['whats-open'\]=\{title:"What's open, when",icon:'🔒',href:R\.withClass\('one-lock\.html',id\)\}/);
  assert.match(fs.readFileSync('generate_page_list.py', 'utf8'), /EXCLUDED = \{[^}]*"one-lock\.html"/);
  assert.ok(!fs.readFileSync('all-pages.html', 'utf8').includes('one-lock.html'));
});

// Step 4: b1 is in Am and in Pm. Pm has class 10:00–11:00 (its Class times) on school days and keeps Checkers locked after school, 17:00–20:00.
function twoClasses() {
  const s = world(), m = c => ({ workspaceId: 'b3-2026', classId: c, active: true });
  // Am has no class times here, so at 10:20 only Pm is in class.
  delete s.data.multiplayerCenter.workspaces['b3-2026'].classes.am.schedule;
  s.data.b3Games.students = { b1: { memberships: { 'b3-2026_am': m('am'), 'b3-2026_pm': m('pm') } }, b2: { memberships: { 'b3-2026_am': m('am') } } };
  s.data.b3Games.workspaces['b3-2026'].oneLock = { pm: {
    class: { every: { p1: { open: { tools: { on: true, at: 1, by: 'Rabbi Pm' } } } } },
    free: { every: { s1: { start: '17:00', end: '20:00', items: { checkers: { on: false, at: 1, by: 'Rabbi Pm' } } } } },
  } };
  return s;
}

test('whose hours: Open now does not reach a boy during his other class\'s time, and is refused if it reaches nobody', async () => {
  const s = twoClasses();
  await assert.rejects(save(s, 't_am', { action: 'openNow', who: 'boys', boys: ['b1'], items: ['checkers'] }),
    e => e.code === 409 && e.message === 'A boy has class in Pm until 11:00 AM, so Open now would not reach him. During its own class time, Pm decides.');
  assert.equal(record(s), undefined, 'nothing saved');
  const r = await save(s, 't_am', { action: 'openNow', who: 'class', items: ['checkers'] });
  assert.ok(record(s).now[r.id], 'saved for the class: b2 is reached');
  assert.deepEqual(r.notReached, ['A boy: not reached. He has class in Pm until 11:00 AM.']);
  const o = { emergency: false, studentId: 'b1', classes: { am: timed(record(s)), pm: timed(s.data.b3Games.workspaces['b3-2026'].oneLock.pm, PM_TIMES) } };
  assert.equal(oneLock.isOpen(o, 'checkers', MON_1020), false, 'the one lock agrees: Pm decides now');
  // After Pm's hours the same Open now would reach him: at 11:05 nobody is missed.
  const late = await save(twoClasses(), 't_am', { action: 'openNow', who: 'boys', boys: ['b1'], items: ['checkers'] }, MON_1020 + 45 * 60000);
  assert.deepEqual(late.notReached, []);
});

test('clash warning: the same free time, the other teacher chose the opposite; the save still goes through', async () => {
  const s = twoClasses();
  const evening = { s1: { start: '17:00', end: '20:00', open: { recess: true } } };
  const r = await save(s, 't_am', { action: 'slots', part: 'free', day: 'every', slots: evening });
  assert.ok(record(s).free.every.s1, 'saved');
  assert.deepEqual(r.clashes, ['A boy: in Pm, Rabbi Pm has Checkers locked at that same free time. The newest choice wins.']);
  // No clash when both agree, and none for a class time (that class decides then).
  const agree = { s1: { start: '17:00', end: '20:00', open: { recess: true }, items: { checkers: false } } };
  assert.deepEqual((await save(s, 't_am', { action: 'slots', part: 'free', day: 'every', slots: agree, seen: MON_1020 }, LATER)).clashes, []);
  const classTime = { p1: { open: { recess: true } } };
  assert.deepEqual((await save(twoClasses(), 't_am', { action: 'slots', part: 'class', day: 'every', slots: classTime })).clashes, []);
});

test('clash warning: an Open now in free time against a lock of the other class', async () => {
  const s = twoClasses(), at1730 = MON_1020 + (7 * 60 + 10) * 60000;
  const r = await save(s, 't_am', { action: 'openNow', who: 'boys', boys: ['b1'], items: ['checkers'] }, at1730);
  assert.deepEqual(r.notReached, []);
  assert.deepEqual(r.clashes, ['A boy: in Pm, Rabbi Pm has Checkers locked at that same free time. The newest choice wins.']);
});

test('a boy in one class only, or a class with no other classes: no warnings and no extra reads of other classes', async () => {
  const s = world();
  const r = await save(s, 't_am', { action: 'openNow', who: 'class', items: ['checkers'] });
  assert.deepEqual(r.notReached, []);
  assert.deepEqual(r.clashes, []);
  assert.ok(!s.reads.some(p => /oneLock\/pm|classes\/pm/.test(p)), 'no other class was read');
});

test('wording with real class names: no possessive, the boy is named, and several boys get one plain line', async () => {
  const s = twoClasses();
  s.data.b3Games.students.b2.memberships['b3-2026_pm'] = { workspaceId: 'b3-2026', classId: 'pm', active: true };
  s.data.b3Games.workspaces['b3-2026'].classes.pm.name = 'B3 WT';
  await assert.rejects(save(s, 't_am', { action: 'openNow', who: 'class', items: ['checkers'] }),
    e => e.code === 409 && e.message === 'All of these boys have class in B3 WT right now, so Open now would not reach any of them. During its own class time, that class decides.');
  const r = await save(s, 't_am', { action: 'slots', part: 'free', day: 'every', slots: { s1: { start: '17:00', end: '20:00', open: { recess: true } } } });
  assert.deepEqual(r.clashes, ['A boy, A boy: in B3 WT, Rabbi Pm has Checkers locked at that same free time. The newest choice wins.']);
  for (const line of r.clashes) assert.ok(!/'s |\(\(|\)\)/.test(line), line);
});

// Owner, 22 Dec 2026: "What's open, when" has the lock icon everywhere teachers see it. The bolt stays only for an Open now on the page.
test('"What\'s open, when" has the lock icon in the teacher bar, the sidebar and the page title', () => {
  const read = f => fs.readFileSync(f, 'utf8');
  assert.match(read('one-lock.html'), /<h1 id="title">🔒 What's open, when<\/h1>/);
  const bar = read('teacher-global-controls.js');
  assert.match(bar, /"🔒 What's open, when"/);
  assert.match(bar, /node\.textContent = '🔒';/);
  for (const f of ['one-lock.html', 'teacher-global-controls.js', 'teacher-home.html', 'shared/whats-new.json']) assert.doesNotMatch(read(f), /⚡ What's open|What's open, when",\s*("icon": |icon:')"?⚡/, f);
  const icons = read('shared/teacher-home-icons.js'), of = id => icons.match(new RegExp("'" + id + "': (.*),\\n".replace('\\n', '\\r?\\n')))[1];
  assert.match(of('whats-open'), /stroke="#dbe6f7".*rect\(8, 21, 32, 23, Y, 4\)/, 'a yellow padlock with a light hoop, seen on the dark sidebar');
  assert.match(read('one-lock-editor.js'), /'⚡ ' \+ Object\.keys\(n\.items/, 'an Open now keeps its bolt');
});

test('every change is written down: who, what and when; at most 20, and never a boy by name', async () => {
  const s = world(), go = (body, at) => saveOneLock(s, teacher('t_am'), Object.assign({ classId: 'am' }, body), at, { ownerEmail: OWNER, ownerOnly: false });
  const recessGames = require('../arcade-open-policy.js').ITEMS.map(i => i.id).filter(id => oneLock.categoryOf(id, null, null) === 'recess');
  await go({ action: 'openNow', who: 'class', items: recessGames, on: false }, MON_1020);
  assert.deepEqual(record(s).log.map(x => [x.did, x.what, x.by, x.at, x.who]), [['close', 'Recess games', 'Rabbi Am', MON_1020, 'class']]);
  assert.ok(record(s).log[0].until > MON_1020);
  const r = await go({ action: 'openNow', who: 'boys', boys: ['b1'], items: ['checkers'] }, LATER);
  await go({ action: 'endNow', id: r.id }, LATER + 1000);
  assert.deepEqual(record(s).log.map(x => x.did), ['end', 'open', 'close']);
  assert.ok(!JSON.stringify(record(s).log).includes('b1'), 'no boy in the record');
  for (let i = 0; i < 25; i++) await go({ action: 'openNow', who: 'class', items: ['checkers'], on: i % 2 === 0 }, LATER + 2000 + i);
  assert.equal(record(s).log.length, 20); assert.equal(record(s).log[0].at, LATER + 2024, 'newest first');
});
