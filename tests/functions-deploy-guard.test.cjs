'use strict';
// Staging functions are only deployed from code that includes the latest main, and never from the live functions folder
// (owner, 15 Dec 2026: staging's funTorahStudentAuth was overwritten 3 times in a day; the 23:24 UTC deploy sent the live
// backend/functions copy to staging and boys could not sign in on any preview channel). These tests keep the guard in place.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { decide, STAGING_PROJECT } = require('../scripts/functions-deploy-guard.cjs');

const root = path.join(__dirname, '..');
const ok = { project: STAGING_PROJECT, sourceDir: 'backend/functions-staging', gitOk: true, fetchOk: true, behind: 0 };

test('staging: a checkout that includes the latest main may deploy', () => {
  assert.equal(decide(ok).ok, true);
});
test('staging: a checkout missing commits of main is refused and says how to fix it', () => {
  const v = decide({ ...ok, behind: 3 });
  assert.equal(v.ok, false);
  assert.match(v.reason, /missing 3 commit\(s\) of the latest main/);
  assert.match(v.reason, /git merge origin\/main/);
});
test('staging: the live functions folder is refused (its sign-in function has no preview addresses)', () => {
  const v = decide({ ...ok, sourceDir: 'backend/functions' });
  assert.equal(v.ok, false);
  assert.match(v.reason, /LIVE functions folder/);
  assert.match(v.reason, /firebase\.staging\.json/);
  // A staging codebase that lives inside backend/functions is not the live folder itself.
  assert.equal(decide({ ...ok, sourceDir: 'backend/functions/homework-staging' }).ok, true);
});
test('staging: when main cannot be fetched, or it is not a git checkout, it fails closed', () => {
  assert.equal(decide({ ...ok, fetchOk: false }).ok, false);
  assert.equal(decide({ ...ok, gitOk: false }).ok, false);
});
test('live deploys (b3-games, by the Action from main) are not changed by the guard', () => {
  assert.equal(decide({ project: 'b3-games', sourceDir: 'backend/functions', gitOk: false, fetchOk: false, behind: 99 }).ok, true);
});
test('every firebase config that deploys functions runs the guard first', () => {
  const configs = fs.readdirSync(root).filter(f => /^firebase.*\.json$/.test(f));
  const withFunctions = [];
  for (const f of configs) {
    const j = JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
    if (!j.functions || /security-test/.test(f)) continue; // security-test.json is only for the local emulators
    for (const fn of [].concat(j.functions)) {
      withFunctions.push(f);
      assert.deepEqual([].concat(fn.predeploy || []).filter(c => c === 'node scripts/functions-deploy-guard.cjs').length, 1, f + ' (' + fn.source + ') must run the deploy guard');
    }
  }
  for (const f of ['firebase.json', 'firebase.staging.json']) assert.ok(withFunctions.includes(f), f + ' still deploys functions');
});
test('the guard refuses with exit code 2 (exit 1 shows as a confusing "spawn ENOENT" on Windows)', () => {
  const src = fs.readFileSync(path.join(root, 'scripts/functions-deploy-guard.cjs'), 'utf8');
  assert.match(src, /process\.exit\(2\)/);
  assert.doesNotMatch(src, /process\.exit\(1\)/);
});
