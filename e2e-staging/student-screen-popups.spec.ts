import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Student screens stay clear: ONE small sharing pill at the edge (never over buttons or tiles), the
// "Connected to class" note and the "Poll ended" card clear after 3 seconds, no preview video.
// Runs on a preview channel of fun-torah-tools-staging with fictional accounts only.
//   FTT_POPUPS_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_POPUPS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_POPUPS_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_POPUPS_SHOTS || path.join('staging-results', 'student-screen-popups-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const CLASS = 'TEST-ALEF';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === CLASS);
const boys = (credentials?.studentAccounts || []).filter(s => s.classId === CLASS).slice(0, 3);
test.skip(!SITE || !teacherAccount || boys.length < 3, 'Needs FTT_POPUPS_PREVIEW and the fictional staging credentials file.');
test.setTimeout(420000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

// A picture that changes by itself stands in for the screen the browser would ask the boy to choose.
const FAKE_SCREEN = () => {
  Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
    configurable: true,
    value: async () => {
      const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
      const ctx = canvas.getContext('2d')!; let f = 0;
      setInterval(() => { ctx.fillStyle = f++ % 2 ? '#16a34a' : '#1d4ed8'; ctx.fillRect(0, 0, 640, 360); }, 250);
      return canvas.captureStream(8);
    },
  });
};
async function newPage(browser: Browser, contexts: BrowserContext[], viewport = { width: 1200, height: 800 }, fake = false) {
  const ctx = await browser.newContext({ viewport });
  contexts.push(ctx);
  if (fake) await ctx.addInitScript(FAKE_SCREEN);
  return ctx.newPage();
}
async function signIn(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const alef = page.getByRole('button', { name: 'Test Class Alef', exact: true });
  await alef.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ state: 'visible', timeout: 45000 });
  if (await alef.isVisible()) await alef.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const connected = (page: Page) => page.waitForFunction(() => (window as any).ClassPointerLinkStatus?.kind === 'ok', null, { timeout: 90000 });
const pollDialog = (page: Page) => page.locator('dialog.cp-poll');

// The pill must not sit on top of anything a boy can press, and the page must leave a strip for it.
async function expectPillClear(page: Page, label: string) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(400);
  const result = await page.evaluate(() => {
    const pill = document.getElementById('fttActivityScreenShare') as HTMLElement | null;
    if (!pill || getComputedStyle(pill).display === 'none') return { error: 'pill not visible' };
    const r = pill.getBoundingClientRect();
    const covered: string[] = [];
    for (const el of Array.from(document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [data-tile], .tile, .card'))) {
      if (pill.contains(el) || (el as HTMLElement).closest('#fttActivityScreenShare')) continue;
      const b = (el as HTMLElement).getBoundingClientRect();
      const cs = getComputedStyle(el as HTMLElement);
      if (b.width < 4 || b.height < 4 || cs.visibility === 'hidden' || cs.display === 'none') continue;
      if (b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom) covered.push((el.textContent || el.tagName).trim().slice(0, 30));
    }
    return { w: Math.round(r.width), h: Math.round(r.height), bottomGap: Math.round(innerHeight - r.bottom), text: pill.textContent?.trim().slice(0, 40), covered, room: !!document.getElementById('fttShareRoom'), videos: document.querySelectorAll('video.board-preview:not([hidden])').length };
  });
  console.log(label, JSON.stringify(result));
  expect((result as any).error, label).toBeUndefined();
  expect((result as any).covered, label + ': the pill covers nothing').toEqual([]);
  expect((result as any).h, label + ': pill is small').toBeLessThan(60);
  expect((result as any).videos, label + ': no preview video').toBe(0);
}

