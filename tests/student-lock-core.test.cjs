'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../student-lock-core.js');

// Thursday 19 Nov 2026, New York time (EST, UTC-5).
const ny = (hh, mm = 0, dayOffset = 0) => Date.UTC(2026, 10, 19 + dayOffset, hh + 5, mm);
const games = (extra = {}) => ({ days: ['mon', 'tue', 'wed', 'thu'], start: '09:00', end: '15:00', targets: ['@games'], ...extra });
const sched = (name, rules) => ({ name, rules: Object.fromEntries(rules.map((r, i) => ['r' + i, r])) });
const state = (locks, feature, now) => core.evaluate(locks, now)[feature];

test('a weekly schedule locks its features only inside its window, in New York time', () => {
  const locks = { schedules: { t1: sched('Mr. Cohen', [games()]) } };
  assert.equal(state(locks, 'multiplayer-center', ny(8, 59)).locked, false, 'before');
  assert.equal(state(locks, 'multiplayer-center', ny(9, 0)).locked, true, 'at the start');
  assert.equal(state(locks, 'game-show', ny(14, 59)).locked, true, 'a game in the group');
  assert.equal(state(locks, 'multiplayer-center', ny(15, 0)).locked, false, 'the end is not locked');
  assert.equal(state(locks, 'gematria', ny(10)).locked, false, 'a feature outside the group');
  assert.equal(state(locks, 'multiplayer-center', ny(10, 0, 1)).locked, false, 'Friday is not in Mon to Thu');
  const s = state(locks, 'multiplayer-center', ny(10));
  assert.equal(s.kind, 'schedule'); assert.equal(s.teacherName, 'Mr. Cohen'); assert.equal(s.until, ny(15));
});

test('a window that runs past midnight covers the early morning of the next day', () => {
  const locks = { schedules: { t1: sched('T', [{ days: ['thu'], start: '22:00', end: '06:00', targets: ['*'] }]) } };
  assert.equal(state(locks, 'gematria', ny(23)).locked, true);
  assert.equal(state(locks, 'gematria', ny(5, 0, 1)).locked, true, 'Friday 5:00 belongs to Thursday night');
  assert.equal(state(locks, 'gematria', ny(6, 0, 1)).locked, false);
  assert.equal(state(locks, 'gematria', ny(5, 0)).locked, false, 'Thursday 5:00 does not (Wednesday night is not listed)');
  assert.equal(state(locks, 'gematria', ny(23)).until, ny(6, 0, 1), 'the end is tomorrow morning');
});

test('a student follows ALL his teachers: any teacher scheduling it locked locks it', () => {
  const locks = { schedules: { t1: sched('A', [games({ days: ['fri'] })]), t2: sched('B', [{ days: ['thu'], start: '10:00', end: '11:00', targets: ['multiplayer-center'] }]) } };
  const s = state(locks, 'multiplayer-center', ny(10, 30));
  assert.equal(s.locked, true); assert.equal(s.teacherName, 'B');
  assert.equal(state(locks, 'game-show', ny(10, 30)).locked, false, "B locks only the arcade; A's rule is Fridays");
  const both = { schedules: { t1: sched('A', [games()]), t2: sched('B', [games({ end: '16:00' })]) } };
  const b = state(both, 'game-show', ny(10));
  assert.equal(b.schedules.length, 2); assert.equal(b.until, ny(16), 'it stays locked until the later of the two ends');
});

test('the teacher switch locks until switched back; a temporary override beats the switch and the schedules', () => {
  const base = { features: { 'multiplayer-center': { locked: true } }, schedules: { t1: sched('A', [games()]) } };
  assert.equal(state(base, 'multiplayer-center', ny(20)).kind, 'manual');
  const open = { ...base, overrides: { 'multiplayer-center': { state: 'open', until: ny(10, 15), byName: 'Mr. A', label: '15 min' } } };
  const s = state(open, 'multiplayer-center', ny(10));
  assert.deepEqual([s.locked, s.kind, s.until, s.byName], [false, 'override-open', ny(10, 15), 'Mr. A']);
  assert.equal(state(open, 'multiplayer-center', ny(10, 15)).locked, true, 'when time runs out the schedules (and switch) take over again');
  assert.equal(state(open, 'multiplayer-center', ny(10, 15)).kind, 'manual');
  const locked = { overrides: { '*': { state: 'locked', until: ny(11) } } };
  assert.equal(state(locked, 'gematria', ny(10)).kind, 'override-locked');
  assert.equal(state(locked, 'gematria', ny(11)).locked, false);
});

