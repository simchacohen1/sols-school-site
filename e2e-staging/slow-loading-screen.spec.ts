import { test, expect, type Browser, type BrowserContext, type FrameLocator, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { openUpload } from './class-activities-ui';

// Slow and broken internet (23 Dec 2026, white screens in class): one teacher and one fictional boy in this run's own temporary class.
//   weak internet -> every game page says "Loading…" long before it is ready, never plain white; a normal connection shows no such words
//   a page's script does not arrive -> the page tries again by itself; an old saved page after a new version -> it updates by itself
//   an activity says "Loading…" while its file comes; in a race the internet drops for half a minute -> covered, then he goes on with his points
// Chromium only (the slow connection uses its DevTools connection).
const SITE = String(process.env.FTT_SLOWLOAD_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SLOWLOAD_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_SLOWLOAD_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_SLOWLOAD_SHOTS || path.join('staging-results', 'slow-loading-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boyAccount = credentials?.studentAccounts.find(s => s.name === 'Test Student A1');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const SAMPLE = path.join(__dirname, '..', 'class-activities', 'samples', 'live-competition-sample.html');
const contexts: BrowserContext[] = [];
let teacher: Page, boy: Page, id = '', n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
test.describe.configure({ mode: 'serial' });
test.setTimeout(4 * 60 * 1000);
test.skip(!SITE || !CLASS || !boyAccount || !teacherAccount, 'NOT VERIFIED: run on GitHub (Staging browser tests)');

async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async b => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, body);
// 400 kbit/s with 600 ms delay, nothing saved from before: a weak home connection on the first visit. Returns "back to normal".
// Everything happens in the boy's own tab: a boy's sign-in belongs to the tab he signed in on.
async function weakInternet(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 600, downloadThroughput: 50000, uploadThroughput: 25000 });
  return async () => {
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: false }); await cdp.detach();
  };
}
// What the boy sees over time: when "Loading" words first showed, when the page's own content first showed.
const watchScreen = (page: Page) => page.addInitScript(() => {
  if (window.top !== window.self) return;
  const seen: any = { box: 0, loading: 0, words: [] as string[], page: 0 }; (window as any).__seen = seen;
  setInterval(() => {
    const words = document.querySelector('#b3-slow-load [data-words]')?.textContent || '';
    if (document.getElementById('b3-slow-load') && !seen.box) seen.box = Math.round(performance.now());
    if (words && !seen.loading) seen.loading = Math.round(performance.now());
    if (words && seen.words[seen.words.length - 1] !== words) seen.words.push(words);
    if (!seen.page && document.readyState !== 'loading' && !document.getElementById('b3-slow-load') && document.body && getComputedStyle(document.documentElement).visibility === 'visible' && document.body.innerText.trim()) seen.page = Math.round(performance.now());
  }, 30);
});
const seen = (page: Page) => page.evaluate(() => (window as any).__seen as { loading: number; words: string[]; page: number });
const game = (page: Page): FrameLocator => page.frameLocator('iframe[sandbox]');

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!, SITE);
  boy = await newPage(browser);
  await watchScreen(boy);
  await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await boy.locator('#studentNameInput').fill(boyAccount!.name);
  await boy.locator('#classPinInput').fill(boyAccount!.passcode);
  await boy.locator('#studentSignInBtn').click();
  const pick = boy.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
  await pick.or(boy.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(boy.locator('#studentBar')).toBeVisible({ timeout: 45000 });
});
test.afterAll(async () => {
  try {
    if (teacher && id) {
      await teacher.evaluate(async p => { await (window as any).firebase.database().ref(p).update({ scores: null, names: null }).catch(() => undefined); }, `liveScores/b3-2026/${CLASS}/${id}`).catch(() => undefined);
      await call(teacher, { action: 'delete', id });
    }
  } finally { for (const c of contexts) await c.close(); }
});

for (const [name, url] of [['arcade', '/multiplayer/index.html'], ['manhunt-and-tag', '/multiplayer/playground.html'], ['board-games', '/multiplayer/game.html'], ['dreidel-on-ice', '/multiplayer/ice.html'], ['game-show', '/game-show/player.html']] as const) {
  test('weak internet: ' + name + ' says Loading, never plain white', async () => {
    const page = boy, normal = await weakInternet(page);
    await page.goto(SITE + url, { waitUntil: 'commit', timeout: 60000 });
    await expect(page.locator('#b3-slow-load')).toContainText('Loading', { timeout: 15000 });
    await shot(page, name + '-weak-internet');
    await expect.poll(async () => (await seen(page).catch(() => null))?.page || 0, { timeout: 90000 }).toBeGreaterThan(0);
    const s = await seen(page);
    console.log(name, JSON.stringify(s));
    await normal();
    expect(s.loading).toBeGreaterThan(0); expect(s.loading).toBeLessThan(6000);
    expect(s.loading, 'Loading comes well before the page itself').toBeLessThan(s.page);
    await expect(page.locator('#b3-slow-load')).toHaveCount(0);
    // The home button's row belongs after everything on the page. Moving the scripts into <body> once put it at the top (23 Dec 2026).
    const place = await page.evaluate(() => {
      const row = document.getElementById('b3HomeRow'), content = document.querySelector('main, .wrap, #app, .stage, h1');
      return { row: !!row, after: !!row && !!content && !!(content.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) };
    });
    expect(place, 'the home button row comes after the page').toEqual({ row: true, after: true });
    await shot(page, name + '-ready');
  });
}

