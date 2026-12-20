import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Bug 18 Dec 2026 (B3 ET Shoroshim Week 12): "Send marks to Nigri" said "Could not send: Failed to fetch".
// Render could not wake the sleeping sync service; every request failed at the network ("Failed to fetch").
// This spec replays that on a staging PREVIEW with a teacher and two fictional boys in YOUR OWN temporary class:
//   node scripts/staging-test-class.mjs create --name wq-nigri-wake --student <id> --student <id> --teacher <uid>
//   FTT_WQW_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_WQW_CLASS=TEST-WQ-NIGRI-WAKE FTT_STAGING_CREDENTIALS_FILE=<file> \
//     npx playwright test -c playwright.staging.config.ts e2e-staging/quiz-nigri-wake-retry.spec.ts --workers=1
// (or on GitHub Actions: "Staging browser tests" with specs=quiz-nigri-wake-retry.spec.ts).
// Nigri is replaced by a stand-in at the network, so nothing real is ever sent.
const SITE = String(process.env.FTT_WQW_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_WQW_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WQW_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_WQW_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_WQW_SHOTS || path.join('staging-results', 'quiz-nigri-wake-retry');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60 * 1000);
test.skip(!SITE || !CLASS || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_WQW_PREVIEW, FTT_WQW_CLASS and the fictional staging credentials to run this');

// The stand-in Nigri sync service. mode 'up': answers. 'down': every request fails at the network, exactly what the
// browser saw on 18 Dec (Render's "hibernate-wake-error" has no CORS header). 'waking': down for the first few health
// checks, then up.
let mode: 'up' | 'down' | 'waking' = 'up';
let wakingHealthLeft = 0;
const arrived: { method: string; path: string; body: string }[] = [];   // requests that reached the stand-in app
let failedSyncPosts = 0;                                                 // /sync-marks attempts that failed at the network

const QROOT = 'b3Quiz/classes/' + CLASS;
const QUIZ = (title: string) => ({
  title, skillType: 'mixed', sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
  questions: [
    { q: 'First question?', choices: ['First right', 'First wrong A', 'First wrong B'], correctIndex: 0, skillType: 'general' },
    { q: 'Second question?', choices: ['Second wrong A', 'Second right', 'Second wrong B'], correctIndex: 1, skillType: 'general' },
  ],
});

const contexts: BrowserContext[] = [];
let teacher: Page; const boys: Page[] = [];
async function newPage(browser: Browser, isTeacher = false) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  if (isTeacher) {
    // Only the school gate is faked ("this teacher's school syncs to Nigri"); the real NigriAuth / NigriConnect run.
    await ctx.addInitScript(() => { (window as any).B3NigriGate = { ready: Promise.resolve({ allowed: true, reason: 'teacher' }), result: { reason: 'teacher' } }; });
    await ctx.route(/nigrisync\.onrender\.com|staging-disabled\.invalid/, async route => {
      const req = route.request(), url = new URL(req.url()), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      const isHealth = url.pathname === '/health';
      let isUp = mode === 'up';
      if (mode === 'waking' && isHealth) { if (wakingHealthLeft > 0) wakingHealthLeft -= 1; else mode = 'up'; isUp = mode === 'up'; }
      if (!isUp) { if (url.pathname === '/sync-marks' && req.method() === 'POST') failedSyncPosts += 1; return route.abort('failed'); }
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const json = (status: number, body: any) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (isHealth) return json(200, { ok: true });
      arrived.push({ method: req.method(), path: url.pathname, body: req.postData() || '' });
      if (url.pathname === '/nigri-login') return json(200, { saved: true, hint: 'her' });   // already connected (fictional login)
      if (url.pathname === '/sync-marks') { const b = JSON.parse(req.postData() || '{}'); return json(200, { status: 'success', test_id: 'FAKE-WAKE-1', results: (b.students || []).map((s: any) => s.name + ' ok') }); }
      return json(404, {});
    });
  }
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => { console.log('DIALOG:', d.message().slice(0, 300)); d.accept().catch(() => undefined); });
  page.on('pageerror', e => console.log('PAGE-JS-ERROR', String(e).slice(0, 300)));
  return page;
}
async function signInStudent(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: new RegExp('Temp Test ' + CLASS.slice(5), 'i') });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const teacherEval = <T,>(fn: (a: any) => T | Promise<T>, arg?: any) => teacher.evaluate(fn as any, arg) as Promise<T>;
async function giveQuiz(quizId: string) {
  await teacher.waitForFunction(`!!(quizzes && quizzes[${JSON.stringify(quizId)}])`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');currentQuizId=${JSON.stringify(quizId)};showSetupStep('assign')`);
  await expect(teacher.locator('#giveClassPicker .class-choice.active')).toBeVisible({ timeout: 30000 });
  await expect(teacher.locator('#giveBtn')).toBeEnabled({ timeout: 20000 });
  await expect(teacher.locator('#giveStudents label')).toHaveCount(2, { timeout: 30000 });
  await teacher.locator('#givePacing').selectOption('self');
  await teacher.locator('#giveChange').selectOption('finish');
  await teacher.locator('#giveShow').selectOption('now');
  await teacher.locator('#giveTimer').selectOption('0');
  await teacher.locator('#giveBtn').click();
  await expect(teacher.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  const link = await teacher.locator('#giveLinkBox').inputValue();
  const id = new URL(link).searchParams.get('launch') || '';
  expect(id).not.toBe('');
  return { id, link: SITE + new URL(link).pathname + '?launch=' + encodeURIComponent(id) + (new URL(link).searchParams.get('class') ? '&class=' + CLASS : '') };
}
const choice = (page: Page, text: string) => page.locator('.wq-choice', { hasText: text }).first();
async function answer(page: Page, text: string) { await choice(page, text).click(); await page.locator('#submitBtn').click(); }
const sendBtn = () => teacher.locator('#nigriMarksBtn');
const status = () => teacher.locator('#nigriMarksStatus');
const syncArrived = () => arrived.filter(r => r.path === '/sync-marks').length;

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser, true);
  for (let i = 0; i < 2; i++) boys.push(await newPage(browser));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacherEval(async ({ root, q1 }) => { await (window as any).firebase.database().ref(root + '/quizzes/wqwake1').set(q1); }, { root: QROOT, q1: QUIZ('Nigri wake-up quiz') });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  for (let i = 0; i < 2; i++) await signInStudent(boys[i], students[i]);
  const run = await giveQuiz('wqwake1');
  await teacher.evaluate(`selectedRunId=${JSON.stringify(run.id)};showTab('live');syncLive()`);
  await expect(teacher.locator('#liveGrid tbody tr')).toHaveCount(2, { timeout: 30000 });
  for (const b of boys) await b.goto(run.link, { waitUntil: 'domcontentloaded' });
  for (const b of boys) await expect(b.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await answer(boys[0], 'First right');
  await answer(boys[1], 'First wrong A');
  await expect(sendBtn()).toHaveText(/Send marks to Nigri \(2\)/, { timeout: 30000 });
  await expect(teacher.locator('.ftt-nc-link').first()).toContainText('connected ✓', { timeout: 30000 });
});
test.afterAll(async () => {
  try { await teacherEval(async ({ root }) => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => {}); }, { root: QROOT }); } catch { /* the caller also cleans up */ }
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('1. service down (like 18 Dec): the button waits, then says plainly that nothing was sent — never "Failed to fetch"', async () => {
  mode = 'down';
  await sendBtn().click();
  await expect(status()).toContainText('Waking up the Nigri sync service', { timeout: 30000 });
  await shot(teacher, 'service-down-button-says-waking-up');
  await expect(status()).toContainText('not answering', { timeout: 4 * 60 * 1000 });
  await expect(status()).toContainText('Nothing was sent to Nigri');
  await expect(status()).not.toContainText('Failed to fetch');
  expect(syncArrived()).toBe(0);                                   // no mark reached the (stand-in) service
  await expect(sendBtn()).toHaveText(/Send marks to Nigri \(2\)/);  // nothing was marked as sent; he can press again
  await shot(teacher, 'service-down-plain-message-nothing-sent');
});

test('2. service asleep but wakes after a while: one press waits for it and sends the marks once', async () => {
  mode = 'waking'; wakingHealthLeft = 4;
  const failedBefore = failedSyncPosts;
  await sendBtn().click();
  await expect(status()).toContainText('Waking up the Nigri sync service', { timeout: 30000 });
  await shot(teacher, 'service-asleep-button-waits-for-it');
  await expect(status()).toContainText('Sent 2 marks', { timeout: 4 * 60 * 1000 });
  expect(syncArrived()).toBe(1);                                    // sent exactly once, no double mark
  expect(failedSyncPosts).toBe(failedBefore);                       // it waited for the wake before sending
  const body = JSON.parse(arrived.filter(r => r.path === '/sync-marks')[0].body);
  expect(body.students.length).toBe(2);
  await shot(teacher, 'service-woke-marks-sent-once');
});
