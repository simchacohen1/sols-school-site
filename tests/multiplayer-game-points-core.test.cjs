'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const points = require('../backend/functions/multiplayer-game-points-core.cjs');

test('defaults are 5 / 2 / 1 with a daily cap of 20, and bad saved values fall back to them', () => {
  assert.deepEqual(points.normalizePolicy(null), { win: 5, finish: 2, sportsmanship: 1, computerMultiplier: 0.5, dailyCap: 20 });
  assert.deepEqual(points.normalizePolicy({ win: 9, finish: -1, dailyCap: 'x', computerMultiplier: 2 }), { win: 9, finish: 2, sportsmanship: 1, computerMultiplier: 0.5, dailyCap: 20 });
});

test('a teacher may save a cap of 0 (off) but not a bad number', () => {
  assert.equal(points.validatePolicy({ win: 5, finish: 2, sportsmanship: 1, computerMultiplier: 0.5, dailyCap: 0 }).dailyCap, 0);
  for (const bad of [{ dailyCap: -1 }, { dailyCap: 1.5 }, { win: 1001 }, { computerMultiplier: 1 }]) {
    assert.throws(() => points.validatePolicy({ win: 5, finish: 2, sportsmanship: 1, computerMultiplier: 0.5, dailyCap: 20, ...bad }));
  }
  assert.throws(() => points.validatePolicy({ win: 5 }));
});

test('amounts: win vs finish, sportsmanship bonus, computer games halve and round down', () => {
  const policy = points.normalizePolicy(null);
  assert.equal(points.amountFor({ outcome: 'win' }, policy), 5);
  assert.equal(points.amountFor({ outcome: 'loss' }, policy), 2);
  assert.equal(points.amountFor({ outcome: 'draw', sportsmanship: true }, policy), 3);
  assert.equal(points.amountFor({ outcome: 'win', computerOpponent: true }, policy), 2);
  assert.equal(points.amountFor({ outcome: 'quit' }, policy), 0);
});

test('reserve: pays up to the cap, once per game round', () => {
  let record = null;
  let r = points.reserve(record, 'a', 15, 20); record = r.record; assert.equal(r.grant, 15);
  r = points.reserve(record, 'b', 15, 20); record = r.record; assert.equal(r.grant, 5, 'only the rest of the day is paid');
  r = points.reserve(record, 'c', 5, 20); record = r.record; assert.equal(r.grant, 0); assert.equal(r.done, true);
  r = points.reserve(record, 'a', 15, 20); assert.equal(r.existing, true); assert.equal(r.grant, 15, 'a retry reports the same award');
  assert.equal(record.total, 20);
  assert.equal(points.markDone(record, 'a').awards.a.done, true);
});
