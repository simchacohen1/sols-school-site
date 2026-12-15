import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Class timer on TEACHER HOME's class bar (regression 2026-12-15: at 0:00 the menu could not be opened, the red 0:00 stayed).
// Fictional accounts and the run's OWN temporary class only. The teacher always clicks on the DIGITS of the button:
//   running, paused and time's up -> the menu opens and stays open, with Start new, +1 min and Stop ->
//   at time's up: +1 min starts it again; Start new 2 min replaces it (the boy sees it) -> Stop ->
//   time's up left alone clears by itself after 1 minute, for the teacher, the boy and in the database.
// Run on GitHub with students=5 (fresh boys only in this run's class), which sets FTT_CLASSTIMER_BOYS. Not in one run with
// class-timer.spec.ts: a run has one class, and a class has one timer.
const SITE = String(process.env.FTT_CLASSTIMER_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CLASSTIMER_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_CLASSTIMER_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_CLASSTIMER_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_CLASSTIMER_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_CLASSTIMER_SHOTS || path.join('staging-results', 'class-timer-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const teacherAccount = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !teacherAccount || !FRESH?.boys.length || !CLASS, 'NOT VERIFIED: run on GitHub with students=5 (needs FTT_CLASSTIMER_PREVIEW and fresh boys)');
test.setTimeout(12 * 60 * 1000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, 'home-' + String(n).padStart(2, '0') + '-' + name + '.png') }); };
async function newPage(browser: Browser, contexts: BrowserContext[]) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(45000);   // a step that cannot be done fails by itself, not after the whole test's time
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signInBoy(page: Page, s: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(s.name);
  await page.locator('#classPinInput').fill(s.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

// Teacher pages ask "Which class?" once (the page behind it is inert until answered); same as class-site-switch.spec.ts.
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

test('Teacher Home: the timer menu opens at any time, also at 0:00, and time\'s up clears after 1 minute', async ({ browser }) => {
  const contexts: BrowserContext[] = [];
  try {
    const boy = await newPage(browser, contexts);
    const teacher = await newPage(browser, contexts);
    await signInBoy(boy, FRESH!.boys[0]);
    const strip = boy.locator('#b3ClassTimerStrip');
    const boySeconds = async () => {
      const m = ((await strip.locator('.b3t-time').textContent().catch(() => '')) || '').match(/(\d+):(\d\d)/);
      return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
    };

    await signInAdult(teacher, teacherAccount!, SITE);
    await teacher.goto(`${SITE}/teacher-home.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
    await answerClassQuestion(teacher);
    const pick = teacher.locator('#homeClassPick');
    await expect(pick.locator(`option[value="${CLASS}"]`)).toHaveCount(1, { timeout: 60000 });
    await pick.selectOption(CLASS);
    const btn = teacher.locator('#fttQuickHost #fttTeacherQuickTimer'), digits = btn.locator('.ftt-timer-left');
    const panel = teacher.locator('#fttClassTimerPanel'), plus = teacher.locator('#fttClassTimerPlus'), stop = teacher.locator('#fttClassTimerStop');
    await expect(btn, 'the timer is in Teacher Home\'s class bar').toBeVisible({ timeout: 60000 });

    // A click on the digits opens the menu, it stays open, and everything is in it and inside the window.
    const closeMenu = async () => { await panel.locator('.ct-x').click(); await expect(panel).toBeHidden(); };
    const openOnDigits = async (state: string) => {
      await expect(btn).toHaveAttribute('data-state', state);
      await expect(panel).toBeHidden();
      await digits.click();
      await teacher.waitForTimeout(1300);   // longer than two repaints
      await expect(panel, `menu stays open (${state})`).toBeVisible();
      for (const m of [1, 2, 3, 5, 10]) await expect(panel.locator(`[data-minutes="${m}"]`)).toBeVisible();
      await expect(teacher.locator('#fttClassTimerCustomStart')).toBeVisible();
      await expect(plus).toBeEnabled();
      await expect(stop).toBeEnabled();
      const box = (await panel.boundingBox())!, size = teacher.viewportSize()!;
      expect(box.y + box.height, 'menu fits the window').toBeLessThanOrEqual(size.height);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width);
      expect(await panel.evaluate(p => p.scrollHeight - p.clientHeight), 'nothing to scroll in the menu').toBeLessThanOrEqual(1);
    };
    const timesUp = () => expect(btn).toHaveAttribute('data-state', 'done', { timeout: 80000 });

    await btn.click();
    await expect(panel).toBeVisible();
    await panel.locator('[data-minutes="1"]').click();
    await expect(strip).toBeVisible({ timeout: 30000 });
    await closeMenu();
    await openOnDigits('running');
    await shot(teacher, 'teacher-menu-while-running');
    await teacher.locator('#fttClassTimerPause').click();
    await expect(btn).toHaveAttribute('data-state', 'paused', { timeout: 15000 });
    await closeMenu();
    await openOnDigits('paused');
    await shot(teacher, 'teacher-menu-while-paused');
    await teacher.locator('#fttClassTimerPause').click();
    await expect(btn).toHaveAttribute('data-state', 'running', { timeout: 15000 });
    await closeMenu();

    // Time's up: the red 0:00 opens the menu. +1 min starts it again.
    await timesUp();
    await expect(digits).toHaveText('0:00');
    await openOnDigits('done');
    await expect(strip).toContainText("Time's up!");
    await shot(teacher, 'teacher-menu-at-times-up');
    await shot(boy, 'boy-times-up');
    await plus.click();
    await expect(btn).toHaveAttribute('data-state', 'running', { timeout: 15000 });
    await expect.poll(boySeconds, { timeout: 20000, message: 'the boy sees the extra minute' }).toBeGreaterThan(30);
    await closeMenu();

    // Time's up again: Start new (2 min) replaces it at once.
    await timesUp();
    await openOnDigits('done');
    await teacher.locator('#fttClassTimerLabel').fill('Second timer');
    await panel.locator('[data-minutes="2"]').click();
    await expect(btn).toHaveAttribute('data-state', 'running', { timeout: 15000 });
    await expect.poll(boySeconds, { timeout: 20000, message: 'the boy sees the new 2 minutes' }).toBeGreaterThan(90);
    await expect(strip).toContainText('Second timer');
    await shot(teacher, 'teacher-new-timer-started-from-times-up');
    await shot(boy, 'boy-sees-new-timer');

    // Custom replaces a running timer too; Stop takes it away.
    await teacher.locator('#fttClassTimerCustom').fill('4');
    await teacher.locator('#fttClassTimerCustomStart').click();
    await expect.poll(boySeconds, { timeout: 20000, message: 'the boy sees the custom 4 minutes' }).toBeGreaterThan(200);
    await stop.click();
    await expect(strip).toBeHidden({ timeout: 20000 });
    await expect(btn).toHaveAttribute('data-state', 'none');

    // Left alone, time's up clears by itself after 1 minute everywhere.
    await panel.locator('[data-minutes="1"]').click();
    await expect(strip).toBeVisible({ timeout: 30000 });
    await closeMenu();
    await timesUp();
    const at = Date.now();
    await teacher.waitForTimeout(45000);
    await expect(btn, 'still shown before the minute is over').toHaveAttribute('data-state', 'done');
    await expect(btn).toHaveAttribute('data-state', 'none', { timeout: 25000 });
    expect(Date.now() - at).toBeLessThan(70000);
    await expect(digits).toBeHidden();
    await expect(strip).toBeHidden({ timeout: 5000 });
    await expect.poll(() => teacher.evaluate(async p => (await (window as any).firebase.database().ref(p).once('value')).val(), `classTimer/b3-2026/${CLASS}`), { timeout: 15000 }).toBeNull();
    await shot(teacher, 'teacher-times-up-cleared-by-itself');
    await shot(boy, 'boy-strip-gone-by-itself');
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined);
  }
});
