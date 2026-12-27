'use strict';
// The one lock (shared/one-lock.js, docs/ONE-LOCK-PLAN.md): one test for every rule the owner set on 17 Dec 2026.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const L = require('../shared/one-lock.js'), policy = require('../arcade-open-policy.js');

const ny = (t, day = '14') => Date.parse(`2026-12-${day}T${t}:00-05:00`);   // the 14th is a Monday, the 18th a Friday, the 20th a Sunday
const on = (at = 1, by = '') => ({ on: true, at, by }), off = (at = 1, by = '') => ({ on: false, at, by });
const slot = (start, end, open, items, extra) => ({ start, end, ...(open && { open }), ...(items && { items }), ...extra });
const boy = (classes, extra) => ({ emergency: false, studentId: 's1', classes, ...extra });
const open = (o, item, t, day) => L.isOpen(o, item, ny(t, day));
const why = (o, item, t, day) => L.evaluate(o, item, ny(t, day)).reason;

// A morning class: davening, class, recess, class again after a gap, and Homework in the evening.
const MORNING = {
  class: { every: {
    a: slot('08:45', '09:15', { davening: on() }),
    b: slot('09:15', '10:15', { tools: on() }, { chazara: off(), gematria: on() }),
    c: slot('10:15', '10:30', { learning: on(), recess: on() }, { checkers: off() }),
    d: slot('10:40', '12:00')
  } },
  free: { every: { e: slot('17:00', '20:00', null, { homework: on() }) }, off: { x: slot('10:00', '12:00', { recess: on() }) } }
};
const AFTERNOON = { class: { every: { a: slot('12:30', '15:00', { tools: on() }), b: slot('15:00', '15:30', { recess: on() }) } } };
const only = boy({ am: MORNING }), both = boy({ am: MORNING, pm: AFTERNOON });

