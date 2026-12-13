// My Island database rules (HIGH RISK, deployed by the owner). Static check of all three rules files.
// Nobody may write My Island data from a browser: every island change, every purchase and every point-history line
// goes through the server (myIslandAction, which also takes the Student Rewards points).
// Boys may read only their own island and their own My Island history; the owner/admins may read everything.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FILES = [
  ['firebase-rules.json', 'simcha5770@gmail.com'],
  ['firebase-rules.hardened.json', 'simcha5770@gmail.com'],
  ['staging/database.rules.json', 'owner@funtorahtools-staging.test']
];
function writes(node, at, out) {
  for (const [k, v] of Object.entries(node || {})) {
    if (k === '.write') out.push([at, v]);
    else if (v && typeof v === 'object') writes(v, at + '/' + k, out);
  }
  return out;
}
const OWN = 'auth.token.studentRewardsStudentId == $studentId';

for (const [file, owner] of FILES) {
  const rules = JSON.parse(fs.readFileSync(path.join(__dirname, '..', file), 'utf8')).rules;
  const ownerRe = new RegExp(owner.replace(/[.]/g, '\\.'));

  test(`${file}: myIsland is server-only for writes, own-island reads for boys`, () => {
    const mi = rules.myIsland;
    assert.ok(mi, 'myIsland block exists');
    for (const [at, w] of writes(mi, 'myIsland', [])) assert.equal(w, false, `${at} must not be writable from a browser`);
    assert.equal(mi.catalog['.read'], 'auth != null');
    assert.equal(mi.islands.$studentId['.read'], `auth != null && ${OWN}`);
    assert.equal(mi.islands['.read'], undefined, 'no list-all read for boys');
    assert.match(mi['.read'], ownerRe, 'owner can read everything');
    assert.match(mi['.read'], /b3Games\/admins/);
  });

  test(`${file}: My Island point history (studentRewards/myIslandSpendsByStudent) is server-written, owner and own boy read`, () => {
    const h = rules.studentRewards.myIslandSpendsByStudent;
    assert.ok(h, 'history block exists');
    for (const [at, w] of writes(h, 'myIslandSpendsByStudent', [])) assert.equal(w, false, `${at} must not be writable from a browser`);
    assert.match(h['.read'], ownerRe);
    assert.doesNotMatch(h['.read'], /studentRewardsStudentId/, 'boys cannot list everyone');
    assert.match(h.$studentId['.read'], new RegExp(OWN.replace(/[$.]/g, '\\$&')));
    assert.match(h.$studentId['.read'], ownerRe);
    // Student Rewards points stay owner/admin-write only (My Island spends them only through the server).
    assert.doesNotMatch(rules.studentRewards.students.$studentId['.write'], /studentRewardsStudentId/);
  });
}
