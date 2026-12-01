import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Tag class updates, tested with three boys (the fictional TEST-ALEF students) and the teacher:
//   1. a bigger playground that grows with the number of players (the host stores the map size in the room: m/map),
//   2. 3D view (third-person camera) next to 2D, each boy switches for himself,
//   3. Regular Tag always starts with exactly ONE catcher (IT), and there is never a second one afterwards,
//   4. Reverse Tag: one boy is IT and keeps it, the others chase; whoever bumps IT becomes IT; a safe moment after the handoff;
//      every second held is a point; the most points wins,
//   5. locks and late joining still work for the new mode.
// Runs on a preview channel of fun-torah-tools-staging with the fictional accounts only.
// Set FTT_TAG_PREVIEW to the preview address and FTT_STAGING_CREDENTIALS_FILE to the ignored credentials file.
const SITE = String(process.env.FTT_TAG_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TAG_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_TAG_SHOTS || path.join('staging-results', 'tag-reverse-3d-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const CLASS = 'TEST-ALEF';
const WORKSPACE = 'b3-2026';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

async function signInStudent(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Test Class Alef' });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

const contexts: BrowserContext[] = [];
const pageErrors: string[] = [];
let s1: Page, s2: Page, s3: Page, teacher: Page;
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  // A teacher's Class Pointer lesson can be live in the fictional class and would cover the game in the screenshots (picture only).
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(String(e && e.message || e)));
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}

test.describe.configure({ mode: 'serial' });
test.setTimeout(14 * 60 * 1000);
test.skip(!SITE || students.length < 3 || !teacherAccount, 'NOT VERIFIED: set FTT_TAG_PREVIEW and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  s1 = await newPage(browser); s2 = await newPage(browser); s3 = await newPage(browser); teacher = await newPage(browser);
  await signInStudent(s1, students[0]); await signInStudent(s2, students[1]); await signInStudent(s3, students[2]);
  await signInAdult(teacher, teacherAccount!, SITE);
});
test.afterAll(async () => {
  try { await setClassLock(false); } catch (_) { /* best effort: leave the class open */ }
  for (const c of contexts) await c.close();
});