test('everything is locked when no teacher opened anything; Class Pointer always works', () => {
  for (const record of [null, {}, { class: {}, free: {} }]) for (const t of ['07:00', '10:00', '21:00']) {
    assert.deepEqual(L.openItems(boy({ c: record }), ny(t), ['lab-abcdefgh1']), ['class-pointer']);
  }
});
test('a slot opens its category for its own time only, and does not open the others', () => {
  for (const [item, t, yes] of [['davening', '08:44', false], ['davening', '08:45', true], ['chayus-meter', '09:14', true], ['davening', '09:15', false],
    ['halacha', '09:00', false], ['halacha', '09:15', true], ['checkers', '09:30', false], ['uno-style', '10:15', true], ['shorashim', '10:29', true], ['uno-style', '10:30', false]]) assert.equal(open(only, item, t), yes, item + ' ' + t);
});
test('one item can be an exception, both ways', () => {
  assert.equal(why(only, 'checkers', '10:20'), 'closed');
  assert.equal(open(only, 'reversi', '10:20'), true);
  assert.equal(open(only, 'chazara', '09:30'), false, 'all tools except Chazara');
  assert.equal(why(only, 'gematria', '09:30'), 'exception', 'no learning games, only Gematria');
  assert.equal(open(only, 'shorashim', '09:30'), false);
});
test('categories: every item a boy can use has one; a game moves with the class, then the school; a new game follows its category', () => {
  const ids = L.CATEGORIES.map(c => c.id);
  for (const item of policy.ITEMS) if (item.id !== 'class-pointer') assert.ok(ids.includes(L.categoryOf(item.id)), item.id);
  assert.equal(L.categoryOf('checkers'), 'recess');
  assert.equal(L.categoryOf('checkers', null, { checkers: 'learning' }), 'learning');
  assert.equal(L.categoryOf('checkers', { groups: { checkers: 'recess' } }, { checkers: 'learning' }), 'recess');
  assert.equal(L.categoryOf('my-island'), 'recess', 'a tools slot in class does not open My Island');
  assert.equal(L.categoryOf('lab-abcdefgh1'), 'tools');
  assert.equal(open(boy({ am: { ...MORNING, groups: { 'uno-style': 'learning' } } }), 'uno-style', '10:20'), true);
});
test('set once: the same slots every school day, next week and next month; a day with its own slots uses those', () => {
  for (const day of ['14', '15', '16', '17', '18', '21']) assert.equal(open(only, 'davening', '09:00', day), true, day);
  assert.equal(L.isOpen(only, 'davening', Date.parse('2027-06-01T09:00:00-04:00')), true, 'June, summer time');
  const friday = boy({ am: { ...MORNING, class: { ...MORNING.class, fri: { a: slot('09:00', '11:00', { recess: on() }) } } } });
  assert.equal(open(friday, 'davening', '09:00', '18'), false);
  assert.equal(open(friday, 'checkers', '09:00', '18'), true);
  assert.equal(open(friday, 'homework', '18:00', '18'), true, 'the evening slot stays on Friday');
  assert.equal(open(friday, 'davening', '09:00', '17'), true);
});
test('a closed moment between two slots is still class time of that class', () => {
  assert.deepEqual(L.decides(only, ny('10:35')), { kind: 'class', classIds: ['am'] });
  assert.equal(why(only, 'halacha', '10:35'), 'not-opened');
  assert.equal(L.decides(only, ny('12:00')).kind, 'free');
});
test('in the hours of one class only that class decides: the morning teacher cannot open anything in the afternoon class', () => {
  const am = { ...MORNING, free: { every: { z: slot('12:00', '20:00', { recess: on(99) }, null, { early: true }) } }, now: { n: { who: 'class', items: { checkers: true }, at: 99, until: ny('20:00') } } };
  assert.equal(open(boy({ am, pm: AFTERNOON }), 'checkers', '13:00'), false);
  assert.equal(open(boy({ am }), 'checkers', '13:00'), true, 'a boy of the morning class only');
  assert.equal(open(both, 'halacha', '13:00'), true, 'the afternoon teacher opened his tools');
});
test('two classes at the same hour: open only when both opened it', () => {
  const early = { class: { every: { a: slot('09:15', '11:00', { recess: on(), tools: on() }) } } }, o = boy({ am: MORNING, x: early });
  assert.equal(open(o, 'halacha', '09:30'), true);
  assert.equal(open(o, 'chazara', '09:30'), false, 'the first class closed it');
  assert.equal(open(o, 'gematria', '09:30'), false, 'the second class did not open it');
  assert.equal(L.evaluate(o, 'gematria', ny('09:30')).classId, 'x');
  assert.equal(open(o, 'reversi', '10:20'), true);
  assert.equal(open(boy({ am: MORNING, x: { ...early, now: { n: { who: 'class', items: { shorashim: true }, at: 9, until: ny('11:00') } } } }), 'shorashim', '09:30'), false, 'one Open now is not enough');
});
test('an after-school slot waits until all of his classes are done; between his classes is free time', () => {
  const am = { ...MORNING, free: { every: { e: slot('12:00', '20:00', { recess: on() }) } } }, o = boy({ am, pm: AFTERNOON });
  assert.equal(open(boy({ am }), 'checkers', '12:10'), true);
  assert.equal(open(o, 'checkers', '12:10'), false, 'the afternoon class is still to come');
  assert.deepEqual(L.decides(o, ny('12:10')), { kind: 'free', classIds: ['am', 'pm'] });
  assert.equal(open(o, 'uno-style', '15:29'), true);
  assert.equal(open(o, 'homework', '15:29'), false);
  assert.equal(open(o, 'checkers', '15:30'), true);
  const lunch = { ...am, free: { every: { e: slot('12:00', '12:30', { recess: on() }, null, { early: true }) } } };
  assert.equal(open(boy({ am: lunch, pm: AFTERNOON }), 'checkers', '12:10'), true, 'a slot made for before and between classes');
});
// Owner, 22 Dec 2026 (live bug): B3 ET's "After school" time 6:30-8:45 AM was saved, and the site stayed closed before class.
test('a free time before his first class counts (before school); between his classes it still waits', () => {
  const times = { mon: { a: { start: '08:45', end: '10:17' }, b: { start: '12:44', end: '15:17' } } };
  const plan = { class: { every: { p1: { items: { homework: on() } } } }, free: { every: {
    s1: slot('15:18', '21:44', { learning: on(), tools: on() }), s2: slot('06:30', '08:45', { learning: on(), tools: on() }) } } };
  const et = L.withTimes(plan, times), o = boy({ et });
  for (const [t, want] of [['06:29', false], ['06:30', true], ['08:44', true], ['08:45', false], ['15:17', false], ['15:18', true], ['21:44', false]]) {
    assert.equal(open(o, 'chazara', t), want, t);
    assert.equal(open(o, 'shorashim', t), want, t);
  }
  assert.equal(open(o, 'checkers', '07:00'), false, 'only what the plan opened');
  assert.equal(L.closesAt(o, 'chazara', ny('07:00')), ny('08:45'));
  // An afternoon class's morning time (B3 WT, 6:01 AM-12:20 PM): open for its own boys until class, but it waits for a boy whose
  // morning class has begun: that class decides during it, and between the two it is not before school any more.
  const wt = { class: { every: { a: slot('12:20', '18:47') } }, free: { every: { s: slot('06:01', '12:20', { tools: on() }) } } };
  for (const [t, want] of [['07:00', true], ['12:19', true], ['12:20', false]]) assert.equal(open(boy({ wt }), 'chazara', t), want, t);
  const early = { class: { every: { a: slot('08:45', '11:00') } } }, two = boy({ early, wt });
  for (const [t, want] of [['07:00', true], ['09:00', false], ['11:30', false]]) assert.equal(open(two, 'chazara', t), want, 'two classes ' + t);
});
test('free time: the newest choice wins for a boy in both classes, only for him; "never opened" is no choice', () => {
  const games = (choice) => ({ free: { every: { e: slot('17:00', '20:00', { recess: choice }) } } });
  assert.equal(open(boy({ a: games(on(5)), b: games(off(9)) }), 'checkers', '18:00'), false);
  assert.equal(open(boy({ a: games(on(9)), b: games(off(5)) }), 'checkers', '18:00'), true);
  assert.equal(open(boy({ a: games(on(5)), b: games(off(5)) }), 'checkers', '18:00'), false, 'the same moment: closed');
  assert.equal(open(boy({ a: games(on(5)), b: null }), 'checkers', '18:00'), true);
  assert.equal(open(boy({ a: games(on(5)) }), 'checkers', '18:00'), true, 'a boy who is not in the other class');
});
test('days off: weekends, a weekday without class and "No school today" use the days-off slots; the next day is normal again', () => {
  for (const day of ['19', '20']) { assert.equal(open(only, 'checkers', '11:00', day), true, day); assert.equal(open(only, 'homework', '18:00', day), false); }
  const snow = boy({ am: { ...MORNING, noSchool: '2026-12-14' } });
  assert.equal(open(snow, 'davening', '09:00'), false);
  assert.equal(open(snow, 'checkers', '11:00'), true);
  assert.equal(open(snow, 'davening', '09:00', '15'), true);
  assert.equal(open(snow, 'checkers', '11:00', '15'), false);
  assert.equal(open(boy({ am: { ...MORNING, noSchool: '2026-12-14' }, pm: AFTERNOON }), 'checkers', '13:00'), false, 'his other class does have school');
  const noMonday = boy({ am: { ...MORNING, class: { ...MORNING.class, mon: 'none' } } });
  assert.equal(open(noMonday, 'checkers', '11:00'), true);
  assert.equal(open(boy({ am: { ...MORNING, class: { ...MORNING.class, sun: { a: slot('09:00', '12:00', { tools: on() }) } } } }), 'halacha', '10:00', '20'), true, 'a class that meets on Sunday');
});
test('Open now: one or two items for the class, until it ends, also when everything is locked or the slot closed it', () => {
  const o = boy({ am: { ...MORNING, now: { n: { who: 'class', items: { checkers: true, yiddish: true }, at: 9, until: ny('10:15') } } } });
  assert.equal(why(o, 'checkers', '09:30'), 'open-now');
  assert.equal(open(o, 'yiddish', '09:30'), true);
  assert.equal(open(o, 'reversi', '09:30'), false);
  assert.equal(open(o, 'yiddish', '10:15'), true, 'now by the recess slot');
  assert.equal(open(o, 'checkers', '10:15'), false, 'ended');
  assert.equal(open(o, 'yiddish', '09:30', '15'), false, 'not the next day');
});
test('Open now for one boy or a few boys: only they get it, also when the class is locked', () => {
  const row = boys => ({ class: { every: { a: slot('09:00', '12:00') } }, now: { n: { who: 'boys', ...(boys && { boys }), items: { chazara: true }, at: 9, until: ny('12:00') } } });
  const as = (studentId, boys) => L.isOpen({ ...boy({ c: row(boys) }), studentId }, 'chazara', ny('10:00'));
  assert.equal(as('s1', { s1: true, s2: true }), true);
  assert.equal(as('s2', { s1: true, s2: true }), true);
  assert.equal(as('s3', { s1: true, s2: true }), false);
  assert.equal(as('s1', undefined), false, 'a list that was not saved never becomes the whole class');
  assert.equal(as(undefined, { s1: true }), false);
  assert.equal(as('toString', { s1: true }), false);
});
test('Open now ends with the slot; with no slot running when the next one starts; in free time with no slot at midnight', () => {
  for (const [t, end] of [['08:50', '09:15'], ['10:20', '10:30'], ['10:35', '10:40'], ['11:00', '12:00'], ['18:00', '20:00'], ['08:00', '08:45']]) assert.equal(L.openNowEnds(MORNING, ny(t)), ny(end), t);
  assert.equal(L.openNowEnds(MORNING, ny('14:00')), ny('00:00', '15'));
  assert.equal(L.openNowEnds(null, ny('14:00')), ny('00:00', '15'));
});
test('the emergency lock beats everything but Class Pointer: Open now and one boy too', () => {
  const o = boy({ am: { ...MORNING, now: { n: { who: 'boys', boys: { s1: true }, items: { checkers: true }, at: 9, until: ny('20:00') } } } }, { emergency: true, leading: { am: { item: 'chazara', at: 1 } }, homeworkTask: true });
  for (const t of ['09:00', '10:20', '18:00']) assert.deepEqual(L.openItems(o, ny(t)), ['class-pointer']);
});
// Owner, 20 Dec 2026: Class Pointer stays open for boys even in the emergency lock; the teacher controls it himself.
test('Class Pointer stays open in the emergency lock, at every hour and with nothing set', () => {
  for (const t of ['00:30', '09:00', '10:20', '18:00', '23:30']) {
    for (const o of [boy({ am: MORNING }, { emergency: true }), boy({ am: null }, { emergency: true }), boy({ am: undefined }, { emergency: true })]) {
      assert.equal(L.evaluate(o, 'class-pointer', ny(t)).open, true, t);
      assert.equal(L.evaluate(o, 'class-pointer', ny(t)).reason, 'class-pointer');
      assert.equal(L.isOpen(o, 'davening', ny(t)), false, 'everything else stays closed');
    }
  }
});
test('what could not be read is locked, never open; Class Pointer still works', () => {
  for (const o of [undefined, {}, boy({}), boy({ am: undefined, b: MORNING }), boy({ am: 'x' }), { classes: { am: MORNING } }]) {
    assert.equal(why(o, 'davening', '09:00'), 'unknown');
    assert.equal(open(o, 'class-pointer', '09:00'), true);
  }
  assert.equal(L.isOpen(only, 'davening', NaN), false);
  const broken = boy({ am: { class: { every: { a: slot('9:00', '25:00', { tools: on() }), b: slot('12:00', '09:00', { tools: on() }), c: null, d: slot('09:00', '10:00', { tools: true, recess: { on: 'yes' } }) } } } });
  assert.deepEqual(L.openItems(broken, ny('09:30')), ['class-pointer']);
});
test('a tool turned off for this boy stays off; teacher pages and unknown items are never open', () => {
  const now = { n: { who: 'boys', boys: { s1: true }, items: { halacha: true, 'work-timer': true, nothing: true }, at: 9, until: ny('12:00') } };
  const o = boy({ am: { ...MORNING, now } }, { off: { halacha: true } });
  assert.equal(why(o, 'halacha', '09:30'), 'off');
  assert.equal(why(o, 'work-timer', '09:30'), 'not-an-item');
  assert.equal(why(o, 'nothing', '09:30'), 'not-an-item');
  assert.equal(open(o, 'sefer-hamitzvos', '09:30'), true);
});
test('an activity the teacher leads is open only while he leads it, and only from the class whose time it is', () => {
  assert.equal(why(boy({ am: MORNING }, { leading: { am: { item: 'chazara', at: 5 } } }), 'chazara', '09:30'), 'leading');
  assert.equal(open(boy({ am: MORNING }), 'chazara', '09:30'), false);
  assert.equal(open(boy({ am: MORNING, pm: AFTERNOON }, { leading: { am: { item: 'chazara', at: 5 } } }), 'shorashim', '13:00'), false);
  assert.equal(open(boy({ am: MORNING, pm: AFTERNOON }, { leading: { am: { item: 'shorashim', at: 5 } } }), 'shorashim', '13:00'), false);
});
test('an assigned homework task opens its own page only while Homework is open', () => {
  const task = { homeworkTask: true };
  assert.equal(why(boy({ am: MORNING }, task), 'shorashim', '18:00'), 'homework-task');
  assert.equal(open(only, 'shorashim', '18:00'), false);
  assert.equal(open(boy({ am: MORNING }, task), 'shorashim', '16:00'), false);
  assert.equal(open(boy({ am: MORNING }, { ...task, off: { shorashim: true } }), 'shorashim', '18:00'), false);
});
test('the Arcade is there while at least one game is open', () => {
  assert.equal(open(only, 'multiplayer-center', '10:20'), true);
  assert.equal(open(only, 'multiplayer-center', '08:50'), false);
  assert.equal(open(only, 'multiplayer-center', '18:00'), false);
});
test('closesAt: the real end, past a next slot that keeps it open (for "open until" and the one-minute warning)', () => {
  const o = boy({ c: { class: { every: { a: slot('09:00', '10:00', { tools: on() }), b: slot('10:00', '11:00', { tools: on(), recess: on() }) } }, free: { every: { e: slot('20:00', '24:00', { recess: on() }) } } } });
  assert.equal(L.closesAt(o, 'halacha', ny('09:30')), ny('11:00'));
  assert.equal(L.closesAt(o, 'checkers', ny('10:30')), ny('11:00'));
  assert.equal(L.closesAt(o, 'checkers', ny('09:30')), 0, 'not open');
  assert.equal(L.closesAt(o, 'checkers', ny('21:00')), ny('00:00', '15'));
  assert.equal(L.nextChange(o, ny('09:30')), ny('10:00'));
  assert.equal(L.nextChange(o, ny('12:00')), ny('20:00'));
  assert.equal(L.nextChange(boy({ c: null }), ny('12:00')), ny('00:00', '15'));
});
test('nothing changes between two moments nextChange names: every minute of a school day and a Sunday', () => {
  const o = boy({ am: { ...MORNING, now: { n: { who: 'class', items: { chazara: true }, at: 9, until: ny('13:17') } } }, pm: AFTERNOON });
  const look = ['davening', 'halacha', 'chazara', 'gematria', 'checkers', 'reversi', 'homework'];
  for (const day of ['14', '20']) for (let t = ny('00:00', day), end = t + 86400000, next = 0, sees = ''; t < end; t += 60000) {
    const now = look.filter(id => L.isOpen(o, id, t)).join();
    if (t < next) assert.equal(now, sees, new Date(t).toISOString());
    else { next = L.nextChange(o, t); sees = now; }
  }
});
test('the clock-change days keep New York time', () => {
  const o = boy({ am: { free: { off: { x: slot('10:00', '12:00', { recess: on() }) } } } });
  for (const [day, z] of [['2027-03-14', '-04:00'], ['2026-11-01', '-05:00']]) {
    const at = t => Date.parse(`${day}T${t}:00${z}`);
    assert.equal(L.isOpen(o, 'checkers', at('09:59')), false); assert.equal(L.isOpen(o, 'checkers', at('10:00')), true);
    assert.equal(L.nextChange(o, at('00:30') - (day === '2027-03-14' ? -3600000 : 3600000)), at('10:00'));
    assert.equal(L.closesAt(o, 'checkers', at('10:30')), at('12:00'));
  }
});

