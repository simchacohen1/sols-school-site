import { test, expect, type BrowserContext, type Page, type Route } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// Class times and the lock. One fictional boy in two of this session's OWN temporary classes (morning, afternoon) and their teacher.
// The teacher enters the times from Teacher Home; while the morning class meets, its lock holds the boy whatever class he picks;
// outside its times the class he is signed in to decides.
// A boy may read his OTHER class's times only once the HIGH RISK rules PR is live. Where the staging rules still refuse it, this spec
// answers that one read as the new rule would (with what the teacher really saved) and says so in its output and in
// rule-note.txt: the rule itself is then proven by tests/class-times-rules-emulator.test.cjs, NOT here.
const SITE = String(process.env.FTT_MEETLOCK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_MEETLOCK_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_MEETLOCK_SHOTS || path.join('staging-results', 'meetlock-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
// On GitHub (students=5) the run has its own fresh boy: the shared one is led and signed in by every session's runs at the same time.
const freshBoy = process.env.FTT_MEETLOCK_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_MEETLOCK_BOYS!, 'utf8')).boys[3] as { id: string; name: string; passcode: string } : null;
const boyAccount = freshBoy || credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const boyId = freshBoy ? freshBoy.id : 'test_student_alef';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
let AM = '', PM = '', ownerToken = '', answeredForRule = 0;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8', env: { ...process.env, FTT_STAGING_ID_TOKEN: ownerToken } }).trim().split(/\s+/).pop()!;
const className = (id: string) => 'Temp Test ' + id.slice(5);
const DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const nyDow = () => DAY.indexOf(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' }).format(Date.now()).toLowerCase());
const ALL_DAY = () => ({ enabled: true, days: { [DAY[nyDow()]]: { a: { start: '00:00', end: '23:59' } } } });
const TOMORROW = () => ({ enabled: true, days: { [DAY[(nyDow() + 1) % 7]]: { a: { start: '09:00', end: '12:00' } } } });

test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);
test.use({ actionTimeout: 30000 });
test.skip(!SITE || !boyAccount || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_MEETLOCK_PREVIEW and the fictional staging credentials to run this');

const contexts: BrowserContext[] = [], watches: PageWatch[] = [];
let boy: Page, teacher: Page, editor: Page, owner: Page, n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const cover = () => boy.locator('#b3StudentLockCover');
const signedInTo = () => boy.evaluate(() => sessionStorage.getItem('b3Games_studentClass')).catch(() => 'loading');
const openArcade = (id: string) => boy.goto(`${SITE}/multiplayer/index.html?classId=${id}&class=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const home = async () => { await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' }); await expect(boy.locator('#studentBar')).toBeVisible({ timeout: 60000 }); };
const gamesShown = async () => {
  await expect(boy.locator('.game-launch').first()).toBeVisible({ timeout: 60000 });
  await expect(boy.locator('#b3-gate-overlay')).toHaveCount(0, { timeout: 60000 });
  await expect(cover()).toBeHidden({ timeout: 30000 });
};
const lockedByMorning = async () => {
  await expect(cover()).toBeVisible({ timeout: 100000 });
  await expect(cover().locator('#b3StudentLockClass')).toHaveText('Locked for class: ' + className(AM), { timeout: 30000 });
  await expect(cover().locator('#b3StudentLockHint')).toHaveText('This class is meeting now.');
  await expect.poll(signedInTo, { timeout: 45000 }).toBe(AM);   // the cover is up first, then his sign-in moves
};
async function changeClass(id: string) {
  await home();
  await expect(boy.locator('#changeClassLink')).toBeVisible({ timeout: 45000 });
  if (await signedInTo() !== id) {
    await boy.locator('#changeClassLink').click();
    await boy.locator(`#changeClassList button[data-class-id="${id}"]`).click();
  }
  await expect.poll(signedInTo, { timeout: 45000 }).toBe(id);
}
const schedulePath = (id: string) => 'multiplayerCenter/workspaces/b3-2026/classes/' + id + '/schedule';
const savedTimes = (id: string) => teacher.evaluate(async p => (await (window as any).firebase.database().ref(p).once('value')).val(), schedulePath(id));
const setTimes = (id: string, value: unknown) => teacher.evaluate(async ({ p, value }) => { await (window as any).firebase.database().ref(p).set(value); }, { p: schedulePath(id), value });
const setAllLocks = (id: string, locked: boolean) => teacher.evaluate(async ({ id, locked }) => { await (window as any).B3SiteSettings.manageStudentLocks(id, { action: 'setAll', locked }); }, { id, locked });
const setChoice = (id: string, choice: string) => teacher.evaluate(async ({ id, choice }) => { await (window as any).B3SiteSettings.setClassChoice(id, choice); }, { id, choice });
async function asTheNewRule(route: Route) {
  const id = [AM, PM].find(c => c && route.request().url().includes('/classes/' + c + '/schedule.json'));
  const real = await route.fetch().catch(() => null);
  if (!real) return route.abort();
  if (!id || ![401, 403].includes(real.status())) return route.fulfill({ response: real });
  answeredForRule += 1;
  return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(await savedTimes(id)) });
}

