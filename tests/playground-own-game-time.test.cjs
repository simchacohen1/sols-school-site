'use strict';
// Monday 14 Dec 2026: time in the Playground was counted against Manhunt's 10 minutes. Each game counts only its own time.
// Runs the real counting code of game-gate.js with a pretend clock and database.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const policy = require('../arcade-open-policy.js');
const gate = fs.readFileSync(path.join(__dirname, '..', 'game-gate.js'), 'utf8').replace(/\r\n/g, '\n');
const play = fs.readFileSync(path.join(__dirname, '..', 'multiplayer/playground.js'), 'utf8');
const cut = (from, to) => { const a = gate.indexOf(from), b = gate.indexOf(to, a); assert.ok(a > 0 && b > a, from); return gate.slice(a, b); };

function page(game, limits) {
  const saved = {}, events = []; let tick = null;
  const open = Object.fromEntries(['tag', 'manhunt'].map(k => [k, Date.now() + 9e6]));
  const document = { visibilityState: 'visible', addEventListener() {} };
  const window = { B3ArcadeOpen: policy, addEventListener() {}, dispatchEvent: e => events.push(e.detail),
    firebase: { database: () => ({ ref: p => ({ transaction: fn => { const k = p.split('/').pop(); saved[k] = fn(saved[k]); } }) }) } };
  const src = `
    var gameId='multiplayer-center', studentActive=true, followActivityOpen=false, lastSettings={}, requestInFlight=false, waitingSince=0, WORKSPACE_ID='w';
    var arcadeState={itemAccess:{openUntil:open,dailyMinutes:limits}}, arcadeStudentId='s1', arcadeDay=policy.dayKey(Date.now()), arcadeUsage={}, arcadePending={}, arcadeClock=null, arcadeLastActive=Date.now(), arcadeLastVerdict=null, arcadeCountedAt=0, decisions=0;
    function isGuestPreview(){return false} function oneLockOn(){return false} function teacherOverrideOpen(){return false} function updateTimeTag(){} function listNow(){return arcadeState} function schoolNow(){return Date.now()}
    function decide(){decisions++;var k=itemKey();arcadeLastVerdict=policy.evaluateFor(arcadeState,k,'s1',arcadeUsage[k]||0,Date.now());arcadeLastVerdict.key=k;if(!arcadeLastVerdict.open)endedThatGame()}
    ${cut('  function redecide()', '  // Homework a teacher gave stays reachable')}
    ${cut('  function startArcadeClock(classId)', '  function watchClassLive(')}
    decide(); startArcadeClock('c');
    return {setPlaying,canPlay,usage:()=>arcadeUsage,key:itemKey,redecide,verdict:()=>arcadeLastVerdict};`;
  const api = new Function('window', 'document', 'location', 'policy', 'open', 'limits', 'setInterval', 'CustomEvent', src)(
    window, document, { search: '?game=' + game }, policy, open, limits, fn => { tick = fn; return 1; }, class { constructor(t, o) { this.type = t; this.detail = o.detail; } });
  return { ...api, saved, events, play: seconds => { for (let i = 0; i < seconds; i += 5) tick(); } };
}

test('REGRESSION: the Playground lobby, waiting for players and the other games do not use up Manhunt time', () => {
  const p = page('manhunt', { manhunt: 10 });
  p.setPlaying('', false); p.play(300);              // the lobby
  p.setPlaying('manhunt', false); p.play(120);       // in the room, waiting
  p.setPlaying('reverse', true); p.play(300);        // Reverse Tag has no minutes of its own
  p.setPlaying('tag', true); p.play(300);            // Regular Tag, no limit set
  assert.deepEqual(p.saved, {}); assert.deepEqual(p.usage(), {});
  p.setPlaying('manhunt', true); p.play(60);
  assert.equal(p.saved.manhunt, 60);
});

test('each game is saved under its own name, also when he switches quickly', () => {
  const p = page('manhunt', { manhunt: 10, tag: 5 });
  p.setPlaying('manhunt', true); p.play(10);         // not saved yet (saved every 15 seconds)
  p.setPlaying('tag', true); p.play(20); p.setPlaying('manhunt', true); p.play(15);
  assert.deepEqual(p.usage(), { manhunt: 25, tag: 20 });
  assert.deepEqual(p.saved, { manhunt: 25, tag: 20 });
});

test('when Manhunt is used up he is told so, and Regular Tag is still open to him', () => {
  const p = page('tag', { manhunt: 1 });
  p.setPlaying('manhunt', true); p.play(60);
  assert.equal(p.events.length, 1); assert.match(p.events[0].message, /used your 1 minute of Manhunt today/);
  assert.equal(p.canPlay('manhunt').open, false); assert.equal(p.canPlay('tag').open, true); assert.equal(p.canPlay('reverse').open, true);
  p.setPlaying('', false);
  assert.equal(p.key(), 'tag'); assert.equal(p.verdict().open, true);
});

test('REGRESSION: he is also told when the live copy of his minutes, or the teacher, closes the game first', () => {
  // Staging 15 Dec 2026: the saved minutes came back before the page's own count, a cover came and went, and nothing told him why.
  const p = page('tag', { manhunt: 1 });
  p.setPlaying('manhunt', true); p.usage().manhunt = 60; p.redecide();
  assert.equal(p.events.length, 1); assert.match(p.events[0].message, /used your 1 minute of Manhunt today/);
  // The real check does the same before it shows any cover.
  const decide = cut('  function decide(settings)', '  function checkNow()');
  assert.ok(decide.indexOf('endedThatGame())return;') > 0 && decide.indexOf('endedThatGame())return;') < decide.indexOf("You've used your "));
});

test('a page with one game counts as before', () => {
  const p = page('tag', { tag: 10 }); p.play(60); assert.equal(p.saved.tag, 60);
});

test('the Playground tells the gate which game is on and checks before starting or joining', () => {
  assert.match(play, /gate\.setPlaying\(roomMode, inRound\)/);
  assert.match(play, /if \(!mayPlay\(pickedMode\)\) return;/);
  assert.match(play, /if \(!mayPlay\(mode\)\)/);
  assert.match(play, /'b3gate:time-up'/);
});
