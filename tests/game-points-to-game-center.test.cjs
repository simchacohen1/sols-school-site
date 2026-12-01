const { test } = require('node:test');
const assert = require('node:assert/strict');
const { plan, gameKind } = require('../scripts/game-points-to-game-center.cjs');

const students = {
  r_avi: { name: 'Avi', b3StudentId: 'avi', rewardBalance: 40 },
  r_ben: { name: 'Ben', b3StudentId: 'ben', rewardBalance: 2 },
  r_cal: { name: 'Cal', b3StudentId: 'cal', rewardBalance: 10 },
  r_dan: { name: 'Dan', b3StudentId: 'dan', rewardBalance: 7 },
};
const win = (rid, id, amount, extra = {}) => ({ status: 'approved', source: 'multiplayer-game', reason: 'Arcade game — Connect 4 (win)', rewardStudentId: rid, practiceStudentId: id, amount, actualAmount: amount, ...extra });
const tag = (rid, id, cost) => ({ status: 'approved', source: 'tag-power', reason: 'Tag Power — Speed Burst', rewardStudentId: rid, practiceStudentId: id, amount: -cost, actualAmount: -cost });
const requests = {
  a1: win('r_avi', 'avi', 3), a2: win('r_avi', 'avi', 6), a3: tag('r_avi', 'avi', 2),
  keep: { status: 'approved', source: 'posuk-submit', reason: 'Posuk', rewardStudentId: 'r_avi', amount: 5 },
  b1: win('r_ben', 'ben', 6),
  c1: tag('r_cal', 'cal', 4),
  d1: win('r_dan', 'dan', 5, { status: 'canceled' }),
};

test('recognises game entries only', () => {
  assert.equal(gameKind(requests.a1), 'win');
  assert.equal(gameKind(requests.a3), 'tag');
  assert.equal(gameKind(requests.keep), null);
});

test('moves net game points to the Game Center and takes them off Student Rewards', () => {
  const rows = Object.fromEntries(plan(requests, {}, students).map(b => [b.rewardStudentId, b]));
  assert.deepEqual([rows.r_avi.won, rows.r_avi.spent, rows.r_avi.toGameCenter, rows.r_avi.rewardsAfter, rows.r_avi.short], [9, 2, 7, 33, 0]);
  assert.deepEqual(rows.r_avi.entries.map(e => e.id).sort(), ['a1', 'a2', 'a3'], 'the non-game entry stays');
});

test('a boy who already spent the points goes to 0, not negative, and is listed short', () => {
  const ben = plan(requests, {}, students).find(b => b.rewardStudentId === 'r_ben');
  assert.equal(ben.toGameCenter, 6);
  assert.equal(ben.rewardsAfter, 0);
  assert.equal(ben.short, 4);
});

test('Tag spending beyond winnings is handed back to Student Rewards and Game Center stays at 0', () => {
  const cal = plan(requests, {}, students).find(b => b.rewardStudentId === 'r_cal');
  assert.equal(cal.toGameCenter, 0);
  assert.equal(cal.rewardsAfter, 14);
});

test('a canceled game entry is removed from history but moves no points', () => {
  const dan = plan(requests, {}, students).find(b => b.rewardStudentId === 'r_dan');
  assert.equal(dan.toGameCenter, 0);
  assert.equal(dan.rewardsAfter, 7);
  assert.equal(dan.entries.length, 1);
});
