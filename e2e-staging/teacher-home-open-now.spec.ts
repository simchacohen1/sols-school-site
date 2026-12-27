import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Owner, 22 Dec 2026: Teacher Home still showed the old lock bar (Keep to schedule / Locked / Open, Close until recess, close the
// whole site) while the new lock was on. Now one line says what is open, with Change. A teacher and a boy, on this run's own class:
//   1. New lock off: the old bar shows, as before.
//   2. New lock on: the old bar is gone, the line says what is open and until when, and Change opens "What's open, when".
//   3. Opening a group in the ⚡ panel shows in the line as soon as the panel is closed.
//   4. The old settings do nothing for the boy while the new lock is on: "Locked" closes nothing, "Open" opens nothing.
//   5. Stop all still works with the new lock on (Follow the Teacher ends), and leaves the locks alone.
// The new lock is switched on ONLY for this run's own fictional class (oneLockSwitch/testClasses/<TEST-...>). Run on GitHub.
const SITE = String(process.env.FTT_OPENNOW_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_OPENNOW_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_OPENNOW_SHOTS || path.join('staging-results', 'open-now-shots');
const CLASS = String(process.env.FTT_OPENNOW_CLASS || '');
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
test.skip(!SITE || !CLASS.startsWith('TEST-') || !TOKEN || !teacher, 'NOT VERIFIED: run on GitHub (Staging browser tests) with the preview address.');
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
// A boy of this run's class, signed in to it.
async function signInBoy(page: Page) {
  const names = Object.values((await get(`${ROW}/members`)) || {}).map((m: any) => String(m && m.name || ''));
  const boy = credentials!.studentAccounts.find(s => names.includes(s.name));
  expect(boy, 'a boy of this class has fictional staging credentials').toBeTruthy();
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

test('Teacher Home: the old lock bar only while the new lock is off; on = one "What\'s open now" line; Stop all works', async ({ browser }) => {
  const now = nyNow();
  await put(SCHED, { days: { [now.day]: { a: { start: hhmm(now.minute - 10), end: hhmm(now.minute + 40) } } } });
  const t = await newPage(browser);
  await signInAdult(t, teacher!, SITE);
  const old = t.locator('#thClassChoice .cch'), extras = t.locator('#thClassChoice .cch-now'), line = t.locator('#thOpenNow'), text = t.locator('#thOpenNowText');

  await test.step('1. New lock off: the old bar, as before', async () => {
    await openHome(t);
    await expect(old).toBeVisible({ timeout: 60000 });
    await expect(line).toBeHidden();
    await shot(t, 'new-lock-off-old-bar');
  });

  await test.step('2. New lock on: one line with what is open, and Change', async () => {
    await put(REC, { class: { [now.day]: { p1: { items: { chazara: yes(), checkers: yes() } } } }, changed: { at: Date.now(), by: 'Rabbi Test' } });
    await put(SWITCH, true);
    await openHome(t);
    await expect(text).toHaveText(/^Chazara, Checkers until \d{1,2}:\d\d [AP]M$/, { timeout: 60000 });
    await expect(old).toBeHidden(); await expect(extras).toBeHidden();
    await expect(t.locator('#fttQuickHost .ftt-boys-status')).toBeHidden();   // the same words are not shown twice
    await expect(t.locator('#thStopAll')).toBeVisible();
    // Nothing overlaps the line, and the page does not scroll.
    const over = await t.evaluate(() => {
      const r = document.getElementById('thOpenNow')!.getBoundingClientRect();
      const hit = Array.from(document.querySelectorAll('.th-top, .th-side, #thWaiting, #thHomeBox')).filter(e => { const x = e.getBoundingClientRect(); return x.width > 0 && x.left < r.right - 1 && r.left < x.right - 1 && x.top < r.bottom - 1 && r.top < x.bottom - 1; }).map(e => e.id || e.className);
      return { hit, scroll: document.documentElement.scrollHeight - innerHeight };
    });
    expect(over.hit).toEqual([]); expect(over.scroll).toBeLessThanOrEqual(1);
    await shot(t, 'new-lock-on-one-line');
    await t.locator('#thOpenNowChange').click();
    await expect(t).toHaveURL(new RegExp(`one-lock\\.html\\?class=${CLASS}`), { timeout: 30000 });
    await expect(t.locator('#rows .grow')).toHaveCount(4, { timeout: 45000 });
    await shot(t, 'change-opens-whats-open-when');
  });

  await test.step('3. A group opened in the ⚡ panel is in the line as soon as the panel closes', async () => {
    await openHome(t);
    await expect(text).toHaveText(/Checkers/, { timeout: 60000 });
    await t.locator('#fttTeacherQuickLock').click();
    const recess = t.frameLocator('#fttTeacherQuickModal iframe[src*="one-lock.html"]').locator('#rows [data-cat=recess]');
    await expect(recess).toHaveAttribute('data-state', 'some', { timeout: 60000 });
    await recess.getByRole('button', { name: /^Open all/ }).click();
    await expect(recess).toHaveAttribute('data-state', 'open', { timeout: 60000 });
    await t.locator('#fttTeacherQuickLock').evaluate((b: HTMLElement) => b.click());   // the same button closes the panel
    await expect(t.locator('#fttTeacherQuickModal')).toBeHidden();
    await expect(text).toHaveText(/Recess games/, { timeout: 15000 });
    await shot(t, 'line-after-opening-recess-games');
  });

  await test.step('4. The old settings do nothing for a boy while the new lock is on', async () => {
    await put(REC, { class: { [now.day]: { p1: { items: { chazara: yes() } } } }, changed: { at: Date.now(), by: 'Rabbi Test' } });
    const b = await newPage(browser);
    await signInBoy(b);
    for (const mode of ['open', 'locked']) {
      await put(`${ROW}/access/mode`, mode);
      await b.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
      await expect.poll(() => boyHas(b), { timeout: 60000 }).toEqual(['chazara', 'class-pointer']);
      await expect(b.locator('#gamesArea .game-card[data-game-id="chazara"]').first()).toBeVisible({ timeout: 30000 });
      await shot(b, 'boy-old-setting-' + mode + '-changes-nothing');
    }
  });

  await test.step('5. Stop all works with the new lock on, and leaves the lock alone', async () => {
    const before = await get(REC);
    await put(`${ROW}/access/followTeacher`, { mode: 'locked', destination: 'chazara', revision: 'test-' + Date.now() });
    await t.locator('#thStopAll').click();
    await expect.poll(async () => (await get(`${ROW}/access/followTeacher`))?.mode, { timeout: 45000 }).toBe('independent');
    expect(await get(REC)).toEqual(before);
    expect(await get(`${ROW}/access/mode`)).toBe('locked');
  });

  await test.step('The new lock off again: the old bar is back', async () => {
    await put(SWITCH, false);
    await openHome(t);
    await expect(old).toBeVisible({ timeout: 60000 });
    await expect(line).toBeHidden();
  });
});
