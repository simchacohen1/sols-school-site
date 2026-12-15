// Class timer: the countdown rules (class-timer-core.js) and how the pages load it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../class-timer-core.js');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const MIN = 60000, T0 = 1_800_000_000_000;

test('presets are 1, 2, 3, 5 and 10 minutes; custom is 1 to 90 whole minutes', () => {
  assert.deepEqual(core.PRESETS, [1, 2, 3, 5, 10]);
  assert.deepEqual(core.parseMinutes('7'), { minutes: 7 });
  assert.deepEqual(core.parseMinutes(' 2.6 '), { minutes: 3 });
  assert.ok(core.parseMinutes('').error);
  assert.ok(core.parseMinutes('abc').error);
  assert.ok(core.parseMinutes('0').error);
  assert.ok(core.parseMinutes('91').error);
  assert.deepEqual(core.parseMinutes('90'), { minutes: 90 });
});

test('labels are one short line of at most 40 characters', () => {
  assert.equal(core.cleanLabel('  Finish\n page   7 '), 'Finish page 7');
  assert.equal(core.cleanLabel('x'.repeat(60)).length, 40);
  assert.equal(core.cleanLabel(null), '');
});

test('start writes a running record that the database rule accepts', () => {
  const t = core.start(5, 'Finish page 7', T0, 'teacherUid', 'abc123def456');
  assert.deepEqual(t, { state: 'running', endsAt: T0 + 5 * MIN, durationMs: 5 * MIN, label: 'Finish page 7', runId: 'abc123def456', by: 'teacherUid' });
  assert.match(core.newRunId(), /^[a-z0-9]{12}$/);
  assert.equal(core.status(t, T0), 'running');
  assert.equal(core.format(core.remaining(t, T0 + 1)), '5:00');
  assert.equal(core.format(core.remaining(t, T0 + 4 * MIN + 51000)), '0:09');
});

test('pause keeps the time left, resume continues from it', () => {
  const t = core.start(2, '', T0, 'u', 'run1aa');
  const p = core.pause(t, T0 + 30500);
  assert.equal(p.state, 'paused');
  assert.equal(p.remainingMs, 90000);
  assert.equal(p.endsAt, undefined);
  assert.equal(core.status(p, T0 + 10 * MIN), 'paused', 'a paused timer does not run down');
  const r = core.resume(p, T0 + 10 * MIN);
  assert.equal(r.endsAt, T0 + 10 * MIN + 90000);
  assert.equal(r.runId, 'run1aa');
  assert.equal(core.pause(core.start(1, '', T0, 'u'), T0 + 2 * MIN), null, 'nothing to pause at 0');
});

test('+1 min adds a minute, caps at 2 hours, and a finished timer starts again with a new run id', () => {
  const t = core.start(3, '', T0, 'u', 'run1aa');
  const plus = core.addMinute(t, T0 + MIN);
  assert.equal(plus.endsAt, T0 + 4 * MIN);
  assert.equal(plus.runId, 'run1aa');
  const done = core.addMinute(t, T0 + 3 * MIN + 5000);
  assert.equal(done.endsAt, T0 + 4 * MIN + 5000);
  assert.notEqual(done.runId, 'run1aa', 'boys hear the beep again at the new end');
  const big = core.start(120, '', T0, 'u');
  assert.equal(core.canAddMinute(big, T0), false);
  assert.equal(core.addMinute(big, T0), null);
  const p = core.addMinute(core.pause(t, T0), T0);
  assert.equal(p.remainingMs, 4 * MIN);
  assert.ok(core.addMinute(t, T0).durationMs <= core.MAX_MS);
});

test("at 0 it shows Time's up! (flashing for 10 s) for 1 minute, then nothing", () => {
  const t = core.start(1, '', T0, 'u');
  const end = T0 + MIN;
  assert.equal(core.status(t, end), 'done');
  assert.equal(core.flashing(t, end + 9000), true);
  assert.equal(core.flashing(t, end + 11000), false);
  assert.equal(core.status(t, end + MIN - 1), 'done');
  assert.equal(core.status(t, end + MIN), 'none');
  assert.equal(core.status({ state: 'paused', remainingMs: 0 }, end), 'none', 'a record paused at 0 can never get stuck on a red 0:00');
  assert.equal(core.status(null, end), 'none');
  assert.equal(core.status({ state: 'weird' }, end), 'none');
});

test('a boy sees his current class timer only; with no class known, the newest one', () => {
  const a = { ...core.start(5, 'A', T0, 'u'), at: T0 };
  const b = { ...core.start(5, 'B', T0, 'u'), at: T0 + 1000 };
  assert.equal(core.pick({ a, b }, 'a', T0).classId, 'a');
  assert.equal(core.pick({ a }, 'b', T0), null);
  assert.equal(core.pick({ a, b }, '', T0).classId, 'b');
});

test('spoken text for screen readers', () => {
  assert.equal(core.spoken(65000), '1 minute 5 seconds left');
  assert.equal(core.spoken(120000), '2 minutes left');
  assert.equal(core.spoken(0), '0 seconds left');
});

