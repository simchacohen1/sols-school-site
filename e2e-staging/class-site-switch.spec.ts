import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Teacher Home: the big "Boys can use the site: ON / OFF" switch on the class bar (class-site-switch.js).
// One tap locks the class (the fresh test boy's open tool shows "Your class is locked"), one tap unlocks it (he gets back in),
// no pop-up. It follows the live state: a lock made somewhere else (Class Access, the same server action) flips it to OFF by itself.
// Staging only: the fictional TEST-ALEF teacher and the run's own fresh boys class (students=5 on GitHub, FTT_SITESWITCH_BOYS).
// FTT_SITESWITCH_PREVIEW = the preview address (the workflow passes it).
const SITE = String(process.env.FTT_SITESWITCH_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SITESWITCH_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_SITESWITCH_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_SITESWITCH_BOYS, 'utf8')) as { classId: string; className: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
const SHOTS = process.env.FTT_SITESWITCH_SHOTS || path.join('staging-results', 'class-site-switch-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string } | undefined);
const boy = FRESH ? FRESH.boys[0] : null;
test.skip(!SITE || !CLASS || !teacherAccount || !boy, 'NOT VERIFIED: run on GitHub with students=5 (fresh boys) and the staging preview address.');
test.setTimeout(6 * 60 * 1000);

const TOOL = 'word-bank';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const popups: string[] = [];
test.afterAll(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

async function newPage(browser: Browser, width = 1366, height = 768) {
  const ctx = await browser.newContext({ viewport: { width, height }, timezoneId: 'America/New_York' });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => { popups.push(d.message()); d.dismiss().catch(() => undefined); });
  return page;
}
async function signInTeacher(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth && !!(window as any).B3SiteSettings, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
}
async function signInBoy(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: FRESH!.className });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const classMode = (page: Page, mode: 'locked' | 'open') => page.evaluate(async ({ cls, mode }) => {
  await (window as any).B3SiteSettings.manageClassAccessAction(cls, 'platform', { mode });
}, { cls: CLASS, mode });
const accessNow = (page: Page) => page.evaluate(async cls => {
  const db = (window as any).firebase.database(), base = 'b3Games/workspaces/b3-2026/classes/' + cls;
  return { mode: (await db.ref(base + '/access/mode').once('value')).val(), siteEnabled: (await db.ref(base + '/siteEnabled').once('value')).val() };
}, CLASS);
async function boySees(page: Page, want: 'open' | 'locked') {
  await page.goto(`${SITE}/${TOOL}/index.html`, { waitUntil: 'domcontentloaded' });
  const title = page.locator('#b3-gate-overlay #b3GateTitle');
  if (want === 'locked') { await expect(title).toHaveText(/locked/i, { timeout: 45000 }); return; }
  await expect.poll(async () => (await page.locator('#b3-gate-overlay').isVisible().catch(() => false)) ? 'cover' : 'open', { timeout: 45000 }).toBe('open');
  await page.waitForTimeout(3000);
  await expect(page.locator('#b3-gate-overlay')).toBeHidden();
}

// Teacher pages ask "Which class?" once (the page behind it is inert until answered): answer it with the test class.
async function answerClassQuestion(page: Page) {
  const gate = page.locator('#b3ClassGate');
  for (let i = 0; i < 24; i++) {
    if (await gate.isVisible().catch(() => false)) {
      await gate.locator('select').selectOption(CLASS);
      await gate.getByRole('button', { name: 'Open this class' }).click();
      await gate.waitFor({ state: 'detached', timeout: 30000 });
      await page.waitForLoadState('domcontentloaded');
      i = 12;   // it can come back once after the page reloads with the class: keep looking a little longer
    }
    await page.waitForTimeout(500);
  }
  await expect(gate).toHaveCount(0);
}

test('Teacher Home switch: one tap OFF locks the boy out, one tap ON lets him back in, and it follows locks made elsewhere', async ({ browser }) => {
  const teacher = await newPage(browser);
  await signInTeacher(teacher);
  const boyPage = await newPage(browser, 1100, 760);
  // The boy signs in while the class is open (a locked class keeps new sign-ins out).
  await classMode(teacher, 'open');
  await signInBoy(boyPage);
  // The tool the boy will try is open in the teacher's normal list (What can the boys use?).
  const panel = await teacher.context().newPage();
  await panel.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}&view=panel`, { waitUntil: 'domcontentloaded' });
  const toolSwitch = panel.locator(`[data-switch="${TOOL}"]`);
  await expect(toolSwitch).toBeVisible({ timeout: 60000 });
  if ((await toolSwitch.getAttribute('aria-checked')) !== 'true') await toolSwitch.click();
  await expect(toolSwitch).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
  await panel.close();
  await boySees(boyPage, 'open');

  await teacher.goto(SITE + '/teacher-home.html?class=' + encodeURIComponent(CLASS), { waitUntil: 'domcontentloaded' });
  await answerClassQuestion(teacher);
  const pick = teacher.locator('#homeClassPick');
  await expect(pick.locator(`option[value="${CLASS}"]`)).toHaveCount(1, { timeout: 60000 });
  await pick.selectOption(CLASS);
  const sw = teacher.locator('#classSiteSwitch');
  await expect(sw).toBeVisible({ timeout: 30000 });
  await expect(sw).toHaveAttribute('data-state', 'on', { timeout: 30000 });
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect(teacher.locator('#classSiteSwitchWord')).toHaveText('ON');
  await shot(teacher, 'teacher-home-switch-ON-green');

  // Everything in the top bar has its own space (no two items overlap: logo, class name, quick buttons, the switch, the buttons
  // on the right), at a laptop, a small laptop and a Chromebook size.
  const barOverlaps = () => teacher.evaluate(() => {
    const items = Array.from(document.querySelectorAll('.th-top .th-brand, .th-top .th-classpick, .th-top #fttQuickHost button, .th-top #fttQuickHost .ftt-boys-status, .th-top #classSiteSwitch, .th-top .th-actions > *'))
      .filter(e => (e as HTMLElement).offsetParent !== null && e.getBoundingClientRect().width > 0);
    const name = (e: Element) => (e as HTMLElement).id || String(e.className);
    const out: string[] = [];
    items.forEach((x, i) => items.slice(i + 1).forEach(y => {
      if (x.contains(y) || y.contains(x)) return;
      const r = x.getBoundingClientRect(), q = y.getBoundingClientRect();
      if (r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) out.push(name(x) + ' / ' + name(y));
    }));
    const vw = document.documentElement.clientWidth;
    items.forEach(e => { const r = e.getBoundingClientRect(); if (r.left < -1 || r.right > vw + 1) out.push(name(e) + ' is off the screen'); });
    return out;
  });
  for (const [w, h] of [[1366, 768], [1280, 800], [1024, 700]] as const) {
    await teacher.setViewportSize({ width: w, height: h });
    await teacher.waitForTimeout(400);
    expect(await barOverlaps(), `top bar at ${w}x${h}`).toEqual([]);
    await shot(teacher, `teacher-home-top-bar-${w}x${h}`);
  }
  await teacher.setViewportSize({ width: 1366, height: 768 });
  const top = await teacher.locator('.th-top').boundingBox();
  const box = await sw.boundingBox();
  expect(box && top && box.y >= top.y && box.y + box.height <= top.y + top.height + 1).toBeTruthy();   // inside the top bar

  // One tap OFF: no pop-up, red at once, saved, and the boy is locked out.
  await answerClassQuestion(teacher);
  await sw.click();
  await expect(sw).toHaveAttribute('data-state', 'off', { timeout: 5000 });
  await expect(teacher.locator('#classSiteSwitchWord')).toHaveText('OFF');
  await expect.poll(async () => (await accessNow(teacher)).mode, { timeout: 30000 }).toBe('locked');
  await shot(teacher, 'teacher-home-switch-OFF-red');
  await boySees(boyPage, 'locked');
  await shot(boyPage, 'boy-sees-class-locked');

  // One tap ON: green, saved, the boy is back in.
  await sw.click();
  await expect(sw).toHaveAttribute('data-state', 'on', { timeout: 5000 });
  await expect.poll(async () => accessNow(teacher), { timeout: 30000 }).toEqual({ mode: 'open', siteEnabled: true });
  await boySees(boyPage, 'open');
  await shot(boyPage, 'boy-back-in-after-ON');

  // Live: a lock made elsewhere (Class Access / the same server action) turns the switch OFF by itself, and back ON.
  const other = await teacher.context().newPage();
  await other.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await other.waitForFunction(() => !!(window as any).B3SiteSettings && !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
  await classMode(other, 'locked');
  await expect(sw).toHaveAttribute('data-state', 'off', { timeout: 30000 });
  await shot(teacher, 'switch-follows-lock-made-elsewhere');
  await classMode(other, 'open');
  await expect(sw).toHaveAttribute('data-state', 'on', { timeout: 30000 });
  await other.close();

  // With class schedules on the site: when class time is over the switch shows OFF ("Outside class time") and cannot be turned on;
  // removing the schedule brings it back to ON.
  if (await teacher.evaluate(() => !!(window as any).B3ClassSchedule)) {
    const setSchedule = (value: unknown) => teacher.evaluate(async ({ cls, value }) => {
      await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/schedule').set(value);
    }, { cls: CLASS, value });
    const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const ny = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' }).format(new Date());
    const tomorrow = days[(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(ny) + 1) % 7];
    try {
      await setSchedule({ enabled: true, days: { [tomorrow]: { a: { start: '13:00', end: '14:00' } } } });
      await expect(sw).toHaveAttribute('data-reason', 'closed-schedule', { timeout: 30000 });
      await expect(sw).toHaveAttribute('data-state', 'off');
      await expect(sw).toBeDisabled();
      await expect(teacher.locator('#classSiteSwitchSub')).toHaveText('Outside class time');
      await shot(teacher, 'switch-OFF-outside-class-time');
    } finally { await setSchedule(null); }
    await expect(sw).toHaveAttribute('data-state', 'on', { timeout: 30000 });
  }
  expect(popups).toEqual([]);   // one tap, never a pop-up
});
