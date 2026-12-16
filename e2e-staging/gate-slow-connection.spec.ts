import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';

// A boy on a slow connection, in a class whose games are OPEN, must never read "Games are closed": he sees "Checking… (slow
// connection)", then (no answer for 30 s) "Can't reach the server", and the Arcade opens by itself when the answer comes. "Closed"
// shows only when the teacher really closed the games. One teacher and one fictional boy, in this session's OWN temporary class.
// Set FTT_SLOWGATE_PREVIEW to the preview address. Chromium only (the throttling uses its DevTools connection).
const SITE = String(process.env.FTT_SLOWGATE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SLOWGATE_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SLOWGATE_SHOTS || path.join('staging-results', 'slowgate-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
// On GitHub (students=5) this run has its OWN fresh boy and its own class names: the shared test boy is used by every session's runs at the
// same time, and another run can put him in its class or send a page to his screen in the middle of this test.
type TestBoy = { id: string; name: string; passcode: string };
const freshBoy: TestBoy | null = process.env.FTT_SLOWGATE_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_SLOWGATE_BOYS!, 'utf8')).boys[2] : null;
const RUN = process.env.GITHUB_RUN_ID ? '-' + process.env.GITHUB_RUN_ID : '';
const sharedBoy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const boyAccount: TestBoy | undefined = freshBoy || (sharedBoy && { id: 'test_student_alef', name: sharedBoy.name, passcode: sharedBoy.passcode });
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner') as any;
let CLASS = '', ownerToken = '';
async function getOwnerToken() {
  const cfg = await (await fetch('https://fun-torah-tools-staging.web.app/staging/firebase-config.generated.js')).text();
  const key = JSON.parse(/Object\.freeze\((\{.*?\})\)/.exec(cfg)![1]).apiKey;
  const r: any = await (await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(key), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: ownerAccount.email, password: ownerAccount.password, returnSecureToken: true }) })).json();
  if (!r.idToken) throw new Error('could not sign in the staging owner to make the temporary class');
  ownerToken = r.idToken;
}
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8', env: { ...process.env, FTT_STAGING_ID_TOKEN: ownerToken } }).trim().split(/\s+/).pop()!;

