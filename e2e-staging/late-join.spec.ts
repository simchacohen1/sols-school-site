import { test, expect, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Late joining. A boy who arrives after a game has started:
//   - races (Shorashim, Yiddish, Gematria, Weekly Quiz, Rashi Letters), Tag, Manhunt, Bingo, Math Race: jumps straight in;
//   - turn-based Arcade games (Connect 4, Tic Tac Toe, Othello, Checkers, Memory, Set, Ludo, Dominoes, Go Fish, Uno): is put in the
//     next round ("You're in the next round") and is pulled in automatically when the round ends;
//   - while the site / class lock is on, none of it works.
// Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only (three students and the teacher).
// Set FTT_LATEJOIN_PREVIEW to the preview address and FTT_STAGING_CREDENTIALS_FILE to the ignored credentials file.
const SITE = String(process.env.FTT_LATEJOIN_PREVIEW || '').replace(/\/$/, '');
// Never run against anything but a staging address. With no address set (for example the routine CI smoke run) the file is skipped.
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LATEJOIN_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LATEJOIN_SHOTS || path.join('staging-results', 'late-join-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const CLASS = 'TEST-ALEF';
const WORKSPACE = 'b3-2026';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

// A picture of one part of the page (the race box, or the card in the games to join), so a long page does not hide what it proves.
const shotEl = async (locator: Locator, name: string) => { n += 1; await locator.scrollIntoViewIfNeeded(); await locator.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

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
let s1: Page, s2: Page, s3: Page, teacher: Page;   // s1 and s2 play; s3 is the boy who arrives late
async function newPage(browser: Browser, clockAheadMs = 0) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  // A device whose own clock runs ahead (the page must still use the server's clock).
  if (clockAheadMs) await ctx.addInitScript((ahead: number) => {
    const RealDate = Date, real = RealDate.now.bind(RealDate);
    class FastDate extends RealDate {
      constructor(...args: any[]) { if (args.length === 0) super(real() + ahead); else super(...(args as [any])); }
      static now() { return real() + ahead; }
    }
    (window as any).Date = FastDate;
  }, clockAheadMs);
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
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}

async function setClassLock(locked: boolean) {
  await teacher.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const button = teacher.locator(`[data-cp-big="${locked ? 'locked' : 'open'}"]`);
  await expect(button).toBeVisible({ timeout: 60000 });
  await button.click();
  await expect(teacher.locator('.cp-status')).toContainText(locked ? 'LOCKED' : 'OPEN', { timeout: 30000 });
}

async function callArcade(page: Page, data: Record<string, unknown>) {
  return page.evaluate(async d => {
    try {
      const r = await (window as any).firebase.app().functions('us-central1').httpsCallable('multiplayerGameAction')(d);
      return { ok: true, message: '', data: r.data };
    } catch (e: any) { return { ok: false, message: String(e?.message || e), data: null as any }; }
  }, { workspaceId: WORKSPACE, classId: CLASS, ...data });
}
// Returns null while the page is still loading (no database connection yet), so a poll can simply try again.
const arcadeRoom = (page: Page, code: string) => page.evaluate(async ({ w, c, code }) => {
  try {
    const db = (window as any).firebase.database();
    return (await db.ref(`multiplayerCenter/workspaces/${w}/classes/${c}/strategyRooms/${code}`).once('value')).val();
  } catch (_) { return null; }
}, { w: WORKSPACE, c: CLASS, code }).catch(() => null);
const roomCodeOf = (page: Page) => new URL(page.url()).searchParams.get('b3MultiplayerRoom') || '';
const lockScreen = (page: Page) => page.locator('#b3-gate-overlay:visible, #b3StudentLockCover:visible').filter({ hasText: /locked/i }).first();

async function openCenter(page: Page) {
  await page.goto(`${SITE}/multiplayer/index.html`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#accountStatus')).toContainText('Signed in', { timeout: 60000 });
}
async function startFromCenter(page: Page, category: string, gameName: string) {
  await openCenter(page);
  await page.locator(`.category-group.category-${category} .category-heading`).click();
  await page.getByRole('button', { name: `Start Game: ${gameName}`, exact: true }).click();
}
// The "games to join" card of a game that is already going (the newest one).
const goingCard = (page: Page, gameName: string) => page.locator('.invite').filter({ hasText: gameName }).filter({ hasText: 'Game in progress' }).last();

test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60 * 1000);
test.skip(!SITE || students.length < 3 || !teacherAccount, 'NOT VERIFIED: set FTT_LATEJOIN_PREVIEW and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  s1 = await newPage(browser); s2 = await newPage(browser); s3 = await newPage(browser); teacher = await newPage(browser);
  await signInStudent(s1, students[0]); await signInStudent(s2, students[1]); await signInStudent(s3, students[2]);
  await signInAdult(teacher, teacherAccount!, SITE);
  await setClassLock(false);
});
test.afterAll(async () => {
  try { await setClassLock(false); } catch (_) { /* best effort: leave the fictional class open */ }
  for (const c of contexts) await c.close();
});

// ───────────────────────────── races: a late boy jumps in and starts from zero ─────────────────────────────
type Race = { name: string; key: string; box: string; configureWeeklyQuiz?: boolean };
const races: Race[] = [
  { name: 'Shorashim Race', key: 'shorashim', box: '#shFriendsBox' },
  { name: 'Yiddish Race', key: 'yiddish', box: '#yiFriendsBox' },
  { name: 'Gematria Race', key: 'gematria', box: '#raceBox' },
  { name: 'Weekly Quiz Race', key: 'weekly-quiz', box: '#raceBox', configureWeeklyQuiz: true },
  { name: 'Rashi Letters Match', key: 'rashi-letters', box: '#simArea' },
];
for (const race of races) {
  test(`${race.name}: a boy who arrives after the start jumps in and starts from zero`, async () => {
    await openCenter(s1);
    await s1.locator('.category-group.category-torah .category-heading').click();
    await s1.getByRole('button', { name: `Start Game: ${race.name}`, exact: true }).click();
    if (race.configureWeeklyQuiz) {
      await expect(s1.locator('#posukGrid button').first()).toBeVisible({ timeout: 45000 });
      await s1.getByRole('button', { name: 'Select All' }).click();
      await s1.getByRole('button', { name: /Race My Friends/ }).click();
    }
    await expect(s1.locator(race.box)).toContainText('Waiting for friends to join', { timeout: 60000 });
    await openCenter(s2);
    const invite = s2.locator('.invite').filter({ hasText: students[0].name }).filter({ hasText: race.name }).last();
    await expect(invite).toBeVisible({ timeout: 45000 });
    await invite.getByRole('button', { name: 'Join Game' }).click();
    await expect(s2.locator(race.box)).toContainText('Waiting for', { timeout: 45000 });
    await s1.getByRole('button', { name: /Start the race/ }).click();
    await expect(s1.locator(race.box)).toContainText(/(Question|Letter) 1 of/ , { timeout: 30000 });
    await expect(s2.locator(race.box)).toContainText(/(Question|Letter) 1 of/ , { timeout: 30000 });
    await shotEl(s1.locator(race.box), `${race.key}-1-race-running-two-boys`);

    // The race is on. The third boy opens the Arcade: the race is still in the games to join.
    await openCenter(s3);
    const card = goingCard(s3, race.name);
    await expect(card).toBeVisible({ timeout: 45000 });
    await expect(card).toContainText('you can jump in');
    await shotEl(card, `${race.key}-2-late-boy-sees-the-race-in-the-list`);
    await card.getByRole('button', { name: 'Join now' }).click();
    await expect(s3.locator(race.box)).toContainText(/(Question|Letter) 1 of/ , { timeout: 45000 });
    await expect(s3.locator(race.box)).not.toContainText(/already started/i);
    await shotEl(s3.locator(race.box), `${race.key}-3-late-boy-racing-from-question-1`);
    // Everyone sees three racers, and the new boy has no points yet.
    await expect(s1.locator(`${race.box} .b3r-row, ${race.box} .mp-row`)).toHaveCount(3, { timeout: 30000 });
    await shotEl(s1.locator(race.box), `${race.key}-4-host-sees-three-racers`);
    const roomCode = roomCodeOf(s1);
    const lateRow = await s3.evaluate(async ({ key, code, w, c }) => {
      const db = (window as any).firebase.database();
      const snap = await db.ref(`multiplayerCenter/workspaces/${w}/classes/${c}/${key === 'rashi-letters' ? 'rashiRooms' : 'games/' + key + '/rooms'}/${code}/players`).once('value');
      return Object.values(snap.val() || {}).map((p: any) => ({ name: p.name, score: p.score || 0, q: p.q || 0 }));
    }, { key: race.key, code: roomCode, w: WORKSPACE, c: CLASS });
    expect(lateRow.length).toBe(3);
    expect(lateRow.filter((p: any) => p.name === students[2].name)).toEqual([{ name: students[2].name, score: 0, q: 0 }]);
    for (const page of [s1, s2, s3]) await page.goto('about:blank');
  });
}

// ───────────────────────────── Tag and Manhunt ─────────────────────────────
async function playground(page: Page, game: 'tag' | 'manhunt') {
  await page.goto(`${SITE}/multiplayer/playground.html?game=${game}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#pgLobby')).toBeVisible({ timeout: 60000 });
}
for (const game of ['tag', 'manhunt'] as const) {
  test(`${game}: a boy who arrives after the start spawns into the running game`, async () => {
    await playground(s1, game); await playground(s2, game);
    await s1.locator('#pgCreate').click();
    await expect(s1.locator('#pgRoom')).toBeVisible({ timeout: 30000 });
    const join = s2.locator('#pgRooms .pg-room').getByRole('button', { name: 'Join' });
    await expect(join).toBeVisible({ timeout: 40000 });
    await join.click();
    await expect(s1.locator('#pgStart')).toBeEnabled({ timeout: 30000 });
    await s1.locator('#pgStart').click();
    await expect(s1.locator('#pgGame')).toBeVisible({ timeout: 30000 });
    await expect(s2.locator('#pgGame')).toBeVisible({ timeout: 30000 });
    await shot(s1, `${game}-1-two-boys-playing`);

    if (game === 'tag') await s1.waitForTimeout(50000);   // arrives well into the round, so his own playing time is clearly shorter
    await playground(s3, game);
    const card = s3.locator('#pgRooms .pg-room').filter({ hasText: 'jump in' });
    await expect(card).toBeVisible({ timeout: 40000 });
    await shotEl(card, `${game}-2-late-boy-sees-the-game-in-the-list`);
    await card.getByRole('button', { name: 'Join' }).click();
    await expect(s3.locator('#pgGame')).toBeVisible({ timeout: 30000 });
    await expect(s3.locator('#pgMessage')).not.toContainText(/already started/i);
    // He is a runner / a hider (never IT, never a seeker), and he is in the round the others are playing.
    if (game === 'tag') await expect(s3.locator('#pgHudRole')).toContainText(/Run!|You are IT/, { timeout: 15000 });
    else await expect(s3.locator('#pgHudRole')).toContainText('You are hiding', { timeout: 15000 });
    await expect(s1.locator('#pgHudInfo')).not.toHaveText('', { timeout: 15000 });
    await shot(s3, `${game}-3-late-boy-in-the-game`);
    await shot(s1, `${game}-4-host-view-with-the-new-boy`);
    const inRound = await s3.evaluate(async ({ g, w, c, late }) => {
      const db = (window as any).firebase.database();
      const rooms = (await db.ref(`multiplayerCenter/workspaces/${w}/classes/${c}/games/${g}/rooms`).once('value')).val() || {};
      const room = Object.values(rooms).find((r: any) => r && r.state === 'playing' && r.players && Object.values(r.players).some((p: any) => p.n === late)) as any;
      return room ? Object.values(room.players).filter((p: any) => p.r === room.m.round).length : 0;
    }, { g: game, w: WORKSPACE, c: CLASS, late: students[2].name });
    expect(inRound, 'three boys are in the running round').toBe(3);
    if (game === 'tag') {
      // The round lasts 3 minutes. The result ranks each boy by the share of HIS OWN playing time spent as IT.
      await expect(s3.locator('#pgResult .pg-result-card')).toContainText('% as IT', { timeout: 240000 });
      const rows = await s3.locator('#pgResult li').allTextContents();
      expect(rows.length).toBe(3);
      const shares = rows.map(r => Number((r.match(/(\d+)% as IT/) || [])[1]));
      expect([...shares].sort((a, b) => a - b), 'ranked from the smallest share').toEqual(shares);
      const lateRow = rows.find(r => r.includes('You'))!;
      expect(lateRow, 'the late boy played less than the whole round').toMatch(/of [0-2]:\d\d\)/);
      await shot(s3, 'tag-5-result-ranked-by-share-of-own-time');
    }
    for (const page of [s1, s2, s3]) await page.goto('about:blank');
  });
}

// ───────────────────────────── Bingo and Math Race: always open ─────────────────────────────
// Rooms left over from an earlier run would show up as cards too: all three boys step out of every room of this game first.
async function cleanArcadeRooms(gameKey: string) {
  await openCenter(s1); await openCenter(s2); await openCenter(s3);
  const listed = await callArcade(s1, { action: 'list-rooms' });
  const rooms = Object.values(listed.data?.rooms || {}).filter((r: any) => r.gameKey === gameKey) as any[];
  for (const room of rooms) for (const page of [s1, s2, s3]) await callArcade(page, { action: 'leave', gameKey, roomCode: room.roomCode });
  // ...and out of the matching line, so a boy left waiting by an earlier run is not paired with one of today's boys.
  for (const page of [s1, s2, s3]) await callArcade(page, { action: 'cancel-quick-play', gameKey });
  await s3.waitForTimeout(1500);
}
async function startTwoBoyArcadeGame(category: string, gameName: string, key: string) {
  await cleanArcadeRooms(key);
  await startFromCenter(s1, category, gameName);
  await startFromCenter(s2, category, gameName);
  for (const page of [s1, s2]) await expect(page).toHaveURL(new RegExp(`game\\.html\\?game=${key}.*b3MultiplayerRoom=`), { timeout: 60000 });
  const code = roomCodeOf(s1);
  await expect.poll(async () => (await arcadeRoom(s1, code))?.state, { timeout: 40000 }).toBe('playing');
  return code;
}
for (const [key, name] of [['bingo', 'Bingo'], ['math-race', 'Math Race']] as const) {
  test(`${name}: a boy who arrives after the start is seated at once with no points`, async () => {
    const code = await startTwoBoyArcadeGame('challenges', name, key);
    await shot(s1, `${key}-1-two-boys-playing`);
    await openCenter(s3);
    const card = goingCard(s3, name);
    await expect(card).toBeVisible({ timeout: 45000 });
    await expect(card).toContainText('you can jump in');
    await shotEl(card, `${key}-2-late-boy-sees-the-game-in-the-list`);
    await card.getByRole('button', { name: 'Join now' }).click();
    await expect(s3).toHaveURL(new RegExp(`game\\.html\\?game=${key}`), { timeout: 30000 });
    await expect(s3.locator('#players')).toContainText('(you)', { timeout: 30000 });
    await expect(s3.locator('#message')).not.toContainText(/full or has already started/i);
    const room = await arcadeRoom(s3, code);
    expect(room.players.map((p: any) => p.name).sort()).toContain(students[2].name);
    expect(room.waiting || []).toEqual([]);
    expect(room.scores?.[(room.players.find((p: any) => p.name === students[2].name) || {}).studentId] || 0).toBe(0);
    await shot(s3, `${key}-3-late-boy-in-the-game`);
    await expect(s1.locator('#players')).toContainText(students[2].name, { timeout: 30000 });
    await shot(s1, `${key}-4-others-see-the-new-boy`);
    for (const page of [s1, s2, s3]) await page.goto('about:blank');
  });
}

// ───────────────────────────── turn-based Arcade games: next round ─────────────────────────────
test('Tic Tac Toe: a late boy gets "You\'re in the next round" and is pulled in when the round ends (winner stays, other player goes next)', async () => {
  const code = await startTwoBoyArcadeGame('strategy', 'Tic Tac Toe', 'tic-tac-toe');
  await shot(s1, 'tictactoe-1-two-boys-playing');
  await openCenter(s3);
  const card = goingCard(s3, 'Tic Tac Toe');
  await expect(card).toBeVisible({ timeout: 45000 });
  await expect(card).toContainText('join the next round');
  await expect(card.getByRole('button', { name: /spectator/i })).toBeVisible();   // watching is still there
  await shotEl(card, 'tictactoe-2-late-boy-sees-next-round-and-watch-buttons');
  await card.getByRole('button', { name: 'Join next round' }).click();
  await expect(s3).toHaveURL(/game\.html\?game=tic-tac-toe/, { timeout: 30000 });
  await expect(s3.locator('#roomState')).toContainText("You're in the next round", { timeout: 30000 });
  await expect(s3.locator('#message')).not.toContainText(/full or has already started/i);
  await shot(s3, 'tictactoe-3-late-boy-in-the-next-round');
  await expect(s1.locator('#actions')).toContainText(students[2].name, { timeout: 30000 });   // the players are told who joins next
  await shot(s1, 'tictactoe-4-players-see-who-joins-next');

  // Play the game out: each boy in turn takes the first empty square, so the first player wins on the diagonal.
  for (let i = 0; i < 12; i += 1) {
    if ((await arcadeRoom(s1, code)).state === 'finished') break;
    for (const page of [s1, s2]) {
      if (await page.locator('#roomState').getByText('Your turn', { exact: false }).count()) {
        await page.locator('.tic-board button:not([disabled])').first().click();
        await page.waitForTimeout(1200);
        break;
      }
    }
  }
  await expect.poll(async () => (await arcadeRoom(s1, code)).state, { timeout: 30000 }).toBe('finished');
  const finished = await arcadeRoom(s1, code);
  const winner = finished.players.find((p: any) => p.studentId === finished.winner);
  const winnerPage = winner.name === students[0].name ? s1 : s2, loserPage = winnerPage === s1 ? s2 : s1;
  await shot(winnerPage, 'tictactoe-5-round-over-winner');
  await shot(s3, 'tictactoe-5-round-over-late-boy-waiting');
  // ~6 seconds later the next round starts by itself: the winner stays, the late boy plays, the other player goes next.
  await expect.poll(async () => (await arcadeRoom(s1, code)).round, { timeout: 40000 }).toBe(2);
  const next = await arcadeRoom(s1, code);
  expect(next.state).toBe('playing');
  expect(next.players.map((p: any) => p.name).sort()).toEqual([winner.name, students[2].name].sort());
  expect(next.waiting.map((p: any) => p.name)).toEqual([students.find(s => s.name !== winner.name && s.name !== students[2].name)!.name]);
  await expect(s3.locator('#roomState')).not.toContainText("You're in the next round", { timeout: 20000 });
  await expect(s3.locator('#players')).toContainText('(you)');
  await expect(s3.locator('.tic-board')).toBeVisible();
  await expect(s3.locator('#message')).toContainText('The next round has started', { timeout: 10000 });
  await expect(loserPage.locator('#roomState')).toContainText("You're in the next round", { timeout: 20000 });
  await shot(s3, 'tictactoe-6-late-boy-pulled-into-round-2');
  await shot(winnerPage, 'tictactoe-7-winner-stays-for-round-2');
  await shot(loserPage, 'tictactoe-8-other-player-waits-for-round-3');
  for (const page of [s1, s2, s3]) await page.goto('about:blank');
});

// ───────────────────────────── the other nine turn-based games, played to a new round in the browser ─────────────────────────────
// Two boys play; a third joins late and waits. The round is ended through the game page itself (Connect 4: played out move by move;
// the others: one boy leaves, and after the short wait the other taps "End game — I win"). The boy in line must then be pulled into
// round 2 automatically, with working cards for the card games.
const nine: { key: string; name: string; category: string; hand?: boolean }[] = [
  { key: 'connect-four', name: 'Connect 4', category: 'strategy' },
  { key: 'checkers', name: 'Checkers', category: 'strategy' },
  { key: 'reversi', name: 'Othello', category: 'strategy' },
  { key: 'ludo', name: 'Ludo', category: 'strategy' },
  { key: 'memory-match', name: 'Memory Match', category: 'cards' },
  { key: 'set', name: 'Set', category: 'cards' },
  { key: 'dominoes', name: 'Dominoes', category: 'cards', hand: true },
  { key: 'go-fish', name: 'Go Fish', category: 'cards', hand: true },
  { key: 'uno-style', name: 'Uno-style Cards', category: 'cards', hand: true },
];
for (const g of nine) {
  test(`${g.name}: a late boy is pulled into a new round when the round ends`, async () => {
    test.setTimeout(8 * 60 * 1000);
    const code = await startTwoBoyArcadeGame(g.category, g.name, g.key);
    await openCenter(s3);
    const card = goingCard(s3, g.name);
    await expect(card).toBeVisible({ timeout: 45000 });
    await expect(card).toContainText('join the next round');
    await card.getByRole('button', { name: 'Join next round' }).click();
    await expect(s3.locator('#roomState')).toContainText("You're in the next round", { timeout: 30000 });
    await shot(s3, `${g.key}-1-late-boy-in-the-next-round`);
    let winnerPage = s1, loserPage = s2;
    if (g.key === 'connect-four') {
      // Played out: whoever moves first drops in column 1 four times, the other in column 2, so the first boy wins.
      let firstPage: Page | null = null;
      for (let i = 0; i < 90; i += 1) {
        if ((await arcadeRoom(s1, code))?.state === 'finished') break;
        let moved = false;
        for (const page of [s1, s2]) {
          if (await page.locator('#roomState').getByText('Your turn', { exact: false }).count()) {
            if (!firstPage) firstPage = page;
            const cell = page.locator('.connect-board .board-cell').nth(page === firstPage ? 0 : 1);
            if (await cell.isEnabled()) { await cell.click(); moved = true; await page.waitForTimeout(1500); }
            break;
          }
        }
        if (!moved) await s1.waitForTimeout(500);
      }
      await expect.poll(async () => (await arcadeRoom(s1, code))?.state, { timeout: 30000 }).toBe('finished');
      const done = await arcadeRoom(s1, code);
      const winnerName = done.players.find((p: any) => p.studentId === done.winner).name;
      winnerPage = winnerName === students[0].name ? s1 : s2; loserPage = winnerPage === s1 ? s2 : s1;
    } else {
      await shot(s1, `${g.key}-2-game-running`);
      await loserPage.getByRole('button', { name: 'Leave game' }).first().click();   // the other boy leaves the game
      await expect(winnerPage.getByRole('button', { name: /End game — I win/ })).toBeVisible({ timeout: 90000 });
      // The page's clock can run a little ahead of the server's: if the first tap is too early the boy simply taps again.
      for (let tap = 0; tap < 4 && (await arcadeRoom(s1, code))?.state !== 'finished'; tap += 1) {
        await winnerPage.waitForTimeout(3000);
        const end = winnerPage.getByRole('button', { name: /End game — I win/ });
        if (await end.count()) await end.click({ timeout: 5000 }).catch(() => undefined);
        await winnerPage.waitForTimeout(2000);
      }
      await expect.poll(async () => (await arcadeRoom(s1, code))?.state, { timeout: 30000 }).toBe('finished');
    }
    await shot(winnerPage, `${g.key}-3-round-over`);
    await expect.poll(async () => (await arcadeRoom(s1, code))?.round, { timeout: 45000 }).toBe(2);
    const next = await arcadeRoom(s1, code);
    expect(next.state).toBe('playing');
    expect(next.players.map((p: any) => p.name).sort()).toEqual([students[0].name, students[1].name, students[2].name].filter(nm => nm !== (loserPage === s1 ? students[0].name : students[1].name)).sort());
    // Played out (Connect 4) the other boy is still there: he goes to the back of the line for round 3. Otherwise he left.
    expect((next.waiting || []).map((p: any) => p.name)).toEqual(g.key === 'connect-four' ? [loserPage === s1 ? students[0].name : students[1].name] : []);
    await expect(s3.locator('#players')).toContainText('(you)');
    await expect(s3.locator('#message')).toContainText('The next round has started', { timeout: 15000 });
    await expect(s3.locator('#roomState')).not.toContainText("You're in the next round");
    if (g.hand) {
      const mine = await callArcade(s3, { action: 'get-private', gameKey: g.key, roomCode: code });
      expect(mine.ok, 'he can read his own cards: ' + mine.message).toBe(true);
      expect(mine.data.private.hand.length, 'he was dealt cards in round 2').toBeGreaterThan(0);
    }
    await shot(s3, `${g.key}-4-late-boy-in-round-2`);
    await shot(winnerPage, `${g.key}-5-winner-in-round-2`);
    for (const page of [s1, s2, s3]) await page.goto('about:blank');
  });
}


test('"End game — I win" is not early on a device whose clock runs ahead, and one tap always works', async ({ browser }) => {
  test.setTimeout(5 * 60 * 1000);
  await s1.goto('about:blank');
  const fast = await newPage(browser, 25000);   // this device's clock is 25 seconds ahead of the server's
  await signInStudent(fast, students[0]);
  const saved = s1; s1 = fast;
  try {
    const code = await startTwoBoyArcadeGame('strategy', 'Checkers', 'checkers');
    const leftAt = Date.now();
    await s2.getByRole('button', { name: 'Leave game' }).first().click();
    await expect(fast.locator('#actions')).toContainText('left the game', { timeout: 30000 });
    await fast.waitForTimeout(Math.max(0, 35000 - (Date.now() - leftAt)));
    await expect(fast.getByRole('button', { name: /End game — I win/ }), 'not shown while the other boy still has time to come back').toHaveCount(0);
    const end = fast.getByRole('button', { name: /End game — I win/ });
    await expect(end).toBeVisible({ timeout: 40000 });
    await end.click();   // ONE tap
    await expect.poll(async () => (await arcadeRoom(fast, code))?.state, { timeout: 15000 }).toBe('finished');
    await shot(fast, 'end-game-one-tap-on-a-fast-clock');
  } finally { s1 = saved; await fast.goto('about:blank'); for (const page of [s2, s3]) await page.goto('about:blank'); }
});

test('every turn-based Arcade game: a late boy is put in line, not seated, not refused; leaving the line works', async () => {
  const keys = ['connect-four', 'checkers', 'reversi', 'memory-match', 'set', 'ludo', 'dominoes', 'go-fish', 'uno-style'];
  await openCenter(s1); await openCenter(s2); await openCenter(s3);
  const failures: string[] = [];
  for (const key of keys) {
    const created = await callArcade(s1, { action: 'create', gameKey: key });
    const code = created.data?.roomCode;
    if (!code) { failures.push(`${key}: could not create (${created.message})`); continue; }
    const joined = await callArcade(s2, { action: 'join', gameKey: key, roomCode: code });
    const started = await callArcade(s1, { action: 'start', gameKey: key, roomCode: code });
    const late = await callArcade(s3, { action: 'join', gameKey: key, roomCode: code });
    const room = await arcadeRoom(s3, code);
    const inLine = (room?.waiting || []).some((p: any) => p.name === students[2].name);
    const seated = (room?.players || []).some((p: any) => p.name === students[2].name);
    if (!joined.ok || !started.ok || !late.ok || !inLine || seated || room?.state !== 'playing') failures.push(`${key}: joined=${joined.ok} started=${started.ok} late=${late.ok}/${late.message} inLine=${inLine} seated=${seated} state=${room?.state}`);
    const left = await callArcade(s3, { action: 'leave', gameKey: key, roomCode: code });
    const after = await arcadeRoom(s3, code);
    if (!left.ok || (after?.waiting || []).length) failures.push(`${key}: leaving the line failed (${left.message})`);
    await callArcade(s2, { action: 'leave', gameKey: key, roomCode: code });
    await callArcade(s1, { action: 'leave', gameKey: key, roomCode: code });
  }
  expect(failures, failures.join('\n')).toEqual([]);
});

test('Uno-style: the next-round line shows on the page for a late boy', async () => {
  const code = await startTwoBoyArcadeGame('cards', 'Uno-style Cards', 'uno-style');
  await openCenter(s3);
  const card = goingCard(s3, 'Uno-style Cards');
  await expect(card).toBeVisible({ timeout: 45000 });
  await card.getByRole('button', { name: 'Join next round' }).click();
  await expect(s3.locator('#roomState')).toContainText("You're in the next round", { timeout: 30000 });
  await expect(s1.locator('#actions')).toContainText(students[2].name, { timeout: 30000 });
  await shot(s3, 'uno-1-late-boy-in-the-next-round');
  await shot(s1, 'uno-2-players-see-who-joins-next');
  expect((await arcadeRoom(s1, code)).waiting.length).toBe(1);
  for (const page of [s1, s2, s3]) await page.goto('about:blank');
});

// ───────────────────────────── locks still apply ─────────────────────────────
test('while the class is locked a late boy cannot join anything, and the teacher is not affected', async () => {
  // A game under way, and a race under way, before the lock.
  await openCenter(s1); await openCenter(s2); await openCenter(s3);
  const created = await callArcade(s1, { action: 'create', gameKey: 'connect-four' });
  const code = created.data.roomCode;
  await callArcade(s2, { action: 'join', gameKey: 'connect-four', roomCode: code });
  await callArcade(s1, { action: 'start', gameKey: 'connect-four', roomCode: code });
  const openGame = await callArcade(s1, { action: 'create', gameKey: 'math-race' });
  expect(openGame.ok, 'create math-race: ' + openGame.message).toBe(true);
  await callArcade(s2, { action: 'join', gameKey: 'math-race', roomCode: openGame.data.roomCode });
  await callArcade(s1, { action: 'start', gameKey: 'math-race', roomCode: openGame.data.roomCode });

  await setClassLock(true);
  await s3.reload({ waitUntil: 'domcontentloaded' });
  await expect(lockScreen(s3)).toBeVisible({ timeout: 45000 });
  await shot(s3, 'lock-1-late-boy-sees-locked-screen');
  const turnBased = await callArcade(s3, { action: 'join', gameKey: 'connect-four', roomCode: code });
  const alwaysOpenJoin = await callArcade(s3, { action: 'join', gameKey: 'math-race', roomCode: openGame.data.roomCode });
  expect(turnBased.ok, 'joining a turn-based game while locked').toBe(false);
  expect(turnBased.message).toMatch(/locked/i);
  expect(alwaysOpenJoin.ok, 'joining Bingo while locked').toBe(false);
  expect(alwaysOpenJoin.message).toMatch(/locked/i);
  const nextRound = await callArcade(s3, { action: 'start-queued-round', gameKey: 'connect-four', roomCode: code });
  expect(nextRound.ok).toBe(false);

  // The races and the playground obey the lock as well: no race list, no game card, a locked screen.
  await s3.goto(`${SITE}/gematria/index.html?b3Multiplayer=join&b3MultiplayerRoom=1234`, { waitUntil: 'domcontentloaded' });
  await expect(lockScreen(s3)).toBeVisible({ timeout: 45000 });
  await s3.goto(`${SITE}/multiplayer/playground.html?game=tag`, { waitUntil: 'domcontentloaded' });
  await expect(lockScreen(s3)).toBeVisible({ timeout: 45000 });
  await expect(s3.locator('#pgRooms .pg-room')).toHaveCount(0);
  await shot(s3, 'lock-2-playground-locked-no-game-to-join');

  await setClassLock(false);
  await openCenter(s3);
  const open = await callArcade(s3, { action: 'join', gameKey: 'connect-four', roomCode: code });
  expect(open.ok, 'after the unlock he can join again: ' + open.message).toBe(true);
  expect(open.data.public.waiting.map((p: any) => p.name)).toContain(students[2].name);
  await shot(s3, 'lock-3-unlocked-late-boy-joins-the-line');
  for (const [page, key, roomCode] of [[s3, 'connect-four', code], [s2, 'connect-four', code], [s1, 'connect-four', code], [s2, 'math-race', openGame.data.roomCode], [s1, 'math-race', openGame.data.roomCode]] as const) {
    await callArcade(page, { action: 'leave', gameKey: key, roomCode });
  }
});
