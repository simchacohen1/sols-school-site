import { test, expect, type Page } from '@playwright/test';
import { credentials, teacherPage, studentPage, openPosuk, wholePosuk, recordPart, shooter, LAUNCH } from './posuk-smaller-common';
import { branchBuild } from './branch-build';

// Issue 1640: a finished part must never be lost. The page is loaded again, or the internet drops, right after a part is finished.
// Fictional boy and teacher, the run's own temporary class. Nothing is sent to the teacher here.
const SITE = (process.env.FTT_PARTSCUT_SITE || '').replace(/\/$/, '');
const CLASS = process.env.FTT_PARTSCUT_CLASS || '';
const take = shooter(process.env.FTT_PARTSCUT_SHOTS || '');
const shot = async (page: Page, name: string) => { await page.locator('#splitList').evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' })); await take(page, name); };
test.skip(!SITE || !CLASS || !credentials, 'NOT VERIFIED: FTT_PARTSCUT_SITE, FTT_PARTSCUT_CLASS and credentials are required');
test.use({ launchOptions: LAUNCH });
test.setTimeout(300000);
test.describe.configure({ mode: 'default' });

const UPLOADS = /firebasestorage\.googleapis\.com/;
const row = (page: Page, i: number) => page.locator(`.split-row[data-part="${i}"]`);
const tag = (page: Page, i: number) => row(page, i).locator('.status-tag');
async function finishPart(page: Page, i: number) {   // records it and does NOT wait until it is saved
  await row(page, i).locator('.seal-btn').click();
  await expect(row(page, i).locator('.seal-btn')).toHaveText('⏹️', { timeout: 15000 });
  await page.waitForTimeout(1600);
  await row(page, i).locator('.seal-btn').click();
  await expect(row(page, i)).toHaveClass(/recorded/, { timeout: 15000 });
}
async function start(page: Page, posuk: number) {
  await openPosuk(page, SITE, 23, posuk);
  await wholePosuk(page);
  await expect(page.locator('#smallOnBtn')).toBeVisible({ timeout: 60000 });
  await page.locator('#smallOnBtn').click();
}
// Leaves nothing behind (the test's own dialog handler says yes).
const throwAway = async (page: Page) => { await page.locator('#splitOffBtn').click(); await expect(page.locator('#combinedRecordBtn')).toBeVisible(); await page.waitForTimeout(1500); };
const stored = (page: Page, posuk: number) => page.evaluate(async key => {
  const w = window as any, id = await w.eval('studentId');
  const get = async (p: string) => (await w.firebase.database().ref('posukPractice/' + p + '/' + id).once('value')).val() || {};
  const tries = Object.values(((await w.firebase.database().ref('posukPractice/attempts/' + id + '/' + key).once('value')).val()) || {}) as any[];
  const open = tries.filter(a => a.partAudio && !a.combinedDiscarded && a.combinedSubmitted !== true);
  return { parts: open.flatMap(a => Object.keys(a.partAudio)).sort(), sent: Object.values(await get('submissions')).filter((s: any) => s.selectionKey === key).length };
}, 'ChayeiSarah_23_' + posuk);

test.beforeAll(async ({ browser: real }) => { const browser = await branchBuild(real, SITE); const p = await teacherPage(browser, SITE, CLASS); await p.context().close(); });

test('no internet when a part is finished, then the page loads again: every finished part is back and gets saved', async ({ browser: real }) => {
  const browser = await branchBuild(real, SITE);   // no free preview place: this branch's own pages, only in this browser
  const page = await studentPage(browser, SITE, CLASS);
  await start(page, 10);
  page.on('dialog', d => d.accept().catch(() => undefined));
  const before = await stored(page, 10);
  await recordPart(page, 0);
  await page.route(UPLOADS, r => r.request().method() === 'GET' ? r.continue() : r.abort());
  await finishPart(page, 1); await finishPart(page, 2);
  await shot(page, '1-two-parts-finished-without-internet');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(row(page, 0)).toHaveClass(/recorded/, { timeout: 60000 });
  await expect(row(page, 1), 'part 2 was finished before the page loaded again').toHaveClass(/recorded/, { timeout: 15000 });
  await expect(row(page, 2)).toHaveClass(/recorded/);
  await shot(page, '2-after-the-refresh-still-no-internet-all-three-are-back');
  await page.unroute(UPLOADS);
  for (const i of [0, 1, 2]) await expect(tag(page, i)).toContainText(/and saved/, { timeout: 90000 });   // by itself, no tap
  await shot(page, '3-internet-is-back-saved-by-itself');
  const after = await stored(page, 10);
  expect(after.parts).toEqual(['1', '2', '3']);
  expect(after.sent, 'nothing was sent to the teacher').toBe(before.sent);
  // He opens it again later: still there, and each part once.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('.split-row.recorded')).toHaveCount(3, { timeout: 60000 });
  await throwAway(page);
  await page.context().close();
});

test('the page loads again at once after a part, and he moves to another posuk at once after a part: both are back', async ({ browser: real }) => {
  const browser = await branchBuild(real, SITE);   // no free preview place: this branch's own pages, only in this browser
  const page = await studentPage(browser, SITE, CLASS);
  await start(page, 11);
  page.on('dialog', d => d.accept().catch(() => undefined));
  await finishPart(page, 0);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(row(page, 0), 'loaded again right after the part').toHaveClass(/recorded/, { timeout: 60000 });
  await finishPart(page, 1);
  await openPosuk(page, SITE, 23, 13);
  await openPosuk(page, SITE, 23, 11);
  await expect(row(page, 1), 'left right after the part').toHaveClass(/recorded/, { timeout: 60000 });
  await expect(tag(page, 1)).toContainText(/and saved/, { timeout: 60000 });
  await throwAway(page);
  await page.context().close();
});

test('the first save is refused once: that part and the next ones are still saved', async ({ browser: real }) => {
  const browser = await branchBuild(real, SITE);   // no free preview place: this branch's own pages, only in this browser
  const page = await studentPage(browser, SITE, CLASS);
  await start(page, 13);
  page.on('dialog', d => d.accept().catch(() => undefined));
  await page.evaluate(() => {
    const p = (window as any).firebase.database.Reference.prototype, set = p.set; let once = true;
    p.set = function (...a: any[]) { if (once && /posukPractice\/attempts\//.test(String(this))) { once = false; return Promise.reject(new Error('test: refused once')); } return set.apply(this, a); };
  });
  await finishPart(page, 0); await finishPart(page, 1);
  await expect(tag(page, 1)).toContainText(/and saved/, { timeout: 30000 });
  await expect(tag(page, 0)).toContainText(/and saved/, { timeout: 60000 });
  await shot(page, '4-a-refused-save-is-tried-again');
  await throwAway(page);
  await page.context().close();
});
