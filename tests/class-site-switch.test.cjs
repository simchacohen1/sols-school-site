'use strict';
// Teacher Home: "Boys can use the site: ON / OFF" (class-site-switch.js). It must read the SAME lock data as the 🔒 "What can the
// boys use?" lock banner (ET/WT site settings) and Class Access (other classes' own record), so the two never disagree, and it
// must sit on Teacher Home's class bar in its own space.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
globalThis.B3ClassLockBar = require('../class-lock-bar-core.js');
const sw = require('../class-site-switch.js');
const lockBar = require('../class-lock-bar-core.js');

const NOON = Date.parse('2026-12-14T12:00:00-05:00'); // Monday, noon in New York
const days = w => Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map(d => [d, w]));
const etwt = (access, extra) => Object.assign({ siteEnabled: true, classAccess: { et: access, wt: { mode: 'auto', lockWindows: days([]) } } }, extra || {});

test('ET/WT: ON/OFF is exactly the lock banner\'s open/closed answer', () => {
  const cases = [
    etwt({ mode: 'locked', lockWindows: days([]) }),
    etwt({ mode: 'open', lockWindows: days([{ start: '11:00', end: '13:00' }]) }),
    etwt({ mode: 'auto', lockWindows: days([{ start: '11:00', end: '13:00' }]) }),
    etwt({ mode: 'auto', lockWindows: days([{ start: '13:00', end: '14:00' }]) }),
    etwt({ mode: 'locked', openUntil: NOON + 600000, lockWindows: days([]) }),
    etwt({ mode: 'auto', lockWindows: days([]) }, { siteEnabled: false })
  ];
  for (const settings of cases) {
    const banner = lockBar.summarize(settings, 'et', NOON), mine = sw.state({ classId: 'et', settings }, NOON);
    assert.equal(mine.open, banner.open, JSON.stringify(settings.classAccess.et));
    assert.equal(mine.reason, banner.state);
  }
});

test('other classes: locked mode, class switched off, timed unlock and the emergency lock', () => {
  assert.deepEqual(sw.state({ classId: 'c7', settings: { siteEnabled: true }, access: { mode: 'open' }, siteEnabled: true }, NOON), { open: true, reason: 'open', until: 0 });
  assert.equal(sw.state({ classId: 'c7', settings: {}, access: { mode: 'locked' } }, NOON).reason, 'locked-manual');
  assert.equal(sw.state({ classId: 'c7', settings: {}, access: { mode: 'open' }, siteEnabled: false }, NOON).open, false);
  const timed = sw.state({ classId: 'c7', settings: {}, access: { mode: 'locked', openUntil: NOON + 60000 } }, NOON);
  assert.equal(timed.open, true); assert.equal(timed.reason, 'timed-open');
  assert.equal(sw.state({ classId: 'c7', settings: {}, access: { mode: 'locked', openUntil: NOON - 1 } }, NOON).open, false);
  assert.equal(sw.state({ classId: 'c7', settings: { siteEnabled: false }, access: { mode: 'open' } }, NOON).reason, 'site-off');
  // No record yet = open (the boys' gate treats a missing lock as open too).
  assert.equal(sw.state({ classId: 'c7', settings: {}, access: null }, NOON).open, true);
});

test('ET/WT ON keeps the lock schedule working when it can, OFF always locks', () => {
  const free = etwt({ mode: 'locked', lockWindows: days([{ start: '13:00', end: '14:00' }]) });
  assert.equal(sw.etwtModeFor(true, free, 'et', NOON), 'auto');      // the schedule has it open now: follow the schedule
  const inLock = etwt({ mode: 'locked', lockWindows: days([{ start: '11:00', end: '13:00' }]) });
  assert.equal(sw.etwtModeFor(true, inLock, 'et', NOON), 'open');    // inside a scheduled lock: keep it open until locked
  assert.equal(sw.etwtModeFor(false, free, 'et', NOON), 'locked');
  // What it picks really opens the class.
  for (const s of [free, inLock]) {
    const copy = JSON.parse(JSON.stringify(s)); copy.classAccess.et.mode = sw.etwtModeFor(true, s, 'et', NOON);
    assert.equal(sw.state({ classId: 'et', settings: copy }, NOON).open, true);
  }
});

test('a class schedule closes the switch outside class time (when class schedules are on the site)', () => {
  const was = globalThis.B3ClassSchedule;
  globalThis.B3ClassSchedule = { closedNow: (sch) => sch.closed === true, status: () => ({ text: 'This class meets at 1:00 pm' }) };
  try {
    const st = sw.state({ classId: 'c7', settings: {}, access: { mode: 'open' }, schedule: { closed: true } }, NOON);
    assert.equal(st.open, false); assert.equal(st.reason, 'closed-schedule');
    assert.match(sw.words(st), /meets at 1:00 pm/);
    assert.equal(sw.short(st, false), 'Outside class time');
    assert.equal(sw.state({ classId: 'c7', settings: {}, access: { mode: 'open' }, schedule: { closed: false } }, NOON).open, true);
  } finally { globalThis.B3ClassSchedule = was; }
});

test('wired on Teacher Home: in the class bar, own space, loaded with a fresh version, hidden in previews', () => {
  const html = fs.readFileSync(path.join(root, 'teacher-home.html'), 'utf8');
  assert.match(html, /<div id="fttQuickHost"[^>]*><\/div><div id="thSiteSwitch" class="th-site-switch" hidden><\/div><\/div>/);
  assert.match(html, /<script src="class-site-switch\.js\?v=20261214-site-switch3"><\/script>/);
  assert.match(html, /B3ClassSiteSwitch\.mount\(q\('thSiteSwitch'\)/);
  assert.match(html, /!previewActive&&!principalHome\)window\.__thSiteSwitch=/);
  const css = fs.readFileSync(path.join(root, 'teacher-home.css'), 'utf8');
  assert.match(css, /\.csw\[data-state=on\] \.csw-pill\{background:#16a34a/);
  assert.match(css, /\.th-mid>\.th-classpick\{flex:0 1 auto;min-width:90px\}/);   // a long class name shrinks, never covers the logo
  assert.doesNotMatch(css.slice(css.indexOf('.th-site-switch')), /position:fixed|z-index/);   // never floats over the page
  const js = fs.readFileSync(path.join(root, 'class-site-switch.js'), 'utf8');
  assert.match(js, /setAttribute\('role', 'switch'\)/);
  assert.doesNotMatch(js, /confirm\(|alert\(/);   // one tap, no pop-up
  assert.match(js, /updateClassMode\(id, etwtModeFor/);                       // ET/WT: same save as the lock banner
  assert.match(js, /manageClassAccessAction\(id, 'platform'/);                 // other classes: same save as Class Access
});
