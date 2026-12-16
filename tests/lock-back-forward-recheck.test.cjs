'use strict';
/* Regression: with a class locked, the browser Back button must never show an old UNLOCKED page, a tab coming back must re-check,
   and a lock must reach every open tab within seconds (Mon Dec 7 2026: boys got into Manhunt, other multiplayer games and
   Shorashim while ET was locked; a lock took ~5 minutes to reach some). Source-level guards for game-gate.js and student-lock.js
   (the real-browser run is e2e-staging/lock-back-forward.spec.ts). */
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const gate = fs.readFileSync('game-gate.js', 'utf8').replace(/\r\n/g, '\n');
const lock = fs.readFileSync('student-lock.js', 'utf8').replace(/\r\n/g, '\n');

test('game-gate: a page shown again from the back/forward cache is covered and re-checked before it can be used', () => {
  const m = gate.match(/function recheckAfterShow\(event\) \{([\s\S]*?)\n  \}\n  window\.addEventListener\("pageshow", recheckAfterShow\);/);
  assert.ok(m, 'pageshow handler exists');
  const body = m[1];
  assert.match(body, /event\.persisted/, 'bfcache restore is detected');
  assert.match(body, /type === "back_forward"/, 'a back_forward navigation is detected too');
  assert.match(body, /recheckPending = true/);
  assert.match(body, /requestInFlight = false/, 'a read frozen mid-flight must not block the new check');
  assert.match(body, /showClosed\("Checking access…"/, 'the cover goes up BEFORE the network answers');
  assert.ok(body.indexOf('showClosed(') < body.indexOf('checkNow()'), 'cover first, then the fresh read');
  assert.match(body, /settingsLive\.open\(\)/, 'the live stream is reopened');
});

test('game-gate: the Checking cover keeps a real lock state (no unlocked flash for multiplayer pages)', () => {
  assert.match(gate, /showClosed\("Checking access…", "[^"]+", gateLocked, "waiting"\)/);
});

test('game-gate: after Back, a failed read keeps the cover and retries instead of trusting the stale unlocked answer', () => {
  assert.match(gate, /if \(lastSettings && studentActive && !recheckPending\) decide\(lastSettings\);/);
  assert.match(gate, /recheckPending = false;\n\s+decide\(settings \|\| \{\}\);/, 'only a fresh answer ends the check');
  assert.match(gate, /setTimeout\(checkNow, FAILED_CHECK_RETRY_MS\)/);
});

test('game-gate: tab focus and tab switch still re-check', () => {
  assert.match(gate, /window\.addEventListener\("focus", checkNow\)/);
  assert.match(gate, /visibilityState === "visible"\) \{ settingsLive\.open\(\); checkNow\(\); \}/);
});

test('game-gate: a lock reaches an open tab within seconds (10 s poll while visible, silent-stream watchdog)', () => {
  const poll = Number((gate.match(/var POLL_INTERVAL_MS = (\d+)/) || [])[1]);
  assert.ok(poll > 0 && poll <= 10000, 'visible tabs poll every 10 s or faster, was ' + poll);
  assert.match(gate, /setInterval\(function \(\) \{ if \(document\.visibilityState !== "hidden"\) checkNow\(\); \}, POLL_INTERVAL_MS\)/);
  assert.match(gate, /addEventListener\("keep-alive"/, 'stream keep-alives are tracked');
  assert.match(gate, /Date\.now\(\) - settingsLive\.lastSeenAt > STREAM_SILENT_MS/);
  const silent = Number((gate.match(/var STREAM_SILENT_MS = (\d+)/) || [])[1]);
  assert.ok(silent > 30000 && silent <= 60000, 'longer than the 30 s keep-alive, short enough to matter');
});

test('game-gate: leaving the page drops the live streams (keeps the page cache-friendly)', () => {
  assert.match(gate, /window\.addEventListener\("pagehide", function \(\) \{ settingsLive\.close\(\); closeClassWatch\(\); \}\)/);
});

test('student-lock: pageshow from the back/forward cache re-reads the locks and re-evaluates at once', () => {
  assert.match(lock, /window\.addEventListener\('pageshow', function \(e\) \{ if \(e && e\.persisted\) \{ refreshLocks\(\); evaluate\(\); \} \}\)/);
  assert.match(lock, /setInterval\(function \(\) \{ if \(document\.visibilityState !== 'hidden'\) refreshLocks\(\); \}, 5000\)/);
  assert.match(lock, /document\.addEventListener\('visibilitychange', function \(\) \{ if \(document\.visibilityState === 'visible'\) refreshLocks\(\); \}\)/);
});

test('every multiplayer game page and Shorashim load both the gate and the lock script', () => {
  for (const f of ['multiplayer/index.html', 'multiplayer/game.html', 'multiplayer/playground.html', 'shorashim/index.html']) {
    const html = fs.readFileSync(f, 'utf8');
    assert.match(html, /game-gate\.js\?v=/, f + ' loads the gate');
    assert.match(html, /student-lock\.js\?v=/, f + ' loads the lock script');
  }
});
