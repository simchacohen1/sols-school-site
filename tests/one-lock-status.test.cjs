'use strict';
// One lock, step 6 (docs/ONE-LOCK-PLAN.md): what the boys' pages and the teacher bar are told is open right now (oneLockStatus), and the
// owner's "Turn off the new lock" switch (owner, 20 Dec 2026). The pages show exactly what the server checks: both come from
// shared/one-lock.js through one-lock-server.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { statusOf } = require('../backend/functions/one-lock-status-core.cjs');
const { saveOneLock } = require('../backend/functions/one-lock-save-core.cjs');
const server = require('../backend/functions/one-lock-server.cjs');

const W = 'b3-2026';
const OWNER = 'owner@example.test';
// Monday 14 Dec 2026, New York (EST = UTC-5).
const at = (hh, mm) => Date.UTC(2026, 11, 14, hh + 5, mm);
const yes = () => ({ on: true, at: 1, by: 'Rabbi A' });
const get = data => async p => String(p).split('/').filter(Boolean).reduce((v, k) => v?.[k], data) ?? null;
const TIMES_A = { mon: { a: { start: '09:00', end: '10:00' } } };
const TIMES_B = { mon: { a: { start: '13:00', end: '14:00' } } };

// Avi is in two classes: grade3 (9-10) and grade4 (1-2). Rabbi A teaches grade3.
function school({ on = true, a = null, b = null, settings = {} } = {}) {
  const d = {
    b3Games: {
      siteSettings: settings,
      admins: {},
      workspaces: { [W]: {
        oneLockSwitch: { on },
        oneLock: { grade3: a, grade4: b },
        teachers: { rabbiA: { active: true, name: 'Rabbi A', classIds: { grade3: true } } },
        classes: { grade3: { name: 'Grade 3', active: true, teacherIds: { rabbiA: true } }, grade4: { name: 'Grade 4', active: true, teacherIds: {} } },
      } },
      students: { avi: { memberships: { [W + '_grade3']: { workspaceId: W, classId: 'grade3', active: true }, [W + '_grade4']: { workspaceId: W, classId: 'grade4', active: true } } } },
    },
    multiplayerCenter: { workspaces: { [W]: { classes: { grade3: { schedule: { days: TIMES_A } }, grade4: { schedule: { days: TIMES_B } } } } } },
  };
  const store = { get: get(d), change: async (p, mutate) => {
    const keys = p.split('/'), last = keys.pop(), parent = keys.reduce((v, k) => (v[k] = v[k] || {}), d);
    const out = mutate(parent[last] == null ? null : JSON.parse(JSON.stringify(parent[last])));
    if (out && out.record !== undefined) parent[last] = out.record;
    return out;
  } };
  return { d, store };
}
const boy = { uid: 'u-avi', b3StudentId: 'avi', b3ClassId: 'grade3' };
const teacher = { uid: 'rabbiA', email: 'a@example.test', email_verified: true };
const owner = { uid: 'own', email: OWNER, email_verified: true };
const opts = { ownerEmail: OWNER };

test('switch off: the pages are told the old locks are in charge; the teacher\'s page also gets a preview of what it would say', async () => {
  const { store } = school({ on: false });
  assert.deepEqual(await statusOf(store, boy, {}, at(9, 30), opts), { on: false });
  const t = await statusOf(store, teacher, { classId: 'grade3' }, at(9, 30), opts);
  assert.equal(t.on, false);
  assert.deepEqual(Object.keys(t).sort(), ['on', 'preview']);
  assert.equal(t.preview.on, true, 'the preview is what the new lock would say');
  assert.deepEqual(t.preview.open, ['class-pointer'], 'nothing chosen yet: everything closed except Class Pointer');
});

test('everything is closed by default; Class Pointer is always open', async () => {
  const { store } = school();
  for (const t of [at(9, 30), at(12, 0), at(13, 30), at(20, 0)]) {
    const s = await statusOf(store, boy, {}, t, opts);
    assert.equal(s.on, true);
    assert.deepEqual(s.open, ['class-pointer'], new Date(t).toISOString());
  }
});

test('a boy in two classes: each class decides in its own class time, and the page is told the same as the server checks', async () => {
  const a = { class: { every: { p1: { open: { learning: yes() } } } } };
  const b = { class: { every: { p1: { open: { recess: yes() } } } } };
  const { store } = school({ a, b });
  const morning = await statusOf(store, boy, {}, at(9, 30), opts);
  assert.ok(morning.open.includes('shorashim') && !morning.open.includes('checkers'), 'grade3 time: learning games');
  assert.ok(morning.open.includes('multiplayer-center'), 'the Arcade hub is open while a game is');
  assert.equal(morning.closes.shorashim, at(10, 0), 'it says when it closes');
  assert.deepEqual(morning.classIds.sort(), ['grade3', 'grade4']);
  const afternoon = await statusOf(store, boy, {}, at(13, 30), opts);
  assert.ok(afternoon.open.includes('checkers') && !afternoon.open.includes('shorashim'), 'grade4 time: recess games');
  for (const t of [at(9, 30), at(13, 30), at(11, 0)]) {
    const s = await statusOf(store, boy, {}, t, opts);
    for (const item of ['shorashim', 'checkers', 'chazara', 'my-island', 'multiplayer-center']) {
      const v = await server.forBoy(store, { workspaceId: W, studentId: 'avi', classId: 'grade3', item, now: t });
      assert.equal(s.open.includes(item), v.open, `${item} at ${new Date(t).toISOString()}: page and server agree`);
    }
  }
});

