'use strict';
// One timetable and one choice per class (class-day.js, owner 15 Dec 2026): closed during class time, open in the breaks; "Locked" and
// "Open" beat the timetable until the next class time starts; everything left open closes at that moment.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const D = require('../class-day.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const ny = (t, day = '14') => Date.parse(`2026-12-${day}T${t}:00-05:00`);   // the 14th is a Monday
const et = (access = {}) => ({ classId: 'et', settings: { siteEnabled: true, classAccess: { et: { mode: 'auto', ...access } } } });
const TIMES = { enabled: true, days: { mon: { a: { start: '09:00', end: '10:00' }, b: { start: '10:15', end: '11:00' } } } };
const other = (access, extra = {}) => ({ classId: 'c1', access, schedule: TIMES, ...extra });

test('the server copies are the same file', () => {
  for (const dir of ['functions', 'functions-staging']) assert.equal(read('backend/' + dir + '/class-day.cjs'), read('class-day.js'));
});
test('Keep to schedule: closed in class, open in the breaks, after the last class and on days without class', () => {
  for (const [t, open] of [['08:44', true], ['08:45', false], ['10:16', false], ['10:17', true], ['10:25', false], ['12:30', true], ['15:15', true], ['20:00', true]]) assert.equal(D.isOpen(et(), ny(t)), open, 'ET ' + t);
  assert.equal(D.isOpen(et(), ny('09:00', '13')), true, 'Sunday');
  for (const [t, open] of [['08:00', true], ['09:30', false], ['10:05', true], ['10:15', false], ['11:00', true]]) assert.equal(D.isOpen(other({ mode: 'auto' }), ny(t)), open, 'c1 ' + t);
});
test('Locked and Open beat the schedule until the next class time starts, then it keeps to the schedule again', () => {
  for (const make of [a => et(a), a => other(a)]) {
    const next = ny('10:30'), at = ny('10:05');
    assert.equal(D.status(make({ mode: 'locked', modeUntil: next }), at).open, false);
    assert.equal(D.status(make({ mode: 'open', modeUntil: next }), ny('09:30')).open, true, 'open in class time');
    const after = D.status(make({ mode: 'open', modeUntil: next }), next);
    assert.deepEqual([after.choice, after.open, after.reason], ['auto', false, 'class']);
    assert.equal(D.status(make({ mode: 'locked', modeUntil: next }), ny('12:10')).open, true);
  }
});
test('nothing stays open past the start of the next class time', () => {
  const days = D.timesOf('c1', { schedule: TIMES });
  assert.equal(D.cap(ny('23:59'), days, ny('09:30')), ny('10:15'));
  assert.equal(D.cap(ny('10:10'), days, ny('10:05')), ny('10:10'), 'a shorter time stays');
  assert.equal(D.cap(0, days, ny('11:30')), ny('09:00', '21'), 'no end time: next Monday');
  assert.equal(D.cap(5, {}, 1), 5, 'no class times: nothing to cut short');
});
test('a class with no class times is open, and a choice stays until it is changed', () => {
  const st = D.status({ classId: 'c1', access: {} }, ny('09:30')); assert.deepEqual([st.choice, st.open, st.reason], ['open', true, 'open']);
  assert.equal(D.status({ classId: 'c1', access: { mode: 'auto' }, schedule: { enabled: true } }, ny('09:30')).reason, 'no-times');
  assert.equal(D.status({ classId: 'c1', access: { mode: 'locked' } }, ny('09:30')).open, false);
});
test('"open" without an end keeps to the class times once the class follows them, "locked" stays locked', () => {
  assert.equal(D.status(other({ mode: 'open' }), ny('09:30')).choice, 'auto');
  assert.equal(D.status(other({ mode: 'locked' }), ny('12:00')).open, false);
  assert.equal(D.status(other({}, { siteEnabled: false }), ny('12:00')).open, false);
  assert.equal(D.status(et({ mode: 'open' }), ny('09:00')).open, true);
});
test('the emergency lock wins, then a timed unlock', () => {
  assert.equal(D.status({ ...et({ openUntil: ny('12:00') }), settings: { siteEnabled: false, classAccess: {} } }, ny('09:00')).reason, 'emergency');
  assert.equal(D.status(et({ mode: 'locked', openUntil: ny('09:15') }), ny('09:00')).reason, 'timed');
});
test('B3: one set of standard times everywhere; older standard days get today\'s times; an emptied day stays empty', () => {
  const s = read('site-settings.js');
  for (const id of ['et', 'wt']) for (const w of D.B3_TIMES[id].mon.concat(D.B3_TIMES[id].fri)) assert.ok(new RegExp(`start: ?"${w.start}", ?end: ?"${w.end}"`).test(s), id + ' ' + w.start + '-' + w.end);
  const old = ['08:45-10:17', '10:25-11:07', '11:15-12:00', '12:45-13:32', '13:40-14:27', '14:35-15:15'].map(x => ({ start: x.split('-')[0], end: x.split('-')[1] }));
  assert.deepEqual(D.timesOf('et', { settings: { classAccess: { et: { lockWindows: { mon: old, tue: 'none' } } } } }).mon, D.B3_TIMES.et.mon);
  assert.deepEqual(D.timesOf('et', { settings: { classAccess: { et: { lockWindows: { mon: old, tue: 'none' } } } } }).tue, []);
});
test('New York time, also across both clock changes', () => {
  const sunday = { sun: { a: { start: '09:00', end: '10:00' } } };
  assert.equal(D.nextStart(sunday, Date.parse('2026-11-01T03:00:00Z')), Date.parse('2026-11-01T14:00:00Z'), 'clocks go back');
  assert.equal(D.nextStart(sunday, Date.parse('2027-03-14T03:00:00Z')), Date.parse('2027-03-14T13:00:00Z'), 'clocks go forward');
});
test('the words say what is happening and until when', () => {
  assert.equal(D.words(D.status(et(), ny('09:00')), ny('09:00')), 'Class time: games are closed until 10:17 am.');
  assert.equal(D.words(D.status(et({ wholeSite: true }), ny('09:00')), ny('09:00')), 'Closed now: class time until 10:17 am.');
  assert.equal(D.words(D.status(et(), ny('10:20')), ny('10:20')), 'Open now until 10:25 am, when class starts.');
  assert.equal(D.words(D.status(et({ mode: 'locked', modeUntil: ny('08:45', '15') }), ny('20:00')), ny('20:00')), 'Closed until Tuesday 8:45 am.');
  assert.equal(D.CHOICES.length, 3); for (const c of D.CHOICES) assert.ok(c.line.length > 20);
});

