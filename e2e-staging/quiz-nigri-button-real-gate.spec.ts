import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { loadCredentials } from './staging-common';

// Quiz Center "Send marks to Nigri": who SEES the button, with the REAL school check (window.B3NigriGate is never replaced here).
// The other Quiz Center specs replace that check, so they could not catch the 28 Dec 2026 report: in a new tab the saved sign-in is put
// back a moment after the page asks "who is this?", the check answered "signed out" once, and the button stayed hidden.
// Run it with the "Staging browser tests" workflow. Fictional accounts only. Every request to the Nigri service is answered inside the
// browser (ctx.route), so no mark can leave the test.
const SITE = String(process.env.FTT_NGATE_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_NGATE_CLASS || '');
const TOKEN = String(process.env.ACCESS_TOKEN || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_NGATE_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_NGATE_CLASS must be your own temporary TEST-… class.');
const SHOTS = process.env.FTT_NGATE_SHOTS || path.join('staging-results', 'quiz-nigri-button-real-gate');
fs.mkdirSync(SHOTS, { recursive: true });
const adults = loadCredentials()?.adultAccounts || [];
const owner = adults.find(a => a.role === 'owner');
const teacher = adults.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');

test.describe.configure({ mode: 'default' });
test.setTimeout(3 * 60 * 1000);
test.skip(!SITE || !CLASS || !TOKEN || !owner || !teacher, 'NOT VERIFIED: needs the FTT_NGATE_* variables, ACCESS_TOKEN and the fictional credentials');

// ---------- staging data ----------
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com/';
const WS = 'b3Games/workspaces/b3-2026/';
async function rest(method: string, p: string, body?: unknown) {
  const r = await fetch(DB + p + '.json', { method, headers: { Authorization: 'Bearer ' + TOKEN }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(method + ' ' + p + ' ' + r.status);
  return r.json();
}
const key = CLASS.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40);
const SCHOOL = 'ci_nigri_' + key;                       // this run's own school, "Syncs to Nigri" on
const LIVE = 'ngate_' + key + '_live', ENDED = 'ngate_' + key + '_ended';
const BOY = 'fict_alpha', TITLE = 'Nigri button check';
const invitePath = WS + 'teacherInvites/' + String(teacher?.email || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') + '/schoolId';
const ROOTS = { legacy: { root: 'b3Quiz', cls: 'et' }, custom: { root: 'b3Quiz/classes/' + CLASS, cls: CLASS } };
const questions = [0, 1, 2].map(i => ({ q: 'Question ' + (i + 1) + '?', choices: ['Right', 'Wrong A', 'Wrong B'], correctIndex: 0, skillType: 'comprehension' }));
const answers = Object.fromEntries(questions.map((_, i) => [i, { choice: 0, correct: true, points: 1, name: 'Alpha Fictional', at: Date.now() }]));
async function seed() {
  await rest('PUT', WS + 'schools/' + SCHOOL, { name: 'CI Nigri school', syncsToNigri: true, createdAt: Date.now(), updatedAt: Date.now() });
  await rest('PUT', invitePath, SCHOOL);
  for (const r of Object.values(ROOTS)) for (const id of [LIVE, ENDED]) {
    const launch = { quizId: 'ngate', classId: r.cls, createdAt: Date.now(), started: id === LIVE, quizSnapshot: { title: TITLE, skillType: 'comprehension', questions }, targetStudents: { [BOY]: true }, ...(id === ENDED ? { endedAt: Date.now(), showScore: true } : {}) };
    await rest('PUT', r.root + '/responses/' + id, { [BOY]: answers });
    await rest('PUT', r.root + '/completions/' + id, { [BOY]: { name: 'Alpha Fictional', at: Date.now() } });
    await rest('PUT', r.root + '/launches/' + id, launch);
  }
}
async function clean() {
  await rest('PUT', invitePath, 'test_school');           // the fixture teacher's own school (Nigri off)
  await rest('DELETE', WS + 'schools/' + SCHOOL);
  for (const r of Object.values(ROOTS)) for (const id of [LIVE, ENDED]) for (const k of ['launches', 'responses', 'completions']) await rest('DELETE', r.root + '/' + k + '/' + id);
}
test.beforeAll(seed);
test.afterAll(clean);

// ---------- browser ----------
type Person = { email: string; password: string };
type Session = { ctx: BrowserContext; home: Page; posts: any[]; said: string[]; errors: string[] };
async function session(browser: Browser, who: Person): Promise<Session> {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 768 } });
  const posts: any[] = [], said: string[] = [], errors: string[] = [];
  await ctx.route(/nigrisync\.onrender\.com|staging-disabled\.invalid/, async route => {
    const req = route.request(), url = new URL(req.url()), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (body: any) => route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (url.pathname === '/health') return json({ ok: true });
    if (url.pathname === '/nigri-login') return json({ saved: true, hint: '123' });
    if (url.pathname === '/sync-marks') { const b = JSON.parse(req.postData() || '{}'); posts.push(b); return json({ status: 'success', test_id: '9001', results: (b.students || []).map((s: any) => s.name + ' ok') }); }
    return json({ saved: false });
  });
  ctx.on('page', p => {
    p.on('dialog', d => { said.push(d.message()); d.accept().catch(() => undefined); });
    p.on('pageerror', e => errors.push(String(e).slice(0, 300)));
  });
  const home = await ctx.newPage();
  await home.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });   // Home moves on by itself after a sign-in
  await home.waitForFunction(() => !!(window as any).firebase?.auth && !!(window as any).B3SiteSettings, null, { timeout: 30000 });
  // The state a teacher's browser is in after "Sign in with Google": this tab holds the login for itself, and a second Firebase app
  // remembers it for other tabs (site-settings.js). The fictional accounts use a password, so they are marked as Google logins here.
  await home.evaluate(async ({ email, password }) => {
    const fb = (window as any).firebase, SESSION = fb.auth.Auth.Persistence.SESSION, LOCAL = fb.auth.Auth.Persistence.LOCAL;
    await fb.auth().setPersistence(SESSION);
    const user = (await fb.auth().signInWithEmailAndPassword(email, password)).user;
    user._delegate.providerData.push({ providerId: 'google.com', uid: user.uid, email, displayName: null, photoURL: null, phoneNumber: null });
    await fb.auth().updateCurrentUser(user);
    let app; try { app = fb.app('FTTRememberedTeacher'); } catch { app = fb.initializeApp(fb.app().options, 'FTTRememberedTeacher'); }
    await app.auth().setPersistence(LOCAL);
    await app.auth().updateCurrentUser(user);
  }, who);
  return { ctx, home, posts, said, errors };
}
async function openQuizCenter(s: Session, tab: 'same' | 'new', route: keyof typeof ROOTS) {
  const page = tab === 'new' ? await s.ctx.newPage() : s.home;
  await page.goto(`${SITE}/weekly-quiz/teacher.html?class=${ROOTS[route].cls}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#mainContent')).toBeVisible({ timeout: 45000 });
  await page.waitForFunction(`!!(allLaunches && allLaunches[${JSON.stringify(LIVE)}])`, null, { timeout: 30000 });
  // The real check, and its first and latest answers (no names in them).
  const gate = await page.evaluate(async () => { const G = (window as any).B3NigriGate; const first = await G.ready; await new Promise(r => setTimeout(r, 2500)); return { first: first.reason, now: G.result?.reason || '' }; });
  console.log(`GATE ${tab} tab, ${route}: first answer "${gate.first}", latest answer "${gate.now}"`);
  return page;
}
const showLive = async (page: Page) => { await page.evaluate(`selectedRunId=${JSON.stringify(LIVE)};showTab('live');syncLive()`); await expect(page.locator('#liveQuizTitle')).toHaveText(TITLE, { timeout: 20000 }); };
const showResults = (page: Page) => page.evaluate(`showTab('results');openResultsLaunch(${JSON.stringify(ENDED)})`);
const FIVE = ['nigriMarksBtn', 'nigriMarksMoreBtn', 'resultsNigriTopBtn', 'resultsNigriMoreBtn', 'resultsNigriBtn'];
const hiddenOnes = (page: Page) => page.evaluate(ids => ids.filter(id => (document.getElementById(id) as HTMLElement).hidden), FIVE);

async function seesTheButtons(browser: Browser, who: Person, tab: 'same' | 'new', route: keyof typeof ROOTS, name: string) {
  const s = await session(browser, who);
  try {
    const page = await openQuizCenter(s, tab, route);
    await showLive(page);
    await page.screenshot({ path: path.join(SHOTS, name + '-quiz-control.png') });
    await expect.poll(() => hiddenOnes(page), { timeout: 12000, message: 'Send marks buttons that are still hidden' }).toEqual([]);
    const btn = page.locator('#nigriMarksBtn');
    await expect(btn).toBeVisible(); await expect(btn).toBeEnabled({ timeout: 10000 });
    const send = (await btn.boundingBox())!, end = (await page.getByRole('button', { name: /End quiz/ }).boundingBox())!;
    expect(send.x + send.width <= end.x + 1 || send.y + send.height <= end.y + 1 || end.y + end.height <= send.y + 1, 'Send does not cover End quiz').toBe(true);
    await page.locator('#liveMore > summary').click();
    await expect(page.locator('#nigriMarksMoreBtn')).toBeVisible();
    await page.locator('#liveMore > summary').click();
    await showResults(page);
    await expect(page.locator('#resultsNigriTopBtn')).toBeVisible({ timeout: 15000 }); await expect(page.locator('#resultsNigriTopBtn')).toBeEnabled();
    await expect(page.locator('#resultsNigriBtn')).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS, name + '-results.png') });
    expect(s.posts, 'looking never sends').toEqual([]);
    expect(s.errors, 'page errors').toEqual([]);
  } finally { await s.ctx.close(); }
}

test('1. owner, tab he signed in on, B3 ET', ({ browser }) => seesTheButtons(browser, owner!, 'same', 'legacy', '1-owner-same-tab-b3'));
test('2. owner, tab he signed in on, test class with no Nigri class', ({ browser }) => seesTheButtons(browser, owner!, 'same', 'custom', '2-owner-same-tab-test-class'));
test('3. owner, new tab, B3 ET', ({ browser }) => seesTheButtons(browser, owner!, 'new', 'legacy', '3-owner-new-tab-b3'));
test('4. owner, new tab, test class with no Nigri class', ({ browser }) => seesTheButtons(browser, owner!, 'new', 'custom', '4-owner-new-tab-test-class'));
test('5. teacher of a Nigri school, tab he signed in on', ({ browser }) => seesTheButtons(browser, teacher!, 'same', 'custom', '5-teacher-same-tab'));
test('6. teacher of a Nigri school, new tab', ({ browser }) => seesTheButtons(browser, teacher!, 'new', 'custom', '6-teacher-new-tab'));

test('7. teacher in a new tab sends once; pressing again never sends a second mark (stand-in Nigri)', async ({ browser }) => {
  const s = await session(browser, teacher!);
  try {
    const page = await openQuizCenter(s, 'new', 'custom');
    await showLive(page);
    await expect(page.locator('#nigriMarksBtn')).toHaveText('Send marks to Nigri (1)', { timeout: 15000 });
    await page.locator('#nigriMarksBtn').click({ timeout: 12000 });
    await expect(page.locator('#nigriLastSent')).toContainText('9001', { timeout: 60000 });
    expect(s.posts).toHaveLength(1);
    expect(s.posts[0].students).toHaveLength(1); expect(Number(s.posts[0].students[0].mark)).toBe(100);
    await page.locator('#nigriMarksBtn').click();
    await expect.poll(() => s.said.some(t => /already in Nigri, so nothing new was sent/.test(t)), { timeout: 15000 }).toBe(true);
    expect(s.posts, 'no second mark').toHaveLength(1);
    await page.screenshot({ path: path.join(SHOTS, '7-teacher-sent-once.png') });
  } finally {
    await s.ctx.close();
    await rest('PATCH', ROOTS.custom.root + '/launches/' + LIVE, { nigriMarks: null, nigriMarksEntry: null, nigriSending: null });   // a retry starts clean
  }
});

test('8. still hidden: a teacher whose school does not sync to Nigri, in a new tab; and after signing out', async ({ browser }) => {
  await rest('PUT', invitePath, 'test_school');
  try {
    const s = await session(browser, teacher!);
    const page = await openQuizCenter(s, 'new', 'custom');
    await showLive(page);
    await expect.poll(() => page.evaluate(() => (window as any).B3NigriGate.result?.reason), { timeout: 15000 }).toMatch(/^(school-off|unknown-school|check-failed)$/);
    await page.waitForTimeout(4000);
    expect(await hiddenOnes(page)).toEqual(FIVE);
    await page.screenshot({ path: path.join(SHOTS, '8-school-off-stays-hidden.png') });
    await s.ctx.close();
  } finally { await rest('PUT', invitePath, SCHOOL); }
  const o = await session(browser, owner!);
  const page = await openQuizCenter(o, 'same', 'custom');
  await expect.poll(() => hiddenOnes(page), { timeout: 12000 }).toEqual([]);
  await page.evaluate(async () => { const fb = (window as any).firebase; await fb.app('FTTRememberedTeacher').auth().signOut().catch(() => undefined); await fb.auth().signOut(); });
  await expect.poll(() => hiddenOnes(page), { timeout: 12000, message: 'hidden again after sign-out' }).toEqual(FIVE);
  await o.ctx.close();
});

// 28 Dec 2026, the owner's report: the same page when the saved sign-in is slow to come back (weak Wi-Fi). OLD is the code before the fix.
const OLD = '163100cda6152bd60498e3de24374aed3984a59f';
for (const version of ['old', 'fixed'] as const) test('9. owner, new tab, slow sign-in, ' + version + ' code', async ({ browser }) => {
  const s = await session(browser, owner!);
  try {
    if (version === 'old') for (const f of ['sync-to-nigri/nigri-school-gate.js', 'sync-to-nigri/nigri-connect.js', 'weekly-quiz/nigri-quiz-marks.js']) {
      const body = execSync('git show ' + OLD + ':' + f, { encoding: 'utf8' });
      await s.ctx.route(new RegExp('/' + f.replace(/[.]/g, '\\.') + '(\\?|$)'), r => r.fulfill({ status: 200, contentType: 'text/javascript', body }));
    }
    await s.ctx.route(/identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com/, async r => { await new Promise(x => setTimeout(x, 5000)); await r.continue().catch(() => undefined); });
    const page = await openQuizCenter(s, 'new', 'custom');
    await showLive(page);
    await page.waitForTimeout(6000);
    const first = await page.evaluate(async () => (await (window as any).B3NigriGate.ready).reason), hidden = await hiddenOnes(page);
    console.log('SLOW ' + version + ': first answer "' + first + '", hidden buttons ' + hidden.length);
    await page.screenshot({ path: path.join(SHOTS, '9-slow-sign-in-' + version + '.png') });
    expect(first).toBe('signed-out');
    expect(hidden).toEqual(version === 'old' ? FIVE : []);
  } finally { await s.ctx.close(); }
});
