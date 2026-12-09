'use strict';
// Bug report Dec 8 (a b4_wt_morning teacher): Name Picker "Open Display" / "Reset this round" "didn't work". With an empty roster or
// every boy already picked the Display tab said nothing. Each case now says so. The text logic is cut out of name-picker/index.html.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'name-picker', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const block = /\/\/ <picker-messages>([\s\S]*?)\/\/ <\/picker-messages>/.exec(src);
assert.ok(block, 'name-picker/index.html must keep the // <picker-messages> block');
const text = new Function(block[1] + '\nreturn displayNoteText;')();
const base = { total: 20, selectable: 20, picked: 0, noRepeat: true };

test('an empty roster says so and says what to do', () => {
  const m = text({ ...base, total: 0, selectable: 0 });
  assert.match(m, /no names in this list yet/); assert.match(m, /Quick list|ask the owner/);
});
test('every name switched off says so', () => {
  assert.match(text({ ...base, selectable: 0 }), /switched off.*Setup/);
});
test('everyone already picked says the next spin starts a new round', () => {
  assert.equal(text({ ...base, picked: 20 }), 'Everyone has had a turn this round. The next spin starts a new round.');
});
test('Reset this round always answers: reset, or nothing to reset', () => {
  assert.equal(text({ ...base, picked: 5, justReset: 'reset' }), 'Round reset. 20 of 20 still need a turn.');
  assert.match(text({ ...base, justReset: 'nothing' }), /Nothing to reset yet/);
});
test('the normal count is unchanged, and a purpose that repeats says nothing', () => {
  assert.equal(text({ ...base, picked: 5 }), '15 of 20 still need a turn');
  assert.equal(text({ ...base, noRepeat: false }), '');
});
test('the Display tab uses it on render, after a spin and on Reset (so a later edit cannot drop it)', () => {
  assert.match(src, /function renderDisplay\(justReset\)[\s\S]*?setDisplayNote\(purpose, names, justReset\)/);
  assert.match(src, /function finishSpin[\s\S]*?setDisplayNote\(purpose, names\)/);
  assert.match(src, /renderDisplay\(hadPicks \? 'reset' : 'nothing'\)/);
  assert.match(src, /id="displayFairnessNote" role="status"/);
});
