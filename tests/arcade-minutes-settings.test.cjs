const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const policy = require('../arcade-open-policy.js');

const NOON = Date.parse('2026-12-08T17:00:00Z'); // 12:00 New York, a Tuesday
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
function applyWrites(state, writes) {
  const next = JSON.parse(JSON.stringify(state));
  for (const [key, value] of Object.entries(writes)) {
    const parts = key.split('/');
    let node = next;
    for (const p of parts.slice(0, -1)) node = node[p] = node[p] || {};
    if (value === null) delete node[parts[parts.length - 1]]; else node[parts[parts.length - 1]] = value;
  }
  return next;
}

test('daily minutes: no allowance = no limit; with one, a game closes for a boy when he has used it up, for the rest of the day', () => {
  const open = { itemAccess: { openUntil: { tag: NOON + 3600000 } } };
  assert.equal(policy.timeLeftSeconds(open, 'tag', 's1', 99999, NOON), null);
  assert.equal(policy.evaluateFor(open, 'tag', 's1', 99999, NOON).open, true);
  const limited = { itemAccess: { openUntil: { tag: NOON + 3600000 }, dailyMinutes: { tag: 10 } } };
  assert.equal(policy.evaluateFor(limited, 'tag', 's1', 599, NOON).open, true);
  assert.equal(policy.timeLeftSeconds(limited, 'tag', 's1', 540, NOON), 60);
  const used = policy.evaluateFor(limited, 'tag', 's1', 600, NOON);
  assert.deepEqual([used.open, used.reason, used.limitMinutes], [false, 'time-used', 10]);
  assert.equal(used.until, policy.endOfNewYorkDay(NOON)); // closed until tomorrow
  assert.equal(policy.evaluateFor(limited, 'checkers', 's1', 0, NOON).reason, 'default-off'); // another game is not affected
  assert.equal(policy.evaluateFor({ itemAccess: { dailyMinutes: { tag: 10 } } }, 'tag', 's1', 0, NOON).reason, 'default-off'); // closed stays closed
});

test('daily minutes only apply to games, never to tools', () => {
  assert.equal(policy.limitMinutes({ itemAccess: { dailyMinutes: { halacha: 5 } } }, 'halacha'), 0);
  assert.deepEqual(policy.settingWrites('dailyMinutes', 'halacha', 5), {});
  assert.deepEqual(policy.settingWrites('group', 'chazara', 'learning'), {});
});

test('extra minutes: one boy, one game, today only', () => {
  const day = policy.dayKey(NOON);
  assert.equal(day, '2026-12-08');
  const state = { itemAccess: { openUntil: { tag: NOON + 3600000 }, dailyMinutes: { tag: 10 }, extraMinutes: { [day]: { s1: { tag: 5 } } } } };
  assert.equal(policy.evaluateFor(state, 'tag', 's1', 600, NOON).open, true); // 10 + 5 extra
  assert.equal(policy.evaluateFor(state, 'tag', 's1', 900, NOON).open, false);
  assert.equal(policy.evaluateFor(state, 'tag', 's2', 600, NOON).open, false); // another boy gets nothing
  const tomorrow = NOON + 24 * 3600000;
  assert.equal(policy.extraMinutes(state, policy.dayKey(tomorrow), 's1', 'tag'), 0); // gone tomorrow
  assert.deepEqual(policy.extraWrites('s1', 'tag', 5, NOON), { 'itemAccess/extraMinutes/2026-12-08/s1/tag': 5 });
  assert.deepEqual(policy.extraWrites('s1', 'tag', 0, NOON), { 'itemAccess/extraMinutes/2026-12-08/s1/tag': null });
  assert.deepEqual(policy.extraWrites('../x', 'tag', 5, NOON), {});
  assert.deepEqual(policy.extraWrites('s1', 'halacha', 5, NOON), {});
  assert.deepEqual(policy.extraWrites('s1', 'tag', 5000, NOON), { 'itemAccess/extraMinutes/2026-12-08/s1/tag': 600 });
});

