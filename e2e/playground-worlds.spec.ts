import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { findOverlaps, OVERLAP_SIZES } from './helpers/overlap-detector';

// The worlds of the Playground Games on the real page, with a pretend in-memory database (no network, no real classes):
// the host picks a world, can change it in the room, the round is played in that world in 2D and in 3D, he can run around in it,
// and nothing on the lobby or room screen overlaps. Set PG_WORLD_SHOTS to a folder to keep the pictures.
const ROOT = path.resolve(__dirname, '..');
const BASE = 'https://worlds.test';
const SHOTS = process.env.PG_WORLD_SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
const WORLDS = ['playground', 'space', 'desert', 'underwater', 'city'];

async function openPage(page: Page, view: '2d' | '3d', errors: string[]) {
  page.on('pageerror', e => errors.push(String(e)));
  await page.route('**/*', route => {
    const url = new URL(route.request().url()), p = decodeURIComponent(url.pathname);
    if (url.origin !== BASE || !/^\/(multiplayer\/(playground[^/]*|center\.css)|assets\/.*)$/.test(p)) return route.fulfill({ contentType: 'text/javascript', body: '' });
    const file = path.join(ROOT, p), type = p.endsWith('.html') ? 'text/html' : p.endsWith('.css') ? 'text/css' : p.endsWith('.svg') ? 'image/svg+xml' : 'text/javascript';
    return fs.existsSync(file) ? route.fulfill({ contentType: type + '; charset=utf-8', body: fs.readFileSync(file) }) : route.fulfill({ status: 404, body: '' });
  });
  await page.addInitScript(v => {
    // This offline fixture exercises normal matches after the Dec. 21 pause.
    // Keep time advancing for countdowns, movement, and heartbeat checks.
    const realNow = Date.now.bind(Date);
    const shift = Math.max(0, Date.parse('2026-12-21T13:01:00Z') - realNow());
    Date.now = () => realNow() + shift;
    localStorage.setItem('pgViewPrefV1', v);
    const tree: any = {}, subs: any[] = [], parts = (p: string) => p.split('/').filter(Boolean);
    const get = (p: string) => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), tree);
    const put = (p: string, val: any) => { const ks = parts(p), last = ks.pop()!; let o = tree; for (const k of ks) o = o[k] = o[k] && typeof o[k] === 'object' ? o[k] : {}; if (val == null) delete o[last]; else o[last] = JSON.parse(JSON.stringify(val), (_k, x) => (x && x.ts0 ? Date.now() : x)); };
    const snap = (p: string) => { const x = get(p); return { key: parts(p).pop(), val: () => (x === undefined ? null : JSON.parse(JSON.stringify(x))), exists: () => x !== undefined }; };
    const fire = () => subs.slice().forEach(s => {
      if (s.ev === 'value') { const j = JSON.stringify(get(s.p)); if (j !== s.last || !s.ran) { s.last = j; s.ran = true; s.fn(snap(s.p)); } return; }
      const now = get(s.p) || {}; s.seen = s.seen || {};
      if (s.ev !== 'child_removed') for (const k of Object.keys(now)) { const j = JSON.stringify(now[k]), was = s.seen[k]; s.seen[k] = j; if (s.ev === 'child_added' ? was === undefined : was !== undefined && was !== j) s.fn(snap(s.p + '/' + k)); }
    });
    const ref = (p: string): any => ({
      child: (c: string) => ref(p + '/' + c), once: async () => snap(p), off: (_e: string, fn: any) => { const i = subs.findIndex(s => s.fn === fn); if (i >= 0) subs.splice(i, 1); },
      on: (ev: string, fn: any) => { subs.push({ p, ev, fn }); setTimeout(fire, 0); },
      set: async (x: any) => { put(p, x); fire(); }, update: async (x: any) => { for (const k of Object.keys(x)) put(p + '/' + k, x[k]); fire(); }, remove: async () => { put(p, null); fire(); },
      transaction: async () => { put(p, null); fire(); }, onDisconnect: () => ({ remove() {}, cancel() {} })
    });
    put('.info/connected', true);
    const database: any = () => ({ ref }); database.ServerValue = { TIMESTAMP: { ts0: 1 } };
    Object.assign(window, {
      B3_FIREBASE_CONFIG: {}, __db: { get, ref }, firebase: { apps: [1], initializeApp() {}, database, auth: () => ({ onAuthStateChanged: (f: any) => setTimeout(() => f({ uid: 'u1' }), 0) }) },
      B3MultiplayerIdentity: { resolve: async () => ({ participantId: 'boy1', participantName: 'Test Mendel', role: 'student', workspaceId: 'w', classId: 'c', className: 'Pretend class' }) }
    });
  }, view);
  await page.goto(BASE + '/multiplayer/playground.html?game=tag&pgdebug=1');
  await expect(page.locator('#pgLobby')).toBeVisible();
}
const state = (page: Page) => page.evaluate(() => (window as any).__pgDebug.state());
// A pretend classmate: he stands a little to the side of the middle of the map and keeps reporting in.
const addBoy = (page: Page) => page.evaluate(() => {
  const w = window as any, rooms = 'multiplayerCenter/workspaces/w/classes/c/games/tag/rooms', code = Object.keys(w.__db.get(rooms))[0];
  const tick = () => { const s = w.__pgDebug.state(), room = w.__db.get(rooms + '/' + code); if (room) w.__db.ref(rooms + '/' + code + '/players/boy2').update({ n: 'Test Levi', a: 'comet', ts: { ts0: 1 }, tab: 't2', r: room.m.round || 0, it: room.m.it === 'boy2' ? 1 : 0, x: s.inRound ? s.map[0] / 2 + 2 : 0, y: s.inRound ? s.map[1] * 0.375 + 1.5 : 0, d: 1.5, v: 0 }); };
  tick(); setInterval(tick, 400);
});

