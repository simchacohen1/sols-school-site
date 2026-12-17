const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const policy = require('../arcade-open-policy.js');
const status = require('../boys-panel-status.js');

const NOW = Date.parse('2026-12-09T20:00:00Z');
const gameId = policy.ITEMS.find(i => i.group === 'game' && !i.exempt).id;
const toolId = policy.ITEMS.find(i => i.group === 'tool' && !i.exempt).id;

test('status says "All closed" when nothing is open, and counts what is open', () => {
  assert.equal(status.summarize(policy, {}, NOW).text, 'All closed');
  assert.equal(status.summarize(policy, {}, NOW).open, 0);
  const state = { itemAccess: { openUntil: { [gameId]: NOW + 600000, [toolId]: NOW + 600000 } } };
  const s = status.summarize(policy, state, NOW);
  assert.equal(s.open, 2);
  assert.equal(s.text, '2 open');
  assert.ok(s.total >= 2);
});

test('status follows a timed opening that has run out, and the games lock', () => {
  const state = { itemAccess: { openUntil: { [gameId]: NOW + 1000 } } };
  assert.equal(status.summarize(policy, state, NOW).text, '1 open');
  assert.equal(status.summarize(policy, state, NOW + 2000).text, 'All closed');
  const locked = { gamesLocked: true, itemAccess: { openUntil: { [gameId]: NOW + 600000 } } };
  assert.equal(status.summarize(policy, locked, NOW).text, 'All closed', 'a locked game is not counted as open');
});

test('status uses the same rule as the Multiplayer Center panel (the shared policy, not its own copy)', () => {
  const s = read('boys-panel-status.js');
  assert.match(s, /policy\.evaluate\(/);
  assert.match(s, /multiplayerCenter\/workspaces\//);
  for (const leaf of ['gamesLocked', 'itemAccess', 'schoolDefaults']) assert.match(s, new RegExp(leaf));
});

test('the lock button in the class bar opens the "What can the boys use?" panel, with the status beside it', () => {
  const s = read('teacher-global-controls.js');
  assert.match(s, /lock\.addEventListener\('click', function\(\)\{ act\('boys'\); \}\)/);
  assert.match(s, /bar\.append\(classBtn, lock, boysStatus, timerSlot, pointer\)/);
  assert.match(s, /classUrl\('multiplayer\/index\.html', id, \{embed:'boys-panel'\}\)/, 'the pop-up is the Multiplayer Center panel itself');
  assert.match(s, /id = 'fttBoysStatus'/);
  assert.match(s, /boys-panel-status\.js/);
});

test('Teacher Home (owner home bar) gets its own button and status; Class Access stays reachable', () => {
  const s = read('teacher-global-controls.js');
  assert.match(s, /id = 'fttHomeBoysBtn'/);
  assert.match(s, /id = 'fttHomeBoysStatus'/);
  assert.match(s, /homeBoys\.addEventListener\('click',function\(\)\{act\('boys'\);\}\)/);
  assert.doesNotMatch(s, /accessSwitch/);   // the pop-up is the boys panel only; Class Access lives in the Admin sidebar
  assert.match(read('owner-sidebar.js'), /id: 'class-access'.*admin\.html\?tab=access/);
  assert.match(s, /classUrl\('admin\.html', id, \{tab:'access',embed:'1'\}\)/);
});

test('the pop-up closes when the panel inside reports it closed, and never leaves the page', () => {
  const g = read('teacher-global-controls.js');
  assert.match(g, /ftt-boys-panel-closed/);
  assert.match(g, /e\.source===boysFrame\.contentWindow/);
  const c = read('multiplayer/center.js');
  assert.match(c, /get\("embed"\) === "boys-panel"/);
  assert.match(c, /ftt-boys-panel-closed/);
  assert.match(c, /postMessage\(\{ type: "ftt-boys-panel-closed" \}, location\.origin\)/);
  assert.match(read('multiplayer/center.css'), /\.boys-panel-embed #itemChooser/);
});

test('Multiplayer Center keeps its own panel (Choose what to open, Open all, Close all) untouched', () => {
  const c = read('multiplayer/center.js');
  for (const id of ['whatBoysBtn', 'data-switch', 'What can the boys use?']) assert.ok(c.includes(id), id);
});

test('the bar sits on the Class Pointer top bar and every teacher page through the one shared script', () => {
  const g = read('teacher-global-controls.js');
  assert.match(g, /class-pointer-prototype\/classroom\.html/);
  assert.match(g, /\.cp-topbar/);
  assert.match(g, /ftt-boys-status/);
  assert.match(g, /@media\(max-width:620px\)\{\.ftt-boys-status\{display:none\}\}/, 'the status never crowds the small-window bar');
});

test("Class Pointer's own Lock button opens the boys panel and shows its status", () => {
  const s = read('class-pointer-prototype/classroom-annotate.js');
  assert.match(s, /id:'lock',icon:'🔒',label:'Lock',title:'What can the boys use\?/);
  assert.match(s, /fttBoysStatus/);
  assert.match(s, /getElementById\('fttTeacherQuickLock'\)\?\.click\(\)/);
});

test('the pop-up sits above every page bar (Class Pointer bars use huge z-index values)', () => {
  assert.match(read('teacher-global-controls.js'), /#fttTeacherQuickModal{position:fixed;inset:0;z-index:2147483647;/);
});

test('the owner home bar shows one lock: the old Class Access lock gives way to the boys panel button', () => {
  assert.match(read('teacher-global-controls.js'), /#homeClassBar:has\(#fttHomeBoysBtn\) #homeClassLock\{display:none\}/);
});

test('the Class Pointer status pill leaves the top bar alone on laptop-size windows (the bar must never overflow)', () => {
  assert.match(read('class-pointer-prototype/teacher-dashboard.css'), /@media\(max-width:1499px\)\{\.cp-topbar \.cp-boys-pill\{display:none\}\}/);
});

test('the pop-up hides the panel frame behind a spinner until the panel says it is drawn (no flash of the old arcade page)', () => {
  const g = read('teacher-global-controls.js'), c = read('multiplayer/center.js');
  assert.match(c, /type: "ftt-boys-panel-ready"/);
  assert.match(g, /ftt-boys-panel-ready/);
  assert.match(g, /function setBoysLoading\(on\)/);
  assert.match(g, /boysFrame\.style\.opacity = on \? '0' : ''/);
  assert.match(g, /setBoysLoading\(true\)/);
  assert.match(g, /12000/, 'never stuck on the spinner');
});
