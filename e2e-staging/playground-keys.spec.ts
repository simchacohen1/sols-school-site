import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Manhunt in 3D: a boy who hides must always be able to move. Two fictional boys in this test's OWN temporary class play real
// rounds; each check holds real keys and reads where the game says he is.
//   FTT_PGKEYS_PREVIEW = the preview address, FTT_STAGING_CREDENTIALS_FILE = the ignored credentials file.
const SITE = String(process.env.FTT_PGKEYS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PGKEYS_PREVIEW must be a fun-torah-tools-staging address.');
const OUT = process.env.FTT_PGKEYS_SHOTS || path.join('staging-results', 'playground-keys');
fs.mkdirSync(OUT, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const WS = 'b3-2026';
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
let CLASS = '';
let ownerToken = '';
async function getOwnerToken() {
  if (ownerToken) return ownerToken;
  const cfg = await (await fetch('https://fun-torah-tools-staging.web.app/staging/firebase-config.generated.js')).text();
  const key = JSON.parse(/Object\.freeze\((\{.*?\})\)/.exec(cfg)![1]).apiKey;
  const r: any = await (await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(key), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: (ownerAccount as any).email, password: (ownerAccount as any).password, returnSecureToken: true }) })).json();
  if (!r.idToken) throw new Error('could not sign in the staging owner to make the temporary class');
  ownerToken = r.idToken; return ownerToken;
}
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8', env: { ...process.env, FTT_STAGING_ID_TOKEN: ownerToken } }).trim().split(/\s+/).pop()!;


test.setTimeout(6 * 60 * 1000);
test.skip(!SITE || alef.length < 2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_PGKEYS_PREVIEW and the fictional staging credentials to run this');

const contexts: BrowserContext[] = [];
const pageErrors: string[] = [];
const boys: Page[] = [];
async function signIn(page: Page, s: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(s.name);
  await page.locator('#classPinInput').fill(s.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}


async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('pgViewPrefV1', '3d'); } catch (_) { /* 3D, as the boy had it */ }
    // ?slowpc=<ms>: this screen draws one picture every <ms>, like a computer that is too slow for 3D.
    const ms = Number(new URLSearchParams(location.search).get('slowpc')) || 0;
    if (ms) { const real = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = cb => window.setTimeout(() => real(cb), ms) as any; }
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(String(e && e.message || e)));
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
test.beforeAll(async ({ browser }) => {
  await getOwnerToken();
  const members: Record<string, any> = await (await fetch(`${DB}/b3Games/workspaces/${WS}/classes/TEST-ALEF/members.json?auth=${encodeURIComponent(ownerToken)}`)).json() || {};
  const ids = alef.slice(0, 2).map(s => Object.keys(members).find(id => (members[id]?.name || '').trim().toLowerCase() === s.name.trim().toLowerCase()) || '');
  if (ids.some(id => !id)) throw new Error('could not match the fictional boys to their ids');
  CLASS = tempClass('create', '--name', 'pg-keys-' + Date.now().toString(36), ...ids.flatMap(id => ['--student', id]), '--teacher', (teacherAccount as any).uid);
  for (let i = 0; i < 2; i++) { const p = await newPage(browser); boys.push(p); await signIn(p, alef[i]); }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { tempClass('delete', CLASS); } catch (_) { console.error('Could not delete the temporary class ' + CLASS); } }
});

const state = (p: Page): Promise<any> => p.evaluate(() => (window as any).__pgDebug.state());
// A new round; gives back the boy who hides and the boy who seeks.
async function round(extra = '') {
  for (const b of [...boys].reverse()) await b.goto('about:blank');
  await boys[0].waitForTimeout(1500);
  for (const b of boys) {
    await b.goto(`${SITE}/multiplayer/playground.html?game=manhunt&classId=${CLASS}&pgdebug=1${extra}`, { waitUntil: 'domcontentloaded' });
    await expect(b.locator('#pgLobby')).toBeVisible({ timeout: 60000 });
  }
  await boys[0].locator('#pgCreate').click();
  const join = boys[1].locator('#pgRooms .pg-room').getByRole('button', { name: 'Join' });
  await expect(join).toBeVisible({ timeout: 40000 }); await join.click();
  await expect(boys[0].locator('#pgStart')).toContainText('2 players', { timeout: 30000 });
  await boys[0].locator('#pgStart').click();
  for (const b of boys) await b.waitForFunction(() => { const s = (window as any).__pgDebug?.state(); return s && s.inRound && s.phase !== 'count'; }, null, { timeout: 40000 });
  const first = await state(boys[0]);
  const hider = first.tm === 'h' ? boys[0] : boys[1], seeker = hider === boys[0] ? boys[1] : boys[0];
  await expect(hider.locator('#pgView')).toHaveAttribute('data-view', '3d');
  return { hider, seeker };
}
// How far he gets while one key is held.
async function hold(page: Page, key: string, ms = 600) {
  const a = await state(page); await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key);
  const b = await state(page); return { d: Math.hypot(b.x - a.x, b.y - a.y), s: (b.t - a.t) / 1000 };
}
// There and back, so he ends near where he began and one thing in the way cannot fail the check.
async function moves(page: Page, what: string, pairs = [['ArrowLeft', 'ArrowRight'], ['a', 'd']]) {
  for (const pair of pairs) { const x = await hold(page, pair[0]), y = await hold(page, pair[1]); expect.soft(Math.max(x.d, y.d), what + ': ' + pair.join(' / ') + ' moves him').toBeGreaterThan(1.5); }
}
const shot = (p: Page, name: string) => p.screenshot({ path: path.join(OUT, name + '.png') });

