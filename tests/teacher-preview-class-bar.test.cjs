const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const policy = require('../arcade-open-policy.js');
const status = require('../boys-panel-status.js');

// Regression: in "View as teacher" the class bar and the lock panel showed the OWNER's own class (B3 WT).
test('teacher preview: the class bar uses the previewed teacher\'s classes, never the owner\'s site class', () => {
  const s = read('teacher-global-controls.js');
  assert.match(s, /get\('previewTeacher'\)/, 'the bar notices a View-as-teacher preview');
  assert.match(s, /enterPreview\(db, access, user, pvId/, 'preview rows come from the previewed teacher');
  assert.match(s, /B3TeacherPreview\.list/, 'same teacher list the preview home uses');
  assert.match(s, /function shownClass\(\) \{ if \(preview\) return selected;/, 'the class tag shows the previewed class, not the gate\'s saved site class');
  assert.match(s, /if \(preview\) return;\s+\/\/ a preview never changes the owner's own shared class/, 'remember() does not write the owner\'s b3ControlClass');
  assert.match(s, /if \(preview\) \{ if \(classIsValid\(id\)\) \{ selected = id;[^}]*\} return; \}/, 'switching class in a preview never calls setSite');
  assert.match(s, /function onClassChanged\(e\) \{\s+if \(preview\) return;/, 'the owner\'s shared class changing does not move a preview');
  assert.match(s, /if \(g && !preview\) shown = g\.pickable\(shown\)/);
});

test('teacher preview: the lock panel is read-only (no editable frame, no Follow/Pointer/Access)', () => {
  const s = read('teacher-global-controls.js');
  assert.match(s, /if \(preview\) \{ if \(which === 'boys' && selected\) openPreviewBoys\(\); return; \}/, 'only the read-only lock view opens in a preview');
  const fn = s.slice(s.indexOf('function openPreviewBoys'), s.indexOf('async function enterPreview'));
  assert.doesNotMatch(fn, /applySource|multiplayer\/index\.html|\.update\(|\.set\(/, 'the preview panel loads no editable page and writes nothing');
  assert.match(fn, /data-readonly/);
  assert.match(s, /if \(preview\) ok = false;/, 'Class Pointer button is hidden in a preview');
});

test('boys panel status: describe() lists every tool with its open/closed answer for a class state', () => {
  const closed = status.describe(policy, {}, Date.now());
  assert.ok(closed.length > 5);
  assert.ok(closed.every(i => i.name && typeof i.open === 'boolean'));
  const sum = status.summarize(policy, {}, Date.now());
  assert.equal(closed.filter(i => i.open).length, sum.open, 'list and the count agree');
  assert.equal(closed.length, sum.total);
});