test('clash warning: only for a real choice of another teacher, the other way round, in free time that is not over', () => {
  const hall = { free: { every: { e: slot('15:30', '18:00', { recess: off(5, 'Rabbi Hall') }) } } }, o = boy({ am: MORNING, hall });
  const wants = extra => ({ classId: 'am', category: 'recess', on: true, from: ny('16:00'), to: ny('17:00'), ...extra });
  assert.ok(L.clashes(o, wants()).some(c => c.item === 'checkers' && c.classId === 'hall' && c.by === 'Rabbi Hall' && c.on === false));
  assert.deepEqual(L.clashes(o, wants({ category: undefined, item: 'checkers' })).map(c => c.item), ['checkers']);
  assert.deepEqual(L.clashes(o, wants({ on: false })), [], 'both closed: no clash');
  assert.deepEqual(L.clashes(o, wants({ category: 'learning' })), [], 'he chose nothing for those');
  assert.deepEqual(L.clashes(o, wants({ from: ny('18:00'), to: ny('20:00') })), [], 'his slot is over');
  assert.deepEqual(L.clashes(boy({ am: MORNING }), wants()), [], 'a boy who is not in the other class');
  assert.deepEqual(L.clashes(boy({ am: MORNING, hall: null }), wants()), [], 'never opened is not a choice');
});
test('clash warning: an after-school slot does not clash while a class of his is still to come; a slot made for that time does', () => {
  const o = boy({ am: { ...MORNING, free: { every: { l: slot('12:00', '12:30', { recess: off(5) }, null, { early: true }) } } }, pm: AFTERNOON });
  const change = { classId: 'pm', item: 'checkers', on: true, from: ny('12:00'), to: ny('12:30') };
  assert.deepEqual(L.clashes(o, change), []);
  assert.equal(L.clashes(o, { ...change, early: true }).length, 1);
});
test('clash warning: closing what another teacher opened warns too; class hours never clash; an ended Open now never clashes', () => {
  const now = { n: { who: 'class', items: { checkers: true }, at: 9, until: ny('17:00'), by: 'Mr. Levi' } }, o = boy({ am: MORNING, levi: { now } });
  const closing = { classId: 'am', item: 'checkers', on: false, early: true };
  assert.equal(L.clashes(o, { ...closing, from: ny('16:00'), to: ny('18:00') })[0].by, 'Mr. Levi');
  assert.deepEqual(L.clashes(o, { ...closing, from: ny('17:00'), to: ny('18:00') }), []);
  assert.deepEqual(L.clashes(o, { ...closing, from: ny('09:00'), to: ny('12:00') }), [], 'his own class hours');
});

