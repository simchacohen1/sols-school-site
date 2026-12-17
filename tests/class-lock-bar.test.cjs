const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const core = require('../class-lock-bar-core.js');
// Wed 2026-12-09 1:41 pm New York = 18:41 UTC (EST). The real live B3 WT schedule that locked the class.
const WT = { mode: 'auto', lockWindows: { wed: [{ start: '12:20', end: '13:52' }, { start: '14:00', end: '14:47' }, { start: '14:55', end: '15:35' }, { start: '16:15', end: '18:47' }], mon: [], tue: [], thu: [], fri: [], sat: [], sun: [] } };
const base = o => ({ siteEnabled: true, classAccess: { wt: Object.assign({}, WT, o || {}) }, classLockedGameOverride: { wt: '' }, classLockedGameOverrideUntil: {} });
const at = (h, m) => Date.UTC(2026, 11, 9, h + 5, m);

test('scheduled lock is shown as locked, with when it ends', () => {
  const s = core.summarize(base(), 'wt', at(13, 41));
  assert.equal(s.state, 'locked-schedule'); assert.equal(s.open, false);
  assert.match(s.headline, /Locked by the schedule until 1:52 pm/);
  assert.equal(s.until, at(13, 52));
});
test('a timed unlock wins over the scheduled lock', () => {
  const s = core.summarize(base({ openUntil: at(13, 56) }), 'wt', at(13, 41));
  assert.equal(s.state, 'timed-open'); assert.equal(s.open, true); assert.match(s.headline, /Open until 1:56 pm/);
});
test('an expired timed unlock is ignored', () => {
  assert.equal(core.summarize(base({ openUntil: at(13, 30) }), 'wt', at(13, 41)).state, 'locked-schedule');
});
test('manual lock and keep-open modes', () => {
  assert.equal(core.summarize(base({ mode: 'locked' }), 'wt', at(15, 50)).state, 'locked-manual');
  assert.equal(core.summarize(base({ mode: 'open' }), 'wt', at(13, 41)).state, 'open');
});
test('between lock windows the class is open and the next lock is named', () => {
  const s = core.summarize(base(), 'wt', at(13, 55));
  assert.equal(s.state, 'open-schedule'); assert.match(s.detail, /2:00 pm/);
});
test('the emergency lock cannot be lifted from this panel', () => {
  const s = core.summarize(Object.assign(base(), { siteEnabled: false }), 'wt', at(15, 50));
  assert.equal(s.state, 'site-off'); assert.equal(s.open, false);
});
test('single items kept open during the lock are listed, expired ones are not', () => {
  const st = base(); st.classLockedGameOverride.wt = 'student-rewards,halacha';
  st.classLockedGameOverrideUntil.wt = { 'student-rewards': at(13, 52), halacha: at(13, 0) };
  const s = core.summarize(st, 'wt', at(13, 41));
  assert.deepEqual(s.openItems.map(x => x.id), ['student-rewards']);
});
test('the 🔒 What can the boys use? panel shows the class lock bar above its items, for B3 ET/WT only', () => {
  const c = fs.readFileSync('multiplayer/center.js', 'utf8'), h = fs.readFileSync('multiplayer/index.html', 'utf8'), b = fs.readFileSync('class-lock-bar.js', 'utf8');
  assert.match(h, /class-lock-bar-core\.js/); assert.match(h, /class-lock-bar\.js/);
  assert.match(c, /B3ClassLockBar/); assert.match(c, /top\.concat\(lockBar \? \[lockBar\] : \[\]/);
  for (const id of ['classLockState', 'classLockUnlock', 'classLockMinutes', 'classLockNow', 'classLockFollow']) assert.ok(b.includes(id), id);
  for (const fn of ['updateClassTimedOpen', 'updateClassMode']) assert.ok(b.includes(fn), fn);
  assert.match(b, /\['et', 'wt'\]/);
});
test('"Unlock class for" offers Until I lock it, Rest of today, 15/30/45/60 min and Custom (like Opened tools stay open)', () => {
  require('../class-lock-bar.js');
  const ui = globalThis.B3ClassLockBarUI;
  assert.deepEqual(ui.UNLOCK_OPTIONS.map(o => o[1]), ['Until I lock it', 'Rest of today', '15 min', '30 min', '45 min', '60 min', 'Custom…']);
  const b = fs.readFileSync('class-lock-bar.js', 'utf8');
  assert.match(b, /minutes\.value = '15';/, '15 min stays the default');
  // Until I lock it keeps the class open (mode "open") until a teacher presses Lock class now.
  assert.deepEqual(ui.unlockChoice('keep', '', Date.now()), { keep: true });
  assert.match(b, /if \(choice\.keep\) run\(root\.B3SiteSettings\.updateClassMode\(classId, 'open'\)/);
  // Rest of today = minutes left until midnight in New York, whatever the teacher's computer says.
  assert.deepEqual(ui.unlockChoice('today', '', Date.parse('2026-12-14T14:00:00Z')), { minutes: 900, today: true });
  assert.deepEqual(ui.unlockChoice('today', '', Date.parse('2026-12-15T04:59:30Z')), { minutes: 1, today: true });
  // Presets and Custom.
  assert.deepEqual(ui.unlockChoice('45', '', 0), { minutes: 45 });
  assert.deepEqual(ui.unlockChoice('custom', ' 90 ', 0), { minutes: 90 });
  assert.deepEqual(ui.unlockChoice('custom', '7.6', 0), { minutes: 8 });
  assert.deepEqual(ui.unlockChoice('custom', '1440', 0), { minutes: 1440 });
  for (const bad of ['', '  ', '0', '-3', 'abc', '0.4', '1441']) assert.ok(ui.unlockChoice('custom', bad, 0).error, 'refused: ' + JSON.stringify(bad));
  // The Custom box sits beside the pill (not inside the button), shows only for Custom, and Enter unlocks.
  assert.match(b, /customInput\.id = 'classLockCustomMinutes'; customInput\.type = 'number'/);
  assert.match(b, /showCustom\(!unlock\.hidden && minutes\.value === 'custom'\)/);
  assert.match(b, /if \(e\.key === 'Enter'\) \{ e\.preventDefault\(\); unlock\.click\(\); \}/);
  assert.match(b, /customInput\.addEventListener\('input', function \(\) \{ msg\.textContent = ''; \}\);/);
  // Rest of today reads "Class is open until midnight", not "12:00 am".
  assert.ok(b.includes("(/^12:00\\sam$/.test(until) ? 'midnight' : until)"));
});
test('a timed unlock may last up to a whole day (1440 min), on the page and in the function, so Rest of today and Custom save', () => {
  const s = fs.readFileSync('site-settings.js', 'utf8');
  assert.match(s, /if \(!\(minutes >= 0 && minutes <= 1440\)\)/);
  assert.doesNotMatch(s, /minutes <= 180\)/);
  assert.match(fs.readFileSync('class-lock-bar.js', 'utf8'), /site-settings\.js\?v=20261216-keep-classes/, 'new site-settings version (1440-minute cap, fast sign-in, owner class list kept) so no old copy with the 3-hour cap is used');
  assert.match(fs.readFileSync('multiplayer/index.html', 'utf8'), /class-lock-bar\.js\?v=20261215-clock/);
});
test('the items below are untouched: the chooser still builds the same list and buttons', () => {
  const c = fs.readFileSync('multiplayer/center.js', 'utf8');
  for (const id of ['whatBoysBtn', 'chooserOpenGroup-', 'chooserCloseGroup-', 'chooserNote']) assert.ok(c.includes(id), id);
});
