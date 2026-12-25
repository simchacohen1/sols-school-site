const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const policy = require('../arcade-open-policy.js');

const NOON = Date.parse('2026-12-08T17:00:00Z'); // 12:00 New York, a Tuesday
const MIN = 60000;
const nyTime = ms => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(ms);
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const toolIds = policy.ITEMS.filter(i => i.group === 'tool' && !i.exempt).map(i => i.id);
const gameIds = policy.ITEMS.filter(i => i.group === 'game').map(i => i.id);
const allIds = policy.ITEMS.filter(i => !i.exempt).map(i => i.id);
// Apply a flat update (as the teacher panel sends it) to a class record, the way Firebase does (null deletes).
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

test('everything is closed by default: every tool and every game, with no record, an empty record, or junk', () => {
  for (const state of [undefined, null, {}, { gamesLocked: false }, { itemAccess: 'x' }, { itemAccess: { openUntil: 'x', defaultOn: { chazara: 'yes' } } }]) {
    for (const id of allIds) {
      const r = policy.evaluate(state, id, NOON);
      assert.equal(r.open, false, id);
      assert.equal(r.reason, 'default-off', id);
    }
    assert.equal(policy.anyGameOpen(state, NOON), false);
  }
  assert.equal(policy.evaluate({}, 'not-a-real-tool', NOON).open, false);
});

test('there are tools and games in the list; Class Activities is a closed-by-default tool under Student tools', () => {
  assert.ok(toolIds.length >= 8 && gameIds.length >= 25);
  assert.deepEqual(policy.ITEMS.filter(i => i.exempt).map(i => i.id), [], 'nothing is exempt: everything starts closed');
  const item = policy.ITEMS.find(i => i.id === 'class-activities');
  assert.ok(item && item.group === 'tool' && !item.category && policy.isArcadeOnly('class-activities'));
  assert.equal(policy.evaluate({}, 'class-activities', NOON).open, false);
  assert.ok(!policy.idsInGroup('learning', {}, {}).includes('class-activities'), 'Class Activities is a tool: not in Learning Games');
  assert.ok(!policy.idsInGroup('recess', {}, {}).includes('class-activities'));
  assert.equal(policy.isGame('class-activities'), false, 'it is a tool: the games lock and daily minutes do not apply');
});

test('a timer opens ONE item and ends by itself; the others stay closed', () => {
  const state = { itemAccess: { openUntil: { chazara: NOON + 10 * MIN } } };
  assert.equal(policy.evaluate(state, 'chazara', NOON).open, true);
  assert.equal(policy.evaluate(state, 'chazara', NOON + 10 * MIN - 1).open, true);
  assert.equal(policy.evaluate(state, 'chazara', NOON + 10 * MIN).open, false);
  assert.equal(policy.evaluate(state, 'halacha', NOON).open, false);
  assert.equal(policy.evaluate(state, 'connect-four', NOON).open, false);
});

test('the old hard lock still wins over a timer and over a default, for games only (both sides kept)', () => {
  const open = { gamesLocked: true, itemAccess: { openUntil: { 'connect-four': NOON + MIN }, defaultOn: { ludo: true } } };
  assert.equal(policy.evaluate(open, 'connect-four', NOON).reason, 'locked');
  assert.equal(policy.evaluate(open, 'ludo', NOON).reason, 'locked');
  assert.equal(policy.anyGameOpen(open, NOON), false);
  // the Lock Games flag never closes a student tool
  assert.equal(policy.evaluate({ gamesLocked: true, itemAccess: { defaultOn: { chazara: true } } }, 'chazara', NOON).open, true);
});

test('per-item default: that item starts open; closing for today beats it; tomorrow it is back', () => {
  const base = { itemAccess: { defaultOn: { halacha: true } } };
  assert.equal(policy.evaluate(base, 'halacha', NOON).open, true);
  assert.equal(policy.evaluate(base, 'chazara', NOON).open, false);
  const closed = applyWrites(base, policy.closeWrites(['halacha'], NOON));
  assert.equal(policy.evaluate(closed, 'halacha', NOON).reason, 'closed-today');
  assert.equal(policy.evaluate(closed, 'halacha', closed.itemAccess.closedUntil.halacha + 1).open, true);
});

