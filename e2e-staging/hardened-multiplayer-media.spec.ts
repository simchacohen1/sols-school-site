import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { loadCredentials, signInAdult, SITE, watchPage } from './staging-common';

// Multiplayer invitations, private card hands and private media, in the workflow's own temporary class (FTT_MPX_CLASS), as the
// real signed-in actors. Written for the hardened Realtime Database rules (PR #1133) but valid on any rules: it only does what
// the pages do (class invitation list -> join -> leave -> rejoin; a card game's private hand read by the boy and by a playing
// teacher; a boy refused another player's hand; the private-media server saying yes to own class and no to others).
// Fictional staging accounts only. Reads and writes happen through the pages' own sessions; nothing here touches production.
//   Run (CI): the "Staging browser tests" workflow sets FTT_MPX_CLASS to its temporary class.

const CLASS = process.env.FTT_MPX_CLASS || '';
const WS = 'b3-2026';
const creds = loadCredentials();
const ENABLED = !!creds && /^TEST-[A-Z0-9-]+$/.test(CLASS) && !['TEST-ALEF', 'TEST-BEIS'].includes(CLASS);
const A1 = 'test_student_alef', A2 = 'test_student_alef2';
const hand = (room: string, id: string) => `b3Private/multiplayerGames/workspaces/${WS}/classes/${CLASS}/rooms/${room}/hands/${id}`;

async function studentPage(ctx: BrowserContext, name: string, passcode: string): Promise<Page> {
  const page = await ctx.newPage();
  await watchPage(page);
  page.on('dialog', d => d.accept().catch(() => undefined));
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(name);
  await page.locator('#classPinInput').fill(passcode);
  await page.locator('#studentSignInBtn').click();
  const mine = page.getByRole('button', { name: `Temp Test ${CLASS.slice(5)}`, exact: true });
  const bar = page.locator('#studentBar:not(.hidden)');
  await mine.or(bar).first().waitFor({ timeout: 45000 }).catch(() => undefined);
  if (await mine.isVisible().catch(() => false)) await mine.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await page.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
  return page;
}
async function adultPage(ctx: BrowserContext, adult: { email: string; password: string }): Promise<Page> {
  const page = await ctx.newPage();
  await watchPage(page);
  await signInAdult(page, adult);
  await page.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
  return page;
}

// The arcade server action the Multiplayer pages call (same payload shape as the pages).
const arcade = (page: Page, data: Record<string, unknown>) => page.evaluate(async d => {
  try {
    // The Home page (where the teacher and owner sign in here) does not load the Functions library the Multiplayer pages use: load the same copy.
    if (typeof (window as any).firebase.functions !== 'function') {
      await new Promise<void>((resolve, reject) => {
        const el = document.createElement('script');
        el.src = '/vendor/firebase/12.15.0/firebase-functions-compat.js';
        el.onload = () => resolve(); el.onerror = () => reject(new Error('could not load the Functions library'));
        document.head.appendChild(el);
      });
    }
    const r = await (window as any).firebase.app().functions('us-central1').httpsCallable('multiplayerGameAction')({ workspaceId: 'b3-2026', ...d });
    return { ok: true, message: '', data: r.data as any };
  } catch (e: any) { return { ok: false, message: String(e?.message || e), data: null as any }; }
}, data);
const read = (page: Page, p: string) => page.evaluate(async path => {
  try { const s = await (window as any).firebase.database().ref(path).once('value'); return { got: 'allow', exists: s.exists() }; }
  catch (e: any) { return { got: /permission/i.test(String(e?.code || e?.message)) ? 'deny' : 'error:' + String(e?.message).slice(0, 80), exists: false }; }
}, p);

const latestInvite = (page: Page, host: string, game: string) => page.locator('.invite').filter({ hasText: host }).filter({ hasText: game }).last();
async function openGame(page: Page, key: string, groupKey: string, gameName: string) {
  await page.locator(`.category-group.category-${groupKey} .category-heading`).click();
  await page.getByRole('button', { name: `Start Game: ${gameName}`, exact: true }).click();
  void key;
}

