const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sched = require('../class-schedule.js');

const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
// 2026-12-08 is a Tuesday. NY is UTC-5 in December: 13:00 NY = 18:00Z.
const ny = (day, hhmm) => Date.parse(`2026-12-${day}T${hhmm}:00-05:00`);
const TUE_1PM_CLASS = { enabled: true, days: { tue: { a: { start: '13:00', end: '14:00' } }, thu: { a: { start: '09:00', end: '10:00' }, b: { start: '15:00', end: '16:00' } } } };

test('no schedule (missing, null or switched off) never closes the class', () => {
  for (const s of [undefined, null, { enabled: false, days: TUE_1PM_CLASS.days }, {}]) {
    assert.equal(sched.closedNow(s, ny('08', '03:00')), false);
    assert.equal(sched.status(s, ny('08', '03:00')).restricted, false);
  }
});

test('outside its meeting the class is closed, during it the normal rules apply', () => {
  assert.equal(sched.closedNow(TUE_1PM_CLASS, ny('08', '12:59')), true);
  assert.equal(sched.closedNow(TUE_1PM_CLASS, ny('08', '13:00')), false);
  assert.equal(sched.closedNow(TUE_1PM_CLASS, ny('08', '13:59')), false);
  assert.equal(sched.closedNow(TUE_1PM_CLASS, ny('08', '14:00')), true);
  assert.equal(sched.status(TUE_1PM_CLASS, ny('08', '13:30')).until, '14:00');
});

test('a day with no meeting is closed all day, and the times are New York time', () => {
  assert.equal(sched.closedNow(TUE_1PM_CLASS, ny('09', '13:30')), true); // Wednesday
  assert.equal(sched.closedNow(TUE_1PM_CLASS, Date.parse('2026-12-08T18:30:00Z')), false); // 13:30 in New York
  assert.equal(sched.closedNow(TUE_1PM_CLASS, Date.parse('2026-12-08T13:30:00Z')), true); // 08:30 in New York
});

test('summer time: 1 pm New York is 17:00Z in July', () => {
  assert.equal(sched.closedNow(TUE_1PM_CLASS, Date.parse('2026-07-14T17:30:00Z')), false); // Tuesday
  assert.equal(sched.closedNow(TUE_1PM_CLASS, Date.parse('2026-07-14T18:30:00Z')), true);
});

test('two meetings in one day both count', () => {
  assert.equal(sched.closedNow(TUE_1PM_CLASS, ny('10', '09:30')), false);
  assert.equal(sched.closedNow(TUE_1PM_CLASS, ny('10', '12:00')), true);
  assert.equal(sched.closedNow(TUE_1PM_CLASS, ny('10', '15:30')), false);
});

test('the friendly message names the next meeting', () => {
  assert.equal(sched.status(TUE_1PM_CLASS, ny('08', '09:00')).text, 'This class meets at 1:00 pm');
  assert.equal(sched.status(TUE_1PM_CLASS, ny('08', '14:30')).text, 'This class meets Thursday at 9:00 am');
  assert.equal(sched.status(TUE_1PM_CLASS, ny('09', '09:00')).text, 'This class meets tomorrow at 9:00 am');
  assert.equal(sched.status(TUE_1PM_CLASS, ny('07', '09:00')).text, 'This class meets tomorrow at 1:00 pm'); // Monday
  assert.equal(sched.status(TUE_1PM_CLASS, ny('10', '16:30')).text, 'This class meets Tuesday at 1:00 pm');
  assert.equal(sched.status({ enabled: true }, ny('08', '09:00')).text, 'This class has no meeting time set right now');
});

