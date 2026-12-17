import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// 17 Dec 2026: an afternoon class was Locked but had no class times, and its boys played on, signed in to their morning class.
// Two of this session's OWN temporary classes: OVER (keeps to times, none now, games open) and NOW (Locked, NO times). NOW is named after a
// real class whose usual hours (master-schedule.js) run at this moment, so this spec can only run on a school day inside those hours.
// The staging rules may refuse a boy's read of his other class's times; then that one read is answered as the live rule answers (nothing saved).
const SITE = String(process.env.FTT_NOTIMES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_NOTIMES_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_NOTIMES_SHOTS || path.join('staging-results', 'notimes-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const ny = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(Date.now()).map(x => [x.type, x.value])); return { day: p.weekday.toLowerCase(), time: p.hour + ':' + p.minute }; };
const { day, time } = ny(), schoolDay = ['mon', 'tue', 'wed', 'thu'].includes(day);
// [name, from, to]: ten minutes are kept free at the end for the run itself.
const NAME_NOW = (schoolDay ? [['b5-et-morning', '08:45', '11:50'], ['b5-et-afternoon', '12:45', '15:05'], ['b5-wt-afternoon', '16:15', '18:35']] : []).find(([, from, to]) => time >= from && time < to)?.[0] || '';
const credentials = loadCredentials();
const freshBoy = process.env.FTT_NOTIMES_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_NOTIMES_BOYS!, 'utf8')).boys[3] as { id: string; name: string; passcode: string } : null;
const boyAccount = freshBoy || credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const boyId = freshBoy ? freshBoy.id : 'test_student_alef';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
let OVER = '', NOW = '', ownerToken = '', answeredForRule = 0;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8', env: { ...process.env, FTT_STAGING_ID_TOKEN: ownerToken } }).trim().split(/\s+/).pop()!;
const className = (id: string) => 'Temp Test ' + id.slice(5);

test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);
test.use({ actionTimeout: 30000 });
test.skip(!SITE || !boyAccount || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_NOTIMES_PREVIEW and the fictional staging credentials to run this');
test.skip(!NAME_NOW, 'NOT VERIFIED: runs only Monday to Thursday inside class hours (8:45-11:50, 12:45-3:05, 4:15-6:35 New York time)');

const contexts: BrowserContext[] = [], watches: PageWatch[] = [];
let boy: Page, teacher: Page, n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const signedInTo = () => boy.evaluate(() => sessionStorage.getItem('b3Games_studentClass')).catch(() => 'loading');
const setChoice = (id: string, choice: string) => teacher.evaluate(async ({ id, choice }) => { await (window as any).B3SiteSettings.setClassChoice(id, choice); }, { id, choice });
const openGames = (id: string) => boy.goto(`${SITE}/multiplayer/index.html?classId=${id}&class=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const gamesShown = async () => {
  await expect(boy.locator('.game-launch').first()).toBeVisible({ timeout: 60000 });
  await expect(boy.locator('#b3-gate-overlay')).toHaveCount(0, { timeout: 60000 });
};
const closedInNow = async () => {
  await expect.poll(signedInTo, { timeout: 100000 }).toBe(NOW);
  await expect(boy.locator('#b3-gate-overlay')).toContainText('Closed for class: ' + className(NOW) + '. It is meeting now.', { timeout: 60000 });
};

test.beforeAll(async ({ browser }) => {
  const page = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx);
    const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); watches.push(await watchPage(p)); return p;
  };
  const owner = await page(); await signInAdult(owner, ownerAccount, SITE);
  ownerToken = await owner.evaluate(() => (window as any).firebase.auth().currentUser.getIdToken());
  const tag = 'notimes-' + Date.now().toString(36);
  OVER = tempClass('create', '--name', tag + '-over', '--student', boyId, '--teacher', teacherAccount.uid);
  NOW = tempClass('create', '--name', tag + '-' + NAME_NOW, '--student', boyId, '--teacher', teacherAccount.uid);
  teacher = await page(); await signInAdult(teacher, teacherAccount, SITE);
  await teacher.waitForFunction(() => !!(window as any).B3SiteSettings?.setClassChoice, null, { timeout: 60000 });
  // OVER keeps to times, and none of them is now.
  const other = DAY[(DAY.indexOf(day) + 1) % 7];
  await teacher.evaluate(async ({ p, v }) => { await (window as any).firebase.database().ref(p).set(v); },
    { p: 'multiplayerCenter/workspaces/b3-2026/classes/' + OVER + '/schedule', v: { enabled: true, days: { [other]: { a: { start: '09:00', end: '12:00' } } } } });
  await setChoice(NOW, 'open');
  boy = await page();
  await boy.route('**/schedule.json*', async route => {
    const real = await route.fetch().catch(() => null);
    if (!real) return route.abort();
    if (!route.request().url().includes('/classes/' + NOW + '/') || ![401, 403].includes(real.status())) return route.fulfill({ response: real });
    answeredForRule += 1;
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: 'null' });
  });
  await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
  await boy.locator('#studentNameInput').fill(boyAccount!.name);
  await boy.locator('#classPinInput').fill(boyAccount!.passcode);
  await boy.locator('#studentSignInBtn').click();
  const pick = boy.getByRole('button', { name: className(OVER), exact: true });
  await pick.or(boy.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(boy.locator('#studentBar')).toBeVisible({ timeout: 45000 });
});
test.afterAll(async () => {
  const note = answeredForRule ? `The staging rules refused the boy's read of his other class's times ${answeredForRule} times; this run answered as the live rule does.` : 'The staging rules themselves let the boy read his other class\'s times.';
  console.log(note); fs.writeFileSync(path.join(SHOTS, 'rule-note.txt'), note + '\n');
  if (boy) await boy.unrouteAll({ behavior: 'ignoreErrors' });
  for (const c of [OVER, NOW]) if (c) { try { tempClass('delete', c); } catch (_) { console.error('Could not delete the temporary class ' + c); } }
  for (const c of contexts) await c.close().catch(() => undefined);
  for (const w of watches) expect(w.productionRequests, 'requests to production').toEqual([]);
});

test('1. the class meeting now has no times and is open: he is taken into it and plays', async () => {
  await openGames(OVER);
  await expect.poll(signedInTo, { timeout: 100000 }).toBe(NOW);
  await gamesShown();
  await shot(boy, 'boy-in-the-class-meeting-now-open');
});
test('2. its teacher presses Locked: he is out, and the address of the class that is over does not get him back in', async () => {
  await setChoice(NOW, 'locked');
  await closedInNow();
  await shot(boy, 'boy-locked-by-the-class-without-times');
  await openGames(OVER); await closedInNow();
  await shot(boy, 'boy-other-class-address-still-locked');
});
test('3. home: he is in the locked class and there is no "Change class"', async () => {
  await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#studentBar')).toBeVisible({ timeout: 60000 });
  await expect.poll(signedInTo, { timeout: 60000 }).toBe(NOW);
  await expect(boy.locator('#changeClassLink')).toBeHidden({ timeout: 45000 });
  await shot(boy, 'boy-home-no-change-class');
});
test('4. the teacher opens the class again: he plays', async () => {
  await setChoice(NOW, 'open'); await openGames(NOW); await gamesShown();
  expect(await signedInTo()).toBe(NOW);
  await shot(boy, 'boy-unlocked-plays-again');
});
