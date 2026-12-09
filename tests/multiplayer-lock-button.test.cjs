'use strict';
// Multiplayer Center teacher view: one "What can the boys use?" button, Settings panel, full-page panel. Boys' view unchanged.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = (p) => fs.readFileSync(p, 'utf8');
const c = read('multiplayer/center.js'), html = read('multiplayer/index.html'), css = read('multiplayer/center.css'), bar = read('teacher-global-controls.js');

test('the old on/off box and the open/close button bar are gone', () => {
  for (const gone of ['gameSwitchesSettings', 'switchAllOn', 'gameSwitchesList']) assert.ok(!html.includes(gone), gone);
  for (const gone of ['gameOpenBtn', 'gameCloseBtn', 'gameChooseBtn', 'gameOpenGroup-', 'setupSwitchesEditor', 'watchSwitches', 'gameLockSection']) assert.ok(!c.includes(gone), gone);
});
test('one button at the top opens the lock panel; Game points and Linked classes live in the Settings panel', () => {
  assert.match(c, /id = "whatBoysBtn"/); assert.match(c, /What can the boys use\?/);
  assert.match(c, /id = "mcSettingsBtn"/); assert.match(c, /id = "mcSettings"/);
  assert.match(c, /\["gamePointsSettings", "linkedClassesSettings"\]/);
  assert.match(c, /headerEl\.after\(topBar\)/);
});
test('linked classes use a search box and chips', () => {
  assert.ok(html.includes('id="linkedClassSearch"') && html.includes('id="linkedClassResults"'));
  assert.ok(c.includes('data-add-class') && c.includes('data-chip'));
  assert.ok(c.includes('set-lobby-link'));
});
test('the Separate window button opens the full-page panel, which reads the same live data', () => {
  assert.match(bar, /classUrl\('multiplayer\/index\.html',currentClass\(\),\{view:'panel'\}\)/);
  assert.match(c, /get\("view"\) === "panel"/); assert.match(c, /boys-panel-page/);
  assert.match(css, /\.boys-panel-page \.bp-cols\{[^}]*minmax\(0,1\.7fr\) minmax\(0,1fr\) minmax\(0,2fr\)/);
  assert.match(c, /panelShown\(\)/);
});
test("the boys' view is unchanged: they only see what is open", () => {
  assert.match(c, /gameVisible = function \(game\) \{ return isTeacherView\(\) \|\| itemIsOpen\(game\.key\); \}/);
  for (const rule of css.split('\n').filter((l) => /^(#mcTopBar|#mcSettings|\.class-results|\.chips|\.chip|\.boys-panel-page)/.test(l))) assert.ok(!/^\.game|^#gameCategories/.test(rule));
});
