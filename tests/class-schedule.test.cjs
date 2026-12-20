const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sched = require('../class-schedule.js');

const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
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
  assert.match(sched.problem({ days: { mon: [1, 2, 3, 4, 5, 6, 7].map(i => ({ start: `0${i}:00`, end: `0${i}:30` })) } }), /at most 6/);
  assert.equal(sched.problem({ days: { mon: [{ start: '09:00', end: '10:00' }] } }), '');
  const record = sched.toRecord({ days: { tue: [{ start: '15:00', end: '16:00' }, { start: '09:00', end: '10:00' }] } });
  assert.deepEqual(record, { enabled: false, days: { tue: { a: { start: '09:00', end: '10:00' }, b: { start: '15:00', end: '16:00' } } } });
  assert.deepEqual(sched.toDraft(record), { days: { tue: [{ start: '09:00', end: '10:00' }, { start: '15:00', end: '16:00' }] } });
  assert.equal(sched.toRecord({ enabled: false, days: {} }), null);
  assert.equal(sched.toRecord({ enabled: true, days: { mon: [{ start: '09:00', end: '10:00' }] } }).enabled, false, 'a page still open from before must never close a class outside its times');
  const six = { days: { mon: [1, 2, 3, 4, 5, 6].map(i => ({ start: `0${i}:00`, end: `0${i}:30` })) } };
  assert.equal(sched.problem(six, 6), '', 'B3 has up to 6 a day'); assert.equal(sched.toDraft(six, 6).days.mon.length, 6);
  assert.throws(() => sched.toRecord({ enabled: true, days: { mon: [{ start: '10:00', end: '09:00' }] } }));
});

test('every page that loads the gate uses the new gate version', () => {
  const root = path.join(__dirname, '..');
  const dirs = ['.', ...fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory() && !/^(node_modules|\.|preview-pointer-repair|backup-)/.test(d.name)).map(d => d.name)];
  const stale = [];
  for (const dir of dirs) {
    for (const f of fs.readdirSync(path.join(root, dir))) {
      if (!f.endsWith('.html')) continue;
      const m = /game-gate\.js\?v=([A-Za-z0-9-]+)/.exec(fs.readFileSync(path.join(root, dir, f), 'utf8'));
      if (m && m[1] !== '20261217-signin3') stale.push(`${dir}/${f}: ${m[1]}`);
    }
  }
  assert.deepEqual(stale, []);
});

test('the editors are linked, and the home page reads the class times', () => {
  const home = read('index.html');
  assert.match(home, /schedule:myClassSchedule/);
  assert.match(home, /\/schedule"\)/);
  assert.match(read('admin.html'), /B3AdminClassSchedules\.mount/);
  assert.match(read('games-tools-settings.html'), /class-schedule\.html/);
  assert.match(read('class-schedule-editor.js'), /\/schedule'/);
});

test('the editor never saves under an empty class id, or before the class is known', () => {
  const editor = read('class-schedule-editor.js');
  assert.match(editor, /if \(!VALID\.test\(id\)\)/);
  assert.match(editor, /if \(!ready \|\| saving\)/, 'Save refuses until the class is known (a fast click saved under an empty class id)');
});


// 17 Dec 2026: every class may have up to 6 class times a day (it was 3 outside B3). The page, the save and the database rules agree.
test('six class times a day for every class: drafted, saved as a to f, read back, and allowed by the rules', () => {
  const fsx = require('node:fs'), px = require('node:path'), root = px.join(__dirname, '..');
  assert.equal(sched.MAX_PER_DAY, 6);
  assert.deepEqual(sched.SLOTS, ['a', 'b', 'c', 'd', 'e', 'f']);
  const six = { days: { mon: [8, 9, 10, 11, 12, 13].map(h => ({ start: `${String(h).padStart(2, '0')}:00`, end: `${String(h).padStart(2, '0')}:40` })) } };
  assert.equal(sched.problem(six), '', 'six is fine with no limit passed');
  const record = sched.toRecord(six);
  assert.deepEqual(Object.keys(record.days.mon), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.equal(sched.toDraft(record).days.mon.length, 6, 'all six come back when the page opens again');
  assert.match(sched.summary(record), /1:40 pm/, 'the sixth time is shown');
  const editor = fsx.readFileSync(px.join(root, 'class-schedule-editor.js'), 'utf8');
  assert.match(editor, /var perDay = function \(\) \{ return S\.MAX_PER_DAY; \};/, 'the page offers six for every class, not 3 outside B3');
  for (const f of ['firebase-rules.json', 'firebase-rules.hardened.json']) {
    const rules = fsx.readFileSync(px.join(root, f), 'utf8');
    assert.ok(rules.includes('$slot.matches(/^[a-f]$/)'), f + ' accepts slots a to f');
    assert.ok(!rules.includes('$slot.matches(/^[abc]$/)'), f + ' no longer stops at c');
  }
});
