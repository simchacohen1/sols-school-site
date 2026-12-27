import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// New Chazara, picking a pasuk (owner, 22 Dec 2026): no long lists or drop-downs. Every place a boy picks a pasuk
// ("Where do you want to start?", "Choose a pasuk", "Which pesukim did you review?") is a tap grid: perek buttons on top
// (only the perakim the teacher opened), one big box per pasuk with its number and first words, opening on the perek the
// class is learning now. In My pesukim the perek drop-down becomes perek buttons. Checked at 1366x768 and 1920x1080.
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
  // The class has the new Chazara, and its teacher opened בראשית ב׳–ג׳ (the class is learning ג׳ now).
  await owner.evaluate(p => (window as any).firebase.database().ref(p + '/toolGrants/chazara').set(true), CLASS_PATH(CLASS));
  await owner.evaluate(p => (window as any).firebase.database().ref(p + '/access/chazaraPerakim')
    .set({ sefer: 'Bereishis', perakim: { p2: true, p3: true }, updatedAt: Date.now() }), CLASS_PATH(CLASS));
  boyPage = await newPage(browser, true);
  await signInStudent(boyPage, boy!);
  await openStart(boyPage); await clearCycle(boyPage);
});

test.afterAll(async () => {
  if (boyPage) await clearCycle(boyPage).catch(() => undefined);
  if (owner) await owner.evaluate(p => (window as any).firebase.database().ref(p + '/access/chazaraPerakim').remove(), CLASS_PATH(CLASS)).catch(() => undefined);
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('My pesukim: perek buttons instead of drop-downs, only the open perakim; he adds pesukim from both', async () => {
  await openStart(boyPage);
  await boyPage.locator('#myPesukimBtn:visible, #emptyToPesukim:visible').first().click();
  await expect(boyPage.locator('#perekChips .perek-tab')).toHaveText(['בראשית פרק ב׳', 'בראשית פרק ג׳']);
  await expect(boyPage.locator('#perekChips .perek-tab.on')).toHaveText('בראשית פרק ג׳');
  await expect(boyPage.locator('#perekPick')).toBeHidden();
  await expect(boyPage.locator('#seferPick')).toBeHidden();
  await expect(boyPage.locator('#pesukimList .prow').nth(10)).toBeAttached({ timeout: 45000 });
  for (const i of [0, 1, 2, 3, 4, 5, 6, 7]) await boyPage.locator('#pesukimList .prow').nth(i).locator('.know').click();
  await shot(boyPage, 'my-pesukim-perek-buttons');
  await boyPage.locator('#perekChips .perek-tab', { hasText: 'ב׳' }).click();
  await expect(boyPage.locator('#perekChips .perek-tab.on')).toHaveText('בראשית פרק ב׳');
  await expect(boyPage.locator('#pesukimList .prow').nth(10)).toBeAttached({ timeout: 45000 });
  for (const i of [0, 1, 2, 3, 4, 5]) await boyPage.locator('#pesukimList .prow').nth(i).locator('.know').click();
  await expect(boyPage.locator('#cycleCount')).toHaveText('📘 14 pesukim in my cycle', { timeout: 20000 });
  await boyPage.locator('#pesukimDone').click();
  await expect(boyPage.locator('#startAtRef')).toHaveText('פרק ב׳ פסוק א׳');
});

for (const [w, h] of [[1366, 768], [1920, 1080]] as const) {
  test(`${w}x${h}: Change and Choose a pasuk are a tap grid that opens on the class's perek`, async () => {
    await boyPage.setViewportSize({ width: w, height: h });
    await openStart(boyPage);
    // Where do you want to start? Opens on פרק ג׳ (the class's perek), only the open perakim as buttons.
    await boyPage.locator('#changeStart').click();
    await expect(boyPage.locator('#chooseTitle')).toHaveText('Where do you want to start?');
    await expect(boyPage.locator('#chooseList .perek-tab')).toHaveText(['פרק ב׳', 'פרק ג׳']);
    await expect(boyPage.locator('#chooseList .perek-tab.on')).toHaveText('פרק ג׳');
    await expect(boyPage.locator('#chooseList .pbox')).toHaveCount(8);
    await expect(boyPage.locator('#chooseList .pbox .pbox-num')).toHaveText(['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ז׳', 'ח׳']);
    await expect(boyPage.locator('#chooseList .pbox').first().locator('.pbox-words')).not.toHaveText('…', { timeout: 20000 });
    expect(await noPageScroll(boyPage), 'no page scrolling').toBeLessThanOrEqual(2);
    await shot(boyPage, `change-start-${w}x${h}-opens-perek-gimmel`);
    // His place is marked "You are here": the first time it is פרק ב׳ פסוק א׳ (where a new cycle starts); after the
    // 1366 run moved it, it is פרק ג׳ פסוק ד׳.
    if (w === 1366) {
      await expect(boyPage.locator('#chooseList .pbox.here')).toHaveCount(0);
      await boyPage.locator('#chooseList .perek-tab', { hasText: 'ב׳' }).click();
      await expect(boyPage.locator('#chooseList .pbox')).toHaveCount(6);
      await expect(boyPage.locator('#chooseList .pbox.here .pbox-num')).toHaveText('א׳');
    } else {
      await expect(boyPage.locator('#chooseList .pbox.here .pbox-num')).toHaveText('ד׳');
    }
    await expect(boyPage.locator('#chooseList .pbox.here .pbox-tag')).toHaveText('You are here');
    await shot(boyPage, `change-start-${w}x${h}-you-are-here`);
    // One tap picks: start at פרק ג׳ פסוק ד׳.
    await boyPage.locator('#chooseList .perek-tab', { hasText: 'ג׳' }).click();
    await boyPage.locator('#chooseList .pbox').nth(3).click();
    await expect(boyPage.locator('#start')).toBeVisible();
    await expect(boyPage.locator('#startAtRef')).toHaveText('פרק ג׳ פסוק ד׳', { timeout: 20000 });
    // Choose a pasuk (extra practice): one tap, his place stays.
    await boyPage.locator('#extraBtn').click();
    await expect(boyPage.locator('#chooseList .perek-tab.on')).toHaveText('פרק ג׳');
    await shot(boyPage, `choose-pasuk-${w}x${h}`);
    await boyPage.locator('#chooseList .pbox').nth(6).click();
    await expect(boyPage.locator('#startAtRef')).toHaveText('פרק ג׳ פסוק ז׳');
    await expect(boyPage.locator('#startAtNote')).toContainText('extra practice');
    await boyPage.locator('#extraClear').click();
    await expect(boyPage.locator('#startAtRef')).toHaveText('פרק ג׳ פסוק ד׳');
  });

  test(`${w}x${h}: live Next/Previous go round, Many pesukim view, Finish review by first and last pasuk`, async () => {
    await boyPage.setViewportSize({ width: w, height: h });
    await openStart(boyPage);
    await boyPage.locator('#micTitle').click();
    await expect(boyPage.locator('#micTitle')).toHaveText('Mic is on ✓', { timeout: 20000 });
    await boyPage.locator('#minuteButtons .chip', { hasText: '2 minutes' }).click();
    await boyPage.locator('#startBtn').click();
    await expect(boyPage.locator('#live')).toBeVisible();
    if (await boyPage.locator('#viewOne').getAttribute('aria-pressed') !== 'true') await boyPage.locator('#viewOne').click();
    await expect(boyPage.locator('#liveRef')).toContainText('פרק ג׳ פסוק ד׳');
    // Previous on his first pasuk goes round to the last one in his cycle (פרק ג׳ פסוק ג׳), Next comes back.
    await boyPage.locator('#prevPasuk').click();
    await expect(boyPage.locator('#liveRef')).toContainText('פרק ג׳ פסוק ג׳');
    await boyPage.locator('#nextPasuk').click();
    await expect(boyPage.locator('#liveRef')).toContainText('פרק ג׳ פסוק ד׳');
    await shot(boyPage, `live-one-pasuk-${w}x${h}`);
    // Many pesukim: his 14 pesukim in order from his place, large Hebrew, one box that scrolls. The timer keeps going.
    await boyPage.locator('#viewMany').click();
    await expect(boyPage.locator('#liveMany .mrow')).toHaveCount(14);
    await expect(boyPage.locator('#liveMany .mref').first()).toContainText('פרק ג׳ פסוק ד׳');
    await expect(boyPage.locator('#liveMany .mrow .hebrew').first()).not.toHaveText('…', { timeout: 20000 });
    const t0 = await boyPage.locator('#timer').textContent();
    await expect(boyPage.locator('#timer')).not.toHaveText(t0 || '', { timeout: 5000 });
    const shownAtOnce = await boyPage.evaluate(() => { const box = document.getElementById('liveMany')!.getBoundingClientRect(); return [...document.querySelectorAll('#liveMany .mrow')].filter(r => { const b = r.getBoundingClientRect(); return b.top >= box.top - 1 && b.bottom <= box.bottom + 1; }).length; });
    test.info().annotations.push({ type: 'Many pesukim', description: `${w}x${h}: ${shownAtOnce} pesukim fully visible at once` });
    expect(shownAtOnce, 'several pesukim at once').toBeGreaterThanOrEqual(2);
    expect(await noPageScroll(boyPage), 'no page scrolling').toBeLessThanOrEqual(2);
    await shot(boyPage, `live-many-pesukim-${w}x${h}`);
    await boyPage.locator('#viewOne').click();
    await expect(boyPage.locator('#liveRef')).toContainText('פרק ג׳ פסוק ד׳');
    await boyPage.locator('#nextPasuk').click(); await boyPage.locator('#nextPasuk').click();
    await expect(boyPage.locator('#liveRef')).toContainText('פרק ג׳ פסוק ו׳');
    await boyPage.locator('#finishBtn').click();
    await expect(boyPage.locator('#after')).toBeVisible({ timeout: 20000 });
    // Prefilled: first = where he started, last = the pasuk on screen. He checks it.
    const box = (i: number) => boyPage.locator('#reviewList .pbox').nth(i);
    await expect(boyPage.locator('#reviewList .perek-tab.on')).toContainText('פרק ג׳');
    await expect(boyPage.locator('#rangeFirstRef')).toHaveText('פרק ג׳ פסוק ד׳');
    await expect(boyPage.locator('#rangeLastRef')).toHaveText('פרק ג׳ פסוק ו׳');
    await expect(boyPage.locator('#saveReviewed')).toHaveText('Save 3 pesukim ›');
    await shot(boyPage, `finish-review-${w}x${h}-prefilled-3`);
    // Same first and last: one pasuk.
    await boyPage.locator('#rangeLast').click(); await box(3).click();
    await expect(boyPage.locator('#saveReviewed')).toHaveText('Save 1 pasuk ›');
    await expect(boyPage.locator('#reviewList .pbox-tag', { hasText: 'First and last' })).toHaveCount(1);
    // Wrapping: first פרק ג׳ פסוק ז׳, last פרק ב׳ פסוק ב׳ (round the end of his cycle) = ז׳, ח׳, then ב׳ א׳, ב׳ ב׳.
    await boyPage.locator('#rangeFirst').click(); await box(6).click();
    await boyPage.locator('#reviewList .perek-tab', { hasText: 'ב׳' }).click(); await box(1).click();
    await expect(boyPage.locator('#saveReviewed')).toHaveText('Save 4 pesukim ›');
    await expect(boyPage.locator('#reviewList .perek-tab', { hasText: 'ב׳' })).toContainText('2 ✓');
    await expect(boyPage.locator('#reviewList .perek-tab', { hasText: 'ג׳' })).toContainText('2 ✓');
    await shot(boyPage, `finish-review-${w}x${h}-wraps-4`);
    // All pesukim: the whole round, each pasuk once.
    await boyPage.locator('#rangeAll').click();
    await expect(boyPage.locator('#saveReviewed')).toHaveText('Save 14 pesukim ›');
    await shot(boyPage, `finish-review-${w}x${h}-all-pesukim-14`);
    expect(await noPageScroll(boyPage), 'no page scrolling').toBeLessThanOrEqual(2);
    if (w === 1920) {
      // A full round: every pasuk counted once, his place comes back round to where he was, round 2 begins.
      await boyPage.locator('#saveReviewed').click();
      await expect(boyPage.locator('#start')).toBeVisible();
      await expect(boyPage.locator('#notice')).toContainText('whole cycle');
      await expect(boyPage.locator('#startAtRef')).toHaveText('פרק ג׳ פסוק ד׳');
      const c = await readCycle(boyPage);
      expect(c.round, 'round 2').toBe(2);
      expect(c.log.total, 'each pasuk once (14) on top of the 1366 run (2)').toBe(16);
      return;
    }
    // Partial: back to פרק ג׳ פסוק ד׳ to ה׳, then save: his place moves on 2.
    await boyPage.locator('#rangeFirst').click();
    await boyPage.locator('#reviewList .perek-tab', { hasText: 'ג׳' }).click();
    await box(3).click(); await box(4).click();
    await expect(boyPage.locator('#saveReviewed')).toHaveText('Save 2 pesukim ›');
    await boyPage.locator('#saveReviewed').click();
    await expect(boyPage.locator('#start')).toBeVisible();
    await expect(boyPage.locator('#notice')).toContainText('moved forward 2 pesukim');
    await expect(boyPage.locator('#startAtRef')).toHaveText('פרק ג׳ פסוק ו׳');
    // Back to ד׳ for the next size.
    await boyPage.locator('#changeStart').click();
    await boyPage.locator('#chooseList .pbox').nth(3).click();
    await expect(boyPage.locator('#startAtRef')).toHaveText('פרק ג׳ פסוק ד׳', { timeout: 20000 });
  });
}
