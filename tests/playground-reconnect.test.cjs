'use strict';
// Regression for the Playground games (Tag, Reverse Tag, Manhunt):
//  1. after a connection drop the "remove me when I leave" instruction is armed again, so "player left" works a second time;
//  2. a boy keeps his name after a drop (every write that can re-create his node carries his name and avatar);
//  3. one boy, one tab: a second tab of the same boy stays out, and a tab only removes a node that is still its own.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const js = fs.readFileSync(path.join(__dirname, '..', 'multiplayer', 'playground.js'), 'utf8');
function grab(name) {
  const m = new RegExp('function ' + name + '\\(').exec(js);
  assert.ok(m, name + ' exists');
  let i = js.indexOf('{', m.index), depth = 0, j = i;
  for (; j < js.length; j++) { if (js[j] === '{') depth++; else if (js[j] === '}') { depth--; if (!depth) break; } }
  return js.slice(m.index, j + 1);
}

test('every write that can re-create his node carries his name, avatar and tab', () => {
  // No partial update of his own node may remain: each ownRef.update( / .set( goes through ident() or ownState().
  // put() (the in-game writes, timed for the connection dot) is a write of his own node too.
  const writes = js.match(/(ownRef\.(update|set)|\bput)\(/g) || [];
  assert.ok(writes.length >= 8);
  assert.match(grab('put'), /var ref = ownRef/, 'put() writes only his own node');
  const bare = js.split('\n').filter(l => /(ownRef\.(update|set)|\bput)\(\{/.test(l));
  // The only bare writes left are the small flag changes that never run on their own: tag hand-offs and caught flags.
  for (const l of bare) assert.match(l, /(it: 1, ia: t|it: 0, ms:|tm: 's', cg: t)/, 'unexpected partial write: ' + l.trim());
  assert.match(js, /ownRef\.update\(ident\(\{ ts: TS\(\) \}\)\)/, 'room heartbeat carries his name');
  assert.match(js, /ownRef\.set\(ident\(\{ ts: TS\(\), r: 0 \}\)\)/, 'joining writes his name');
  assert.match(js, /myHub\.set\(\{ n: me\.name, a: me\.av, tab: TAB,/, 'hub node carries name, avatar and tab');
});

test('ident() puts name, avatar and tab on a write', () => {
  const ctx = { me: { name: 'Moshe', av: 'comet' }, TAB: 't1' };
  vm.createContext(ctx); vm.runInContext(grab('ident'), ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.ident({ ts: 5 }))), { n: 'Moshe', a: 'comet', tab: 't1', ts: 5 });
});

test('after a reconnect the remove-me instructions are armed again and his nodes are written again', () => {
  const calls = [];
  const ref = id => ({ onDisconnect: () => ({ remove: () => calls.push(id + ':armed') }), update: v => { calls.push(id + ':update:' + v.n); return Promise.resolve(); } });
  const ctx = { locked: false, duplicateTab: false, myHub: ref('hub'), ownRef: ref('room'), publishHub: () => calls.push('hub:publish'), ownState: () => ({ n: 'Moshe' }) };
  vm.createContext(ctx); vm.runInContext(grab('rearm'), ctx);
  ctx.rearm();
  assert.deepEqual(calls, ['hub:armed', 'hub:publish', 'room:armed', 'room:update:Moshe']);
  calls.length = 0; ctx.duplicateTab = true; ctx.rearm();
  assert.deepEqual(calls, [], 'a duplicate tab never re-arms or writes');
  const w = js.slice(js.indexOf('function watchConnection'));
  assert.match(w, /'\.info\/connected'/);
  assert.match(w, /rearm\(\)/);
});

test('his own node vanishing while he is in the room is put back with his name', () => {
  const removed = js.slice(js.indexOf("listen(roomRef.child('players'), 'child_removed'"));
  assert.match(removed.slice(0, 700), /s\.key === me\.id && ownRef[\s\S]*ownRef\.onDisconnect\(\)\.remove\(\)[\s\S]*ownRef\.update\(ownState\(\)\)/);
});

test('a tab only removes a node that is still its own', async () => {
  const ctx = { TAB: 'mine', Promise };
  vm.createContext(ctx); vm.runInContext(grab('removeIfMine'), ctx);
  const run = cur => { let out; const ref = { transaction: fn => { out = fn(cur); return Promise.resolve(); } }; return ctx.removeIfMine(ref).then(() => out); };
  assert.equal(await run({ n: 'A', tab: 'mine' }), null, 'own node: removed');
  assert.equal(await run({ n: 'A', tab: 'other' }), undefined, "another tab's node: left alone");
  assert.equal(await run(null), null, 'nothing there: nothing to keep');
  assert.equal(await run({ n: 'A' }), null, 'an old node with no tab is still removable');
});

test('a second tab of the same boy stays out and never removes the first', () => {
  assert.match(js, /v\.tab !== TAB && now\(\) - \(v\.ts \|\| 0\) < 25000/);
  assert.match(js, /duplicateTab = true;/);
  assert.match(js, /function createRoom\(\) \{\s*if \(locked \|\| duplicateTab\) return;/);
  assert.match(js, /function joinRoom\(mode, code\) \{\s*if \(locked \|\| duplicateTab\) return;/);
  // The duplicate tab never registers a remove-on-disconnect on the shared node: that happens only after the check passes.
  const setup = js.slice(js.indexOf('function setupLobby'), js.indexOf('function pickMode'));
  assert.ok(setup.indexOf('duplicateTab = true') < setup.indexOf('myHub.onDisconnect().remove()'));
  // Leaving, the page hiding and the lock all remove only his own node.
  assert.doesNotMatch(js, /myHub\.remove\(\)/);
  assert.doesNotMatch(js, /own\.remove\(\)/);
  assert.match(js, /removeIfMine\(own\)/);
  assert.match(js, /pagehide'[^\n]*removeIfMine\(myHub\)/);
});
