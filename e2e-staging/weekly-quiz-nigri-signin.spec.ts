import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Weekly Quiz improvements on a staging PREVIEW channel, with a teacher and two fictional boys in YOUR OWN temporary class:
//   node scripts/staging-test-class.mjs create --name wq-nigri-signin --student <id> --student <id> --teacher <uid>
//   FTT_WQ_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_WQ_CLASS=TEST-WQ-NIGRI-SIGNIN FTT_STAGING_CREDENTIALS_FILE=<file> \
//     npx playwright test -c playwright.staging.config.ts e2e-staging/weekly-quiz-nigri-signin.spec.ts --workers=1
// then delete the class again. Nigri is replaced by an in-page stand-in (staging cannot reach Nigri), so nothing real is ever sent.
const SITE = String(process.env.FTT_WQ_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_WQ_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WQ_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_WQ_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_WQ_SHOTS || path.join('staging-results', 'weekly-quiz-nigri-signin');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const nigriLog: { method: string; path: string; hasBearer: boolean; hasKey: boolean; body: string }[] = [];
let savedLogin = '';
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(12 * 60 * 1000);
test.skip(!SITE || !CLASS || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_WQ_PREVIEW, FTT_WQ_CLASS and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + CLASS;
const QUIZ = (title: string, skillType = 'mixed') => ({
  title, skillType, sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
  questions: [
    { q: 'First question?', choices: ['First right', 'First wrong A', 'First wrong B'], correctIndex: 0, skillType: 'general' },
    { q: 'Second question?', choices: ['Second wrong A', 'Second right', 'Second wrong B'], correctIndex: 1, skillType: 'general' },
    { q: 'Third question?', choices: ['Third wrong A', 'Third wrong B', 'Third right'], correctIndex: 2, skillType: 'general' },
  ],
});

const contexts: BrowserContext[] = [];
let teacher: Page; const boys: Page[] = [];
let pageCount = 0;
async function newPage(browser: Browser, nigriStandIn = false) {
  const label = nigriStandIn ? 'teacher' : 'boy' + (++pageCount);
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 900 } });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  if (nigriStandIn) {
    // Only the school gate is faked ("this teacher's school syncs to Nigri"). The real NigriConnect and its sign-in dialog run.
    await ctx.addInitScript(() => { (window as any).B3NigriGate = { ready: Promise.resolve({ allowed: true, reason: 'teacher' }), result: { reason: 'teacher' } }; });
    // The Nigri sync service is faked at the network: it remembers the saved login in memory and records what it is sent.
    await ctx.route(/nigrisync\.onrender\.com|staging-disabled\.invalid/,async route => {
      const req = route.request(), url = new URL(req.url()), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const json = (status: number, body: any) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (url.pathname === '/health') return json(200, { ok: true });
      const auth = req.headers()['authorization'] || '';
      nigriLog.push({ method: req.method(), path: url.pathname, hasBearer: /^Bearer .{20,}/.test(auth), hasKey: !!req.headers()['x-sync-key'], body: req.postData() || '' });
      if (url.pathname === '/nigri-login') {
        if (req.method() === 'GET') return json(200, savedLogin ? { saved: true, hint: savedLogin.slice(-3) } : { saved: false });
        if (req.method() === 'PUT') { const b = JSON.parse(req.postData() || '{}'); savedLogin = String(b.username || ''); return json(200, { saved: true, hint: savedLogin.slice(-3) }); }
        if (req.method() === 'DELETE') { savedLogin = ''; return json(200, { saved: false }); }
      }
      if (url.pathname === '/sync-marks') { const b = JSON.parse(req.postData() || '{}'); return json(200, { status: 'success', test_id: 'FAKE-1', results: (b.students || []).map((s: any) => s.name + ' ok') }); }
      return json(404, {});
    });
  }
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => { console.log('DIALOG:', d.message().slice(0, 300)); d.accept().catch(() => undefined); });
  page.on('response', async r => {
    if (!/weeklyquizstudent/i.test(r.url()) || r.status() < 400) return;
    try { console.log('REFUSED', label, r.status(), (r.request().postData() || '').slice(0, 160), (await r.text()).slice(0, 120), 'at', new Date().toISOString().slice(11, 23)); } catch { /* page closing */ }
  });
  page.on('crash', () => console.log('PAGE-CRASH', label));
  page.on('pageerror', e => console.log('PAGE-JS-ERROR', label, String(e).slice(0, 300)));
  page.on('close', () => console.log('PAGE-CLOSED', label));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Class Pointer/.test(m.text())) console.log('PAGE-ERROR:', m.text().slice(0, 250)); });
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
// Give a quiz through the teacher page: pick the quiz, choose the settings in the form, press "Give quiz".
async function giveQuiz(quizId: string, s: { pacing: string; change: string; show: string; timer: number }) {
  // currentQuizId is a page-level `let`, so it is set from the page's own scope (a string is evaluated there).
  await teacher.waitForFunction(`!!(quizzes && quizzes[${JSON.stringify(quizId)}])`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');currentQuizId=${JSON.stringify(quizId)};showSetupStep('assign')`);
  await expect(teacher.locator('#giveClassPicker .class-choice.active')).toBeVisible({ timeout: 30000 });   // the class list loads first
  await expect(teacher.locator('#giveBtn')).toBeEnabled({ timeout: 20000 });
  await expect(teacher.locator('#giveStudents label')).toHaveCount(2, { timeout: 30000 });
  await teacher.locator('#givePacing').selectOption(s.pacing);
  await teacher.locator('#giveChange').selectOption(s.change);
  await teacher.locator('#giveShow').selectOption(s.show);
  await teacher.locator('#giveTimer').selectOption(String(s.timer));
  await shot(teacher, 'teacher-give-quiz-settings-' + s.pacing);
  await teacher.locator('#giveBtn').click();
  await expect(teacher.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  const link = await teacher.locator('#giveLinkBox').inputValue();
  const id = new URL(link).searchParams.get('launch') || '';
  expect(id).not.toBe('');
  return { id, link: SITE + new URL(link).pathname + '?launch=' + encodeURIComponent(id) + (new URL(link).searchParams.get('class') ? '&class=' + CLASS : '') };
}
const choice = (page: Page, text: string) => page.locator('.wq-choice', { hasText: text }).first();
async function answer(page: Page, text: string) { await choice(page, text).click(); await page.locator('#submitBtn').click(); }
const status = (page: Page) => page.locator('#answerStatus');
const liveRow = (name: string) => teacher.locator('#liveGrid tbody tr', { hasText: name });

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser, true);
  for (let i = 0; i < 2; i++) boys.push(await newPage(browser));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacherEval(async ({ root, q1, q2, q3 }) => {
    const db = (window as any).firebase.database();
    await db.ref(root + '/quizzes/wqtest1').set(q1); await db.ref(root + '/quizzes/wqtest2').set(q2); await db.ref(root + '/quizzes/wqtest3').set(q3);
  }, { root: QROOT, q1: QUIZ('Nigri sign-in quiz one'), q2: QUIZ('Nigri sign-in quiz two'), q3: QUIZ('Nigri any-subject quiz', 'general') });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  for (let i = 0; i < 2; i++) await signInStudent(boys[i], students[i]);
});
test.afterAll(async () => {
  // Remove what this run wrote (the temporary class itself is deleted by the caller with scripts/staging-test-class.mjs).
  try { await teacherEval(async ({ root }) => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => {}); }, { root: QROOT }); } catch { /* the caller also cleans up */ }
  for (const c of contexts) await c.close().catch(() => undefined);
});