test('in class only the games close; with the "whole site" switch the learning tools close too', () => {
  for (const make of [a => et(a), a => other(a)]) {
    const ask = (game, a, t = '09:30') => D.isOpen({ ...make(a), game }, ny(t));
    assert.deepEqual([ask(true, {}), ask(false, {}), ask(undefined, {})], [false, true, false]);
    assert.equal(ask(false, { wholeSite: true }), false);
    assert.equal(ask(false, { mode: 'locked' }), false, 'Locked closes everything');
    assert.equal(D.isOpen({ ...make({}), game: false, settings: { siteEnabled: false, classAccess: {} } }, ny('09:30')), false, 'emergency');
  }
});
test('"Close until recess" ends when the next recess starts, also when it is pressed at recess', () => {
  const days = D.timesOf('c1', { schedule: TIMES });
  assert.equal(D.nextBreak(days, ny('09:30')), ny('10:00')); assert.equal(D.nextBreak(days, ny('10:05')), ny('11:00'));
  assert.equal(D.nextBreak(days, ny('12:00')), ny('10:00', '21')); assert.equal(D.nextBreak({}, ny('12:00')), 0);
  assert.equal(D.nextBreak({ mon: [{ start: '09:00', end: '10:00' }, { start: '10:00', end: '11:00' }] }, ny('09:30')), ny('11:00'), 'no recess between them');
});
test('evenings, before school and days off are free time; recess is not, also seen from the other half of the day', () => {
  const M = require('../master-schedule.js'), free = (key, part, t, day) => D.status({ classId: 'x', access: {}, schedule: { enabled: true, days: M.timesOf(key, part) } }, ny(t, day)).free;
  for (const part of ['first', 'second']) {
    for (const t of ['10:35', '12:20', '13:50']) assert.equal(free('b5-et', part, t), false, 'ET ' + part + ' ' + t);
    for (const t of ['14:05', '15:45', '17:20']) assert.equal(free('b5-wt', part, t), false, 'WT ' + part + ' ' + t);
    for (const [key, t] of [['b5-et', '07:30'], ['b5-et', '15:30'], ['b5-wt', '10:30'], ['b5-wt', '19:00']]) assert.equal(free(key, part, t), true, key + part + t);
    assert.equal(free('b5-et', part, '10:35', '18'), false, 'Friday recess'); assert.equal(free('b5-et', part, '11:00', '20'), true, 'Sunday');
  }
  assert.equal(D.status({ classId: 'x', access: {} }, ny('22:00')).free, false, 'no class times: today\'s rules stay');
});
test('free time opens every game except what the teacher closed', () => {
  const P = require('../arcade-open-policy.js'), now = ny('20:00'), open = s => P.evaluate({ free: true, ...s }, 'checkers', now).open;
  assert.equal(P.evaluate({}, 'checkers', now).open, false); assert.equal(open({}), true);
  assert.equal(open({ itemAccess: { closedUntil: { checkers: now + 1 } } }), false); assert.equal(open({ gamesLocked: true }), false);
});