test('a page can ask about its own item (a Lab tool) and the answer for it is the server\'s', async () => {
  const { store } = school();
  const s = await statusOf(store, boy, { items: ['lab-abcdefgh1', '../bad', 'x'.repeat(200)] }, at(9, 30), opts);
  assert.equal(s.open.includes('lab-abcdefgh1'), false);
});

test('the emergency lock closes everything but Class Pointer, on the pages too', async () => {
  const a = { class: { every: { p1: { open: { learning: yes(), tools: yes() } } } } };
  const { store } = school({ a, settings: { siteEnabled: false } });
  const s = await statusOf(store, boy, {}, at(9, 30), opts);
  assert.equal(s.emergency, true);
  assert.deepEqual(s.open, ['class-pointer']);
});

test('a teacher sees his own class only; a boy can never ask about a class', async () => {
  const a = { class: { every: { p1: { open: { tools: yes() } } } } };
  const { store } = school({ a });
  const s = await statusOf(store, teacher, { classId: 'grade3' }, at(9, 30), opts);
  assert.ok(s.open.includes('chazara'));
  assert.equal(s.owner, undefined, 'a teacher is not the owner');
  await assert.rejects(statusOf(store, teacher, { classId: 'grade4' }, at(9, 30), opts), /not a teacher of this class/);
  const asBoy = await statusOf(store, boy, { classId: 'grade4' }, at(9, 30), opts);
  assert.deepEqual(asBoy.classIds.sort(), ['grade3', 'grade4'], 'a boy always gets his own answer, whatever he asks');
  await assert.rejects(statusOf(store, null, {}, at(9, 30), opts), /sign in/);
});

test('the owner sees the switch; only the owner can turn the new lock on or off (one tap back to the old locks)', async () => {
  const { d, store } = school({ on: true });
  d.b3Games.workspaces[W].oneLockSwitch.testClasses = { 'TEST-X': true };
  const s = await statusOf(store, owner, {}, at(9, 30), opts);
  assert.equal(s.owner, true);
  assert.equal(s.switch.on, true);
  for (const who of [teacher, boy, { uid: 'adm', email: 'adm@example.test', email_verified: true }, { uid: 'x', email: OWNER, email_verified: false }]) {
    if (who.uid === 'adm') d.b3Games.admins.adm = { active: true };
    await assert.rejects(saveOneLock(store, who, { action: 'switch', on: false }, at(9, 30), opts), /Only the owner/);
  }
  assert.equal(d.b3Games.workspaces[W].oneLockSwitch.on, true, 'nobody else changed it');
  await assert.rejects(saveOneLock(store, owner, { action: 'switch', on: 'no' }, at(9, 30), opts), /on or off/);
  assert.deepEqual(await saveOneLock(store, owner, { action: 'switch', on: false }, at(9, 30), opts), { ok: true, on: false });
  assert.equal(await server.isOn(store, W, 'grade3'), false, 'off at once: the server is back on the old locks');
  assert.deepEqual(await statusOf(store, boy, {}, at(9, 30), opts), { on: false }, 'and so are the pages');
  assert.deepEqual(d.b3Games.workspaces[W].oneLockSwitch.testClasses, { 'TEST-X': true }, 'test classes are kept');
  await saveOneLock(store, owner, { action: 'switch', on: true }, at(9, 31), opts);
  assert.equal(await server.isOn(store, W, 'grade3'), true);
});

test('the page is open to every teacher for his own classes (owner, 20 Dec 2026)', async () => {
  const { d, store } = school();
  const r = await saveOneLock(store, teacher, { action: 'slots', classId: 'grade3', part: 'class', day: 'every', slots: { p1: { open: { tools: true } } } }, at(9, 30), opts).catch(e => e);
  assert.doesNotMatch(String(r && r.message), /not open to teachers/);
  await assert.rejects(saveOneLock(store, teacher, { action: 'slots', classId: 'grade4', part: 'class', day: 'every', slots: {} }, at(9, 30), opts), /not a teacher of this class/);
  void d;
});

test('the live and staging copies of the status code are the same', () => {
  for (const f of ['one-lock-status-core.cjs', 'one-lock-server.cjs', 'one-lock-save-core.cjs']) {
    assert.equal(fs.readFileSync(path.join(__dirname, '../backend/functions', f), 'utf8').replace(/\r\n/g, '\n'), fs.readFileSync(path.join(__dirname, '../backend/functions-staging', f), 'utf8').replace(/\r\n/g, '\n'), f);
  }
});
