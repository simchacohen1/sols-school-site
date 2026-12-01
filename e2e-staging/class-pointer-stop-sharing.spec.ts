import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Class Pointer: the slim bottom row (◀ page box ▶, zoom, Send to students, red Stop sharing, ⋯ menu), the top-bar
// "Stop students sharing" button and the ✕ on each student's tile.
// Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only. Nothing here touches
// real students or the live site.
//   FTT_STOP_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_STOP_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_STOP_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_STOP_SHOTS || path.join('staging-results', 'stop-sharing-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const CLASS = 'TEST-ALEF';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === CLASS);
const studentAccounts = credentials?.studentAccounts.filter(a => a.classId === CLASS && (a.name === 'Test Student A1' || a.name === 'Test Student A2')) || [];
test.skip(!SITE || !teacherAccount || studentAccounts.length < 2, 'Needs FTT_STOP_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(300000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

// A picture that changes by itself stands in for the screen the browser would ask the boy to choose.
const FAKE_SCREEN = () => {
  Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
    configurable: true,
    value: async () => {
      const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
      const ctx = canvas.getContext('2d')!; let f = 0;
      const paint = () => { ctx.fillStyle = f++ % 2 ? '#16a34a' : '#1d4ed8'; ctx.fillRect(0, 0, 640, 360); ctx.fillStyle = '#fff'; ctx.font = '40px sans-serif'; ctx.fillText('Student screen', 160, 190); };
      paint(); setInterval(paint, 250);
      return canvas.captureStream(8);
    },
  });
};

async function newPage(browser: Browser, width = 1400, height = 900, fakeScreen = false) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  if (fakeScreen) await ctx.addInitScript(FAKE_SCREEN);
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
  await expect(page.getByRole('button', { name: /^Whiteboard/ })).toBeVisible({ timeout: 60000 });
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

const bar = (page: Page, id: string) => page.locator(`[data-action="${id}"]`);

test('bottom row: one slim row with a page number box, zoom, Send, red Stop sharing and the ⋯ menu', async ({ browser }) => {
  const teacher = await newPage(browser);
  await openTeacherClassroom(teacher);
  await shot(teacher, 'teacher-nothing-shared-yet');
  await expect(bar(teacher, 'quick-stop')).toHaveCount(0); // nothing is shared: no Stop button to hunt for

  await teacher.getByRole('button', { name: /^Whiteboard/ }).click();
  await expect(bar(teacher, 'quick-stop')).toBeVisible({ timeout: 30000 });
  await expect(bar(teacher, 'quick-stop')).toContainText('Stop sharing');
  await expect(bar(teacher, 'page-prev')).toBeVisible();
  await expect(bar(teacher, 'page-next')).toBeVisible();
  await expect(teacher.locator('.fa-pagebox input')).toHaveValue('1');
  await expect(teacher.locator('.fa-pagebox .fa-pagetotal')).toHaveText('/ 1');
  await expect(bar(teacher, 'zoom-out')).toBeVisible();
  await expect(bar(teacher, 'zoom-fit')).toBeVisible();
  await expect(bar(teacher, 'zoom-in')).toBeVisible();
  await expect(bar(teacher, 'quick-send')).toBeVisible();
  await expect(bar(teacher, 'quick-more')).toBeVisible();
  // The old row of page buttons, and the buttons that moved into ⋯, are gone from the bar.
  for (const id of ['quick-save', 'quick-files', 'quick-templates', 'quick-clear']) await expect(bar(teacher, id)).toHaveCount(0);
  // One row: every bar button sits at the same height.
  const tops = await teacher.locator('.fa-actions > *').evaluateAll(nodes => nodes.map(n => Math.round((n as HTMLElement).getBoundingClientRect().top)));
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(30);
  await shot(teacher, 'teacher-whiteboard-slim-bottom-row');

  // ⋯ holds Save, My files, Templates and Clear (a whiteboard has no two-page layout).
  await bar(teacher, 'quick-more').click();
  for (const label of ['Save', 'My files', 'Templates', 'Add page', 'Clear whiteboard']) await expect(teacher.locator('#fttAnnotate').getByText(label, { exact: true }).first()).toBeVisible();
  await shot(teacher, 'teacher-more-menu-open');

  // Add a second page, then type a number in the box to jump.
  await teacher.locator('#fttAnnotate').getByText('Add page', { exact: true }).first().click();
  await expect(teacher.locator('.fa-pagebox .fa-pagetotal')).toHaveText('/ 2', { timeout: 15000 });
  await expect(teacher.locator('.fa-pagebox input')).toHaveValue('2');
  await teacher.locator('.fa-pagebox input').fill('1');
  await teacher.locator('.fa-pagebox input').press('Enter');
  await expect(teacher.locator('.fa-pagebox input')).toHaveValue('1', { timeout: 15000 });
  await bar(teacher, 'page-next').click();
  await expect(teacher.locator('.fa-pagebox input')).toHaveValue('2', { timeout: 15000 });
  await shot(teacher, 'teacher-typed-page-number');

  // One click on the red button stops what the boys are watching.
  await bar(teacher, 'quick-stop').click();
  await expect(bar(teacher, 'quick-stop')).toHaveCount(0, { timeout: 15000 });
  await expect(teacher.locator('#cpSourcePicker')).toBeVisible({ timeout: 15000 });
  await shot(teacher, 'teacher-after-stop-sharing');
});