const sendBtn = () => teacher.locator('#nigriMarksBtn');
const dialog = () => teacher.locator('#fttNigriDialog');
let run: { id: string; link: string };

test('1. no separate Nigri box on the page; a small "not connected" link instead', async () => {
  run = await giveQuiz('wqtest1', { pacing: 'self', change: 'finish', show: 'now', timer: 0 });
  await teacher.evaluate(`selectedRunId=${JSON.stringify(run.id)};showTab('live');syncLive()`);
  await expect(teacher.locator('#liveGrid tbody tr')).toHaveCount(2, { timeout: 30000 });
  for (const b of boys) await b.goto(run.link, { waitUntil: 'domcontentloaded' });
  for (const b of boys) await expect(b.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await answer(boys[0], 'First right');
  await answer(boys[1], 'First wrong A');
  // "so far" shows for every boy until the quiz ends, answered or not: wait until BOTH answers reached the teacher, or Send counts one boy.
  await expect(teacher.locator('#liveSummary')).toContainText(/Answers submitted\s*2/, { timeout: 30000 });
  await expect(teacher.locator('#liveGrid td.live-mark').first()).toContainText('so far', { timeout: 20000 });
  await expect(teacher.locator('.ftt-nc')).toHaveCount(0);                       // the big box is gone
  const link = teacher.locator('.ftt-nc-link').first();
  await expect(link).toContainText('Nigri account: not connected', { timeout: 30000 });
  await expect(sendBtn()).toBeEnabled({ timeout: 20000 });
  await shot(teacher, 'teacher-no-big-box-small-not-connected-link');
});

test('2. Cancel in the sign-in box sends nothing', async () => {
  await sendBtn().click();
  await expect(dialog()).toBeVisible({ timeout: 15000 });
  await expect(dialog().locator('#fttNigriUser')).toBeFocused();
  await shot(teacher, 'teacher-send-opens-small-nigri-sign-in-box');
  await dialog().getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog()).toHaveCount(0);
  await expect(teacher.locator('#nigriMarksStatus')).toContainText('cancelled', { timeout: 10000 });
  expect(nigriLog.filter(r => r.path === '/sync-marks').length).toBe(0);
  expect(nigriLog.filter(r => r.method === 'PUT').length).toBe(0);
  await shot(teacher, 'teacher-cancel-nothing-sent');
});

