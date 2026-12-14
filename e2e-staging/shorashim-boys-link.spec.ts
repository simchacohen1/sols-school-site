import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Owner, 2026-12-14: the boys' Shorashim button opens the NEW page (shorashim/revamp/index.html), behind the usual open/close
// gate and with no separate switch; the OLD page is for teachers only (a boy who reaches it is sent to the new page).
// Fictional staging accounts and this run's OWN temporary class. Set FTT_SHORASHIM_LINK_PREVIEW to the preview address.
const SITE = String(process.env.FTT_SHORASHIM_LINK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_LINK_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_LINK_SHOTS || path.join('staging-results', 'shorashim-boys-link-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || alef.length < 1 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_SHORASHIM_LINK_PREVIEW and the fictional staging credentials');
const STUDENTS = ['test_student_alef'];
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

async function signInBoy(p: Page, acct: { name: string; passcode: string }, cls: string) {
  await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await p.locator('#studentNameInput').fill(acct.name);
  await p.locator('#classPinInput').fill(acct.passcode);
  await p.locator('#studentSignInBtn').click();
  const pick = p.getByRole('button', { name: 'Temp Test ' + cls.slice(5) });
  await pick.or(p.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

/* The new page has loaded for this boy: the first word check or his home, never the "blocked" screen. */
async function expectNewPageOpen(p: Page, what: string) {
  await expect(p).toHaveURL(/\/shorashim\/revamp\/index\.html/, { timeout: 45000 });
  await expect(p.locator('#v-pintro:not(.hidden), #v-home:not(.hidden)').first()).toBeVisible({ timeout: 60000 });
  await expect(p.locator('#v-blocked'), what + ': the boy must not be blocked').toBeHidden();
  await expect(p.locator('#b3GateTitle'), what + ': the class gate is open').toHaveCount(0);
}

/* The temporary class starts without Shorashim switched on for its teacher (toolGrants): switch it on, as the owner, like a real class that uses it. */
async function grantShorashim(ownerCtx: any, CLASS: string) {
  const o = await ownerCtx.newPage();
  await signInAdult(o, ownerAccount, SITE);
  await o.goto(SITE + '/', { waitUntil: 'load' });
  await o.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
  await o.waitForTimeout(1500);
  await o.evaluate(async (cls: string) => {
    await (window as any).firebase.database().ref(`b3Games/workspaces/b3-2026/classes/${cls}/toolGrants/shorashim`).set(true);
  }, CLASS);
  await o.close();
}

async function wipeNode(ownerCtx: any, CLASS: string) {
  try {
    const o = await ownerCtx.newPage();
    await signInAdult(o, ownerAccount, SITE);
    await o.goto(SITE + '/', { waitUntil: 'load' });
    await o.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
    await o.waitForTimeout(1500);
    await o.evaluate(async ([cls, ids]: any) => {
      const db = (window as any).firebase.database();
      for (const id of ids) await db.ref(`shorashimPath/b3-2026/${cls}/students/${id}`).remove().catch(() => undefined);
      await db.ref(`shorashimPath/b3-2026/${cls}/settings`).remove().catch(() => undefined);
    }, [CLASS, STUDENTS]);
    await o.close();
  } catch (e) { console.warn('cleanup of shorashimPath data failed', e); }
}

test('boys open the new Shorashim from every link; the old page stays for teachers only', async ({ browser }) => {
  test.setTimeout(5 * 60 * 1000);
  try { tempClass('delete', 'TEST-SHORASHIM-LINK'); } catch (_) { /* nothing left over */ }
  const CLASS = tempClass('create', '--name', 'shorashim-link', ...STUDENTS.flatMap(s => ['--student', s]), '--teacher', teacherAccount.uid);
  const view = { width: 1366, height: 768 };
  const sCtx = await browser.newContext({ viewport: view });
  const tCtx = await browser.newContext({ viewport: view });
  const ownerCtx = await browser.newContext({ viewport: view });
  try {
    const s = await sCtx.newPage(), t = await tCtx.newPage();
    for (const p of [s, t]) p.on('dialog', d => d.accept().catch(() => undefined));
    await signInBoy(s, alef[0], CLASS);

    // 1. The boy's home: the Shorashim button points to the new page, and pressing it opens the new page
    const tile = s.locator('#islandMap a.game-card[data-game-id="shorashim"]').first();
    await expect(tile).toBeVisible({ timeout: 45000 });
    expect(await tile.getAttribute('href')).toMatch(/shorashim\/revamp\/index\.html/);
    await expect(s.locator('a[data-game-id="shorashim"][href$="shorashim/index.html"]')).toHaveCount(0);
    await shot(s, 'boy-home-shorashim-button');
    const popup = s.context().waitForEvent('page', { timeout: 8000 }).catch(() => null);
    await tile.click();
    const opened = (await popup) || s;
    await expectNewPageOpen(opened, 'home button');
    await shot(opened, 'boy-home-button-opens-new-shorashim');
    if (opened !== s) await opened.close();

    // 2. An old link or bookmark to the old page: the boy is sent to the new page, with the class kept
    await s.goto(`${SITE}/shorashim/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(s).toHaveURL(new RegExp(`/shorashim/revamp/index\\.html\\?class=${CLASS}$`), { timeout: 45000 });
    await expectNewPageOpen(s, 'old link');
    await shot(s, 'boy-old-link-sent-to-new-shorashim');

    // 3. A teacher opening the old page keeps it (Teacher Preview)
    await grantShorashim(ownerCtx, CLASS);
    await signInAdult(t, teacherAccount, SITE);
    await t.goto(`${SITE}/shorashim/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#signedInStudentName')).toHaveText('Teacher Preview', { timeout: 60000 });
    await expect(t).toHaveURL(/\/shorashim\/index\.html\?class=/);
    await expect(t.locator('#b3GateTitle:visible'), 'the teacher sees the old page itself, not a closed screen').toHaveCount(0);
    await expect(t.locator('#studentView')).toBeVisible();
    await shot(t, 'teacher-still-has-old-shorashim');

    // 4. Teacher Home: the Shorashim tile opens the NEW teacher page, which has no separate on/off switch
    await t.goto(`${SITE}/teacher-home.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    // Teacher Home may first ask "Which class?" (it remembers the teacher's pick): choose this run's class
    const pickOpen = t.getByRole('button', { name: 'Open this class' });
    await pickOpen.or(t.locator('a.th-tile[data-tool="shorashim"]:visible')).first().waitFor({ timeout: 60000 });
    if (await pickOpen.isVisible()) {
      await t.getByLabel('Choose a class', { exact: true }).selectOption(CLASS, { timeout: 15000 });
      await pickOpen.click({ timeout: 15000 });
    }
    const ttile = t.locator(`a.th-tile[data-tool="shorashim"]`).first();
    await expect(ttile).toBeVisible({ timeout: 60000 });
    await expect(pickOpen).toBeHidden({ timeout: 15000 });
    expect(await ttile.getAttribute('href')).toMatch(/shorashim\/revamp\/teacher\.html/);
    await shot(t, 'teacher-home-shorashim-tile');
    const tpop = t.context().waitForEvent('page', { timeout: 8000 }).catch(() => null);
    await ttile.click({ timeout: 20000 });
    const tp = (await tpop) || t;
    await expect(tp).toHaveURL(/\/shorashim\/revamp\/teacher\.html/, { timeout: 45000 });
    if (tp !== t) { await tp.close(); }
    await t.goto(`${SITE}/shorashim/revamp/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#t-body')).toBeVisible({ timeout: 60000 });
    await expect(t.locator('#className')).toContainText('SHORASHIM-LINK');
    await expect(t.locator('#enabled')).toHaveCount(0);
    await expect(t.locator('#gateNote')).toBeVisible();
    await shot(t, 'teacher-new-page-no-switch');

    // 5. The old teacher page still opens by its address
    await t.goto(`${SITE}/shorashim/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t).toHaveURL(/\/shorashim\/teacher\.html/);
    await expect(t.locator('#teacherApp')).toBeVisible({ timeout: 60000 });
    await expect(t.locator('.topbar h1')).toContainText('SHORASHIM-LINK', { timeout: 60000 });
    await expect(t.locator('#teacherGate')).toBeHidden();
    await shot(t, 'teacher-old-teacher-page-by-address');
  } finally {
    await wipeNode(ownerCtx, CLASS);
    try { tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); }
    await Promise.all([sCtx, tCtx, ownerCtx].map(c => c.close().catch(() => undefined)));
  }
});
