'use strict';
// Owner, 16 Dec 2026: during class the LEARNING GAMES close together with the recess games. Learning tools stay open.
const test = require('node:test'), assert = require('node:assert/strict');
const policy = require('../arcade-open-policy.js');
const { makeService } = require('../backend/functions/yiddish-service/core.cjs');

test('the learning games close in class; the learning tools do not', () => {
  for (const id of ['shorashim', 'yiddish', 'gematria', 'weekly-quiz', 'rashi-letters', 'game-show', 'math-race', 'my-island', 'multiplayer-center', 'connect-four'])
    assert.equal(policy.closesInClass(id), true, id);
  for (const id of ['class-gallery', 'halacha', 'chazara', 'daily-checklist']) {
    assert.equal(policy.isKnown(id), true, id); assert.equal(policy.closesInClass(id), false, id);
  }
});

const ny = t => Date.parse(`2026-12-14T${t}:00-05:00`);   // a Monday
const TIMES = { enabled: true, days: { mon: { a: { start: '09:00', end: '10:00' }, b: { start: '10:15', end: '11:00' } } } };
async function boy(classId) {
  let at = ny('08:30');
  const arcade = 'multiplayerCenter/workspaces/b3-2026/classes/' + classId, record = 'b3Games/workspaces/b3-2026/classes/' + classId;
  const data = {
    'b3Games/students/boy1/profile': { name: 'Test Boy', passcode: '1234', active: true },
    'b3Games/students/boy1/memberships': { a: { workspaceId: 'b3-2026', classId, active: true } },
    [record]: { active: true, members: { boy1: { name: 'Test Boy', active: true } }, toolGrants: { yiddish: true }, access: { mode: 'auto' } },
    'b3Games/siteSettings': { siteEnabled: true, games: { yiddish: true }, classGames: { [classId]: { yiddish: true } }, classAccess: { [classId]: { mode: 'auto' } } },
    [arcade + '/schedule']: TIMES
  };
  const store = { get: async p => data[p] ?? null, set: async (p, v) => { data[p] = v; }, update: async c => Object.assign(data, c),
    tx: async (p, f) => { const v = f(structuredClone(data[p] ?? null)); if (v !== undefined) data[p] = v; } };
  const service = makeService(store, async () => null, () => at);
  const { token } = await service({ action: 'login', studentId: 'boy1', classId, pin: '1234' });
  return { data, allowFor: t => { data[arcade + '/itemAccess'] = { allowUntil: { yiddish: ny(t) } }; }, ask: t => { at = ny(t); return service({ action: 'status', token }); } };
}

for (const classId of ['et', 'c1']) test('the Yiddish server follows class time for ' + classId, async () => {
  const b = await boy(classId), closed = /closed for your class/;
  assert.ok(await b.ask('08:30'), 'before school: open');
  await assert.rejects(b.ask('09:30'), closed, 'in class: closed');
  b.allowFor('09:45');
  assert.ok(await b.ask('09:30'), 'the teacher lets Yiddish through');
  await assert.rejects(b.ask('09:50'), closed, 'the allowance is over');
  assert.ok(await b.ask(classId === 'et' ? '10:20' : '10:05'), 'recess: open');
  b.allowFor('23:00'); b.data['b3Games/siteSettings'].siteEnabled = false;
  await assert.rejects(b.ask('09:30'), closed, 'the emergency lock beats Allow now');
  await assert.rejects(b.ask('20:00'), closed, 'and a free evening');
});
