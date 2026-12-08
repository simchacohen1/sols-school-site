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
const STUDENTS = arg('students', 'test_student_alef,test_student_alef2').split(',').filter(Boolean);
const TEACHERS = arg('teachers', 'teacher.alef').split(',').filter(Boolean);
const OUT = 'staging-results';
const STAGING_PROJECT = 'fun-torah-tools-staging';

const fail = (m) => { console.error('::error title=Staging browser tests::' + m); process.exit(2); };
if (!/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) fail('preview address must be a fun-torah-tools-staging address (never the live b3-games site).');
if (!SPECS.length) fail('give at least one spec file.');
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
const CLASS_ID = 'TEST-' + slug;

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

  const created = classHelper(['create', '--name', NAME, ...STUDENTS.flatMap(s => ['--student', s]), ...teacherUids.flatMap(t => ['--teacher', t])], ownerAuth.idToken);
  if (!created.ok) fail('could not create the temporary test class: ' + created.out.trim().slice(0, 300));
  console.log('Temporary test class: ' + CLASS_ID);

  // Every spec names its own FTT_<X>_PREVIEW / _SITE / _CLASS / _SHOTS variables; set them all from this run.
  const env = { ...process.env, CI: 'true', FTT_CI_HTML: '1', FTT_SHOT_DIR: SHOTS };
  const text = SPECS.map(s => fs.readFileSync(path.join('e2e-staging', path.basename(s)), 'utf8')).join('\n');
  for (const m of text.matchAll(/process\.env\.(FTT_[A-Z0-9_]+)/g)) {
    const v = m[1];
    if (/_PREVIEW$/.test(v) || (/_SITE$/.test(v) && v !== 'FTT_STAGING_SITE')) env[v] = SITE;
    else if (/_CLASS$/.test(v)) env[v] = CLASS_ID;
    else if (/_SHOTS$/.test(v)) env[v] = path.join(SHOTS, v.replace(/^FTT_|_SHOTS$/g, '').toLowerCase());
  }
  delete env.FTT_PW_LOCK_HELD;

  let code = 1;
  try {
    const args = ['playwright', 'test', '-c', 'playwright.staging.config.ts', ...SPECS.map(s => 'e2e-staging/' + path.basename(s)), ...BROWSERS.map(b => '--project=' + b), '--workers=' + WORKERS];
    const r = spawnSync('npx', args, { env, stdio: 'inherit', shell: process.platform === 'win32' });
    code = r.status === null ? 1 : r.status;
  } finally {
    // Always clean up, also when the run failed.
    const del = classHelper(['delete', CLASS_ID], ownerAuth.idToken);
    console.log(del.ok ? 'Temporary test class deleted.' : '::warning title=Temp class not deleted::' + CLASS_ID + ' ' + del.out.trim().slice(0, 200));
    summarize(code, del.ok);
  }
  process.exit(code);
})().catch(e => { console.error('::error title=Staging browser tests::' + String(e.message || e).slice(0, 300)); process.exit(2); });
