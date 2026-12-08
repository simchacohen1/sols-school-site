'use strict';
// Usage log writer (usage-log.js) and its hooks. No network: fetch and Firebase auth are faked.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const U = require('../usage-log.js');
const read = (f) => fs.readFileSync(f, 'utf8');

test('buildEvent keeps only tool, by, at (+game, +s); never names or content', () => {
  const e = U.buildEvent({ tool: 'game', classId: 'alpha', by: 's_1', game: 'game-show', session: 'abc', name: 'Moshe', title: 'x' });
  assert.deepEqual(Object.keys(e).sort(), ['at', 'by', 'game', 's', 'tool']);
  assert.deepEqual(e.at, { '.sv': 'timestamp' });
  assert.deepEqual(Object.keys(U.buildEvent({ tool: 'class-pointer', classId: 'alpha', by: 'uid1' })).sort(), ['at', 'by', 'tool']);
});
test('buildEvent refuses bad input so nothing is written', () => {
  assert.equal(U.buildEvent(null), null);
  assert.equal(U.buildEvent({ tool: 'quiz', classId: 'a', by: 'b' }), null);
  assert.equal(U.buildEvent({ tool: 'game', classId: 'a', by: 'b' }), null, 'a game record needs the game id');
  assert.equal(U.buildEvent({ tool: 'class-pointer', classId: 'a/b', by: 'b' }), null);
  assert.equal(U.buildEvent({ tool: 'class-pointer', classId: 'a', by: '' }), null);
});
test('only real games count as games', () => {
  assert.ok(U.isGame('game-show') && U.isGame('multiplayer-center'));
  assert.ok(!U.isGame('class-activities') && !U.isGame('shorashim') && !U.isGame(''));
});

function fakeEnv(fetchImpl, signedIn = true) {
  global.window = global;
  global.sessionStorage = (() => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; })();
  global.location = { hostname: 'fun-torah-tools-staging.web.app' };
  global.firebase = { auth: () => ({ currentUser: signedIn ? { getIdToken: async () => 'TOK' } : null }) };
  global.fetch = fetchImpl;
}
function fresh() { delete require.cache[require.resolve('../usage-log.js')]; return require('../usage-log.js'); }

test('record posts one small append to b3UsageLog/<ws>/<class> and counts a repeat within 5 minutes once', async () => {
  const calls = [];
  fakeEnv(async (url, opts) => { calls.push({ url, opts }); return { ok: true }; });
  const L = fresh();
  assert.equal(await L.record({ tool: 'game', classId: 'alpha', by: 's_1', game: 'gematria' }), true);
  assert.equal(await L.record({ tool: 'game', classId: 'alpha', by: 's_1', game: 'gematria' }), false);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/b3UsageLog\/b3-2026\/alpha\.json\?auth=TOK/);
  assert.equal(calls[0].opts.method, 'POST');
  assert.equal(JSON.parse(calls[0].opts.body).by, 's_1');
});
test('record never throws or rejects: failed write, network error, signed out, missing fetch', async () => {
  fakeEnv(async () => ({ ok: false }));
  assert.equal(await fresh().record({ tool: 'class-pointer', classId: 'alpha', by: 'u1' }), false);
  fakeEnv(async () => { throw new Error('offline'); });
  assert.equal(await fresh().record({ tool: 'class-pointer', classId: 'alpha', by: 'u1' }), false);
  fakeEnv(async () => ({ ok: true }), false);
  assert.equal(await fresh().record({ tool: 'class-pointer', classId: 'alpha', by: 'u1' }), false);
  fakeEnv(undefined);
  assert.equal(await fresh().record({ tool: 'class-pointer', classId: 'alpha', by: 'u1' }), false);
  assert.equal(await fresh().record(undefined), false);
});