// Step 3 (the teacher's settings page) loads it to show and save settings. Step 5: the server's lock checks load it through
// one-lock-server.cjs, only while the switch is on. Step 6: the boys' pages, the Arcade and the teacher bar never decide by themselves:
// they ask the server (oneLockStatus, one-lock-status-core.cjs) through shared/one-lock-client.js, so they show what the server checks.
const USERS = ['admin.html', 'backend/functions-staging/one-lock-save-core.cjs', 'backend/functions-staging/one-lock-server.cjs', 'backend/functions-staging/one-lock-status-core.cjs', 'backend/functions-staging/one-lock.cjs',
  'backend/functions/one-lock-save-core.cjs', 'backend/functions/one-lock-server.cjs', 'backend/functions/one-lock-status-core.cjs', 'backend/functions/one-lock.cjs',
  'class-schedule-editor.js', 'game-gate.js', 'index.html', 'multiplayer/center.js', 'one-lock-editor.js', 'one-lock.html', 'shared/one-lock-client.js', 'shared/one-lock-door.js', 'student-lock.js', 'teacher-global-controls.js'];
test('one source: the boys\' pages use the one lock only through the server\'s answer (one-lock-client.js), never their own copy of the rules', () => {
  const root = path.join(__dirname, '..');
  const files = execFileSync('git', ['ls-files', '*.html', '*.js', '*.cjs', '*.mjs'], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 }).split('\n').filter(f => f && !f.startsWith('tests/') && f !== 'shared/one-lock.js');
  const using = files.filter(f => fs.existsSync(path.join(root, f)) && /one-lock\.(c?js)|B3OneLock/.test(fs.readFileSync(path.join(root, f), 'utf8')));
  assert.deepEqual(using.sort(), USERS);
  // Only the teacher's page loads the rules themselves in a browser; every other page loads the client, which asks the server.
  const rules = files.filter(f => /\.html$/.test(f) && !f.startsWith('backend/') && fs.existsSync(path.join(root, f)) && /shared\/one-lock\.js/.test(fs.readFileSync(path.join(root, f), 'utf8')));
  assert.deepEqual(rules, ['one-lock.html']);
});

