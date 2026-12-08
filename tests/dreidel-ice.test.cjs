'use strict';
// Regression tests for Dreidel on Ice (multiplayer/ice-rules.js, ice.js, ice.html): the rules, the 12-player / spectator rules,
// the site / class lock, and that the game is wired into the Arcade list and the teacher's on/off switches.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const RU = require('../multiplayer/ice-rules.js');
const RL = RU.RULES;
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const rng = () => 0.5;

function run(sim, seconds, taps) {   // simulate with optional nudge times (ms)
  let t = 0; const dt = 1 / 120;
  while (t < seconds && !sim.out) {
    (taps || []).forEach(ms => { if (ms >= t * 1000 && ms < (t + dt) * 1000) RU.nudge(sim, ms); });
    RU.step(sim, dt, rng); t += dt;
  }
  return t;
}

test('a stronger spin lasts longer but slides faster toward the edge', () => {
  assert.ok(RU.spinSeconds(1) > RU.spinSeconds(0.1) * 2, 'full power spins much longer');
  assert.ok(RU.slideFor(1) > RU.slideFor(0.1) * 3, 'full power slides much faster');
  assert.ok(RU.slideReach(1) > RL.RINK_R * 2, 'a full-power slide would cross the whole rink');
  assert.ok(RU.slideReach(0.1) < RL.RINK_R, 'a weak slide stays on the ice');
  // From the same start and direction, the strong dreidel leaves the ice and the weak one does not.
  const strong = RU.launch(RU.newSim(0, 2), 1, 0), weak = RU.launch(RU.newSim(0, 2), 0.1, 0);
  run(strong, 30); run(weak, 30);
  assert.equal(strong.out, 'edge');
  assert.equal(weak.out, 'stopped');
});

test('holding longer charges more power, between the minimum and full', () => {
  assert.equal(RU.powerFor(0), RL.MIN_POWER);
  assert.equal(RU.powerFor(RL.CHARGE_MS * 5), 1);
  assert.ok(RU.powerFor(900) > RU.powerFor(300));
});

test('a nudge pushes toward the centre and slows the spin; it cannot be done before the spin or after being out', () => {
  const s = RU.newSim(0, 2);
  assert.equal(RU.nudge(s, 1000), false, 'no nudge before the spin');
  RU.launch(s, 0.6, 0); s.x = 6; s.y = 0; s.vx = 4; s.vy = 0;
  const before = { vx: s.vx, w: s.w };
  assert.equal(RU.nudge(s, 2000), true);
  assert.ok(s.vx < before.vx, 'pushed back toward the middle');
  assert.ok(s.w < before.w, 'cost a little spin');
  assert.equal(RU.nudge(s, 2010), false, 'too fast a second tap is ignored');
  s.out = 'edge'; assert.equal(RU.nudge(s, 5000), false, 'out is out');
});

test('nudging keeps a strong dreidel on the ice that would otherwise slide off', () => {
  const free = RU.launch(RU.newSim(0, 2), 0.7, 0), nudged = RU.launch(RU.newSim(0, 2), 0.7, 0);
  run(free, 12);
  const taps = []; for (let ms = 400; ms < 6000; ms += 330) taps.push(ms);
  run(nudged, 4, taps);
  assert.equal(free.out, 'edge');
  assert.equal(nudged.out, '', 'still spinning on the ice after 4 seconds of nudging');
});

test('the spin only goes down, and a dreidel that runs out of spin stops', () => {
  const s = RU.launch(RU.newSim(1, 3), 0.1, 1); let last = s.w;
  for (let i = 0; i < 2000 && !s.out; i++) { RU.step(s, 1 / 60, rng); assert.ok(s.w <= last + 1e-12); last = s.w; }
  assert.ok(s.out === 'stopped' || s.out === 'edge');
});

test('starting places are all inside the ice and apart from each other for 12 boys', () => {
  const pts = Array.from({ length: 12 }, (_, i) => RU.spawn(i, 12));
  pts.forEach(p => assert.ok(Math.hypot(p.x, p.y) < RL.RINK_R * 0.6));
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) assert.ok(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) > 1.5, i + ' vs ' + j);
  assert.equal(RL.MAX_PLAYERS, 12);
});

