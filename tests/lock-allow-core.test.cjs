// "Allow now": while a class is locked, the teacher lets one tool or game through without touching the normal open/closed list.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const policy = require('../arcade-open-policy.js');
globalThis.B3ArcadeOpen = policy;
const core = require('../lock-allow-core.js');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
// Mon 2026-12-14 1:00 pm New York = 18:00 UTC.
const NOW = Date.UTC(2026, 11, 14, 18, 0);

test('allowWrites uses the "Opened tools stay open" time and never goes past the end of today', () => {
  assert.deepEqual(core.allowWrites(['halacha'], NOW, 15), { 'itemAccess/allowUntil/halacha': NOW + 15 * 60000 });
  const day = policy.endOfNewYorkDay(NOW);
  assert.deepEqual(core.allowWrites(['shorashim'], NOW, 0), { 'itemAccess/allowUntil/shorashim': day });   // rest of today
  assert.deepEqual(core.allowWrites(['shorashim'], NOW, 900), { 'itemAccess/allowUntil/shorashim': day });
});
test('allowWrites never writes the normal list, an unknown item or a teacher-only page', () => {
  const w = core.allowWrites(['halacha', 'work-timer', 'nope', 'connect-four'], NOW, 10);
  assert.deepEqual(Object.keys(w).sort(), ['itemAccess/allowUntil/connect-four', 'itemAccess/allowUntil/halacha']);
  Object.keys(w).forEach(k => assert.ok(!/openUntil|closedUntil|defaultOn/.test(k)));
});
test('Stop allowing removes one, Stop allowing all removes every allowance', () => {
  assert.deepEqual(core.stopWrites(['halacha']), { 'itemAccess/allowUntil/halacha': null });
  const access = { allowUntil: { halacha: NOW + 1, chazara: NOW - 1 }, openUntil: { yiddish: NOW + 5 } };
  assert.deepEqual(core.stopAllWrites(access), { 'itemAccess/allowUntil/halacha': null, 'itemAccess/allowUntil/chazara': null });
});
test('allowedIds lists only allowances that have not run out, soonest first', () => {
  const access = { allowUntil: { halacha: NOW + 20 * 60000, chazara: NOW - 1, shorashim: NOW + 5 * 60000 } };
  assert.deepEqual(core.allowedIds(access, NOW), ['shorashim', 'halacha']);
  assert.equal(core.allowedUntil(access, 'chazara', NOW), 0);
});
test('an allowance lets an item through ONLY while the class is locked, never past the emergency lock', () => {
  const itemAccess = { allowUntil: { halacha: NOW + 60000 } };
  assert.equal(core.letsThrough({ locked: true, itemAccess, key: 'halacha', now: NOW }), true);
  assert.equal(core.letsThrough({ locked: false, itemAccess, key: 'halacha', now: NOW }), false);   // open class: the normal list decides
  assert.equal(core.letsThrough({ locked: true, emergency: true, itemAccess, key: 'halacha', now: NOW }), false);
  assert.equal(core.letsThrough({ locked: true, itemAccess, key: 'chazara', now: NOW }), false);   // everything else stays locked
  assert.equal(core.letsThrough({ locked: true, itemAccess, key: 'halacha', now: NOW + 60000 }), false);   // ran out
});
test('the Games hub opens during a lock only when a GAME is allowed', () => {
  assert.equal(core.letsThrough({ locked: true, itemAccess: { allowUntil: { halacha: NOW + 60000 } }, key: '', now: NOW }), false);
  assert.equal(core.letsThrough({ locked: true, itemAccess: { allowUntil: { 'connect-four': NOW + 60000 } }, key: '', now: NOW }), true);
});
test('platform class lock: locked mode or switched off, unless a timed unlock is running', () => {
  assert.equal(core.platformLocked({ access: { mode: 'locked' } }, NOW), true);
  assert.equal(core.platformLocked({ siteEnabled: false, access: {} }, NOW), true);
  assert.equal(core.platformLocked({ siteEnabled: true, access: { mode: 'open' } }, NOW), false);
  assert.equal(core.platformLocked({ access: { mode: 'locked', openUntil: NOW + 1 } }, NOW), false);
  assert.equal(core.platformLocked(null, NOW), false);
});
test('the gate lets an allowed item through the class lock and the closed list, after the tool switches', () => {
  const gate = read('game-gate.js');
  assert.match(gate, /lock-allow-core\.js\?v=/);
  assert.match(gate, /var allowLock=allowedDuringLock\(\);/);
  assert.match(gate, /if\(!arcadeIsOpen\(\)&&!allowLock&&!teacherOverrideOpen\(\)/);
  assert.match(gate, /if\(!allowLock&&!starOpen&&/);
  assert.match(gate, /if \(allowLock\) \{ syncEmbeddedGameOverride\(true\); showOpen\(\); return; \}/);
  // The ET/WT allowance comes after the class's activity switch (it never reopens a tool turned off for the class).
  assert.ok(gate.indexOf('if (allowLock) { syncEmbeddedGameOverride') > gate.indexOf('!gameIsEnabledForClass(lastSettings, studentClassId)'));
  // The student tool access check comes first too.
  assert.ok(gate.indexOf('var allowLock=allowedDuringLock();') > gate.indexOf('B3StudentTools.allowed(assignedClass'));
});
test('the teacher panel has Allow now / Stop allowing while locked, and the hub shows only allowed games', () => {
  const center = read('multiplayer/center.js');
  assert.match(center, /"Allow now"/);
  assert.match(center, /"Stop allowing"/);
  assert.match(center, /Stop allowing all/);
  assert.match(center, /allowCore\.allowWrites\(\[item\.id\], schoolNow\(\), minutes, closesAt\(\)\)/);   // the "Opened tools stay open" time
  assert.match(center, /classLock\.was === true && !locked/);   // unlocking goes back to the normal list
  assert.match(center, /if \(allow && allow\.locked\) return allow\.ids\.indexOf\(key\) > -1;/);
  assert.match(read('multiplayer/index.html'), /lock-allow-core\.js\?v=[^"]+"><\/script><script defer src="center\.js/);
});
