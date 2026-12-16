import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Playground Games worlds with two FRESH fictional boys (made for this run and deleted after it), on a staging preview:
// the host picks a world, the other boy sees it in his list and in the room but cannot change it, both screens play on the same
// map, and the three games work as before in the new worlds: a chase ends in a tag (Regular Tag), a grab (Reverse Tag), a catch (Manhunt).
// Run on GitHub with students=5. FTT_PGWORLDS_PREVIEW = preview address, FTT_PGWORLDS_BOYS = the run's fresh boys file.
const SITE = String(process.env.FTT_PGWORLDS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PGWORLDS_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_PGWORLDS_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_PGWORLDS_BOYS, 'utf8')) as { classId: string; className: string; boys: { name: string; passcode: string }[] } : null;
const SHOTS = process.env.FTT_PGWORLDS_SHOTS || path.join('staging-results', 'playground-worlds-shots');
fs.mkdirSync(SHOTS, { recursive: true });
test.skip(!SITE || !FRESH || FRESH.boys.length < 2 || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: run on GitHub with students=5 (fresh boys) and the staging preview address.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(8 * 60 * 1000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [], pageErrors: string[] = [];
let host: Page, guest: Page;
async function signedIn(browser: Browser, boy: { name: string; passcode: string }, view: '2d' | '3d') {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx);
  await ctx.addInitScript(v => { try { localStorage.setItem('pgViewPrefV1', v); } catch (_) { /* blank page */ } }, view);
  const page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(String(e && e.message || e))); page.on('dialog', d => d.accept().catch(() => undefined));
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy.name); await page.locator('#classPinInput').fill(boy.passcode); await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: FRESH!.className });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  return page;
}
// Every game starts closed for a new class. The run's own fresh class gets the Playground games opened with the same record the
// teacher's 🔒 panel writes (staging database only, signed in as the fictional staging owner of the GitHub run).
async function openGames() {
  if (!/^TEST-/.test(FRESH!.classId) || /^TEST-(ALEF|BEIS)$/.test(FRESH!.classId)) throw new Error('only the run\'s own fresh class');
  for (const id of ['tag', 'manhunt']) {
    const r = await fetch(`https://fun-torah-tools-staging-default-rtdb.firebaseio.com/multiplayerCenter/workspaces/b3-2026/classes/${FRESH!.classId}/itemAccess/defaultOn/${id}.json`, { method: "PUT", headers: { Authorization: "Bearer " + process.env.ACCESS_TOKEN }, body: "true" });
    expect(r.ok, 'open ' + id + ': ' + r.status).toBe(true);
  }
}
test.beforeAll(async ({ browser }) => { await openGames(); host = await signedIn(browser, FRESH!.boys[0], '2d'); guest = await signedIn(browser, FRESH!.boys[1], '3d'); });
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

const state = (page: Page) => page.evaluate(() => (window as any).__pgDebug.state());
// Walk this boy to the other one (as his own screen shows him), around things in the way, until `done`.
async function chase(page: Page, done: () => Promise<boolean>, maxMs = 75000) {
  const t0 = Date.now(); let held: string[] = [], lastD = 1e9, checked = Date.now(), nudge = 0, side = 1;
  const keys = async (want: string[]) => { for (const k of held) if (!want.includes(k)) await page.keyboard.up(k); for (const k of want) if (!held.includes(k)) await page.keyboard.down(k); held = want; };
  let ok = false;
  while (Date.now() - t0 < maxMs && !(ok = await done())) {
    const s = await state(page), o = s.others?.[0]; if (!o) { await page.waitForTimeout(200); continue; }
    let dx = o.x - s.x, dy = o.y - s.y; const d = Math.hypot(dx, dy);
    if (Date.now() - checked > 1000) { if (d > lastD - 1) { nudge = Date.now() + 900; side = -side; } lastD = d; checked = Date.now(); }
    if (Date.now() < nudge) { const t = dx; dx = -dy * side; dy = t * side; }
    await keys([dx > 0.3 ? 'ArrowRight' : dx < -0.3 ? 'ArrowLeft' : '', dy > 0.3 ? 'ArrowDown' : dy < -0.3 ? 'ArrowUp' : ''].filter(Boolean));
    await page.waitForTimeout(80);
  }
  await keys([]); return ok;
}