test('Open selected: the ticked items open, everything not ticked is closed, 10 / 20 / 30 minute timers, never past midnight', () => {
  const had = applyWrites({ itemAccess: { defaultOn: { halacha: true, ludo: true } } }, policy.openWrites(['yiddish'], NOON, 0));
  for (const m of [10, 20, 30]) {
    const next = applyWrites(had, policy.openOnlyWrites(['chazara', 'connect-four'], NOON, m));
    assert.equal(next.itemAccess.openUntil.chazara, NOON + m * MIN);
    assert.equal(policy.evaluate(next, 'chazara', NOON).open, true);
    assert.equal(policy.evaluate(next, 'connect-four', NOON).open, true);
    assert.equal(policy.evaluate(next, 'chazara', NOON + m * MIN).open, false);
    // not ticked: closed, even the one that was open and the ones that are open by default
    for (const id of allIds.filter(i => i !== 'chazara' && i !== 'connect-four')) assert.equal(policy.evaluate(next, id, NOON).open, false, id);
  }
  const late = Date.parse('2026-12-09T04:50:00Z'); // 11:50 pm New York
  assert.equal(policy.openWrites(['chazara'], late, 30)['itemAccess/openUntil/chazara'], policy.endOfNewYorkDay(late));
});

test('Open all and Close all', () => {
  const opened = applyWrites({}, policy.openWrites(allIds, NOON, 0));
  for (const id of allIds) assert.equal(policy.evaluate(opened, id, NOON).open, true, id);
  assert.equal(nyTime(opened.itemAccess.openUntil.chazara), '12/09/2026, 00:00');
  assert.equal(policy.evaluate(opened, 'chazara', opened.itemAccess.openUntil.chazara).open, false, 'a new day starts closed again');
  const closed = applyWrites(applyWrites({ itemAccess: { defaultOn: { halacha: true } } }, policy.openWrites(allIds, NOON, 0)), policy.closeWrites(allIds, NOON));
  for (const id of allIds) assert.equal(policy.evaluate(closed, id, NOON).open, false, id);
});

test('opening a game clears the old Lock Games flag; opening a tool does not touch it', () => {
  assert.equal(policy.openWrites(['connect-four'], NOON, 10).gamesLocked, false);
  assert.equal('gamesLocked' in policy.openWrites(['chazara'], NOON, 10), false);
});

test('the last selection is remembered as a preset and replaced next time', () => {
  const one = applyWrites({}, policy.presetWrites(['chazara', 'ludo']));
  assert.deepEqual(Object.keys(one.itemAccess.preset).sort(), ['chazara', 'ludo']);
  const two = applyWrites(one, policy.presetWrites(['halacha']));
  assert.deepEqual(Object.keys(two.itemAccess.preset), ['halacha']);
  assert.equal(policy.evaluate(two, 'halacha', NOON).open, false, 'a preset opens nothing by itself');
});

test('defaultWrites: only real, non-exempt items; off removes the default', () => {
  assert.deepEqual(policy.defaultWrites('chazara', true), { 'itemAccess/defaultOn/chazara': true });
  assert.deepEqual(policy.defaultWrites('chazara', false), { 'itemAccess/defaultOn/chazara': null });
  assert.deepEqual(policy.defaultWrites('made-up', true), {});
  assert.deepEqual(policy.defaultWrites('class-activities', true), { 'itemAccess/defaultOn/class-activities': true });
});

test('junk ids never reach the database', () => {
  assert.deepEqual(policy.openWrites(['../x', 'made-up', 'chazara', 'chazara'], NOON, 10), { 'itemAccess/openUntil/chazara': NOON + 10 * MIN, 'itemAccess/closedUntil/chazara': null });
});

test('the games hub is open when at least one game is open', () => {
  assert.equal(policy.anyGameOpen({ itemAccess: { openUntil: { chazara: NOON + MIN } } }, NOON), false);
  assert.equal(policy.anyGameOpen({ itemAccess: { openUntil: { 'connect-four': NOON + MIN } } }, NOON), true);
});

test('the end of the day is right on the clock-change days (23 and 25 hour days)', () => {
  assert.equal(nyTime(policy.endOfNewYorkDay(Date.parse('2026-03-08T15:00:00Z'))), '03/09/2026, 00:00');
  assert.equal(nyTime(policy.endOfNewYorkDay(Date.parse('2026-11-01T15:00:00Z'))), '11/02/2026, 00:00');
});

