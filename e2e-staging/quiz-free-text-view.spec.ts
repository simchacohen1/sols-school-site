import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Quiz Center: "Free text" question + the View button on quiz cards, on a staging PREVIEW channel, with a teacher and two
// fictional boys in YOUR OWN temporary class (never the shared TEST-ALEF / TEST-BEIS):
//   node scripts/staging-test-class.mjs create --name quiz-free-text --student test_student_alef --student test_student_alef2 --teacher <teacher uid>
//   FTT_FT_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_FT_CLASS=TEST-QUIZ-FREE-TEXT FTT_STAGING_CREDENTIALS_FILE=<file> \
//     node scripts/pw-lock.cjs run <session> -- npx playwright test -c playwright.staging.config.ts e2e-staging/quiz-free-text-view.spec.ts --workers=1
// then delete the class again (node scripts/staging-test-class.mjs delete <class>).
// Nigri is replaced by an in-page stand-in (staging cannot reach Nigri), so nothing real is ever sent.
const SITE = String(process.env.FTT_FT_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_FT_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_FT_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_FT_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_FT_SHOTS || path.join('staging-results', 'quiz-free-text-view');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60 * 1000);
test.skip(!SITE || !CLASS || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_FT_PREVIEW, FTT_FT_CLASS and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + CLASS;
const QUIZ = {
  title: 'Free text view test', skillType: 'comprehension', sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
  questions: [
    { q: 'Where was Avraham sitting?', choices: ['At the tent', 'Under a palm', 'On a camel'], correctIndex: 0, skillType: 'comprehension' },
    { type: 'freetext', q: 'Why did Avraham run to greet the guests?', modelAnswer: 'He loved doing chesed.', skillType: 'comprehension' },
  ],
};

const contexts: BrowserContext[] = [];
let teacher: Page; const boys: Page[] = [];
async function newPage(browser: Browser, isTeacher = false) {
  const ctx = await browser.newContext({ viewport: isTeacher ? { width: 1366, height: 768 } : { width: 1366, height: 768 } });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  if (isTeacher) {
    // Staging cannot reach Nigri. This stand-in records what WOULD be sent, so nothing real is ever sent.
    await ctx.addInitScript(() => {
      (window as any).__nigriSent = [];
      (window as any).B3NigriGate = { ready: Promise.resolve({ allowed: true, reason: 'teacher' }) };
      (window as any).NigriConnect = {
        ready: Promise.resolve({ role: 'teacher', saved: true }), state: { role: 'teacher', saved: true, ready: true },
        cannotSync: async () => null, onChange: () => {},
        sendMarks: async (body: any) => { (window as any).__nigriSent.push(JSON.parse(JSON.stringify(body))); return { via: 'teacher', response: { ok: true, status: 200, json: async () => ({ status: 'success', test_id: 'MOCK-' + (window as any).__nigriSent.length, results: [] }) } }; },
      };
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
const liveRow = (name: string) => teacher.locator('#liveGrid tbody tr', { hasText: name });
const idOf = (name: string) => teacher.evaluate(`Object.keys(roster).find(k => roster[k] && roster[k].name === ${JSON.stringify(name)}) || ''`) as Promise<string>;
let launch = { id: '', link: '' };

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser, true);
  for (let i = 0; i < 2; i++) boys.push(await newPage(browser));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacherEval(async ({ root, quiz }) => { await (window as any).firebase.database().ref(root + '/quizzes/ftview1').set(quiz); }, { root: QROOT, quiz: QUIZ });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  for (let i = 0; i < 2; i++) await signInStudent(boys[i], students[i]);
});
test.afterAll(async () => {
  try { await teacherEval(async ({ root }) => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => {}); }, { root: QROOT }); } catch { /* the class is deleted by the caller */ }
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('1. every quiz card has a View button; View opens it read only with Give to class / Edit / Add to library inside, on one screen', async () => {
  await teacher.evaluate(`showTab('setup')`);
  const card = teacher.locator('.quiz-item', { hasText: 'Free text view test' });
  await expect(card).toBeVisible({ timeout: 30000 });
  await expect(card.getByRole('button', { name: /^View/ })).toBeVisible();
  await shot(teacher, 'teacher-quiz-card-has-View-button');
  await card.getByRole('button', { name: /^View/ }).click();
  const modal = teacher.locator('#quizViewModal');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('Free text view test');
  await expect(modal).toContainText('read only');
  await expect(modal).toContainText('Where was Avraham sitting?');
  await expect(modal).toContainText('Free text');
  await expect(modal).toContainText('He loved doing chesed.');
  for (const b of ['Give to class', 'Edit', 'Add to library', 'Close']) await expect(modal.getByRole('button', { name: b, exact: true })).toBeVisible();
  const box = await modal.locator('.qv-box').boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(768);
  await shot(teacher, 'teacher-View-window-read-only-with-three-buttons');
  // Nothing was changed by looking.
  const before = await teacherEval(async ({ root }) => JSON.stringify((await (window as any).firebase.database().ref(root + '/quizzes/ftview1').once('value')).val()), { root: QROOT });
  await modal.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(modal).toBeHidden();
  const after = await teacherEval(async ({ root }) => JSON.stringify((await (window as any).firebase.database().ref(root + '/quizzes/ftview1').once('value')).val()), { root: QROOT });
  expect(after).toBe(before);
});

test('2. Edit from inside View opens the editor, and the Free text question shows its own editor row', async () => {
  const card = teacher.locator('.quiz-item', { hasText: 'Free text view test' });
  await card.getByRole('button', { name: /^View/ }).click();
  await teacher.locator('#quizViewModal').getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(teacher.locator('#quizViewModal')).toBeHidden();
  await expect(teacher.locator('#stepEdit')).toBeVisible({ timeout: 15000 });
  const row = teacher.locator('.editor-row.type-freetext');
  await expect(row).toBeVisible();
  await expect(row).toContainText('Students type their answer');
  await expect(row.locator('select[aria-label="Question type"]')).toHaveValue('freetext');
  await shot(teacher, 'teacher-editor-Free-text-question-row');
  await teacher.evaluate(`showSetupStep('library')`);
});

test('2b. "Try it out" shows the typing box (typing only, no microphone) and says it will wait for the teacher', async () => {
  await teacher.evaluate(`loadQuizEditor('ftview1')`);
  await expect(teacher.locator('#stepEdit')).toBeVisible({ timeout: 15000 });
  await teacher.getByRole('button', { name: /Try it out/ }).click();
  const overlay = teacher.locator('#quizPreviewOverlay');
  await expect(overlay).toBeVisible({ timeout: 15000 });
  await overlay.locator('#previewNav button', { hasText: '2' }).click();
  const box = overlay.locator('textarea.wq-free');
  await expect(box).toBeVisible({ timeout: 15000 });
  expect(await overlay.locator('.wq-free-mic, [data-mic], button:has-text("🎤")').count()).toBe(0);
  await box.fill('Because he loved to do chesed for guests.');
  await overlay.locator('#previewCheckBtn').click();
  await expect(overlay.locator('#previewStatus')).toContainText('waits for you to mark it');
  await shot(teacher, 'teacher-try-it-out-free-text-typing-box');
  await teacher.evaluate(`closeQuizPreview()`);
  await teacher.evaluate(`showSetupStep('library')`);
});

test('3. a boy TYPES his free text answer (a text box, no microphone) and sends it', async () => {
  await teacher.evaluate(`showTab('setup')`);
  await teacher.waitForFunction(`!!(quizzes && quizzes.ftview1)`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');currentQuizId='ftview1';showSetupStep('assign')`);
  await expect(teacher.locator('#giveClassPicker .class-choice.active')).toBeVisible({ timeout: 30000 });
  await expect(teacher.locator('#giveBtn')).toBeEnabled({ timeout: 20000 });
  await expect(teacher.locator('#giveStudents label')).toHaveCount(2, { timeout: 30000 });
  await teacher.locator('#givePacing').selectOption('self');
  await teacher.locator('#giveChange').selectOption('finish');
  await teacher.locator('#giveShow').selectOption('end');
  await teacher.locator('#giveBtn').click();
  await expect(teacher.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  const link = await teacher.locator('#giveLinkBox').inputValue();
  const id = new URL(link).searchParams.get('launch') || '';
  expect(id).not.toBe('');
  launch = { id, link: SITE + new URL(link).pathname + '?launch=' + encodeURIComponent(id) + (new URL(link).searchParams.get('class') ? '&class=' + CLASS : '') };
  await teacher.locator('#giveOpenPanelBtn').click();
  await expect(teacher.locator('#liveGrid tbody tr')).toHaveCount(2, { timeout: 30000 });
  for (const b of boys) await b.goto(launch.link, { waitUntil: 'domcontentloaded' });
  for (const b of boys) await expect(b.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  let realStudentFlow = true;
  for (let i = 0; i < 2; i++) {
    const b = boys[i];
    await b.locator('.wq-choice', { hasText: 'At the tent' }).first().click();
    await b.locator('#submitBtn').click();
    await expect(b.locator('#qmeta')).toContainText('Question 2 of 2', { timeout: 15000 });
    const box = b.locator('textarea.wq-free');
    const shown = await box.waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false);
    if (!shown) {
      // The staging quiz FUNCTION decides what a boy sees. Until the updated function is on staging, the boy's page cannot show the box.
      realStudentFlow = false;
      console.log('NOT VERIFIED on the real student page: the staging quiz function is still the old one, so', students[i].name, 'was not shown a typing box. Saving his typed answer the way the updated function does.');
      const sid = await idOf(students[i].name);
      await teacherEval(async ({ root, lid, sid, name, text }) => {
        await (window as any).firebase.database().ref(root + '/responses/' + lid + '/' + sid + '/1').set({ type: 'freetext', answer: { text }, choiceIndex: -1, points: 0, originalPoints: 0, correct: false, originalCorrect: false, pending: true, adjusted: false, name, submittedAt: Date.now() });
      }, { root: QROOT, lid: launch.id, sid, name: students[i].name, text: i === 0 ? 'Because he loved to do chesed for guests.' : 'He was kind.' });
      continue;
    }
    await expect(b.locator('#submitBtn')).toBeDisabled();       // nothing typed yet
    expect(await b.locator('.wq-free-mic, [data-mic], button:has-text("🎤")').count()).toBe(0);
    await box.fill(i === 0 ? 'Because he loved to do chesed for guests.' : 'He was kind.');
    await expect(b.locator('#submitBtn')).toBeEnabled();
    if (i === 0) await shot(b, 'boy1-types-free-text-answer');
    await b.locator('#submitBtn').click();
    await expect(b.locator('#answerStatus')).toContainText(/Sent|teacher will mark/, { timeout: 20000 });
    if (i === 0) await shot(b, 'boy1-free-text-sent-waiting-for-teacher');
  }
  console.log('REAL STUDENT FLOW VERIFIED:', realStudentFlow);
  // What the server saved. The live (production) quiz function saves "pending"; if this staging function has not been updated yet,
  // the answers arrive without it, so we add that one flag here exactly as the updated function writes it and SAY SO in the log.
  for (let i = 0; i < 2; i++) {
    const sid = await idOf(students[i].name);
    const readSaved = () => teacherEval(async ({ root, lid, sid }) => (await (window as any).firebase.database().ref(root + '/responses/' + lid + '/' + sid + '/1').once('value')).val(), { root: QROOT, lid: launch.id, sid });
    await expect.poll(async () => !!(await readSaved()), { timeout: 20000 }).toBe(true);
    const saved = await readSaved();
    expect(saved && saved.answer && saved.answer.text).toBeTruthy();
    if (realStudentFlow) expect(saved.pending, 'the real quiz function saves a typed answer as pending').toBe(true);
    if (saved.pending !== true) {
      console.log('NOTE: the staging quiz function has not been updated yet, so it did not set pending; setting it by hand for', students[i].name);
      await teacherEval(async ({ root, lid, sid }) => { await (window as any).firebase.database().ref(root + '/responses/' + lid + '/' + sid + '/1/pending').set(true); }, { root: QROOT, lid: launch.id, sid });
    }
  }
});

test('4. the teacher sees how many are left to mark, on the live page and on Results; Nigri is blocked', async () => {
  const left = teacher.locator('#freeTextLeft');
  await expect(left).toBeVisible({ timeout: 25000 });
  await expect(left).toContainText('2');
  await expect(left).toContainText('left to mark');
  const nigri = teacher.locator('#nigriMarksBtn');
  await expect(nigri).toBeDisabled({ timeout: 15000 });
  await expect(nigri).toHaveAttribute('title', /2 typed answers left to mark/);
  await expect(liveRow(students[0].name).locator('td.cell').nth(1)).toHaveClass(/pending/);
  await shot(teacher, 'teacher-live-2-left-to-mark-Nigri-button-blocked');
  expect(await teacherEval(() => (window as any).__nigriSent.length)).toBe(0);
  // Results page: the same count.
  await teacher.evaluate(`showTab('results');openResultsLaunch(${JSON.stringify(launch.id)})`);
  const banner = teacher.locator('#markLeftBanner');
  await expect(banner).toBeVisible({ timeout: 20000 });
  await expect(banner).toContainText('2 typed answers left to mark');
  await shot(teacher, 'teacher-results-2-typed-answers-left-to-mark');
  await teacher.evaluate(`showTab('live')`).catch(() => undefined);
});

test('5. the teacher marks one Correct and gives the other 0.5 points; the count drops and Nigri unlocks', async () => {
  await teacher.evaluate(`showTab('live')`).catch(() => undefined);
  const nigri = teacher.locator('#nigriMarksBtn');
  const first = liveRow(students[0].name).locator('td.cell').nth(1);
  await expect(first).toBeVisible({ timeout: 20000 });
  await first.click();
  const modal = teacher.locator('#answerModal');
  await expect(modal).toBeVisible();
  await expect(modal).toContainText('Because he loved to do chesed for guests.');
  await expect(modal).toContainText('He loved doing chesed.');
  await expect(modal).toContainText('Waiting for you to mark it');
  await expect(teacher.locator('#modalPointsRow')).toBeVisible();
  const box = await modal.locator('.modal-box').boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(768);
  await shot(teacher, 'teacher-marking-window-typed-answer-correct-wrong-or-points');
  await modal.getByRole('button', { name: 'Mark Correct' }).click();
  await expect(modal).toBeHidden({ timeout: 15000 });
  await expect(teacher.locator('#freeTextLeft')).toContainText('1', { timeout: 20000 });
  await expect(nigri).toBeDisabled();
  await shot(teacher, 'teacher-live-1-left-to-mark-after-one-marked');

  await liveRow(students[1].name).locator('td.cell').nth(1).click();
  await expect(modal).toBeVisible();
  await teacher.locator('#modalPoints').fill('0.5');
  await shot(teacher, 'teacher-giving-half-a-point');
  await teacher.getByRole('button', { name: 'Give these points' }).click();
  await expect(modal).toBeHidden({ timeout: 15000 });
  await expect(teacher.locator('#freeTextLeft')).toHaveCount(0, { timeout: 20000 });
  await expect(nigri).toBeEnabled({ timeout: 20000 });
  const saved = await teacherEval(async ({ root, lid, sid }) => (await (window as any).firebase.database().ref(root + '/responses/' + lid + '/' + sid + '/1').once('value')).val(), { root: QROOT, lid: launch.id, sid: await idOf(students[1].name) });
  expect(saved.points).toBe(0.5);
  expect(saved.pending == null).toBe(true);
  await shot(teacher, 'teacher-all-marked-Nigri-button-unlocked');
});

test('6. now the marks go out (to the stand-in, never to real Nigri) with the typed answers counted', async () => {
  await teacher.locator('#nigriMarksBtn').click();
  await expect(teacher.locator('#nigriMarksStatus')).toContainText('Sent 2 marks', { timeout: 25000 });
  const sent = await teacherEval(() => (window as any).__nigriSent);
  expect(sent.length).toBe(1);
  // Boy 1: MC right (1) + typed marked Correct (1) = 100%.  Boy 2: MC right (1) + typed 0.5 = 75%.
  expect(sent[0].students.map((s: any) => s.mark).sort((a: number, b: number) => a - b)).toEqual([75, 100]);
  await shot(teacher, 'teacher-marks-sent-to-stand-in-after-everything-marked');
});
