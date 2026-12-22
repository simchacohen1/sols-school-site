import { test, expect, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Arcade (owner, 22 Dec 2026): a teacher starts games, joins boys' games and plays the computer, also while the class is locked,
// and never earns a point. Needs multiplayerGameAction of this branch on staging. Own temporary class, fictional accounts only.
const SITE = String(process.env.FTT_TDARCADE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TDARCADE_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = process.env.FTT_TDARCADE_CLASS || '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const TOKEN = process.env.ACCESS_TOKEN || '', DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const SHOTS = process.env.FTT_TDARCADE_SHOTS || path.join('staging-results', 'teacher-demo-arcade-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const creds = loadCredentials();
const teacherAccount = creds?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF'), boy = creds?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || !TOKEN || !teacherAccount || !boy, 'NOT VERIFIED: needs the workflow (preview, own class, fictional staging accounts)');
test.describe.configure({ mode: 'default', retries: 0 });
// Software WebGL so the 3D dreidel table also draws in a headless browser (as in dreidel.spec.ts).
test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } });

const CLS = `b3Games/workspaces/b3-2026/classes/${CLASS}`, ROOMS = `b3Private/multiplayerGames/workspaces/b3-2026/classes/${CLASS}/rooms`;
async function db(method: 'GET' | 'PUT', at: string, body?: unknown) {
  const r = await fetch(`${DB}/${at}.json`, { method, headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${at}: ${r.status}`);
  return r.json();
}
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const codeOf = (page: Page) => new URL(page.url()).searchParams.get('b3MultiplayerRoom') || '';
const call = (page: Page, data: Record<string, unknown>) => page.evaluate(async d => (await (window as any).firebase.app().functions('us-central1').httpsCallable('multiplayerGameAction')(d)).data, { workspaceId: 'b3-2026', classId: CLASS, ...data });
const start = (page: Page, key: string) => page.goto(`${SITE}/multiplayer/game.html?game=${key}&b3Multiplayer=start&classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
async function newPage(browser: Browser) {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, timezoneId: 'America/New_York' })).newPage();
  page.on('dialog', d => { d.accept().catch(() => undefined); });
  return page;
}
// Both players press any free square whenever they can, until the game ends.
async function playOut(pages: Page[], code: string) {
  for (let i = 0; i < 80; i++) {
    const room = await db('GET', `${ROOMS}/${code}`);
    if (room?.state === 'finished') return room;
    for (const p of pages) await p.locator('#board .board-cell:enabled').first().click({ timeout: 700 }).catch(() => undefined);
    await pages[0].waitForTimeout(500);
  }
  throw new Error('the game did not finish');
}
let teacher: Page, student: Page;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(4 * 60 * 1000);
  teacher = await newPage(browser); await signInAdult(teacher, teacherAccount!, SITE);
  student = await newPage(browser);
  const name = (await db('GET', `${CLS}/name`)) as string;
  await student.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await student.locator('#studentNameInput').fill(boy!.name);
  await student.locator('#classPinInput').fill(boy!.passcode);
  await student.locator('#studentSignInBtn').click();
  const pick = student.getByRole('button', { name, exact: true });
  await pick.or(student.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(student.locator('#studentBar')).toBeVisible({ timeout: 45000 });
});

test('the class is locked: the teacher still starts a game and plays the computer, and earns nothing', async () => {
  test.setTimeout(4 * 60 * 1000);
  await db('PUT', `${CLS}/access`, { mode: 'locked' });
  await start(teacher, 'tic-tac-toe');
  await expect(teacher.locator('#b3TeacherDemoTag')).toBeVisible({ timeout: 45000 });
  await teacher.getByRole('button', { name: 'Play the computer now' }).click({ timeout: 45000 });
  await expect.poll(() => codeOf(teacher), { timeout: 45000 }).not.toBe('');
  await expect(teacher.locator('#board .board-cell').first()).toBeVisible({ timeout: 45000 });
  await shot(teacher, 'arcade-1-teacher-plays-computer');
  const room = await playOut([teacher], codeOf(teacher));
  expect(Object.values(room.players).filter((p: any) => p.role === 'student')).toEqual([]);
  await expect(teacher.locator('#coinResult')).toBeHidden();
  await shot(teacher, 'arcade-2-finished-no-points');
  await db('PUT', `${CLS}/access`, { mode: 'open' });
});

