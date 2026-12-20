import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// 18 Dec 2026: "Send marks to Nigri" is the one way to send and always attaches each boy's PDF report (the real jsPDF
// builder runs in the browser); a mark sent earlier without PDFs gets "Add missing PDFs to Nigri mark #…", which checks
// first (dry run) and then adds them to the SAME mark. Teacher + two fictional boys in YOUR OWN temporary class:
//   node scripts/staging-test-class.mjs create --name wq-nigri-pdfs --student <id> --student <id> --teacher <uid>
//   FTT_WQP_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_WQP_CLASS=TEST-WQ-NIGRI-PDFS FTT_STAGING_CREDENTIALS_FILE=<file> \
//     npx playwright test -c playwright.staging.config.ts e2e-staging/quiz-nigri-pdfs.spec.ts --workers=1
// (or on GitHub Actions: "Staging browser tests" with specs=quiz-nigri-pdfs.spec.ts).
// Nigri is replaced by a stand-in at the network, so nothing real is ever sent.
const SITE = String(process.env.FTT_WQP_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_WQP_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WQP_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_WQP_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_WQP_SHOTS || path.join('staging-results', 'quiz-nigri-pdfs');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60 * 1000);
test.skip(!SITE || !CLASS || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_WQP_PREVIEW, FTT_WQP_CLASS and the fictional staging credentials to run this');

const FAKE_MARK = '99001';
const arrived: { method: string; path: string; body: any }[] = [];   // what reached the stand-in Nigri service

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
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const json = (status: number, body: any) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (url.pathname === '/health') return json(200, { ok: true });
      const b = req.postData() ? JSON.parse(req.postData() || '{}') : {};
      arrived.push({ method: req.method(), path: url.pathname, body: b });
      if (url.pathname === '/nigri-login') return json(200, { saved: true, hint: 'her' });
      if (url.pathname === '/sync-marks') return json(200, { status: 'success', test_id: FAKE_MARK, results: (b.students || []).map((s: any) => s.name + ' ok') });
      if (url.pathname === '/attach-reports') {
        if (String(b.test_id) !== FAKE_MARK) return json(409, { status: 'error', detail: 'Wrong mark. Nothing was changed.' });
        return json(200, { status: 'success', test_id: FAKE_MARK, dry_run: !!b.dry_run, saved: !b.dry_run, attached: (b.students || []).map((s: any) => s.name), skipped: [] });
      }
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
const posts = (p: string) => arrived.filter(r => r.path === p);

let run: { id: string; link: string };
test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser, true);
  for (let i = 0; i < 2; i++) boys.push(await newPage(browser));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacherEval(async ({ root, q1 }) => { await (window as any).firebase.database().ref(root + '/quizzes/wqpdf1').set(q1); }, { root: QROOT, q1: QUIZ('Nigri PDF quiz') });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  for (let i = 0; i < 2; i++) await signInStudent(boys[i], students[i]);
  run = await giveQuiz('wqpdf1');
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

const pdfFix = () => teacher.locator('#resultsNigriPdfFix');
const resultsStatus = () => teacher.locator('#resultsNigriStatus');
const isPdf = (b64: string) => Buffer.from(b64 || '', 'base64').subarray(0, 4).toString() === '%PDF';

test('1. Send marks to Nigri attaches a real PDF report for each boy', async () => {
  await sendBtn().click();
  await expect(status()).toContainText('Sent 2 marks', { timeout: 3 * 60 * 1000 });
  await expect(status()).toContainText('PDF report is attached');
  const sent = posts('/sync-marks');
  expect(sent.length).toBe(1);
  expect(sent[0].body.students.length).toBe(2);
  for (const s of sent[0].body.students) {
    expect(isPdf(s.report_base64)).toBe(true);
    expect(s.report_filename).toBe(s.name.replace(/[^A-Za-z0-9 _-]/g, '') + ' - Nigri PDF quiz.pdf');
  }
  fs.writeFileSync(path.join(SHOTS, 'sent-report-' + sent[0].body.students[0].name.replace(/[^A-Za-z0-9]+/g, '-') + '.pdf'), Buffer.from(sent[0].body.students[0].report_base64, 'base64'));
  await expect(teacher.locator('#nigriMarksPdfFix')).toHaveCount(0);   // the live bar keeps one row of buttons
  await shot(teacher, 'marks-sent-with-a-pdf-for-each-boy');
});

test('2. A mark sent without PDFs (like #13717): "Add missing PDFs" checks first, then adds them to the same mark', async () => {
  // Make the record look like the 18 Dec send: marks in Nigri, no PDFs.
  await teacherEval(async ({ root, id }) => {
    const db = (window as any).firebase.database(), snap = await db.ref(root + '/launches/' + id + '/nigriMarks').once('value'), up: any = {};
    Object.keys(snap.val() || {}).forEach(k => { up[k + '/pdf'] = null; });
    await db.ref(root + '/launches/' + id + '/nigriMarks').update(up);
  }, { root: QROOT, id: run.id });
  await teacher.evaluate(`showTab('results');openResultsLaunch(${JSON.stringify(run.id)})`);   // a sent quiz is fixed from Results
  await expect.poll(async () => { await teacher.evaluate(() => (window as any).refreshNigriMarksButton && (window as any).refreshNigriMarksButton()); return pdfFix().textContent(); }, { timeout: 30000 })
    .toBe('Add missing PDFs to Nigri mark #' + FAKE_MARK + ' (2)');
  await shot(teacher, 'mark-without-pdfs-offers-add-missing-pdfs');
  const marksBefore = posts('/sync-marks').length;
  await pdfFix().click();
  await expect(resultsStatus()).toContainText('Added 2 PDF reports to Nigri mark #' + FAKE_MARK, { timeout: 3 * 60 * 1000 });
  const att = posts('/attach-reports');
  expect(att.map(a => a.body.dry_run)).toEqual([true, false]);            // the check first, then the save
  for (const a of att) {
    expect(a.body.test_id).toBe(FAKE_MARK);
    expect(a.body.test_name).toBe('Nigri PDF quiz');
    for (const s of a.body.students) { expect(isPdf(s.report_base64)).toBe(true); expect(s.mark).toBeUndefined(); }
  }
  expect(posts('/sync-marks').length).toBe(marksBefore);                  // never a second mark
  await expect.poll(async () => { await teacher.evaluate(() => (window as any).refreshNigriMarksButton()); return pdfFix().isHidden(); }, { timeout: 20000 }).toBe(true);
  await shot(teacher, 'missing-pdfs-added-to-the-same-mark');
});