test('the lobby and the room: pick a world, change it, nothing overlaps', async ({ page }) => {
  const errors: string[] = [];
  await openPage(page, '2d', errors);
  await expect(page.locator('#pgWorlds .pg-world')).toHaveText([/Playground/, /Space/, /Desert/, /Underwater/, /City/]);
  await expect(page.locator('#pgWorlds [data-world="playground"]')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#pgWorlds [data-world="space"]').click();
  await expect(page.locator('#pgWorlds [data-world="space"]')).toHaveAttribute('aria-checked', 'true');
  for (const s of OVERLAP_SIZES) { await page.setViewportSize({ width: s.width, height: s.height }); expect(await findOverlaps(page)).toEqual([]); }
  await page.setViewportSize({ width: 1366, height: 768 }); await shot(page, 'lobby');
  await page.locator('#pgCreate').click();
  await expect(page.locator('#pgRoomWorlds [data-world="space"]')).toHaveAttribute('aria-checked', 'true');
  await addBoy(page);
  await page.locator('#pgRoomWorlds [data-world="city"]').click();
  await expect(page.locator('#pgRoomWorlds [data-world="city"]')).toHaveAttribute('aria-checked', 'true');
  for (const s of OVERLAP_SIZES) { await page.setViewportSize({ width: s.width, height: s.height }); expect(await findOverlaps(page)).toEqual([]); }
  await page.setViewportSize({ width: 1366, height: 768 }); await shot(page, 'room');
  await page.locator('#pgStart').click();
  await expect.poll(async () => (await state(page)).world).toBe('city');
  expect(errors).toEqual([]);
});

for (const view of ['2d', '3d'] as const) for (const world of WORLDS) test(`${world} in ${view}: the round runs there and he can move`, async ({ page }) => {
  const errors: string[] = [];
  await page.setViewportSize({ width: 1366, height: 768 });
  await openPage(page, view, errors);
  await page.locator(`#pgWorlds [data-world="${world}"]`).click();
  await page.locator('#pgCreate').click(); await expect(page.locator('#pgRoom')).toBeVisible();
  await addBoy(page); await page.locator('#pgStart').click();
  await expect.poll(async () => (await state(page)).phase, { timeout: 20000 }).toBe('play');
  const a = await state(page); expect(a.world).toBe(world);
  await shot(page, `${world}-${view}-start`);
  await page.keyboard.down('ArrowDown'); await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(1800); await page.keyboard.up('ArrowDown'); await page.keyboard.up('ArrowLeft');
  const b = await state(page); expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThan(2);
  await shot(page, `${world}-${view}-moved`);
  expect(errors).toEqual([]);
});
