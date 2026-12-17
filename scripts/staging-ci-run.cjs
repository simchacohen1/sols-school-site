#!/usr/bin/env node
'use strict';
// Runs chosen e2e-staging specs against ONE staging preview, inside GitHub Actions
// (workflow "Staging browser tests"). One run = one temporary fictional test class, deleted at the end.
//
//   node scripts/staging-ci-run.cjs --site <preview url> --specs "a.spec.ts b.spec.ts" --name <run-slug>
//        [--browsers chromium,firefox,webkit] [--workers 2] [--students id,id] [--teachers teacher.alef,...]
//
// Secrets: only FTT_STAGING_CREDENTIALS_JSON (fictional staging accounts). Passcodes and passwords are masked in
// the Actions log. The site must be a fun-torah-tools-staging address; the live b3-games project is refused here and
// again by the blockLiveNetwork guard in e2e-staging/staging-common.ts.
// Writes staging-results/ci-summary.md (pass/fail summary) and staging-results/results.json.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const arg = (n, d = '') => { const i = process.argv.indexOf('--' + n); return i > 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : d; };
const SITE = arg('site').replace(/\/$/, '');
const SPECS = arg('specs').split(/[\s,]+/).filter(Boolean);
const NAME = arg('name', 'ci');
const BROWSERS = arg('browsers', 'chromium').split(/[\s,]+/).filter(Boolean);
const WORKERS = Math.min(2, Math.max(1, Number(arg('workers', '2')) || 2));
// How many test boys the run's class gets: 2 (default) to 6.
//  2 to 4: the fixed fictional boys A1, A2, A3, B1 (their passcodes are in the staging credentials secret).
//  5 to 12: that many FRESH fictional boys with their own passcodes, made for this run in its temporary class and
//          deleted afterwards. This needs the CI account's staging-only database access (GOOGLE_APPLICATION_CREDENTIALS).
const COUNT = Number(arg('students', '2'));
const MANY = COUNT > 4;
const STUDENTS = ['test_student_alef', 'test_student_alef2', 'test_student_alef3', 'test_student_beis'].slice(0, COUNT);
const BOYS_FILE = path.join('staging-results', 'ci-boys.json');
const TEACHERS = arg('teachers', 'teacher.alef').split(',').filter(Boolean);
const OUT = 'staging-results';
const STAGING_PROJECT = 'fun-torah-tools-staging';

const fail = (m) => { console.error('::error title=Staging browser tests::' + m); process.exit(2); };
if (!/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) fail('preview address must be a fun-torah-tools-staging address (never the live b3-games site).');
if (!SPECS.length) fail('give at least one spec file.');
if (!Number.isInteger(COUNT) || COUNT < 2 || COUNT > 12) fail('students must be a whole number from 2 to 12.');
for (const s of SPECS) {
  if (!/^(e2e-staging\/)?[A-Za-z0-9._-]+\.spec\.ts$/.test(s)) fail('bad spec name: ' + s);
  if (!fs.existsSync(path.join('e2e-staging', path.basename(s)))) fail('spec not found in e2e-staging/ on this branch: ' + s + ' (is the branch up to date with main?)');
}
for (const b of BROWSERS) if (!['chromium', 'firefox', 'webkit'].includes(b)) fail('unknown browser ' + b);
let creds;
try { creds = JSON.parse(process.env.FTT_STAGING_CREDENTIALS_JSON || ''); } catch { fail('secret FTT_STAGING_CREDENTIALS_JSON is missing or not JSON.'); }

// Never print passcodes or passwords.
for (const s of creds.studentAccounts || []) if (s.passcode) console.log('::add-mask::' + s.passcode);
for (const a of creds.adultAccounts || []) if (a.password) console.log('::add-mask::' + a.password);

fs.mkdirSync(OUT, { recursive: true });
const SHOTS = path.join(OUT, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const slug = String(NAME).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '');
// staging-stability-boys.mjs wants a lowercase 3-20 letter/digit name and makes class TEST-<NAME>-STABILITY.
const BOYS_NAME = String(NAME).toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20);
const CLASS_ID = MANY ? `TEST-${BOYS_NAME.toUpperCase()}-STABILITY` : 'TEST-' + slug;