test('the most specific override wins: a feature beats its group, which beats "all"', () => {
  const locks = { overrides: { '*': { state: 'locked', until: ny(12) }, '@games': { state: 'open', until: ny(12) }, 'game-show': { state: 'locked', until: ny(12) } } };
  assert.equal(state(locks, 'gematria', ny(10)).locked, true, 'all locked');
  assert.equal(state(locks, 'multiplayer-center', ny(10)).locked, false, 'the games group is opened');
  assert.equal(state(locks, 'game-show', ny(10)).locked, true, 'but this one game is locked again');
});

test('a student in two classes is locked if either class locks it', () => {
  const a = { features: { gematria: { locked: true } } }, b = {};
  const result = core.evaluateStudent([b, a], ny(10));
  assert.equal(result.gematria.locked, true); assert.equal(result.chazara.locked, false);
  assert.equal(core.evaluateStudent([], ny(10)).gematria.locked, false, 'no class data: nothing locked');
  // An override in one class does not unlock what the other class locks.
  const over = { overrides: { gematria: { state: 'open', until: ny(12) } } };
  assert.equal(core.evaluateStudent([over, a], ny(10)).gematria.locked, true);
});

test('who has the class: the scheduled teacher; else the one who opened it most recently', () => {
  const locks = { schedules: { t1: sched('A', [games()]), t2: sched('B', []) }, opened: { t1: ny(8), t2: ny(9, 30) } };
  assert.deepEqual(core.holderOf(locks, ['t1', 't2'], ny(10)), { uid: 't1', why: 'scheduled' }, 'A is scheduled now even though B opened it later');
  assert.deepEqual(core.holderOf(locks, ['t1', 't2'], ny(16)), { uid: 't2', why: 'opened' }, 'nothing scheduled: B opened last');
  const clash = { schedules: { t1: sched('A', [games()]), t2: sched('B', [games()]) }, opened: { t1: ny(9), t2: ny(9, 5) } };
  assert.equal(core.holderOf(clash, ['t1', 't2'], ny(10)).uid, 't2', 'two scheduled: the most recent opener');
  assert.equal(core.holderOf({}, ['t1'], ny(10)), null, 'nobody ever opened it');
  assert.equal(core.holderOf({ opened: { gone: ny(9) } }, ['t1'], ny(10)), null, 'someone no longer teaching the class never holds it');
});

test('"until end of class" is the end of the holder\'s own schedule line, else 45 minutes', () => {
  const locks = { schedules: { t1: sched('A', [games()]) } };
  assert.deepEqual(core.endOfClass(locks, 't1', ny(10)), { until: ny(15), fromSchedule: true });
  const d = core.endOfClass(locks, 't1', ny(16));
  assert.deepEqual([d.fromSchedule, d.until], [false, ny(16) + 45 * 60000]);
});

test('saved schedule lines are checked and cleaned', () => {
  const ok = core.normalizeRules([{ days: ['mon', 'mon', 'xyz', 'tue'], start: '09:00', end: '15:00', targets: ['@games', 'nope', '*'], label: 'Games' }]);
  assert.deepEqual(ok.r1, { days: ['mon', 'tue'], start: '09:00', end: '15:00', targets: ['@games', '*'], label: 'Games' });
  assert.throws(() => core.normalizeRules([{ days: [], start: '09:00', end: '15:00', targets: ['*'] }]), /at least one day/);
  assert.throws(() => core.normalizeRules([{ days: ['mon'], start: '9:00', end: '15:00', targets: ['*'] }]), /Times/);
  assert.throws(() => core.normalizeRules([{ days: ['mon'], start: '09:00', end: '09:00', targets: ['*'] }]), /differ/);
  assert.throws(() => core.normalizeRules([{ days: ['mon'], start: '09:00', end: '10:00', targets: ['nope'] }]), /what to lock/);
  assert.throws(() => core.normalizeRules(Array.from({ length: 21 }, () => games())), /At most/);
});