const byName = () => new Map<string, Page>([[students[0].name, s1], [students[1].name, s2], [students[2].name, s3]]);
async function open(page: Page, game: string) {
  await page.goto(`${SITE}/multiplayer/playground.html?game=${game}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#pgLobby')).toBeVisible({ timeout: 60000 });
}
async function startRoom(game: string, boys: Page[]) {
  for (const b of boys) await open(b, game);
  const [host, ...others] = boys;
  await host.locator('#pgCreate').click();
  await expect(host.locator('#pgRoom')).toBeVisible({ timeout: 30000 });
  for (const o of others) {
    const join = o.locator('#pgRooms .pg-room').getByRole('button', { name: 'Join' });
    await expect(join).toBeVisible({ timeout: 40000 });
    await join.click();
    await expect(o.locator('#pgRoom')).toBeVisible({ timeout: 30000 });
  }
  await expect(host.locator('#pgStart')).toContainText(`${boys.length} players`, { timeout: 30000 });
  await host.locator('#pgStart').click();
  for (const b of boys) await expect(b.locator('#pgGame')).toBeVisible({ timeout: 30000 });
}
// The room that is being played, read straight from the database: its m (map size, mode, IT) and each boy's node.
async function room(page: Page, game: string) {
  return page.evaluate(async ({ g, w, c }) => {
    const db = (window as any).firebase.database();
    const rooms = (await db.ref(`multiplayerCenter/workspaces/${w}/classes/${c}/games/${g}/rooms`).once('value')).val() || {};
    const r = Object.values(rooms).filter((x: any) => x && x.state === 'playing' && x.m && x.players).sort((a: any, b: any) => (b.m.startedAt || 0) - (a.m.startedAt || 0))[0] as any;   // the newest round (old rooms may linger)
    return r ? { m: r.m || {}, players: r.players || {} } : null;
  }, { g: game, w: WORKSPACE, c: CLASS });
}
const itBoys = (r: any) => Object.entries(r.players).filter(([, p]: any) => p.r === r.m.round && p.it).map(([id, p]: any) => p.n as string);
// How many boys are IT, sampled several times: it must be exactly one every time.
async function sampleIt(page: Page, game: string, ms: number) {
  const seen: number[] = [];
  for (let t = 0; t < ms; t += 500) { const r = await room(page, game); seen.push(r ? itBoys(r).length : -1); await page.waitForTimeout(500); }
  return seen;
}
// While boys keep bumping into IT, a handoff can show two ITs for a split second; it must settle at once: never none, never two samples in a row.
function settlesToOne(seen: number[]) { return seen.every((v, i) => v === 1 || (v === 2 && seen[i - 1] !== 2 && seen[i + 1] !== 2)) && seen[seen.length - 1] === 1; }
// A boy walks to another boy with the arrow keys (positions come from the database), until he is IT or the time is up.
async function chase(page: Page, game: string, myName: string, targetName: string, doneText: RegExp, maxMs = 60000) {
  const t0 = Date.now(); let lastD = 1e9, lastCheck = Date.now(), nudge = 0, held: string[] = [];
  const release = async () => { for (const k of held) await page.keyboard.up(k); held = []; };
  while (Date.now() - t0 < maxMs) {
    if (doneText.test(await page.locator('#pgHudRole').innerText())) { await release(); return true; }
    const r = await room(page, game); if (!r) break;
    const me: any = Object.values(r.players).find((p: any) => p.n === myName), him: any = Object.values(r.players).find((p: any) => p.n === targetName);
    if (!me || !him) break;
    let dx = him.x - me.x, dy = him.y - me.y; const d = Math.hypot(dx, dy);
    if (Date.now() - lastCheck > 1500) { if (d > lastD - 0.4) nudge = Date.now() + 700; lastD = d; lastCheck = Date.now(); }
    if (Date.now() < nudge) { const tmp = dx; dx = -dy; dy = tmp; }   // stuck behind something: go around
    const want = [dx > 0.35 ? 'ArrowRight' : dx < -0.35 ? 'ArrowLeft' : '', dy > 0.35 ? 'ArrowDown' : dy < -0.35 ? 'ArrowUp' : ''].filter(Boolean);
    for (const k of held) if (!want.includes(k)) await page.keyboard.up(k);
    for (const k of want) if (!held.includes(k)) await page.keyboard.down(k);
    held = want;
    await page.waitForTimeout(120);
  }
  await release();
  return doneText.test(await page.locator('#pgHudRole').innerText());
}
async function leaveAll(boys: Page[]) { for (const b of [...boys].reverse()) await b.goto('about:blank'); await boys[0].waitForTimeout(1500); }
async function setClassLock(locked: boolean) {
  await teacher.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const button = teacher.locator(`[data-cp-big="${locked ? 'locked' : 'open'}"]`);
  await expect(button).toBeVisible({ timeout: 60000 });
  await button.click();
  await expect(teacher.locator('.cp-status')).toContainText(locked ? 'LOCKED' : 'OPEN', { timeout: 30000 });
}

test('the lobby offers Regular Tag, Reverse Tag and Manhunt', async () => {
  await open(s1, 'reverse');
  await expect(s1.locator('.pg-mode')).toHaveCount(3);
  await expect(s1.locator('.pg-mode[data-mode="reverse"]')).toHaveAttribute('aria-checked', 'true');
  await expect(s1.locator('.pg-mode[data-mode="reverse"]')).toContainText('KEEP it');
  await shot(s1, 'lobby-three-modes-reverse-tag-picked');
});

test('Regular Tag always starts with exactly ONE catcher, on a map that grows with the players', async () => {
  const expectedMap = [1.5, 1.6, 1.6];
  const groups = [[s1, s2], [s1, s2, s3], [s2, s3, s1]];
  for (let i = 0; i < groups.length; i++) {
    const boys = groups[i];
    await startRoom('tag', boys);
    await boys[0].waitForTimeout(7500);                       // countdown + the 3 seconds IT counts
    const r = await room(boys[0], 'tag');
    expect(r, 'the round is in the database').not.toBeNull();
    expect(r!.m.map, `map size for ${boys.length} boys`).toBe(expectedMap[i]);
    const seen = await sampleIt(boys[0], 'tag', 4000);
    expect(seen, `number of catchers, sampled for ${boys.length} boys (round ${i + 1})`).toEqual(seen.map(() => 1));
    if (i === 0) { await shot(boys[0], 'tag-2-boys-map-1.5x-one-IT'); await shot(boys[1], 'tag-2-boys-the-other-boy'); }
    if (i === 1) await shot(boys[0], 'tag-3-boys-map-1.6x-one-IT');
    await leaveAll(boys);
  }
});

test('Regular Tag: bumping IT hands it over and it is still only ONE catcher', async () => {
  await startRoom('tag', [s1, s2, s3]);
  await s1.waitForTimeout(7500);
  const r = await room(s1, 'tag'); const it = itBoys(r!)[0];
  const pages = byName(); const chaser = [...pages.keys()].find(k => k !== it)!;
  const itPage = pages.get(it)!, chaserPage = pages.get(chaser)!;
  await expect(itPage.locator('#pgHudRole')).toContainText('You are IT');
  const got = await chase(chaserPage, 'tag', chaser, it, /You are IT/);
  expect(got, `${chaser} walked into IT and became IT`).toBe(true);
  await chaserPage.waitForTimeout(1500);
  const seen = await sampleIt(s1, 'tag', 3500);
  expect(settlesToOne(seen), 'one catcher after the handoff: ' + seen).toBe(true);
  await expect(itPage.locator('#pgHudRole')).toContainText('Run!');
  await shot(chaserPage, 'tag-handoff-new-IT-view');
  await shot(itPage, 'tag-handoff-old-IT-now-runs');
  await leaveAll([s1, s2, s3]);
});

test('3D view: each boy switches for himself, it stays smooth, and the choice is remembered', async () => {
  await startRoom('tag', [s1, s2]);
  await s1.waitForTimeout(8500);   // past the countdown and the 3 seconds IT counts
  // s1 chooses 3D, s2 chooses 2D: neither changes the other's screen.
  if (await s1.locator('#pgView').getAttribute('data-view') === '3d') await s1.locator('#pgView').click();   // a boy's own choice is what gets remembered
  await s1.locator('#pgView').click();
  if (await s2.locator('#pgView').getAttribute('data-view') !== '2d') await s2.locator('#pgView').click();
  await expect(s1.locator('#pgView')).toHaveAttribute('data-view', '3d');
  await expect(s2.locator('#pgView')).toHaveAttribute('data-view', '2d');
  await expect(s1.locator('#pgRotL')).toBeVisible();
  await expect(s2.locator('#pgRotL')).toBeHidden();
  await s1.keyboard.down('ArrowUp'); await s1.waitForTimeout(1200); await s1.keyboard.up('ArrowUp');
  await shot(s1, '3d-third-person-view-boy-1');
  await shot(s2, '2d-view-boy-2-at-the-same-time');
  // turn the camera with Q / E
  await s1.keyboard.down('e'); await s1.waitForTimeout(700); await s1.keyboard.up('e');
  await shot(s1, '3d-camera-turned-with-E');
  // frame rate of the 3D screen (a normal PC; a Chromebook that is too slow drops to 2D by itself)
  const fps = await s1.evaluate(() => new Promise<number>(resolve => { let k = 0; const t0 = performance.now(); const f = () => { k++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else resolve(k / 3); }; requestAnimationFrame(f); }));
  console.log('3D frames per second on this test PC:', Math.round(fps));
  expect(fps).toBeGreaterThan(20);
  const stored = await s1.evaluate(() => localStorage.getItem('pgViewPrefV1'));
  expect(stored).toBe('3d');
  await s1.locator('#pgView').click();
  await expect(s1.locator('#pgView')).toHaveAttribute('data-view', '2d');
  await shot(s1, 'back-to-2d-with-the-button');
  await leaveAll([s1, s2]);
});

test('Reverse Tag: keep IT to score; bump IT to take it; a safe moment after a handoff; most points wins; a late boy can jump in', async () => {
  await startRoom('reverse', [s1, s2]);
  await s1.waitForTimeout(7500);
  const r = await room(s1, 'reverse');
  expect(r!.m.mode).toBe('reverse');
  expect(r!.m.map, 'map for two boys').toBe(1.5);
  const roundStart = r!.m.startedAt as number;
  let seen = await sampleIt(s1, 'reverse', 3000);
  expect(seen, 'Reverse Tag starts with exactly one IT').toEqual(seen.map(() => 1));
  const it = itBoys(r!)[0]; const pages = byName();
  const holderPage = pages.get(it)!; const chaser = [students[0].name, students[1].name].find(x => x !== it)!; const chaserPage = pages.get(chaser)!;
  await expect(holderPage.locator('#pgHudRole')).toContainText('You are IT');
  await expect(chaserPage.locator('#pgHudRole')).toContainText('Catch IT!');
  // the first holder scores for every second he keeps it
  await holderPage.waitForTimeout(4000);
  await expect(holderPage.locator('#pgHudInfo')).toContainText(/Your points: [2-9]/);
  await shot(holderPage, 'reverse-1-holder-keeps-IT-and-scores');
  await shot(chaserPage, 'reverse-2-chaser-sees-IT');

  // the chaser bumps into IT and becomes IT
  const got = await chase(chaserPage, 'reverse', chaser, it, /You are IT/);
  expect(got, `${chaser} bumped into IT and took it`).toBe(true);
  await expect(chaserPage.locator('#pgHudRole')).toContainText('safe for a moment');
  await shot(chaserPage, 'reverse-3-new-IT-safe-moment');
  await shot(holderPage, 'reverse-4-old-holder-cannot-take-it-straight-back');
  // brief safe moment: the old holder, standing right next to him, does not get it back at once, and there is still only one IT
  const quick = await sampleIt(s1, 'reverse', 2000);
  expect(settlesToOne(quick), 'one IT during the safe moment: ' + quick).toBe(true);
  await expect(chaserPage.locator('#pgHudRole')).toContainText('You are IT');
  await expect(holderPage.locator('#pgHudRole')).toContainText(/Catch IT|Wait/);

  // a late boy jumps into the running game and is a chaser; still one IT
  await open(s3, 'reverse');
  const card = s3.locator('#pgRooms .pg-room').filter({ hasText: 'jump in' });
  await expect(card).toBeVisible({ timeout: 40000 });
  await card.getByRole('button', { name: 'Join' }).click();
  await expect(s3.locator('#pgGame')).toBeVisible({ timeout: 30000 });
  await expect(s3.locator('#pgHudRole')).toContainText('Catch IT!', { timeout: 15000 });
  await s3.waitForTimeout(2500);
  const withLate = await room(s1, 'reverse');
  expect(Object.values(withLate!.players).filter((p: any) => p.r === withLate!.m.round).length, 'three boys in the round').toBe(3);
  expect(withLate!.m.map, 'the map did not change for the late boy').toBe(1.5);
  seen = await sampleIt(s1, 'reverse', 2500);
  expect(settlesToOne(seen), 'one IT with the late boy in: ' + seen).toBe(true);
  await shot(s3, 'reverse-5-late-boy-in-the-running-game-3d-or-2d');

  // play to the end of the round: the results show points and the most points wins
  const endsAt = roundStart + 180000, waitMs = Math.max(0, endsAt - Date.now() + 8000);
  await s1.waitForTimeout(Math.min(waitMs, 200000));
  for (const p of [s1, s2, s3]) await expect(p.locator('#pgResult .pg-result-card')).toBeVisible({ timeout: 60000 });
  await s1.waitForTimeout(3000);
  const fin = await room(s1, 'reverse');
  const scores = Object.values(fin!.players).filter((p: any) => p.r === fin!.m.round).map((p: any) => ({ n: p.n as string, pts: Math.floor((p.ms || 0) / 1000) }));
  const top = Math.max(...scores.map(x => x.pts));
  const winners = scores.filter(x => x.pts === top).map(x => x.n);
  const card1 = s1.locator('#pgResult .pg-result-card');
  await expect(card1).toContainText('Time’s up');
  await expect(card1).toContainText('point');
  for (const w of winners) await expect(card1.locator('li.win')).toContainText(w);
  expect(scores.reduce((a, x) => a + x.pts, 0), 'points were scored').toBeGreaterThan(5);
  await shot(s1, 'reverse-6-results-most-points-wins');
  await shot(s2, 'reverse-7-results-other-boy');
  await leaveAll([s1, s2, s3]);
});

test('locks: when the class is locked, boys are taken out of Reverse Tag', async () => {
  await startRoom('reverse', [s1, s2]);
  await s1.waitForTimeout(4000);
  await setClassLock(true);
  for (const p of [s1, s2]) await expect(p.locator('#pgLocked')).toBeVisible({ timeout: 40000 });
  await expect(s1.locator('#pgGame')).toBeHidden();
  await shot(s1, 'lock-reverse-tag-boy-sees-the-locked-screen');
  await setClassLock(false);
  await leaveAll([s1, s2]);
});

test('no page errors in any boy\'s browser', async () => {
  expect(pageErrors).toEqual([]);
});
