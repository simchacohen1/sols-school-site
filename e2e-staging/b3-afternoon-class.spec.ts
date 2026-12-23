import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// B3 ET / WT get an afternoon class of their own (owner, 23 Dec 2026). Two temporary fictional classes stand in for them:
// CLASS = the morning class (keeps its record), CLASS2 = the new afternoon class. Boy 1 is in both. Boy 2 starts in the morning class
// (as Nissan did) and is moved to the afternoon class only.
//   1. Moving him: he is gone from the morning teacher's Posuk Practice "Who did it?" and Class Reports, and is in the afternoon class.
//   2. Morning hours: only the morning plan counts.  3. The break between: closed, whatever both plans say.
//   4. Afternoon hours: only the afternoon plan counts, also for the afternoon-only boy.
// Times are set around "now", so it runs at any hour. The new lock is on only for these two classes. Run on GitHub.
const SITE = String(process.env.FTT_B3PM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_B3PM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_B3PM_SHOTS || path.join('staging-results', 'b3pm-shots');
const AM = String(process.env.FTT_B3PM_CLASS || ''), PM = String(process.env.FTT_B3PM_CLASS2 || '');
const TOKEN = String(process.env.ACCESS_TOKEN || '');
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com', WS = 'b3-2026';
const ROW = (c: string) => `b3Games/workspaces/${WS}/classes/${c}`;
const SWITCH = (c: string) => `b3Games/workspaces/${WS}/oneLockSwitch/testClasses/${c}`;
const REC = (c: string) => `b3Games/workspaces/${WS}/oneLock/${c}`;
const SCHED = (c: string) => `multiplayerCenter/workspaces/${WS}/classes/${c}/schedule`;
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ready = !!SITE && AM.startsWith('TEST-') && PM.startsWith('TEST-') && !!TOKEN && !!teacher;
test.skip(!ready, 'NOT VERIFIED: run on GitHub (Staging browser tests) with the preview address.');
test.setTimeout(12 * 60 * 1000);

// Shorashim is a game, so the Arcade tile opens with it (one-lock.js, 'game-open').
const AFTERNOON_OPEN = ['shorashim', 'multiplayer-center'];
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const rest = (p: string, init?: RequestInit) => fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(TOKEN)}`, init);
const get = async (p: string) => { const r = await rest(p); expect(r.ok).toBe(true); return r.json() as Promise<any>; };
const put = async (p: string, v: unknown) => expect((await rest(p, { method: 'PUT', body: JSON.stringify(v) })).ok).toBe(true);
const contexts: BrowserContext[] = [], watches: PageWatch[] = [];
let movedBoy = '', movedName = '';
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx);
  const page = await ctx.newPage(); page.on('dialog', d => d.dismiss().catch(() => undefined));
  watches.push(await watchPage(page)); return page;
}
test.afterAll(async () => {
  if (ready) {
    for (const c of [AM, PM]) for (const p of [SWITCH(c), REC(c), SCHED(c)]) await rest(p, { method: 'DELETE' });
    // Put him back as he was, so a retry starts the same way (the run then deletes both classes).
    if (movedBoy) {
      for (const p of [`b3Games/students/${movedBoy}/memberships/${WS}_${PM}`, `${ROW(PM)}/members/${movedBoy}`]) await rest(p, { method: 'DELETE' });
      await rest(`${ROW(AM)}/members/${movedBoy}`, { method: 'PUT', body: JSON.stringify({ studentId: movedBoy, name: movedName, active: true }) });
      await rest(`b3Games/students/${movedBoy}/memberships/${WS}_${AM}`, { method: 'PUT', body: JSON.stringify({ workspaceId: WS, classId: AM, active: true }) });
    }
  }
  for (const c of contexts) await c.close().catch(() => undefined);
  for (const w of watches) expect(w.productionRequests, 'requests to production').toEqual([]);
});

const nyNow = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { day: String(p.weekday).toLowerCase().slice(0, 3), minute: Number(p.hour) * 60 + Number(p.minute) };
};
const hhmm = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
// Minutes from now: when each class starts and ends today.
const times = async (am: [number, number], pm: [number, number]) => {
  const { day, minute } = nyNow();
  for (const [c, t] of [[AM, am], [PM, pm]] as [string, [number, number]][]) await put(SCHED(c), { enabled: true, days: { [day]: { a: { start: hhmm(minute + t[0]), end: hhmm(minute + t[1]) } } } });
};
const yes = (by: string) => ({ on: true, at: Date.now(), by });
async function signInBoy(page: Page, name: string, classId: string) {
  const boy = credentials!.studentAccounts.find(s => s.name === name);
  expect(boy, 'fictional staging credentials').toBeTruthy();
  const className = String(await get(ROW(classId) + '/name'));
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: className, exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const openNow = (page: Page) => page.evaluate(() => { const l = (window as any).B3StudentLock, s = l && l.oneLock && l.oneLock(); return s && s.on ? s.open.slice().sort() : null; }).catch(() => null);
const sees = async (page: Page, items: string[]) => {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => openNow(page), { timeout: 90000 }).toEqual(['class-pointer', ...items].sort());
};

test('the afternoon class has its own boys and its own hours; the morning class no longer lists the afternoon-only boy', async ({ browser }) => {
  const minute = nyNow().minute;
  test.skip(minute < 60 || minute > 1439 - 100, 'NOT VERIFIED: too close to midnight for times around now');
  const members = await get(ROW(AM) + '/members'), inBoth = Object.keys(await get(ROW(PM) + '/members') || {})[0];
  movedBoy = Object.keys(members).find(id => id !== inBoth)!;
  const bothName = members[inBoth].name; movedName = members[movedBoy].name;
  const t = await newPage(browser);
  await signInAdult(t, teacher!, SITE);
  const whoRows = async (c: string) => {
    await t.goto(`${SITE}/record_pesukim/teacher.html?class=${encodeURIComponent(c)}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#whoTabBtn')).toBeVisible({ timeout: 60000 });
    // While it loads, the page picks its own first tab (Marking when recordings wait), which can replace an early click.
    await expect(async () => {
      await t.locator('#whoTabBtn').click();
      await t.waitForTimeout(3000);
      await expect(t.locator('#whoDidIt')).toBeVisible({ timeout: 8000 });
    }).toPass({ timeout: 90000 });
    const perek = t.locator('#whoDidIt select[data-perek]');
    if (!(await t.locator('#whoDidIt tr[data-boy]').count())) await perek.selectOption({ index: 1 });
    return t.locator('#whoDidIt tr[data-boy]');
  };
  const reportBoys = async (c: string) => {
    await t.goto(`${SITE}/class-reports/index.html?class=${encodeURIComponent(c)}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#boyBtn')).toBeVisible({ timeout: 60000 });
    await expect.poll(() => t.locator('#boyList input').count(), { timeout: 60000 }).toBeGreaterThan(0);
    await t.locator('#boyBtn').click();
    return t.locator('#boyList');
  };

  await test.step('1. The afternoon-only boy moves: off the morning lists, on the afternoon ones', async () => {
    await expect(await whoRows(AM)).toHaveCount(2, { timeout: 60000 });
    await shot(t, 'before-morning-who-did-it-lists-both');
    // The same writes as Owner Admin's Add and Remove (student-management-core.cjs).
    await put(`${ROW(PM)}/members/${movedBoy}`, { studentId: movedBoy, name: movedName, active: true });
    await put(`b3Games/students/${movedBoy}/memberships/${WS}_${PM}`, { workspaceId: WS, classId: PM, active: true });
    await rest(`${ROW(AM)}/members/${movedBoy}`, { method: 'DELETE' });
    await put(`b3Games/students/${movedBoy}/memberships/${WS}_${AM}`, { workspaceId: WS, classId: AM, active: false, removedAt: Date.now() });
    const rows = await whoRows(AM);
    await expect(rows).toHaveCount(1, { timeout: 60000 });
    await expect(rows).toContainText(bothName);
    await shot(t, 'after-morning-who-did-it-without-him');
    const list = await reportBoys(AM);
    await expect(list).toContainText(bothName); await expect(list).not.toContainText(movedName);
    await shot(t, 'after-morning-class-reports-without-him');
    await expect(await whoRows(PM)).toHaveCount(2, { timeout: 60000 });
    await shot(t, 'afternoon-who-did-it-lists-both');
  });

  // The morning teacher opens Chazara; the afternoon teacher opens Shorashim. Both also open Checkers after school.
  const free = (by: string) => ({ every: { s: { start: '00:00', end: '23:59', items: { checkers: yes(by) } } } });
  await put(REC(AM), { class: { every: { p1: { items: { chazara: yes('Rabbi Morning') } } }, [nyNow().day]: { p1: { items: { chazara: yes('Rabbi Morning') } } } }, free: free('Rabbi Morning'), changed: { at: Date.now(), by: 'Rabbi Morning' } });
  await put(REC(PM), { class: { every: { p1: { items: { shorashim: yes('Rabbi Afternoon') } } }, [nyNow().day]: { p1: { items: { shorashim: yes('Rabbi Afternoon') } } } }, free: free('Rabbi Afternoon'), changed: { at: Date.now(), by: 'Rabbi Afternoon' } });
  await times([-10, 40], [60, 90]);
  for (const c of [AM, PM]) await put(SWITCH(c), true);
  const boy = await newPage(browser);
  await signInBoy(boy, bothName, AM);

  await test.step('2. Morning hours: only what the morning teacher opened', async () => {
    await sees(boy, ['chazara']); await shot(boy, 'boy-in-both-morning-hours-chazara-only');
  });
  await test.step('3. The break between the two classes: closed', async () => {
    await times([-50, -10], [30, 90]);
    await sees(boy, []);
    await expect(boy.locator('#lockedCard')).toBeVisible({ timeout: 30000 });
    await shot(boy, 'boy-in-both-break-closed');
  });
  await test.step('4. Afternoon hours: only what the afternoon teacher opened, for both boys', async () => {
    await times([-59, -40], [-10, 60]);
    await sees(boy, AFTERNOON_OPEN); await shot(boy, 'boy-in-both-afternoon-hours-shorashim-only');
    const second = await newPage(browser);
    await signInBoy(second, movedName, PM);
    await sees(second, AFTERNOON_OPEN); await shot(second, 'afternoon-only-boy-afternoon-hours');
    await t.goto(`${SITE}/one-lock.html?class=${encodeURIComponent(PM)}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#bannerTitle')).toHaveText('The site is OPEN for your boys right now', { timeout: 60000 });
    await shot(t, 'afternoon-teacher-lock-page');
  });
});