test.beforeAll(async ({ browser }) => {
  const page = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx);
    const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); watches.push(await watchPage(p)); return p;
  };
  owner = await page(); await signInAdult(owner, ownerAccount, SITE);
  ownerToken = await owner.evaluate(() => (window as any).firebase.auth().currentUser.getIdToken());
  for (const c of ['TEST-MEET-MORNING', 'TEST-MEET-AFTERNOON']) { try { tempClass('delete', c); } catch (_) { /* nothing left over */ } }
  AM = tempClass('create', '--name', 'meet-morning', '--student', boyId, '--teacher', teacherAccount.uid);
  PM = tempClass('create', '--name', 'meet-afternoon', '--student', boyId, '--teacher', teacherAccount.uid);
  teacher = await page(); await signInAdult(teacher, teacherAccount, SITE);
  await teacher.waitForFunction(() => !!(window as any).B3SiteSettings?.manageStudentLocks, null, { timeout: 60000 });
  editor = await teacher.context().newPage(); editor.on('dialog', d => d.accept().catch(() => undefined)); watches.push(await watchPage(editor));
  await setAllLocks(AM, true);
  boy = await page();
  await boy.route('**/schedule.json*', asTheNewRule);
  await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
  await boy.locator('#studentNameInput').fill(boyAccount!.name);
  await boy.locator('#classPinInput').fill(boyAccount!.passcode);
  await boy.locator('#studentSignInBtn').click();
  const pick = boy.getByRole('button', { name: className(PM), exact: true });
  await pick.or(boy.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(boy.locator('#studentBar')).toBeVisible({ timeout: 45000 });
});
test.afterAll(async () => {
  const note = answeredForRule
    ? `NOT VERIFIED HERE: the staging rules refused the boy's read of his other class's times ${answeredForRule} times; this run answered as the new rule would. The rule is proven in the emulator test only.`
    : 'The staging rules themselves let the boy read his other class\'s times.';
  console.log(note); fs.writeFileSync(path.join(SHOTS, 'rule-note.txt'), note + '\n');
  if (boy) await boy.unrouteAll({ behavior: 'ignoreErrors' });
  for (const c of [AM, PM]) if (c) { try { tempClass('delete', c); } catch (_) { console.error('Could not delete the temporary class ' + c); } }
  for (const c of contexts) await c.close().catch(() => undefined);
  for (const w of watches) expect(w.productionRequests, 'requests to production').toEqual([]);
});

