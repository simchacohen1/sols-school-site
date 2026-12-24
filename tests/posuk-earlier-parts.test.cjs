// Marking > Earlier recordings: a recording sent in parts shows one column, one row per part, each with its own play button.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const html = fs.readFileSync('record_pesukim/teacher.html', 'utf8').replace(/\r\n/g, '\n');
const fn = name => { const at = html.indexOf('function ' + name + '('); return html.slice(at, html.indexOf('\n}\n', at) + 3); };
const make = pending => new Function('B3PosukGradingQueue', 'B3PrivateMedia', 'escapeHtml', 'formatDuration',
  fn('gradePartRowsHtml') + fn('gradePlayerHtml') + 'return gradePlayerHtml;')(
  { isPending: () => pending }, { audioMarkup: p => `<audio controls data-p="${p}"></audio>` },
  t => String(t).replace(/</g, '&lt;'), s => '0:0' + Math.round(s));
const sub = { partTexts: ['ויהיו חיי שרה', 'מאה שנה', '<b>'], partAudio: [1, 2, 3].map(part => ({ part, path: 'p' + part, durationMs: 2000 })) };

test('earlier recording in parts: one row per part, in order, with its words and its own play button', () => {
  const out = make(false)(sub);
  assert.deepEqual([...out.matchAll(/data-partplay="(\d+)"/g)].map(m => m[1]), ['0', '1', '2']);
  assert.deepEqual([...out.matchAll(/gm-part-he" lang="he">([^/]*)<\/span/g)].map(m => m[1]), ['ויהיו חיי שרה', 'מאה שנה', '&lt;b>']);
  assert.match(out, /data-play="1"/, 'the player for all the parts in a row is still there');
  assert.match(html, /\.gm-parts\{ display:flex; flex-direction:column;/);
});
test('a recording still waiting to be marked, and one sent in one piece, have no rows', () => {
  assert.doesNotMatch(make(true)(sub), /data-partplay/);
  assert.doesNotMatch(make(false)({ audioStoragePath: 'x' }), /data-partplay/);
});
