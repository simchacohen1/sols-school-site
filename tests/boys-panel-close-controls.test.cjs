const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const c = fs.readFileSync('multiplayer/center.js', 'utf8'), b = fs.readFileSync('class-lock-bar.js', 'utf8');

test('every item is an icon + name + Open/Closed toggle (green / gray) that flips and saves at once; no checkboxes', () => {
  assert.match(c, /setAttribute\("data-switch", item\.id\)/);
  assert.match(c, /setAttribute\("role", "switch"\)/);
  assert.match(c, /isOpen \? "Open" : "Closed"/);
  assert.match(c, /if \(isOpen\) closeNow\(\[item\.id\]\)/); assert.match(c, /var writes = policy\.closeWrites\(ids, schoolNow\(\)\);/);
  assert.match(c, /else openFor\(\[item\.id\]\)/); assert.match(c, /var writes = policy\.openWrites\(ids, schoolNow\(\), minutes, closesAt\(\), classLock\.whole\);/);   // a game never past the start of the next class time; a tool too when the whole site closes
  assert.doesNotMatch(c, /"Tick all"|"Open selected"|"Close selected"/); assert.doesNotMatch(c, /className = "bp-item"[\s\S]{0,300}checkbox/);
});
test('three coloured sections, each with its own Open all / Close all', () => {
  assert.match(c, /sectionColors = \{ tool: "#2f80ed", learning: "#8b5cf6", recess: "#22a447", lab: "#7c3aed" \}/);
  assert.match(c, /"chooserOpenGroup-" \+ sec\.sid/); assert.match(c, /"chooserCloseGroup-" \+ sec\.sid/);
  assert.match(c, /"Open all"/); assert.match(c, /"Close all"/);
  assert.match(c, /sid: "tool", name: "Student tools"/);
});
test('the sections scroll inside the panel, the banner and the footer stay put', () => {
  assert.match(c, /overflow:auto;padding:12px 16px 4px;flex:1 1 auto;min-height:0/);
  assert.match(c, /top\.concat\(lockBar \? \[lockBar\] : \[\], strip \? \[strip\] : \[\], \[note, list, foot\]\)/);   // strip = "Allow now" list during a lock
});
test('footer: "Opened tools stay open" with the timer, and a small Games & tools settings link', () => {
  assert.match(c, /Opened tools stay open: /); assert.match(c, /Games & tools settings/);
  assert.match(c, /\["0", "Rest of today"\]/);
});
test('"Opened tools stay open" offers Rest of today, 5, 10, 15, 20, 30 min and Custom (any number of minutes)', () => {
  assert.match(c, /var timerOptions = \[\["0", "Rest of today"\], \["5", "5 min"\], \["10", "10 min"\], \["15", "15 min"\], \["20", "20 min"\], \["30", "30 min"\], \["custom", "Custom…"\]\];/);
  // Custom shows a minutes box (hidden otherwise; the CSS must not override [hidden]).
  assert.match(c, /input\.id = id \+ "Custom"; input\.type = "number"; input\.min = "1"/);
  assert.match(c, /wrap\.hidden = select\.value !== "custom"/);
  assert.match(c, /\.bp-foot \.bp-custom\[hidden\]\{display:none\}/);
  assert.match(c, /foot\.append\(lab, timer\.select, timer\.custom\)/);
  // Custom with nothing typed never opens: it asks for the minutes.
  assert.match(c, /if \(isNaN\(minutes\)\) \{ note\.textContent = "Type how many minutes \(Custom\) first\."/);
  // Every Open goes through the chosen time, never the raw select value.
  assert.equal((c.match(/openFor\(\[item\.id\]\)|openFor\(ids\)/g) || []).length, 2);
  assert.doesNotMatch(c, /Number\(timer\.value\)/);
});
test('the chosen time survives the panel redrawing (it used to fall back to Rest of today after each open)', () => {
  assert.match(c, /var timerChoice = \{ value: "0", custom: "" \};/);
  assert.match(c, /select\.value = timerChoice\.value;/);
  assert.match(c, /input\.value = timerChoice\.custom;/);
  assert.match(c, /timerChoice\.value = select\.value;/);
  assert.match(c, /timerChoice\.custom = input\.value;/);
});
test('timerMinutes: presets as numbers, Custom needs a whole number of 1 or more', () => {
  const src = c.match(/var timerMinutes = (function \(\) \{[\s\S]*?\r?\n {6}\});/)[1];
  const make = (choice) => new Function('timerChoice', 'return (' + src + ')();')(choice);
  assert.equal(make({ value: '0', custom: '' }), 0);
  assert.equal(make({ value: '5', custom: '' }), 5);
  assert.equal(make({ value: '15', custom: '' }), 15);
  assert.equal(make({ value: 'custom', custom: '45' }), 45);
  assert.equal(make({ value: 'custom', custom: '7.6' }), 8);
  for (const bad of ['', '  ', '0', '-3', 'abc', '0.4']) assert.ok(Number.isNaN(make({ value: 'custom', custom: bad })), 'refused: ' + JSON.stringify(bad));
});
test('one header only: the window title is the only one in the pop-up, one ✕ in the panel', () => {
  assert.match(c, /boys-panel-embed"\)/); assert.match(c, /if \(embedded\) \{ title\.textContent = ""/);
  assert.equal((c.match(/id = "chooserCloseBtn"/g) || []).length, 1);   // built once, and only when not embedded
  assert.match(c, /var top = embedded \? \[\] : \[head\]/);
});
test('real item icons: each exists as a small WebP in the repo; other games keep an emoji', () => {
  const ids = (c.match(/var IMG = \[(.*?)\]/)[1].match(/"([^"]+)"/g) || []).map(x => x.replace(/"/g, ''));
  assert.ok(ids.length >= 12);
  for (const id of ids) { const f = 'assets/item-icons/' + id + '.webp'; assert.ok(fs.existsSync(f), f); assert.ok(fs.statSync(f).size < 20000, f + ' is small'); }
});
test('banner: red locked / green open, Unlock class for [minutes], Lock class now, Keep to schedule', () => {
  for (const t of ['Unlock class for ', 'Lock class now', 'Keep to schedule', "Class is locked — boys can't use anything right now", '(schedule until ', '#fee2e2', '#dcfce7']) assert.ok(b.includes(t), t);
  for (const id of ['classLockState', 'classLockUnlock', 'classLockMinutes', 'classLockNow', 'classLockFollow']) assert.ok(b.includes(id), id);
});
test('Multiplayer Center page keeps its own title text', () => { assert.match(c, /title\.textContent = "What can the boys use\?"/); });