async function api(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + ((j.error && j.error.message) || ''));
  return j;
}
async function stagingApiKey() {
  const r = await fetch('https://fun-torah-tools-staging.web.app/staging/firebase-config.generated.js');
  const m = /Object\.freeze\((\{.*?\})\)/.exec(await r.text());
  if (!m) throw new Error('cannot read the staging web settings');
  const cfg = JSON.parse(m[1]);
  if (cfg.projectId !== STAGING_PROJECT) throw new Error('staging settings do not name the staging project; refusing');
  return cfg.apiKey;
}
const signIn = (key, a) => api('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(key), { email: a.email, password: a.password, returnSecureToken: true });

function classHelper(cmdArgs, token) {
  const r = spawnSync(process.execPath, ['scripts/staging-test-class.mjs', ...cmdArgs], { env: { ...process.env, FTT_STAGING_ID_TOKEN: token }, encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || '') };
}
// Fresh boys (staging-stability-boys.mjs) need the staging-only CI account's database access.
function boysHelper(cmdArgs) {
  const t = spawnSync(process.execPath, ['scripts/staging-admin-token.cjs'], { env: process.env, encoding: 'utf8' });
  if (t.status !== 0) return { ok: false, out: 'no staging admin token: ' + (t.stderr || '').trim() };
  const env = { ...process.env, ACCESS_TOKEN: t.stdout.trim() };
  delete env.GOOGLE_APPLICATION_CREDENTIALS;
  const r = spawnSync(process.execPath, ['scripts/staging-stability-boys.mjs', ...cmdArgs], { env, encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout || '') + (r.stderr || '') };
}

function summarize(code, cleaned) {
  let passed = 0, failed = 0, skipped = 0, flaky = 0;
  const bad = [];
  try {
    const walk = (suite, file) => {
      for (const sp of suite.specs || []) {
        for (const t of sp.tests || []) {
          const st = t.status; // expected | unexpected | flaky | skipped
          if (st === 'expected') passed++;
          else if (st === 'flaky') { passed++; flaky++; }
          else if (st === 'skipped') skipped++;
          else { failed++; bad.push(`${path.basename(sp.file || file || '')} > ${sp.title} [${t.projectName}]`); }
        }
      }
      for (const s of suite.suites || []) walk(s, s.file || file);
    };
    for (const s of JSON.parse(fs.readFileSync(path.join(OUT, 'results.json'), 'utf8')).suites || []) walk(s, s.file);
  } catch { /* no report: the run never started */ }
  const verdict = failed || (!passed && code) ? 'FAILED' : passed ? 'PASSED' : 'NOT-VERIFIED';
  const md = [
    `**Staging browser tests: ${verdict === 'NOT-VERIFIED' ? 'NOT VERIFIED (nothing ran)' : verdict}**`,
    '',
    `Preview: ${SITE}`,
    `Specs: ${SPECS.map(s => '`' + path.basename(s) + '`').join(', ')} · Browsers: ${BROWSERS.join(', ')}`,
    `Passed ${passed}${flaky ? ' (' + flaky + ' needed a retry)' : ''} · Failed ${failed} · Skipped ${skipped}${skipped && !passed ? ' (skipped means NOT VERIFIED)' : ''}`,
    ...bad.slice(0, 10).map(b => '- FAILED: ' + b),
    `Temp class ${CLASS_ID}: ${cleaned ? 'deleted' : 'NOT deleted, needs cleanup'}`,
  ].join('\n');
  fs.writeFileSync(path.join(OUT, 'ci-summary.md'), md + '\n');
  fs.writeFileSync(path.join(OUT, 'ci-verdict.txt'), verdict + '\n');
  console.log(md);
}

(async () => {
  const key = await stagingApiKey();
  const owner = (creds.adultAccounts || []).find(a => a.role === 'owner');
  if (!owner) fail('no owner account in the staging credentials.');
  const ownerAuth = await signIn(key, owner);
  const teacherUids = [];
  for (const prefix of TEACHERS) {
    const acct = (creds.adultAccounts || []).find(a => a.email && a.email.startsWith(prefix + '@'));
    if (!acct) fail('no staging adult account named ' + prefix);
    teacherUids.push((await signIn(key, acct)).localId);
  }

  // Spec markers: "ci:owner-teaches" makes the owner a teacher of the run's class (so the owner's Teacher Home shows
  // class tiles); a spec reading FTT_<X>_CLASS2 also gets a second temporary class (CLASS_ID + "-2"), deleted at the end.
  const specText = SPECS.map(s => fs.readFileSync(path.join('e2e-staging', path.basename(s)), 'utf8')).join(String.fromCharCode(10));
  if (/ci:owner-teaches/.test(specText)) teacherUids.push(ownerAuth.localId);
  const NEEDS_CLASS2 = /process[.]env[.]FTT_[A-Z0-9_]+_CLASS2([^A-Z0-9_]|$)/.test(specText) && !MANY;
  let created;
  if (MANY) {
    // Fresh boys; the teacher is the fictional TEST-ALEF teacher.
    created = boysHelper(['create', '--count', String(COUNT), '--name', BOYS_NAME, '--out', BOYS_FILE]);
    if (created.ok) {
      const made = JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8'));
      for (const b of made.boys) console.log('::add-mask::' + b.passcode);
      // Specs reading boys from the credentials see them AFTER the real A1/A2/A3 (specs hard-wired to the shared
      // TEST-ALEF class pick their first boys by position, so those must stay the real TEST-ALEF members); specs taking a boys file get it.
      creds.studentAccounts = [...creds.studentAccounts, ...made.boys.map(b => ({ name: b.name, passcode: b.passcode, classId: 'TEST-ALEF' }))];
    }
  } else {
    created = classHelper(['create', '--name', NAME, ...STUDENTS.flatMap(s => ['--student', s]), ...teacherUids.flatMap(t => ['--teacher', t])], ownerAuth.idToken);
  }
  if (!created.ok) fail('could not create the temporary test class: ' + created.out.trim().slice(0, 300));
  if (NEEDS_CLASS2) {
    const c2 = classHelper(['create', '--name', NAME + '-2', ...STUDENTS.slice(0, 1).flatMap(s => ['--student', s]), ...teacherUids.flatMap(t => ['--teacher', t])], ownerAuth.idToken);
    if (!c2.ok) { classHelper(['delete', CLASS_ID], ownerAuth.idToken); fail('could not create the second temporary class: ' + c2.out.trim().slice(0, 300)); }
  }
  console.log('Temporary test class: ' + CLASS_ID + ' (' + COUNT + ' boys)');

  // Spec marker "ci:reset-chazara-today=<id>,<id>": clear those fictional boys' Chazara daily-points counter for today
  // (studentRewards/chazaraLive/<boy>/<New York day>), so a points check is never blocked by the 20-a-day limit that
  // earlier runs used up. Staging database only; their points balances are not touched.
  // Only the boys the spec names, and only boys of this run (so a boy left for the owner's own tries is never touched).
  const resetIds = ((/ci:reset-chazara-today=([a-z0-9_,]+)/.exec(specText) || [])[1] || '').split(',').filter(id => STUDENTS.includes(id));
  if (resetIds.length && !MANY) {
    const t = spawnSync(process.execPath, ['scripts/staging-admin-token.cjs'], { env: process.env, encoding: 'utf8' });
    const token = t.status === 0 ? t.stdout.trim() : '';
    if (token) console.log('::add-mask::' + token);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const DB = 'https://' + STAGING_PROJECT + '-default-rtdb.firebaseio.com';
    for (const id of resetIds) {
      if (!token) { console.log('::warning title=Chazara day not reset::no staging database token'); break; }
      const r = await fetch(DB + '/studentRewards/chazaraLive/' + id + '/' + day + '.json?access_token=' + encodeURIComponent(token), { method: 'DELETE' });
      console.log('Chazara daily points reset for ' + id + ' (' + day + '): ' + (r.ok ? 'done' : 'failed ' + r.status));
    }
  }

  // Every spec names its own FTT_<X>_PREVIEW / _SITE / _CLASS / _SHOTS variables; set them all from this run.
  const env = { ...process.env, CI: 'true', FTT_CI_HTML: '1', FTT_SHOT_DIR: SHOTS, FTT_STAGING_CREDENTIALS_JSON: JSON.stringify(creds) };
  const text = SPECS.map(s => fs.readFileSync(path.join('e2e-staging', path.basename(s)), 'utf8')).join('\n');
  for (const m of text.matchAll(/process\.env\.(FTT_[A-Z0-9_]+)/g)) {
    const v = m[1];
    if (/_PREVIEW$/.test(v) || (/_SITE$/.test(v) && v !== 'FTT_STAGING_SITE')) env[v] = SITE;
    else if (/_CLASS2$/.test(v)) env[v] = CLASS_ID + '-2';
    else if (/_CLASS$/.test(v)) env[v] = CLASS_ID;
    else if (MANY && /_BOYS(_FILE)?$/.test(v)) env[v] = path.resolve(BOYS_FILE);
    else if (/_SHOTS$/.test(v)) env[v] = path.join(SHOTS, v.replace(/^FTT_|_SHOTS$/g, '').toLowerCase());
  }
  delete env.FTT_PW_LOCK_HELD;
  // The fictional staging owner's ID token, for specs that need a second temporary class or a direct staging database write (no gcloud in CI).
  console.log('::add-mask::' + ownerAuth.idToken);
  env.FTT_STAGING_ID_TOKEN = ownerAuth.idToken;
  // A spec that seeds staging data directly (process.env.ACCESS_TOKEN) gets a short-lived token for the staging
  // Realtime Database only (the same one the helpers use), never the key file. Specs that do not read it never see one.
  if (/process[.]env[.]ACCESS_TOKEN([^A-Z0-9_]|$)/.test(specText)) {
    const t = spawnSync(process.execPath, ['scripts/staging-admin-token.cjs'], { env: process.env, encoding: 'utf8' });
    if (t.status === 0 && t.stdout.trim()) { console.log('::add-mask::' + t.stdout.trim()); env.ACCESS_TOKEN = t.stdout.trim(); }
    else console.log('::warning title=No staging database token::' + (t.stderr || '').trim().slice(0, 200));
  }
  // The browser tests never get the CI account's key, only the helpers above do.
  delete env.GOOGLE_APPLICATION_CREDENTIALS; delete env.GOOGLE_GHA_CREDS_PATH; delete env.CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE;

  let code = 1;
  try {
    const args = ['playwright', 'test', '-c', 'playwright.staging.config.ts', ...SPECS.map(s => 'e2e-staging/' + path.basename(s)), ...BROWSERS.map(b => '--project=' + b), '--workers=' + WORKERS];
    const r = spawnSync('npx', args, { env, stdio: 'inherit', shell: process.platform === 'win32' });
    code = r.status === null ? 1 : r.status;
  } finally {
    // Always clean up, also when the run failed.
    if (NEEDS_CLASS2) classHelper(['delete', CLASS_ID + '-2'], ownerAuth.idToken);
    const del = MANY ? boysHelper(['delete', CLASS_ID]) : classHelper(['delete', CLASS_ID], ownerAuth.idToken);
    fs.rmSync(BOYS_FILE, { force: true }); // holds the temporary boys' passcodes: never uploaded
    console.log(del.ok ? 'Temporary test class deleted.' : '::warning title=Temp class not deleted::' + CLASS_ID + ' ' + del.out.trim().slice(0, 200));
    summarize(code, del.ok);
  }
  process.exit(code);
})().catch(e => { console.error('::error title=Staging browser tests::' + String(e.message || e).slice(0, 300)); process.exit(2); });