const ROUNDS = [
  { game: 'tag', world: 'space', label: /Space/ }, { game: 'reverse', world: 'desert', label: /Desert/ },
  { game: 'manhunt', world: 'underwater', label: /Underwater/ }, { game: 'tag', world: 'city', label: /City/ }, { game: 'tag', world: 'playground', label: /Playground/ }
];
for (const r of ROUNDS) test(`${r.game} in ${r.world}: both boys play on the same map and the game works as before`, async () => {
  for (const p of [host, guest]) { await p.goto(`${SITE}/multiplayer/playground.html?game=${r.game}&pgdebug=1`, { waitUntil: 'domcontentloaded' }); await expect(p.locator('#pgLobby')).toBeVisible({ timeout: 60000 }); }
  // Start with another world, then change it in the room: the second boy's list and room follow.
  await host.locator(`#pgWorlds [data-world="${r.world === 'space' ? 'city' : 'space'}"]`).click();
  if (r.world === 'space') await shot(host, 'lobby-pick-a-world');
  await host.locator('#pgCreate').click(); await expect(host.locator('#pgRoom')).toBeVisible({ timeout: 30000 });
  await host.locator(`#pgRoomWorlds [data-world="${r.world}"]`).click();
  await expect(guest.locator('#pgRooms .pg-room').first()).toContainText(r.label, { timeout: 40000 });
  await guest.locator('#pgRooms .pg-room').getByRole('button', { name: 'Join' }).first().click();
  await expect(guest.locator('#pgRoomWorld')).toContainText(r.label, { timeout: 30000 });
  await expect(guest.locator('#pgRoomWorlds')).toBeHidden();
  await expect(host.locator('#pgStart')).toContainText('2 players', { timeout: 30000 });
  if (r.world === 'space') { await shot(host, 'room-host-can-change-the-world'); await shot(guest, 'room-other-boy-sees-the-world'); }
  await host.locator('#pgStart').click();
  for (const p of [host, guest]) await expect.poll(async () => (await state(p)).phase, { timeout: 60000 }).toBe('play');
  const a = await state(host), b = await state(guest);
  expect(a.world).toBe(r.world); expect(b.world).toBe(r.world); expect(a.map).toEqual(b.map);
  await shot(host, `${r.world}-${r.game}-2d`); await shot(guest, `${r.world}-${r.game}-3d`);
  // Who runs at whom: IT / the seeker chases; in Reverse Tag the boy who is NOT IT chases. The 3D boy turns to 2D so the arrow keys point the same way.
  await guest.locator('#pgView').click();
  const hostRuns = r.game === 'manhunt' ? a.tm === 's' : r.game === 'tag' ? a.it : !a.it, runner = hostRuns ? host : guest, other = hostRuns ? guest : host;
  await host.waitForTimeout(3200);   // the safe seconds after somebody becomes IT
  const done = async () => { const o = await state(other), m = await state(runner); return r.game === 'manhunt' ? o.tm === 's' : r.game === 'tag' ? !!o.it : !!m.it; };
  expect(await chase(runner, done), 'the chase ends in a tag').toBe(true);
  if (r.game !== 'manhunt') await expect.poll(async () => [(await state(host)).it, (await state(guest)).it].filter(Boolean).length, { timeout: 8000 }).toBe(1);
  await shot(other, `${r.world}-${r.game}-tagged`);
  if (r.game === 'manhunt') await expect(host.locator('#pgResult')).toContainText('The seekers win', { timeout: 15000 });
  for (const p of [guest, host]) await p.goto('about:blank');
  await host.waitForTimeout(1500);
});
test('no page errors', () => { expect(pageErrors).toEqual([]); });
