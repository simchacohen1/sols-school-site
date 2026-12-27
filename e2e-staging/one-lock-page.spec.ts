import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, signInStudent } from './staging-common';

// One lock, step 3: the settings page "What's open, when" (one-lock.html) and its save (oneLockSave). Since 20 Dec 2026 it is OPEN TO
// EVERY TEACHER for his own classes (it was owner only); boys never.
// The fictional staging owner fills in the run's temporary class: school-day times with whole groups and an exception, Friday
// with no class, an after-school Homework slot, a days-off slot, and Open now for one boy. Everything is read back from the staging
// database, survives a reload, and fits a 1366x768 screen. A boy can read his class's settings but not change them, and the page
// is not for him. The class's own teacher opens it for his class and saves through the server; writing straight to the database is
// still refused. Staging only. FTT_ONELOCK_PREVIEW = the preview address.
// The run's staging database token (process.env.ACCESS_TOKEN) clears this class's oneLock record before and after, because the
// rules let nobody else write there.
const SITE = String(process.env.FTT_ONELOCK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ONELOCK_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_ONELOCK_CLASS || '');
const SHOTS = process.env.FTT_ONELOCK_SHOTS || path.join('staging-results', 'one-lock-page-shots');
const TOKEN = String(process.env.ACCESS_TOKEN || '');
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const AT = `b3Games/workspaces/b3-2026/oneLock/${CLASS}`;
// Step 4: a second temporary class (the CI run makes it, with the first boy only), so one boy is in two classes.
const CLASS2 = String(process.env.FTT_ONELOCK_CLASS2 || '');
const AT2 = `b3Games/workspaces/b3-2026/oneLock/${CLASS2}`;
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS.startsWith('TEST-') || !TOKEN || !owner || !teacher || !boy, 'NOT VERIFIED: run on GitHub (Staging browser tests) with the preview address.');
test.setTimeout(8 * 60 * 1000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
const saved = async () => { const r = await fetch(`${DB}/${AT}.json?access_token=${encodeURIComponent(TOKEN)}`); expect(r.ok).toBe(true); return (await r.json()) as any; };
const rest = (p: string, init?: RequestInit) => fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(TOKEN)}`, init);
// Class times live on the Class times page (step 5: the one place they are set).
const SCHED = (c: string) => `multiplayerCenter/workspaces/b3-2026/classes/${c}/schedule`;
const clear = async () => {
  if (TOKEN && CLASS.startsWith('TEST-')) { await rest(AT, { method: 'DELETE' }); await rest(SCHED(CLASS), { method: 'DELETE' }); }
  if (TOKEN && CLASS2.startsWith('TEST-')) { await rest(AT2, { method: 'DELETE' }); await rest(SCHED(CLASS2), { method: 'DELETE' }); }
};
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri'];
// This class: 8:45–9:15 and 9:30–10:15 every school day, so 9:15–9:30 is its break.
const MY_TIMES = { days: Object.fromEntries(WEEK.map(d => [d, { a: { start: '08:45', end: '09:15' }, b: { start: '09:30', end: '10:15' } }])) };
// New York now: { day: 'sun'..'sat', minute }, and HH:MM for a minute of today (kept inside the day).
const nyNow = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { day: String(p.weekday).toLowerCase().slice(0, 3), minute: Number(p.hour) * 60 + Number(p.minute) };
};
const hhmm = (m: number) => { m = Math.max(0, Math.min(1439, m)); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
test.beforeAll(clear);
test.afterAll(async () => { await clear(); for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

// The weekly schedule is a timetable: School days, Friday, Days off. Class times and recesses of a column; free = before / after school
// (shown with the school days); off = Days off. Everything in a block is changed in its Edit window.
const rows = (page: Page, sec = 'every') => page.locator(sec === 'free' ? '#pane .col[data-sec=every] .block[data-kind=s]' : sec === 'off' ? '#pane .col[data-sec=off] .block' : `#pane .col[data-sec=${sec}] .block:not([data-kind=s])`);
async function edit(page: Page, sec: string, i: number) {
  await rows(page, sec).nth(i).getByRole('button', { name: /^Edit/ }).click();
  await expect(page.locator('#ex')).toBeVisible();
}
const done = async (page: Page) => { await page.locator('#exDone').click(); await expect(page.locator('#ex')).toBeHidden(); };
const pickGroup = async (page: Page, name: string) => { const b = page.locator('#exBody').getByRole('button', { name: `${name}: Open`, exact: true }); await b.click(); await expect(b).toHaveAttribute('aria-pressed', 'true'); };
const says = (page: Page, sec: string, i: number, what: 'open' | 'closed') => rows(page, sec).nth(i).locator(`.says.${what}`);
// In the open Edit window: the block's times.
async function setTimes(page: Page, from: string, to: string) {
  await page.locator('#exBody input[type=time]').nth(0).fill(from);
  await page.locator('#exBody input[type=time]').nth(1).fill(to);
}
// The two parts of the page: Right now and Weekly schedule.
const plan = async (page: Page) => { await page.locator('#planLink').click(); await expect(page.locator('#planLink')).toHaveAttribute('aria-current', 'page', { timeout: 45000 }); await expect(page.locator('#planView')).toBeVisible(); };
const back = async (page: Page) => { await page.locator('#backLink').click(); await expect(page.locator('#rows .grow')).toHaveCount(4, { timeout: 45000 }); };
const group = (page: Page, cat: string) => page.locator(`#rows [data-cat=${cat}]`);
const item = (page: Page, id: string) => page.locator(`#rows .item[data-item="${id}"]`);
// For whom and for how long are chosen at the top; then "Open all" of a group, or "Open" of one item.
const howLong = async (page: Page, minutes: number) => { if (minutes) await page.locator('#nowLong').getByRole('button', { name: `${minutes} min`, exact: true }).click(); };
async function openGroup(page: Page, cat: string, minutes = 0) {
  await howLong(page, minutes);
  await group(page, cat).locator('.ghead').getByRole('button', { name: /^Open all/ }).click();
}
async function closeGroup(page: Page, cat: string) {
  await group(page, cat).locator('.ghead').getByRole('button', { name: /^Close all/ }).click();
  // During a break it asks once more.
  if (await page.locator('#confirm').isVisible()) await page.locator('#confirm').getByRole('button', { name: 'Close it now' }).click();
}
async function pickOne(page: Page, id: string, boyName?: string, minutes = 0) {
  if (boyName === undefined) await page.locator('#nowWho').getByRole('button', { name: 'The whole class' }).click();
  else {
    await page.locator('#nowWho').getByRole('button', { name: 'Some boys…' }).click();
    const chip = boyName ? page.locator('#nowBoys .chip', { hasText: boyName }) : page.locator('#nowBoys .chip').first();
    await expect(chip).toBeVisible({ timeout: 30000 });
    if (await chip.getAttribute('aria-pressed') !== 'true') await chip.click();
  }
  await howLong(page, minutes);
  await item(page, id).getByRole('button', { name: /^Open / }).click();
}
async function save(page: Page) {
  await page.locator('#save').click();
  await expect(page.locator('#status')).toHaveText(/^Saved\./, { timeout: 60000 });
}
const slotsByStart = (day: any) => Object.values(day || {}).sort((a: any, b: any) => a.start.localeCompare(b.start)) as any[];

