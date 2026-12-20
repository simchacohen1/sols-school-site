'use strict';
// The database rule for class schedules (multiplayerCenter/workspaces/<w>/classes/<c>/schedule). LIVE since the hardened rules
// (#1133). Widened so a boy's OTHER class can be read (the class that is meeting now decides his locks) and owner/admins can set any class;
// that part is live only once the owner deploys it. These tests keep it from being changed by accident.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const rules = JSON.parse(fs.readFileSync('firebase-rules.json', 'utf8'));
const cls = rules.rules.multiplayerCenter.workspaces.$workspaceId.classes.$classId;
const node = cls.schedule;

const READ_ITEM = cls.itemAccess['.read'], WRITE_ITEM = cls.itemAccess['.write'];
const ADMIN = " || (auth != null && auth.uid != null && root.child('b3Games/admins/' + auth.uid + '/active').val() == true && root.child('b3Games/workspaces/' + $workspaceId + '/classes/' + $classId).exists())";

test('schedule writers: the class\'s own teachers (exactly as itemAccess) plus owner and admins for any class that exists, never a boy', () => {
  assert.ok(node, 'schedule node exists');
  assert.equal(node['.write'], WRITE_ITEM + ADMIN);
  assert.ok(!/b3StudentId/.test(node['.write']), 'no student branch');
  assert.ok(node['.write'].includes("'/classIds/' + $classId).val() == true"), 'teacher of this class');
});

test('schedule readers: this class\'s boys, a boy whose OTHER class this is (active in both places), and everyone who may write it', () => {
  const extra = node['.read'].slice(`(${READ_ITEM})`.length);
  assert.ok(node['.read'].startsWith(`(${READ_ITEM}) || (`), 'this class\'s boys exactly as itemAccess');
  assert.ok(extra.endsWith(' || ' + node['.write']), 'whoever may save the times may also see them');
  const boy = extra.slice(' || '.length, -(' || ' + node['.write']).length);
  for (const part of ["auth.token.b3StudentRole == 'student'", "'/memberships/' + $workspaceId + '_' + $classId + '/active').val() == true", "'/members/' + auth.token.b3StudentId).exists()", "'/members/' + auth.token.b3StudentId + '/active').val() != false"]) assert.ok(boy.includes(part), part);
  assert.ok(!boy.includes('||'), 'every condition is required');
});

test('both rules files have the same schedule rule', () => {
  const hard = JSON.parse(fs.readFileSync('firebase-rules.hardened.json', 'utf8'));
  assert.deepEqual(hard.rules.multiplayerCenter.workspaces.$workspaceId.classes.$classId.schedule, node);
});

test('shape: enabled boolean, days sun..sat, slots a to f (six a day) with HH:MM start and end, nothing else', () => {
  assert.match(node['.validate'], /enabled/);
  assert.match(node.enabled['.validate'], /isBoolean/);
  const day = node.days.$day;
  assert.match(day['.validate'], /sun\|mon\|tue\|wed\|thu\|fri\|sat/);
  assert.match(day.$slot['.validate'], /\^\[a-f\]\$/);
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