test('school defaults: used when the class has no value; the class value wins; reset removes the class values', () => {
  const school = { defaultOn: { tag: true, chazara: true }, dailyMinutes: { tag: 10 }, groups: { tag: 'learning' } };
  assert.equal(policy.evaluate({ school }, 'tag', NOON).open, true);
  assert.equal(policy.evaluate({ school }, 'checkers', NOON).open, false);
  assert.equal(policy.evaluate({ school, itemAccess: { defaultOn: { tag: false } } }, 'tag', NOON).open, false);
  assert.equal(policy.evaluate({ school, itemAccess: { defaultOn: { tag: false }, openUntil: { tag: NOON + 60000 } } }, 'tag', NOON).open, true);
  assert.equal(policy.limitMinutes({ school }, 'tag'), 10);
  assert.equal(policy.limitMinutes({ school, itemAccess: { dailyMinutes: { tag: 20 } } }, 'tag'), 20);
  assert.equal(policy.limitMinutes({ school, itemAccess: { dailyMinutes: { tag: 0 } } }, 'tag'), 0); // class says no limit
  assert.equal(policy.groupOf('tag', school.groups, null), 'learning');
  assert.equal(policy.groupOf('tag', school.groups, { tag: 'recess' }), 'recess');
  assert.equal(policy.groupOf('tag', null, null), 'recess');
  const reset = policy.resetWrites(['tag', 'chazara']);
  assert.deepEqual(reset, { 'itemAccess/defaultOn/tag': null, 'itemAccess/dailyMinutes/tag': null, 'itemAccess/group/tag': null, 'itemAccess/defaultOn/chazara': null });
  const after = applyWrites({ itemAccess: { defaultOn: { tag: false }, dailyMinutes: { tag: 0 }, group: { tag: 'recess' } } }, reset);
  assert.equal(policy.evaluate({ school, itemAccess: after.itemAccess }, 'tag', NOON).open, true);
});

test('settings writes: class and school paths, bad values refused', () => {
  assert.deepEqual(policy.settingWrites('defaultOn', 'chazara', true), { 'itemAccess/defaultOn/chazara': true, 'itemAccess/closedUntil/chazara': null });
  assert.deepEqual(policy.settingWrites('defaultOn', 'chazara', false), { 'itemAccess/defaultOn/chazara': false });
  assert.deepEqual(policy.settingWrites('defaultOn', 'chazara', null), { 'itemAccess/defaultOn/chazara': null });
  assert.deepEqual(policy.settingWrites('dailyMinutes', 'tag', 10), { 'itemAccess/dailyMinutes/tag': 10 });
  for (const bad of [601, 1.5, '10', -1]) assert.deepEqual(policy.settingWrites('dailyMinutes', 'tag', bad), {});
  assert.deepEqual(policy.settingWrites('group', 'tag', 'banana'), {});
  assert.deepEqual(policy.settingWrites('nope', 'tag', 1), {});
  assert.deepEqual(policy.settingWrites('defaultOn', 'class-activities', true), {});
  assert.deepEqual(policy.schoolSettingWrites('defaultOn', 'tag', true), { 'schoolDefaults/defaultOn/tag': true });
  assert.deepEqual(policy.schoolSettingWrites('dailyMinutes', 'tag', 10), { 'schoolDefaults/dailyMinutes/tag': 10 });
  assert.deepEqual(policy.schoolSettingWrites('group', 'tag', 'learning'), { 'gameGroups/tag': 'learning' });
});

