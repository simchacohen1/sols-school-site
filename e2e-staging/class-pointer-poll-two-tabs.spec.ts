import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Live 22 Dec 2026 (B3 ET): a poll sent from the teacher's second Class Pointer tab (Student Screens) reached no boy and showed no error.
//   1. a poll from the Student Screens tab reaches both boys, their answers show there, and End poll closes it for them;
//   2. a poll from the teaching tab still works with the second tab open;
//   3. a new poll in one tab replaces the one still open in the other;
//   (boy 1 is on a closed page and boy 2's page is locked for the class: both can still answer)
//   4. the poll tab is closed while its poll is open: it closes for the boys.
// Run on GitHub (Staging browser tests) with 5 students or more: FTT_POLLTABS_* are filled in by the run.
const SITE = String(process.env.FTT_POLLTABS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_POLLTABS_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_POLLTABS_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_POLLTABS_BOYS, 'utf8')) as { classId: string; className?: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_POLLTABS_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_POLLTABS_SHOTS || path.join('staging-results', 'poll-tabs-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !teacher || boys.length < 2 || !CLASS, 'NOT VERIFIED: needs the preview, the staging credentials and 2 fresh boys in a temporary class.');
test.setTimeout(15 * 60 * 1000);
test.use({ actionTimeout: 60000 });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

// The staging sign-in function does not answer a preview address (see class-pointer-auto-open.spec.ts): relay only it.
async function relaySignIn(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/^https:\/\/us-central1-fun-torah-tools-staging\.cloudfunctions\.net\/funTorahStudentAuth/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
}
async function newPage(browser: Browser, size = { width: 1366, height: 768 }) {
  const ctx = await browser.newContext({ viewport: size }); contexts.push(ctx);
  const page = await ctx.newPage(); page.on('dialog', d => d.accept().catch(() => undefined));
  await relaySignIn(page); return page;
}
async function signInBoy(page: Page, boy: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 60000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  const bar = page.locator('#studentBar:not(.hidden)');
  const pick = FRESH?.className ? page.getByRole('button', { name: FRESH.className }) : bar;
  await pick.or(bar).first().waitFor({ timeout: 90000 });
  if (await pick.isVisible() && FRESH?.className) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 60000 });
}
const owns = (p: Page) => p.evaluate(() => { const w = window as any; return w.ClassPointerBridge?.started?.() === true && w.ClassPointerTeacherTabs?.isCompanion?.() === false; }).catch(() => false);
const companion = (p: Page) => p.evaluate(() => (window as any).ClassPointerTeacherTabs?.isCompanion?.() === true).catch(() => false);
const joined = (p: Page) => p.evaluate(() => new Set(Array.from((window as any).ClassPointerBridge?.presence?.().values() || []).filter((m: any) => m.connection?.open).map((m: any) => m.studentId)).size).catch(() => 0);
const pollBox = (p: Page) => p.locator('dialog.cp-poll');
const yes = (p: Page) => p.getByRole('button', { name: '👍 Yes', exact: true });
const no = (p: Page) => p.getByRole('button', { name: '👎 No', exact: true });
async function sendPoll(p: Page, question: string) {
  await p.bringToFront();
  await p.getByRole('button', { name: /Poll/ }).first().click();
  const again = pollBox(p).getByRole('button', { name: 'New poll', exact: true });
  if (await again.isVisible()) await again.click();
  await pollBox(p).getByLabel('Question (optional)').fill(question);
  await pollBox(p).getByLabel('Auto-close timer').selectOption('120');
  await pollBox(p).getByRole('button', { name: 'Send', exact: true }).click();
}

test('a poll works from either teacher tab', async ({ browser }) => {
  const teach = await newPage(browser);
  await teach.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await teach.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await teach.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  const classroom = `${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`;
  await teach.goto(classroom, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => owns(teach), { timeout: 180000 }).toBe(true);
  const kids: Page[] = [];
  for (const boy of boys) { const s = await newPage(browser, { width: 1280, height: 720 }); await signInBoy(s, boy); kids.push(s); }
  await expect.poll(() => joined(teach), { timeout: 300000, message: 'both boys join' }).toBe(2);
  const screens = await teach.context().newPage(); screens.on('dialog', d => d.accept().catch(() => undefined));
  await screens.goto(classroom + '&view=screens', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => companion(screens), { timeout: 60000 }).toBe(true);
  await expect.poll(() => joined(screens), { timeout: 60000 }).toBe(2);

  // Boy 1 opens an activity that is closed for the class; boy 2's page is dead to taps, as student-lock.js makes it under a class lock.
  await kids[0].goto(SITE + '/shorashim/index.html', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => kids[0].evaluate(() => (window as any).B3GameGate?.isLocked?.()), { timeout: 60000 }).toBe(true);
  await kids[1].evaluate(() => { document.body.inert = true; });
  await expect.poll(() => kids[0].evaluate(() => (window as any).ClassPointerLinkStatus?.kind), { timeout: 90000 }).toBe('ok');
  await expect.poll(() => joined(screens), { timeout: 60000 }).toBe(2);

  // 1. From the Student Screens tab.
  await sendPoll(screens, 'From Student Screens');
  for (const [i, s] of kids.entries()) { await expect(yes(s), 'boy ' + (i + 1) + ' gets the poll').toBeVisible({ timeout: 30000 }); await expect(pollBox(s)).toContainText('From Student Screens'); }
  await shot(kids[0], 'boy1-gets-the-poll-sent-from-student-screens');
  await yes(kids[0]).click(); await no(kids[1]).click();
  for (const s of kids) await expect(s.getByText(/✅ You picked: /)).toBeVisible({ timeout: 20000 });
  await expect(pollBox(screens)).toContainText(/2 of \d+ answered/, { timeout: 20000 });
  await shot(screens, 'student-screens-tab-shows-both-answers');
  await pollBox(screens).getByRole('button', { name: 'End poll', exact: true }).click();
  for (const s of kids) await expect(pollBox(s)).not.toBeVisible({ timeout: 10000 });
  await pollBox(screens).getByRole('button', { name: 'Close', exact: true }).click();

  // 2. From the teaching tab, with the second tab open.
  await sendPoll(teach, 'From the teaching tab');
  for (const s of kids) await expect(pollBox(s)).toContainText('From the teaching tab', { timeout: 30000 });
  await yes(kids[0]).click();
  await expect(pollBox(teach)).toContainText(/1 of \d+ answered/, { timeout: 20000 });
  await shot(teach, 'teaching-tab-poll-still-works');

  // 3. That one is still open: a new poll from Student Screens takes its place, and stays.
  await sendPoll(screens, 'The newer poll');
  for (const s of kids) await expect(pollBox(s)).toContainText('The newer poll', { timeout: 30000 });
  await expect(pollBox(teach)).not.toBeVisible();
  await no(kids[0]).click();
  await expect(pollBox(screens)).toContainText(/1 of \d+ answered/, { timeout: 20000 });
  await screens.waitForTimeout(6000);
  for (const s of kids) await expect(pollBox(s)).toContainText('The newer poll');
  await shot(kids[1], 'boy2-has-the-newer-poll');

  // 4. The tab with the open poll is closed.
  await screens.close({ runBeforeUnload: false });
  for (const s of kids) await expect(pollBox(s)).not.toBeVisible({ timeout: 15000 });
  expect(await owns(teach), 'the lesson goes on').toBe(true);
});
