import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// The teacher's shared lesson covers a boy's page. The boy must never be stuck behind it: "Make it small" is always
// there, and once it is small the page underneath (Prize Store Cancel, poll buttons) is clickable.
// Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only.
//   FTT_OVERLAY_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_OVERLAY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_OVERLAY_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_OVERLAY_SHOTS || path.join('staging-results', 'lesson-overlay-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const CLASS = 'TEST-ALEF';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === CLASS);
const boy = credentials?.studentAccounts.find(s => s.classId === CLASS && s.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount || !boy, 'NOT VERIFIED: set FTT_OVERLAY_PREVIEW and the fictional staging credentials file.');
test.setTimeout(420000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

async function newPage(browser: Browser, contexts: BrowserContext[], viewport = { width: 1200, height: 850 }) {
  const ctx = await browser.newContext({ viewport });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signIn(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Test Class Alef', exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
// True when the element at the centre of this button is the button itself (nothing covers it).
const reachable = (page: Page, selector: string) => page.evaluate(sel => {
  const el = document.querySelector(sel) as HTMLElement | null; if (!el) return false;
  el.scrollIntoView({ block: 'center' });
  const r = el.getBoundingClientRect();
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return !!top && (top === el || el.contains(top));
}, selector);
const balanceOf = async (page: Page) => Number(await page.locator('.prize-points-pill b').first().innerText());

test('a shared lesson never blocks the Prize Store Cancel button or a poll answer: Make it small, then click through', async ({ browser }) => {
  const contexts: BrowserContext[] = [];
  try {
    const teacher = await newPage(browser, contexts, { width: 1400, height: 900 });
    await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
    await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
    await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
    await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(teacher.getByRole('button', { name: 'Whiteboard', exact: true })).toBeVisible({ timeout: 60000 });
    await expect.poll(() => teacher.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

    const s = await newPage(browser, contexts);
    await signIn(s);
    await s.goto(SITE + '/student-rewards/student.html', { waitUntil: 'domcontentloaded' });
    await s.waitForFunction(() => (window as any).ClassPointerLinkStatus?.kind === 'ok', null, { timeout: 90000 });
    await s.locator('#studentNav').getByText('Rewards').first().click({ timeout: 60000 });
    const buy = s.locator('[data-redeem="pz-pencil"]');
    await expect(buy).toBeVisible({ timeout: 60000 });
    const before = await balanceOf(s);
    expect(before, 'the fictional boy needs at least 10 points on staging').toBeGreaterThanOrEqual(10);
    const pendingBefore = await s.locator('.cancel-request[data-cancel-request]').count();
    await buy.click();
    await expect(s.locator('.cancel-request[data-cancel-request]')).toHaveCount(pendingBefore + 1, { timeout: 60000 });
    await shot(s, 'boy-prize-bought-before-teacher-shares');

    // The teacher shares a lesson: it covers the boy's page.
    await teacher.getByRole('button', { name: 'Whiteboard', exact: true }).click();
    // A whiteboard opens privately (since 1 Dec 2026): show it to the boys.
    await expect(teacher.locator('[data-action="quick-stop"]')).toContainText('Show to students', { timeout: 30000 });
    await teacher.locator('[data-action="quick-stop"]').click();
    const overlay = s.locator('#fttTeacherLessonOverlay');
    await expect(overlay).toBeVisible({ timeout: 60000 });
    await shot(s, 'boy-lesson-covers-page-with-make-it-small-button');
    const cancelSel = '.cancel-request[data-cancel-request]';
    expect(await reachable(s, cancelSel), 'the big lesson covers Cancel (the bug)').toBe(false);

    // The clear minimize is always there while the teacher is sharing.
    const small = s.locator('#fttShrinkTeacherShare');
    await expect(small).toBeVisible();
    await expect(small).toHaveText('Make it small');
    await small.click();
    await expect(small).toHaveText('Make it big');
    await shot(s, 'boy-lesson-small-in-corner-page-uncovered');
    await expect.poll(() => reachable(s, cancelSel)).toBe(true);
    await s.locator(cancelSel).first().click();
    await s.getByRole('button', { name: 'Yes, cancel it' }).click();
    await expect(s.getByText(/Request canceled/i).first()).toBeVisible({ timeout: 30000 });
    await expect(s.locator(cancelSel)).toHaveCount(pendingBefore, { timeout: 30000 });
    await expect.poll(() => balanceOf(s), { timeout: 30000 }).toBe(before);
    await shot(s, 'boy-cancel-worked-under-the-small-lesson');

    // The teacher sends a poll while the lesson is still shared: the boy can answer it (small and big).
    await teacher.getByRole('button', { name: /Poll/ }).click();
    await teacher.getByLabel('Auto-close timer').selectOption('120');
    await teacher.getByRole('button', { name: 'Send', exact: true }).click();
    const yes = s.getByRole('button', { name: '👍 Yes', exact: true });
    await expect(yes).toBeVisible({ timeout: 30000 });
    await shot(s, 'boy-poll-showing-with-small-lesson');
    await yes.click();
    await expect(s.getByText('✅ You picked: 👍 Yes', { exact: true })).toBeVisible({ timeout: 20000 });
    await shot(s, 'boy-poll-answered-under-lesson');

    // Make it big again: it comes back, and can be made small again.
    await small.click();
    await expect(small).toHaveText('Make it small');
    await shot(s, 'boy-lesson-big-again');
    await small.click();
    await expect.poll(() => reachable(s, cancelSel) || s.locator(cancelSel).count().then(c => c === 0)).toBeTruthy();
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined);
  }
});