test('the owner sets the times once, with groups, exceptions, after school and Open now; teachers and boys cannot', async ({ browser }) => {
  const page = await newPage(browser);
  await signInAdult(page, owner!, SITE);
  await page.goto(`${SITE}/one-lock.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#pick')).toHaveValue(CLASS, { timeout: 45000 });
  // The main screen: one big answer (red: closed), four groups, all closed. The switch is off, so it says this is what boys WILL get.
  await expect(page.locator('#bannerTitle')).toHaveText('The site is CLOSED for your boys right now', { timeout: 45000 });
  await expect(page.locator('#banner')).toHaveAttribute('data-state', 'closed');
  await expect(page.locator('#bannerPreview')).toContainText('Not in use yet');
  await expect(page.locator('#notYet')).toBeHidden();   // said once only, in the big answer
  await expect(page.locator('#rows .grow')).toHaveCount(4);
  await expect(page.locator('#rows .ghead h2')).toHaveText(['Davening', 'Learning', 'Learning games', 'Recess games']);
  for (const cat of ['davening', 'tools', 'learning', 'recess']) await expect(group(page, cat)).toHaveAttribute('data-state', 'closed');
  await expect(page.locator('#planView')).toBeHidden();
  await shot(page, 'main-screen-site-closed');
  await plan(page);
  await expect(page.locator('#notYet')).toContainText('Not in use yet');   // on Schedules, the top tag says it
  await expect(page.locator('#pane')).toContainText('This class has no class times yet. Add them here');
  await expect(page.getByRole('link', { name: 'Class times page', exact: true })).toHaveAttribute('href', `class-schedule.html?class=${encodeURIComponent(CLASS)}`);
  await shot(page, 'no-class-times-yet-link-to-class-times');

  await test.step('School days: the class times come from the Class times page; a whole group each, one exception', async () => {
    expect((await rest(SCHED(CLASS), { method: 'PUT', body: JSON.stringify(MY_TIMES) })).ok).toBe(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(rows(page)).toHaveCount(3, { timeout: 45000 });
    // The class times and the recess, in order, each with its time.
    await expect(rows(page).locator('.top b')).toHaveText(['Class time 1', 'Recess', 'Class time 2']);
    await expect(rows(page).locator('.time')).toHaveText(['8:45 am – 9:15 am', '9:15 am – 9:30 am', '9:30 am – 10:15 am']);
    await edit(page, 'every', 0);
    await expect(page.getByLabel('School days: Class time 1 starts')).toHaveValue('08:45');
    await pickGroup(page, 'Davening'); await done(page);
    await edit(page, 'every', 1);
    await expect(page.getByLabel('School days: recess 1 starts')).toHaveValue('09:15');
    await expect(page.getByLabel('School days: recess 1 ends')).toHaveValue('09:30');
    await pickGroup(page, 'Learning'); await done(page);
    await edit(page, 'every', 2);
    await expect(page.getByLabel('School days: Class time 2 ends')).toHaveValue('10:15');
    await pickGroup(page, 'Learning games'); await pickGroup(page, 'Recess games');
    await page.locator('#exBody [data-item=checkers]').click();
    await expect(page.locator('#exBody [data-item=checkers]')).toHaveText(/^✕ Checkers\s*only this is closed$/);
    await shot(page, 'edit-recess-games-open-except-checkers');
    await done(page);
    await expect(says(page, 'every', 2, 'open')).toHaveText('Open: Learning games, Recess games (not Checkers)');
    await expect(says(page, 'every', 2, 'closed')).toHaveText('Closed: Davening, Learning');
    await save(page);
    await expect(page.locator('#changed')).toContainText('Last changed by');
    await shot(page, 'school-days-saved');
    const s = (await saved()).class.every;
    expect(Object.keys(s).sort()).toEqual(['b1', 'p1', 'p2']);
    expect(s.p1.start).toBeUndefined();
    expect(Object.keys(s.p1.open)).toEqual(['davening']);
    expect(Object.keys(s.b1.open)).toEqual(['tools']);   // shown as Learning on the page
    expect(Object.keys(s.p2.open).sort()).toEqual(['learning', 'recess']);
    expect(s.p2.items.checkers.on).toBe(false);
    expect(typeof s.p2.items.checkers.by).toBe('string');
  });

  await test.step('Friday follows the school days, Homework after school, recess on days off', async () => {
    // Every part is on the page at once (owner, 21 Dec 2026): no tabs, no More.
    await expect(page.locator('#pane [data-head]')).toHaveText(['School days', 'Friday', 'Days off']);
    await expect(page.locator('#more')).toHaveCount(0);
    await expect(page.getByRole('tab')).toHaveCount(0);
    await expect(page.getByLabel('Same as school days')).toBeChecked();
    await page.getByRole('button', { name: 'Before and after school: add a time' }).click();
    await setTimes(page, '17:00', '20:00');
    await page.locator('#exBody [data-item=homework]').click();
    await expect(page.locator('#exBody [data-item=homework]')).toHaveText(/^✓ Homework\s*only this is open$/);
    await done(page);
    await expect(rows(page, 'free').nth(0).locator('.top b')).toHaveText('After school');
    await expect(says(page, 'free', 0, 'open')).toHaveText('Open: Homework');
    await expect(page.locator('#pane .col[data-sec=fri] .block[data-kind=s] .says.open')).toHaveText('Open: Homework');   // the same time counts on Friday
    await page.getByRole('button', { name: 'Days off: add a time' }).click();
    await setTimes(page, '10:00', '12:00');
    await pickGroup(page, 'Recess games'); await done(page);
    await save(page);
    await shot(page, 'schedules-every-row-at-once-saved');
    const r = await saved();
    expect(r.class.fri).toBeUndefined();
    expect(slotsByStart(r.free.every)[0]).toMatchObject({ start: '17:00', end: '20:00', items: { homework: { on: true } } });
    expect(slotsByStart(r.free.off)[0]).toMatchObject({ start: '10:00', end: '12:00', open: { recess: { on: true } } });
  });

  await test.step('Main screen: one tap opens a whole group until this time ends, one tap closes it; one game for one boy', async () => {
    await back(page);
    await expect(page.locator('#planView')).toBeHidden();
    await openGroup(page, 'recess');
    await expect(page.locator('#status')).toHaveText(/^Recess games is open until /, { timeout: 60000 });
    await expect(group(page, 'recess')).toHaveAttribute('data-state', 'open', { timeout: 60000 });
    await expect(page.locator('#bannerTitle')).toHaveText('The site is OPEN for your boys right now');
    await expect(page.locator('#bannerList')).toContainText('Recess games');
    await shot(page, 'one-tap-recess-games-open');
    let now = Object.values((await saved()).now || {}) as any[];
    expect(now.length).toBe(1);
    expect(now[0].who).toBe('class');
    expect(Object.keys(now[0].items).length).toBeGreaterThan(12);   // the whole group, more than the old limit of 12
    expect(now[0].items.checkers).toBe(true);
    await closeGroup(page, 'recess');
    await expect(page.locator('#status')).toHaveText(/^Recess games is closed until /, { timeout: 60000 });
    await expect(group(page, 'recess')).toHaveAttribute('data-state', 'closed', { timeout: 60000 });
    // The plan saved above opens Homework every day 5–8 pm (after school) and Recess games 10–12 on days off. The answer at the
    // top follows that plan, so what it should say depends on the time this test runs (it failed at 5:38 pm on 21 Dec 2026).
    const at = nyNow();
    const dayOff = at.day === 'sat' || at.day === 'sun';   // the time after school is for school days only; days off have their own
    if (!dayOff && at.minute >= 17 * 60 && at.minute < 20 * 60) {
      await expect(page.locator('#bannerTitle')).toHaveText('The site is OPEN for your boys right now');
      await expect(page.locator('#bannerList')).toContainText('Homework');
      await expect(page.locator('#bannerList')).not.toContainText('Recess games');
    } else if (!((at.day === 'sat' || at.day === 'sun') && at.minute >= 600 && at.minute < 720)) {
      await expect(page.locator('#bannerTitle')).toHaveText('The site is CLOSED for your boys right now');
    }
    now = Object.values((await saved()).now || {}) as any[];
    expect(now.length).toBe(1);   // the newer tap replaced the older one
    expect(now[0].items.checkers).toBe(false);
    await rest(AT + '/now', { method: 'DELETE' });
    await pickOne(page, 'tic-tac-toe', '');
    await expect(page.locator('#status')).toHaveText(/^(Checkers|Tic Tac Toe) is open .*until .+\.$/, { timeout: 60000 });
    await expect(page.locator('#bannerList')).not.toContainText('12:00 AM');
    now = Object.values((await saved()).now || {}) as any[];
    expect(now.length).toBe(1);
    expect(now[0].who).toBe('boys');
    expect(Object.keys(now[0].boys).length).toBe(1);
    expect(now[0].items).toEqual({ 'tic-tac-toe': true });
    expect(now[0].until).toBeGreaterThan(Date.now());
    // It is listed at the bottom with its End now.
    await expect(page.locator('#active')).toContainText('Open: Tic Tac Toe');
    await shot(page, 'one-game-for-one-boy-listed');
    await page.locator('#active').getByRole('button', { name: /^End now: Tic Tac Toe/ }).click();
    await expect(page.locator('#status')).toHaveText('Ended. Back to the schedule.', { timeout: 60000 });
    await expect(page.locator('#active')).toContainText('The weekly schedule decides');
    // One item closes without closing its group, and End now for the whole class puts it back (owner, 25 Dec 2026).
    await page.locator('#nowWho').getByRole('button', { name: 'The whole class' }).click();
    await openGroup(page, 'recess');
    await expect(group(page, 'recess')).toHaveAttribute('data-state', 'open', { timeout: 60000 });
    await item(page, 'checkers').getByRole('button', { name: 'Close Checkers' }).click();
    await expect(item(page, 'checkers')).toHaveAttribute('data-state', 'closed', { timeout: 60000 });
    await expect(group(page, 'recess')).toHaveAttribute('data-state', 'some');
    await expect(item(page, 'ludo')).toHaveAttribute('data-state', 'open');
    await shot(page, 'one-item-closed-group-still-open');
    await page.locator('#active .by[data-on=true]').getByRole('button', { name: /^End now/ }).click();
    await expect(item(page, 'ludo')).toHaveAttribute('data-state', 'closed', { timeout: 60000 });
    await rest(AT + '/now', { method: 'DELETE' });
    expect((await saved()).now).toBeFalsy();
  });

  // Owner, 20 Dec 2026: the button and the message said "until midnight tonight" while the row said the class's real end.
  await test.step('During a class time: the row, the message and the button all say when that class time ends', async () => {
    const now = nyNow(), end = Math.min(now.minute + 40, 1439);
    const label = `${((Math.floor(end / 60) + 11) % 12) + 1}:${String(end % 60).padStart(2, '0')} ${end < 720 ? 'AM' : 'PM'}`;
    expect((await rest(SCHED(CLASS), { method: 'PUT', body: JSON.stringify({ days: { [now.day]: { a: { start: hhmm(now.minute - 10), end: hhmm(end) } } } }) })).ok).toBe(true);
    await rest(AT + '/now', { method: 'DELETE' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(group(page, 'recess')).toHaveAttribute('data-state', 'closed', { timeout: 60000 });
    // The choice: the class's end first (chosen already), then the minutes.
    await expect(page.locator('#nowLong').getByRole('button')).toHaveText([`Until this class ends · ${label}`, '5 min', '10 min', '15 min', '20 min']);
    await expect(page.locator('#nowLong .toEnd')).toHaveAttribute('aria-pressed', 'true');
    await shot(page, 'for-how-long-at-the-top');
    expect((await saved()).now).toBeFalsy();
    // 10 minutes: the message and the row say the time it closes, and that is what is saved.
    const before = Date.now();
    await openGroup(page, 'recess', 10);
    await expect(page.locator('#status')).toHaveText(/^Recess games is open until /, { timeout: 60000 });
    const ten = (Object.values((await saved()).now) as any[])[0];
    expect(ten.until).toBeGreaterThanOrEqual(before + 595000);
    expect(ten.until).toBeLessThanOrEqual(Date.now() + 605000);
    const tenLabel = new Date(ten.until).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
    await expect(page.locator('#status')).toHaveText(`Recess games is open until ${tenLabel}.`);
    await expect(group(page, 'recess')).toContainText(`until ${tenLabel}`, { timeout: 60000 });
    await shot(page, 'open-for-10-minutes-row-says-until');
    await closeGroup(page, 'recess');
    await expect(group(page, 'recess')).toHaveAttribute('data-state', 'closed', { timeout: 60000 });
    // One game for one boy, 5 minutes.
    await rest(AT + '/now', { method: 'DELETE' });
    await pickOne(page, 'checkers', '', 5);
    await expect(page.locator('#status')).toHaveText(/^(Checkers|Tic Tac Toe) is open .*until .+\.$/, { timeout: 60000 });
    const five = (Object.values((await saved()).now) as any[])[0];
    expect(five.who).toBe('boys');
    expect(Math.abs(five.until - five.at - 300000)).toBeLessThan(1000);
    await rest(AT + '/now', { method: 'DELETE' });
    await page.locator('#nowWho').getByRole('button', { name: 'The whole class' }).click();
    await openGroup(page, 'recess');
    await expect(page.locator('#status')).toHaveText(`Recess games is open until ${label}.`, { timeout: 60000 });
    await expect(group(page, 'recess')).toContainText(`until ${label}`, { timeout: 60000 });
    await expect(page.locator('#nowLong').getByRole('button', { name: `Until this class ends · ${label}`, exact: true })).toBeVisible();
    await shot(page, 'end-time-is-the-class-end');
    await closeGroup(page, 'recess');
    await expect(page.locator('#status')).toHaveText(`Recess games is closed until ${label}.`, { timeout: 60000 });
    await rest(AT + '/now', { method: 'DELETE' });
    expect((await rest(SCHED(CLASS), { method: 'PUT', body: JSON.stringify(MY_TIMES) })).ok).toBe(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(group(page, 'recess')).toHaveAttribute('data-state', 'closed', { timeout: 60000 });
  });

  await test.step('Step 4: a boy in two classes. Open now does not reach him in the other class\'s hours, and a clash gets a heads-up', async () => {
    expect(CLASS2.startsWith('TEST-')).toBe(true);
    const members = await (await rest(`b3Games/workspaces/b3-2026/classes/${CLASS2}/members`)).json() as any;
    const both = Object.values(members || {}).map((m: any) => String(m && m.name || ''))[0];
    expect(both).toBeTruthy();
    const now = nyNow(), by = { at: 1, by: 'Rabbi Second' };
    const inMyHours = WEEK.includes(now.day) && now.minute >= 8 * 60 + 45 && now.minute < 10 * 60 + 15;
    if (inMyHours) { test.info().annotations.push({ type: 'NOT VERIFIED', description: 'step 4: this class meets now (8:45–10:15), rerun outside those hours' }); return; }
    // The second class meets right now (today only, on its Class times page), and keeps Checkers locked in free time today, all day long.
    expect((await rest(SCHED(CLASS2), { method: 'PUT', body: JSON.stringify({ days: { [now.day]: { a: { start: hhmm(now.minute - 5), end: hhmm(now.minute + 30) } } } }) })).ok).toBe(true);
    const put = (v: unknown) => rest(AT2, { method: 'PUT', body: JSON.stringify(v) }).then(r => expect(r.ok).toBe(true));
    await put({ class: { [now.day]: { p1: { open: { tools: Object.assign({ on: true }, by) } } } } });
    await pickOne(page, 'checkers', both);
    await expect(page.locator('#status')).toHaveText(new RegExp(`^${both} has class in .+ until .+, so Open now would not reach him\\. During its own class time, .+ decides\\.$`), { timeout: 60000 });
    await shot(page, 'open-now-refused-other-class-time');
    expect((await saved()).now).toBeFalsy();
    await pickOne(page, 'checkers');
    await expect(page.locator('#status')).toHaveText(/^(Checkers|Tic Tac Toe) is open .*until .+\.$/, { timeout: 60000 });
    await expect(page.locator('#notes')).toBeVisible();
    await expect(page.locator('#notesList')).toContainText(`${both}: not reached. He has class in `);
    await shot(page, 'open-now-heads-up-one-boy-not-reached');
    await rest(AT + '/now', { method: 'DELETE' });
    // Clash: the second class no longer meets today; it keeps Checkers locked all day as free time.
    await rest(SCHED(CLASS2), { method: 'DELETE' });
    await put({ free: { [now.day]: { s1: { start: '00:00', end: '23:59', early: true, items: { checkers: Object.assign({ on: false }, by) } } } } });
    await pickOne(page, 'checkers');
    await expect(page.locator('#status')).toHaveText(/^(Checkers|Tic Tac Toe) is open .*until .+\.$/, { timeout: 60000 });
    await expect(page.locator('#notesList')).toContainText(`${both}: `);
    await expect(page.locator('#notesList')).toContainText(', Rabbi Second has Checkers locked at that same free time. The newest choice wins.');
    const fits = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);
    expect(fits).toBe(true);
    await shot(page, 'clash-heads-up-other-class-locked-checkers');
    await page.locator('#notesClose').click();
    await expect(page.locator('#notes')).toBeHidden();
    await rest(AT + '/now', { method: 'DELETE' });
    await rest(AT2, { method: 'DELETE' });
  });

  await test.step('Set once: still there after a reload, and the page fits a 1366x768 screen', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#rows .grow')).toHaveCount(4, { timeout: 45000 });
    await plan(page);
    await expect(rows(page)).toHaveCount(3, { timeout: 45000 });
    await expect(says(page, 'every', 2, 'open')).toHaveText('Open: Learning games, Recess games (not Checkers)');
    const fits = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1);
    expect(fits).toBe(true);
    await shot(page, 'after-reload-still-set');
  });

  await test.step('Open to teachers: the class\'s own teacher opens his class and saves through the server, never straight to the database', async () => {
    const t = await newPage(browser);
    await signInAdult(t, teacher!, SITE);
    await t.goto(`${SITE}/one-lock.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#pickBox')).toContainText(/Temp Test/, { timeout: 45000 });
    await expect(t.locator('#rows .grow')).toHaveCount(4);
    await expect(t.locator('#bannerTitle')).toHaveText(/The site is (CLOSED|OPEN) for your boys right now/, { timeout: 45000 });
    await expect(t.locator('#switchBox')).toBeHidden();   // the owner's switch is the owner's only
    await shot(t, 'teacher-opens-the-page-for-his-class');
    // What a teacher sees, step by step: one tap on a row, the small window for some boys, and Schedules.
    await openGroup(t, 'recess');
    await expect(group(t, 'recess')).toHaveAttribute('data-state', 'open', { timeout: 60000 });
    await expect(t.locator('#bannerTitle')).toHaveText('The site is OPEN for your boys right now');
    await shot(t, 'teacher-tapped-recess-games-site-open');
    await closeGroup(t, 'recess');
    await expect(group(t, 'recess')).toHaveAttribute('data-state', 'closed', { timeout: 60000 });
    await rest(AT + '/now', { method: 'DELETE' });
    // Every item is on the one screen, with its icon, name and state; "Some boys…" shows the boys, and nothing opens until one is chosen.
    for (const id of ['shorashim', 'chazara', 'gematria', 'dreidel-battle', 'checkers']) { await expect(item(t, id)).toBeInViewport(); await expect(item(t, id).locator('.ic')).toBeVisible(); }
    await expect(t.locator('#nowWho').getByRole('button', { name: 'The whole class' })).toHaveAttribute('aria-pressed', 'true');
    await expect(t.locator('#nowBoys')).toBeHidden();
    await t.locator('#nowWho').getByRole('button', { name: 'Some boys…' }).click();
    await expect(item(t, 'checkers').getByRole('button')).toBeDisabled();
    await expect(t.locator('#nowBoys .chip').first()).toBeVisible({ timeout: 30000 });
    await t.locator('#nowBoys .chip').first().click();
    await expect(item(t, 'checkers').getByRole('button')).toBeEnabled();
    await shot(t, 'teacher-some-boys');
    await plan(t);
    await expect(rows(t)).toHaveCount(3, { timeout: 45000 });
    await shot(t, 'teacher-schedules-page');
    await back(t);
    expect((await saved()).now).toBeFalsy();
    const status = await t.evaluate(async c => {
      const w = window as any, token = await w.firebase.auth().currentUser.getIdToken();
      const url = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/oneLockSave';
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ classId: c, action: 'openNow', who: 'class', items: ['checkers'] }) });
      return r.status;
    }, CLASS);
    expect(status).toBe(200);
    await rest(AT + '/now', { method: 'DELETE' });
    const direct = await t.evaluate(async at => { try { await (window as any).firebase.database().ref(at + '/now/x').set({ who: 'class' }); return 'written'; } catch (e: any) { return String(e && e.code || e); } }, AT);
    expect(direct).toMatch(/PERMISSION_DENIED|permission/i);
    expect((await saved()).now).toBeFalsy();
  });

  await test.step('A boy reads his class\'s settings but cannot change them, and the page is not for him', async () => {
    const kid = await newPage(browser);
    await signInStudent(kid, boy!, SITE);
    const read = await kid.evaluate(async at => { try { const s = await (window as any).firebase.database().ref(at).once('value'); return s.exists() ? 'read' : 'empty'; } catch (e: any) { return String(e && e.code || e); } }, AT);
    expect(read).toBe('read');
    const write = await kid.evaluate(async at => { try { await (window as any).firebase.database().ref(at + '/free').set(null); return 'written'; } catch (e: any) { return String(e && e.code || e); } }, AT);
    expect(write).toMatch(/PERMISSION_DENIED|permission/i);
    await kid.goto(`${SITE}/one-lock.html`, { waitUntil: 'domcontentloaded' });
    await expect(kid.locator('#status')).toHaveText('This page is for teachers.', { timeout: 45000 });
    await expect(kid.locator('#rows')).toBeHidden();
    await shot(kid, 'boy-cannot-use-the-page');
  });
  // Owner, 21 Dec 2026: add, remove and change class times and breaks right on Schedules; one place keeps the times, so the
  // Class times page shows the same. Each time keeps its own choices when the times move.
  await test.step('Class times and breaks changed right on Schedules, saved where the Class times page keeps them', async () => {
    expect((await rest(SCHED(CLASS), { method: 'PUT', body: JSON.stringify(MY_TIMES) })).ok).toBe(true);
    await page.goto(`${SITE}/one-lock.html?class=${encodeURIComponent(CLASS)}&page=plan`, { waitUntil: 'domcontentloaded' });
    await expect(rows(page)).toHaveCount(3, { timeout: 45000 });
    await expect(says(page, 'every', 2, 'open')).toHaveText('Open: Learning games, Recess games (not Checkers)');
    // Add a class time: 10 minutes after the last one, so a break comes between.
    await page.getByRole('button', { name: 'School days: add a class time' }).click();
    await expect(page.getByLabel('School days: Class time 3 starts')).toHaveValue('10:25');
    await expect(page.getByLabel('School days: Class time 3 ends')).toHaveValue('11:10');
    await done(page);
    await expect(rows(page)).toHaveCount(5);
    // Make the first recess longer: Class time 2 now starts at 9:40.
    await edit(page, 'every', 1);
    await page.getByLabel('School days: recess 1 ends').fill('09:40');
    await done(page);
    await expect(rows(page).nth(2).locator('.time')).toHaveText('9:40 am – 10:15 am');
    // Remove Class time 1: the old Class time 2 (with its recess games and Checkers) is now Class time 1.
    await edit(page, 'every', 0);
    await page.getByRole('button', { name: 'Remove this time' }).click();
    await expect(page.locator('#ex')).toBeHidden();
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).nth(0).locator('.time')).toHaveText('9:40 am – 10:15 am');
    await expect(says(page, 'every', 0, 'open')).toHaveText('Open: Learning games, Recess games (not Checkers)');
    await expect(page.locator('#pane [data-head=every]')).toHaveText('School days •');
    await shot(page, 'class-times-changed-right-here-not-saved-yet');
    await save(page);
    await shot(page, 'class-times-changed-right-here-saved');
    // The ONE place the times are kept: Monday to Thursday changed, Friday as it was, Keep to schedule as it was.
    const sched = await (await rest(SCHED(CLASS))).json() as any;
    for (const d of ['mon', 'tue', 'wed', 'thu']) expect(sched.days[d]).toEqual({ a: { start: '09:40', end: '10:15' }, b: { start: '10:25', end: '11:10' } });
    expect(sched.days.fri).toEqual(MY_TIMES.days.fri);
    expect(sched.enabled).toBe(false);
    // The choices moved with their time.
    const every = (await saved()).class.every;
    expect(Object.keys(every.p1.open).sort()).toEqual(['learning', 'recess']);
    expect(every.p1.items.checkers.on).toBe(false);
    expect(every.p2).toBeUndefined();
    expect(every.b1).toBeUndefined();
    // The Class times page shows the same times.
    await page.goto(`${SITE}/class-schedule.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#now')).toContainText('Mon 9:40 am – 10:15 am, 10:25 am – 11:10 am', { timeout: 45000 });
    await shot(page, 'class-times-page-shows-the-same-times');
  });
  // Owner, 24 Dec 2026 (Testing class): only Monday had class times, so Thursday was a day off and everything was closed, while every
  // School days row showed Open. Now both pages say it, and one tap gives all four days the same times.
  await test.step('Times on one school day only: the page says the other days are days off, and one tap fixes it', async () => {
    const today = new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long' });
    const only = today === 'Monday' ? 'tue' : 'mon', onlyName = today === 'Monday' ? 'Tuesday' : 'Monday';
    const on = { on: true, at: Date.now(), by: 'Test' }, all = { open: { davening: on, tools: on, learning: on, recess: on } };
    expect((await rest(SCHED(CLASS), { method: 'PUT', body: JSON.stringify({ enabled: true, days: { [only]: { a: { start: '00:05', end: '23:50' } } } }) })).ok).toBe(true);
    expect((await rest(AT, { method: 'PUT', body: JSON.stringify({ class: { every: { p1: all } } }) })).ok).toBe(true);
    await page.goto(`${SITE}/one-lock.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#bannerTitle')).toHaveText('The site is CLOSED for your boys right now', { timeout: 45000 });
    await expect(page.locator('#bannerList')).toHaveText(`Today (${today}) has no class times, so it counts as a day off. Only Class Pointer works.`);
    await shot(page, 'closed-says-today-is-a-day-off');
    await plan(page);
    const note = page.locator('#pane .col[data-sec=every]');
    await expect(note).toContainText(`These times are for ${onlyName} only.`, { timeout: 45000 });
    await expect(note).toContainText('have no class times, so they are days off.');
    await shot(page, 'schedules-says-which-days-are-days-off');
    await page.getByRole('button', { name: 'School days: use these times Monday to Thursday' }).click();
    await expect(note).not.toContainText('days off');
    await save(page);
    const days = (await (await rest(SCHED(CLASS))).json() as any).days;
    for (const d of ['mon', 'tue', 'wed', 'thu']) expect(Object.values(days[d])).toEqual([{ start: '00:05', end: '23:50' }]);
    expect(days.fri).toBeFalsy();
    await shot(page, 'schedules-same-times-monday-to-thursday');
    if (['Monday', 'Tuesday', 'Wednesday', 'Thursday'].includes(today)) {
      await back(page);
      await expect(page.locator('#bannerTitle')).toHaveText('The site is OPEN for your boys right now', { timeout: 60000 });
      await shot(page, 'open-after-the-fix');
    }
  });
});