// Owner, 20 Dec 2026: the "What's open, when" page said "Open until midnight tonight" (button and message) while the row said the
// class's real end. The end of an Open now comes from the Class times page's times, so the page must work it out with them too.
test('Open now ends with the class time or break from Class times, on the page as on the server', () => {
  const times = { mon: { a: { start: '09:00', end: '10:00' }, b: { start: '10:30', end: '12:00' } } };
  const plan = { class: { every: { p1: { open: { recess: on() } } } } };
  // With the times: in class time 1 it ends at 10:00, in the break at 10:30, in class time 2 at noon.
  for (const [t, end] of [['09:20', '10:00'], ['10:10', '10:30'], ['11:00', '12:00']]) {
    assert.equal(L.openNowEnds(L.withTimes(plan, times), ny(t)), ny(end), t);
    assert.equal(L.openNowEnds(L.withTimes(null, times), ny(t)), ny(end), 'no plan saved yet, ' + t);
  }
  // Without them every moment looks like free time and it would say midnight: the bug.
  assert.equal(L.openNowEnds(plan, ny('09:20')), ny('00:00', '15'));
  // The page: the button, the message after a tap, and nothing else, all use endsNow(), which adds the class times like the server.
  const js = fs.readFileSync(path.join(__dirname, '..', 'one-lock-editor.js'), 'utf8');
  assert.match(js, /function endsNow\(\) \{ return L\.openNowEnds\(L\.withTimes\(rec \|\| null, times \|\| \{\}\), Date\.now\(\)\); \}/);
  assert.equal((js.match(/L\.openNowEnds\(/g) || []).length, 1, 'only endsNow() works out the end');
  assert.match(js, /ends = endsNow\(\)/);
  assert.match(js, /' until ' \+ when\(j\.until\)/, 'the message says the end the server saved');
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'one-lock.html'), 'utf8'), /one-lock-editor\.js\?v=20261226-door1/);
});