test('finished pages: the home button is under the page, never above it', async () => {
  for (const [name, url] of [['arcade', '/multiplayer/index.html'], ['playground', '/multiplayer/playground.html'], ['board-games', '/multiplayer/game.html'], ['dreidel-on-ice', '/multiplayer/ice.html'], ['game-show', '/game-show/player.html']]) {
    await boy.goto(SITE + url, { waitUntil: 'commit' });
    // From the first moment: how long "Report a bug" sits on the home button without a break (both really visible).
    await boy.evaluate(() => {
      const w = window as any; w.__cover = { longest: 0, total: 0, both: 0 }; let since = 0, last = performance.now();
      setInterval(() => {
        const now = performance.now(), A = document.getElementById('b3HomeButton'), B = document.getElementById('b3-report-bug-root');
        const a = A?.getBoundingClientRect(), b = B?.getBoundingClientRect();
        const up = !!a && !!b && a.height > 0 && b.height > 0 && getComputedStyle(A!).visibility === 'visible' && getComputedStyle(B!).visibility === 'visible' && !document.getElementById('b3-slow-load');
        const on = up && a!.left < b!.right && b!.left < a!.right && a!.top < b!.bottom && b!.top < a!.bottom;
        if (up) w.__cover.both += now - last;
        if (on) { since = since || last; w.__cover.total += now - last; w.__cover.longest = Math.max(w.__cover.longest, now - since); } else since = 0;
        last = now;
      }, 40);
    });
    await boy.waitForLoadState('load');
    await expect(boy.locator('#b3-slow-load')).toHaveCount(0, { timeout: 30000 });
    await expect(boy.getByText(/Checking…/).filter({ visible: true })).toHaveCount(0, { timeout: 30000 });
    await boy.waitForTimeout(3000);
    await shot(boy, 'finished-' + name);
    const at = await boy.evaluate(() => {
      const row = document.getElementById('b3HomeRow'), title = Array.from(document.querySelectorAll('h1')).find(h => h.getBoundingClientRect().height > 0);
      return { shown: !!row && row.getBoundingClientRect().height > 0, row: row ? row.getBoundingClientRect().top : null, title: title ? title.getBoundingClientRect().bottom : null };
    });
    console.log('finished', name, new URL(boy.url()).pathname, JSON.stringify(at));
    // "Report a bug" picks its free corner again within 5 seconds of opening: by then it must not sit on the home button.
    const times: string[] = [];
    let covered = true;
    for (let i = 0; i < 16; i++) {
      covered = await boy.evaluate(() => {
        const a = document.getElementById('b3HomeButton')?.getBoundingClientRect(), b = document.getElementById('b3-report-bug-root')?.getBoundingClientRect();
        return !!a && !!b && a.height > 0 && b.height > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      });
      times.push((await boy.evaluate(() => Math.round(performance.now()))) + (covered ? ' covered' : ' clear'));
      if (!covered && i > 5) break;
      await boy.waitForTimeout(500);
    }
    const cover = await boy.evaluate(() => (window as any).__cover);
    console.log('corner', name, times.join(', '), 'cover', JSON.stringify(cover));
    expect(cover.longest, name + ': Report a bug leaves the home button at once').toBeLessThan(500);
    await shot(boy, 'settled-' + name);
    expect(covered, name + ': Report a bug does not stay on the home button').toBe(false);
    if (at.shown && at.title !== null) expect(at.row!, name + ': the home button is below the title').toBeGreaterThan(at.title);
  }
});

test('normal internet: a saved page opens without the slow words', async () => {
  const page = boy;
  await page.goto(SITE + '/multiplayer/playground.html', { waitUntil: 'load' });
  await page.reload({ waitUntil: 'load' });
  await expect.poll(async () => (await seen(page)).page, { timeout: 30000 }).toBeGreaterThan(0);
  expect((await seen(page)).words.filter(w => /slow/.test(w))).toEqual([]);
  await shot(page, 'normal-internet-manhunt-page');
});