test('3. Sign in, it is saved, then the marks are sent with his own login (no shared key)', async () => {
  await sendBtn().click();
  await expect(dialog()).toBeVisible();
  await dialog().getByRole('button', { name: 'Sign in and continue' }).click();     // empty fields
  await expect(dialog()).toContainText('Enter your Nigri username and password');
  await dialog().locator('#fttNigriUser').fill('fictional.teacher');
  await dialog().locator('#fttNigriPass').fill('fictional-pass-123');
  await dialog().getByRole('button', { name: 'Sign in and continue' }).click();
  await expect(dialog()).toHaveCount(0, { timeout: 20000 });
  await expect(teacher.locator('#nigriMarksStatus')).toContainText('Sent 2 marks', { timeout: 30000 });
  const put = nigriLog.filter(r => r.method === 'PUT' && r.path === '/nigri-login');
  expect(put.length).toBe(1);
  expect(put[0].hasBearer).toBe(true);
  expect(JSON.parse(put[0].body)).toEqual({ username: 'fictional.teacher', password: 'fictional-pass-123' });
  const sync = nigriLog.filter(r => r.path === '/sync-marks');
  expect(sync.length).toBe(1);
  expect(sync[0].hasBearer).toBe(true); expect(sync[0].hasKey).toBe(false);
  expect(nigriLog.indexOf(put[0])).toBeLessThan(nigriLog.indexOf(sync[0]));
  // The password is never kept on the page.
  const leaked = await teacher.evaluate(() => document.documentElement.innerHTML.includes('fictional-pass-123') || Array.from(document.querySelectorAll('input')).some(i => (i as HTMLInputElement).value.includes('fictional-pass-123')));
  expect(leaked).toBe(false);
  await expect(teacher.locator('.ftt-nc-link').first()).toContainText('Nigri account: connected ✓', { timeout: 10000 });
  await shot(teacher, 'teacher-signed-in-marks-sent-link-says-connected');
});

