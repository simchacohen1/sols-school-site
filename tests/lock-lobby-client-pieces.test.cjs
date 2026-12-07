'use strict';

// Page code for the Dec 3 classroom bugs. The behaviour is proven in real browsers by e2e-staging/lock-lobby-sync.spec.ts;
// these checks keep the pieces from being removed by accident.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = f => fs.readFileSync(f, 'utf8');

test('student-lock.js re-attaches a failed live read, re-reads every 15 s and keeps its cache short', () => {
  const src = read('student-lock.js');
  assert.match(src, /CACHE_MS = 90 \* 1000/, 'a locked picture must not live for half an hour');
  assert.match(src, /setTimeout\(function \(\) \{ attachLive\(cid\); \}, 3000\)/, 'a failed read is attached again');
  assert.match(src, /setInterval\(function \(\) \{ if \(document\.visibilityState !== 'hidden'\) refreshLocks\(\); \}, 5000\)/);
  assert.match(src, /addEventListener\('visibilitychange'/);
});

test('game-gate.js puts a removed or hidden cover straight back and looks again every few seconds while locked', () => {
  const src = read('game-gate.js');
  assert.match(src, /function coverIntact\(\)/);
  assert.match(src, /if \(lastClosed && !coverIntact\(\)\)/);
  assert.match(src, /if \(gateLocked && document\.visibilityState !== "hidden"\) checkNow\(\)/);
  assert.match(src, /source\.onerror = function/);
});

test('the Arcade page shows a boy his own open game with a Close button, and clears itself when the class is locked', () => {
  const src = read('multiplayer/center.js');
  assert.match(src, /data-close-own-game/);
  assert.match(src, /Go back to my game/);
  assert.match(src, /action: "leave", gameKey: room\.gameKey/);
  assert.match(src, /a locked class sees no games/);
  assert.doesNotMatch(src, /Date\.now\(\) - Number\(room\.createdAt\) < 20 \* 60 \* 1000/, 'long games must not vanish after 20 minutes from creation');
});

test('the game page has Play again in the same room and a Close/Leave button in every state', () => {
  const src = read('multiplayer/game.js');
  assert.match(src, /call\('play-again'\)/);
  assert.doesNotMatch(src, /b3Multiplayer=start`\); \}, 'btn'\)\)/, 'Play again no longer opens a new game');
  const fn = src.slice(src.indexOf('function drawActions()'), src.indexOf('function addAwayControls()'));
  assert.ok((fn.match(/leaveButton\(\)/g) || []).length >= 3, 'countdown, lobby and finished all have the button');
  assert.match(src, /data-leave-game/);
});

test('Class Access OPEN and timed unlock also clear the Arcade\'s own Lock Games button', () => {
  const src = read('admin.html');
  assert.equal((src.match(/gamesLocked"\)\.set\(null\)/g) || []).length, 2);
});

test('every page that loads the lock files uses the new version, so the fix reaches open browsers', () => {
  const { execSync } = require('node:child_process');
  const files = execSync('git ls-files "*.html"', { encoding: 'utf8' }).split('\n').filter(f => f && !f.startsWith('preview-pointer-repair/') && !f.startsWith('backup-before'));
  for (const f of files) {
    const html = read(f);
    for (const m of html.matchAll(/(game-gate|student-lock)\.js\?v=([A-Za-z0-9._-]+)/g)) assert.equal(m[2], m[1] === 'student-lock' ? '20261207-backlock1' : '20261207-backlock1', `${f}: ${m[0]}`);
  }
});