test('every student tool the site already knows is in the lock catalog', () => {
  const policy = require('../backend/functions/student-tool-policy.js');
  const known = new Set(core.FEATURES.map(f => f.id));
  const alias = { gallery: 'class-gallery', tag: 'class-gallery', rashi: 'rashi-letters' };
  for (const id of policy.studentActivities) assert.ok(known.has(alias[id] || id), id + ' is missing from student-lock-core.js FEATURES');
  assert.ok(known.has('multiplayer-center'), 'the Arcade has its own switch');
});

// ---- a tool that opens by itself on a weekly window ----
const win = (days, start, end) => ({ openSchedules: { 'chayus-meter': { rules: { r1: { days, start, end } } } } });
const SCHOOL = ['mon', 'tue', 'wed', 'thu', 'fri'];

test('an open window opens its tool even when it is locked by hand or by a schedule, and only inside the window', () => {
  const locks = { ...win(SCHOOL, '08:45', '09:45'), features: { 'chayus-meter': { locked: true } }, schedules: { t1: sched('T', [{ days: SCHOOL, start: '00:00', end: '23:59', targets: ['*'] }]) } };
  assert.equal(state(locks, 'chayus-meter', ny(8, 44)).locked, true, 'before the window it follows the normal lock');
  const inside = state(locks, 'chayus-meter', ny(8, 45));
  assert.equal(inside.locked, false); assert.equal(inside.kind, 'scheduled-open'); assert.equal(inside.until, ny(9, 45));
  assert.equal(state(locks, 'chayus-meter', ny(9, 44)).locked, false);
  assert.equal(state(locks, 'chayus-meter', ny(9, 45)).locked, true, 'the end is locked again');
  assert.equal(state(locks, 'gematria', ny(9, 0)).locked, true, 'other tools are not opened by it');
  assert.equal(state(locks, 'chayus-meter', ny(9, 0, 2)).locked, true, 'Saturday is not a school day');
  assert.match(core.describe(inside), /Open on its schedule until 9:45/);
});

test('a teacher can still lock the tool by hand inside its window (a temporary locked override wins)', () => {
  const locks = { ...win(SCHOOL, '08:45', '09:45'), overrides: { 'chayus-meter': { state: 'locked', until: ny(9, 45), byName: 'T' } } };
  assert.equal(state(locks, 'chayus-meter', ny(9, 0)).locked, true);
  assert.equal(state(locks, 'chayus-meter', ny(9, 50)).locked, false, 'outside the window with no lock it is simply open');
  assert.equal(state(win(SCHOOL, '08:45', '09:45'), 'chayus-meter', ny(8, 50, 1)).kind, 'scheduled-open', 'next day it opens again');
});

