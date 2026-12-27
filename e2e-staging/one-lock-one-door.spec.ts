import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// One door (owner, 25 and 26 Dec 2026): while the new lock is on, every old lock screen leads to "What's open, when", because the boys
// follow only that page. A teacher, the owner and a boy, on this run's own class, with OPPOSITE old and new settings, both ways:
//   1. The old setting says Locked, the new page opens two things: every screen says those two are open, and the boy has them.
//   2. The old setting says Open, the new page opens nothing: every screen says nothing is open, and the boy has only Class Pointer.
//   3. The owner: the menu's Class Access and the Home padlock open the same page; the emergency lock and the class's tools are reachable.
//   4. A tool switched off for one boy: the page says so, and it is gone from his home page though it is open for his class.
//   5. The new lock off: every old screen is back, and none of the old settings was changed.
// The emergency lock is for the whole staging site, so it is only looked at here, never switched (other sessions test there too).
// The new lock is switched on ONLY for this run's own fictional class (oneLockSwitch/testClasses/<TEST-...>). Run on GitHub.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const policy = require('../arcade-open-policy.js');
const SITE = String(process.env.FTT_ONEDOOR_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ONEDOOR_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_ONEDOOR_SHOTS || path.join('staging-results', 'one-door-shots');
const CLASS = String(process.env.FTT_ONEDOOR_CLASS || '');
const TOKEN = String(process.env.ACCESS_TOKEN || '');
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const WS = 'b3-2026';
const SWITCH = `b3Games/workspaces/${WS}/oneLockSwitch/testClasses/${CLASS}`;
const REC = `b3Games/workspaces/${WS}/oneLock/${CLASS}`;
const ROW = `b3Games/workspaces/${WS}/classes/${CLASS}`;
const SCHED = `multiplayerCenter/workspaces/${WS}/classes/${CLASS}/schedule`;
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !CLASS.startsWith('TEST-') || !TOKEN || !teacher || !owner, 'NOT VERIFIED: run on GitHub (Staging browser tests) with the preview address.');
test.setTimeout(8 * 60 * 1000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const rest = (p: string, init?: RequestInit) => fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(TOKEN)}`, init);
const get = async (p: string) => (await rest(p)).json() as Promise<any>;
const put = async (p: string, v: unknown) => expect((await rest(p, { method: 'PUT', body: JSON.stringify(v) })).ok).toBe(true);
const clear = async () => { if (TOKEN && CLASS.startsWith('TEST-')) for (const p of [SWITCH, REC, SCHED, `${ROW}/access/mode`, `${ROW}/access/followTeacher`]) await rest(p, { method: 'DELETE' }); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);   // a step that cannot be done fails in its own place, not at the end of the test
  page.on('dialog', d => d.accept().catch(() => undefined));   // Stop all asks once and then says it is done
  return page;
}
test.beforeAll(clear);
test.afterAll(async () => { await clear(); for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

const nyNow = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { day: String(p.weekday).toLowerCase().slice(0, 3), minute: Number(p.hour) * 60 + Number(p.minute) };
};
const hhmm = (m: number) => { m = Math.max(0, Math.min(1439, m)); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const yes = () => ({ on: true, at: Date.now(), by: 'Rabbi Test' });

async function openHome(page: Page) {
  await page.goto(`${SITE}/teacher-home.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
  const gate = page.locator('#b3ClassGate');
  for (let i = 0; i < 16; i++) {
    if (await gate.isVisible().catch(() => false)) {
      await gate.locator('select').selectOption(CLASS);
      await gate.getByRole('button', { name: 'Open this class' }).click();
      await gate.waitFor({ state: 'detached', timeout: 30000 });
      break;
    }
    await page.waitForTimeout(500);
  }
  await expect(page.locator(`#homeClassPick option[value="${CLASS}"]`)).toHaveCount(1, { timeout: 60000 });
  await page.locator('#homeClassPick').selectOption(CLASS);
}
let boyName = '';
// A boy of this run's class, signed in to it.
async function signInBoy(page: Page) {
  const names = Object.values((await get(`${ROW}/members`)) || {}).map((m: any) => String(m && m.name || ''));
  const boy = credentials!.studentAccounts.find(s => names.includes(s.name));
  expect(boy, 'a boy of this class has fictional staging credentials').toBeTruthy();
  boyName = boy!.name;
  const className = String(await get(`${ROW}/name`) || '');
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: className, exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const boyHas = (page: Page) => page.evaluate(() => { const l = (window as any).B3StudentLock; const s = l && l.oneLock && l.oneLock(); return s ? s.open.slice().sort() : null; });


const itemOf = (at: Page | ReturnType<Page['frameLocator']>, id: string) => at.locator(`#rows .item[data-item="${id}"]`);
const lockPage = new RegExp(`one-lock\\.html\\?class=${CLASS}`);
// The page is really shown: not still loading, and no notice over it.
const shown = async (page: Page) => { for (const words of ['Loading…', 'This class is not active.']) await expect(page.getByText(words, { exact: true }).filter({ visible: true })).toHaveCount(0, { timeout: 45000 }); };
// The class of this run, whatever class this browser used last.
const useClass = (page: Page) => page.addInitScript(id => { try { localStorage.setItem('b3ControlClass', id); } catch { /* none */ } }, CLASS);

test('one door: every old lock screen shows what the boys really have, with opposite old and new settings', async ({ browser }) => {
  test.setTimeout(14 * 60 * 1000);
  const now = nyNow();
  await put(SCHED, { days: { [now.day]: { a: { start: hhmm(now.minute - 10), end: hhmm(now.minute + 60) } } } });
  const t = await newPage(browser), b = await newPage(browser);
  await signInAdult(t, teacher!, SITE);
  const open = (...ids: string[]) => put(REC, { class: { [now.day]: { p1: { items: Object.fromEntries(ids.map(i => [i, yes()])) } } }, changed: { at: Date.now(), by: 'Rabbi Test' } });

  // Every way a teacher reached an old lock screen. isOpen: Chazara on the lock page; words: the Arcade's line.
  let o: Page;   // the owner
  const everyScreen = async (isOpen: boolean, words: RegExp, tag: string) => {
    const state = isOpen ? 'open' : 'closed';
    await openHome(t);
    await expect(t.locator('#thOpenNowText')).toHaveText(words, { timeout: 60000 });
    await t.locator('#thOpenNow').getByText('Change').click();
    await expect(t).toHaveURL(lockPage, { timeout: 60000 });
    await expect(itemOf(t, 'chazara')).toHaveAttribute('data-state', state, { timeout: 60000 });
    await shot(t, tag + '-lock-page');
    await t.goto(`${SITE}/multiplayer/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#mcOpenNowText')).toHaveText(words, { timeout: 60000 });
    await expect(t.locator('#whatBoysBtn')).toBeHidden(); await expect(t.locator('#gameLockStatus')).toBeHidden();
    await expect(t.locator('#mcSettingsBtn')).toBeVisible();
    await shown(t);
    // "Back to teacher home" never covers the class name beside it.
    const back = (await t.locator('#b3BackNav').boundingBox())!, name = (await t.locator('#fttTeacherClassBtn').boundingBox())!;
    expect(back.x + back.width <= name.x || back.y >= name.y + name.height || back.y + back.height <= name.y, JSON.stringify({ back, name })).toBe(true);
    await shot(t, tag + '-arcade-line');
    await t.locator('#mcOpenNowChange').click();
    await expect(t).toHaveURL(lockPage, { timeout: 30000 });
    // The old addresses, as a bookmark or a pop-up opens them.
    for (const old of ['multiplayer/index.html?view=panel&class=', 'multiplayer/index.html?embed=boys-panel&class=', 'admin.html?tab=access&class=', 'admin.html?tab=access&embed=1&class=']) {
      await t.goto(`${SITE}/${old}${CLASS}`, { waitUntil: 'domcontentloaded' });
      await expect(t, old).toHaveURL(lockPage, { timeout: 60000 });
      await expect(itemOf(t, 'chazara'), old).toHaveAttribute('data-state', state, { timeout: 60000 });
    }
    await t.goto(`${SITE}/class-schedule.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#lockPageLine')).toBeVisible({ timeout: 60000 });
    await expect(t.locator('#explain')).not.toContainText('Keep to schedule');
    await shot(t, tag + '-class-times');
  };
  const boyIs = async (ids: string[], tag: string) => {
    await b.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => boyHas(b), { timeout: 90000 }).toEqual(ids);
    await expect(b.locator('#studentBar')).toBeVisible({ timeout: 45000 }); await shown(b);
    await expect(b.locator('#gamesArea .game-card[data-game-id="chazara"]').first())[ids.includes('chazara') ? 'toBeVisible' : 'toBeHidden']({ timeout: 30000 });
    await shot(b, tag + '-boy');
  };

  await test.step('1. The old setting says Locked, the new page opens Chazara and Checkers', async () => {
    await put(`${ROW}/access/mode`, 'locked');
    await open('chazara', 'checkers'); await put(SWITCH, true);
    await signInBoy(b);
    await everyScreen(true, /^Chazara, Checkers until \d{1,2}:\d\d [AP]M$/, 'old-locked-new-open');
    await boyIs(['chazara', 'checkers', 'class-pointer', 'multiplayer-center'], 'old-locked-new-open');
    expect(await get(`${ROW}/access/mode`)).toBe('locked');
  });

  await test.step('Daily minutes still count with the new lock on: Checkers is open, but his 1 minute is used', async () => {
    const members = await get(`${ROW}/members`), id = Object.keys(members).find(k => members[k].name === boyName)!;
    const arcade = SCHED.replace(/\/schedule$/, ''), day = policy.dayKey(Date.now());
    const game = async () => { await b.goto(`${SITE}/multiplayer/game.html?game=checkers&classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' }); };
    try {
      await put(`${arcade}/itemAccess/dailyMinutes/checkers`, 1); await put(`${arcade}/gameTime/${day}/${id}/checkers`, 60);
      await game();
      await expect(b.getByText("You've used your 1 minute of Checkers today")).toBeVisible({ timeout: 60000 });
      await shot(b, 'daily-minutes-used-boy');
    } finally { await rest(`${arcade}/gameTime/${day}/${id}`, { method: 'DELETE' }); await rest(`${arcade}/itemAccess/dailyMinutes/checkers`, { method: 'DELETE' }); }
    await game();   // no limit any more: it opens
    await expect(b.locator('body')).toContainText(/Checkers/, { timeout: 60000 }); await shown(b);
    await expect(b.getByText(/used your|closed right now/i).filter({ visible: true })).toHaveCount(0);
  });

  await test.step('2. The old setting says Open, the new page opens nothing', async () => {
    await put(`${ROW}/access/mode`, 'open');
    await open();
    await put(`${REC}/changed`, { at: Date.now(), by: 'Rabbi Test' });
    await everyScreen(false, /^Nothing \(only Class Pointer\)$/, 'old-open-new-closed');
    await boyIs(['class-pointer'], 'old-open-new-closed');
    expect(await get(`${ROW}/access/mode`)).toBe('open');
  });

  await test.step('3. The owner: Class Access and the Home padlock open the same page', async () => {
    await open('chazara');
    o = await newPage(browser);
    await useClass(o);
    await signInAdult(o, owner!, SITE);
    await o.goto(`${SITE}/teacher-home.html?adminPanel=class-access&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect.poll(() => o.frames().some(f => lockPage.test(f.url())), { timeout: 90000 }).toBe(true);
    const pane = o.frame({ url: lockPage })!;
    await expect(pane.locator('#rows .item[data-item="chazara"]')).toHaveAttribute('data-state', 'open', { timeout: 60000 });
    await expect(pane.locator('#emergencyLink')).toBeVisible();
    await shot(o, 'owner-menu-class-access');
    // The Home padlock (the home page keeps it for the owner; the teacher bar's own 🔒 covers it once that bar is there).
    await o.goto(SITE + '/index.html?stay=1', { waitUntil: 'domcontentloaded' });
    await expect(o.locator(`#homeClassSelect option[value="${CLASS}"]`)).toHaveCount(1, { timeout: 60000 });
    await o.locator('#homeClassSelect').evaluate((s: HTMLSelectElement, id) => { s.value = id; s.dispatchEvent(new Event('change')); }, CLASS);
    await o.locator('#homeClassLock').evaluate((x: HTMLElement) => x.click());
    await expect(o.locator('#homeAccessTitle')).toContainText("What's open, when", { timeout: 90000 });
    const inHome = o.frameLocator('#homeAccessFrame');
    await expect(itemOf(inHome, 'chazara')).toHaveAttribute('data-state', 'open', { timeout: 60000 });
    await shot(o, 'owner-home-padlock');
    // Kept apart from the lock: the emergency lock (only looked at) and which tools the class has.
    await o.goto(`${SITE}/admin.html?tab=access&embed=1&part=emergency&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(o.locator('#cpEmergencySwitch')).toBeVisible({ timeout: 60000 });
    await shot(o, 'owner-emergency-lock');
  });

  await test.step('4. A tool switched off for one boy', async () => {
    const members = await get(`${ROW}/members`), id = Object.keys(members).find(k => members[k].name === boyName)!;
    try {
      await put(`${ROW}/members/${id}/toolAccess/chazara`, false);
      await t.goto(`${SITE}/one-lock.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
      await expect(itemOf(t, 'chazara')).toContainText('off for 1 boy', { timeout: 60000 });
      await expect(t.locator('#offBoys')).toContainText(boyName);
      await shot(t, 'one-boy-switched-off');
      await b.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
      await expect.poll(() => boyHas(b), { timeout: 60000 }).toEqual(['chazara', 'class-pointer']);   // open for his class…
      await expect(b.locator('#studentBar')).toBeVisible({ timeout: 45000 }); await shown(b);
      await expect(b.locator('#gamesArea .game-card[data-game-id="chazara"]').first()).toBeHidden();       // …and not for him
      await shot(b, 'one-boy-switched-off-boy');
      expect(await get(`${ROW}/members/${id}/toolAccess/chazara`)).toBe(false);
    } finally { await rest(`${ROW}/members/${id}/toolAccess`, { method: 'DELETE' }); }
  });

  await test.step('The teacher still chooses which tools the class has', async () => {
    await t.goto(`${SITE}/one-lock.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await t.locator('#toolsLink').click({ timeout: 60000 });
    await expect(t.locator('.cp-part h2')).toContainText('Tools for', { timeout: 60000 });
    await expect(t.locator('[data-cp-grant]').first()).toBeVisible();
    await expect(t.locator('.cp-bigswitch')).toBeHidden();
    await shot(t, 'tools-this-class-has');
    // It is a list for the teacher's page, not a lock: a tool that is off the list can still be open for the boys, and the page says so.
    const line = (id: string) => t.locator('.cp-row', { has: t.locator(`[data-cp-grant="${id}"]`) });
    const before = await get(`${ROW}/toolGrants/chazara`);
    try {
      await put(`${ROW}/toolGrants/chazara`, false);
      await t.reload({ waitUntil: 'domcontentloaded' });
      await expect(line('chazara')).toContainText('Boys: open right now, but it may not work or save for them until it is on the list', { timeout: 60000 });
      await expect(line('chazara').locator('[data-cp-grant]')).toContainText('Not on the list');
      await expect(line('halacha')).toContainText('Boys: closed right now');
      await expect(t.locator('#ownerControlPanel')).not.toContainText(/Disabled|Enabled/);
      await shot(t, 'tools-list-off-the-list-yet-open');
      await b.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
      await expect.poll(() => boyHas(b), { timeout: 60000 }).toContain('chazara');   // what the line says is what he has
    } finally { if (before === null) await rest(`${ROW}/toolGrants/chazara`, { method: 'DELETE' }); else await put(`${ROW}/toolGrants/chazara`, before); }
  });

  await test.step('5. The new lock off: the old screens are back, with the old settings as they were', async () => {
    await put(SWITCH, false);
    await t.goto(`${SITE}/admin.html?tab=access&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('.cp-bigswitch [data-cp-big="open"]')).toHaveClass(/\bon\b/, { timeout: 90000 });
    await shot(t, 'new-lock-off-class-access');
    await o.goto(`${SITE}/admin.html?tab=access&panel=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(o.locator('.cp-status').first()).toBeVisible({ timeout: 60000 });
    await expect(o.locator('.cp-bigswitch [data-cp-big="open"], [data-cp-mode="open"]').first()).toBeVisible();
    await shot(o, 'new-lock-off-owner-class-access');
    await t.goto(`${SITE}/multiplayer/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#whatBoysBtn')).toBeVisible({ timeout: 60000 });
    await expect(t.locator('#gameLockStatus')).toHaveText(/\S/); await expect(t.locator('#mcOpenNow')).toBeHidden();
    await shot(t, 'new-lock-off-arcade');
    await t.goto(`${SITE}/class-schedule.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#explain')).toContainText('Keep to schedule', { timeout: 60000 });
    await expect(t.locator('#lockPageLine')).toBeHidden();
  });
});
