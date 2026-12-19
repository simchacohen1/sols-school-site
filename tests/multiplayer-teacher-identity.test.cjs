'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const vm = require('node:vm');

function getAuthorizeActor() {
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'firebase-admin') return { apps: [], initializeApp() {} };
    if (request === 'firebase-functions/v2/https') {
      return {
        onCall: (_options, handler) => handler,
        HttpsError: class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } },
      };
    }
    return originalLoad.call(this, request, parent, isMain);
  };
  try { return require('../backend/functions/multiplayer-games')._test.authorizeActor; }
  finally { Module._load = originalLoad; }
}

const workspaceId = 'b3-2026';
const ownerUid = 'owner_alpha';
const alphaClass = { name: 'Synthetic Alpha', active: true, teacherIds: { [ownerUid]: true }, toolGrants: { 'multiplayer-center': true } };

function recordsFor(classRow = alphaClass, admin = { active: true, role: 'admin' }) {
  return {
    [`b3Games/workspaces/${workspaceId}/teachers/${ownerUid}`]: { active: true, role: 'owner', displayName: 'Synthetic Owner' },
    [`b3Games/admins/${ownerUid}`]: admin,
    [`b3Games/workspaces/${workspaceId}/classes/alpha`]: classRow,
    [`b3Games/workspaces/${workspaceId}/classes/beta`]: { name: 'Synthetic Beta', active: true, teacherIds: { someone_else: true }, toolGrants: { 'multiplayer-center': true } },
    'b3Games/siteSettings': {},
  };
}

// Answers a stored path or any path inside one (e.g. classes/alpha/teacherIds), like the real database: the backend
// reads only the small class fields (class-light-read.cjs), never the whole class record.
function lookup(records, path) {
  if (records[path] !== undefined) return records[path];
  const parent = Object.keys(records).find(key => path.startsWith(key + '/'));
  if (!parent) return null;
  let value = records[parent];
  for (const part of path.slice(parent.length + 1).split('/')) {
    if (value === null || typeof value !== 'object') return null;
    value = value[part];
  }
  return value === undefined ? null : value;
}

function mockDb(records, reads = []) {
  return { ref(path) {
    const read = async () => { reads.push(path); const value = lookup(records, path); return { val: () => value }; };
    return { get: read, once: read };
  } };
}

test('workspace owner can resolve as a player only in a teacher-assigned, enabled class', async () => {
  const source = fs.readFileSync('multiplayer/identity.js', 'utf8');
  const browser = { URLSearchParams, B3_WORKSPACE_ID: workspaceId };
  vm.runInNewContext(source, { window: browser });
  const user = { uid: ownerUid, displayName: 'Synthetic Owner', getIdTokenResult: async () => ({ claims: {} }) };
  const records = recordsFor();
  const db = mockDb(records);
  const resolved = await browser.B3MultiplayerIdentity.resolve(db, user, 'alpha', '');
  assert.equal(resolved.role, 'teacher');
  assert.equal(resolved.classId, 'alpha');
  assert.equal(resolved.participantId, 'teacher_' + ownerUid);
  await assert.rejects(browser.B3MultiplayerIdentity.resolve(db, user, 'beta', ''), /assigned to the selected class/);
  const disabled = recordsFor({ ...alphaClass, toolGrants: {} });
  await assert.rejects(browser.B3MultiplayerIdentity.resolve(mockDb(disabled), user, 'alpha', ''), /not enabled/);
});

test('owner multiplayer backend authorization requires an active admin and class teacherIds entry', async () => {
  const authorizeActor = getAuthorizeActor();
  const request = { auth: { uid: ownerUid, token: { name: 'Synthetic Owner' } } };
  const reads = [];
  const actor = await authorizeActor(request, mockDb(recordsFor(), reads), workspaceId, 'alpha');
  assert.equal(actor.actorRole, 'teacher');
  // Cost fix (PR 1449): only small class fields are read, never the whole class record or the boys' saved words.
  assert.ok(reads.includes(`b3Games/workspaces/${workspaceId}/classes/alpha/teacherIds`), 'reads the teacher list');
  assert.ok(!reads.includes(`b3Games/workspaces/${workspaceId}/classes/alpha`), 'never reads the whole class record');
  assert.ok(!reads.some(path => /\/(studentVocabulary|resources|managementAudit)$/.test(path)), 'never reads heavy class fields');
  assert.equal(actor.participantId, 'teacher_' + ownerUid);
  assert.equal(actor.classId, 'alpha');
  await assert.rejects(authorizeActor(request, mockDb(recordsFor({ ...alphaClass, teacherIds: {} })), workspaceId, 'alpha'), /not assigned to the selected class/);

  // A regular teacher assigned to the class (teacher record + class teacherIds) is allowed too.
  const teacherRecords = recordsFor();
  teacherRecords[`b3Games/workspaces/${workspaceId}/teachers/${ownerUid}`] = { active: true, role: 'teacher', classIds: { alpha: true }, displayName: 'Synthetic Teacher' };
  const teacherActor = await authorizeActor(request, mockDb(teacherRecords), workspaceId, 'alpha');
  assert.equal(teacherActor.actorRole, 'teacher');
  assert.equal(teacherActor.classId, 'alpha');
  await assert.rejects(authorizeActor(request, mockDb(recordsFor(alphaClass, { active: false })), workspaceId, 'alpha'), /active teacher assignment/);
});