// ---------- every reader and writer uses it: a later session must not bring a second timetable back ----------
test('the pages and the server ask class-day.js, and no second timetable is left', () => {
  const gate = read('game-gate.js'), home = read('index.html');
  assert.match(gate, /class-day\.js\?v=/); assert.match(gate, /day\.status\(\{ classId: classId/);
  for (const gone of [/DEFAULT_LOCKS/, /scheduleVerdict/, /B3ClassSchedule/]) { assert.doesNotMatch(gate, gone); assert.doesNotMatch(home, gone); }
  assert.match(home, /dayRules\.status\(\{classId:myClassId/);
  for (const dir of ['functions', 'functions-staging']) {
    assert.match(read('backend/' + dir + '/multiplayer-lock-policy.cjs'), /require\('\.\/class-day\.cjs'\)/);
    assert.match(read('backend/' + dir + '/class-access-core.cjs'), /require\('\.\/class-day\.cjs'\)/);
    assert.match(read('backend/' + dir + '/student-locks-core.cjs'), /require\('\.\/class-day\.cjs'\)/);
    assert.doesNotMatch(read('backend/' + dir + '/multiplayer-games.js'), /class-schedule/);
  }
  assert.doesNotMatch(read('admin.html'), /action:"setAll",locked:true/, 'a lock on every tool would outlast the choice "Locked"');
});
test('the server: a boy is let into the Arcade by the same answer', () => {
  for (const dir of ['functions', 'functions-staging']) {
    const { allowsMultiplayer } = require('../backend/' + dir + '/multiplayer-lock-policy.cjs');
    const ask = (access, t) => allowsMultiplayer({ actorRole: 'student', classId: 'c1', studentId: 'x', settings: { siteEnabled: true }, classRow: { access, schedule: TIMES, siteEnabled: true }, date: new Date(ny(t)) });
    assert.equal(ask({ mode: 'auto' }, '09:30'), false); assert.equal(ask({ mode: 'auto' }, '10:05'), true);
    assert.equal(ask({ mode: 'open', modeUntil: ny('10:15') }, '09:30'), true); assert.equal(ask({ mode: 'locked', modeUntil: ny('10:15') }, '10:05'), false);
  }
});
test('opening one tool: never past the next class time, and in class it is let through as well', () => {
  const open = require('../arcade-open-policy.js'), allow = require('../lock-allow-core.js');
  const w = open.openWrites(['halacha'], ny('09:30'), 0, ny('10:15')), a = allow.allowWrites(['halacha'], ny('09:30'), 0, ny('10:15'));
  assert.equal(w['itemAccess/openUntil/halacha'], ny('10:15')); assert.equal(a['itemAccess/allowUntil/halacha'], ny('10:15'));
  const c = read('multiplayer/center.js');
  assert.match(c, /if \(classLock\.inClass && allowCore\) Object\.assign\(writes, allowCore\.allowWrites\(ids\.filter\(shutInClass\), schoolNow\(\), minutes, closesAt\(\)\)\)/);
  // A learning tool outlasts the class times when only the games close; a game never does.
  const only = open.openWrites(['halacha', 'checkers', 'my-island'], ny('09:30'), 0, ny('10:15'), false);
  assert.ok(only['itemAccess/openUntil/halacha'] > ny('23:00'));
  for (const id of ['checkers', 'my-island']) assert.equal(only['itemAccess/openUntil/' + id], ny('10:15'), id);
  assert.match(c, /openWrites\(ids, schoolNow\(\), minutes, closesAt\(\), classLock\.whole\)/);
});
test('the server: in class a learning tool works, a game and My Island do not; the whole-site switch closes all', () => {
  for (const dir of ['functions', 'functions-staging']) {
    const { allowsTool } = require('../backend/' + dir + '/multiplayer-lock-policy.cjs');
    const ask = (tool, access, t = '09:30') => allowsTool({ tool, actorRole: 'student', classId: 'c1', studentId: 'x', settings: { siteEnabled: true }, classRow: { access, schedule: TIMES, siteEnabled: true }, date: new Date(ny(t)) });
    const row = a => ['halacha', 'labs', 'class-activities', 'multiplayer-center', 'checkers', 'my-island'].map(t => ask(t, a));
    assert.deepEqual(row({}), [true, true, true, false, false, false], dir);
    assert.deepEqual(row({ wholeSite: true }), [false, false, false, false, false, false], dir);
    assert.deepEqual(row({ mode: 'locked' }), [false, false, false, false, false, false], dir);
  }
});
test('a game closed by class time says so and when it opens, not "Games are locked right now"', () => {
  const gate = read('game-gate.js'), line = gate.split('\n').find(l => l.includes('title = "Games are locked right now"'));
  const said = gate.match(/return \["(It’s class time)", "Games open again at /)[1];
  const named = title => new Function('isLock', 'waiting', 'gameId', 'title', line + '\nreturn title;')(true, false, 'multiplayer-center', title);
  assert.equal(named(said), said); assert.equal(named('Your class is locked'), 'Games are locked right now');
});
test('the whole-site switch and "Close until recess" on Teacher Home, and the times of B3 stay theirs', () => {
  const js = read('class-choice.js'), settings = read('site-settings.js');
  assert.match(js, /setClassWholeSite\(id, on\)/); assert.match(js, /setClassChoice\(id, 'locked', 'recess'\)/);
  assert.match(settings, /if \(source\.wholeSite === true\) result\.wholeSite = true/, 'saving any other setting must not drop the switch');
  assert.match(read('class-schedule-editor.js'), /\$\('masterRow'\)\.hidden = D\.isB3\(id\)/);
});
test('Teacher Home: three choices in their own row, with the current one marked; not in the crowded top bar', () => {
  const html = read('teacher-home.html'), js = read('class-choice.js'), css = read('teacher-home.css');
  assert.match(html, /<main class="th-main" id="thMain">\n   <div id="thClassChoice"/);
  assert.match(html, /class-day\.js\?v=[^"]+"><\/script><script src="class-choice\.js/);
  // Owner, 20 Dec 2026: teachers always see their lock controls, also in "View as teacher", where they are view only.
  assert.match(html, /if\(window\.B3ClassChoice&&!window\.__thClassChoice&&!principalHome\)window\.__thClassChoice=window\.B3ClassChoice\.mount\(q\('thClassChoice'\),\{readOnly:previewActive,/);
  assert.match(html, /q\('fttQuickHost'\)\.classList\.toggle\('hidden',principalHome\)/, 'the top-bar lock button shows in view-as too');
  const choice = fs.readFileSync(path.join(__dirname, '..', 'class-choice.js'), 'utf8');
  assert.match(choice, /function usable\(\) \{ return !opts\.readOnly && /, 'view only: nothing can be pressed');
  assert.doesNotMatch(html + css, /thSiteSwitch|\.csw/);
  assert.match(js, /'role', 'radio'/); assert.match(js, /setClassChoice\(id, choice\)/); assert.doesNotMatch(js, /confirm\(|alert\(/);
  assert.doesNotMatch(css.slice(css.indexOf('.th-choice'), css.indexOf('.cch-now a')), /position:(fixed|absolute)|z-index/);
});
test('the "N open" count on the class bar: in class time, or locked, only what was let through is counted', () => {
  global.B3ClassDay = require('../class-day.js'); global.B3LockAllowCore = require('../lock-allow-core.js');
  const bar = require('../boys-panel-status.js'), policy = require('../arcade-open-policy.js');
  const at = (t, access, itemAccess = {}) => bar.summarize(policy, { itemAccess: { openUntil: { halacha: ny('23:00'), gematria: ny('23:00') }, ...itemAccess }, lock: { classId: 'c1', access, schedule: TIMES, settings: {} } }, ny(t)).text;
  assert.equal(at('10:05', { mode: 'auto' }), '2 open');
  assert.equal(at('09:30', { mode: 'auto' }), '1 open', 'Halacha (a tool) stays open in class, Gematria (a learning GAME on the panel) closes');
  assert.equal(at('09:30', { mode: 'auto' }, { openUntil: { checkers: ny('23:00') } }), 'All closed', 'a game does not');
  assert.equal(at('09:30', { mode: 'auto', wholeSite: true }), 'All closed');
  assert.equal(at('09:30', { mode: 'auto', wholeSite: true }, { allowUntil: { halacha: ny('10:00') } }), '1 open');
  assert.equal(at('10:05', { mode: 'locked', modeUntil: ny('10:15') }), 'All closed');
  assert.match(read('teacher-global-controls.js'), /\['B3ClassDay','class-day\.js'\],\['B3LockAllowCore','lock-allow-core\.js'\]/);
});
test('a class that meets once a week: its next class time is said as "next Tuesday", not "Tuesday"', () => {
  const now = ny('10:05');
  assert.match(D.clock(now + 7 * 86400000, now), /^next [A-Z][a-z]+day /); assert.doesNotMatch(D.clock(now + 86400000, now), /next|^\d/);
});
