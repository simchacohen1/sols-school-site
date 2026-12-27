import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// One lock, step 6 (owner, 20 Dec 2026: the new lock goes on for every class): the boys' pages, the home page, the Arcade and the
// teacher bar follow the new lock, and show exactly what the server checks.
//   1. Nothing set: everything is closed for the boy (Class Pointer is not a tile), a tool page is covered.
//   2. His teacher opens Chazara and Checkers in this class time: the home page shows Chazara and the Arcade, the Chazara page opens,
//      the Arcade lists Checkers only, and the server lets him start Checkers but not Dreidel Battle. The teacher bar shows 🔒 and
//      what is open; Teacher Home links "What's open, when"; the page says "In use" and shows the owner his switch.
//   3. A boy in TWO classes: during his other class's time only that class decides. It opened Shorashim: he sees Shorashim, and this
//      class's Open now for Checkers does not reach him.
//   4. The new lock off for this class: the pages go back to the old locks.
// The new lock is switched on ONLY for this run's own fictional class (oneLockSwitch/testClasses/<TEST-...>), never for the staging
// school, and the owner's site switch is shown but never pressed. Run on GitHub (Staging browser tests). Fictional accounts only.
const SITE = String(process.env.FTT_ONELOCKBOYS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ONELOCKBOYS_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_ONELOCKBOYS_SHOTS || path.join('staging-results', 'one-lock-boys-shots');
const CLASS = String(process.env.FTT_ONELOCKBOYS_CLASS || '');
const CLASS2 = String(process.env.FTT_ONELOCKBOYS_CLASS2 || '');
const TOKEN = String(process.env.ACCESS_TOKEN || '');
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const WS = 'b3-2026';
const SWITCH = `b3Games/workspaces/${WS}/oneLockSwitch/testClasses/${CLASS}`;
const REC = (c: string) => `b3Games/workspaces/${WS}/oneLock/${c}`;
const SCHED = (c: string) => `multiplayerCenter/workspaces/${WS}/classes/${c}/schedule`;
const GAME_SWITCHES = (c: string) => `multiplayerCenter/workspaces/${WS}/classes/${c}/disabledGames`;
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
// The fictional teacher the CI run makes this class's teacher (teacher.alef).
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS.startsWith('TEST-') || !CLASS2.startsWith('TEST-') || !TOKEN || !owner || !teacher, 'NOT VERIFIED: run on GitHub (Staging browser tests) with the preview address.');
test.setTimeout(18 * 60 * 1000);   // one step waits out a real "5 min"

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const rest = (p: string, init?: RequestInit) => fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(TOKEN)}`, init);
const put = async (p: string, v: unknown) => expect((await rest(p, { method: 'PUT', body: JSON.stringify(v) })).ok).toBe(true);
const del = (p: string) => rest(p, { method: 'DELETE' });
const clear = async () => {
  if (!TOKEN || !CLASS.startsWith('TEST-') || !CLASS2.startsWith('TEST-')) return;
  for (const p of [SWITCH, REC(CLASS), REC(CLASS2), SCHED(CLASS), SCHED(CLASS2), GAME_SWITCHES(CLASS)]) await del(p);
};
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.dismiss().catch(() => undefined));   // never confirm anything (the owner's switch above all)
  return page;
}
test.beforeAll(clear);
test.afterAll(async () => { await clear(); for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

// New York now and HH:MM of a minute today (kept inside the day).
const nyNow = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { day: String(p.weekday).toLowerCase().slice(0, 3), minute: Number(p.hour) * 60 + Number(p.minute) };
};
const hhmm = (m: number) => { m = Math.max(0, Math.min(1439, m)); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const yes = () => ({ on: true, at: Date.now(), by: 'Rabbi Test' });
const changed = () => ({ at: Date.now(), by: 'Rabbi Test' });
// A class time running now (today only), on the Class times page.
const meetsNow = (c: string) => { const now = nyNow(); return put(SCHED(c), { days: { [now.day]: { a: { start: hhmm(now.minute - 10), end: hhmm(now.minute + 40) } } } }); };

// The boy who is in both temporary classes (the CI run puts the first boy in both), signed in to THIS run's class.
async function signInBoy(page: Page) {
  const members = await (await rest(`b3Games/workspaces/${WS}/classes/${CLASS2}/members`)).json() as any;
  const name = Object.values(members || {}).map((m: any) => String(m && m.name || ''))[0];
  const boy = credentials!.studentAccounts.find(s => s.name === name);
  expect(boy, 'the boy in both classes has fictional staging credentials').toBeTruthy();
  const className = String(await (await rest(`b3Games/workspaces/${WS}/classes/${CLASS}/name`)).json() || '');
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: className, exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  const claims = await page.evaluate(async () => (await (window as any).firebase.auth().currentUser.getIdTokenResult()).claims);
  expect(claims.b3ClassId).toBe(CLASS);
  return String(claims.b3StudentId);
}
// Teacher pages ask "Which class?" once (same as class-timer-teacher-home.spec.ts).
async function answerClassQuestion(page: Page) {
  const gate = page.locator('#b3ClassGate');
  for (let i = 0; i < 24; i++) {
    if (await gate.isVisible().catch(() => false)) {
      await gate.locator('select').selectOption(CLASS);
      await gate.getByRole('button', { name: 'Open this class' }).click();
      await gate.waitFor({ state: 'detached', timeout: 30000 });
      await page.waitForLoadState('domcontentloaded');
      i = 12;
    }
    await page.waitForTimeout(500);
  }
}
// What the home page's one lock says (null = the old locks decide).
const homeLock = (page: Page) => page.evaluate(() => { const l = (window as any).B3StudentLock; const s = l && l.oneLock && l.oneLock(); return s ? { on: s.on, open: s.open } : null; });
const tile = (page: Page, id: string) => page.locator(`#gamesArea .game-card[data-game-id="${id}"]`).first();
async function arcadeCall(page: Page, data: Record<string, unknown>) {
  return page.evaluate(async d => {
    const w = window as any;
    if (!w.firebase.functions) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://www.gstatic.com/firebasejs/12.15.0/firebase-functions-compat.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    try { await w.firebase.app().functions('us-central1').httpsCallable('multiplayerGameAction')(d); return { ok: true, message: '' }; }
    catch (e: any) { return { ok: false, message: String(e?.message || e) }; }
  }, Object.assign({ workspaceId: WS, classId: CLASS }, data));
}