test('hooks: gate, Class Pointer start and teacher Class Activities all use the best-effort writer, after the page is open', () => {
  const gate = read('game-gate.js');
  assert.match(gate, /recordUsage\(\);\s*\n?\s*\}/, 'showOpen calls recordUsage');
  assert.match(gate, /usage-log\.js\?v=20261203-usage1/);
  assert.match(gate, /setTimeout\(function \(\) \{\s*Promise\.resolve\(\)/, 'deferred, never on the open path');
  assert.match(read('class-pointer-prototype/dashboard-session.js'), /try\{window\.B3UsageLog\?\.record\(\{tool:'class-pointer'/);
  assert.match(read('class-pointer-prototype/classroom.html'), /usage-log\.js\?v=20261208-lessonend/);
  const t = read('class-activities/teacher.html');
  assert.match(t, /usage-log\.js/); assert.match(t, /tool: 'class-activities'/);
});

test('the same b3UsageLog rules block is in the live, hardened and staging rules files', () => {
  const blocks = [['firebase-rules.json', 'simcha5770@gmail.com'], ['firebase-rules.hardened.json', 'simcha5770@gmail.com'], ['staging/database.rules.json', 'owner@funtorahtools-staging.test']].map(([f, owner]) => {
    const rules = JSON.parse(read(f)).rules;
    assert.ok(rules.b3UsageLog, f);
    return JSON.stringify(rules.b3UsageLog).split(owner).join('OWNER');
  });
  assert.equal(blocks[0], blocks[1]); assert.equal(blocks[0], blocks[2]);
  const rules = JSON.parse(read('firebase-rules.json')).rules;
  const ev = rules.b3UsageLog.$workspaceId.$classId.$eventId;
  assert.match(ev['.write'], /!data\.exists\(\)/, 'append only');
  assert.equal(ev.$other['.validate'], false, 'no other fields');
});

test('lesson summary: buildEvent keeps only s, st, n and feature codes, never who joined', () => {
  const e = U.buildEvent({ tool: 'class-pointer-end', classId: 'alpha', by: 'uid1', session: 'abc', start: 1700000000000, joined: 12, features: ['po', 'wb', 'po', 'bogus'], name: 'Moshe' });
  assert.deepEqual(Object.keys(e).sort(), ['at', 'by', 'f', 'n', 's', 'st', 'tool']);
  assert.equal(e.f, 'po,wb'); assert.equal(e.n, 12);
  assert.equal(U.buildEvent({ tool: 'class-pointer-end', classId: 'alpha', by: 'uid1', start: 1 }), null, 'needs the lesson id');
  assert.equal(U.buildEvent({ tool: 'class-pointer-end', classId: 'alpha', by: 'uid1', session: 'a' }), null, 'needs the start');
});
test('lesson summary: begin/mark/join/finish sends one end record with the count and features, and only once', async () => {
  const calls = [];
  fakeEnv(async (url, opts) => { calls.push(JSON.parse(opts.body)); return { ok: true }; });
  const L = fresh();
  L.begin({ classId: 'alpha', by: 'uid1', session: 'room1' });
  L.mark('po'); L.mark('sc'); L.mark('nope'); L.join('s1'); L.join('s1'); L.join('s2');
  assert.deepEqual(L.summary().features, ['sc', 'po']); assert.equal(L.summary().joined, 2);
  assert.equal(await L.finish(), true);
  assert.equal(await L.finish(), false);
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0].tool, calls[0].n, calls[0].f, calls[0].s], ['class-pointer-end', 2, 'sc,po', 'room1']);
  assert.ok(!JSON.stringify(calls[0]).includes('s1'), 'no student ids are saved');
});
test('lesson summary: marking or joining with no lesson running does nothing and never throws', async () => {
  fakeEnv(async () => ({ ok: true })); const L = fresh();
  L.mark('po'); L.join('x'); assert.equal(L.summary(), null); assert.equal(await L.finish(), false);
});
test('Class Pointer hooks the summary: start, joins, features and end', () => {
  const d = (f) => read('class-pointer-prototype/' + f);
  assert.match(d('dashboard-session.js'), /B3UsageLog\?\.begin\(/);
  assert.match(d('dashboard-session.js'), /B3UsageLog\?\.finish\(\)/);
  assert.match(d('dashboard-session.js'), /mark\('sc'\)/);
  assert.match(d('classroom.js'), /mark\('sp'\)/);
  assert.equal((d('classroom.js').match(/B3UsageLog\?\.join\(/g) || []).length, 2);
  assert.match(d('student-boards.js'), /mark\('wb'\)/); assert.match(d('student-boards.js'), /mark\('gr'\)/);
  assert.match(d('slide-import.js'), /mark\('sl'\)/); assert.match(d('poll.js'), /mark\('po'\)/);
});
