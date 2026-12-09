'use strict';
// A lock (site lock, class lock, Arcade lock or the teacher's "Lock Games" switch) must take a boy out of a race:
// the races talk straight to the database, so the browser has to do it. Shared watcher: b3-race.js watchLocks.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function loadWatcher() {
  const events = {};
  const timers = [];
  const win = {
    document: { createElement: () => ({ style: {}, appendChild() {} }), head: { appendChild() {} }, getElementById: () => null },
    addEventListener: (name, fn) => { (events[name] ||= []).push(fn); },
    removeEventListener: (name, fn) => { events[name] = (events[name] || []).filter(f => f !== fn); },
    location: { href: 'https://example.test/shorashim/index.html' },
    B3GameGate: { locked: false, isLocked() { return this.locked; } },
    B3StudentLock: { locked: false, isLocked(id) { return id === 'multiplayer-center' && this.locked; } },
  };
  const context = vm.createContext({ window: win, document: win.document, console, setInterval: fn => { timers.push(fn); return timers.length; }, clearInterval() {}, setTimeout, clearTimeout, Date });
  win.window = win;
  vm.runInContext(read('b3-race.js'), context);
  return { win, events, timers, B3Race: win.B3Race };
}

function fakeDb() {
  const refs = {};
  return {
    refs,
    ref(p) { return refs[p] ||= { path: p, cb: null, on(ev, cb) { this.cb = cb; return cb; }, off() { this.cb = null; } }; },
  };
}

test('the page gate (site lock / class lock) fires onLock at once, and again only when it changes', () => {
  const { win, events, B3Race } = loadWatcher();
  let locked = 0, unlocked = 0;
  const watch = B3Race.watchLocks({ role: 'student', onLock: () => locked++, onUnlock: () => unlocked++ });
  assert.equal(watch.isLocked(), false);
  win.B3GameGate.locked = true;
  events['b3gate:state'].forEach(fn => fn());
  assert.equal(locked, 1);
  events['b3gate:state'].forEach(fn => fn());
  assert.equal(locked, 1, 'no repeat while it stays locked');
  win.B3GameGate.locked = false;
  events['b3gate:state'].forEach(fn => fn());
  assert.equal(unlocked, 1);
});

test('the Arcade lock of the Locks panel and the clock-based schedules are noticed by the timer', () => {
  const { win, timers, B3Race } = loadWatcher();
  let locked = 0;
  B3Race.watchLocks({ role: 'student', onLock: () => locked++ });
  win.B3StudentLock.locked = true;
  timers.forEach(fn => fn());
  assert.equal(locked, 1);
});

test("the teacher's Lock Games switch for the class is watched, at the class's own path", () => {
  const { B3Race } = loadWatcher();
  const db = fakeDb();
  let locked = 0;
  const watch = B3Race.watchLocks({ db, role: 'student', centerPath: 'multiplayerCenter/workspaces/b3-2026/classes/TEST-ALEF/rooms', onLock: () => locked++ });
  const ref = db.refs['multiplayerCenter/workspaces/b3-2026/classes/TEST-ALEF/gamesLocked'];
  assert.ok(ref, 'watches gamesLocked of this class');
  ref.cb({ val: () => true });
  assert.equal(locked, 1);
  assert.equal(watch.isLocked(), true);
  watch.stop();
  assert.equal(ref.cb, null, 'stop() removes the listener');
});

test('teachers are never locked out of a race', () => {
  const { win, events, B3Race } = loadWatcher();
  let locked = 0;
  const watch = B3Race.watchLocks({ role: 'teacher', onLock: () => locked++ });
  win.B3GameGate.locked = true;
  (events['b3gate:state'] || []).forEach(fn => fn());
  assert.equal(locked, 0);
  assert.equal(watch.isLocked(), false);
});

test('every race page uses the lock-aware race code and a gate that announces locks; Rashi uses the shared watcher', () => {
  const gateVersion = /game-gate\.js\?v=20261209-timeleft3/, raceVersion = /b3-race\.js\?v=race-lock-20261130/;
  for (const page of ['shorashim/index.html', 'yiddish/index.html', 'gematria/index.html', 'weekly-quiz/practice.html', 'rashi-letters/student.html']) {
    const html = read(page);
    assert.match(html, gateVersion, page + ' gate');
    assert.match(html, raceVersion, page + ' race code');
  }
  const rashi = read('rashi-letters/student.html');
  assert.match(rashi, /B3Race\.watchLocks\(/);
  assert.match(rashi, /showRashiLocked\(\)/);
  const race = read('b3-race.js');
  assert.match(race, /if \(locks\.isLocked\(\)\) \{ showLocked\(\); return; \}/, 'a new race is refused while locked');
});