test('last one spinning wins; the last one out takes it when the final two go out together', () => {
  const players = { a: { present: true, r: 3 }, b: { present: true, r: 3 }, c: { present: true, r: 3 } };
  const get = id => players[id] || null, ids = ['a', 'b', 'c'];
  let st = RU.roundStatus(ids, get, 3, 1000, 0);
  assert.equal(st.over, false); assert.deepEqual(st.alive, ['a', 'b', 'c']);
  players.a.o = true; players.a.why = 'edge'; players.a.ot = 100;
  st = RU.roundStatus(ids, get, 3, 1000, 0);
  assert.equal(st.over, false); assert.deepEqual(st.alive, ['b', 'c']);
  players.b.o = true; players.b.why = 'stopped'; players.b.ot = 200;
  st = RU.roundStatus(ids, get, 3, 1000, 0);
  assert.equal(st.over, true); assert.equal(st.winner, 'c');
  players.c.o = true; players.c.ot = 300;
  st = RU.roundStatus(ids, get, 3, 1000, 0);
  assert.equal(st.over, true); assert.equal(st.winner, 'c', 'last one out wins when nobody is left');
});

test('a boy who leaves is out; a boy not yet in the round counts until the launch deadline plus the grace time', () => {
  const players = { a: { present: true, r: 5 }, b: { present: true, r: 4 } };
  const get = id => players[id] || null;
  assert.equal(RU.roundStatus(['a', 'b'], get, 5, 1000, 0).over, false, 'b has not joined yet');
  assert.equal(RU.roundStatus(['a', 'b'], get, 5, RL.LAUNCH_MS + RL.GONE_GRACE_MS + 1, 0).winner, 'a', 'b never came');
  players.b.r = 5; players.b.present = false;
  const st = RU.roundStatus(['a', 'b'], get, 5, 1000, 0);
  assert.equal(st.over, true); assert.equal(st.winner, 'a');
  assert.equal(st.out[0].why, 'left');
});

