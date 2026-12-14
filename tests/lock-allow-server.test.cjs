'use strict';
// HIGH RISK piece of "Allow now": the itemAccess/allowUntil rule and the server checks (Arcade, My Island, Class Activities, Labs).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const allow = require('../backend/functions/lock-allow-server.cjs');
// Mon 2026-12-14 1:00 pm New York = 18:00 UTC, inside B3 ET's default lock hours (12:45-1:32).
const DATE = new Date(Date.UTC(2026, 11, 14, 18, 0)), NOW = DATE.getTime();
const allowed = id => ({ allowUntil: { [id]: NOW + 600000 } });

test('both function folders have the same helper', () => {
  assert.equal(fs.readFileSync('backend/functions-staging/lock-allow-server.cjs', 'utf8'), fs.readFileSync('backend/functions/lock-allow-server.cjs', 'utf8'));
});
test('a platform class: allowed only while it is locked, never past the emergency lock', () => {
  const locked = { access: { mode: 'locked' } };
  assert.equal(allow.allowedThroughLock({ item: 'chazara', classId: 'c1', classRow: locked, itemAccess: allowed('chazara'), date: DATE }), true);
  assert.equal(allow.allowedThroughLock({ item: 'halacha', classId: 'c1', classRow: locked, itemAccess: allowed('chazara'), date: DATE }), false);
  assert.equal(allow.allowedThroughLock({ item: 'chazara', classId: 'c1', classRow: { access: { mode: 'open' } }, itemAccess: allowed('chazara'), date: DATE }), false);
  assert.equal(allow.allowedThroughLock({ item: 'chazara', classId: 'c1', classRow: { access: { mode: 'locked', openUntil: NOW + 1 } }, itemAccess: allowed('chazara'), date: DATE }), false);
  assert.equal(allow.allowedThroughLock({ item: 'chazara', classId: 'c1', settings: { siteEnabled: false }, classRow: locked, itemAccess: allowed('chazara'), date: DATE }), false);
  assert.equal(allow.allowedThroughLock({ item: 'chazara', classId: 'c1', classRow: locked, itemAccess: { allowUntil: { chazara: NOW - 1 } }, date: DATE }), false);
});
test('B3 ET / WT: the Class Access lock (manual or schedule) decides whether it is locked', () => {
  assert.equal(allow.classLocked({ classId: 'et', settings: { classAccess: { et: { mode: 'locked' } } }, date: DATE }), true);
  assert.equal(allow.classLocked({ classId: 'et', settings: { classAccess: { et: { mode: 'open' } } }, date: DATE }), false);
  assert.equal(allow.classLocked({ classId: 'et', settings: { classAccess: { et: { mode: 'locked', openUntil: NOW + 1 } } }, date: DATE }), false);
  assert.equal(allow.anyGameThrough({ classId: 'et', settings: { classAccess: { et: { mode: 'locked' } } }, itemAccess: allowed('connect-four'), date: DATE }), true);
  assert.equal(allow.anyGameThrough({ classId: 'et', settings: { classAccess: { et: { mode: 'locked' } } }, itemAccess: allowed('halacha'), date: DATE }), false);
});
test('unknown items and teacher-only pages are never let through', () => {
  const locked = { access: { mode: 'locked' } };
  assert.equal(allow.allowedThroughLock({ item: 'work-timer', classId: 'c1', classRow: locked, itemAccess: allowed('work-timer'), date: DATE }), false);
  assert.equal(allow.allowedThroughLock({ item: 'nope', classId: 'c1', classRow: locked, itemAccess: allowed('nope'), date: DATE }), false);
});
test('the servers are wired: Arcade (hub + each game), My Island, Class Activities, Labs, in both folders', () => {
  for (const dir of ['backend/functions', 'backend/functions-staging']) {
    const mg = fs.readFileSync(dir + '/multiplayer-games.js', 'utf8');
    assert.match(mg, /if \(lockAllow\.anyGameThrough\(\{ classId, settings: siteSettings/, dir + ' classGamesLocked');
    assert.match(mg, /through\.ids\.includes\(gameKey\)\) return;\r?\n\s*throw new HttpsError\('permission-denied', 'Only the games your teacher allowed/, dir + ' assertGameOn: other games stay closed');
    assert.match(mg, /\}\) && !lockAllow\.anyGameThrough\(\{ classId: actor\.classId/, dir + ' the Arcade lock check');
    assert.match(fs.readFileSync(dir + '/my-island.js', 'utf8'), /lockAllow\.allowedThroughLock\(\{ item: 'my-island'/, dir + ' My Island');
    assert.match(fs.readFileSync(dir + '/class-activities-core.cjs', 'utf8'), /if\(!open&&!lockAllow\.allowedThroughLock\(\{item:FEATURE/, dir + ' Class Activities');
    assert.match(fs.readFileSync(dir + '/teacher-labs-core.cjs', 'utf8'), /if\(!ok\)return lockAllow\.allowedThroughLock\(\{item:itemOf\(id\)/, dir + ' Labs');
  }
});
test('rules: allowUntil is a teacher-only number per item, in both rules files', () => {
  for (const f of ['firebase-rules.json', 'firebase-rules.hardened.json']) {
    const node = JSON.parse(fs.readFileSync(f, 'utf8')).rules.multiplayerCenter.workspaces.$workspaceId.classes.$classId.itemAccess;
    assert.equal(node.allowUntil.$item['.validate'], node.openUntil.$item['.validate'], f);
    assert.equal(node.allowUntil['.write'], undefined, f + ': no write of its own (the itemAccess teacher-only write applies)');
  }
});
