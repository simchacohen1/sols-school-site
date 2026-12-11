import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, signInStudent, SITE, watchPage } from './staging-common';

// Game Show student questions under the hardened rules (PR #1133).
// What the browser does itself (and the rules gate): the teacher writes questionSets/classes/<class>/set + /live; a boy reads
// /live. What goes through the server (staging copies of gameShowStudentQuestions / gameShowStudentAction): the boy's questions
// (without the answers) and his buzz. This spec runs the real flow with the workflow's own temporary class (FTT_GSHOW_CLASS):
//   teacher sets a question + starts a round -> boy loads the questions (no answers) and joins the scoreboard -> boy buzzes ->
//   a classmate's late buzz is refused -> teacher sees who buzzed. A boy of another class is refused by the server.
// Under the hardened rules it also checks that the boy cannot read the answer key (/set) nor another class's live game.
// Runs on the current staging rules too (the "denied" checks apply only when the staging rules are the hardened ones).
const CLASS = process.env.FTT_GSHOW_CLASS || '';
const W = 'b3Games/workspaces/b3-2026';
const creds = loadCredentials();
const ENABLED = !!creds && /^TEST-[A-Z0-9-]+$/.test(CLASS) && !['TEST-ALEF', 'TEST-BEIS'].includes(CLASS);
const OUT = process.env.FTT_SHOT_DIR || path.join('staging-results', 'hardened-gameshow');
const FN = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net';