test('an enabled schedule with no meetings, or a broken one, stays closed (never open by mistake)', () => {
  assert.equal(sched.closedNow({ enabled: true }, ny('08', '13:30')), true);
  assert.equal(sched.closedNow({ enabled: true, days: { tue: { a: { start: 'x', end: 'y' } } } }, ny('08', '13:30')), true);
  assert.equal(sched.closedNow({ enabled: true, days: { tue: { a: { start: '14:00', end: '13:00' } } } }, ny('08', '13:30')), true);
  assert.equal(sched.closedNow('garbage', ny('08', '13:30')), true);
  assert.equal(sched.closedNow(true, ny('08', '13:30')), true);
});

test('time formatting', () => {
  assert.equal(sched.formatTime('13:00'), '1:00 pm');
  assert.equal(sched.formatTime('00:05'), '12:05 am');
  assert.equal(sched.formatTime('12:30'), '12:30 pm');
  assert.equal(sched.formatTime('9:00'), '9:00 am');
  assert.equal(sched.formatTime('nope'), '');
});

test('editing: drafts are checked and saved in the stored shape', () => {
  assert.match(sched.problem({ days: { mon: [{ start: '10:00', end: '09:00' }] } }), /end after it starts/);
  assert.match(sched.problem({ days: { mon: [{ start: '', end: '09:00' }] } }), /start and an end/);
  assert.match(sched.problem({ days: { mon: [{ start: '09:00', end: '10:00' }, { start: '09:30', end: '11:00' }] } }), /overlap/);
  assert.match(sched.problem({ days: { mon: [1, 2, 3, 4].map(i => ({ start: `0${i}:00`, end: `0${i}:30` })) } }), /at most 3/);
  assert.equal(sched.problem({ days: { mon: [{ start: '09:00', end: '10:00' }] } }), '');
  const record = sched.toRecord({ enabled: true, days: { tue: [{ start: '15:00', end: '16:00' }, { start: '09:00', end: '10:00' }] } });
  assert.deepEqual(record, { enabled: true, days: { tue: { a: { start: '09:00', end: '10:00' }, b: { start: '15:00', end: '16:00' } } } });
  assert.deepEqual(sched.toDraft(record), { enabled: true, days: { tue: [{ start: '09:00', end: '10:00' }, { start: '15:00', end: '16:00' }] } });
  assert.equal(sched.toRecord({ enabled: false, days: {} }), null);
  assert.equal(sched.toRecord({ enabled: false, days: { mon: [{ start: '09:00', end: '10:00' }] } }).enabled, false); // times kept, schedule off
  assert.throws(() => sched.toRecord({ enabled: true, days: { mon: [{ start: '10:00', end: '09:00' }] } }));
});

test('the server and staging copies equal the browser file', () => {
  const src = read('class-schedule.js');
  assert.equal(read('backend/functions/class-schedule.cjs'), src);
  assert.equal(read('backend/functions-staging/class-schedule.cjs'), src);
});

// ---- wiring: a later session must not silently undo these ----
test("the student gate closes the class outside its times, except homework links and the teacher's Class Pointer activity", () => {
  const gate = read('game-gate.js');
  assert.match(gate, /ARCADE_LEAVES = \["gamesLocked", "itemAccess", "schedule"\]/);
  assert.match(gate, /class-schedule\.js\?v=/);
  const start = gate.indexOf('var sched=scheduleVerdict();');
  const block = gate.slice(start, gate.indexOf('// Everything is CLOSED until the teacher opens it'));
  assert.ok(start > 0 && block.length > 20);
  assert.match(block, /sched\.closed&&!followActivityOpen&&!homeworkLink\(\)/);
  assert.doesNotMatch(block, /teacherOverrideOpen/, 'a Locks-panel unlock must NOT reopen a class outside its time');
  assert.ok(start < gate.indexOf('if(!arcadeIsOpen()&&!allowLock&&!teacherOverrideOpen()') && start < gate.indexOf('var allowLock=allowedDuringLock()'), 'the schedule is checked before every open/closed decision');
  assert.match(gate, /arcadeState\.unreadable/);
  assert.match(gate, /!\/\^This class \/\.test\(title\)/, 'the Games hub keeps the friendly title');
});

