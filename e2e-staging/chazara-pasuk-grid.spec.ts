import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// New Chazara (owner, 27 Dec 2026): the class learned 14 pesukim (בראשית ב׳ א׳–ו׳, ג׳ א׳–ח׳); the boy's list fills itself.
// Picking where to start and extra practice are tap grids that open on the class's perek. In a live session Next
// saves his place, no mic check (Previous never does), Many pesukim marks the one row that counts, and the list goes round.
// Checked at 1366x768 and 1920x1080.
// Staging preview, fictional accounts, the run's OWN temporary class (the workflow makes and deletes it).
//   FTT_CHAZARA_GRID_PREVIEW = the preview address, FTT_CHAZARA_GRID_CLASS = the temporary class (TEST-...).
// Boy: Test Student A2 (A1 is left for the owner's own tries). Run with the default students=2.
const SITE = String(process.env.FTT_CHAZARA_GRID_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CHAZARA_GRID_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_CHAZARA_GRID_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_CHAZARA_GRID_SHOTS || path.join('staging-results', 'chazara-grid-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.name === 'Test Student A2');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const CLASS_PATH = (c: string) => 'b3Games/workspaces/b3-2026/classes/' + c;
const PAGE = '/chazara-cycle/index.html';
const cycleBase = 'posukPractice/chazara/students/';

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser, mic = false) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: mic ? ['microphone'] : [] });
  contexts.push(ctx);
  const page = await ctx.newPage();
  if (mic) {
    // A fake microphone that "reads aloud".
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const ctx = new AudioContext(); await ctx.resume();
        const osc = ctx.createOscillator(); const gain = ctx.createGain(); const dest = ctx.createMediaStreamDestination();
        osc.type = 'sawtooth'; osc.frequency.value = 180; gain.gain.value = 0; osc.connect(gain); gain.connect(dest); osc.start();
        let tick = 0; setInterval(() => { gain.gain.value = (tick++ % 5 === 4) ? 0 : 0.25; osc.frequency.value = 150 + (tick % 7) * 12; }, 100);
        return dest.stream;
      };
    });
  }
  return page;
}
async function signInStudent(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: CLASS_LABEL });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const clearCycle = (page: Page) => page.evaluate(async base => {
  const fb = (window as any).firebase;
  const sid = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
  await fb.database().ref(base + sid + '/cycle').remove();
}, cycleBase);
const readCycle = (page: Page) => page.evaluate(async base => {
  const fb = (window as any).firebase;
  const sid = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
  return (await fb.database().ref(base + sid + '/cycle').once('value')).val();
}, cycleBase);
async function openStart(page: Page) {
  await page.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#start')).toBeVisible({ timeout: 45000 });
}
const noPageScroll = (page: Page) => page.evaluate(() => document.scrollingElement!.scrollHeight - innerHeight);

let owner: Page, boyPage: Page;
test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);
test.skip(!SITE || !CLASS || !boy || !ownerAccount, 'NOT VERIFIED: set FTT_CHAZARA_GRID_PREVIEW, FTT_CHAZARA_GRID_CLASS and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!, SITE);
  // The class has the new Chazara, and learned בראשית ב׳ א׳–ו׳ and ג׳ א׳–ח׳ (14 pesukim; the class is on ג׳ now).
  await owner.evaluate(p => (window as any).firebase.database().ref(p + '/toolGrants/chazara').set(true), CLASS_PATH(CLASS));
  await owner.evaluate(p => (window as any).firebase.database().ref(p + '/access/chazaraPerakim')
    .set({ sefer: 'Bereishis', perakim: { p2: true, p3: true }, taught: { p2: '1-6', p3: '1-8' }, updatedAt: Date.now() }), CLASS_PATH(CLASS));
  boyPage = await newPage(browser, true);
  await signInStudent(boyPage, boy!);
  await openStart(boyPage); await clearCycle(boyPage);
});

