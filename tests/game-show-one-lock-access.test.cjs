'use strict';
// Bug reports, 22 Dec 2026 (B6 ET 2 Morning, B2 ET Morning): "What's open, when" opened Game Show, but the server refused the boys'
// questions and buzzes (403), because it only looked at the older per-class tool switch (toolGrants/game-show), which 18 classes never had.
// These tests run the real server functions.
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const WS = 'b3-2026', CLASS = 'grade3';

function world({ on = true, grant, open, memberActive = true, classActive = true } = {}) {
  const item = v => ({ who: 'class', items: { 'game-show': v }, at: 1, until: Date.now() + 3600000, by: 'Rabbi A' });
  return {
    b3Games: {
      siteSettings: {},
      students: { avi: { memberships: { m1: { workspaceId: WS, classId: CLASS, active: true } } } },
      workspaces: { [WS]: {
        oneLockSwitch: { on }, oneLock: open === undefined ? {} : { [CLASS]: { now: { n1: item(open) } } },
        classes: { [CLASS]: { active: classActive, ...(grant === undefined ? {} : { toolGrants: { 'game-show': grant } }), members: { avi: { active: memberActive } } } },
      } },
    },
    questionSets: { classes: { [CLASS]: { set: { title: 'Test', questions: [{ q: 'Who?', ans: 'Lot', choices: ['Lot', 'Lavan'], correctIndex: 0 }] },
      live: { roundActive: true, multipleChoice: true, qIndex: 0, roundToken: 'r1', scores: { Avi: 0 } } } } },
  };
}
function load(folder, d) {
  const keys = p => String(p).split('/').filter(Boolean);
  const read = p => keys(p).reduce((v, k) => v?.[k], d) ?? null;
  const snap = v => ({ val: () => v ?? null, exists: () => v != null, child: p => snap(keys(p).reduce((x, k) => x?.[k], v)) });
  const ref = p => ({ get: async () => snap(read(p)), transaction: async fn => {
    const k = keys(p), last = k.pop(); let o = d; for (const x of k) o = o[x] = o[x] || {};
    const v = fn(structuredClone(o[last] ?? null)); if (v !== undefined) o[last] = v;
    return { committed: v !== undefined, snapshot: snap(o[last]) };
  } });
  const identity = { b3StudentRole: 'student', b3StudentId: 'avi', b3ClassId: CLASS, b3StudentName: 'Avi' };
  const original = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'firebase-admin') return { apps: [1], database: () => ({ ref }), auth: () => ({ verifyIdToken: async () => identity }) };
    if (request === 'firebase-functions/v2/https') return { onRequest: (_o, handler) => handler };
    return original.call(this, request, ...rest);
  };
  try { const f = require.resolve(`../backend/${folder}/game-show-student-questions.js`); delete require.cache[f]; return require(f); }
  finally { Module._load = original; }
}
async function call(handler, method, body) {
  const out = {}; const res = { set() {}, status(c) { out.status = c; return this; }, json(j) { out.body = j; return this; } };
  await handler({ method, headers: { authorization: 'Bearer t' }, body }, res);
  return out;
}

for (const folder of ['functions', 'functions-staging']) {
  const questions = o => call(load(folder, world(o)).gameShowStudentQuestions, 'GET');
  const buzz = o => call(load(folder, world(o)).gameShowStudentAction, 'POST', { action: 'buzz' });

  test(`${folder}: open on "What's open, when" without the older class switch: he gets the questions, and his buzz counts`, async () => {
    for (const grant of [undefined, false]) {
      const q = await questions({ open: true, grant });
      assert.equal(q.status, 200);
      assert.deepEqual(q.body.questions, [{ q: 'Who?', choices: ['Lot', 'Lavan'] }], 'never the answer');
      const b = await buzz({ open: true, grant });
      assert.deepEqual([b.status, b.body.won], [200, true]);
    }
  });

  test(`${folder}: closed, never opened, or the one lock off, without the older switch: still refused`, async () => {
    for (const o of [{ open: false }, {}, { on: false, open: true }]) {
      assert.equal((await questions(o)).status, 403, JSON.stringify(o));
      assert.equal((await buzz(o)).status, 403, JSON.stringify(o));
    }
  });

  test(`${folder}: a boy who left the class, or a class that is not active, is refused even when it is open`, async () => {
    for (const o of [{ open: true, memberActive: false }, { open: true, classActive: false }]) {
      assert.equal((await questions(o)).status, 403);
      assert.equal((await buzz(o)).status, 403);
    }
  });

  test(`${folder}: classes with the older switch work exactly as before`, async () => {
    for (const o of [{ grant: true }, { grant: true, on: false }]) {
      assert.equal((await questions(o)).status, 200);
      assert.equal((await buzz(o)).status, 200);
    }
  });
}
