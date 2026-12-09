const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const c = fs.readFileSync('multiplayer/center.js', 'utf8');
const policy = require('../arcade-open-policy.js');

test('every item has a real-state switch (green Open / gray Closed) that flips and saves at once', () => {
  assert.match(c, /setAttribute\("data-switch", item\.id\)/);
  assert.match(c, /setAttribute\("role", "switch"\)/);
  assert.match(c, /isOpen \? "Open" : "Closed"/); assert.match(c, /#16803c/); assert.match(c, /#94a3b8/);
  assert.match(c, /if \(isOpen\) send\(policy\.closeWrites\(\[item\.id\]/);
  assert.match(c, /else send\(policy\.openWrites\(\[item\.id\]/);
});
test('Close all, Close selected and Open selected buttons exist in the panel; Close all Learning / Recess sit beside Open all', () => {
  for (const id of ['itemCloseAllDlgBtn', 'itemCloseSelectedBtn', 'itemOpenSelectedBtn', 'chooserCloseGroup-', 'chooserOpenGroup-']) assert.ok(c.includes(id), id);
  assert.match(c, /"⏹ Close all " \+ sec\.name/);
});
test('Open selected only opens (does not close the unticked); Close selected only closes the ticked', () => {
  const NOW = Date.UTC(2026, 11, 9, 18, 0);
  const ids = policy.ITEMS.filter(i => !i.exempt).slice(0, 2).map(i => i.id);
  const open = policy.openWrites(ids, NOW, 0), close = policy.closeWrites(ids, NOW);
  assert.ok(Object.keys(open).every(k => ids.some(id => k.includes(id))), 'open touches only the ticked');
  assert.ok(Object.keys(close).every(k => ids.some(id => k.includes(id))), 'close touches only the ticked');
  assert.match(c, /var values = policy\.openWrites\(ids/); assert.doesNotMatch(c, /policy\.openOnlyWrites/);
});
test('the pop-up shows "What can the boys use?" only once (the inner title is hidden when embedded)', () => {
  assert.match(c, /boys-panel-embed"\)\) \{ title\.textContent = ""/);
  const g = fs.readFileSync('teacher-global-controls.js', 'utf8');
  assert.match(g, /'🔒 What can the boys use\?'/);   // the pop-up's own title stays
});
test('Multiplayer Center page keeps its own title text', () => { assert.match(c, /title\.textContent = "What can the boys use\?"/); });