test('every page that uses the gate is either in the list or deliberately left out', () => {
  const seen = new Set();
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).forEach(e => {
    if (['node_modules', '.git', 'preview-pointer-repair', 'backend', '.claude'].includes(e.name)) return;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    if (!e.name.endsWith('.html')) return;
    const text = fs.readFileSync(p, 'utf8');
    for (const m of text.matchAll(/<script[^>]*game-gate\.js[^>]*>/g)) {
      const id = (m[0].match(/data-(?:game-id|b3-tool-id)="([^"]+)"/) || [])[1];
      if (id) seen.add(id);
    }
  });
  walk(path.join(__dirname, '..'));
  const leftOut = new Set(['multiplayer-center']); // the Games hub: gated by "at least one game open", and by the game key on game pages
  for (const id of seen) assert.ok(leftOut.has(id) || policy.isKnown(id), 'gate id missing from arcade-open-policy.js: ' + id);
  assert.ok(seen.size >= 15);
});

test('every game in the Games hub is in the list, and every item has a name', () => {
  const center = read('multiplayer/center.js');
  for (const m of center.matchAll(/\{ key: "([a-z0-9-]+)", name: "/g)) assert.ok(policy.isGame(m[1]), 'game missing from arcade-open-policy.js: ' + m[1]);
  for (const item of policy.ITEMS) assert.ok(item.name && /^[a-z0-9-]{1,40}$/.test(item.id));
});

test('student gate: closed unless open, friendly message, homework stays reachable, still behind the other locks (static)', () => {
  const gate = read('game-gate.js');
  assert.match(gate, /if\(!arcadeIsOpen\(\)&&!allowLock&&!teacherOverrideOpen\(\)&&!followActivityOpen&&!homeworkLink\(\)\)/);   // allowLock = "Allow now" during a class lock (lock-allow-core.js)
  assert.match(gate, /Games are closed right now/);
  assert.match(gate, /Your teacher can open them/);
  assert.match(gate, /Your teacher can open it/);
  assert.match(gate, /if \(!arcadeState \|\| arcadeState\.unreadable\) return \{ open: false/); // no data never opens anything (a failed read shows "Checking…", tests/game-gate-slow-connection.test.cjs)
  const decide = gate.slice(gate.indexOf('function decide('));
  assert.ok(decide.indexOf('arcadeIsOpen()') > 0 && decide.indexOf('arcadeIsOpen()') < decide.indexOf('var own=classStatus('));
  assert.ok(decide.indexOf('Fun Torah Tools is closed') > 0 && gate.indexOf('Your class is locked') > 0);
  assert.match(gate, /arcadeTimer = setTimeout/); // a timer ends by the clock
  assert.match(gate, /ARCADE_LEAVES = \["gamesLocked", "itemAccess", "schedule"]/);
  assert.match(gate, /get\("game"\)/); // game.html?game=x is judged by its own game
  assert.match(gate, /"hwItem"/);
});

test('teacher panel: Open/Closed switches, Open all, Close all, timers, per-item defaults', () => {
  const center = read('multiplayer/center.js');
  for (const id of ['whatBoysBtn', 'data-switch', 'itemChooser', 'itemTimerDlg', 'chooserSettingsLink', 'data-item']) assert.ok(center.includes(id), id);
  for (const m of ["5", "10", "15", "20", "30"]) assert.ok(center.includes(`["${m}", "${m} min"]`), m + " min"); assert.ok(center.includes(`["custom", "Custom…"]`));
  for (const fn of ['openWrites', 'closeWrites']) assert.ok(center.includes('policy.' + fn), fn);
  assert.match(center, /games-tools-settings\.html/);
  const html = read('multiplayer/index.html');
  assert.ok(html.indexOf('arcade-open-policy.js') > 0 && html.indexOf('arcade-open-policy.js') < html.indexOf('center.js'));
});

test('boys only see games that are open in the hub', () => {
  const center = read('multiplayer/center.js');
  assert.match(center, /gameVisible = function \(game\) \{ return isTeacherView\(\) \|\| itemIsOpen\(game\.key\); \}/);
});

test('the older Locks-panel unlock and the Multiplayer Center lock paths are still wired (both sides kept)', () => {
  const race = read('b3-race.js');
  assert.match(race, /B3GameGate\.isLocked\(\)/);
  assert.match(race, /gamesLocked/);
  const gate = read('game-gate.js');
  assert.match(gate, /b3lock:override/);
});

test('What\'s new tells teachers everything now starts closed', () => {
  const text = JSON.stringify(JSON.parse(read('shared/whats-new.json')));
  assert.match(text, /starts closed/i);
});

test('game categories: every game is Learning or Recess, with the suggested starting split', () => {
  assert.deepEqual(policy.GROUPS.map(g => g.id), ['learning', 'recess']);
  assert.deepEqual(policy.GROUPS.map(g => g.name), ['Learning Games', 'Recess Games']);
  const learning = policy.idsInGroup('learning'), recess = policy.idsInGroup('recess');
  assert.deepEqual([...learning, ...recess].sort(), [...gameIds].sort()); // every game exactly once; tools (Class Activities included) are never in a game category
  assert.equal(learning.filter(id => recess.includes(id)).length, 0);
  assert.deepEqual(learning.sort(), ['game-show', 'gematria', 'math-race', 'rashi-letters', 'shorashim', 'sols-shoroshim', 'weekly-quiz', 'yiddish']);
  assert.ok(!policy.idsInGroup('learning').includes('chazara')); // tools are never in a game category
});

test('game categories: the owner can move a game, junk falls back to the suggestion', () => {
  assert.equal(policy.groupOf('checkers', { checkers: 'learning' }), 'learning');
  assert.equal(policy.idsInGroup('learning', { checkers: 'learning' }).includes('checkers'), true);
  assert.equal(policy.idsInGroup('recess', { checkers: 'learning' }).includes('checkers'), false);
  assert.equal(policy.groupOf('yiddish', { yiddish: 'recess' }), 'recess');
  assert.equal(policy.groupOf('yiddish', { yiddish: 'banana' }), 'learning');
  assert.equal(policy.groupOf('yiddish', null), 'learning');
  assert.equal(policy.groupOf('not-a-game', {}), 'recess');
});

test('Open all Learning Games opens only the learning games and leaves everything else as it was', () => {
  const none = {};
  const writes = policy.openWrites(policy.idsInGroup('learning'), NOON, 20);
  const after = applyWrites(none, writes);
  for (const id of policy.idsInGroup('learning')) assert.equal(policy.evaluate(after, id, NOON + MIN).open, true, id);
  for (const id of policy.idsInGroup('recess')) assert.equal(policy.evaluate(after, id, NOON + MIN).open, false, id);
  for (const id of toolIds.filter(id => id !== 'class-activities')) assert.equal(policy.evaluate(after, id, NOON + MIN).open, false, id);
  for (const id of policy.idsInGroup('learning')) assert.equal(policy.evaluate(after, id, NOON + 21 * MIN).open, false, id + ' closes after the timer');
  // then Recess opens on top without closing Learning
  const both = applyWrites(after, policy.openWrites(policy.idsInGroup('recess'), NOON, 10));
  assert.equal(policy.evaluate(both, 'shorashim', NOON + MIN).open, true);
  assert.equal(policy.evaluate(both, 'tag', NOON + MIN).open, true);
  assert.equal(policy.evaluate(both, 'tag', NOON + 11 * MIN).open, false);
  assert.equal(policy.evaluate(both, 'shorashim', NOON + 11 * MIN).open, true);
});

test('teacher panel and Admin wiring for categories', () => {
  const center = read('multiplayer/center.js');
  assert.ok(center.includes('"chooserOpenGroup-"'));
  assert.match(center, /policy\.GROUPS\.forEach/);
  assert.match(center, /policy\.groupOf\(item\.id, groupMap, /);
  assert.match(center, /"\/gameGroups"/);
  const admin = read('admin.html'), mod = read('admin-game-groups.js');
  assert.ok(admin.includes('admin-game-groups.js') && admin.includes('arcade-open-policy.js') && admin.includes('B3AdminGameGroups.mount'));
  assert.match(admin, /owner&&window\.B3AdminGameGroups/); // owner only
  assert.match(mod, /games-tools-settings\.html\?scope=school/);
});