test('4. Once connected, Send does not ask again; "change" opens the box with Disconnect', async () => {
  const before = nigriLog.length;
  await boys[0].locator('#qmeta').waitFor();
  await answer(boys[0], 'Second right');
  await expect(teacher.locator('#liveGrid td.live-mark').first()).toContainText('(67%)', { timeout: 20000 });
  await teacher.locator('.ftt-nc-link a').first().click();
  await expect(dialog()).toBeVisible();
  await expect(dialog()).toContainText('Change your Nigri login');
  await expect(dialog().getByRole('button', { name: 'Disconnect' })).toBeVisible();
  await shot(teacher, 'teacher-change-link-opens-box-with-disconnect');
  await dialog().getByRole('button', { name: 'Cancel' }).click();
  expect(nigriLog.slice(before).filter(r => r.method === 'PUT').length).toBe(0);
  await sendBtn().click();
  await expect(dialog()).toHaveCount(0);                                              // no new sign-in box
});

test('5. Disconnect puts the link back to "not connected"; its sign-in box opens again', async () => {
  await teacher.locator('.ftt-nc-link a').first().click();
  await dialog().getByRole('button', { name: 'Disconnect' }).click();
  await expect(teacher.locator('.ftt-nc-link').first()).toContainText('not connected', { timeout: 15000 });
  await teacher.locator('.ftt-nc-link a').first().click();
  await expect(dialog()).toContainText('Sign in to Nigri');
  await shot(teacher, 'teacher-after-disconnect-link-offers-sign-in');
  await dialog().getByRole('button', { name: 'Cancel' }).click();
});

test('6. A quiz set to "Any subject" asks which Nigri subject; Cancel sends nothing; the chosen subject is what Nigri gets', async () => {
  const before = nigriLog.filter(r => r.path === '/sync-marks').length;
  const any = await giveQuiz('wqtest3', { pacing: 'self', change: 'finish', show: 'now', timer: 0 });
  await teacher.evaluate(`selectedRunId=${JSON.stringify(any.id)};showTab('live');syncLive()`);
  await expect(teacher.locator('#liveGrid tbody tr')).toHaveCount(2, { timeout: 30000 });
  await boys[0].goto(any.link, { waitUntil: 'domcontentloaded' });
  await expect(boys[0].locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await answer(boys[0], 'First right');
  await expect(sendBtn()).toHaveText(/Send marks to Nigri \(1\)/, { timeout: 30000 });   // the button counts the boy only once his answer has reached the teacher
  const picker = () => teacher.locator('#fttNigriTopicDialog');
  // Cancel: nothing is sent and he is told so.
  await sendBtn().click();
  await expect(picker()).toBeVisible({ timeout: 15000 });
  await expect(picker()).toContainText('Any subject');
  await expect(picker().locator('option')).toHaveCount(10);                       // "Choose a subject…" + the 9 Nigri subjects
  await shot(teacher, 'teacher-any-subject-quiz-asks-which-nigri-subject');
  await picker().getByRole('button', { name: 'Use this subject' }).click();      // nothing chosen yet
  await expect(picker()).toContainText('Choose a subject first');
  await picker().getByRole('button', { name: 'Cancel' }).click();
  await expect(picker()).toHaveCount(0);
  await expect(teacher.locator('#nigriMarksStatus')).toContainText('No Nigri subject chosen. Nothing was sent.');
  expect(nigriLog.filter(r => r.path === '/sync-marks').length).toBe(before);
  // Choose a subject: then (not connected after test 5) the sign-in box, then the mark goes with that subject.
  await sendBtn().click();
  await expect(picker()).toBeVisible({ timeout: 15000 });
  await picker().locator('#fttNigriTopicSelect').selectOption('Chumash');
  await picker().getByRole('button', { name: 'Use this subject' }).click();
  await expect(dialog()).toBeVisible({ timeout: 15000 });
  await dialog().locator('#fttNigriUser').fill('fictional.teacher');
  await dialog().locator('#fttNigriPass').fill('fictional-pass-123');
  await dialog().getByRole('button', { name: 'Sign in and continue' }).click();
  await expect(teacher.locator('#nigriMarksStatus')).toContainText('Sent 1 mark', { timeout: 30000 });
  const sent = nigriLog.filter(r => r.path === '/sync-marks');
  expect(sent.length).toBe(before + 1);
  const body = JSON.parse(sent[sent.length - 1].body);
  expect(body.topic).toBe('Chumash');
  expect(body.test_name).toBe('Nigri any-subject quiz');
  await shot(teacher, 'teacher-any-subject-quiz-sent-with-chosen-subject');
});
