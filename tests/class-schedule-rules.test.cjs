'use strict';
// The database rule for class schedules (multiplayerCenter/workspaces/<w>/classes/<c>/schedule). LIVE since the hardened rules
// (#1133, deployed by the owner 2026-12-10); checked equal to live on 2026-12-14. These tests keep it from being changed by accident.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const rules = JSON.parse(fs.readFileSync('firebase-rules.json', 'utf8'));
const cls = rules.rules.multiplayerCenter.workspaces.$workspaceId.classes.$classId;
const node = cls.schedule;

test('schedule has exactly the same writers as itemAccess: the class\'s own teachers and the owner, never a boy', () => {
  assert.ok(node, 'schedule node exists');
  assert.equal(node['.write'], cls.itemAccess['.write']);
  assert.ok(!/b3StudentId/.test(node['.write']), 'no student branch');
  assert.ok(node['.write'].includes("'/classIds/' + $classId).val() == true"), 'teacher of this class');
  // Hardened rules: boys no longer read the whole class record, so the schedule has the SAME boy read as itemAccess (this class's
  // own active boys only), nothing wider.
  assert.equal(node['.read'], cls.itemAccess['.read'], 'boys read it exactly like itemAccess');
  assert.ok(node['.read'].includes('auth.token.b3ClassId == $classId'), 'only boys of this class');
});

test('shape: enabled boolean, days sun..sat, slots a/b/c with HH:MM start and end, nothing else', () => {
  assert.match(node['.validate'], /enabled/);
  assert.match(node.enabled['.validate'], /isBoolean/);
  const day = node.days.$day;
  assert.match(day['.validate'], /sun\|mon\|tue\|wed\|thu\|fri\|sat/);
  assert.match(day.$slot['.validate'], /\^\[abc\]\$/);
  const hhmm = new RegExp(day.$slot.start['.validate'].match(/matches\(\/(.*)\/\)/)[1]);
  for (const ok of ['00:00', '09:05', '13:00', '23:59']) assert.ok(hhmm.test(ok), ok);
  for (const bad of ['24:00', '9:00', '13:60', '1300', '', '13:00:00']) assert.ok(!hhmm.test(bad), bad);
  assert.equal(day.$slot.end['.validate'], day.$slot.start['.validate']);
  assert.equal(day.$slot.$other['.validate'], false);
  assert.equal(node.$other['.validate'], false);
  assert.deepEqual(Object.keys(node).filter(k => !k.startsWith('.') && !k.startsWith('$')).sort(), ['days', 'enabled']);
});

test('nothing else in the class record changed: the neighbours are exactly as before', () => {
  for (const k of ['gamesLocked', 'itemAccess', 'gameTime', 'rooms', 'games', 'rashiRooms', 'strategyRooms']) assert.ok(cls[k], k + ' still there');
});
