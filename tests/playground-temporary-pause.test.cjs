'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '../multiplayer/playground.js'), 'utf8');
const end = Date.parse('2026-12-21T08:00:00-05:00');
function setup(game) {
  let time = end - 1;
  const modes = ['tag', 'reverse', 'manhunt'].map(id => ({ id, getAttribute: () => id, setAttribute(k, v) { this[k] = v; } }));
  const ui = { pgCreate: {}, pgTemporaryPause: {}, pgLobby: {} };
  const document = { querySelectorAll: () => modes };
  const chunk = src.slice(src.indexOf('  var PAUSE_UNTIL ='), src.indexOf('  // ---------- locks:'));
  const select = src.slice(src.indexOf('  function pickMode('), src.indexOf('  // ---------- picking the world'));
  const api = new Function('params', 'now', 'document', '$', 'show', `
    var pickedMode=params.get('game'), MODES={tag:1,reverse:1,manhunt:1},
        roomRef=null, roomMode='', locked=false, duplicateTab=false, hubRef=null, left=0;
    var leaveRoom=()=>{left++;roomRef=null;roomMode='';}, tellGate=()=>{}, drawLobby=()=>{};
    ${chunk}
    ${select}
    return { modePaused, syncPause, pickMode, selected:()=>pickedMode, left:()=>left,
      withRoom:mode=>{roomRef={};roomMode=mode}, reset:()=>{pauseActive=undefined} };
  `)(new URLSearchParams({game}), () => time, document, id => ui[id], (id, on) => { ui[id].hidden = !on; });
  return { ...api, ui, modes, setTime: t => { time = t; } };
}

test('only the three Playground modes are paused, through the weekend until exactly Monday 8 a.m. Eastern', () => {
  const p = setup('tag');
  for (const t of [Date.parse('2026-12-17T23:00:00Z'), Date.parse('2026-12-20T23:59:59Z'), end - 1]) {
    assert.deepEqual(['tag','reverse','manhunt','ludo'].map(g => p.modePaused(g, t)), [true, true, true, false]);
  }
  assert.equal(p.modePaused('tag', end), false);
  assert.equal(p.modePaused('manhunt', end), false);
  assert.equal(p.modePaused('reverse', end), false);
});

test('an already-open paused game is left, and a direct link cannot select any paused mode', () => {
  for (const game of ['tag','reverse','manhunt']) {
    const p = setup(game);
    p.withRoom(game);
    p.syncPause();
    assert.equal(p.left(), 1);
    assert.equal(p.ui.pgTemporaryPause.hidden, false);
    assert.equal(p.ui.pgLobby.hidden, false);
    assert.equal(p.ui.pgCreate.disabled, true);
    for (const blocked of ['tag','reverse','manhunt']) p.pickMode(blocked);
    assert.equal(p.selected(), '');
    p.setTime(end);
    p.syncPause();
    p.pickMode('reverse');
    assert.equal(p.ui.pgCreate.disabled, false);
    assert.equal(p.ui.pgTemporaryPause.hidden, true);
    assert.ok(p.modes.every(x => !x.disabled));
    assert.equal(p.selected(), 'reverse');
  }
});

test('room listings, entry, and start check the pause, not just the mode buttons', () => {
  assert.match(src, /function mayPlay\(mode\) \{[\s\S]*?if \(modePaused\(mode, now\(\)\)\)/);
  assert.match(src, /if \(!mayPlay\(pickedMode\)\) return/);
  assert.match(src, /if \(!mayPlay\(mode\)\) \{ drawLobby\(\); return/);
  assert.match(src, /MODES\[g\.m\] && !modePaused\(g\.m, t\)/);
  assert.match(src, /function enterRoom\(mode, code, isHost\) \{\s+if \(modePaused\(mode, now\(\)\)\)/);
  assert.match(src, /function hostStart\(\) \{\s+if \(modePaused\(roomMode, now\(\)\)\)/);
});