test('every page that loads the gate uses the new gate version', () => {
  const root = path.join(__dirname, '..');
  const dirs = ['.', ...fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory() && !/^(node_modules|\.|preview-pointer-repair|backup-)/.test(d.name)).map(d => d.name)];
  const stale = [];
  for (const dir of dirs) {
    for (const f of fs.readdirSync(path.join(root, dir))) {
      if (!f.endsWith('.html')) continue;
      const m = /game-gate\.js\?v=([A-Za-z0-9-]+)/.exec(fs.readFileSync(path.join(root, dir, f), 'utf8'));
      if (m && m[1] !== '20261214-allow6') stale.push(`${dir}/${f}: ${m[1]}`);
    }
  }
  assert.deepEqual(stale, []);
});

test('the server refuses games outside the class times', () => {
  for (const file of ['backend/functions/multiplayer-games.js', 'backend/functions-staging/multiplayer-games.js']) {
    const js = read(file);
    assert.match(js, /require\('\.\/class-schedule\.cjs'\)/);
    assert.match(js, /classSchedule\.closedNow\(schedule, Date\.now\(\)\)\) return true/);
    assert.match(js, /scheduleNow\.restricted && !scheduleNow\.inSession\) throw new HttpsError\('permission-denied'/);
  }
});

test('the home page shows the friendly screen and the editors are linked', () => {
  const home = read('index.html');
  assert.match(home, /B3ClassSchedule\.closedNow\(myClassSchedule/);
  assert.match(home, /\/schedule"\)/);
  assert.match(read('admin.html'), /B3AdminClassSchedules\.mount/);
  assert.match(read('games-tools-settings.html'), /class-schedule\.html/);
  assert.match(read('class-schedule-editor.js'), /\/schedule'/);
});

test('the editor never saves under an empty class id (found on staging: the identity helper gave no classId)', () => {
  const editor = read('class-schedule-editor.js');
  assert.match(editor, /info\.classId \|\| params\.get\('class'\)/);
  assert.match(editor, /\^\[A-Za-z0-9_-\]\{1,100\}\$/);
  assert.match(editor, /if \(!ready\)/, 'Save refuses until the class is known (a fast click saved under an empty class id)');
});

// Owner's request (2026-12-14): the site locks for a class at the start of the OTHER class's period, so the morning class's boys
// cannot keep playing during the afternoon class (and the other way round). Mon-Thu morning 8:45-12:00, afternoon 1:00-3:35.
test('morning and afternoon classes: each is closed the moment the other one\'s period starts', () => {
  const days = (a) => Object.fromEntries(['mon', 'tue', 'wed', 'thu'].map(d => [d, { a }]));
  const MORNING = { enabled: true, days: days({ start: '08:45', end: '12:00' }) };
  const AFTERNOON = { enabled: true, days: days({ start: '13:00', end: '15:35' }) };
  const at = hhmm => ny('14', hhmm); // Monday 2026-12-14
  assert.equal(sched.closedNow(MORNING, at('09:00')), false);
  assert.equal(sched.closedNow(AFTERNOON, at('09:00')), true);
  assert.equal(sched.closedNow(MORNING, at('11:59')), false);
  assert.equal(sched.closedNow(MORNING, at('12:00')), true, 'the morning class closes at the end of its period');
  assert.equal(sched.closedNow(MORNING, at('13:00')), true, 'morning boys are out when the afternoon class starts');
  assert.equal(sched.closedNow(AFTERNOON, at('13:00')), false);
  assert.equal(sched.status(MORNING, at('13:30')).text, 'This class meets tomorrow at 8:45 am');
  assert.equal(sched.closedNow(AFTERNOON, at('15:35')), true);
});

test('Teacher Home loads the schedule rules, so the "Boys can use the site" switch shows OFF outside class time', () => {
  assert.match(read('teacher-home.html'), /<script src="class-schedule\.js\?v=20261209-schedule1"><\/script>/);
});