test('every student page gets the strip through student-lock.js, never inside frames', () => {
  const lock = read('student-lock.js');
  assert.match(lock, /startClassTimer\(db\)/);
  assert.match(lock, /class-timer-student\.js\?v=/);
  assert.match(lock, /window\.top !== window\) return/);
  const strip = read('class-timer-student.js');
  assert.match(strip, /b3ClassTimerStrip/);
  assert.match(strip, /b3ClassTimerMuted/, 'boys can mute the beep');
  assert.match(strip, /classTimer\//);
});

test('the teacher bar gets the ⏱ button before 👆, hidden in View as teacher', () => {
  const bar = read('teacher-global-controls.js');
  assert.match(bar, /class-timer-teacher\.js\?v=/);
  assert.match(bar, /FTTClassTimerTeacher\.attach\(bar, pointer/);
  assert.match(bar, /isPreview: function \(\) \{ return !!preview; \}/);
  const t = read('class-timer-teacher.js');
  for (const id of ['fttTeacherQuickTimer', 'fttClassTimerPanel', 'fttClassTimerPause', 'fttClassTimerPlus', 'fttClassTimerStop', 'fttClassTimerLabel', 'fttClassTimerCustom'])
    assert.ok(t.includes(id), id);
  assert.match(t, /data-overlap-ok/);
  // Class Pointer's teacher view hides the quick bar (teacher-dashboard.css): there the button joins its own top bar, before Lock.
  assert.match(read('class-pointer-prototype/teacher-dashboard.css'), /body\.teacher-view \.cp-topbar #fttTeacherQuickBar/);
  assert.match(t, /classList\.contains\('teacher-view'\) \? document\.querySelector\('\.cp-topbar'\)/);
  assert.match(t, /\[data-top="lock"\]/);
  assert.match(t, /'cp-topbar-btn', 'cp-top-class'/);
});

test('the strip makes room above the page instead of floating over it (html padding, border-box) and re-checks the fit', () => {
  const strip = read('class-timer-student.js');
  assert.match(strip, /position:absolute;top:0;left:0;right:0/);
  assert.match(strip, /h\.style\.boxSizing = 'border-box'/);
  assert.match(strip, /h\.style\.paddingTop = \(pad \+ STRIP_H\) \+ 'px'/);
  assert.match(strip, /if \(\+\+n % 2 === 0\) fit\(true\)/, 'fit is checked again while the strip shows (pages draw their screens after loading)');
});

// Regression (staging 2026-12-14): the "Games are closed" cover hid the strip, because full-screen covers were skipped.
test('full-screen fixed covers are moved below the strip too, at the next tick after they are added', () => {
  const strip = read('class-timer-student.js');
  assert.doesNotMatch(strip, /r\.height > innerHeight \* 0\.5\) continue/, 'tall covers are no longer skipped');
  assert.match(strip, /if \(tall && cs\.position !== 'fixed'\) continue/);
  assert.match(strip, /el\.style\.height = 'auto'; el\.style\.bottom = '0px'/, 'a 100vh cover is held to the bottom of the window');
  assert.match(strip, /s\.el\.style\.bottom = s\.bottom; s\.el\.style\.height = s\.height/, 'covers get their own size back when the strip goes');
  assert.match(strip, /new MutationObserver\(function \(\) \{ added = true; \}\)/);
});

// Regression (CI 2026-12-14): game-gate.js swallows every click outside its cover, so 🔕 did nothing on a closed page.
test('the games-closed gate lets clicks on the timer strip through', () => {
  assert.match(read('game-gate.js'), /if\(event\.target\?\.closest\?\.\('#b3ClassTimerStrip'\)\)return;/);
});

// Regression (CI 2026-12-14, halacha): the cover is added at the end of a big page, past the 4000-element cap.
test('the body\'s own children are always checked, whatever the size of the page', () => {
  const strip = read('class-timer-student.js');
  assert.match(strip, /var list = Array\.prototype\.slice\.call\(body\.children\)/);
  assert.match(strip, /deep\[d\]\.parentElement !== body\) list\.push/);
});

// Regression (2026-12-15, Teacher Home): the digits in the button were rebuilt on every repaint, so a click on them looked like
// a click outside the menu and closed it at once; at 0:00 the teacher could not start a new timer.
test('the timer button is updated in place, and a click on its digits never counts as a click outside', () => {
  const t = read('class-timer-teacher.js');
  assert.doesNotMatch(t, /btn\.replaceChildren\(document\.createTextNode/);
  assert.match(t, /l\.textContent !== text\) l\.textContent = text/);
  assert.match(t, /e\.composedPath\(\)/);
  assert.doesNotMatch(t, /btn\.contains\(e\.target\)/);
});

test('the menu always offers Start new, also while a timer runs, is paused or is at 0, and an unanswered save never blocks it', () => {
  const t = read('class-timer-teacher.js');
  assert.doesNotMatch(t, /els\.setup\.hidden/, 'the start buttons are never hidden');
  assert.match(t, /'Start new:'/);
  assert.doesNotMatch(t, /\bbusy\b/);
});

test('clearing a finished timer by itself removes only that timer, never a new one', () => {
  const t = read('class-timer-teacher.js');
  assert.match(t, /clearFinished\(timer\.runId\)/);
  assert.match(t, /transaction\(function \(t\) \{ return t && t\.runId !== id \? undefined : null; \}\)/);
});