test('a hider moves with every key, and the seeker sees him there', async () => {
  const { hider, seeker } = await round();
  await shot(hider, '1-hider-3d-before-moving');
  await moves(hider, 'round start, no click', [['ArrowLeft', 'ArrowRight'], ['ArrowUp', 'ArrowDown'], ['a', 'd'], ['w', 's']]);
  await hold(hider, 'ArrowLeft', 1000); await hider.waitForTimeout(900);
  await shot(hider, '2-hider-3d-after-moving');
  const h = await state(hider), seen = (await state(seeker)).others.find((o: any) => o.id === h.me);
  expect(Math.hypot(seen.x - h.x, seen.y - h.y), 'the other screen has him in the same place').toBeLessThan(0.5);
  await seeker.waitForFunction(() => (window as any).__pgDebug.state().phase === 'play', null, { timeout: 30000 });
  await moves(seeker, 'the seeker');
});
test('a hider still moves after clicks, pop-ups and frames', async () => {
  const { hider } = await round();
  await hider.locator('#pgView').click(); await hider.locator('#pgView').click();
  await moves(hider, 'after the 2D / 3D button');
  await hider.locator('#pgRotR').click(); await moves(hider, 'after the turn button');
  await hider.locator('#pgTitle').click(); await moves(hider, 'after a click outside the game');
  // A pop-up with a text box over part of the page, closed with its button.
  await hider.evaluate(() => {
    const d = document.createElement('div'); d.id = 'testPop'; d.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99;background:#fff;padding:10px';
    d.innerHTML = '<textarea></textarea><button>Close</button>'; d.querySelector('button')!.onclick = () => { d.style.display = 'none'; }; document.body.append(d);
  });
  await hider.locator('#testPop textarea').click();
  const before = await state(hider); await hider.keyboard.type('wasd'); const after = await state(hider);
  expect(await hider.locator('#testPop textarea').inputValue(), 'letters go in the box he is typing in').toBe('wasd');
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(0.1);
  await hider.locator('#testPop button').click(); await moves(hider, 'after a pop-up closed');
  // A lesson frame covers the game and has the keyboard, then closes by itself (no click).
  await hider.evaluate(() => { const f = document.createElement('iframe'); f.id = 'testFrame'; f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:99;background:#fff'; f.srcdoc = '<input id=i>'; document.body.append(f); });
  await hider.frameLocator('#testFrame').locator('#i').click();
  await hider.evaluate(() => { document.getElementById('testFrame')!.style.display = 'none'; });
  await hider.waitForTimeout(500); await moves(hider, 'after a frame closed by itself');
  // A frame that stays on the screen: the line under the game tells him what to do, and one click brings the keys back.
  await hider.evaluate(() => { document.getElementById('testFrame')!.style.cssText = 'position:fixed;left:0;top:0;width:180px;height:60px;z-index:99;background:#fff'; });
  await hider.frameLocator('#testFrame').locator('#i').click();
  await expect.soft(hider.locator('.pg-keys')).toHaveText('👆 Click the game to move');
  await shot(hider, '3-hint-when-keys-are-elsewhere');
  await hider.evaluate(() => { document.getElementById('testFrame')!.style.top = '-900px'; });
  expect.soft(await overlapsAtEverySize(hider)).toEqual([]);
  await hider.setViewportSize({ width: 1366, height: 768 });
  await hider.locator('#pgCanvas').click(); await moves(hider, 'after one click on the game');
  await expect.soft(hider.locator('.pg-keys')).toContainText('Move with the arrow keys');
});
test('W A S D on a Hebrew keyboard', async () => {
  const { hider } = await round();
  const press = (type: string, code: string, key: string) => hider.evaluate(([t, c, k]) => { (document.activeElement || document.body).dispatchEvent(new KeyboardEvent(t, { code: c, key: k, bubbles: true, cancelable: true })); }, [type, code, key]);
  let best = 0;
  for (const [code, key] of [['KeyA', 'ש'], ['KeyD', 'ג']]) {
    const a = await state(hider); await press('keydown', code, key); await hider.waitForTimeout(600); await press('keyup', code, key);
    const b = await state(hider); best = Math.max(best, Math.hypot(b.x - a.x, b.y - a.y));
  }
  expect(best).toBeGreaterThan(1.5);
});
test('a hider on a computer too slow for 3D still runs at full speed', async () => {
  const { hider } = await round('&slowpc=350');
  const x = await hold(hider, 'ArrowLeft', 2500), y = await hold(hider, 'ArrowRight', 2500);
  const speed = Math.max(x.d / x.s, y.d / y.s); console.log('slow 3D speed (units a second, normal 6.2): ' + speed.toFixed(2));
  expect(speed).toBeGreaterThan(4);
});
test('no page errors', () => { expect(pageErrors).toEqual([]); });