test('the boys\' pages, the Arcade and the teacher bar follow the new lock; a boy in two classes; switch off goes back', async ({ browser }) => {
  const page = await newPage(browser);
  const boyId = await signInBoy(page);
  await meetsNow(CLASS);
  await put(SWITCH, true);

  await test.step('1. Nothing set: everything is closed for him; a tool page is covered', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect.poll(() => homeLock(page), { timeout: 60000 }).toEqual({ on: true, open: ['class-pointer'] });
    await expect(page.locator('#lockedCard')).toBeVisible({ timeout: 30000 });
    await expect(page.locator('#lockedTitle')).toHaveText('Nothing is open right now');
    await shot(page, 'home-nothing-open-by-default');
    await page.goto(SITE + '/chazara/index.html', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/closed right now|Locked by your teacher/).first()).toBeVisible({ timeout: 60000 });
    await shot(page, 'chazara-page-closed');
  });

  // Owner, 22 Dec 2026 (live bug): B3 ET's 6:30-8:45 AM time in "After school" stayed closed, because it waited for the school day to end.
  await test.step('Before school: a time before his first class opens what the plan says, on his page and on the teacher\'s', async () => {
    const now = nyNow();
    if (now.minute < 15 || now.minute > 1439 - 60) { test.info().annotations.push({ type: 'NOT VERIFIED', description: 'before school: too close to midnight' }); return; }
    await put(SCHED(CLASS), { days: { [now.day]: { a: { start: hhmm(now.minute + 30), end: hhmm(now.minute + 55) } } } });
    await put(REC(CLASS), { free: { [['sat', 'sun'].includes(now.day) ? now.day : 'every']: { s1: { start: hhmm(now.minute - 10), end: hhmm(now.minute + 30), open: { tools: yes(), learning: yes() } } } }, changed: changed() });
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect.poll(async () => { const o = (await homeLock(page))?.open || []; return [o.includes('chazara'), o.includes('shorashim'), o.includes('checkers')]; }, { timeout: 60000 }).toEqual([true, true, false]);
    await expect(tile(page, 'chazara')).toBeVisible({ timeout: 30000 });
    await shot(page, 'boy-before-school-learning-open');
    const t = await newPage(browser);
    await signInAdult(t, teacher!, SITE);
    await t.goto(`${SITE}/one-lock.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
    for (const [cat, state] of [['tools', 'open'], ['learning', 'open'], ['recess', 'closed']]) await expect(t.locator(`#rows [data-cat=${cat}]`)).toHaveAttribute('data-state', state, { timeout: 60000 });
    await shot(t, 'teacher-before-school-learning-open');
    await meetsNow(CLASS);
  });

  await test.step('2. His teacher opens Chazara and Checkers in this class time: the pages show exactly that', async () => {
    await put(REC(CLASS), { class: { [nyNow().day]: { p1: { items: { chazara: yes(), checkers: yes() } } } }, changed: changed() });
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect.poll(async () => (await homeLock(page))?.open?.slice().sort(), { timeout: 60000 }).toEqual(['chazara', 'checkers', 'class-pointer', 'multiplayer-center']);
    await expect(tile(page, 'chazara')).toBeVisible({ timeout: 30000 });
    await expect(page.locator('#lockedCard')).toBeHidden();
    await shot(page, 'home-shows-only-what-is-open');
    await page.goto(SITE + '/chazara/index.html', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/closed right now|Locked by your teacher/)).toHaveCount(0, { timeout: 60000 });
    await page.waitForTimeout(3000);
    await expect(page.getByText(/closed right now|Locked by your teacher/)).toHaveCount(0);
    await shot(page, 'chazara-page-open');
    await page.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Checkers', { exact: true }).first()).toBeVisible({ timeout: 60000 });
    await expect(page.getByText('Dreidel Battle', { exact: true })).toHaveCount(0);
    await shot(page, 'arcade-lists-checkers-only');
    // The page and the server agree.
    const battle = await arcadeCall(page, { action: 'create', gameKey: 'dreidel-battle' });
    expect(battle.ok).toBe(false);
    expect(battle.message).toMatch(/closed right now/i);
    const checkers = await arcadeCall(page, { action: 'create', gameKey: 'checkers' });
    expect(checkers.message).not.toMatch(/closed right now/i);
    await arcadeCall(page, { action: 'cleanup' }).catch(() => undefined);
  });

  await test.step('The teacher side: 🔒 on the teacher bar with what is open, the link on Teacher Home, "In use" on the page', async () => {
    const t = await newPage(browser);
    await signInAdult(t, teacher!, SITE);
    await t.goto(`${SITE}/teacher-home.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
    await answerClassQuestion(t);
    const pick = t.locator('#homeClassPick');
    await expect(pick.locator(`option[value="${CLASS}"]`)).toHaveCount(1, { timeout: 60000 });
    await pick.selectOption(CLASS);
    await expect(t.getByRole('link', { name: /What's open, when/ }).first()).toBeVisible({ timeout: 60000 });
    const bolt = t.locator('#fttTeacherQuickLock, #fttHomeBoysBtn').filter({ hasText: '🔒' }).first();
    await expect(bolt).toBeVisible({ timeout: 60000 });
    await expect(t.locator('#thOpenNow')).toHaveText(/What's open now:.*Chazara.*Checkers.*Change/, { timeout: 60000 });   // Teacher Home says it in its own line
    await expect(t.locator('#thSide [data-side="whats-open"] svg rect')).toHaveCount(1);   // the padlock drawing, not the bolt
    await shot(t, 'teacher-home-link-and-teacher-bar');
    // The panel the button opens has the lock in its title too.
    await bolt.click();
    await expect(t.locator('#fttTeacherQuickModal')).toContainText("🔒 What's open, when", { timeout: 30000 });
    await expect(t.frameLocator('#fttTeacherQuickModal iframe[src*="one-lock.html"]').locator('#rows .grow')).toHaveCount(4, { timeout: 60000 });
    await shot(t, 'teacher-bar-panel-with-the-lock');
    await t.goto(`${SITE}/one-lock.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#title')).toHaveText("🔒 What's open, when", { timeout: 60000 });
    await expect(t.locator('#fttBoysStatus, #fttHomeBoysStatus').filter({ hasText: /Open: .*Chazara|Open: .*Checkers/ }).first()).toBeVisible({ timeout: 60000 });   // other pages keep the small tag
    await expect(t.locator('#switchBox')).toBeHidden();   // the teacher has no site switch
    // The simple page's one line and group buttons show what the server says is open right now.
    await expect(t.locator('#bannerTitle')).toHaveText('The site is OPEN for your boys right now', { timeout: 60000 });
    await expect(t.locator('#bannerPreview')).toBeHidden();   // in use: no "not in use yet" line
    await expect(t.locator('#rows .grow')).toHaveCount(4);
    await shot(t, 'teacher-page-in-use');
    // The owner sees his switch for the whole site (off on staging); it is never pressed here.
    const o = await newPage(browser);
    await signInAdult(o, owner!, SITE);
    await o.goto(`${SITE}/one-lock.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
    await expect(o.locator('#bannerTitle')).toHaveText('The site is OPEN for your boys right now', { timeout: 60000 });
    await expect(o.locator('#bannerPreview')).toBeHidden();
    await expect(o.locator('#switchBtn')).toHaveText('Turn on the new lock');
    await shot(o, 'owner-page-with-site-switch');
  });

  // Owner, 21 Dec 2026 (live bug): the Arcade's old per-game "Lock game for students" switches kept games shut after a group was opened.
  await test.step('Opening Recess games opens every game in it, also games switched off one by one in the Arcade', async () => {
    await put(GAME_SWITCHES(CLASS), { checkers: true, 'dreidel-battle': true, 'connect-four': true, gematria: true });
    const t = await newPage(browser);
    await signInAdult(t, teacher!, SITE);
    await t.goto(`${SITE}/one-lock.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
    const recess = t.locator('#rows [data-cat=recess]');
    await expect(recess).toHaveAttribute('data-state', /some|closed/, { timeout: 60000 });
    await recess.getByRole('button', { name: /^Open all/ }).click();
    await expect(recess).toHaveAttribute('data-state', 'open', { timeout: 60000 });
    await shot(t, 'teacher-opens-recess-games');
    // The recess games' per-game locks are off; Gematria (a learning game) keeps its lock.
    await expect.poll(async () => (await rest(GAME_SWITCHES(CLASS))).json(), { timeout: 30000 }).toEqual({ gematria: true });
    for (const game of ['checkers', 'dreidel-battle', 'connect-four']) {
      const r = await arcadeCall(page, { action: 'create', gameKey: game });
      expect(r.message, game).not.toMatch(/turned this game off|closed right now|not opened/i);
      await arcadeCall(page, { action: 'cleanup' }).catch(() => undefined);
    }
    await page.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Dreidel Battle', { exact: true }).first()).toBeVisible({ timeout: 60000 });
    await shot(page, 'arcade-shows-every-recess-game');
    await del(REC(CLASS) + '/now');
  });

  // Owner, 22 Dec 2026: "open for 5 minutes". His page is left alone the whole time: it opens, and closes by itself.
  await test.step('Open for 5 minutes: his open page follows, and it closes by itself after 5 minutes', async () => {
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    const has = async () => ((await homeLock(page))?.open || []).includes('dreidel-battle');
    await expect.poll(() => homeLock(page), { timeout: 60000 }).toBeTruthy();
    await expect.poll(has, { timeout: 60000 }).toBe(false);
    const t = await newPage(browser);
    await signInAdult(t, teacher!, SITE);
    await t.goto(`${SITE}/one-lock.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
    const recess = t.locator('#rows [data-cat=recess]');
    await expect(recess).toHaveAttribute('data-state', /some|closed/, { timeout: 60000 });
    await t.locator('#nowLong').getByRole('button', { name: '5 min', exact: true }).click();
    await recess.getByRole('button', { name: /^Open all/ }).click();
    await expect(recess).toHaveAttribute('data-state', 'open', { timeout: 60000 });
    const until = (Object.values(await (await rest(REC(CLASS) + '/now')).json()) as any[])[0].until as number;
    await expect.poll(has, { timeout: 60000 }).toBe(true);
    await shot(page, 'boy-open-for-5-minutes');
    await page.waitForTimeout(Math.max(0, until - Date.now() - 20000));
    expect(await has(), 'still open 20 seconds before the end').toBe(true);
    await expect.poll(has, { timeout: 60000 }).toBe(false);
    expect(Date.now()).toBeGreaterThanOrEqual(until - 1000);
    await shot(page, 'boy-closed-by-itself-after-5-minutes');
    await expect(recess).not.toHaveAttribute('data-state', 'open', { timeout: 30000 });
    await shot(t, 'teacher-row-after-5-minutes');
    await del(REC(CLASS) + '/now');
    await meetsNow(CLASS);
  });

  await test.step('3. A boy in two classes: during his other class\'s time only that class decides', async () => {
    await del(SCHED(CLASS));                       // this class is not meeting now: free time for it
    await meetsNow(CLASS2);                          // his other class meets now
    const until = Date.now() + 30 * 60 * 1000;
    await put(REC(CLASS2), { class: { [nyNow().day]: { p1: { items: { shorashim: yes() } } } }, changed: changed() });
    await put(REC(CLASS), { now: { n1: { who: 'class', items: { checkers: true }, at: Date.now(), until, by: 'Rabbi Test' } }, changed: changed() });
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect.poll(async () => (await homeLock(page))?.open?.slice().sort(), { timeout: 60000 }).toEqual(['class-pointer', 'multiplayer-center', 'shorashim']);   // Shorashim is an Arcade game, so the Arcade opens with it
    await expect(tile(page, 'shorashim')).toBeVisible({ timeout: 30000 });
    await expect(tile(page, 'chazara')).toBeHidden();
    await shot(page, 'two-classes-the-other-class-decides-now');
    const checkers = await arcadeCall(page, { action: 'create', gameKey: 'checkers' });
    expect(checkers.ok).toBe(false);
    expect(checkers.message).toMatch(/closed right now/i);
    void boyId;
  });

  await test.step('4. The new lock off: the pages go back to the old locks', async () => {
    await del(SWITCH);
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => homeLock(page), { timeout: 90000 }).toBeNull();
    await expect(page.locator('#lockedTitle')).not.toHaveText('Nothing is open right now');
    await shot(page, 'switch-off-back-to-old-locks');
  });
});
