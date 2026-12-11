import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
import { loadCredentials, signInAdult } from './staging-common';

// Davening (chayus-meter lock) inside its daily open window: a teacher's lock takes boys off the ET and WT pages within seconds,
// and unlocking lets them back in. Two cases: (A) the lock through the real teacher function, (B) a hand lock stamped in the
// class record with NO override (what the page alone must handle). Own temporary class, fictional accounts, staging only.
//   FTT_DAVLOCK_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_DAVLOCK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_DAVLOCK_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_DAVLOCK_SHOTS || path.join('staging-results', 'davening-lock-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
test.skip(!SITE || !boy || !teacherAccount, 'NOT VERIFIED: set FTT_DAVLOCK_PREVIEW and the fictional staging credentials');
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
// CI: the workflow gives the fictional staging owner's ID token (FTT_STAGING_ID_TOKEN, sent as auth=); locally gcloud gives an access token.
const ID_TOKEN = process.env.FTT_STAGING_ID_TOKEN || '';
const token = () => ID_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
const CI_CLASS = process.env.FTT_DAVLOCK_CLASS || ''; // the workflow's own temporary class, deleted by the workflow
const rest = async (method: string, p: string, body?: unknown) => {
  const r = await fetch(`${DB}/${p}.json?${ID_TOKEN ? 'auth' : 'access_token'}=${encodeURIComponent(token())}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${p} ${r.status}`);
};
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const hhmm = (ms: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));

test('Davening ET + WT: lock inside the open window takes boys off the page, unlock lets them back', async ({ browser }) => {
  test.setTimeout(10 * 60 * 1000);
  let CLASS = '';
  if (CI_CLASS) CLASS = CI_CLASS;
  else {
    try { tempClass('delete', 'TEST-DAVENING-LOCK'); } catch (_) { /* nothing left over */ }
    CLASS = tempClass('create', '--name', 'davening-lock', '--student', 'test_student_alef', '--teacher', teacherAccount.uid);
  }
  const locksPath = `b3Games/workspaces/b3-2026/classes/${CLASS}/locks`;
  const teacherCtx = await browser.newContext({ viewport: { width: 1200, height: 860 } });
  const boyCtx = await browser.newContext({ viewport: { width: 1200, height: 860 } });
  const boyCtx2 = await browser.newContext({ viewport: { width: 1200, height: 860 } });
  try {
    const t = await teacherCtx.newPage(), wt = await boyCtx.newPage(), et = await boyCtx2.newPage();
    for (const p of [t, wt, et]) p.on('dialog', d => d.accept().catch(() => undefined));
    const signInBoy = async (page: Page) => {
      await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
      await page.locator('#studentNameInput').fill(boy!.name);
      await page.locator('#classPinInput').fill(boy!.passcode);
      await page.locator('#studentSignInBtn').click();
      const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
      await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
      if (await pick.isVisible()) await pick.click();
      await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    };
    await signInBoy(wt); await signInBoy(et);

    // The teacher gives this class a Davening open window that covers right now (like the built-in ET / WT ones).
    await signInAdult(t, teacherAccount, SITE);
    await t.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    const hasApi = () => t.evaluate(() => { const w: any = window; return !!(w.B3SiteSettings || (w.frames[0] && w.frames[0].B3SiteSettings)); });
    // The page's own sign-in can still be settling: retry for up to a minute while it says "sign-in required".
    const api = (fn: string, args: unknown[]) => t.evaluate(async ([f, a]) => {
      const w: any = window; const s = w.B3SiteSettings || (w.frames[0] && w.frames[0].B3SiteSettings);
      for (let i = 0; ; i++) {
        try { return await s[f as string](...(a as unknown[])); }
        catch (e: any) { if (i > 30 || !/sign-in required/.test(String(e && e.message))) throw e; await new Promise(r => setTimeout(r, 2000)); }
      }
    }, [fn, args] as const);
    await expect.poll(hasApi, { timeout: 60000 }).toBe(true);
    await expect.poll(() => t.evaluate(() => { const w: any = window; return [w, w.frames[0]].some(x => { try { return !!(x && x.firebase && x.firebase.auth().currentUser); } catch (e) { return false; } }); }), { timeout: 60000 }).toBe(true);
    const now = Date.now();
    await api('manageStudentLocks', [CLASS, { action: 'saveOpenSchedule', featureId: 'chayus-meter', rules: [{ days: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], start: hhmm(now - 15 * 60000), end: hhmm(now + 90 * 60000) }] }]);

    await wt.goto(`${SITE}/davening_student_app_wt/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await et.goto(`${SITE}/davening_student_app_et/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    const cover = (p: Page) => p.locator('#b3StudentLockCover');
    await wt.waitForTimeout(8000);
    await expect(cover(wt)).toBeHidden(); await expect(cover(et)).toBeHidden();
    await shot(wt, 'wt-open-inside-window-before-lock'); await shot(et, 'et-open-inside-window-before-lock');

    // (A) The teacher locks Davening through the real function.
    await api('manageStudentLocks', [CLASS, { action: 'setFeature', featureId: 'chayus-meter', locked: true }]);
    await expect(cover(wt)).toBeVisible({ timeout: 20000 });
    await et.waitForTimeout(12000);
    console.log('ET diag', JSON.stringify(await et.evaluate(() => { const L: any = (window as any).B3StudentLock; return { vis: document.visibilityState, st: L && L.state('chayus-meter'), fail: L && L.readFailed, cls: (window as any).B3CurrentClassId, url: location.href }; })));
    await expect(cover(et)).toBeVisible({ timeout: 20000 });
    await shot(wt, 'A-wt-locked-by-teacher-within-seconds'); await shot(et, 'A-et-locked-by-teacher-within-seconds');
    await api('manageStudentLocks', [CLASS, { action: 'setFeature', featureId: 'chayus-meter', locked: false }]);
    await expect(cover(wt)).toBeHidden({ timeout: 20000 }); await expect(cover(et)).toBeHidden({ timeout: 20000 });
    await shot(wt, 'A-wt-open-again-after-unlock');

    // (B) A hand lock with NO override in the record (only the page's own rule can enforce it).
    await rest('DELETE', `${locksPath}/overrides`);
    await rest('PUT', `${locksPath}/features/chayus-meter`, { locked: true, by: 'test', at: Date.now() });
    await expect(cover(wt)).toBeVisible({ timeout: 20000 }); await expect(cover(et)).toBeVisible({ timeout: 20000 });
    await shot(wt, 'B-wt-locked-with-no-override'); await shot(et, 'B-et-locked-with-no-override');
    // He cannot reopen it: a fresh load of the page is covered too.
    await wt.reload({ waitUntil: 'domcontentloaded' });
    await expect(cover(wt)).toBeVisible({ timeout: 30000 });
    await shot(wt, 'B-wt-reopen-still-locked');
    await rest('DELETE', `${locksPath}/features/chayus-meter`);
    await expect(cover(wt)).toBeHidden({ timeout: 30000 }); await expect(cover(et)).toBeHidden({ timeout: 20000 });
    await shot(wt, 'B-wt-open-after-unlock');
  } finally {
    await teacherCtx.close().catch(() => undefined); await boyCtx.close().catch(() => undefined); await boyCtx2.close().catch(() => undefined);
    if (!CI_CLASS) try { tempClass('delete', CLASS || 'TEST-DAVENING-LOCK'); } catch (_) { /* already gone */ }
  }
});