// Owner, 22 Dec 2026: teachers asked for "open for 10 minutes" again. Both places offer the same choice, and it is what the server takes.
test('opening lasts until this class or break ends, or 5, 10, 15 or 20 minutes: one choice at the top, for everything', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'one-lock-editor.js'), 'utf8');
  const server = fs.readFileSync(path.join(__dirname, '..', 'backend', 'functions', 'one-lock-save-core.cjs'), 'utf8');
  assert.match(js, /var MINUTES = \[5, 10, 15, 20\];/);
  assert.match(server, /const NOW_MINUTES = \[5, 10, 15, 20\];/);
  assert.match(js, /if \(on && nowMinutes\) body\.minutes = nowMinutes;/, 'only opening takes minutes; closing lasts until this time ends');
  assert.equal((js.match(/action: 'openNow'/g) || []).length, 1, 'one place opens and closes');
});

// Owner, 21 Dec 2026: After school and Days off were hidden behind "More" on Schedules. "Show every row right away… Simplicity is
// the key." Schedules is one table with every part on it; no tabs and no More.
test('Schedules shows School days, Friday, Before and after school and Days off at once, with no tabs and no More', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'one-lock.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '..', 'one-lock-editor.js'), 'utf8');
  assert.doesNotMatch(html, /id="more"|data-more|data-tab=|class="days"/);
  assert.doesNotMatch(js, /moreOpen|\$\('more'\)|drawTabs/);
  assert.match(js, /var SECTION = \{ every: 'School days', fri: 'Friday', free: 'Before and after school', off: 'Days off' \};/);
  // Owner, 25 Dec 2026: a school timetable. Its three columns show all four parts (before and after school is in the first two).
  assert.match(js, /COLUMNS\.forEach\(function \(c\) \{ pane\.appendChild\(column\(c\)\); \}\);/);
  assert.match(js, /var COLUMNS = \[\{ key: 'every', title: 'School days'.*\{ key: 'fri', title: 'Friday'.*\{ key: 'off', title: 'Days off'/);
  assert.match(js, /drafts\[col === 'off' \? 'off' : 'free'\]\.rows\.forEach/);
});

// Owner, 21 Dec 2026: add, remove and change class times and breaks right on Schedules, "Keep Class times and this page in sync: one
// place stores the times." And "Exceptions" is called "Just one item…".
test('Schedules saves class times where the Class times page keeps them, with the same code; an exception is "just one item"', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'one-lock.html'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'one-lock-editor.js'), 'utf8');
  const classTimes = fs.readFileSync(path.join(root, 'class-schedule-editor.js'), 'utf8');
  // The same record: both pages name the same place for a class's times.
  const place = "D.isB3(id) ? 'b3Games/siteSettings/classAccess/' + id : 'multiplayerCenter/workspaces/' + wid + '/classes/' + id + '/schedule'";
  assert.ok(classTimes.includes(place), 'the Class times page keeps the times here');
  assert.ok(js.includes(place), 'Schedules saves them in the same place');
  // The same shape, from the same file (class-schedule.js), keeping "Keep to schedule" as it is.
  assert.match(html, /<script src="class-schedule\.js\?v=/);
  assert.match(js, /S\.toRecord\(draft, D\.follows\(id, timesRaw\)\)/);
  assert.match(classTimes, /S\.toRecord\(draft, D\.follows\(id, now && now\.schedule\)\)/);
  // The times are saved first, then the choices keyed by the new times.
  assert.match(js, /\}, first\)\.then\(function \(\) \{/);
  // B3 ET / WT keep their times in the site settings: changed on the Class times page only.
  assert.match(js, /if \(!times \|\| saving \|\| \(D && D\.isB3\(cid\)\)\) return false;/);
  // No "Exceptions" left for a teacher to read.
  assert.doesNotMatch(html.replace(/<!--[\s\S]*?-->/g, ''), />Exceptions</);
  assert.doesNotMatch(js.replace(/\/\/.*$/gm, ''), /'Exceptions[ ']/);
  assert.match(js, /Just one item different\? Tap that item\./);
});

