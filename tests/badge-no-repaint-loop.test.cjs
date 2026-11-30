'use strict';
// The grade and prize badges used to rewrite their own text on every paint, which woke their own page watcher and
// repainted forever (the student home page and Teacher Home stayed busy even when idle). Writes must be conditional.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

for (const file of ['grade-alerts.js', 'prize-alerts.js']) {
  test(file + ' only writes a badge when its text or label changed', () => {
    const src = fs.readFileSync(file, 'utf8');
    assert.match(src, /if \(b\.textContent !== text\) b\.textContent = text;/);
    assert.match(src, /if \(b\.getAttribute\('aria-label'\) !== label\) b\.setAttribute\('aria-label', label\);/);
    assert.doesNotMatch(src, /^\s*b\.textContent = /m, 'unconditional badge text write is back');
  });
}
test('prize badge hidden flag is only written on change', () => {
  assert.match(fs.readFileSync('prize-alerts.js', 'utf8'), /if \(b\.hidden !== hide\) b\.hidden = hide;/);
});
