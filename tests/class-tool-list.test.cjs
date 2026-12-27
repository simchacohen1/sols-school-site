'use strict';
// "Tools this class has" while the new lock is on: a tool that is off there can be OPEN for the boys, so it never says "Disabled".
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const List = require('../shared/class-tool-list.js'), policy = require('../arcade-open-policy.js'), switches = require('../shared/boy-tool-switches.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const say = (tool, on, open, more = {}) => List.words({ tool, on, grants: on ? { [tool]: true } : {}, state: { ready: true, on: true, open }, policy, switches, ...more });

test('new lock on: never "Disabled"; the row says what the boys really have', () => {
  assert.deepEqual(say('gematria', false, ['gematria']), { button: '➖ Not on the list', boys: 'Boys: open right now. This list does not close it', warn: false });
  assert.deepEqual(say('gematria', false, []), { button: '➖ Not on the list', boys: 'Boys: closed right now', warn: false });
  assert.deepEqual(say('gematria', true, []), { button: '✅ On the list', boys: 'Boys: closed right now', warn: false }, 'on the list does not mean open');
  assert.equal(say('gematria', true, ['gematria']).boys, 'Boys: open right now');
});
test('open, off the list, and the server still asks for the switch: a warning, not a promise', () => {
  const r = say('homework', false, ['homework']);
  assert.equal(r.warn, true); assert.match(r.boys, /open right now, but it may not work or save for them until it is on the list/);
  assert.equal(say('homework', true, ['homework']).warn, false); assert.equal(say('homework', false, []).warn, false);
  assert.match(say('multiplayer-center', false, ['checkers']).boys, /open right now \(1 of \d+\), but it may not work/, 'all Arcade games go with one switch');
  assert.equal(say('class-pointer', false, []).warn, true, 'Class Pointer is always open for the boys');
});
test('either Class Gallery switch is enough, as on the server', () => {
  assert.doesNotMatch(say('gallery', false, ['class-gallery'], { grants: { tag: true } }).boys, /does not close/);
});
test('new lock off: the old words, because there the switch does close the tool; not known yet: no claim about the boys', () => {
  assert.deepEqual(say('gematria', false, [], { state: { ready: true, on: false, open: [] } }), { button: '⛔ Disabled', boys: '', warn: false });
  assert.equal(say('gematria', false, [], { state: null }).boys, '');
  assert.equal(say('something-else', false, []).boys, '', 'a tool the lock does not know');
});
test('the warned tools are exactly the ones the server code still refuses without the class switch', () => {
  const server = { homework: ['homework-core.cjs', /toolGrants\?\.homework !== true/], 'weekly-quiz': ['weekly-quiz-student-core.cjs', /toolGrants\?\.\['weekly-quiz'\]!==true/],
    halacha: ['student-auth.js', /granted\(cls,'halacha'\)/], 'student-rewards': ['student-rewards-functions.js', /toolGrants\?\.\['student-rewards'\]!==true/],
    'class-pointer': ['class-pointer-share-auth.js', /toolGrants\?\.\['class-pointer'\]!==true/], 'multiplayer-center': ['multiplayer-games.js', /toolGrants\?\.\['multiplayer-center'\] === true/] };
  for (const [tool, [file, re]] of Object.entries(server)) { assert.match(read('backend/functions/' + file), re, tool); assert.ok(List.SERVER_NEEDS.includes(tool), tool); }
  const { toolForSource } = require('../backend/functions/student-practice-auth.cjs');
  const practice = ['reading100', 'shorashim-x', 'rashi-x', 'chayus-x', 'chazara'].map(toolForSource);
  assert.deepEqual([...List.SERVER_NEEDS].sort(), [...Object.keys(server), ...practice].sort());
});
test('the page uses these words, only opens nothing, and changes only the switch it always changed', () => {
  const admin = read('admin.html'), file = read('shared/class-tool-list.js');
  assert.match(admin, /shared\/class-tool-list\.js\?v=/); assert.match(admin, /cpListWords\(t\.id,on,row\.toolGrants,listState\)/);
  assert.match(admin, /It is not a lock: what the boys can open is only on/);
  assert.doesNotMatch(file, /\.set\(|\.update\(|\.remove\(|fetch\(/);
});