test('the settings page, Admin, Student Screens, hub and gate are wired for minutes and settings', () => {
  const page = read('games-tools-settings.html'), js = read('games-tools-settings.js');
  for (const id of ['fSearch', 'resetAll', 'rows', 'boys', 'picked']) assert.ok(page.includes('id="' + id + '"'), id);
  assert.match(js, /policy\.settingWrites\('dailyMinutes'/);
  assert.match(js, /policy\.extraWrites/);
  assert.match(js, /policy\.resetWrites/);
  assert.match(js, /scope'\) === 'school'/);
  assert.match(page, /body\{[^}]*overflow:hidden/); // the page itself never scrolls
  assert.match(page, /\.secs\{[^}]*overflow:auto/); // only the sections scroll, in their own box
  assert.ok(page.includes('Reset to school defaults') && page.includes('Boys today'));
  for (const t of ['Student tools', 'Learning games', 'Recess games']) assert.ok(js.includes(t), t);
  assert.ok(js.includes('Every morning: ') && js.includes('Daily limit: ') && js.includes("'+5 min'") && js.includes('assets/item-icons/'));
  const gate = read('game-gate.js');
  for (const t of ['evaluateFor', 'startArcadeClock', "You've used your ", '/gameTime/', 'schoolDefaults']) assert.ok(gate.includes(t), t);
  // the generic "Games are locked right now" title must not replace the specific "You've used your N minutes" one
  assert.ok(gate.includes('!/^You.ve used your /.test(title)'));
  assert.match(gate, /Date\.now\(\) - arcadeLastActive > 60000/); // counts only while he is really playing
  assert.match(gate, /document\.visibilityState !== "visible"/);
  assert.ok(read('class-pointer-prototype/student-boards.js').includes('FTTExtraMinutes'));
  assert.ok(read('class-pointer-prototype/classroom.html').includes('extra-minutes.js'));
  // The owner reaches the school defaults from the Admin sidebar, and the owner-only tab opens even though the owner role arrives late.
  assert.ok(read('owner-sidebar.js').includes("id: 'games-defaults'") && read('owner-sidebar.js').includes('admin.html?tab=activities&panel=1'));
  assert.ok(read('admin.html').includes('currentTab!==wanted)showTab(wanted)'));
  // Safari/WebKit allows ~6 connections per host: the first access check (including the arcade reads) must finish BEFORE the live class
  // streams open, or in WebKit those reads queue behind the streams and the boy sees "Still checking access" instead of "Closed right now".
  assert.ok(gate.indexOf('ARCADE_LEAVES.map(function(leaf){return fetchJson') < gate.lastIndexOf('watchClassLive(watchedClassId, classPath);'));
  assert.equal((gate.match(/watchClassLive\(studentClassId, classPath\)/g) || []).length, 0);
  // The temp-class helper must work with a signed-in owner's token (GitHub's machines), under the real rules: itemAccess is written after
  // the class exists, and the Arcade record is cleared child by child (the rules give write access to the children, not to the class node).
  const helper = read('scripts/staging-test-class.mjs');
  assert.ok(helper.includes('arcadeKids') && helper.includes("await multi({ [`${arcadePath(id)}/itemAccess/defaultOn`]: open })"));
  assert.match(read('class-pointer-prototype/extra-minutes.js'), /policy\.extraWrites/);
  assert.match(read('multiplayer/center.js'), /itemUsage\[key\]/); // the hub hides a game a boy has used up
  assert.match(read('multiplayer/center.js'), /games-tools-settings\.html/);
  assert.match(read('admin-game-groups.js'), /games-tools-settings\.html\?scope=school/);
});

test('What\'s new mentions daily minutes and the settings page', () => {
  assert.match(JSON.stringify(JSON.parse(read('shared/whats-new.json'))), /daily minutes/i);
});

test('a closed game page keeps the friendly closed screen with a back-to-the-games button and is never silently redirected', () => {
  const gate = fs.readFileSync(path.join(__dirname, '..', 'game-gate.js'), 'utf8');
  const game = fs.readFileSync(path.join(__dirname, '..', 'multiplayer', 'game.js'), 'utf8');
  assert.match(gate, /id="b3GateHub"[^>]*>Back to the games</);
  const leave = game.slice(game.indexOf('async function leaveBecauseLocked'), game.indexOf('function lockWatch'));
  assert.doesNotMatch(leave, /backToCenter\(\)/, 'leaving a room because of a lock must not redirect');
});

test('setting an item open by default clears an earlier Close all of today', () => {
  const w = policy.settingWrites('defaultOn', 'chazara', true);
  assert.equal(w['itemAccess/defaultOn/chazara'], true);
  assert.equal(w['itemAccess/closedUntil/chazara'], null);
  assert.equal('itemAccess/closedUntil/chazara' in policy.settingWrites('defaultOn', 'chazara', false), false);
});

test('the browser spec takes turns across Chromium, Firefox and WebKit and uses its own class per browser', () => {
  const spec = fs.readFileSync(path.join(__dirname, '..', 'e2e-staging', 'arcade-everything-closed.spec.ts'), 'utf8');
  assert.match(spec, /arcade-everything-closed\.lock/, 'browsers must not run the spec at the same time (shared workspace settings)');
  assert.match(spec, /info\.project\.name/, 'each browser needs its own temp class');
  assert.doesNotMatch(spec, /'TEST-ARCADE-CLOSED'/, 'no fixed class name shared by all browsers');
});

test('temp-class cleanup works when the Arcade node is unreadable (live rules), and the spec ignores Safari cut-off fetch noise', () => {
  const helper = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'staging-test-class.mjs'), 'utf8');
  assert.match(helper, /try \{ arcadeKids = /, 'a refused listing of the Arcade node must not stop the cleanup');
  assert.match(helper, /arcadePath\(id\)\}\/itemAccess`\] = null/);
  const spec = fs.readFileSync(path.join(__dirname, '..', 'e2e-staging', 'arcade-everything-closed.spec.ts'), 'utf8');
  assert.match(spec, /due to access control checks/);
});

test('temp class never leaves or inherits stale arcade open items (a closed game must stay closed on every browser)', () => {
  const helper = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'staging-test-class.mjs'), 'utf8');
  // delete clears each Arcade child on its own, so one refused child (gamesLocked) cannot leave itemAccess behind
  assert.match(helper, /try \{ await multi\(\{ \[k\]: v \}\); \} catch/);
  // create clears any stale record first, and always lists the signed-in owner on the class
  assert.match(helper, /for \(const k of \['itemAccess', 'gamesLocked'\]\)/);
  assert.match(helper, /if \(process\.env\.FTT_STAGING_ID_TOKEN\) \{/);
  const spec = fs.readFileSync(path.join(__dirname, '..', 'e2e-staging', 'arcade-everything-closed.spec.ts'), 'utf8');
  assert.match(spec, /firebaseio\\.com/, 'bare cut-off database fetch URLs are Safari noise');
});