test('built-in B3 ET / B3 WT times apply until a teacher saves their own; off and other classes are respected', () => {
  const locked = { features: { 'chayus-meter': { locked: true } } };
  const et = core.withDefaults(locked, 'et'), wt = core.withDefaults(locked, 'wt');
  assert.equal(state(et, 'chayus-meter', ny(9, 0)).locked, false); assert.equal(state(et, 'chayus-meter', ny(9, 45)).locked, true); assert.equal(state(et, 'chayus-meter', ny(12, 30)).locked, true);
  assert.equal(state(wt, 'chayus-meter', ny(12, 19)).locked, true); assert.equal(state(wt, 'chayus-meter', ny(12, 20)).locked, false);
  assert.equal(state(wt, 'chayus-meter', ny(13, 9)).locked, false); assert.equal(state(wt, 'chayus-meter', ny(13, 10)).locked, true);
  assert.equal(state(wt, 'chayus-meter', ny(9, 0)).locked, true, 'WT is not open at ET time');
  assert.equal(state(wt, 'chayus-meter', ny(12, 30, 1)).locked, false, 'Friday is a school day');
  assert.equal(state(core.withDefaults(locked, 'ZZ'), 'chayus-meter', ny(9, 0)).locked, true, 'another class has no built-in window');
  const off = core.withDefaults({ ...locked, openSchedules: { 'chayus-meter': { off: true } } }, 'et');
  assert.equal(state(off, 'chayus-meter', ny(9, 0)).locked, true, 'turned off');
  const changed = core.withDefaults({ openSchedules: { 'chayus-meter': { rules: { r1: { days: ['thu'], start: '10:00', end: '10:30' } } } } }, 'et');
  assert.equal(state(changed, 'chayus-meter', ny(9, 0)).kind, 'open'); assert.equal(state(changed, 'chayus-meter', ny(10, 10)).kind, 'scheduled-open');
});

test('open rules are checked', () => {
  assert.throws(() => core.normalizeOpenRules([{ days: [], start: '09:00', end: '10:00' }]), /day/);
  assert.throws(() => core.normalizeOpenRules([{ days: ['mon'], start: '9', end: '10:00' }]), /Times/);
  assert.throws(() => core.normalizeOpenRules([{ days: ['mon'], start: '09:00', end: '09:00' }]), /differ/);
  assert.deepEqual(core.normalizeOpenRules([{ days: ['mon', 'mon', 'x'], start: '09:00', end: '10:00' }]), { r1: { days: ['mon'], start: '09:00', end: '10:00' } });
});

// ---- Davening lock enforcement (a hand lock inside the open window must take boys off the page) ----
test('Davening WT: a hand lock saved inside the 12:20-1:10 window locks it at once, even with no override written', () => {
  const at = ny(12, 40);
  const locks = core.withDefaults({ features: { 'chayus-meter': { locked: true, at } } }, 'wt');
  assert.equal(state(locks, 'chayus-meter', ny(12, 30)).locked, false, 'a lock saved later does not reach back before it was saved');
  assert.equal(state(locks, 'chayus-meter', ny(12, 40)).locked, true, 'locked the moment it was saved');
  assert.equal(state(locks, 'chayus-meter', ny(13, 0)).locked, true, 'stays locked to the end of the window');
  assert.equal(state(locks, 'chayus-meter', ny(13, 10)).locked, true, 'and after it');
  const early = core.withDefaults({ features: { 'chayus-meter': { locked: true, at: ny(9, 0) } } }, 'wt');
  assert.equal(state(early, 'chayus-meter', ny(12, 30)).locked, false, 'a lock from before the window still lets the daily window open (existing rule)');
  const next = core.withDefaults({ features: { 'chayus-meter': { locked: true, at: ny(12, 40) } } }, 'wt');
  assert.equal(state(next, 'chayus-meter', ny(12, 30, 1)).locked, false, "yesterday's lock does not shut tomorrow's window");
});

test('Davening ET and WT pages and Chayus Meter are gated by the chayus-meter lock and re-check often', () => {
  const fs = require('node:fs');
  for (const page of ['davening_student_app_et/index.html', 'davening_student_app_wt/index.html', 'chayus-meter/index.html']) {
    assert.match(fs.readFileSync(page, 'utf8'), /student-lock\.js[^"]*"[^>]*data-feature="chayus-meter"/, page + ' uses the chayus-meter lock');
  }
  const lock = fs.readFileSync('student-lock.js', 'utf8');
  assert.match(lock, /setInterval\(function \(\) \{ if \(document\.visibilityState !== 'hidden'\) refreshLocks\(\); \}, (5|10)000\)/, 'visible tab re-reads the locks every few seconds');
  assert.ok(core.FEATURES.some(f => f.id === 'chayus-meter'), 'the key the teacher panel writes exists');
});
