import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials } from './staging-common';
import { findOverlaps } from '../e2e/helpers/overlap-detector';

// Fair Manhunt: two fictional boys in this test's OWN temporary class play one whole real round. Both screens are read all the time:
// neither side may ever see the other outside the shared sight rule. Then: steps and footprints, the bush, the flash, the catch.
//   FTT_MANHUNT_PREVIEW = the preview address, FTT_STAGING_CREDENTIALS_FILE = the ignored credentials file.
const SITE = String(process.env.FTT_MANHUNT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_MANHUNT_PREVIEW must be a fun-torah-tools-staging address.');
const OUT = process.env.FTT_MANHUNT_SHOTS || path.join('staging-results', 'manhunt-fair-sight');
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


test.setTimeout(8 * 60 * 1000);
test.skip(!SITE || alef.length < 2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_MANHUNT_PREVIEW and the fictional staging credentials to run this');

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
    try { localStorage.setItem('pgViewPrefV1', '2d'); } catch (_) { /* 2D: both boys see the same directions */ }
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
  CLASS = tempClass('create', '--name', 'manhunt-' + Date.now().toString(36), ...ids.flatMap(id => ['--student', id]), '--teacher', (teacherAccount as any).uid);
  for (let i = 0; i < 2; i++) { const p = await newPage(browser); boys.push(p); await signIn(p, alef[i]); }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { tempClass('delete', CLASS); } catch (_) { console.error('Could not delete the temporary class ' + CLASS); } }
});

const state = (p: Page): Promise<any> => p.evaluate(() => (window as any).__pgDebug.state());
const shot = (p: Page, name: string) => p.screenshot({ path: path.join(OUT, name + '.png') });
const held = new Map<Page, string[]>();
async function keys(p: Page, want: string[]) {
  const have = held.get(p) || [];
  for (const k of have) if (!want.includes(k)) await p.keyboard.up(k);
  for (const k of want) if (!have.includes(k)) await p.keyboard.down(k);
  held.set(p, want);
}
// Walk with real keys towards a spot until `near`, going around things in the way. onStep: called about 10 times a second.
async function walk(p: Page, to: () => Promise<[number, number]>, near: number, ms: number, onStep?: (s: any) => Promise<boolean | void>) {
  const end = Date.now() + ms; let last = 1e9, check = Date.now(), around = 0, side = 1;
  while (Date.now() < end) {
    const s = await state(p), [x, y] = await to(); let dx = x - s.x, dy = y - s.y; const d = Math.hypot(dx, dy);
    if (d <= near || s.over) { await keys(p, []); return d; }
    if (onStep && await onStep(s)) { await keys(p, []); return d; }
    if (Date.now() - check > 900) { if (d > last - 0.6 && Date.now() > around) { around = Date.now() + 800; side = -side; } last = d; check = Date.now(); }
    if (Date.now() < around) { const t = dx; dx = -dy * side; dy = t * side; }
    await keys(p, [Math.abs(dx) > 0.25 ? (dx > 0 ? 'ArrowRight' : 'ArrowLeft') : '', Math.abs(dy) > 0.25 ? (dy > 0 ? 'ArrowDown' : 'ArrowUp') : ''].filter(Boolean));
    await p.waitForTimeout(80);
  }
  await keys(p, []); return 1e9;
}