test('a script of the page does not arrive: the page tries again by itself', async () => {
  const page = boy; let asked = 0, pages = 0;
  page.on('request', r => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) pages += 1; });
  await page.route(/\/multiplayer\/playground\.js/, r => (++asked === 1 ? r.abort('connectionreset') : r.continue()));
  await page.goto(SITE + '/multiplayer/playground.html', { waitUntil: 'commit' });
  await expect.poll(() => pages, { timeout: 40000 }).toBe(2);
  await page.waitForLoadState('load');
  await expect.poll(() => asked).toBeGreaterThanOrEqual(2);
  await expect(page.locator('#b3-slow-load')).toHaveCount(0, { timeout: 30000 });
  await page.waitForTimeout(3000);
  expect(pages, 'once is enough: no loop').toBe(2);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('an old saved page after a new version: it updates by itself, without Ctrl+F5', async () => {
  const page = boy; let pages = 0;
  await page.route(u => u.pathname === '/multiplayer/playground.html', async r => {
    if (!r.request().isNavigationRequest()) return r.continue();
    pages += 1;
    if (pages > 1) return r.continue();
    const res = await r.fetch();
    await r.fulfill({ response: res, body: (await res.text()).replace(/playground\.js\?v=[^"]+/, 'playground.js?v=an-old-version') });
  });
  await page.goto(SITE + '/multiplayer/playground.html', { waitUntil: 'commit' });
  await expect.poll(() => pages, { timeout: 30000 }).toBe(2);
  await page.waitForLoadState('load');
  expect(await page.locator('script[src*="playground.js"]').getAttribute('src')).not.toContain('an-old-version');
  await page.waitForTimeout(4000);
  expect(pages, 'no loop').toBe(2);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('an activity on weak internet says Loading until its file is there', async () => {
  await teacher.goto(`${SITE}/class-activities/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 });
  await openUpload(teacher);
  await teacher.locator('#title').fill('Slow internet race');
  // Padded to about 1 MB, like the activity the class used that day.
  const html = fs.readFileSync(SAMPLE, 'utf8').replace('</body>', '<!--' + 'x9k2'.repeat(250000) + '--></body>');
  await teacher.locator('#file').setInputFiles({ name: 'race.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  await teacher.locator('#upload').click();
  await expect(teacher.locator('#uploadErr')).toContainText('Uploaded', { timeout: 45000 });
  id = (await call(teacher, { action: 'mine' })).data.activities.find((a: any) => a.name === 'Slow internet race' && a.classIds.includes(CLASS)).id;
  const page = boy, normal = await weakInternet(page);
  await page.goto(`${SITE}/class-activities/view.html?id=${id}`, { waitUntil: 'commit', timeout: 60000 });
  await expect(page.locator('#b3-slow-load')).toContainText('Loading', { timeout: 15000 });
  // The file needs about 20 seconds here. First the open/closed check, then "Loading…" in the activity's own place, then the activity.
  await expect(page.locator('#waitText')).toContainText('Loading', { timeout: 60000, useInnerText: true });
  await expect(page.locator('#wait')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('#b3-gate-overlay')).toHaveCount(0, { timeout: 60000 });
  await shot(page, 'activity-weak-internet');
  await expect(game(page).locator('#status')).toBeVisible({ timeout: 90000 });
  await expect(page.locator('#wait')).toBeHidden({ timeout: 90000 }); // the first part shows before the whole file is here
  await normal();
});

test('in a race the internet drops: he is not thrown out and keeps his points', async () => {
  await teacher.goto(`${SITE}/class-activities/view.html?id=${id}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await boy.goto(`${SITE}/class-activities/view.html?id=${id}`, { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('iframe[sandbox]')).toBeAttached({ timeout: 45000 });
  await teacher.locator('#compete').click({ timeout: 45000 });
  await expect(boy.locator('#hold')).toContainText('Get ready!', { timeout: 20000 });
  await expect(boy.locator('#hold')).toBeVisible({ timeout: 30000 }); // the page itself is showing, not only its hidden text
  await teacher.locator('#lsStart').click({ timeout: 20000 });
  await expect(boy.locator('#hold .ls-big')).toHaveText(/^[123]$/, { timeout: 10000 });
  await expect(boy.locator('#hold')).toBeHidden({ timeout: 20000 });
  const right = async () => { const a = await game(boy).locator('#letter').getAttribute('data-answer'); await game(boy).locator('#answers').getByRole('button', { name: String(a), exact: true }).click({ timeout: 15000 }); await boy.waitForTimeout(1500); };
  const score = teacher.locator('#live .ls-row', { hasText: boyAccount!.name }).locator('.ls-score');
  await right(); await right(); await expect(score).toHaveText('20', { timeout: 10000 });
  await boy.context().setOffline(true);
  await expect(boy.locator('#wait')).toContainText('Trying to reconnect', { timeout: 100000 });
  await shot(boy, 'race-internet-dropped');
  await boy.context().setOffline(false);
  await expect(boy.locator('#wait')).toBeHidden({ timeout: 40000 });
  await expect(game(boy).locator('#status')).toHaveText('Right answers: 2');
  await right(); await expect(score).toHaveText('30', { timeout: 20000 });
  await shot(boy, 'race-goes-on-with-his-points');
  await shot(teacher, 'teacher-still-sees-his-points');
});
