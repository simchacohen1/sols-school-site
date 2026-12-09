#!/usr/bin/env node
'use strict';
// GitHub Actions twin of scripts/deploy-staging-preview.ps1: publishes the CURRENT checkout to its own Firebase
// Hosting PREVIEW channel on fun-torah-tools-staging and prints the channel address (last line: "PREVIEW_URL=<url>").
//
//   node scripts/deploy-staging-preview-ci.cjs <branch>
//
// Credentials: the staging-only service account (secret FTT_STAGING_DEPLOY_SA_KEY, set up by the workflow through
// google-github-actions/auth). It can only touch Hosting on fun-torah-tools-staging. This script additionally:
//  - never deploys to the live channel (the channel name is derived from the branch and a few names are refused),
//  - requires current origin/main to be inside the branch (staging = main plus the branch),
//  - builds with staging/package-site.cjs, which REPLACES the Firebase settings with the staging project's, then
//    refuses to deploy if the packaged settings are not the staging ones or mention b3-games.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PROJECT = 'fun-torah-tools-staging';
const branch = process.argv[2] || '';
const fail = (m) => { console.error('::error title=Preview deploy::' + m); process.exit(2); };
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...opts });

if (!/^[A-Za-z0-9._/-]+$/.test(branch)) fail('bad branch name');
const channel = branch.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
if (!/^[a-z0-9][a-z0-9-]{2,60}$/.test(channel)) fail(`channel name '${channel}' is not allowed`);
if (['live', 'main', 'master', 'staging'].includes(channel)) fail(`'${channel}' is not allowed: previews never use the main staging address`);

// In the workflow, MAIN_SHA is the main commit this run merged in (main may move while the run is going, which is fine).
// Without it, compare with the latest origin/main.
let mainRef = process.env.MAIN_SHA || '';
if (!/^[0-9a-f]{7,40}$/.test(mainRef)) { mainRef = 'origin/main'; run('git', ['fetch', '--quiet', 'origin', 'main']); }
if (run('git', ['merge-base', '--is-ancestor', mainRef, 'HEAD']).status !== 0) fail('this branch is behind origin/main. Merge the current origin/main into it first, so staging matches live plus the new change.');

(async () => {
  const r = await fetch(`https://${PROJECT}.web.app/staging/firebase-config.generated.js`);
  const m = /Object\.freeze\((\{.*?\})\)/.exec(await r.text());
  if (!m) fail('could not read the staging Firebase settings from the staging site; refusing to build');
  const cfg = JSON.parse(m[1]);
  if (cfg.projectId !== PROJECT || cfg.authDomain !== `${PROJECT}.firebaseapp.com` || cfg.databaseURL !== `https://${PROJECT}-default-rtdb.firebaseio.com` || !String(cfg.storageBucket).startsWith(PROJECT + '.')) fail('the staging settings do not point at the staging project only; refusing to build');
  const env = {
    ...process.env,
    B3_STAGING_FIREBASE_API_KEY: cfg.apiKey, B3_STAGING_FIREBASE_AUTH_DOMAIN: cfg.authDomain, B3_STAGING_FIREBASE_DATABASE_URL: cfg.databaseURL,
    B3_STAGING_FIREBASE_PROJECT_ID: cfg.projectId, B3_STAGING_FIREBASE_STORAGE_BUCKET: cfg.storageBucket,
    B3_STAGING_FIREBASE_MESSAGING_SENDER_ID: cfg.messagingSenderId, B3_STAGING_FIREBASE_APP_ID: cfg.appId, FIREBASE_CLI_DISABLE_UPDATE_CHECK: '1',
  };
  const build = path.resolve('staging-build');
  fs.rmSync(build, { recursive: true, force: true });
  if (run(process.execPath, ['staging/package-site.cjs', process.cwd(), build], { env, stdio: 'inherit' }).status !== 0) fail('packaging the staging site failed; refusing to deploy');

  const built = fs.readFileSync(path.join(build, 'firebase-config.js'), 'utf8');
  if (/b3-games/i.test(built) || !/B3_STAGING_FIREBASE_CONFIG/.test(built)) fail('the packaged firebase-config.js is not the staging one; refusing to deploy');
  const gen = path.join(build, 'staging/firebase-config.generated.js');
  if (!fs.existsSync(gen) || !fs.readFileSync(gen, 'utf8').includes(`"projectId":"${PROJECT}"`)) fail('the packaged staging settings file is missing or wrong; refusing to deploy');

  const d = run('npx', ['firebase', 'hosting:channel:deploy', channel, '--project', PROJECT, '--config', 'firebase.staging.json', '--expires', '7d', '--non-interactive', '--json'], { env });
  if (d.status !== 0) { console.error((d.stdout || '') + (d.stderr || '')); fail('preview channel deploy failed'); }
  let url = '';
  try { const j = JSON.parse(d.stdout); url = Object.values(j.result || {})[0].url; } catch { /* fall through */ }
  if (!/^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app\/?$/.test(url || '')) fail('deployed, but could not read the preview address from the Firebase CLI output');
  console.log(`Preview channel '${channel}' deployed (expires in 7 days).`);
  console.log('PREVIEW_URL=' + url.replace(/\/$/, ''));
})().catch(e => fail(String(e.message || e).slice(0, 300)));
