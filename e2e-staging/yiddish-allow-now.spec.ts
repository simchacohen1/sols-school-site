import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadCredentials } from './staging-common';

// 16 Dec 2026, B3 ET: the teacher pressed "Allow now" on Yiddish during the class lock. The page let the boys in, but the Yiddish
// server answered "Yiddish is closed for your class right now." to every one of them.
// Staging has no Yiddish server (yiddish/api.js plays a stand-in), so here the page talks to THIS BRANCH'S real server code
// (backend/functions/yiddish-service/core.cjs), running inside the test. It reads the class's real staging lock and Allow now
// records; only the boy's profile and his Yiddish progress are made up, in memory. Nothing is sent to the live site.
// Run on GitHub Actions with students=5 (the run's own fresh boys and class): specs="yiddish-allow-now.spec.ts".
const require_ = createRequire(path.resolve('package.json'));
const { makeService, defaults } = require_('./backend/functions/yiddish-service/core.cjs');
const SITE = String(process.env.FTT_YALLOW_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_YALLOW_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_YALLOW_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_YALLOW_BOYS, 'utf8')) as { classId: string; className: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
const SHOTS = process.env.FTT_YALLOW_SHOTS || path.join('staging-results', 'yiddish-allow-now-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const teacherAccount = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string } | undefined);
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !CLASS || !teacherAccount || boys.length < 2, 'NOT VERIFIED: run on GitHub with students=5 (fresh boys) and the staging preview address.');
test.setTimeout(6 * 60 * 1000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
// The big LOCK / OPEN button's own two calls (admin.html): the class lock and the lock of every tool.
const classMode = (page: Page, mode: 'locked' | 'open') => page.evaluate(async ({ cls, mode }) => {
  const api = (window as any).B3SiteSettings;
  await api.manageClassAccessAction(cls, 'platform', { mode });
  await api.manageStudentLocks(cls, { action: 'setAll', locked: mode === 'locked' });
}, { cls: CLASS, mode });
async function signInBoy(page: Page, boy: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: FRESH!.className });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

test('class locked: Allow now on Yiddish lets the boys in and the real server answers them; Stop allowing closes it', async ({ browser }) => {
  const teacher = await newPage(browser);
  await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(() => !!(window as any).firebase?.auth && !!(window as any).B3SiteSettings, null, { timeout: 30000 });
  await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  const panel = await teacher.context().newPage();

  // The branch's real Yiddish server. The lock records are read from staging, as the live server reads them from live.
  const memory: Record<string, any> = {};
  const REAL = ['b3Games/siteSettings', 'b3Games/workspaces/b3-2026/classes/' + CLASS, 'multiplayerCenter/workspaces/b3-2026/classes/' + CLASS + '/itemAccess'];
  const service = makeService({
    get: async (p: string) => REAL.includes(p) ? teacher.evaluate(async q => (await (window as any).firebase.database().ref(q).once('value')).val(), p) : structuredClone(memory[p] ?? null),
    set: async (p: string, v: any) => { memory[p] = v; },
    tx: async (p: string, f: (v: any) => any) => { const v = f(structuredClone(memory[p] ?? null)); if (v !== undefined) memory[p] = v; },
  }, async () => null);
  const config = defaults(); config.unlocked = { [CLASS]: 1 }; config.sections[0].verified = true;
  memory['yiddishPrivate/classes/b3-2026/' + CLASS + '/config'] = config;
  memory['b3Games/workspaces/b3-2026/contentGrants/' + CLASS + '/yiddishWineMerchant'] = true;

  const answers: { boy: number; action: string; result: string }[] = [];
  const pages: Page[] = [];
  for (const [i, boy] of boys.entries()) {
    const page = await newPage(browser);
    await page.exposeFunction('__realYiddish', async (body: any) => {
      try { const value = await service(body, 'test-' + i); answers.push({ boy: i, action: body.action, result: 'ok' }); return { value }; }
      catch (e: any) { answers.push({ boy: i, action: body.action, result: String(e.message) }); return { error: String(e.message), status: e.code || 500 }; }
    });
    await page.addInitScript(() => {
      Object.defineProperty(window, 'YiddishStagingFixture', { set() { /* the page's stand-in is not used here */ }, get: () => async (action: string, data: any) => {
        const r = await (window as any).__realYiddish({ action, token: sessionStorage.getItem('yiddishSession'), ...data });
        if (r.error) throw Object.assign(new Error(r.error), { status: r.status });
        return r.value;
      } });
    });
    await signInBoy(page, boy);
    const id = await page.evaluate(() => sessionStorage.getItem('b3Games_studentId') || '');
    expect(id).not.toBe('');
    memory['b3Games/students/' + id + '/profile'] = { name: boy.name, passcode: boy.passcode, active: true };
    memory['b3Games/students/' + id + '/memberships'] = { a: { workspaceId: 'b3-2026', classId: CLASS, active: true } };
    pages.push(page);
  }
  const yiddish = SITE + '/yiddish/index.html';

  try {
    await classMode(teacher, 'locked');
    await panel.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}&view=panel`, { waitUntil: 'domcontentloaded' });
    const allow = panel.locator('[data-allow="yiddish"]');
    await expect(allow).toHaveText('Allow now', { timeout: 60000 });
    await allow.click();
    await expect(allow).toHaveText('Stop allowing', { timeout: 30000 });
    await expect(panel.locator('#allowStrip')).toContainText('Allowed during the lock: Yiddish', { timeout: 30000 });
    await shot(panel, 'teacher-class-locked-yiddish-allowed');

    for (const [i, page] of pages.entries()) {
      await page.goto(yiddish, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#lesson')).toBeVisible({ timeout: 60000 });
      await expect(page.locator('#b3-gate-overlay')).toBeHidden(); await expect(page.locator('#b3StudentLockCover')).toBeHidden();
      await expect(page.locator('body')).not.toContainText('Yiddish is closed for your class right now');
      // He can really practice: the server starts a round and takes an answer.
      const played = await page.evaluate(async () => {
        const api = (window as any).YiddishAPI, { round } = await api.call('start', { group: 0 });
        const r = await api.call('answer', { roundId: round.id, index: round.index, answer: round.question.wordId, requestId: crypto.randomUUID() });
        return { correct: r.correct, index: r.round.index };
      });
      expect(played).toEqual({ correct: true, index: 1 });
      await shot(page, `boy-${i + 1}-yiddish-opens-during-lock`);
    }
    expect(answers.filter(a => a.result !== 'ok')).toEqual([]);
    for (const i of [0, 1]) expect(answers.filter(a => a.boy === i).map(a => a.action)).toEqual(expect.arrayContaining(['login', 'status', 'start', 'answer']));

    // Stop allowing: the page closes by itself and the server refuses too.
    await allow.click();
    await expect(allow).toHaveText('Allow now', { timeout: 30000 });
    await expect.poll(async () => (await pages[0].locator('#b3StudentLockCover').isVisible()) || (await pages[0].locator('#b3-gate-overlay').isVisible()), { timeout: 45000 }).toBe(true);
    const refused = await pages[0].evaluate(async () => { try { await (window as any).YiddishAPI.call('status'); return 'let in'; } catch (e: any) { return e.message; } });
    expect(refused).toBe('Yiddish is closed for your class right now.');
    await shot(pages[0], 'boy-1-closed-after-stop-allowing');
  } finally {
    await classMode(teacher, 'open').catch(() => undefined);
    await teacher.evaluate(async cls => { await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/allowUntil').set(null); }, CLASS).catch(() => undefined);
  }
});