// The teacher's own "Which class?" box, once per browser.
async function pickTeacherClass(page: Page, id: string) {
  const go = page.getByRole('button', { name: 'Open this class' });
  await go.waitFor({ state: 'visible', timeout: 20000 }).catch(() => undefined);
  if (!await go.isVisible()) return;
  await page.locator('select:visible').filter({ hasText: 'Choose a class' }).first().selectOption(id);
  await go.click();
  await expect(go).toBeHidden({ timeout: 30000 });
}
test('1. no class is meeting: the class he is signed in to decides, although his other class is locked', async () => {
  await changeClass(PM); await openArcade(PM); await gamesShown();
  await shot(boy, 'boy-no-class-meeting-afternoon-games-open');
});
test('2. the teacher opens Class times from Teacher Home: one screen, classes with no times are named, no student names', async () => {
  await editor.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await pickTeacherClass(editor, AM);
  const link = editor.locator('[data-side="class-times"]').first();
  await expect(link).toBeVisible({ timeout: 60000 });
  await shot(editor, 'teacher-home-class-times-in-the-side-list');
  const opened = editor.context().waitForEvent('page', { timeout: 8000 }).catch(() => null);
  await link.click();   // a real click: nothing may lie over it
  const tab = await opened;
  if (tab) { watches.push(await watchPage(tab)); tab.on('dialog', d => d.accept().catch(() => undefined)); editor = tab; }
  await expect(editor).toHaveURL(/class-schedule/, { timeout: 30000 });
  await expect(editor.locator('#missing')).toContainText(className(AM), { timeout: 60000 });
  await expect(editor.locator('#missing')).toContainText(className(PM));
  expect(await editor.evaluate(() => document.documentElement.scrollHeight - innerHeight), 'page scroll at 1366x768').toBeLessThanOrEqual(0);
  expect(await editor.locator('body').innerText()).not.toContain(boyAccount!.name);
  await editor.locator(`#list button[data-class-id="${AM}"]`).click();
  await shot(editor, 'teacher-class-times-classes-without-times-named');
});
test('2b. the owner sees every class by name, also classes he does not teach', async () => {
  await owner.goto(SITE + '/class-schedule.html', { waitUntil: 'domcontentloaded' });
  await pickTeacherClass(owner, AM);
  await owner.locator('#tabAll').click();
  for (const id of [AM, PM]) await expect(owner.locator(`#list button[data-class-id="${id}"]`)).toBeVisible({ timeout: 60000 });
  expect(await owner.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
  await shot(owner, 'owner-class-times-every-class');
});
test('3. the teacher enters the morning class\'s times: while the boy plays in the afternoon class he is taken into the locked one', async () => {
  await editor.getByRole('button', { name: 'Add a meeting on ' + NAME[nyDow()], exact: true }).click();
  await editor.locator('#rows input[type=time]').first().fill('00:00');
  await editor.locator('#rows input[type=time]').nth(1).fill('23:59');
  await expect(editor.locator('#save')).toBeEnabled();
  await editor.locator('#save').click();
  await expect(editor.locator('#status')).toContainText('Saved', { timeout: 20000 });
  await expect(editor.locator('#missing')).not.toContainText(className(AM));
  expect(await editor.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
  await shot(editor, 'teacher-saved-the-morning-class-times');
  // Saved is not in use yet: he stays where he is until the teacher chooses "Keep to schedule".
  expect(await savedTimes(AM)).toEqual({ ...ALL_DAY(), enabled: false });
  await boy.waitForTimeout(15000); await gamesShown(); expect(await signedInTo()).toBe(PM);
  await setChoice(AM, 'auto'); await setAllLocks(AM, true);
  expect(await savedTimes(AM)).toEqual(ALL_DAY());
  await lockedByMorning();   // his open afternoon games page, with nothing done by him
  await shot(boy, 'boy-taken-into-the-class-meeting-now-and-locked');
});
test('4. he can not get around it: no "Change class", and the afternoon address brings him back to the locked class', async () => {
  await home();
  await expect.poll(signedInTo, { timeout: 60000 }).toBe(AM);
  await expect(boy.locator('#changeClassLink')).toBeHidden({ timeout: 45000 });
  await shot(boy, 'boy-home-no-change-class-during-the-meeting');
  await openArcade(PM); await lockedByMorning();
  await shot(boy, 'boy-afternoon-address-still-locked');
});
test('5. a fresh sign-in that picks the afternoon class ends in the morning class', async () => {
  await home();
  await boy.evaluate(async () => { await (window as any).firebase.auth().signOut(); sessionStorage.clear(); localStorage.clear(); });
  await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await boy.locator('#studentNameInput').fill(boyAccount!.name);
  await boy.locator('#classPinInput').fill(boyAccount!.passcode);
  await boy.locator('#studentSignInBtn').click();
  const pick = boy.getByRole('button', { name: className(PM), exact: true });
  await pick.or(boy.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect.poll(signedInTo, { timeout: 60000 }).toBe(AM);
  await openArcade(PM); await lockedByMorning();
  await shot(boy, 'boy-new-sign-in-picked-afternoon-still-locked');
});
test('6. the meeting class unlocked: he plays in it', async () => {
  // In class everything is closed on "Keep to schedule": the teacher opens the class for this one.
  await setAllLocks(AM, false); await setChoice(AM, 'open'); await openArcade(AM); await gamesShown();
  expect(await signedInTo()).toBe(AM);
  await shot(boy, 'boy-meeting-class-unlocked-games-open');
  await setChoice(AM, 'auto'); await setAllLocks(AM, true); await lockedByMorning();
});
test('7. outside the meeting time today\'s rule is back: he changes class and the games open', async () => {
  await setTimes(AM, TOMORROW());
  await changeClass(PM); await openArcade(PM); await gamesShown();
  await boy.waitForTimeout(20000);
  await gamesShown(); expect(await signedInTo()).toBe(PM);
  await shot(boy, 'boy-outside-the-meeting-his-own-class-decides');
  await changeClass(AM); await openArcade(AM);
  await expect(cover()).toBeVisible({ timeout: 60000 });
  await expect(cover().locator('#b3StudentLockHint')).toContainText('Change class');
  await shot(boy, 'boy-outside-the-meeting-locked-class-can-change');
});
