'use strict';
// Boys see their game time limits: "X min left today" on the game card, a small countdown in the game, a friendly warning at 1 minute left.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const policy = require('../arcade-open-policy.js');
const read = (p) => fs.readFileSync(p, 'utf8');
const gate = read('game-gate.js'), hub = read('multiplayer/center.js'), css = read('multiplayer/center.css');

test('the numbers the card and the countdown show come from the one shared policy (limit + the teacher\'s +5, minus play time)', () => {
  const now = Date.now(), day = policy.dayKey(now);
  const state = { itemAccess: { dailyMinutes: { tag: 2 } } };
  assert.equal(policy.timeLeftSeconds(state, 'tag', 's1', 0, now), 120);
  assert.equal(policy.timeLeftSeconds(state, 'tag', 's1', 65, now), 55);
  assert.equal(policy.timeLeftSeconds({ itemAccess: {} }, 'tag', 's1', 0, now), null, 'no limit: nothing to show');
  state.itemAccess.extraMinutes = { [day]: { s1: { tag: 5 } } };
  assert.equal(policy.timeLeftSeconds(state, 'tag', 's1', 65, now), 355, 'an extra +5 raises it');
  assert.equal(policy.timeLeftSeconds(state, 'tag', 's2', 65, now), 55, 'only for that boy');
});

test('the game card shows "X min left today" for a boy only when the game has a limit, and redraws when it changes', () => {
  assert.match(hub, /var timeLeftLabel = function \(game\)/);
  assert.match(hub, /if \(isTeacherView\(\)[^)]*\) return "";/);
  assert.match(hub, /left today/);
  assert.match(hub, /timeLeftSeconds\(itemState, game\.key, sessionId, itemUsage\[game\.key\] \|\| 0, schoolNow\(\)\)/);
  assert.match(hub, /game\.key \+ "\|" \+ timeLeftLabel\(game\)/, 'the redraw key includes the label, so +5 and the passing minutes update the card');
  assert.match(hub, /make\("span", "game-time-left", timeLeft\)/);
  assert.match(css, /\.game-time-left\{/);
});

test('in the game: a corner countdown and a 1-minute warning, in their own reserved strip, closing by themselves', () => {
  assert.match(gate, /function updateTimeTag\(\)/);
  assert.match(gate, /id = "b3-time-corner"/); assert.match(gate, /id = "b3-time-left"/); assert.match(gate, /id = "b3-time-warning"/);
  assert.match(gate, /"1 minute left of " \+ \(item \? item\.name : "this game"\) \+ " today"/);
  assert.match(gate, /timeWarned = false;\s*\/\/ more time was given/);
  assert.match(gate, /setTimeout\(function \(\) \{ if \(el\.parentNode\)[^}]*\}, 9000\)/, 'the warning closes on its own');
  assert.match(gate, /aria-label", "Close"/, 'and has a ✕');
  assert.match(gate, /data-overlap-ok/);
  // shown when the game is open, hidden when the closed screen shows, refreshed with every counting step
  assert.match(gate, /updateTimeTag\(\);\s*recordUsage\(\);/);
  assert.match(gate, /function showClosed\(title, message, isLock, waiting\) \{\s*lastClosed = [^;]*;\s*removeTimeTag\(\);/);
  assert.match(gate, /arcadeCountedAt = Date\.now\(\);\s*updateTimeTag\(\);/);
});
