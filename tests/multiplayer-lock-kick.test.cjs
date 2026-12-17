'use strict';
// A site lock or a class lock (game-gate.js) must take students out of Arcade rooms, in the card games AND in Playground
// (Tag / Manhunt, which have no server in between).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('game-gate announces real locks (and only real locks) to the page', () => {
  const gate = read('game-gate.js');
  assert.match(gate, /b3gate:state/);
  assert.match(gate, /window\.B3GameGate = \{[^}]*isLocked/);
  for (const message of ['The administrator has activated the emergency lock.', 'is locked right now'])
    assert.ok(gate.split(/\r?\n/).some(line => line.includes(message) && /,\s*true\)/.test(line)), message);
  assert.match(gate, /var said=classClosedText\(own\);showClosed\(said\[0\],said\[1\],true\)/);   // class time, or a locked class
  // A sign-in problem or a slow check is not a lock: nobody is thrown out of a game because of those.
  assert.doesNotMatch(gate, /Please sign in again[^\n]*true\)/);
  assert.doesNotMatch(gate, /Still checking access[^\n]*true\)/);
});

test('Playground loads the gate and leaves the room when the site / class lock starts', () => {
  const html = read('multiplayer/playground.html'), js = read('multiplayer/playground.js');
  assert.match(html, /game-gate\.js\?v=[^"]+" data-game-id="multiplayer-center"/);
  assert.match(js, /addEventListener\('b3gate:state'/);
  assert.match(js, /locked = \(teacherLocked \|\| gateLocked\) && !me\.teacher/);
  assert.match(js, /if \(myHub\) removeIfMine\(myHub\)/);
});

test('card games leave the room (server "leave" is still allowed while locked) when the lock starts', () => {
  const js = read('multiplayer/game.js');
  assert.match(js, /addEventListener\('b3gate:state'/);
  assert.match(js, /action: 'leave'/);
  const policy = read('backend/functions/multiplayer-games.js');
  assert.match(policy, /!\['leave', 'cleanup', 'list-rooms'\]\.includes\(data\.action\) && !allowsMultiplayer/);
});

test('every page that loads the gate uses the same gate version', () => {
  const versions = new Set();
  for (const f of ['multiplayer/index.html', 'multiplayer/game.html', 'multiplayer/playground.html', 'yiddish/index.html'])
    versions.add(/game-gate\.js\?v=([^"]+)"/.exec(read(f))[1]);
  assert.equal(versions.size, 1);
});
