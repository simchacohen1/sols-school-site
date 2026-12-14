import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Class timer, end to end on a staging preview, fictional accounts and the run's OWN temporary class only:
//   the TEST-ALEF teacher opens Class Pointer for the class -> ⏱ in its top bar -> label "Finish page 7" + 1 min ->
//   two fresh boys (one on Gematria, one on the student home) see the countdown strip with the label at the top ->
//   Pause (both show paused, not counting) -> Resume -> +1 min (time goes up) -> Stop (strip gone) ->
//   1 min again, run to 0: "Time's up!" flashes, the boy with sound on gets the beep, the boy who muted does not.
//   A boy cannot start or change the timer. The strip never makes the boys' pages scroll at 1366x768.
// Needs the classTimer database rule (HIGH RISK PR) on the staging database.
// Run on GitHub with students=5 (fresh boys only in this run's class; the first two are used), which sets FTT_CLASSTIMER_BOYS.
const SITE = String(process.env.FTT_CLASSTIMER_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CLASSTIMER_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_CLASSTIMER_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_CLASSTIMER_BOYS, 'utf8')) as { classId: string; className: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_CLASSTIMER_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_CLASSTIMER_SHOTS || path.join('staging-results', 'class-timer-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !teacherAccount || boys.length < 2 || !CLASS, 'NOT VERIFIED: run on GitHub with students=5 (needs FTT_CLASSTIMER_PREVIEW and fresh boys)');
test.setTimeout(9 * 60 * 1000);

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
const strip = (p: Page) => p.locator('#b3ClassTimerStrip');
const seconds = async (p: Page) => {
  const t = (await strip(p).locator('.b3t-time').textContent().catch(() => '')) || '';
  const m = t.match(/(\d+):(\d\d)/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
};
// True when the page scrolls with the strip but did not scroll without it (strip, its room and any shrink-to-fit taken away).
const stripMakesScroll = (page: Page) => page.evaluate(() => {
  const html = document.documentElement, se = document.scrollingElement || html, s = document.getElementById('b3ClassTimerStrip');
  const scrolls = () => se.scrollHeight > innerHeight + 2;
  if (!s || !scrolls()) return false;
  const keep = { zoom: document.body.style.zoom, pad: html.style.paddingTop, box: html.style.boxSizing, display: s.style.display };
  s.style.display = 'none'; document.body.style.zoom = ''; html.style.paddingTop = ''; html.style.boxSizing = '';
  const without = scrolls();
  s.style.display = keep.display; document.body.style.zoom = keep.zoom; html.style.paddingTop = keep.pad; html.style.boxSizing = keep.box;
  return !without;
});

// What is really drawn at the countdown's spot: "visible" alone does not notice a full-screen cover on top of the strip.
const stripOnTop = (page: Page) => page.evaluate(() => {
  const t = document.querySelector('#b3ClassTimerStrip .b3t-time');
  if (!t) return 'no strip';
  const r = t.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return hit && hit.closest('#b3ClassTimerStrip') ? 'on top' : 'covered by ' + (hit ? hit.tagName + (hit.id ? '#' + hit.id : '') : 'nothing');
});

test('teacher runs a class timer from Class Pointer; two boys see it, pause, +1, stop, Time\'s up with beep and mute', async ({ browser }) => {
  const teacher = await newPage(browser);
  const boyA = await newPage(browser);
  const boyB = await newPage(browser);
  try {
    await signInBoy(boyA, boys[0]);
    await signInBoy(boyB, boys[1]);
    await boyA.goto(SITE + '/gematria/index.html', { waitUntil: 'domcontentloaded' });
    await boyB.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(boyB.locator('#studentBar')).toBeVisible({ timeout: 45000 });

    await signInAdult(teacher, teacherAccount!, SITE);
    await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?class=${CLASS}&dashboard=teacher`, { waitUntil: 'domcontentloaded' });
    const timerBtn = teacher.locator('.cp-topbar #fttTeacherQuickTimer');
    await expect(timerBtn, 'the ⏱ button is in Class Pointer\'s top bar').toBeVisible({ timeout: 60000 });
    await timerBtn.click();
    const panel = teacher.locator('#fttClassTimerPanel');
    await expect(panel).toBeVisible();
    await teacher.locator('#fttClassTimerLabel').fill('Finish page 7');
    await shot(teacher, 'teacher-timer-panel-presets');
    await panel.locator('[data-minutes="1"]').click();
    await expect(teacher.locator('#fttClassTimerPause')).toBeVisible({ timeout: 20000 });
    await expect(timerBtn).toHaveAttribute('data-state', 'running');

    // Both boys see the countdown with the label, at the very top, without scrolling.
    for (const [boy, name] of [[boyA, 'gematria'], [boyB, 'home']] as const) {
      await expect(strip(boy), `boy on ${name} sees the strip`).toBeVisible({ timeout: 30000 });
      await expect(strip(boy)).toContainText('Finish page 7');
      expect(await seconds(boy)).toBeGreaterThan(30);
      const box = await strip(boy).boundingBox();
      expect(box && Math.round(box.y)).toBe(0);
      expect(await stripMakesScroll(boy), `the strip makes ${name} scroll at 1366x768`).toBe(false);
      await expect.poll(() => stripOnTop(boy), { timeout: 5000, message: `nothing covers the strip on ${name}` }).toBe('on top');
    }
    await shot(boyA, 'boy1-gematria-sees-countdown');
    await shot(boyB, 'boy2-home-sees-countdown');
    await shot(teacher, 'teacher-timer-running');

    // A boy cannot start, change or stop the timer (database rule).
    const boyWrite = await boyA.evaluate(async (path) => {
      try { await (window as any).firebase.database().ref(path).set({ state: 'running', endsAt: Date.now() + 60000, durationMs: 60000, label: 'hack', runId: 'boyboy123', at: Date.now(), by: 'x' }); return 'written'; }
      catch (e: any) { return String(e && (e.code || e.message)); }
    }, `classTimer/b3-2026/${CLASS}`);
    expect(boyWrite, 'a boy is refused').not.toBe('written');

    // Pause: both boys show paused and it does not count down.
    await teacher.locator('#fttClassTimerPause').click();
    await expect(strip(boyA)).toHaveAttribute('data-state', 'paused', { timeout: 20000 });
    await expect(strip(boyB)).toHaveAttribute('data-state', 'paused', { timeout: 20000 });
    await expect(strip(boyA)).toContainText('(paused)');
    const pausedAt = await seconds(boyA);
    await boyA.waitForTimeout(3000);
    expect(await seconds(boyA)).toBe(pausedAt);
    await shot(boyA, 'boy1-sees-paused');

    // Resume, then +1 min.
    await teacher.locator('#fttClassTimerPause').click();
    await expect(strip(boyA)).toHaveAttribute('data-state', 'running', { timeout: 20000 });
    const before = await seconds(boyB);
    await teacher.locator('#fttClassTimerPlus').click();
    await expect.poll(() => seconds(boyB), { timeout: 20000, message: '+1 min reaches the boys' }).toBeGreaterThan(before + 45);
    await shot(boyB, 'boy2-after-plus-one-minute');

    // Stop: the strip goes away.
    await teacher.locator('#fttClassTimerStop').click();
    await expect(strip(boyA)).toBeHidden({ timeout: 20000 });
    await expect(strip(boyB)).toBeHidden({ timeout: 20000 });
    await shot(boyA, 'boy1-strip-gone-after-stop');

    // Boy B mutes; a new 1-minute timer runs to 0.
    await expect(teacher.locator('#fttClassTimerLabel')).toBeVisible({ timeout: 10000 });
    await teacher.locator('#fttClassTimerLabel').fill('Pencils down');
    await panel.locator('[data-minutes="1"]').click();
    await expect(strip(boyB)).toBeVisible({ timeout: 30000 });
    await strip(boyB).locator('.b3t-mute').click();
    await expect(strip(boyB).locator('.b3t-mute')).toHaveAttribute('aria-pressed', 'true');
    // Boy A touched the page, so his browser lets the beep play.
    await boyA.mouse.click(683, 400);
    await expect(strip(boyA)).toContainText("Time's up!", { timeout: 90000 });
    await expect(strip(boyA)).toHaveAttribute('data-flash', '');
    expect(await stripOnTop(boyA), "Time's up! is not hidden").toBe('on top');
    await shot(boyA, 'boy1-times-up-flashing');
    await expect(strip(boyB)).toContainText("Time's up!", { timeout: 15000 });
    expect(await stripOnTop(boyB), "Time's up! is not hidden").toBe('on top');
    await shot(boyB, 'boy2-times-up-muted');
    await expect.poll(() => boyA.evaluate(() => (window as any).__b3ClassTimerBeeps || 0), { timeout: 10000, message: 'boy with sound on hears the beep' }).toBe(1);
    expect(await boyB.evaluate(() => (window as any).__b3ClassTimerBeeps || 0), 'the boy who muted hears nothing').toBe(0);
    await expect(teacher.locator('#fttClassTimerPanel .ct-big')).toHaveText("Time's up!", { timeout: 10000 });
    await shot(teacher, 'teacher-times-up');
    await teacher.locator('#fttClassTimerStop').click();
    await expect(strip(boyA)).toBeHidden({ timeout: 20000 });
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined);
  }
});
