#!/usr/bin/env node
'use strict';
// Runs before every Cloud Functions deploy (the "predeploy" hook in each firebase*.json that deploys functions).
// Firebase sets GCLOUD_PROJECT (the project being deployed to) and RESOURCE_DIR (the functions folder) for the hook.
//
// Why (owner, 15 Dec 2026): staging's funTorahStudentAuth was overwritten three times in one day by sessions deploying
// with the wrong code, and every time boys could no longer sign in on any preview channel. The 14 Dec 23:24 UTC deploy sent
// the LIVE functions folder (backend/functions, with homeworkPortal) to the staging project; the live copy of the sign-in
// function allows only the main staging address, not preview addresses. So, for the staging project:
//   1. the live functions folder is refused: staging functions come from their own staging configs
//      (firebase.staging.json = backend/functions-staging, and the other firebase.*staging*.json files);
//   2. the checkout must include the latest origin/main (fetched now), so an out-of-date branch can never put back an
//      older copy of a function.
// Live (b3-games) deploys are not changed here: they run only from main, by the deploy-functions-from-main Action.
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const STAGING_PROJECT = 'fun-torah-tools-staging';
const LIVE_FUNCTIONS_DIR = 'backend/functions';

function rel(projectDir, dir) {
  return path.relative(projectDir, path.resolve(projectDir, dir || '.')).split(path.sep).join('/');
}

// Pure decision, so the tests can run every case without git or Firebase.
// state: { project, sourceDir (relative, forward slashes), fetchOk, behind (number of origin/main commits missing), gitOk }
function decide(state) {
  if (state.project !== STAGING_PROJECT) return { ok: true, reason: 'not the staging project' };
  if (state.sourceDir === LIVE_FUNCTIONS_DIR) {
    return { ok: false, reason: 'This is the LIVE functions folder (backend/functions). Staging functions are deployed from their staging folder: firebase --config firebase.staging.json deploy --only functions:<name> --project ' + STAGING_PROJECT + ' (backend/functions-staging). The live copy of funTorahStudentAuth breaks boys\' sign-in on every preview channel.' };
  }
  if (!state.gitOk) return { ok: false, reason: 'This folder is not a git checkout, so it cannot be checked against main. Deploy staging functions only from a checkout of your branch.' };
  if (!state.fetchOk) return { ok: false, reason: 'Could not fetch origin/main to check this checkout is up to date. Check the network and try again.' };
  if (state.behind > 0) {
    return { ok: false, reason: 'This checkout is missing ' + state.behind + ' commit(s) of the latest main, so it could put back an older copy of a staging function. Run: git fetch origin && git merge origin/main (keep both sides), then deploy again.' };
  }
  return { ok: true, reason: 'checkout includes the latest origin/main' };
}

function git(projectDir, args) {
  return spawnSync('git', args, { cwd: projectDir, encoding: 'utf8', timeout: 60000 });
}

function gather(env, projectDir) {
  const project = String(env.GCLOUD_PROJECT || '');
  const sourceDir = rel(projectDir, env.RESOURCE_DIR || '');
  const state = { project, sourceDir, gitOk: false, fetchOk: false, behind: 0 };
  if (project !== STAGING_PROJECT || sourceDir === LIVE_FUNCTIONS_DIR) return state;
  state.gitOk = git(projectDir, ['rev-parse', '--is-inside-work-tree']).status === 0;
  if (!state.gitOk) return state;
  state.fetchOk = git(projectDir, ['fetch', '--quiet', 'origin', 'main']).status === 0;
  if (!state.fetchOk) return state;
  const count = git(projectDir, ['rev-list', '--count', 'HEAD..origin/main']);
  state.behind = count.status === 0 ? Number(String(count.stdout).trim()) || 0 : 1;
  return state;
}

if (require.main === module) {
  const projectDir = process.env.PROJECT_DIR || process.cwd();
  const state = gather(process.env, projectDir);
  const verdict = decide(state);
  if (!verdict.ok) {
    console.error('\nSTOPPED: staging functions deploy refused (scripts/functions-deploy-guard.cjs).\n' + verdict.reason + '\n');
    process.exit(2); // not 1: on Windows the Firebase CLI's launcher reports exit 1 as a confusing "spawn ENOENT"
  }
  if (state.project === STAGING_PROJECT) console.log('Staging functions deploy check passed: ' + verdict.reason + ' (' + state.sourceDir + ').');
}

module.exports = { decide, gather, STAGING_PROJECT, LIVE_FUNCTIONS_DIR };
