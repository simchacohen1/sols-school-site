import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { menuAction, openUpload } from './class-activities-ui';

// A boy who is inside Class Activities (the list, or an open activity) still has "Share My Screen":
// the small pill is there on both pages, covers nothing, and sharing starts from it.
// (Lock/unlock of the class is not covered here: on a temporary staging class the OPEN button left 'PARTLY LOCKED'.)
// Runs on a staging preview channel with fictional accounts and the session's OWN temporary class only:
//   node scripts/staging-test-class.mjs create --name share-in-activity --student test_student_alef --teacher <teacher.alef uid>
//   FTT_ACTSHARE_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app  FTT_ACTSHARE_CLASS=TEST-SHARE-IN-ACTIVITY
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_ACTSHARE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ACTSHARE_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_ACTSHARE_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_ACTSHARE_SHOTS || path.join('staging-results', 'class-activities-share-screen-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const FIXTURE = path.join(__dirname, 'fixtures', 'class-activity-sample.html');
test.skip(!SITE || !CLASS || !boy || !teacherAccount, 'NOT VERIFIED: set FTT_ACTSHARE_PREVIEW, FTT_ACTSHARE_CLASS and the fictional staging credentials to run this');
test.setTimeout(5 * 60 * 1000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

// A picture that changes by itself stands in for the screen the browser would ask the boy to choose.
const FAKE_SCREEN = () => {
  Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
    configurable: true,
    value: async () => {
      const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
      const ctx = canvas.getContext('2d')!; let f = 0;
      setInterval(() => { ctx.fillStyle = f++ % 2 ? '#16a34a' : '#1d4ed8'; ctx.fillRect(0, 0, 640, 360); }, 250);
      return canvas.captureStream(8);
    },
  });
};
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser, viewport = { width: 1200, height: 800 }, fake = false) {
  const ctx = await browser.newContext({ viewport });
  contexts.push(ctx);
  if (fake) await ctx.addInitScript(FAKE_SCREEN);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signInBoy(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: CLASS_LABEL });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async b => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, body);

// The pill is on screen, and covers no button, link, field or the activity frame.
async function expectPill(page: Page, label: string) {
  const pill = page.locator('#fttActivityScreenShare');
  await expect(pill.locator('button', { hasText: /Share My Screen/ }).first(), label + ': Share My Screen is available').toBeVisible({ timeout: 60000 });
  await page.waitForTimeout(500);
  const result = await page.evaluate(() => {
    const p = document.getElementById('fttActivityScreenShare') as HTMLElement;
    const r = p.getBoundingClientRect();
    const covered: string[] = [];
    for (const el of Array.from(document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], iframe, .card'))) {
      if (p.contains(el)) continue;
      const b = (el as HTMLElement).getBoundingClientRect(), cs = getComputedStyle(el as HTMLElement);
      if (b.width < 4 || b.height < 4 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      if (b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom) covered.push((el.textContent || el.tagName).trim().slice(0, 30) || el.tagName);
    }
    return { w: Math.round(r.width), h: Math.round(r.height), inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, covered };
  });
  console.log(label, JSON.stringify(result));
  expect(result.inside, label + ': pill is inside the window').toBe(true);
  expect(result.h, label + ': pill is small').toBeLessThan(60);
  expect(result.covered, label + ': pill covers nothing').toEqual([]);
}

test('Share My Screen stays available in Class Activities (list and open activity)', async ({ browser }) => {
  const teacher = await newPage(browser, { width: 1400, height: 900 });
  const student = await newPage(browser, undefined, true);
  let activityId = '';
  try {
    await signInAdult(teacher, teacherAccount!, SITE);
    // Teacher uploads one activity for the class (shown to students).
    await teacher.goto(SITE + '/class-activities/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
    await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 });
    const mine = await call(teacher, { action: 'mine' });
    for (const a of mine.data.activities || []) if (a.name === 'Share test activity') await call(teacher, { action: 'delete', id: a.id });
    await teacher.goto(SITE + '/class-activities/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
    await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 });
    await openUpload(teacher);
    await teacher.locator('#title').fill('Share test activity');
    await teacher.locator('#file').setInputFiles(FIXTURE);
    await teacher.locator('#classes label', { hasText: CLASS_LABEL }).locator('input').check();
    await teacher.locator('#upload').click();
    await expect(teacher.locator('#uploadErr')).toContainText('Uploaded', { timeout: 45000 });
    const row = teacher.locator('#list .row', { hasText: 'Share test activity' });
    await expect(row).toContainText('Shown');
    activityId = (await row.getAttribute('data-id')) || '';

    // Teacher opens the class and turns Student Screens on, so the boy is allowed to share.
    await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(teacher.getByRole('button', { name: /Poll/ })).toBeVisible({ timeout: 60000 });
    await expect.poll(() => teacher.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);
    await teacher.getByRole('button', { name: /^Student Screens/ }).click();

    await signInBoy(student);
    await student.goto(SITE + '/class-activities/index.html', { waitUntil: 'domcontentloaded' });
    await expect(student.locator('#cards .card')).toHaveCount(1, { timeout: 45000 });
    await student.waitForFunction(() => (window as any).ClassPointerLinkStatus?.kind === 'ok', null, { timeout: 90000 });
    // The teacher allows student screen sharing for the lesson (what Student Screens does), set explicitly so the run never depends on timing.
    await teacher.evaluate(() => (window as any).ClassPointerDashboard.setStudentScreenSharing(true));
    await expectPill(student, 'Class Activities list');
    await shot(student, 'boy-activity-list-share-button-there');

    // He opens the activity: the button is still there and the page keeps room for it.
    await student.locator('#cards .card').first().click();
    await expect(student.locator('iframe')).toBeVisible({ timeout: 45000 });
    await expect(student.frameLocator('iframe').locator('#title')).toHaveText('Sample activity is running', { timeout: 45000 });
    await expectPill(student, 'open activity');
    await expect(student.locator('#fttShareRoom')).toBeVisible();
    await shot(student, 'boy-inside-open-activity-share-button-there');

    // He leaves and comes back to the activity (a fresh page load): the button is still there.
    await student.goto(SITE + '/class-activities/view.html?id=' + activityId, { waitUntil: 'domcontentloaded' });
    await expect(student.locator('iframe')).toBeVisible({ timeout: 45000 });
    await expectPill(student, 'reopened activity');
    await shot(student, 'boy-reopened-activity-share-button-there');

    // Sharing really starts from the pill inside the activity.
    const popup = student.context().waitForEvent('page', { timeout: 15000 }).catch(() => null);
    await student.locator('#fttActivityScreenShare button', { hasText: /Share My Screen/ }).first().click();
    const opened = await popup; if (opened) await opened.waitForLoadState('domcontentloaded');
    await expect(student.locator('#fttActivityScreenShare button').first()).toContainText('Sharing · Stop', { timeout: 60000 });
    await shot(student, 'boy-sharing-from-inside-activity');
    await shot(teacher, 'teacher-view-while-boy-shares');
    await student.locator('#fttActivityScreenShare button').first().click();
    await expect(student.locator('#fttActivityScreenShare button', { hasText: /Share My Screen/ }).first()).toBeVisible({ timeout: 30000 });
  } finally {
    try { if (activityId) await call(teacher, { action: 'delete', id: activityId }); } catch { /* the class is deleted afterwards */ }
    for (const c of contexts) await c.close().catch(() => undefined);
  }
});
