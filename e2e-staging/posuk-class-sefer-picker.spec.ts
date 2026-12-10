import { test, expect, type Browser } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Posuk Practice, "Pesukim & Students" tab: a regular teacher chooses pesukim from ANY sefer (Bereishis..Devarim) for
// his own class and saves; the owner's "View as teacher" opens the same teacher page, read-only, with the same menus.
// Own temporary fictional class and fictional staging accounts only.
//   FTT_PSP_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_PSP_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PSP_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_PSP_SHOTS || path.join('staging-results', 'posuk-class-sefer-picker-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
type Adult = { role: string; email: string; password: string; uid?: string; classId?: string };
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as Adult | undefined;
const owner = credentials?.adultAccounts.find(a => a.role === 'owner') as Adult | undefined;
test.skip(!SITE || !teacher?.uid || !owner, 'Needs FTT_PSP_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(300000);

// In CI the run supplies its own temporary class (FTT_PSP_CLASS); locally the class helper makes one.
const PROVIDED = String(process.env.FTT_PSP_CLASS || '');
let CLS = PROVIDED;
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { if (!PROVIDED) CLS = helper('create', '--name', 'psp', '--student', 'test_student_alef', '--teacher', teacher!.uid!).split(/\s+/).pop()!; });
test.afterAll(() => { if (CLS && !PROVIDED) { try { helper('delete', CLS); } catch { console.error('Could not delete the temporary class ' + CLS); } } });

async function signedIn(browser: Browser, who: Adult) {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 850 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: who.email, password: who.password });
  return { ctx, page };
}
// The page first opens on Marking and may switch back to it while it loads, so click until the Pesukim tab is really open.
async function openPesukimTab(page: import('@playwright/test').Page) {
  await expect(async () => {
    await page.locator('#accessTabBtn').click({ timeout: 10000 });
    await expect(page.locator('#classStartPerek')).toBeVisible({ timeout: 6000 });
  }).toPass({ timeout: 120000 });
}
const SEFARIM = ['Bereishis', 'Shemos', 'Vayikra', 'Bamidbar', 'Devarim'];

test('a regular teacher opens pesukim from Devarim for his class and the choice is saved', async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, teacher!);
  await page.goto(`${SITE}/record_pesukim/teacher.html?class=${CLS}`, { waitUntil: 'domcontentloaded' });
  await openPesukimTab(page);
  await expect(page.locator('#mainContent')).not.toContainText('from Sefer Bereishis');
  const seferOf = (id: string) => page.locator(`#${id}`).locator('xpath=preceding-sibling::select[1]');
  for (const id of ['classStartPerek', 'classEndPerek']) {
    expect(await seferOf(id).locator('option').allTextContents().then(t => t.map(x => x.split(' ')[0]))).toEqual(SEFARIM);
  }
  await page.screenshot({ path: path.join(SHOTS, '01-teacher-pesukim-tab.png') });
  await seferOf('classStartPerek').selectOption('Devarim');
  await page.locator('#classStartPerek').selectOption('Devarim|1');
  await expect(page.locator('#classStartPosuk')).toBeEnabled({ timeout: 60000 });
  await page.locator('#classStartPosuk').selectOption('1');
  await seferOf('classEndPerek').selectOption('Devarim');
  await page.locator('#classEndPerek').selectOption('Devarim|1');
  await expect(page.locator('#classEndPosuk')).toBeEnabled({ timeout: 60000 });
  await page.locator('#classEndPosuk').selectOption('5');
  await page.locator('#saveClassLimitBtn').click();
  await expect(page.locator('#classLimitMsg')).toContainText('Saved', { timeout: 30000 });
  await expect(page.locator('#classLimitCurrent')).toContainText('Devarim 1:1');
  await page.screenshot({ path: path.join(SHOTS, '02-teacher-saved-devarim.png') });
  // It really is in the class record (the same record the boys' menus read).
  const saved = await page.evaluate(async cls => (await (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + cls + '/posukPracticeLimit').once('value')).val(), CLS);
  expect(saved).toMatchObject({ startSefer: 'Devarim', startPerek: 1, startPosuk: 1, endSefer: 'Devarim', endPerek: 1, endPosuk: 5 });
  // Reopening shows the saved window, not Bereishis.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openPesukimTab(page);
  await expect(page.locator('#classLimitCurrent')).toContainText('Devarim 1:1', { timeout: 30000 });
  await ctx.close();
});

