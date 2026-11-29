import { test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Page-by-page sweep for the hardened Realtime Database rules.
// Opens every page as one role on a staging preview channel and records every
// PERMISSION_DENIED warning, failed Firebase/Functions request and page error.
// Run once per role:  FTT_SWEEP_ROLE=student|teacher|owner|anonymous
// Needs FTT_SWEEP_SITE (a fun-torah-tools-staging preview channel) and
// FTT_STAGING_CREDENTIALS_FILE (fictional accounts). Staging only.

const SITE = (process.env.FTT_SWEEP_SITE || '').replace(/\/$/, '');
const ROLE = process.env.FTT_SWEEP_ROLE || 'student';
const PAGES = (process.env.FTT_SWEEP_PAGES_FILE ? fs.readFileSync(process.env.FTT_SWEEP_PAGES_FILE, 'utf8') : '')
  .split(/\r?\n/).map(s => s.trim()).filter(Boolean);
const OUT = process.env.FTT_SWEEP_OUT || 'staging-results';

// Only runs when pointed at a preview channel; in the normal staging suite (no FTT_SWEEP_SITE) it is skipped.
const ENABLED = !!SITE;
if (ENABLED && !/^https:\/\/fun-torah-tools-staging(?:--[a-z0-9-]+)?\.web\.app$/.test(SITE)) {
  throw new Error('FTT_SWEEP_SITE must be a fun-torah-tools-staging web.app address.');
}
const creds = ENABLED ? JSON.parse(fs.readFileSync(process.env.FTT_STAGING_CREDENTIALS_FILE || '', 'utf8')) : ({} as any);

(ENABLED ? test : test.skip)(`hardened-rules sweep as ${ROLE}`, async ({ browser }) => {
  test.setTimeout(60 * 60 * 1000);
  const context = await browser.newContext();
  const page = await context.newPage();
  const findings: any[] = [];
  let current = '';
  const add = (kind: string, detail: string) => findings.push({ page: current, kind, detail: detail.slice(0, 300) });
  page.on('console', msg => {
    const t = msg.text();
    if (/permission_denied|permission denied|insufficient permissions/i.test(t)) add('permission_denied', t);
    else if (msg.type() === 'error') add('console_error', t);
  });
  page.on('pageerror', e => add('page_error', String(e.message)));
  page.on('response', res => {
    const u = res.url();
    if (res.status() >= 400 && /firebaseio\.com|cloudfunctions\.net|firebasestorage|googleapis\.com\/(identitytoolkit|upload)|securetoken/.test(u)) {
      add('http_' + res.status(), u.split('?')[0]);
    }
  });
  page.on('requestfailed', r => {
    if (/firebaseio\.com|cloudfunctions\.net|firebasestorage/.test(r.url())) add('request_failed', r.url().split('?')[0] + ' ' + (r.failure()?.errorText || ''));
  });

  // Sign in
  current = '(sign-in)';
  if (ROLE === 'student') {
    const s = creds.studentAccounts.find((r: any) => r.classId === 'TEST-ALEF');
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await page.locator('#studentNameInput').fill(s.name);
    await page.locator('#classPinInput').fill(s.passcode);
    await page.locator('#studentSignInBtn').click();
    // A student in more than one class is asked which class to enter.
    const classButton = page.getByRole('button', { name: 'Test Class Alef' });
    await Promise.race([
      classButton.waitFor({ timeout: 45000 }).then(() => classButton.click()),
      page.locator('#studentBar').waitFor({ state: 'visible', timeout: 45000 }),
    ]).catch(() => {});
    await page.locator('#studentBar').waitFor({ state: 'visible', timeout: 60000 });
  } else if (ROLE === 'teacher' || ROLE === 'owner') {
    const a = ROLE === 'owner'
      ? creds.adultAccounts.find((r: any) => r.role === 'owner')
      : creds.adultAccounts.find((r: any) => r.role === 'teacher' && r.classId === 'TEST-ALEF');
    await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
    await page.evaluate(async ({ email, password }) => {
      await (window as any).firebase.auth().signInWithEmailAndPassword(email, password);
    }, { email: a.email, password: a.password });
    await page.waitForTimeout(4000);
  }

  const results: any[] = [];
  for (const p of PAGES) {
    current = p;
    const before = findings.length;
    let status = 'ok';
    try {
      await page.goto(SITE + '/' + p, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(3500);
    } catch (e: any) { status = 'nav_error: ' + String(e.message).slice(0, 120); }
    const title = await page.title().catch(() => '');
    const bodyLen = await page.evaluate(() => document.body?.innerText?.length || 0).catch(() => -1);
    results.push({ page: p, status, title, bodyLen, issues: findings.slice(before).length });
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `hardened-sweep-${ROLE}.json`), JSON.stringify({ site: SITE, role: ROLE, results, findings }, null, 1));
  await context.close();
});
