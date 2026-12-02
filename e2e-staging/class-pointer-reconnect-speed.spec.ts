import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// How fast a boy gets back into his teacher's lesson after his connection drops.
// A short drop (a few seconds) and a long one (40 seconds) must both be back within a few seconds of the internet returning.
// Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only.
//   FTT_RECONNECT_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_RECONNECT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_RECONNECT_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_RECONNECT_SHOTS || path.join('staging-results', 'reconnect-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const CLASS = 'TEST-ALEF';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === CLASS);
const studentAccounts = credentials?.studentAccounts.filter(a => a.classId === CLASS && (a.name === 'Test Student A1' || a.name === 'Test Student A2')) || [];
test.skip(!SITE || !teacherAccount || studentAccounts.length < 2, 'Needs FTT_RECONNECT_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(420000);
const BACK_WITHIN_MS = Number(process.env.FTT_RECONNECT_LIMIT_MS || 15000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 850 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}

async function openTeacherClassroom(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => {
    await (window as any).firebase.auth().signInWithEmailAndPassword(email, password);
  }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await page.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const whiteboard = page.locator('.cp-source-tile[data-source="openWhiteboard"]');
  await expect(whiteboard).toBeVisible({ timeout: 60000 });
  await whiteboard.click();
  await page.waitForTimeout(3000);
}

async function signInStudent(page: Page, account: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(account.name);
  await page.locator('#classPinInput').fill(account.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Test Class Alef' });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

// The page exposes a read-only view of the connection (window.ClassPointerConn). "Back" means: connected, admitted by the teacher,
// and the teacher's page ANSWERED him after the internet returned (a pong newer than that moment).
const state = (page: Page) => page.evaluate(() => (window as any).ClassPointerConn?.state() || null);

async function dropAndReturn(boy: Page, teacher: Page, offlineMs: number, label: string) {
  const lines: string[] = [];
  const t0 = Date.now();
  let last = '';
  const sample = async (phase: string) => {
    const s = await state(boy).catch(() => null);
    const sig = s ? `${s.conn} admitted=${s.admitted} open=${s.open} failures=${s.failures} retryWaiting=${s.retryWaiting} delay=${s.delayMs}` : 'no state';
    if (sig !== last) { lines.push(`+${((Date.now() - t0) / 1000).toFixed(1)}s ${phase}: ${sig}`); last = sig; }
    return s;
  };
  await boy.context().setOffline(true);
  // A real outage ends his direct connection to the teacher (the browser's offline mode alone does not), so end it here too.
  await boy.evaluate(() => (window as any).ClassPointerConn?.simulateDrop());
  const offlineEnd = Date.now() + offlineMs;
  while (Date.now() < offlineEnd) { await sample('offline'); await boy.waitForTimeout(500); }
  const back = Date.now();
  await boy.context().setOffline(false);
  let took = -1;
  while (Date.now() - back < 150000) {
    const s = await sample('online');
    if (s && s.admitted && s.open && s.conn === 'ok' && s.lastPongAt > back) { took = Date.now() - back; break; }
    await boy.waitForTimeout(500);
  }
  console.log(`RECONNECT ${label}: offline ${offlineMs} ms, back in the lesson ${took < 0 ? 'NEVER (150 s)' : took + ' ms'} after the internet returned\nTIMELINE ${label}\n${lines.join('\n')}`);
  await shot(boy, label + '-after');
  if (took < 0) throw new Error('Never got back into the lesson within 150 seconds.');
  // The teacher sees him once, not twice.
  await shot(teacher, label + '-teacher-roster');
  return took;
}

test('a boy who drops for a few seconds is back in the lesson within seconds', async ({ browser }) => {
  const teacher = await newPage(browser);
  const boy = await newPage(browser);
  await openTeacherClassroom(teacher);
  await signInStudent(boy, studentAccounts[0]);
  await boy.waitForFunction(() => (window as any).ClassPointerConn?.state().admitted === true, null, { timeout: 120000 });
  await shot(boy, 'short-before-drop-connected');
  const took = await dropAndReturn(boy, teacher, 6000, 'short-drop');
  expect(took).toBeLessThan(BACK_WITHIN_MS);
});

for (const [seconds, who] of [[40, 1], [100, 0]] as const) {
  test(`a boy who drops for ${seconds} seconds is back in the lesson within seconds of the internet returning`, async ({ browser }) => {
    const teacher = await newPage(browser);
    const boy = await newPage(browser);
    await openTeacherClassroom(teacher);
    await signInStudent(boy, studentAccounts[who]);
    await boy.waitForFunction(() => (window as any).ClassPointerConn?.state().admitted === true, null, { timeout: 120000 });
    const took = await dropAndReturn(boy, teacher, seconds * 1000, `drop-${seconds}s`);
    expect(took).toBeLessThan(BACK_WITHIN_MS);
  });
}