(ENABLED ? test.describe : test.describe.skip)('multiplayer invitations, private hands and private media (own temp class)', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(10 * 60 * 1000);
  let ctxO: BrowserContext, ctxA: BrowserContext, ctxB: BrowserContext, ctxT: BrowserContext;
  let owner: Page, s1: Page, s2: Page, teacher: Page;
  let teacherUid = '';
  const openRooms: { page: Page; gameKey: string; roomCode: string }[] = [];

  test.beforeAll(async ({ browser }) => {
    const ownerAcct = creds!.adultAccounts.find(a => a.role === 'owner')!;
    const teacherAcct = creds!.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF')!;
    const a1 = creds!.studentAccounts.find(s => s.name === 'Test Student A1')!;
    const a2 = creds!.studentAccounts.find(s => s.name === 'Test Student A2')!;
    ctxO = await browser.newContext(); ctxA = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    ctxB = await browser.newContext({ viewport: { width: 1280, height: 900 } }); ctxT = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    owner = await adultPage(ctxO, ownerAcct);
    // A normal class setting the Multiplayer Center asks for (what Class Access does): the class has the tool.
    await owner.evaluate(async (c: string) => { await (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + c + '/toolGrants/multiplayer-center').set(true); }, CLASS);
    s1 = await studentPage(ctxA, a1.name, a1.passcode);
    s2 = await studentPage(ctxB, a2.name, a2.passcode);
    teacher = await adultPage(ctxT, teacherAcct);
    teacherUid = await teacher.evaluate(() => (window as any).firebase.auth().currentUser.uid);
  });
  test.afterAll(async () => {
    for (const r of openRooms) await arcade(r.page, { action: 'leave', gameKey: r.gameKey, roomCode: r.roomCode, ...(r.page === teacher ? { classId: CLASS } : {}) }).catch(() => undefined);
    for (const c of [ctxO, ctxA, ctxB, ctxT]) await c?.close().catch(() => undefined);
  });

  test('the class sees an invitation: host opens a game, a classmate joins, leaves, rejoins, host can start', async () => {
    await s1.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    await expect(s1.locator('#accountStatus')).toContainText('Test Student A1', { timeout: 45000 });
    await openGame(s1, 'rashi', 'torah', 'Rashi Letters Match');
    await expect(s1).toHaveURL(/rashi-letters\/student\.html\?b3Multiplayer=start/);
    await expect(s1.locator('#simArea')).toContainText('Waiting for friends to join', { timeout: 60000 });
    const code1 = new URL(s1.url()).searchParams.get('b3MultiplayerRoom') || '';
    if (code1) openRooms.push({ page: s1, gameKey: 'rashi-letters', roomCode: code1 });

    await s2.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    await expect(s2.locator('#accountStatus')).toContainText('Test Student A2', { timeout: 45000 });
    const invite = latestInvite(s2, 'Test Student A1', 'Rashi Letters Match');
    await expect(invite).toContainText('Rashi Letters Match', { timeout: 45000 });
    await expect(invite).toContainText(/1 players? waiting/);
    await expect(s2.locator('#invitationSummary')).toContainText(/class games? to join/);
    await invite.getByRole('button', { name: 'Join Game' }).click();
    await expect(s2).toHaveURL(/rashi-letters\/student\.html\?b3Multiplayer=join/);
    await expect(s2.locator('#simArea')).toContainText('Waiting for', { timeout: 30000 });
    await expect(s1.locator('#simArea')).toContainText('2 players here', { timeout: 20000 });

    await s2.getByRole('button', { name: '← Leave' }).click();
    await expect(s1.locator('#simArea')).toContainText('1 player here', { timeout: 20000 });
    await s2.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    await latestInvite(s2, 'Test Student A1', 'Rashi Letters Match').getByRole('button', { name: 'Join Game' }).click();
    await expect(s1.locator('#simArea').getByRole('button', { name: /Start the race/ })).toBeEnabled({ timeout: 20000 });
    // Close the room so it does not linger for other runs.
    await arcade(s2, { action: 'leave', gameKey: 'rashi-letters', roomCode: code1 }).catch(() => undefined);
    await arcade(s1, { action: 'leave', gameKey: 'rashi-letters', roomCode: code1 }).catch(() => undefined);
    openRooms.length = 0;
  });

  test('card game: each player reads his own private hand, a teacher who plays reads his own, nobody reads another player\'s', async () => {
    const created = await arcade(s1, { action: 'create', gameKey: 'dominoes' });
    expect(created.ok, 'boy opens a Dominoes room: ' + created.message).toBe(true);
    const room: string = created.data.roomCode;
    openRooms.push({ page: s1, gameKey: 'dominoes', roomCode: room });
    const j2 = await arcade(s2, { action: 'join', gameKey: 'dominoes', roomCode: room });
    expect(j2.ok, 'second boy joins: ' + j2.message).toBe(true);
    // The teacher plays from the Multiplayer page, which loads the Functions library (the Home page does not); his sign-in carries over.
    await teacher.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    await teacher.waitForFunction(() => typeof (window as any).firebase?.functions === 'function' && !!(window as any).firebase.auth().currentUser, null, { timeout: 45000 });
    const jt = await arcade(teacher, { action: 'join', gameKey: 'dominoes', roomCode: room, classId: CLASS });
    expect(jt.ok, 'the class teacher joins as a player: ' + jt.message).toBe(true);
    openRooms.push({ page: teacher, gameKey: 'dominoes', roomCode: room });
    const st = await arcade(s1, { action: 'start', gameKey: 'dominoes', roomCode: room });
    expect(st.ok, 'host starts: ' + st.message).toBe(true);

    const T = 'teacher_' + teacherUid;
    // Own hands: readable and really there.
    await expect.poll(async () => (await read(s1, hand(room, A1))).exists, { timeout: 20000 }).toBe(true);
    expect(await read(s1, hand(room, A1))).toEqual({ got: 'allow', exists: true });
    expect(await read(s2, hand(room, A2))).toEqual({ got: 'allow', exists: true });
    expect(await read(teacher, hand(room, T))).toEqual({ got: 'allow', exists: true });
    // Other players' hands: refused.
    expect((await read(s1, hand(room, A2))).got, 'boy 1 reads boy 2\'s hand').toBe('deny');
    expect((await read(s2, hand(room, A1))).got, 'boy 2 reads boy 1\'s hand').toBe('deny');
    expect((await read(s1, hand(room, T))).got, 'boy reads the teacher\'s hand').toBe('deny');
    expect((await read(teacher, hand(room, A1))).got, 'teacher reads a boy\'s hand').toBe('deny');
    // The whole hands folder is not readable by a boy either.
    expect((await read(s1, hand(room, A1).replace(/\/[^/]+$/, ''))).got, 'boy reads the whole hands folder').toBe('deny');
  });

  test('private media: the server says yes to a boy\'s own recording path and no to a classmate\'s, another class and signed-out', async () => {
    const endpoint = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/privateMediaUrl';
    const token = (p: Page) => p.evaluate(() => (window as any).firebase.auth().currentUser.getIdToken());
    const ask = async (p: Page | null, path: string) => {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (p) headers.authorization = 'Bearer ' + await token(p);
      const r = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ path }) });
      return r.status;
    };
    const own = `classGallery/${CLASS}/${A1}/h1133probe/x.webm`;      // his own file: allowed (the file itself does not exist: 404 = access passed)
    const mate = `classGallery/${CLASS}/${A2}/h1133probe/x.webm`;     // a classmate's unpublished file
    const other = `classGallery/TEST-BEIS/${A1}/h1133probe/x.webm`;   // a class he is not in
    expect(await ask(s1, own), 'boy, own file').toBe(404);
    expect(await ask(s1, mate), 'boy, classmate\'s unpublished file').toBe(403);
    expect(await ask(s1, other), 'boy, other class').toBe(403);
    expect(await ask(null, own), 'signed out').toBe(401);
    expect(await ask(teacher, own), 'the class teacher, a boy of his class').toBe(404);
    expect(await ask(teacher, `classGallery/TEST-BEIS/${A1}/h1133probe/x.webm`), 'the teacher, a class that is not his').toBe(403);
  });
});
