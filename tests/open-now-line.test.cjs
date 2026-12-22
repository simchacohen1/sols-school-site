// Teacher Home while the new lock is on (owner, 22 Dec 2026): the old lock bar did nothing for the boys any more but still showed.
// It is hidden, and one line says what is open now. Switch off: the old bar is back.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const line = require('../shared/open-now-line.js'), lock = require('../shared/one-lock.js'), policy = require('../arcade-open-policy.js');
const ids = cat => policy.ITEMS.map(i => i.id).filter(id => lock.categoryOf(id, null, null) === cat);
const at = Date.parse('2026-12-22T15:42:00Z'), later = Date.parse('2026-12-22T16:10:00Z');   // 10:42 and 11:10 in New York
const state = (open, closes = {}) => ({ ready: true, on: true, emergency: false, open: open.concat('class-pointer'), closes });
const say = s => line.words(s, policy);
const till = (list, ms) => Object.fromEntries(list.map(id => [id, ms]));

test('the line names whole groups like the "What\'s open, when" page, with the time they close', () => {
  const both = ids('tools').concat(ids('recess'));
  assert.equal(say(state(both, till(both, at))), 'Learning, Recess games until 10:42 AM');
  assert.equal(say(state(both, { ...till(ids('tools'), at), ...till(ids('recess'), later) })), 'Learning until 10:42 AM, Recess games until 11:10 AM');
  assert.equal(say(state(ids('learning'))), 'Learning games', 'no end today: no time');
});
test('every item is in the same group as in the lock itself', () => {
  for (const i of policy.ITEMS) assert.equal(line.groupOf(i.id, policy), lock.categoryOf(i.id, null, null), i.id);
});
test('part of a group: one or two items by name, more as a count', () => {
  assert.equal(say(state(['checkers'], till(['checkers'], at))), 'Checkers until 10:42 AM');
  const some = ids('recess').slice(0, 3);
  assert.equal(say(state(some, till(some, at))), `Recess games (3 of ${ids('recess').length}) until 10:42 AM`);
});
test('nothing open and the emergency lock are said plainly', () => {
  assert.equal(say(state([])), 'Nothing (only Class Pointer)');
  assert.equal(say({ ...state(['checkers']), emergency: true }), 'Nothing. The emergency lock is on.');
});
test('the old bar shows only when the new lock is off', () => {
  assert.equal(line.modeOf({ ready: true, on: true }, 0, false), 'on');
  assert.equal(line.modeOf({ ready: true, on: false }, 0, true), 'off');
  assert.equal(line.modeOf(null, 0, false), 'checking', 'no flash of the old bar while the answer is on its way');
  assert.equal(line.modeOf({ failed: true }, 0, true), 'checking', 'a failed check never brings the old bar back while the new lock is on');
  assert.equal(line.modeOf({ failed: true }, 0, false), 'off');
  assert.equal(line.modeOf(null, 11000, false), 'off');
});
test('Teacher Home uses it, and Stop all stays', () => {
  const html = read('teacher-home.html'), choice = read('class-choice.js'), bar = read('teacher-global-controls.js'), css = read('teacher-home.css');
  assert.match(html, /arcade-open-policy\.js[^>]*><\/script><script src="shared\/open-now-line\.js/);
  assert.match(html, /openNowHref:id=>R\.withClass\('one-lock\.html',id\)/);
  assert.match(html, /id="thStopAll"[\s\S]*window\.B3StopAll\.press\(/);
  assert.match(choice, /group\.hidden = foot\.hidden = replaced;/);
  assert.match(choice, /function usable\(\) \{ return [^}]*&& !replaced; \}/, 'the hidden choices cannot be used');
  assert.match(css, /\.cch\[hidden\],\.cch-now\[hidden\],\.th-opennow\[hidden\]\{display:none\}/);
  assert.match(bar, /window\.B3TeacherOneLock = \{ stateFor:/);
  assert.doesNotMatch(read('shared/open-now-line.js'), /fetch\(|\.watch\(/, 'no calls of its own');
});
test('Stop all never touches a lock', () => {
  assert.doesNotMatch(read('class-stop-all.js').replace(/\/\*[\s\S]*?\*\//g, ''), /oneLock|siteEnabled|access\/mode|itemAccess/);
});