test.afterAll(async () => {
  if (boyPage) await clearCycle(boyPage).catch(() => undefined);
  if (owner) await owner.evaluate(p => (window as any).firebase.database().ref(p + '/access/chazaraPerakim').remove(), CLASS_PATH(CLASS)).catch(() => undefined);
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('My pesukim: the list fills itself from what the class learned (14 pesukim), perek buttons, nothing to tick', async () => {
  await openStart(boyPage);
  await expect(boyPage.locator('#startPlace')).toHaveText('My cycle · 0 of 14', { timeout: 20000 });
  await expect(boyPage.locator('#startAtRef')).toHaveText('פרק ב׳ פסוק א׳');
  await boyPage.locator('#myPesukimBtn').click();
  await expect(boyPage.locator('#perekChips .perek-tab')).toHaveText(['בראשית פרק ב׳', 'בראשית פרק ג׳']);
  await expect(boyPage.locator('#perekChips .perek-tab.on')).toHaveText('בראשית פרק ג׳');
  await expect(boyPage.locator('#pesukimList .prow')).toHaveCount(8, { timeout: 45000 });
  await expect(boyPage.locator('#pesukimList .know, #seferPick, #perekPick')).toHaveCount(0);
  await expect(boyPage.locator('#cycleCount')).toHaveText('📘 14 pesukim to review');
  await expect(boyPage.locator('#teacherChoice')).toContainText('בראשית ב׳ (א׳–ו׳), ג׳ (א׳–ח׳)');
  const share = await boyPage.locator('#pesukimList .prow').evaluateAll(rows => rows.map(r => r.querySelector('.hebrew')!.getBoundingClientRect().width / r.getBoundingClientRect().width));
  expect(Math.min(...share), 'Hebrew fills every row: ' + share.map(x => x.toFixed(2)).join(' ')).toBeGreaterThan(0.5);
  await shot(boyPage, 'my-pesukim-filled-from-class-perek-gimmel');
  await boyPage.locator('#perekChips .perek-tab', { hasText: 'ב׳' }).click();
  await expect(boyPage.locator('#pesukimList .prow')).toHaveCount(6, { timeout: 45000 });
  await expect(boyPage.locator('#pesukimList .prow.here .pnum b')).toHaveText('א׳');
  await boyPage.locator('#pesukimDone').click();
});

for (const [w, h] of [[1366, 768], [1920, 1080]] as const) {
  test(`${w}x${h}: Change and Choose a pasuk are a tap grid that opens on the class's perek`, async () => {
    await boyPage.setViewportSize({ width: w, height: h });
    await openStart(boyPage);
    await boyPage.locator('#changeStart').click();
    await expect(boyPage.locator('#chooseTitle')).toHaveText('Where do you want to start?');
    await expect(boyPage.locator('#chooseList .perek-tab')).toHaveText(['פרק ב׳', 'פרק ג׳']);
    await expect(boyPage.locator('#chooseList .perek-tab.on')).toHaveText('פרק ג׳');
    await expect(boyPage.locator('#chooseList .pbox')).toHaveCount(8);
    await expect(boyPage.locator('#chooseList .pbox').first().locator('.pbox-words')).not.toHaveText('…', { timeout: 20000 });
    expect(await noPageScroll(boyPage), 'no page scrolling').toBeLessThanOrEqual(2);
    await shot(boyPage, `change-start-${w}x${h}-opens-perek-gimmel`);
    // His place is marked: the first time פרק ב׳ פסוק א׳ (the start of the list); after the 1366 session, פרק ג׳ פסוק ו׳.
    if (w === 1366) {
      await expect(boyPage.locator('#chooseList .pbox.here')).toHaveCount(0);
      await boyPage.locator('#chooseList .perek-tab', { hasText: 'ב׳' }).click();
      await expect(boyPage.locator('#chooseList .pbox')).toHaveCount(6);
      await expect(boyPage.locator('#chooseList .pbox.here .pbox-num')).toHaveText('א׳');
      await boyPage.locator('#chooseList .perek-tab', { hasText: 'ג׳' }).click();
    } else {
      await expect(boyPage.locator('#chooseList .pbox.here .pbox-num')).toHaveText('ו׳');
    }
    await shot(boyPage, `change-start-${w}x${h}-you-are-here`);
    // One tap picks. 1366: start at פרק ג׳ פסוק ד׳. 1920: at the last pasuk of the list, פרק ג׳ פסוק ח׳ (to go round).
    await boyPage.locator('#chooseList .pbox').nth(w === 1366 ? 3 : 7).click();
    await expect(boyPage.locator('#start')).toBeVisible();
    await expect(boyPage.locator('#startAtRef')).toHaveText(w === 1366 ? 'פרק ג׳ פסוק ד׳' : 'פרק ג׳ פסוק ח׳', { timeout: 20000 });
    // Choose a pasuk (extra practice): one tap, his place stays.
    await boyPage.locator('#extraBtn').click();
    await expect(boyPage.locator('#chooseList .perek-tab.on')).toHaveText('פרק ג׳');
    await shot(boyPage, `choose-pasuk-${w}x${h}`);
    await boyPage.locator('#chooseList .pbox').nth(6).click();
    await expect(boyPage.locator('#startAtRef')).toHaveText('פרק ג׳ פסוק ז׳');
    await expect(boyPage.locator('#startAtNote')).toContainText('extra practice');
    await boyPage.locator('#extraClear').click();
  });

  test(`${w}x${h}: live: Next saves his place, Previous never does, Many pesukim marks one row`, async () => {
    await boyPage.setViewportSize({ width: w, height: h });
    await openStart(boyPage);
    await boyPage.locator('#micTitle').click();
    await expect(boyPage.locator('#micTitle')).toHaveText('Mic is on ✓', { timeout: 20000 });
    await boyPage.locator('#minuteButtons .chip', { hasText: '2 minutes' }).click();
    await boyPage.locator('#startBtn').click();
    await expect(boyPage.locator('#live')).toBeVisible();
    if (await boyPage.locator('#viewOne').getAttribute('aria-pressed') !== 'true') await boyPage.locator('#viewOne').click();
    await expect(boyPage.locator('#listen')).toHaveAttribute('data-heard', '1', { timeout: 30000 });
    if (w === 1366) {
      await expect(boyPage.locator('#liveRef')).toContainText('פרק ג׳ פסוק ד׳');
      // Previous on his first pasuk goes round to the last one (פרק ג׳ פסוק ג׳) and saves nothing; Next comes back.
      await boyPage.locator('#prevPasuk').click();
      await expect(boyPage.locator('#liveRef')).toContainText('פרק ג׳ פסוק ג׳');
      await boyPage.locator('#nextPasuk').click();
      await expect(boyPage.locator('#liveRef')).toContainText('פרק ג׳ פסוק ד׳');
      await expect(boyPage.locator('#livePlace')).toHaveText('My cycle · 9 of 14 reviewed this round');   // ג׳ counted, his place stays
      await shot(boyPage, `live-one-pasuk-${w}x${h}`);
      // Next from ד׳ (his place): saved at once, no waiting (ה׳ is his place, also after a reload).
      await boyPage.locator('#nextPasuk').click();
      await expect(boyPage.locator('#livePlace')).toHaveText('My cycle · 10 of 14 reviewed this round', { timeout: 20000 });
      await expect.poll(async () => (await readCycle(boyPage)).next, { timeout: 20000 }).toBe('Bereishis_3_5');
      // Many pesukim: the whole list in order from where the session began; the marked row is the one that counts.
      await boyPage.locator('#viewMany').click();
      await expect(boyPage.locator('#liveMany .mrow')).toHaveCount(14);
      await expect(boyPage.locator('#liveMany .mref').first()).toContainText('פרק ג׳ פסוק ד׳');
      await expect(boyPage.locator('#liveMany .mrow.cur .mref')).toContainText('פרק ג׳ פסוק ה׳');
      await expect(boyPage.locator('#liveMany .mrow .hebrew').first()).not.toHaveText('…', { timeout: 20000 });
      await boyPage.waitForTimeout(900);   // the box scrolls the marked pasuk to its top (smoothly, and again once the Hebrew fills in)
      const view = await boyPage.evaluate(() => {
        const box = document.getElementById('liveMany')!.getBoundingClientRect();
        const rows = [...document.querySelectorAll('#liveMany .mrow')].map(r => ({ cur: r.classList.contains('cur'), b: r.getBoundingClientRect() }));
        const whole = (b: DOMRect) => b.top >= box.top - 1 && b.bottom <= box.bottom + 1;
        return { whole: rows.filter(r => whole(r.b)).length, seen: rows.filter(r => r.b.bottom > box.top + 8 && r.b.top < box.bottom - 8).length, curWhole: rows.some(r => r.cur && whole(r.b)) };
      });
      test.info().annotations.push({ type: 'Many pesukim', description: `${w}x${h}: ${view.whole} whole and ${view.seen} showing at once; marked pasuk whole: ${view.curWhole}` });
      expect(view.curWhole, 'the marked pasuk is whole in the box, not cut off').toBe(true);
      expect(view.seen, 'several pesukim show at once').toBeGreaterThanOrEqual(2);
      expect(await noPageScroll(boyPage), 'no page scrolling').toBeLessThanOrEqual(2);
      await shot(boyPage, `live-many-pesukim-${w}x${h}-marked-row`);
      await boyPage.locator('#nextPasuk').click();
      await expect(boyPage.locator('#liveMany .mrow.cur .mref')).toContainText('פרק ג׳ פסוק ו׳');
      await expect(boyPage.locator('#livePlace')).toHaveText('My cycle · 11 of 14 reviewed this round', { timeout: 20000 });
      // Back to ה׳ and straight to Finish: ה׳ was already counted this session, nothing more.
      await boyPage.locator('#prevPasuk').click();
      await boyPage.locator('#finishBtn').click();
      await expect(boyPage.locator('#after')).toBeVisible({ timeout: 30000 });
      await expect(boyPage.locator('#reviewedTitle')).toHaveText('📖 You went through 3 pesukim');
      await expect(boyPage.locator('#reviewList .done-chip')).toHaveText(['פרק ג׳ פסוק ג׳', 'פרק ג׳ פסוק ד׳', 'פרק ג׳ פסוק ה׳']);
      await expect(boyPage.locator('#lastPasukRow')).toHaveCount(0);
      await expect(boyPage.locator('#afterNext')).toContainText('פרק ג׳ פסוק ו׳');
    } else {
      // Round and round: from the last pasuk of the list, Next goes to the first and starts round 2.
      await expect(boyPage.locator('#liveRef')).toContainText('פרק ג׳ פסוק ח׳');
      await boyPage.locator('#nextPasuk').click();
      await expect(boyPage.locator('#liveRef')).toContainText('פרק ב׳ פסוק א׳');
      await expect(boyPage.locator('#notice')).toContainText('finished your whole cycle', { timeout: 20000 });
      await expect(boyPage.locator('#livePlace')).toHaveText('My cycle · 0 of 14 reviewed this round');
      await boyPage.locator('#viewMany').click();
      await expect(boyPage.locator('#liveMany .mrow.cur .mref')).toContainText('פרק ב׳ פסוק א׳');
      await shot(boyPage, `live-many-pesukim-${w}x${h}-after-going-round`);
      await boyPage.locator('#nextPasuk').click();
      await expect(boyPage.locator('#livePlace')).toHaveText('My cycle · 1 of 14 reviewed this round', { timeout: 20000 });
      await boyPage.locator('#finishBtn').click();   // on ב׳ ב׳: not counted, no question; he starts there next time
      await expect(boyPage.locator('#after')).toBeVisible({ timeout: 30000 });
      await expect(boyPage.locator('#reviewList .done-chip')).toHaveText(['פרק ג׳ פסוק ח׳', 'פרק ב׳ פסוק א׳']);
      await expect(boyPage.locator('#lastPasukRow')).toHaveCount(0);
      await expect(boyPage.locator('#afterNext')).toContainText('פרק ב׳ פסוק ב׳');
      const saved = await readCycle(boyPage);
      expect(saved.round).toBe(2);
      expect(saved.next).toBe('Bereishis_2_2');
      expect(Object.keys(saved.sessions || {}).length, 'one log line per session').toBe(2);
    }
    expect(await noPageScroll(boyPage), 'summary: no page scrolling').toBeLessThanOrEqual(2);
    await shot(boyPage, `summary-${w}x${h}`);
    await boyPage.locator('#afterDone').click();
    await expect(boyPage.locator('#start')).toBeVisible();
    // A reload starts where he stopped.
    await openStart(boyPage);
    await expect(boyPage.locator('#startAtRef')).toHaveText(w === 1366 ? 'פרק ג׳ פסוק ו׳' : 'פרק ב׳ פסוק ב׳', { timeout: 20000 });
  });
}