test('a boy who joins a round that is going is not in its roster, so he only watches until the next round', () => {
  const js = read('multiplayer/ice.js');
  // The host fixes the roster at the start from everybody in the room, at most 12.
  assert.match(js, /ids\.sort\(\); ids = ids\.slice\(0, RL\.MAX_PLAYERS\);/);
  assert.match(js, /'m\/roster': roster/);
  // A screen only plays when its own id is in the roster; otherwise there is no dreidel (L stays null) and the screen watches.
  assert.match(js, /if \(idx >= 0 && !locked\) \{\s*L = RU\.newSim/);
  assert.match(js, /You are watching this round\. You will play in the next one\./);
  assert.match(js, /Watching: /);
  // Joining a room that is already going is allowed, a full room (12) is not.
  assert.match(js, /\(v\.state !== 'lobby' && v\.state !== 'playing'\)/);
  assert.match(js, />= RL\.MAX_PLAYERS && !\(v\.players \|\| \{\}\)\[me\.id\]/);
  // A boy can never press to charge or nudge while watching.
  assert.match(js, /if \(!R \|\| !L \|\| R\.over \|\| L\.out \|\| locked\) return;/);
});

test('it respects the site / class lock and the teacher games lock like the other arcade games', () => {
  const html = read('multiplayer/ice.html'), js = read('multiplayer/ice.js');
  assert.match(html, /game-gate\.js\?v=[^"]+" data-game-id="multiplayer-center"/);
  assert.match(html, /student-lock\.js\?v=[^"]+" data-feature="multiplayer-center"/);
  assert.match(js, /addEventListener\('b3gate:state'/);
  assert.match(js, /locked = \(teacherLocked \|\| gateLocked\) && !me\.teacher/);
  assert.match(js, /if \(myHub\) removeIfMine\(myHub\)/);
  assert.match(js, /\/gamesLocked'/);
  assert.match(js, /leaveRoom\(true\);\s*\r?\n\s*if \(myHub\)/, 'a lock takes the boy out of his room');
  assert.match(html, /id="icLocked"/);
  assert.match(read('tests/student-lock-pages.manifest.cjs'), /"multiplayer\/ice\.html": "multiplayer-center"/);
  const v = f => /game-gate\.js\?v=([^"]+)"/.exec(read(f))[1];
  assert.equal(v('multiplayer/ice.html'), v('multiplayer/playground.html'));
});

test('one boy, one tab, and reconnect arms the clean-up again', () => {
  const js = read('multiplayer/ice.js');
  assert.match(js, /function removeIfMine/);
  assert.match(js, /duplicateTab = true;/);
  assert.match(js, /'\.info\/connected'/);
  assert.match(js, /ownRef\.onDisconnect\(\)\.remove\(\)/);
});

test('it is in the Arcade list, the Dreidel group and the teacher on/off panel, and needs no new database rules', () => {
  const center = read('multiplayer/center.js');
  assert.match(center, /key: "dreidel-ice", name: "Dreidel on Ice"[^\n]*url: "ice\.html\?game=dreidel-ice"/);
  assert.match(center, /"dreidel-ice": "dreidel"/);
  for (const dir of ['functions', 'functions-staging']) {
    const sw = require('../backend/' + dir + '/multiplayer-game-switches-core.cjs');
    assert.ok(sw.ALL_GAME_KEYS.includes('dreidel-ice'), dir);
    assert.deepEqual(sw.fromRequest({ disabled: { 'dreidel-ice': true } }), { 'dreidel-ice': true });
  }
  // It is a browser-run game like Tag, so it is NOT one of the server-run games the database rules keep clients out of.
  assert.ok(!read('firebase-rules.json').includes('dreidel-ice'));
});

test('the game screen is one screen: nothing floats over anything, and only the player list scrolls', () => {
  const css = read('multiplayer/ice.css'), html = read('multiplayer/ice.html');
  assert.doesNotMatch(css, /position:\s*fixed/);
  assert.doesNotMatch(css.replace(/\.ic-rink\{[^}]*\}|#icCanvas\{[^}]*\}/g, ''), /position:\s*absolute/, 'only the canvas sits inside the rink box');
  assert.match(css, /\.ic-list\{[^}]*overflow:auto/);
  assert.match(css, /\.ic-game\{[^}]*height:calc\(100vh/);
  for (const id of ['icStatus', 'icList', 'icWatching', 'icPower', 'icSpin', 'icAgain']) assert.ok(html.includes('id="' + id + '"'), id);
});

test('a boy who joins a round that is going never sees it ended early (players not loaded yet are not "gone"; the result must hold steady)', () => {
  const js = read('multiplayer/ice.js');
  // Found on a staging preview: a late boy's screen had no data for his classmates yet, counted them as gone, and ended the round at once.
  assert.match(js, /if \(!R \|\| R\.over \|\| !playersLoaded\) return;/);
  assert.match(js, /roomRef\.child\('players'\)\.once\('value'\)\.then\(function \(\) \{ playersLoaded = true;/);
  assert.match(js, /OVER_HOLD_MS = 800/);
  assert.match(js, /if \(Date\.now\(\) - R\.overSince < OVER_HOLD_MS\) return;/);
  // The rules themselves: a classmate with no data at all is out ('left'), which is exactly why the page must wait for the data.
  const st = RU.roundStatus(['a', 'b', 'c'], id => (id === 'a' ? { present: true, r: 1 } : null), 1, 1000, 0);
  assert.equal(st.over, true);
  assert.equal(st.out.every(o => o.why === 'left'), true);
});

test('no rounded-arm menorah emoji in the game: its menorah is a straight-armed drawing', () => {
  for (const f of ['multiplayer/ice.html', 'multiplayer/ice.js', 'multiplayer/ice.css']) assert.equal(read(f).includes('\u{1F54E}'), false, f + ' must not use the menorah emoji (curved arms)');
  const html = read('multiplayer/ice.html');
  const svg = html.match(/<svg class="ic-menorah"[\s\S]*?<\/svg>/);
  assert.ok(svg, 'the lobby shows the drawn menorah');
  const d = svg[0].match(/<path d="([^"]+)"/)[1];
  assert.equal(/[CcSsQqTtAa]/.test(d), false, 'only straight lines (M, L, V, H): no curves');
  assert.equal((svg[0].match(/<rect /g) || []).length, 9 + 0, 'eight lights plus the shamash');
});