test('owner View as teacher: the Posuk Practice Scroll tile opens the teacher page with the sefer menus, read-only', async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner!);
  const logs: string[] = [];
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) logs.push(m.type() + ': ' + m.text().slice(0, 300)); });
  page.on('pageerror', e => logs.push('pageerror: ' + String(e).slice(0, 300)));
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  // The redesigned Teacher Home has its own owner sidebar, so open View as teacher the way its button does: the preview link for that teacher.
  await page.waitForFunction(() => !!(window as any).B3TeacherPreview && !!(window as any).B3SiteSettings, null, { timeout: 60000 });
  let preview = { id: '', type: 'teacher' };
  await expect(async () => {
    preview = await page.evaluate(async (cls) => {
      const api = (window as any).B3SiteSettings; const db = (window as any).firebase.database();
      const access = (await api.getAccess?.()) ?? { authorized: true, role: 'admin' };
      const list = await (window as any).B3TeacherPreview.list(db, api.workspaceId || 'b3-2026', access.authorized ? access : { authorized: true, role: 'admin' }, (window as any).firebase.auth().currentUser?.uid);
      // The teacher who has this run's temporary class (an invite or a teacher entry, as the View as teacher list shows it).
      const t = list.find((x: any) => (x.classIds || []).includes(cls)) || list.find((x: any) => /Test Teacher Alef/i.test(x.name || ''));
      return t ? { id: String(t.id), type: String(t.type || 'teacher') } : { id: '', type: 'teacher' };
    }, CLS);
    expect(preview.id, 'the fictional Alef teacher must be listed for the owner').not.toBe('');
  }).toPass({ timeout: 60000 });
  await page.goto(SITE + '/teacher-home.html?previewTeacher=' + encodeURIComponent(preview.id) + '&previewType=' + encodeURIComponent(preview.type) + '&class=' + encodeURIComponent(CLS), { waitUntil: 'domcontentloaded' });
  const tile = page.locator(`a[href*="class=${CLS}"][href*="tool=posuk-practice-scroll"]`).first();
  await expect(tile).toBeVisible({ timeout: 60000 });
  await tile.click();
  await expect(page).toHaveURL(/teacher-preview-tool\.html/);
  const frame = page.frameLocator('#viewer');
  await expect(frame.locator('body')).toContainText('Posuk Practice — Teacher', { timeout: 60000 });
  // It is the teacher dashboard, never the boys' sign-in page.
  await expect(frame.locator('#enterBtn:visible, #classPinInput:visible, #studentNameInput:visible')).toHaveCount(0);
  // The blue bar has no Student view button any more (the shared Teacher version / Student version bar does that job).
  await expect(frame.locator('#studentViewLink')).toHaveCount(0);
  await expect(async () => {
    await frame.locator('#accessTabBtn').click({ timeout: 10000 });
    await expect(frame.locator('#classStartPerek')).toBeVisible({ timeout: 6000 });
  }).toPass({ timeout: 120000 });
  expect(await frame.locator('#classStartPerek').locator('xpath=preceding-sibling::select[1]').locator('option').allTextContents().then(t => t.map(x => x.split(' ')[0]))).toEqual(SEFARIM);
  try { await expect(frame.locator('#classLimitCurrent')).toContainText('Devarim 1:1'); }
  catch (e) { throw new Error(String(e).slice(0, 400) + '\nPAGE CONSOLE:\n' + logs.slice(-25).join('\n')); }
  await page.screenshot({ path: path.join(SHOTS, '03-owner-view-as-posuk-tile.png') });
  await ctx.close();
});