test('teacher and boy both press Play: they are put in one game, play it to the end, and only the boy can earn points', async () => {
  test.setTimeout(5 * 60 * 1000);
  await start(teacher, 'tic-tac-toe');
  await expect(teacher.getByText(/Looking for a classmate/)).toBeVisible({ timeout: 45000 });
  await start(student, 'tic-tac-toe');
  for (const p of [teacher, student]) await expect.poll(() => codeOf(p), { timeout: 45000 }).not.toBe('');
  expect(codeOf(teacher)).toBe(codeOf(student));
  await expect(student.locator('#board .board-cell').first()).toBeVisible({ timeout: 45000 });
  await shot(teacher, 'arcade-3-teacher-and-boy-teacher-view'); await shot(student, 'arcade-4-teacher-and-boy-boy-view');
  const room = await playOut([teacher, student], codeOf(student));
  expect(Object.values(room.players).map((p: any) => p.role).sort()).toEqual(['student', 'teacher']);
});

test('a boy opens a room and the teacher joins it', async () => {
  test.setTimeout(4 * 60 * 1000);
  const made = await call(student, { action: 'create', gameKey: 'connect-four' }) as any;
  await teacher.goto(`${SITE}/multiplayer/game.html?game=connect-four&b3Multiplayer=join&b3MultiplayerRoom=${made.roomCode}&classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(async () => Object.keys((await db('GET', `${ROOMS}/${made.roomCode}/players`)) || {}).length, { timeout: 45000 }).toBe(2);
  await call(student, { action: 'start', gameKey: 'connect-four', roomCode: made.roomCode });
  await expect(teacher.locator('#board')).toBeVisible();
  await expect.poll(async () => (await db('GET', `${ROOMS}/${made.roomCode}/state`)), { timeout: 40000 }).toBe('playing');
  await shot(teacher, 'arcade-5-teacher-joined-boys-game');
});

const OTHER_GAMES = ['memory-match', 'checkers', 'reversi', 'bingo', 'math-race', 'set', 'ludo', 'dominoes', 'go-fish', 'uno-style', 'dreidel-classic', 'dreidel-battle', 'dreidel-target',
  'dreidel-longest', 'dreidel-bowling', 'dreidel-gelt', 'dreidel-letter', 'dreidel-distance', 'dreidel-championship'];
for (const part of [0, 1]) test(`every other Arcade game: teacher and boy play it together, the teacher earns nothing (${part + 1}/2)`, async () => {
  test.setTimeout(18 * 60 * 1000);
  const problems: string[] = [];
  for (const key of OTHER_GAMES.filter((_, i) => i % 2 === part)) {
    try {
      const dreidel = key.startsWith('dreidel-');
      if (dreidel) {
        // A dreidel game opens with a menu. The teacher picks "Play with classmates", the boy joins his room, the teacher starts.
        await start(teacher, key);
        await expect(teacher.locator('.dr-lobby .dr-card').first()).toBeVisible({ timeout: 45000 });
        if (key === 'dreidel-championship') for (const i of [0, 1, 2]) await teacher.locator('.dr-lobby .dr-card').nth(i).click();
        await teacher.getByRole('button', { name: /Play with classmates/ }).click();
        await expect.poll(() => codeOf(teacher), { timeout: 45000, message: 'the teacher opened a room' }).not.toBe('');
        await student.goto(`${SITE}/multiplayer/game.html?game=${key}&b3Multiplayer=join&b3MultiplayerRoom=${codeOf(teacher)}&classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
        await expect.poll(async () => Object.keys((await db('GET', `${ROOMS}/${codeOf(teacher)}/players`)) || {}).length, { timeout: 45000, message: 'the boy joined' }).toBe(2);
        if (key === 'dreidel-championship') {   // he picks his three dreidels too, and locks them in
          await student.locator('.dr-cards .dr-card').first().click({ timeout: 45000 });
          await student.getByRole('button', { name: 'Use the selected dreidel 3 times' }).click({ timeout: 15000 });
          await student.getByRole('button', { name: 'Lock in my 3 dreidels' }).click({ timeout: 15000 });
          await expect(student.getByRole('button', { name: /Locked in/ })).toBeVisible({ timeout: 15000 });
        }
        await teacher.getByRole('button', { name: /^Start game/ }).click({ timeout: 45000 });
      } else await Promise.all([start(teacher, key), start(student, key)]);
      for (const p of [teacher, student]) await expect.poll(() => codeOf(p), { timeout: 45000, message: key + ': a room' }).not.toBe('');
      expect(codeOf(teacher), key + ': the same room').toBe(codeOf(student));
      const code = codeOf(teacher);
      await expect.poll(async () => (await db('GET', `${ROOMS}/${code}/state`)), { timeout: 45000, message: key + ': playing' }).toMatch(/playing|finished/);
      await expect(teacher.locator('#board'), key + ': the teacher sees the board').toBeVisible({ timeout: 20000 });
      const first = JSON.stringify((await db('GET', `${ROOMS}/${code}`)).game);
      // Both press what the board lets them press.
      for (let i = 0; i < 16; i++) for (const p of [teacher, student]) {
        if (dreidel) {   // hold to charge, let go to spin; Letter Hunt has a STOP button
          const stop = p.locator('.dr-stop'), box = await p.locator('.dr-stage').boundingBox({ timeout: 3000 }).catch(() => null);
          if (key === 'dreidel-letter' && await stop.isVisible().catch(() => false)) await stop.click({ timeout: 1000 }).catch(() => undefined);
          else if (box && await p.evaluate(() => (window as any).__dreidelDebug?.state?.()?.canSpin === true)) { await p.mouse.move(box.x + box.width / 2, box.y + box.height * 0.3); await p.mouse.down(); await p.waitForTimeout(700); await p.mouse.up(); }
          await p.waitForTimeout(700); continue;
        }
        if (key === 'checkers') {   // a glowing piece, then an empty square one step away (forward for its side)
          await p.evaluate(n => {
            const squares = () => [...document.querySelectorAll('#board .ck-sq')] as HTMLButtonElement[], all = squares(), pairs: number[][] = [];
            all.forEach((sq, at) => { if (!sq.querySelector('.pc.go')) return; const way = sq.querySelector('.pc.r') ? -1 : 1;
              for (const d of [7, 9]) { const to = at + way * d; if (all[to] && !all[to].querySelector('.pc') && Math.abs(to % 8 - at % 8) === 1) pairs.push([at, to]); } });
            const go = pairs[n % (pairs.length || 1)]; if (go) { squares()[go[0]].click(); squares()[go[1]].click(); }
          }, i).catch(() => undefined);
          await p.waitForTimeout(500); continue;
        }
        const draw = p.getByRole('button', { name: 'Draw next number' });
        if (key === 'bingo') { if (await draw.isEnabled({ timeout: 300 }).catch(() => false)) await draw.click({ timeout: 700 }).catch(() => undefined); await p.waitForTimeout(300); continue; }
        const roll = p.getByRole('button', { name: /roll/i }).first();
        if (key === 'ludo' && await roll.isEnabled({ timeout: 300 }).catch(() => false)) await roll.click({ timeout: 700 }).catch(() => undefined);
        const all = p.locator('#board button:visible:enabled'), n = await all.count().catch(() => 0);
        if (n) await all.nth((i * 5) % n).click({ timeout: 500 }).catch(() => undefined);
        await p.waitForTimeout(150);
      }
      const room = await db('GET', `${ROOMS}/${code}`), teacherId = Object.keys(room.players).find(id => room.players[id].role === 'teacher') || '';
      if (!teacherId) problems.push(key + ': no teacher in the room');
      if (JSON.stringify(room.game) === first) problems.push(key + ': no move was made (NOT VERIFIED)');
      if (teacherId && await db('GET', `b3Private/multiplayerGames/gamePointsDaily/${teacherId}`)) problems.push(key + ': the teacher earned points');
      await shot(teacher, 'game-' + key);
    } catch (e) { await shot(teacher, 'FAILED-' + key + '-teacher'); await shot(student, 'FAILED-' + key + '-boy'); problems.push(`${key}: ${String((e as Error).message).split('\n')[0]}`); }
  }
  expect(problems, problems.join('\n')).toEqual([]);
});
