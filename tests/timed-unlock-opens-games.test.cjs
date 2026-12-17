'use strict';
// Live bug, 17 Dec 2026: "Unlock class for 15 min" showed the boys their games but every game still said "Games are closed right now".
// The timed unlock lifted the class lock only; each game also has its own open/closed switch, closed by default (arcade-open-policy.js).
// A timed unlock now opens everything except what the teacher closed himself, until it runs out.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8');
const ny = t => Date.parse(`2026-12-17T${t}:00-05:00`);   // a Thursday
const END = ny('12:17');
const TIMES = { enabled: true, days: { thu: { a: { start: '11:15', end: '12:00' }, b: { start: '12:45', end: '13:30' } } } };
const GAMES = ['checkers', 'connect-four', 'gematria', 'multiplayer-center', 'my-island'];
// Every kind of class: B3 (its lock is in the site settings), a class that keeps to its times, a class with no times.
const CLASSES = {
  et: access => ({ classId: 'et', settings: { classAccess: { et: { mode: 'auto', ...access } } } }),
  'with times': access => ({ classId: 'c1', settings: {}, access, schedule: TIMES }),
  'no times': access => ({ classId: 'c2', settings: {}, access })
};
const COPIES = [['./class-day.js', './arcade-open-policy.js'], ['./backend/functions/class-day.cjs', './backend/functions/arcade-open-policy.cjs'], ['./backend/functions-staging/class-day.cjs', './backend/functions-staging/arcade-open-policy.cjs']];
// What a boy gets for one item: the class is open for it AND the item itself is open (game-gate.js decide, assertGameOn on the server).
const ask = (D, P, o, id, now, state = {}) => {
  const st = D.status({ ...o, game: P.closesInClass(id) }, now), list = { ...state, free: st.free };
  return st.open && (id === 'multiplayer-center' ? P.anyGameOpen(list, now) : P.evaluate(list, id, now).open);
};

for (const [dayFile, policyFile] of COPIES) {
  const D = require(path.join(root, dayFile)), P = require(path.join(root, policyFile));
  test(dayFile + ': a timed unlock really opens the games, for every kind of class, at recess and during class', () => {
    for (const [name, make] of Object.entries(CLASSES)) for (const at of ['12:02', '11:50']) for (const mode of ['auto', 'locked']) {
      for (const id of GAMES.concat('halacha')) assert.equal(ask(D, P, make({ mode, openUntil: END }), id, ny(at)), true, [name, at, mode, id].join(' '));
    }
  });
  test(dayFile + ': when the time is up everything is as it was', () => {
    for (const [name, make] of Object.entries(CLASSES)) for (const mode of ['auto', 'locked']) for (const id of ['checkers', 'multiplayer-center']) {
      assert.equal(ask(D, P, make({ mode, openUntil: END }), id, END), false, [name, mode, id].join(' '));
      assert.equal(ask(D, P, make({ mode }), id, ny('12:02')), false, 'no timed unlock: ' + [name, mode, id].join(' '));
    }
  });
  test(dayFile + ': what the teacher closed himself, Lock Games and the emergency lock still win', () => {
    const now = ny('12:02'), o = CLASSES.et({ openUntil: END });
    assert.equal(ask(D, P, o, 'checkers', now, { itemAccess: { closedUntil: { checkers: ny('23:00') } } }), false);
    assert.equal(ask(D, P, o, 'connect-four', now, { itemAccess: { closedUntil: { checkers: ny('23:00') } } }), true);
    assert.equal(ask(D, P, o, 'checkers', now, { gamesLocked: true }), false);
    assert.equal(P.evaluate({ free: true }, 'work-timer', now).open, false, 'a teacher page never opens');
    const st = D.status({ ...o, settings: { ...o.settings, siteEnabled: false } }, now);
    assert.deepEqual([st.open, st.reason, st.free], [false, 'emergency', false]);
  });
  test(dayFile + ': a game let through a lock ("Allow now") does not close when the class is unlocked for a while', () => {
    assert.equal(ask(D, P, CLASSES.et({ mode: 'locked', openUntil: END }), 'checkers', ny('12:02'), { itemAccess: { allowUntil: { checkers: END } } }), true);
  });
}
test('the choice "Open" is not a timed unlock: the teacher\'s own switches still decide', () => {
  const D = require('../class-day.js'), P = require('../arcade-open-policy.js');
  assert.equal(ask(D, P, CLASSES.et({ mode: 'open', modeUntil: ny('12:45') }), 'checkers', ny('12:02')), false);
  assert.equal(ask(D, P, CLASSES['no times']({}), 'checkers', ny('12:02')), false);
});
test('the game server and every page pass that answer on', () => {
  for (const dir of ['functions', 'functions-staging']) {
    const { dayStatus } = require('../backend/' + dir + '/multiplayer-lock-policy.cjs');
    assert.equal(dayStatus({ classId: 'c2', classRow: { access: { mode: 'locked', openUntil: END } }, game: true, date: new Date(ny('12:02')) }).free, true, dir);
    assert.equal((read('backend/' + dir + '/multiplayer-games.js').match(/free: dayStatus\(/g) || []).length, 2, dir);
  }
  assert.match(read('game-gate.js'), /free: !!lastSettings && classStatus\(lastSettings, studentClassId\)\.free === true/);
  assert.match(read('multiplayer/center.js'), /free: !!\(allow && allow\.free\)/);
});
test('the lock bar says what a timed unlock does', () => {
  assert.match(read('class-lock-bar.js'), /Everything is open for the boys, except what you close below\./);
  assert.doesNotMatch(read('class-lock-bar.js'), /switched on below/);
});
