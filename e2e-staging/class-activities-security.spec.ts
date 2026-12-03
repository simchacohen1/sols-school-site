import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Class Activities security: (1) a link works once, only inside the viewer's frame, and lasts 5 minutes;
// (2) hiding / deleting / locking closes copies that students already have open, in every tab, within seconds.
// Staging preview, fictional accounts, the session's OWN temporary class only (with the Class Activities grant).
//   FTT_ACTIVITIES_PREVIEW, FTT_ACTIVITIES_CLASS, FTT_STAGING_CREDENTIALS_FILE.
const SITE = String(process.env.FTT_ACTIVITIES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ACTIVITIES_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_ACTIVITIES_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_ACTIVITIES_SHOTS || path.join('staging-results', 'class-activities-security');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const aleph = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const FIXTURE = path.join(__dirname, 'fixtures', 'class-activity-sample.html');
const CLOSED = 'Your teacher closed this activity';

test.describe.configure({ mode: 'serial' });
test.setTimeout(3 * 60 * 1000);
test.skip(!SITE || !CLASS || aleph.length < 1 || !teacherAccount, 'NOT VERIFIED: set FTT_ACTIVITIES_PREVIEW, FTT_ACTIVITIES_CLASS and the fictional staging credentials to run this');

let student: Page, studentTab2: Page, teacher: Page, activityId = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async b => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, body);
async function signInStudent(page: Page, who: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(who.name);
  await page.locator('#classPinInput').fill(who.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: CLASS_LABEL });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const openViewer = async (page: Page) => {
  await page.goto(SITE + '/class-activities/view.html?id=' + activityId, { waitUntil: 'domcontentloaded' });
  await expect(page.frameLocator('iframe').locator('#title')).toHaveText('Sample activity is running', { timeout: 45000 });
};
const expectClosed = async (page: Page) => {
  await expect(page.locator('#msg')).toHaveText(CLOSED, { timeout: 20000 });
  await expect(page.locator('iframe')).toHaveCount(0);
};
async function setClassLock(locked: boolean) {
  await teacher.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const button = teacher.locator(`[data-cp-big="${locked ? 'locked' : 'open'}"]`);
  await expect(button).toBeVisible({ timeout: 60000 });
  await button.click();
  await expect(teacher.locator('.cp-status')).toContainText(locked ? 'LOCKED' : 'OPEN', { timeout: 30000 });
}
async function uploadSample(name: string) {
  const r = await call(teacher, { action: 'upload', name, classIds: [CLASS], html: fs.readFileSync(FIXTURE, 'utf8') });
  expect(r.status).toBe(200);
  return String(r.data.id);
}

test.beforeAll(async ({ browser }) => {
  student = await newPage(browser); studentTab2 = await newPage(browser); teacher = await newPage(browser);
  await signInStudent(student, aleph[0]);
  await signInAdult(teacher, teacherAccount!, SITE);
  const mine = await call(teacher, { action: 'mine' });
  for (const a of mine.data.activities || []) if (String(a.name).startsWith('Security check')) await call(teacher, { action: 'delete', id: a.id });
  activityId = await uploadSample('Security check activity');
  // the second tab is the SAME student in another tab of the same browser
  studentTab2 = await student.context().newPage();
  await signInStudent(studentTab2, aleph[0]);   // student sign-in lasts per tab, so the second tab signs in itself
});
test.afterAll(async () => {
  try { const mine = await call(teacher, { action: 'mine' }); for (const a of mine.data.activities || []) if (String(a.name).startsWith('Security check')) await call(teacher, { action: 'delete', id: a.id }); } catch (_) { /* best effort */ }
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('the link lasts 5 minutes, works once, and is refused when opened directly', async () => {
  const opened = await call(student, { action: 'open', id: activityId });
  expect(opened.status).toBe(200);
  expect(opened.data.expiresInSeconds).toBe(300);
  const url = String(opened.data.url);
  expect(url).toMatch(/\/a\/ad_[a-z0-9]{16}\/\?t=/);
  // typed or pasted into the address bar of any browser tab: refused
  const direct = await student.context().newPage();
  await direct.goto(url, { waitUntil: 'domcontentloaded' });
  await expect(direct.locator('body')).toContainText('This activity is not available');
  await shot(direct, 'direct-address-refused');
  await direct.close();
  // the refused visit did not use the link up: the viewer's own frame (same sandbox) still gets it, once
  const framed = (src: string) => student.evaluate(async s => {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals');
    f.id = 'probe-' + Math.random().toString(36).slice(2);
    f.src = s; f.style.cssText = 'width:600px;height:300px';
    document.body.appendChild(f);
    return f.id;
  }, src);
  await student.goto(SITE + '/class-activities/index.html', { waitUntil: 'domcontentloaded' });
  const first = await framed(url);
  await expect(student.frameLocator('#' + first).locator('#title')).toHaveText('Sample activity is running', { timeout: 30000 });
  const second = await framed(url);
  await expect(student.frameLocator('#' + second).locator('body')).toContainText('This activity is not available', { timeout: 30000 });
  await shot(student, 'saved-address-second-use-refused');
});

test('the address of a frame that is already showing cannot be opened again in another tab', async () => {
  await openViewer(student);
  const src = String(await student.locator('iframe').getAttribute('src'));
  const other = await student.context().newPage();
  await other.goto(src, { waitUntil: 'domcontentloaded' });
  await expect(other.locator('body')).toContainText('This activity is not available');
  await other.close();
  await shot(student, 'viewer-open-before-hide');
});

test('Hide from students closes the copy open in every tab within seconds', async () => {
  await openViewer(student);
  await openViewer(studentTab2);
  const hide = await call(teacher, { action: 'update', id: activityId, hidden: true });
  expect(hide.status).toBe(200);
  const t0 = Date.now();
  await Promise.all([expectClosed(student), expectClosed(studentTab2)]);
  console.log('closed in both tabs after ' + (Date.now() - t0) + ' ms');
  await shot(student, 'tab1-closed-after-hide');
  await shot(studentTab2, 'tab2-closed-after-hide');
  const again = await call(student, { action: 'open', id: activityId });
  expect(again.status).toBe(404);
  await call(teacher, { action: 'update', id: activityId, hidden: false });
});

test('a class lock closes the copy that is open', async () => {
  await openViewer(student);
  await setClassLock(true);
  await expectClosed(student);
  await shot(student, 'closed-after-class-lock');
  await setClassLock(false);
});

test('deleting the activity closes the copy that is open', async () => {
  await openViewer(student);
  await call(teacher, { action: 'delete', id: activityId });
  await expectClosed(student);
  await shot(student, 'closed-after-delete');
});