test('sharing is one small pill on several student pages; Connected clears in 3 s; Poll ended clears in 3 s', async ({ browser }) => {
  const contexts: BrowserContext[] = [];
  try {
    const teacher = await newPage(browser, contexts, { width: 1400, height: 900 });
    await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
    await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
    await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
    await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(teacher.getByRole('button', { name: /Poll/ })).toBeVisible({ timeout: 60000 });
    await expect.poll(() => teacher.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

    const [b1, b2, b3] = boys;
    const s1 = await newPage(browser, contexts, undefined, true), s2 = await newPage(browser, contexts, undefined, true), s3 = await newPage(browser, contexts, undefined, true);
    await signIn(s1, b1); await signIn(s2, b2); await signIn(s3, b3);
    const pages: [Page, string][] = [[s1, '/rashi-letters/student.html'], [s2, '/daily-checklist/index.html'], [s3, '/weekly-quiz/practice.html']];
    for (const [s, p] of pages) await s.goto(SITE + p, { waitUntil: 'domcontentloaded' });
    for (const [s] of pages) await connected(s);

    // The teacher turns Student Screens on, so the boys are allowed to share.
    await teacher.getByRole('button', { name: /^Student Screens/ }).click();

    // "Connected to class" note: shown, then gone after about 3 seconds.
    const note = s1.locator('#fttClassLinkStatus');
    await expect(note).toBeVisible({ timeout: 10000 });
    await shot(s1, 'rashi-connected-note-shown');
    await expect(note).toBeHidden({ timeout: 4500 });
    await shot(s1, 'rashi-connected-note-gone-after-3-seconds');

    // Each boy shares: his own page shows only a small pill, no big box, no preview.
    for (const [i, [s, p]] of pages.entries()) {
      const start = s.locator('#fttActivityScreenShare button', { hasText: /Share My Screen/ }).first();
      await expect(start).toBeVisible({ timeout: 60000 });
      await expectPillClear(s, 'idle pill ' + p);
      const popup = s.context().waitForEvent('page', { timeout: 15000 }).catch(() => null);
      await start.click();
      const opened = await popup; if (opened) await opened.waitForLoadState('domcontentloaded');
      await expect(s.locator('#fttActivityScreenShare button').first()).toContainText('Sharing · Stop', { timeout: 60000 });
      await expect(s.locator(':text-matches("You.re sharing your screen"):visible')).toHaveCount(0);
      await expectPillClear(s, 'sharing pill ' + p);
      await s.evaluate(() => window.scrollTo(0, 0));
      await shot(s, `boy-${i + 1}-${p.split('/')[1]}-sharing-pill-top`);
      await s.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await shot(s, `boy-${i + 1}-${p.split('/')[1]}-sharing-pill-bottom`);
    }
    await shot(teacher, 'teacher-sees-boys');

    // Poll: results shared, boy 1 answers, teacher ends it: "Poll ended" is on screen, then clears itself in 3 s.
    await teacher.getByRole('button', { name: /Poll/ }).click();
    await teacher.getByLabel('Auto-close timer').selectOption('120');
    await teacher.getByRole('button', { name: 'Send', exact: true }).click();
    for (const [s] of pages) await expect(s.getByRole('button', { name: '👍 Yes', exact: true })).toBeVisible({ timeout: 30000 });
    await pages[0][0].getByRole('button', { name: '👍 Yes', exact: true }).click();
    await expect(pages[0][0].getByText('✅ You picked: ', { exact: false })).toBeVisible({ timeout: 20000 });
    await teacher.locator('dialog.cp-poll').getByRole('checkbox', { name: 'Show results to class' }).check();
    await expect(pollDialog(s1).locator('progress').first()).toBeVisible({ timeout: 20000 });
    await shot(s1, 'rashi-poll-open-with-results');
    await teacher.getByRole('button', { name: 'End poll', exact: true }).click();
    await expect(pollDialog(s1)).toContainText('Poll ended', { timeout: 10000 });
    await shot(s1, 'rashi-poll-ended-card');
    await expect(pollDialog(s1)).not.toBeVisible({ timeout: 4500 });
    await shot(s1, 'rashi-poll-ended-gone-after-3-seconds');
    // The sharing pill is still the only thing floating.
    await expectPillClear(s1, 'after poll');

    // Stop from the pill: the pill goes back to a small Share button.
    await s1.locator('#fttActivityScreenShare button').first().click();
    await expect(s1.locator('#fttActivityScreenShare button', { hasText: /Share My Screen/ }).first()).toBeVisible({ timeout: 30000 });
    await shot(s1, 'rashi-after-stop-pill-back-to-share');
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined);
  }
});
