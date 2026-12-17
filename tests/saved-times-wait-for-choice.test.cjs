'use strict';
// Owner, 16 Dec 2026: class times that are only SAVED change nothing for a class outside B3. It stays what it always was (open, or locked
// until it is unlocked) until somebody chooses "Keep to schedule" for it. B3 ET and B3 WT always keep to their timetable.
const test = require('node:test'), assert = require('node:assert/strict');
const D = require('../class-day.js'), S = require('../class-schedule.js');
const P = require('../backend/functions/multiplayer-lock-policy.cjs'), L = require('../backend/functions/lock-allow-server.cjs');
const C = require('../lock-allow-core.js');
const days = { mon: { a: { start: '08:45', end: '10:17' }, b: { start: '10:25', end: '12:00' } }, tue: { a: { start: '08:45', end: '12:00' } } };
const FROM = Date.parse('2026-12-13T00:00:00-05:00'), STEP = 15 * 60000, WEEK = 7 * 86400000;

// The rule every class outside B3 lived by before class-day.js, written out here so it can not change with the code.
const oldTool = (row, settings, tool, now) => settings.siteEnabled !== false && (Number(row.access?.openUntil) > now || Number(row.access?.stars?.[tool]) > now || (row.siteEnabled !== false && row.access?.mode !== 'locked'));
const oldLocked = (row, now) => !(Number(row.access?.openUntil) > now) && (row.siteEnabled === false || row.access?.mode === 'locked');

const ROWS = {
  'no lock record at all': {},
  'open': { access: { mode: 'open' }, siteEnabled: true },
  'locked': { access: { mode: 'locked' }, siteEnabled: true },
  'locked the older way': { access: {}, siteEnabled: false },
  'locked both ways': { access: { mode: 'locked' }, siteEnabled: false },
  'locked, with a timed unlock': { access: { mode: 'locked', openUntil: FROM + 2 * 86400000 }, siteEnabled: false },
  'locked, with a starred tool': { access: { mode: 'locked', stars: { halacha: FROM + 3 * 86400000 } }, siteEnabled: true },
  'left on auto long ago': { access: { mode: 'auto' }, siteEnabled: true },
  'auto, locked the older way': { access: { mode: 'auto' }, siteEnabled: false }
};
for (const [name, row] of Object.entries(ROWS)) test('saved times alone change nothing, every quarter hour of a week: ' + name, () => {
  for (const schedule of [null, { enabled: false, days }, { days }]) for (let now = FROM; now < FROM + WEEK; now += STEP) {
    const classRow = { ...row, schedule }, date = new Date(now), at = date.toISOString();
    for (const settings of [{ siteEnabled: true }, { siteEnabled: false }]) for (const tool of ['multiplayer-center', 'halacha', 'yiddish', 'class-activities'])
      assert.equal(P.allowsTool({ tool, classId: 'c1', studentId: 's', settings, classRow, date }), oldTool(row, settings, tool, now), tool + ' ' + at);
    assert.equal(C.platformLocked(classRow, now), oldLocked(row, now), at);
    const itemAccess = { allowUntil: { halacha: now + 60000 } };
    assert.equal(L.allowedThroughLock({ item: 'halacha', classId: 'c1', settings: {}, classRow, itemAccess, date }), oldLocked(row, now), at);
    const st = D.status({ classId: 'c1', ...classRow }, now);
    // A timed unlock is free time (everything is open except what the teacher closed); saved times never are.
    assert.deepEqual([st.inClass, st.free, st.next, st.times], [false, Number(row.access?.openUntil) > now, 0, false], 'no class time, no free evening, nothing that closes by itself: ' + at);
  }
});
test('"Keep to schedule" is what starts them, and B3 needs no switch', () => {
  const inClass = Date.parse('2026-12-14T09:00:00-05:00'), row = { access: { mode: 'auto' }, siteEnabled: true };
  assert.equal(D.isOpen({ classId: 'c1', ...row, schedule: { enabled: true, days } }, inClass), false);
  assert.equal(D.isOpen({ classId: 'c1', ...row, schedule: { enabled: false, days } }, inClass), true);
  for (const id of ['et', 'wt']) assert.equal(D.follows(id, null), true);
  assert.equal(D.isOpen({ classId: 'et', settings: {} }, inClass), false);
});
test('saving times never switches a class to its schedule by itself', () => {
  assert.equal(S.toRecord({ days: { mon: [{ start: '09:00', end: '10:00' }] } }).enabled, false);
  assert.equal(S.toRecord({ days: { mon: [{ start: '09:00', end: '10:00' }] } }, 'yes').enabled, false);
  assert.equal(S.toRecord({ days: { mon: [{ start: '09:00', end: '10:00' }] } }, true).enabled, true);
});
test('a class with unused times says how to start them', () => {
  const now = Date.parse('2026-12-14T09:00:00-05:00'), say = schedule => D.words(D.status({ classId: 'c1', access: { mode: 'open' }, schedule }, now), now);
  assert.match(say({ enabled: false, days }), /^Open\. To use its class times, choose Keep to schedule\.$/);
  assert.equal(say(null), 'Open.');
});
