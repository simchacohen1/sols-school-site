'use strict';
// One door (owner, 25 and 26 Dec 2026): while the new lock is on, every old lock screen leads to "What's open, when"; while it is off the
// old screens stay. And: which of a boy's own switches goes with which item (shared/boy-tool-switches.js).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const Door = require('../shared/one-lock-door.js'), Boy = require('../shared/boy-tool-switches.js'), P = require('../arcade-open-policy.js'), T = require('../backend/functions/student-tool-policy.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');

test('the server decides; with no answer yet neither screen shows, and after 10 seconds the last known answer counts', () => {
  assert.equal(Door.decide({ ready: true, on: true }, 0, false), 'on');
  assert.equal(Door.decide({ ready: true, on: false }, 0, true), 'off', 'the owner turned it off: the old screens are back');
  for (const state of [null, { ready: false, failed: true }]) {
    assert.equal(Door.decide(state, 9000, true), 'checking');
    assert.equal(Door.decide(state, 10001, true), 'on');
    assert.equal(Door.decide(state, 10001, false), 'off');
  }
  assert.equal(Door.url('TEST-A', { embed: true }), 'one-lock.html?class=TEST-A&embed=1');
  assert.equal(Door.url('', {}), 'one-lock.html');
});
test('each class has its own answer, and a late answer of the class before is ignored', () => {
  const asked = [], stopped = [];
  const client = { watch: o => { asked.push(o); return { stop: () => stopped.push(o.classId) }; } };
  let changes = 0;
  const d = Door.create({ client, token: () => 't', onChange: () => changes++ });
  assert.equal(d.mode('a'), 'checking'); assert.equal(d.mode('a'), 'checking'); assert.equal(asked.length, 1);
  asked[0].onChange({ ready: true, on: true }); assert.equal(d.mode('a'), 'on'); assert.equal(changes, 1);
  assert.equal(d.mode('b'), 'checking'); assert.deepEqual(stopped, ['a']);
  asked[0].onChange({ ready: true, on: true }); assert.equal(d.mode('b'), 'checking');
  asked[1].onChange({ ready: true, on: false }); assert.equal(d.mode('b'), 'off');
  d.stop();
});
test('an answer the browser kept from a minute ago never decides: right after the switch is turned off the old screen opens', () => {
  const kept = { ready: true, on: true }; let send;
  const d = Door.create({ client: { watch: o => { send = o.onChange; return { stop() {}, state: () => kept }; } }, token: () => 't' });
  assert.equal(d.mode('a'), 'checking'); send(kept); assert.equal(d.mode('a'), 'checking');
  send({ ready: true, on: false }); assert.equal(d.mode('a'), 'off'); d.stop();
});
test('every old lock screen asks the same door, and none of them writes a setting because of it', () => {
  for (const f of ['admin.html', 'multiplayer/index.html', 'class-schedule.html']) assert.match(read(f), /shared\/one-lock-door\.js\?v=/, f);
  for (const f of ['admin.html', 'multiplayer/center.js', 'class-schedule-editor.js']) assert.match(read(f), /B3OneLockDoor\.create\(/, f);
  assert.doesNotMatch(read('shared/one-lock-door.js'), /\.set\(|\.update\(|\.remove\(|oneLockSave/);
  // The Home padlock, the owner menu, Teacher Home and the teacher bar all go through admin.html's access tab.
  assert.match(read('index.html'), /admin\.html\?tab=access&embed=1&class=/);
  assert.match(read('owner-sidebar.js'), /admin\.html\?tab=access&panel=1/);
  assert.match(read('teacher-home.html'), /admin\.html\?tab=access/);
  assert.match(read('teacher-global-controls.js'), /tab:'access',embed:'1'/);
});
test('what the old screen held besides the lock is still reachable: the emergency lock and which tools a class has', () => {
  const admin = read('admin.html'), page = read('one-lock-editor.js');
  assert.match(page, /part\('tools'\)/); assert.match(page, /part\('emergency'\)/);
  assert.match(admin, /cpEmergencyPart/); assert.match(admin, /data-cp-grant/);
  assert.match(admin, /if\(cpPart\|\|currentTab!=="access"/, 'these two never lead back to the lock page');
});
test('a boy\'s own switch: every item goes with the switch his page checks', () => {
  for (const { id } of P.ITEMS) {
    const s = Boy.switchesOf(id, P);
    if (P.isGame(id) && !P.isArcadeOnly(id) && (id === 'tag' || !T.studentActivities.includes(id))) { assert.deepEqual(s, ['multiplayer-center'], id); continue; }
    assert.deepEqual([...s].sort(), [...T.aliases(id)].sort(), id);
  }
  assert.equal(Boy.isOff({ gallery: false }, 'class-gallery', P), true);
  assert.equal(Boy.isOff({ 'multiplayer-center': false }, 'checkers', P), true);
  assert.equal(Boy.isOff({ 'multiplayer-center': false }, 'gematria', P), false);
  assert.equal(Boy.isOff({ chazara: true }, 'chazara', P), false);
  assert.equal(Boy.isOff(null, 'chazara', P), false);
});