test('Stop students sharing and the ✕ on a tile, with a teacher and two boys', async ({ browser }) => {
  const teacher = await newPage(browser);
  const s1 = await newPage(browser, 1100, 850, true);
  const s2 = await newPage(browser, 1100, 850, true);
  await openTeacherClassroom(teacher);
  await signInStudent(s1, studentAccounts[0]);
  await signInStudent(s2, studentAccounts[1]);

  await expect(teacher.locator('#cpStopStudentsBtn')).toBeHidden();
  // Both boys have connected to the teacher's lesson.
  await expect(teacher.getByText(/^[2-3] of 3 joined/)).toBeVisible({ timeout: 120000 });
  await teacher.getByRole('button', { name: /^Student Screens/ }).click();
  await shot(teacher, 'teacher-student-screens-open');
  await shot(s1, 'boy-1-student-screens-open');
  // Each boy starts sharing his screen from his Pointer page.
  for (const s of [s1, s2]) {
    const share = s.locator('button:visible', { hasText: /Share My Screen/ }).first();
    await expect(share).toBeVisible({ timeout: 60000 });
    const popup = s.context().waitForEvent('page', { timeout: 15000 }).catch(() => null);
    await share.click();
    const opened = await popup;
    if (opened) await opened.waitForLoadState('domcontentloaded');
  }
  await expect(teacher.locator('#cpStopStudentsBtn')).toBeVisible({ timeout: 90000 });
  await expect(teacher.locator('.board-stop-x:visible, .cp-screen-stop-x:visible').first()).toBeVisible({ timeout: 90000 });
  await shot(teacher, 'teacher-two-boys-sharing-with-stop-buttons');

  // ✕ on one boy's tile stops just him.
  const before = await teacher.locator('.board-stop-x:visible, .cp-screen-stop-x:visible').count();
  expect(before).toBeGreaterThanOrEqual(2);
  await teacher.locator('.board-stop-x:visible, .cp-screen-stop-x:visible').first().click();
  await expect.poll(() => teacher.locator('.board-stop-x:visible, .cp-screen-stop-x:visible').count(), { timeout: 30000 }).toBeLessThan(before);
  await shot(teacher, 'teacher-one-boy-stopped-other-still-sharing');
  await expect(teacher.locator('#cpStopStudentsBtn')).toBeVisible();

  // The big red button stops everyone.
  await teacher.locator('#cpStopStudentsBtn').click();
  await expect(teacher.locator('#cpStopStudentsBtn')).toBeHidden({ timeout: 30000 });
  await expect(teacher.locator('.board-stop-x:visible, .cp-screen-stop-x:visible')).toHaveCount(0, { timeout: 30000 });
  await shot(teacher, 'teacher-all-students-stopped');
  await shot(s1, 'boy-1-after-stop');
});