async function studentPage(context: BrowserContext, name: string, passcode: string): Promise<Page> {
  const page = await context.newPage();
  await watchPage(page);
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
async function adultPage(context: BrowserContext, adult: { email: string; password: string }): Promise<Page> {
  const page = await context.newPage();
  await watchPage(page);
  await signInAdult(page, adult);
  await page.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
  return page;
}
const dbOp = (page: Page, op: 'get' | 'set' | 'remove', p: string, value?: any) => page.evaluate(async ({ op, p, value }) => {
  const r = (window as any).firebase.database().ref(p);
  try {
    if (op === 'get') { const s = await r.once('value'); return { ok: true, val: s.val() }; }
    if (op === 'set') { await r.set(value); return { ok: true }; }
    await r.remove(); return { ok: true };
  } catch (e: any) { return { ok: false, err: String(e && (e.code || e.message)) }; }
}, { op, p, value });
const callFn = (page: Page, name: string, method: 'GET' | 'POST', body?: any) => page.evaluate(async ({ url, method, body }) => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch(url, { method, headers: { Authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}, { url: `${FN}/${name}`, method, body });

(ENABLED ? test : test.skip)('Game Show: teacher starts a round, boy loads questions (no answers) and buzzes, teacher sees it, other class refused', async ({ browser }) => {
  test.setTimeout(10 * 60 * 1000);
  fs.mkdirSync(OUT, { recursive: true });
  const shot = (page: Page, name: string) => page.screenshot({ path: path.join(OUT, `gameshow-${name}.png`) }).catch(() => undefined);
  const owner = creds!.adultAccounts.find(a => a.role === 'owner')!;
  const teacher = creds!.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF')!;
  const a1 = creds!.studentAccounts.find(s => s.name === 'Test Student A1')!;
  const a2 = creds!.studentAccounts.find(s => s.name === 'Test Student A2')!;
  const a3 = creds!.studentAccounts.find(s => s.name === 'Test Student A3')!;   // a boy of the shared TEST-ALEF class, NOT in the temp class
  const SET = `questionSets/classes/${CLASS}/set`, LIVE = `questionSets/classes/${CLASS}/live`;
  const ctxs: BrowserContext[] = [];
  const ctx = async () => { const c = await browser.newContext({ viewport: { width: 1200, height: 860 } }); ctxs.push(c); return c; };
  let o: Page | undefined;
  try {
    // The class needs the Game Show tool switched on (a normal class setting, the owner's page does it).
    o = await adultPage(await ctx(), owner);
    expect((await dbOp(o, 'set', `${W}/classes/${CLASS}/toolGrants/game-show`, true)).ok).toBe(true);

    // ---- teacher: his own class's question set + live game (direct database writes the teacher page makes) ----
    const t = await adultPage(await ctx(), teacher);
    const setW = await dbOp(t, 'set', SET, { title: 'H1133 Game Show', questions: [{ q: 'What is 1 + 1?', ans: 'SECRET-TWO', choices: ['1', '2', '3'] }, { q: 'What is 2 + 2?', ans: 'SECRET-FOUR' }] });
    expect(setW, 'teacher writes his own class question set').toEqual({ ok: true });
    const liveW = await dbOp(t, 'set', LIVE, { qIndex: 0, roundActive: true, hostSeenAt: Date.now(), buzzUnlockAt: 0, scores: {} });
    expect(liveW, 'teacher starts the round').toEqual({ ok: true });
    await shot(t, '1-teacher-signed-in-round-started');

    // ---- boy A1 ----
    const boy = await studentPage(await ctx(), a1.name, a1.passcode);
    // questionSets is open to everyone under the current rules and closed to signed-out visitors under the hardened ones.
    const hardened = (await fetch('https://fun-torah-tools-staging-default-rtdb.firebaseio.com/questionSets.json?shallow=true')).status !== 200;
    test.info().annotations.push({ type: 'staging-rules', description: hardened ? 'hardened rules on staging' : 'current staging rules (denials not asserted)' });
    expect((await dbOp(boy, 'get', LIVE)).ok, 'boy reads his own class live game').toBe(true);
    if (hardened) {
      expect((await dbOp(boy, 'get', SET)).ok, 'boy cannot read the answer key (set)').toBe(false);
      expect((await dbOp(boy, 'set', LIVE + '/scores/h1133probe', 99)).ok, 'boy cannot write the live game').toBe(false);
      expect((await dbOp(boy, 'get', 'questionSets/classes/TEST-BEIS/live')).ok, 'boy cannot read another class live game').toBe(false);
    }
    const q = await callFn(boy, 'gameShowStudentQuestions', 'GET');
    expect(q.status, JSON.stringify(q.json)).toBe(200);
    expect(q.json.questions.length).toBe(2);
    expect(JSON.stringify(q.json), 'the boy never gets the answers').not.toContain('SECRET');
    // opening the questions joined him to the scoreboard (the server writes his score of 0)
    const scoreKeys = async () => Object.keys(((await dbOp(t, 'get', LIVE + '/scores')) as any).val || {}).join(',');
    try {
      await expect.poll(scoreKeys, { timeout: 20000 }).toContain('Test Student A1');
    } catch (e) {
      // Say where the join went, so a failure is diagnosable: the boy's own sign-in claims and what the owner sees under every class's live game.
      const claims = await boy.evaluate(async () => { const r = await (window as any).firebase.auth().currentUser.getIdTokenResult(true); return { cls: r.claims.b3ClassId, sid: r.claims.b3StudentId, name: r.claims.b3StudentName, role: r.claims.b3StudentRole }; });
      const all = await dbOp(o!, 'get', 'questionSets/classes');
      const where = Object.entries((all as any).val || {}).filter(([, v]: any) => v && v.live && v.live.scores).map(([k, v]: any) => k + ': ' + Object.keys(v.live.scores).join('|'));
      console.log('GAMESHOW JOIN DIAGNOSTIC', JSON.stringify({ expectedClass: CLASS, claims, teacherRead: await dbOp(t, 'get', LIVE), classesWithScores: where }));
      throw e;
    }

    // The real player page loads for him
    await boy.goto(`${SITE}/game-show/player.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(boy.locator('#signedInName')).toContainText('Test Student A1', { timeout: 60000 });
    await shot(boy, '2-boy-player-page');

    // ---- buzz: first boy wins, the second is too late ----
    const b1 = await callFn(boy, 'gameShowStudentAction', 'POST', { action: 'buzz' });
    expect(b1.status, JSON.stringify(b1.json)).toBe(200);
    const boy2 = await studentPage(await ctx(), a2.name, a2.passcode);
    const b2 = await callFn(boy2, 'gameShowStudentAction', 'POST', { action: 'buzz' });
    expect(b2.status, 'a late buzz is refused').toBe(409);
    await expect.poll(async () => ((await dbOp(t, 'get', LIVE)) as any).val?.buzzedBy, { timeout: 20000 }).toBe('Test Student A1');
    await shot(t, '3-teacher-sees-who-buzzed');

    // ---- a boy of another class ----
    const other = await (await ctx()).newPage();
    await signInStudent(other, { name: a3.name, passcode: a3.passcode, classId: 'TEST-ALEF' });
    await other.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
    const oq = await callFn(other, 'gameShowStudentQuestions', 'GET');
    // his token names the class he signed in to (his own), which has no Game Show here: refused, never our class's questions
    expect(JSON.stringify(oq.json)).not.toContain('What is 1 + 1');
    if (hardened) expect((await dbOp(other, 'get', LIVE)).ok, 'a boy of another class cannot read this class live game').toBe(false);
  } finally {
    if (o) {
      for (const p of [SET, LIVE, `${W}/classes/${CLASS}/toolGrants/game-show`]) await dbOp(o, 'remove', p);
    }
    for (const c of ctxs) await c.close().catch(() => undefined);
  }
});