test('one whole Manhunt round: the same sight rule for both, steps, the bush, the flash and the catch', async () => {
  for (const b of boys) { await b.goto(`${SITE}/multiplayer/playground.html?game=manhunt&classId=${CLASS}&pgdebug=1`, { waitUntil: 'domcontentloaded' }); await expect(b.locator('#pgLobby')).toBeVisible({ timeout: 60000 }); }
  await shot(boys[0], '01-lobby-manhunt-rules');
  await boys[0].locator('#pgCreate').click();
  const join = boys[1].locator('#pgRooms .pg-room').getByRole('button', { name: 'Join' });
  await expect(join).toBeVisible({ timeout: 40000 }); await join.click();
  await expect(boys[0].locator('#pgStart')).toContainText('2 players', { timeout: 30000 });
  await boys[0].locator('#pgStart').click();
  for (const b of boys) await b.waitForFunction(() => { const s = (window as any).__pgDebug?.state(); return s && s.inRound && s.phase !== 'count'; }, null, { timeout: 40000 });
  const first = await state(boys[0]), hider = first.tm === 'h' ? boys[0] : boys[1], seeker = hider === boys[0] ? boys[1] : boys[0];

  // Both screens, all round long: whoever is seen must be near enough.
  const watch = (p: Page) => p.evaluate(() => {
    const w = window as any; w.__bad = []; w.__n = 0; w.__seen = 0; w.__flash = 0;
    setInterval(() => { const s = w.__pgDebug.state(); if (!s.inRound || s.over || s.phase !== 'play') return; w.__n++; if (s.flash) w.__flash++;
      for (const id of s.sees) { const o = s.others.find((q: any) => q.id === id), d = Math.hypot(o.x - s.x, o.y - s.y); if (o.tm === s.tm) continue; w.__seen++; if (d > (s.tm === 's' ? 11 : 9) + 0.6) w.__bad.push([s.tm, d]); } }, 100);
  });
  await watch(hider); await watch(seeker);
  await expect(hider.locator('#pgSound')).toBeVisible();

  // He hides in the bush farthest from the seeker that he can still reach while the seeker counts.
  const h0 = await state(hider), s0 = await state(seeker);
  const [bx, by, br] = h0.bushes.filter((b: number[]) => Math.hypot(b[0] - h0.x, b[1] - h0.y) < 45).sort((a: number[], b: number[]) => Math.hypot(b[0] - s0.x, b[1] - s0.y) - Math.hypot(a[0] - s0.x, a[1] - s0.y))[0];
  const bush = async (): Promise<[number, number]> => [bx, by];
  expect(await walk(hider, bush, Math.min(0.5, br / 2), 30000), 'he reached the bush').toBeLessThan(1);
  await hider.waitForTimeout(900);
  await seeker.waitForFunction(() => (window as any).__pgDebug.state().phase === 'play', null, { timeout: 30000 });
  await shot(hider, '02-hider-still-in-the-bush'); await shot(seeker, '03-seeker-far-away-nobody-on-the-map');
  expect(await findOverlaps(hider)).toEqual([]);
  const far = await state(seeker), far2 = await state(hider);
  if (Math.hypot(far.x - bx, far.y - by) > 14) { expect(far.sees).toEqual([]); expect(far2.sees, 'the hider no longer sees a far seeker').toEqual([]); expect(far2.steps).toEqual([]); }

  // The seeker walks up: the hider hears him before he sees him. The seeker does not see the boy who stands still.
  let foot = false, looks = 0;
  const d = await walk(seeker, bush, 6, 60000, async () => {
    const h = await state(hider), s = await state(seeker);
    if (Math.hypot(s.x - bx, s.y - by) > 2.6) { looks++; expect(s.sees, 'still in the bush = hidden').toEqual([]); expect(s.steps, 'standing still is silent').toEqual([]); }
    if (!foot && h.steps.length && !h.steps[0].seen && h.steps[0].near > 0.1) { foot = true; await shot(hider, '04-hider-sees-a-footprint-of-the-unseen-seeker'); }
  });
  expect(d, 'the seeker got near the bush').toBeLessThan(6.2);
  expect(looks).toBeGreaterThan(10); expect(foot, 'a footprint showed before the seeker was seen').toBe(true);
  await shot(seeker, '05-seeker-near-the-bush-sees-nobody');
  console.log('sound', (await state(hider)).sound, (await state(seeker)).sound);
  expect((await state(hider)).sound).toBe('running');

  // The hider moves in the bush: it shakes, he is seen and heard. He stands still: hidden again.
  let seen = false, heard = false;
  for (let i = 0; i < 12 && !(seen && heard); i++) {
    await keys(hider, [i % 2 ? 'ArrowLeft' : 'ArrowRight']); await hider.waitForTimeout(90);
    const s = await state(seeker); await keys(hider, []);   // short steps: he must not run into the seeker
    if (s.sees.length && !seen) { seen = true; await shot(seeker, '06-hider-moves-the-bush-shakes-he-is-seen'); } if (s.steps.length) heard = true;
  }
  await keys(hider, []);
  expect(seen, 'moving in a bush shows him').toBe(true); expect(heard, 'moving is heard').toBe(true);
  await walk(hider, bush, 0.5, 5000); await hider.waitForTimeout(1200);
  const again = await state(seeker);
  expect(again.over, 'the round is still on').toBe(false);
  if (Math.hypot(again.x - bx, again.y - by) > 2.6) expect(again.sees, 'still again = hidden again').toEqual([]);

  // The last 30 seconds: his spot flashes on the seeker's map only.
  await seeker.waitForFunction(() => { const s = (window as any).__pgDebug.state(); return s.flash && s.left < 29500; }, null, { timeout: 170000, polling: 50 });
  await shot(seeker, '07-last-30-seconds-hider-flashes-on-the-seekers-map'); await shot(hider, '08-hider-is-told');
  await expect(seeker.locator('#pgHudTime')).toContainText('0:2');

  // The seeker walks into him: caught, and the seekers win.
  await seeker.locator('#pgView').click(); await seeker.waitForTimeout(400); await shot(seeker, '09-seeker-3d-view');
  const clash = await seeker.evaluate(() => { const bar = Array.from(document.querySelectorAll('.pg-viewbar button')).filter(b => b.getClientRects().length).map(b => b.getBoundingClientRect()); const notes = Array.from(document.querySelectorAll('.pg-toast')).map(n => n.getBoundingClientRect()); return { notes: notes.length, hits: notes.filter(n => bar.some(b => n.left < b.right && n.right > b.left && n.top < b.bottom && n.bottom > b.top)).length }; });
  console.log('messages', JSON.stringify(clash)); expect(clash.hits, 'a message never sits on the 3D buttons').toBe(0);
  await seeker.locator('#pgView').click();
  await walk(seeker, async () => { const h = await state(hider); return [h.x, h.y]; }, 0.3, 20000, async () => (await state(hider)).tm === 's');
  await expect(seeker.locator('#pgResult')).toContainText('The seekers win', { timeout: 15000 });
  await shot(seeker, '10-caught-the-seekers-win');
  for (const [name, p] of [['hider', hider], ['seeker', seeker]] as [string, Page][]) {
    const r = await p.evaluate(() => { const w = window as any; return { bad: w.__bad, n: w.__n, seen: w.__seen, flash: w.__flash }; });
    console.log(name, JSON.stringify(r)); expect(r.n).toBeGreaterThan(300); expect(r.bad, name + ' never sees anyone out of range').toEqual([]);
  }
  expect(pageErrors).toEqual([]);
});
