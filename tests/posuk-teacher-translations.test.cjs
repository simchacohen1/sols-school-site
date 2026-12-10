const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('record_pesukim/teacher.html', 'utf8').replace(/\r\n/g, '\n');

// Pull plain helper functions out of the page and run them on their own.
function pick(start, end) {
  const a = html.indexOf(start), b = html.indexOf(end, a);
  assert.ok(a > 0 && b > a, 'found ' + start);
  return html.slice(a, b);
}
const ctx = {};
vm.createContext(ctx);
vm.runInContext(pick('function trOrderClasses', 'async function trLoadClasses'), ctx);
test('Translations: one recording for all the teacher\'s classes, a class can be turned off', () => {
  assert.deepEqual([...ctx.trOrderClasses('B', ['A', 'B', '*', 'C', 'bad id'])], ['B', 'A', 'C'], 'the open class first, no duplicates, no wildcard');
  assert.deepEqual([...ctx.trSaveTargets(new Set(), ['A', 'B', 'C'])], ['A', 'B', 'C'], 'a new recording goes to every class');
  assert.deepEqual([...ctx.trSaveTargets(new Set(['A', 'C']), ['A', 'B', 'C'])], ['A', 'C'], 're-recording keeps a class that was turned off, off');
  assert.deepEqual([...ctx.trSaveTargets(new Set(['OLD']), ['A', 'B'])], ['A', 'B'], 'a class that is no longer his does not block saving');
  // Same place the boys read from, so recordings made before this keep working.
  assert.match(html, /const TR_PATH = 'posukPractice\/translationAudio\/';/);
  for (const role of ['record', 'stop', 'play', 'rerecord', 'delete', 'classes']) assert.match(html, new RegExp("'" + role + "'"), 'button ' + role);
  assert.match(html, /✓ Recorded/);
  assert.match(html, /\.tr-text\{[^}]*font-size:2rem/, 'the posuk is as large as the boys see it');
  assert.match(html, /\.tr-line\{display:flex;flex-wrap:nowrap/, 'the buttons never drop to a new line away from a long posuk');
  assert.match(html, /<div class="tr-line"><span class="tr-num">/);
});