test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);
test.use({ actionTimeout: 30000 });
test.skip(!SITE || !boyAccount || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_SLOWGATE_PREVIEW and the fictional staging credentials to run this');

const contexts: BrowserContext[] = [];
const watches: PageWatch[] = [];
let boy: Page, teacher: Page, n = 0;
// What the boy's database answers are doing right now: normal, slow (each one that many ms late), or never answering.
let net: { delay: number; stall: boolean } = { delay: 0, stall: false };
const shot = async (name: string) => { n += 1; await boy.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  watches.push(await watchPage(page));
  return page;
}
const gateTitle = (page: Page) => page.locator('#b3-gate-overlay #b3GateTitle');
const openArcade = () => boy.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}`, { waitUntil: 'commit', timeout: 120000 });
const titlesSeen = () => boy.evaluate(() => (window as any).__gateTitles as string[]);
const gamesShown = async (timeout: number) => {
  await expect(boy.locator('.game-launch').first()).toBeVisible({ timeout });
  // The list is drawn under the cover before the check is finished: open means the cover is gone too.
  await expect(boy.locator('#b3-gate-overlay')).toHaveCount(0, { timeout });
  await expect(boy.locator('#b3StudentLockCover')).toBeHidden();
};

test.beforeAll(async ({ browser }) => {
  await getOwnerToken();
  try { tempClass('delete', 'TEST-SLOWGATE' + RUN); } catch (_) { /* nothing left over */ }
  CLASS = tempClass('create', '--name', 'slowgate' + RUN, '--student', boyAccount!.id, '--teacher', teacherAccount.uid);
  boy = await newPage(browser);
  // Every title the cover ever shows on a page, so a "closed" that flashes by is caught too.
  await boy.addInitScript(() => {
    const seen: string[] = []; (window as any).__gateTitles = seen;
    setInterval(() => { const t = document.querySelector('#b3GateTitle')?.textContent || ''; if (t && seen[seen.length - 1] !== t) seen.push(t); }, 50);
  });
  await boy.route(/firebaseio\.com\/.*\.json/, async route => {
    if (route.request().headers()['accept']?.includes('event-stream')) return route.continue();
    while (net.stall) await new Promise(r => setTimeout(r, 250));
    if (net.delay) await new Promise(r => setTimeout(r, net.delay));
    await route.continue().catch(() => undefined);   // the page may have given up on it already
  });
  await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
  await boy.locator('#studentNameInput').fill(boyAccount!.name);
  await boy.locator('#classPinInput').fill(boyAccount!.passcode);
  await boy.locator('#studentSignInBtn').click();
  const pick = boy.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
  await pick.or(boy.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(boy.locator('#studentBar')).toBeVisible({ timeout: 45000 });
});
test.afterAll(async () => {
  net = { delay: 0, stall: false };
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { tempClass('delete', CLASS); } catch (_) { console.error('Could not delete the temporary class ' + CLASS); } }
  for (const w of watches) expect(w.productionRequests, 'requests to production').toEqual([]);
});

test('1. normal connection: the open Arcade opens', async () => {
  await openArcade();
  await gamesShown(60000);
  await shot('normal-connection-games-open');
});

test('2. throttled connection (slow 3G, database answers 2.5 s late): "Checking… (slow connection)", then the games; never "closed"', async () => {
  const cdp = await boy.context().newCDPSession(boy);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 50 * 1024, uploadThroughput: 50 * 1024 });
  net.delay = 2500;
  try {
    await openArcade();
    await expect(gateTitle(boy)).toHaveText('Checking… (slow connection)', { timeout: 90000 });
    await shot('slow-connection-checking');
    await gamesShown(150000);
    const seen = await titlesSeen();
    console.log('SLOW: covers shown: ' + JSON.stringify(seen));
    expect(seen.join(' | ')).not.toMatch(/closed|locked/i);
    await shot('slow-connection-games-opened-by-themselves');
  } finally {
    net.delay = 0;
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  }
});

test('3. no answer for over 30 s: "Can\'t reach the server", and it opens with no reload when the connection is back', async () => {
  net.stall = true;
  try {
    await openArcade();
    await expect(gateTitle(boy)).toHaveText('Checking… (slow connection)', { timeout: 30000 });
    await boy.waitForTimeout(12000);
    await expect(gateTitle(boy)).toHaveText('Checking… (slow connection)');
    await expect(gateTitle(boy)).toHaveText("Can't reach the server", { timeout: 40000 });
    await expect(boy.locator('#b3GateMessage')).toContainText('Check your internet');
    await shot('no-answer-cannot-reach-server');
    expect((await titlesSeen()).join(' | ')).not.toMatch(/closed|locked/i);
  } finally { net.stall = false; }
  await gamesShown(60000);
  await shot('connection-back-games-open-no-reload');
});

test('4. the teacher really closes the games: a boy on a slow connection is told they are closed, and Open brings them back', async ({ browser }) => {
  teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount, SITE);
  const setAll = (open: boolean) => teacher.evaluate(async ({ cls, open }) => {
    const w = window as any;
    if (!w.B3ArcadeOpen) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/arcade-open-policy.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    const ids = w.B3ArcadeOpen.ITEMS.map((i: any) => i.id);
    await w.firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls).update(open ? w.B3ArcadeOpen.openWrites(ids, Date.now()) : w.B3ArcadeOpen.closeWrites(ids, Date.now()));
  }, { cls: CLASS, open });
  await setAll(false);
  net.delay = 2500;
  try {
    await openArcade();
    await expect(gateTitle(boy)).toHaveText('Games are closed right now', { timeout: 90000 });
    await shot('really-closed-says-closed');
    await setAll(true);
    await gamesShown(90000);
    await shot('teacher-opened-games-are-back');
  } finally { net.delay = 0; }
});