// Owner, 24 Dec 2026 (Testing class): class times on Monday only, so Thursday was a day off and closed, while Schedules showed
// everything Open under "School days". The page's own functions, run on that class's times.
test('Schedules names the school days without class times, and one tap gives them the same times', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'one-lock-editor.js'), 'utf8').replace(/\r\n/g, '\n');
  const part = js.slice(js.indexOf('  function dayWindows(day) {'), js.indexOf('  function schoolDay() {'));
  const make = times => new Function('times', 'S', `var minute = function (t) { return Number(t.slice(0, 2)) * 60 + Number(t.slice(3)); };
    ${part}; return { missingDays: missingDays, namesOfDays: namesOfDays, dayOffToday: dayOffToday, all: function () { wholeWeek = true; } };`)(times, { DAYS: L.DAYS });
  const w = { a: { start: '13:00', end: '14:00' } };
  const p = make({ mon: w });
  assert.deepEqual(p.missingDays(), ['tue', 'wed', 'thu']);
  assert.equal(p.namesOfDays(p.missingDays()), 'Tuesday, Wednesday and Thursday');
  p.all();
  assert.deepEqual(p.missingDays(), []);
  assert.deepEqual(make({ mon: w, tue: w, wed: w, thu: w }).missingDays(), []);
  assert.deepEqual(make({}).missingDays(), [], 'a class with no times at all has its own line');
  assert.equal(make({}).dayOffToday(), '');
  assert.equal(make(Object.fromEntries(L.DAYS.map(d => [d, w]))).dayOffToday(), '');
  const today = new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' }).toLowerCase();
  assert.match(make({ [today === 'mon' ? 'tue' : 'mon']: w }).dayOffToday(), /^Today \(\w+day\) has no class times, so it counts as a day off\.$/);
  // One tap saves the times for all four days.
  assert.match(js, /\(ds\.length && !wholeWeek \? ds : \['mon', 'tue', 'wed', 'thu'\]\)\.forEach/);
});
