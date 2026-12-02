import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// A teacher who starts writing the instant a whiteboard opens must not lose that first line.
// Nothing here waits for the board to "settle": the pen goes down as soon as the board is on screen, with no retries,
// and the stroke must be kept (and stay) on the board.
// Runs on a preview channel of fun-torah-tools-staging with the teacher.alef account, in the session's OWN temporary class.
//   FTT_WB_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_WB_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WB_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_WB_SHOTS || path.join('staging-results', 'early-stroke-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string; uid?: string } | undefined);
test.skip(!SITE || !teacherAccount?.uid, 'Needs FTT_WB_PREVIEW and the fictional staging credentials file.');
test.setTimeout(240000);

let CLASS = '';
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'early-stroke', '--teacher', teacherAccount!.uid!).split(/\s+/).pop()!; });
test.afterAll(() => { if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } } });

const marks = (page: Page) => page.evaluate(() => (window as any).ClassPointerBridge.highlights().length);

async function openTeacherClassroom(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await page.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
}

// One stroke, started as soon as the board is on screen. `slowly` keeps the pen down across the first second.
async function strokeNow(page: Page, slowly: boolean) {
  const box = (await page.locator('#stage').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5);
  await page.mouse.down();
  for (let i = 1; i <= 14; i++) {
    await page.mouse.move(box.x + box.width * (0.3 + i * 0.03), box.y + box.height * 0.5 + (i % 3) * 8);
    if (slowly) await page.waitForTimeout(90);
  }
  await page.mouse.up();
}

for (const slowly of [false, true]) {
  test(`drawing the instant a whiteboard opens keeps the first line (${slowly ? 'slow, pen held through the first second' : 'quick'})`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const page = await ctx.newPage();
    try {
      await openTeacherClassroom(page);
      for (let round = 1; round <= 3; round++) {
        await page.locator('[data-source="openWhiteboard"]').click();
        await expect(page.locator('#cpBoardShare')).toBeVisible({ timeout: 30000 });
        await page.locator('#fttAnnotate button[data-tool="pen"]').click();
        await strokeNow(page, slowly); // no waiting, no retry
        await expect.poll(() => marks(page), { timeout: 10000, message: `round ${round}: the first stroke must be kept` }).toBe(1);
        // ...and it must still be there after the board has had time to settle (the old code reshaped the board ~1 second after opening).
        await page.waitForTimeout(2500);
        expect(await marks(page), `round ${round}: the stroke must survive the board settling`).toBe(1);
        if (round === 3) await page.screenshot({ path: path.join(SHOTS, (slowly ? 'slow' : 'quick') + '-first-stroke-kept.png') });
        await page.locator('#cpStopBtn').click();
        await expect(page.locator('#cpSourcePicker')).toBeVisible({ timeout: 30000 });
      }
    } finally { await ctx.close().catch(() => undefined); }
  });
}
