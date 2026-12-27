import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// New Chazara, My pesukim (owner, 22 Dec 2026): the list used to sit in a small box, so a boy saw only about 2 pesukim on a
// laptop. Now the list takes the whole screen, and it opens on the perek his class is learning now (the newest perek the
// teacher opened in "Choose perakim"), not Perek א׳. Checked at 1366x768 and 1920x1080, with no page scrolling.
// Staging preview, fictional accounts, the run's OWN temporary class (the workflow makes and deletes it).
//   FTT_CHAZARA_MYPESUKIM_PREVIEW = the preview address, FTT_CHAZARA_MYPESUKIM_CLASS = the temporary class (TEST-...).
// Boy: Test Student A2 (A1 is left for the owner's own tries). Run with the default students=2.
const SITE = String(process.env.FTT_CHAZARA_MYPESUKIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CHAZARA_MYPESUKIM_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_CHAZARA_MYPESUKIM_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_CHAZARA_MYPESUKIM_SHOTS || path.join('staging-results', 'chazara-mypesukim-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.name === 'Test Student A2');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const CLASS_PATH = (c: string) => 'b3Games/workspaces/b3-2026/classes/' + c;
const PAGE = '/chazara-cycle/index.html';

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  return ctx.newPage();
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
const myPesukimButton = (page: Page) => page.locator('#myPesukimBtn:visible').first();
async function openMyPesukim(page: Page) {
  await page.goto(SITE + PAGE, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#start')).toBeVisible({ timeout: 45000 });
  await myPesukimButton(page).click();
  await expect(page.locator('#pesukim')).toBeVisible();
  await expect(page.locator('#pesukimList .prow').nth(10)).toBeAttached({ timeout: 45000 });
  await page.waitForTimeout(1700); // the page fits the list again 0.4 s and 1.5 s after it opens
}
// How many pesukim he can see whole, without scrolling, and whether the page itself scrolls.
const measure = (page: Page) => page.evaluate(() => {
  const list = document.getElementById('pesukimList')!.getBoundingClientRect();
  const rows = [...document.querySelectorAll('#pesukimList .prow')].map(r => r.getBoundingClientRect());
  const card = document.querySelector('#pesukim .card')!.getBoundingClientRect();
  return {
    whole: rows.filter(r => r.top >= list.top - 1 && r.bottom <= list.bottom + 1).length,
    listHeight: Math.round(list.height), cardBottom: Math.round(card.bottom), innerHeight: window.innerHeight,
    pageScrolls: document.scrollingElement!.scrollHeight > window.innerHeight + 1,
    bodyPadBottom: getComputedStyle(document.body).paddingBottom,
  };
});

let owner: Page, boyPage: Page;
test.describe.configure({ mode: 'serial' });
test.setTimeout(5 * 60 * 1000);
test.skip(!SITE || !CLASS || !boy || !ownerAccount, 'NOT VERIFIED: set FTT_CHAZARA_MYPESUKIM_PREVIEW, FTT_CHAZARA_MYPESUKIM_CLASS and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!, SITE);
  // The class has the new Chazara, and its teacher chose בראשית א׳–ג׳ (so the class is learning פרק ג׳ now).
  await owner.evaluate(p => (window as any).firebase.database().ref(p + '/toolGrants/chazara').set(true), CLASS_PATH(CLASS));
  await owner.evaluate(p => (window as any).firebase.database().ref(p + '/access/chazaraPerakim')
    .set({ sefer: 'Bereishis', perakim: { p1: true, p2: true, p3: true }, updatedAt: Date.now() }), CLASS_PATH(CLASS));
  boyPage = await newPage(browser);
  await signInStudent(boyPage, boy!);
  // An old pick from an earlier visit (Perek א׳) must not win over the class's perek.
  await boyPage.evaluate(() => localStorage.setItem('chazaraCycle_pick', JSON.stringify({ sefer: 'Bereishis', perek: 1 })));
});

test.afterAll(async () => {
  // The class's perek choice goes, so later specs in the same run start with every perek open.
  if (owner) await owner.evaluate(p => (window as any).firebase.database().ref(p + '/access/chazaraPerakim').remove(), CLASS_PATH(CLASS)).catch(() => undefined);
  for (const c of contexts) await c.close().catch(() => undefined);
});

for (const [w, h, atLeast] of [[1366, 768, 7], [1920, 1080, 12]] as const) {
  test(`${w}x${h}: My pesukim opens on the class's perek and the list fills the screen (${atLeast}+ pesukim at once)`, async () => {
    await boyPage.setViewportSize({ width: w, height: h });
    await openMyPesukim(boyPage);
    await expect(boyPage.locator('#perekChips .perek-tab.on')).toContainText('פרק ג׳');
    await expect(boyPage.locator('#perekChips .perek-tab')).toHaveText(['בראשית פרק א׳', 'בראשית פרק ב׳', 'בראשית פרק ג׳']);
    // His list filled itself from what the class learned (owner, 27 Dec 2026): every pasuk of perek ג׳, nothing to tick.
    await expect(boyPage.locator('#pesukimList .prow')).toHaveCount(24);
    await expect(boyPage.locator('#pesukimList .know')).toHaveCount(0);
    const m = await measure(boyPage);
    console.log(`${w}x${h} My pesukim:`, JSON.stringify(m));
    await shot(boyPage, `my-pesukim-${w}x${h}-opens-perek-gimmel`);
    expect(m.whole, 'pesukim visible at once without scrolling').toBeGreaterThanOrEqual(atLeast);
    expect(m.pageScrolls, 'the page itself does not scroll').toBe(false);
    expect(m.cardBottom, 'the card reaches the bottom of the screen').toBeGreaterThan(h - 90);
    // One scroll inside the list shows the next pesukim.
    await boyPage.locator('#pesukimList').hover();
    await boyPage.mouse.wheel(0, 500);
    await expect.poll(() => boyPage.locator('#pesukimList').evaluate(el => el.scrollTop)).toBeGreaterThan(100);
    await shot(boyPage, `my-pesukim-${w}x${h}-after-one-scroll`);
  });
}

test('a perek he picks himself stays for this visit; next visit opens on the class perek again', async () => {
  await boyPage.setViewportSize({ width: 1366, height: 768 });
  await openMyPesukim(boyPage);
  await boyPage.locator('#perekChips .perek-tab', { hasText: 'ב׳' }).click();
  await expect(boyPage.locator('#pesukimList .prow').nth(5)).toBeAttached({ timeout: 45000 });
  await boyPage.locator('#pesukimDone').click();
  await myPesukimButton(boyPage).click();
  await expect(boyPage.locator('#perekChips .perek-tab.on')).toContainText('פרק ב׳');
  await openMyPesukim(boyPage); // a new visit (page reload)
  await expect(boyPage.locator('#perekChips .perek-tab.on')).toContainText('פרק ג׳');
  // The teacher opens פרק ד׳ too: My pesukim moves to it, the perek the class is learning now.
  await owner.evaluate(p => (window as any).firebase.database().ref(p + '/access/chazaraPerakim/perakim/p4').set(true), CLASS_PATH(CLASS));
  await openMyPesukim(boyPage);
  await expect(boyPage.locator('#perekChips .perek-tab.on')).toContainText('פרק ד׳');
  await shot(boyPage, 'my-pesukim-teacher-opened-perek-daled');
});
