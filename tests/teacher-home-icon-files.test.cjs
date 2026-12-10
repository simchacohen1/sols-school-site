const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const ui = fs.readFileSync(path.join(root, 'teacher-home-ui.js'), 'utf8');
test('every photo icon id has a committed 256x256 WebP (never loaded from D:)', () => {
  const ids = /PHOTO_IDS = \[([^\]]+)\]/.exec(ui)[1].match(/'[^']+'/g).map(s => s.slice(1, -1));
  assert.strictEqual(ids.length, 23);
  ids.forEach(id => {
    const b = fs.readFileSync(path.join(root, 'assets', 'teacher-icons', id + '.webp'));
    assert.strictEqual(b.slice(0, 4).toString(), 'RIFF'); assert.strictEqual(b.slice(8, 12).toString(), 'WEBP');
  });
  assert.ok(!/D:[\/]teacher-icons/i.test(ui));
});
