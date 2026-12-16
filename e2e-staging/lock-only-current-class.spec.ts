import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// One fictional boy in two of this session's OWN temporary classes: the teacher locks one the way the big LOCK button does, the other is
// open. Only the class the boy is signed in to decides, and the locked screen names it. Set FTT_TWOCLASS_PREVIEW to the preview address.
const SITE = String(process.env.FTT_TWOCLASS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TWOCLASS_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_TWOCLASS_SHOTS || path.join('staging-results', 'twoclass-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
// On GitHub (students=5) this run has its OWN fresh boy and its own class names: the shared test boy is used by every session's runs at the
// same time, and another run can put him in its class or send a page to his screen in the middle of this test.
type TestBoy = { id: string; name: string; passcode: string };
const freshBoy: TestBoy | null = process.env.FTT_TWOCLASS_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_TWOCLASS_BOYS!, 'utf8')).boys[1] : null;
const RUN = process.env.GITHUB_RUN_ID ? '-' + process.env.GITHUB_RUN_ID : '';
const sharedBoy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const boyAccount: TestBoy | undefined = freshBoy || (sharedBoy && { id: 'test_student_alef', name: sharedBoy.name, passcode: sharedBoy.passcode });
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
let OPEN = '', LOCKED = '', ownerToken = '';
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8', env: { ...process.env, FTT_STAGING_ID_TOKEN: ownerToken } }).trim().split(/\s+/).pop()!;
const className = (id: string) => 'Temp Test ' + id.slice(5);

test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);
test.use({ actionTimeout: 30000 });
test.skip(!SITE || !boyAccount || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_TWOCLASS_PREVIEW and the fictional staging credentials to run this');

const contexts: BrowserContext[] = [], watches: PageWatch[] = [];
let boy: Page, teacher: Page, owner: Page, n = 0;
const shot = async (name: string) => { n += 1; await boy.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const cover = () => boy.locator('#b3StudentLockCover');
const openArcade = (id: string) => boy.goto(`${SITE}/multiplayer/index.html?classId=${id}&class=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const signedInTo = () => boy.evaluate(() => sessionStorage.getItem('b3Games_studentClass'));
// The boy's own "Change class" link on the home page.
async function changeClass(id: string) {
  await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await expect(boy.locator('#changeClassLink')).toBeVisible({ timeout: 45000 });
  if (await signedInTo() !== id) {
    await boy.locator('#changeClassLink').click();
    await boy.locator(`#changeClassList button[data-class-id="${id}"]`).click();
  }
  await expect.poll(signedInTo, { timeout: 45000 }).toBe(id);
}
const gamesShown = async () => {
  await expect(boy.locator('.game-launch').first()).toBeVisible({ timeout: 60000 });
  await expect(boy.locator('#b3-gate-overlay')).toHaveCount(0, { timeout: 60000 });
  await expect(cover()).toBeHidden({ timeout: 30000 });
};
// The big LOCK / OPEN button's own call: every tool's lock for the class, through the lock function.
const setAllLocks = (id: string, locked: boolean) => teacher.evaluate(async ({ id, locked }) => { await (window as any).B3SiteSettings.manageStudentLocks(id, { action: 'setAll', locked }); }, { id, locked });
const arcadeLocked = (id: string) => teacher.evaluate(async id => (await (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + id + '/locks/features/multiplayer-center/locked').once('value')).val() === true, id);

test.beforeAll(async ({ browser }) => {
  const page = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx);
    const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); watches.push(await watchPage(p)); return p;
  };
  owner = await page(); await signInAdult(owner, ownerAccount, SITE);
  ownerToken = await owner.evaluate(() => (window as any).firebase.auth().currentUser.getIdToken());
  for (const c of ['TEST-TWO-OPEN' + RUN, 'TEST-TWO-LOCKED' + RUN]) { try { tempClass('delete', c); } catch (_) { /* nothing left over */ } }
  OPEN = tempClass('create', '--name', 'two-open' + RUN, '--student', boyAccount!.id, '--teacher', teacherAccount.uid);
  LOCKED = tempClass('create', '--name', 'two-locked' + RUN, '--student', boyAccount!.id, '--teacher', teacherAccount.uid);
  teacher = await page(); await signInAdult(teacher, teacherAccount, SITE);
  await teacher.waitForFunction(() => !!(window as any).B3SiteSettings?.manageStudentLocks, null, { timeout: 60000 });
  await setAllLocks(LOCKED, true);
  boy = await page();
  await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
  await boy.locator('#studentNameInput').fill(boyAccount!.name);
  await boy.locator('#classPinInput').fill(boyAccount!.passcode);
  await boy.locator('#studentSignInBtn').click();
  const pick = boy.getByRole('button', { name: className(OPEN), exact: true });
  await pick.or(boy.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(boy.locator('#studentBar')).toBeVisible({ timeout: 45000 });
});
test.afterAll(async () => {
  for (const c of [OPEN, LOCKED]) if (c) { try { tempClass('delete', c); } catch (_) { console.error('Could not delete the temporary class ' + c); } }
  for (const c of contexts) await c.close().catch(() => undefined);
  for (const w of watches) expect(w.productionRequests, 'requests to production').toEqual([]);
});

test('1. signed in to the OPEN class: the games open although his other class is locked', async () => {
  expect(await arcadeLocked(LOCKED), 'the other class really is locked').toBe(true);
  expect(await arcadeLocked(OPEN)).toBe(false);
  await changeClass(OPEN); await openArcade(OPEN); await gamesShown();
  await boy.waitForTimeout(12000);   // the locks of every class have been read several times by now
  await gamesShown();
  await shot('signed-in-to-open-class-games-open');
});
test('2. signed in to the LOCKED class: the games are locked and the screen says which class', async () => {
  await changeClass(LOCKED); await openArcade(LOCKED);
  await expect(cover()).toBeVisible({ timeout: 60000 });
  await expect(cover().locator('#b3StudentLockClass')).toHaveText('Locked for class: ' + className(LOCKED), { timeout: 30000 });
  await expect(cover().locator('#b3StudentLockHint')).toContainText('Change class');
  await shot('signed-in-to-locked-class-names-it');
});
test('3. "Change class" gets him in; the teacher then locks THAT class and it is covered by name; unlocking opens it', async () => {
  await changeClass(OPEN); await openArcade(OPEN); await gamesShown();
  await shot('changed-class-games-open-again');
  await setAllLocks(OPEN, true);
  await expect(cover()).toBeVisible({ timeout: 30000 });
  await expect(cover().locator('#b3StudentLockClass')).toHaveText('Locked for class: ' + className(OPEN), { timeout: 30000 });
  await shot('teacher-locks-the-open-class-it-is-named');
  await setAllLocks(OPEN, false);
  await gamesShown();
});
test('4. games closed the normal way: the white "closed" screen names the class too', async () => {
  await teacher.evaluate(async cls => {
    const w = window as any;
    if (!w.B3ArcadeOpen) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/arcade-open-policy.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    await w.firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls).update(w.B3ArcadeOpen.closeWrites(w.B3ArcadeOpen.ITEMS.map((i: any) => i.id), Date.now()));
  }, OPEN);
  await expect(boy.locator('#b3GateTitle')).toHaveText('Games are closed right now', { timeout: 60000 });
  await expect(boy.locator('#b3GateClass')).toContainText('Closed for class: ' + className(OPEN), { timeout: 30000 });
  await shot('games-closed-screen-names-the-class');
});
