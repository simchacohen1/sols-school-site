import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// B4 ET 1+2 Afternoon: Weekly Quiz "Send marks to Nigri" splits the marks per boy into B4 ET 1 and B4 ET 2.
// Runs on a staging PREVIEW channel with a teacher and three fictional boys in YOUR OWN temporary class:
//   node scripts/staging-test-class.mjs create --name b4-split --student test_student_alef --student test_student_alef2 --student test_student_alef3 --teacher <uid>
//   FTT_SPLIT_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_SPLIT_CLASS=TEST-B4-SPLIT FTT_STAGING_CREDENTIALS_FILE=<file> \
//     node scripts/pw-lock.cjs run <session> -- npx playwright test -c playwright.staging.config.ts e2e-staging/quiz-nigri-b4-split.spec.ts --workers=1
// then delete the class again. The staging package blanks the real roster, so the page is given a FICTIONAL roster (boy 1 on the
// "B4 ET 1" morning list, boy 2 on the "B4 ET 2" one, boy 3 on neither). Nigri is an in-page stand-in: nothing real is ever sent.
const SITE = String(process.env.FTT_SPLIT_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_SPLIT_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SPLIT_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_SPLIT_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_SPLIT_SHOTS || path.join('staging-results', 'quiz-nigri-b4-split');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 3);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60 * 1000);
test.skip(!SITE || !CLASS || students.length < 3 || !teacherAccount, 'NOT VERIFIED: set FTT_SPLIT_PREVIEW, FTT_SPLIT_CLASS and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + CLASS;
const QUIZ = {
  title: 'B4 split quiz', skillType: 'mixed', sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
  questions: [{ q: 'First question?', choices: ['First right', 'First wrong A', 'First wrong B'], correctIndex: 0, skillType: 'general' }],
};
// "Test Student A1" is on the roster as "Last First" = "A1 Student Test" (the page matches the same words in any order).
const lastFirst = (name: string) => name.split(' ').reverse().join(' ');
const rosterFile = () => 'window.WEEKLY_NIGRI_ROSTER = ' + JSON.stringify({
  rosters: { b4_et_1_morning: ['fic_one'], b4_et_2_morning: ['fic_two'] },
  names: { fic_one: lastFirst(students[0].name), fic_two: lastFirst(students[1].name) },
  classSections: { b4_et_1_morning: 'B4 ET 1', b4_et_2_morning: 'B4 ET 2' },
  splitClasses: { [CLASS]: { title: 'B4 ET 1+2 Afternoon', parts: ['b4_et_1_morning', 'b4_et_2_morning'] } },
  classTitles: {},
}) + ';';

const contexts: BrowserContext[] = [];
let teacher: Page; const boys: Page[] = [];
async function newPage(browser: Browser, isTeacher = false) {
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 900 } });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  if (isTeacher) {
    await ctx.route('**/weekly-nigri-roster.js*', r => r.fulfill({ contentType: 'application/javascript', body: rosterFile() }));
    await ctx.addInitScript(() => {
      (window as any).__nigriSent = [];
      (window as any).B3NigriGate = { ready: Promise.resolve({ allowed: true, reason: 'teacher' }) };
      (window as any).NigriConnect = {
        ready: Promise.resolve({ role: 'teacher', saved: true }), state: { role: 'teacher', saved: true, ready: true },
        cannotSync: async () => null, ensureConnected: async () => null, onChange: () => {},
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

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser, true);
  for (let i = 0; i < 3; i++) boys.push(await newPage(browser));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacherEval(async ({ root, q }) => { await (window as any).firebase.database().ref(root + '/quizzes/b4split1').set(q); }, { root: QROOT, q: QUIZ });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  for (let i = 0; i < 3; i++) await signInStudent(boys[i], students[i]);
});
test.afterAll(async () => {
  try { await teacherEval(async ({ root }) => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => {}); }, { root: QROOT }); } catch { /* page already closed */ }
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('the Send marks screen shows each boy under his own Nigri class, lists the boy it cannot place, and sends one mark per class', async () => {
  await teacher.waitForFunction(`!!(quizzes && quizzes.b4split1)`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');currentQuizId='b4split1';showSetupStep('assign')`);
  await expect(teacher.locator('#giveClassPicker .class-choice.active')).toBeVisible({ timeout: 30000 });
  await expect(teacher.locator('#giveBtn')).toBeEnabled({ timeout: 20000 });
  await expect(teacher.locator('#giveStudents label')).toHaveCount(3, { timeout: 30000 });
  await teacher.locator('#givePacing').selectOption('self');
  await teacher.locator('#giveChange').selectOption('finish');
  await teacher.locator('#giveShow').selectOption('now');
  await teacher.locator('#giveTimer').selectOption('0');
  await teacher.locator('#giveBtn').click();
  await expect(teacher.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  const link = await teacher.locator('#giveLinkBox').inputValue();
  const id = new URL(link).searchParams.get('launch') || '';
  expect(id).not.toBe('');
  await teacher.locator('#giveOpenPanelBtn').click();
  await expect(teacher.locator('#liveGrid tbody tr')).toHaveCount(3, { timeout: 30000 });
  const url = SITE + new URL(link).pathname + '?launch=' + encodeURIComponent(id) + (new URL(link).searchParams.get('class') ? '&class=' + CLASS : '');
  for (const b of boys) await b.goto(url, { waitUntil: 'domcontentloaded' });
  for (const b of boys) await expect(b.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  for (const b of boys) { await b.locator('.wq-choice', { hasText: 'First right' }).first().click(); await b.locator('#submitBtn').click(); }
  await expect(teacher.locator('#liveGrid tbody tr td.live-mark', { hasText: '100%' })).toHaveCount(3, { timeout: 30000 });

  const btn = teacher.locator('#nigriMarksBtn');
  await expect(btn).toBeEnabled({ timeout: 20000 });
  // Cancel first: nothing may be sent.
  await btn.click();
  const dlg = teacher.locator('#fttNigriSplitDialog');
  await expect(dlg).toBeVisible({ timeout: 10000 });
  const text = await teacher.locator('#fttNigriSplitText').innerText();
  expect(text).toMatch(/▶ B4 ET 1 · “B4 split quiz” · 1 boy\s*\n\s*Nigri subject: Chumash\s*\n\s*Date in Nigri: [^\n]+ \(the day the quiz was given\)\s*\n\s*Test Student A1/);
  expect(text).toMatch(/▶ B4 ET 2 · “B4 split quiz” · 1 boy\s*\n\s*Nigri subject: Chumash\s*\n\s*Date in Nigri: [^\n]+ \(the day the quiz was given\)\s*\n\s*Test Student A2/);
  expect(text).toMatch(/could not be found, so he is NOT sent[^\n]*Test Student A3/);
  await shot(teacher, 'send-marks-screen-split-b4-et-1-and-b4-et-2-with-unplaced-boy-listed');
  await teacher.locator('#fttNigriSplitCancel').click();
  await expect(dlg).toBeHidden();
  expect(await teacherEval(() => (window as any).__nigriSent.length)).toBe(0);
  // Now send.
  await btn.click();
  await expect(dlg).toBeVisible({ timeout: 10000 });
  await teacher.locator('#fttNigriSplitSend').click();
  await expect(teacher.locator('#nigriMarksStatus')).toContainText('B4 ET 1: Sent 1 mark', { timeout: 25000 });
  await expect(teacher.locator('#nigriMarksStatus')).toContainText('B4 ET 2: Sent 1 mark');
  const sent = await teacherEval(() => (window as any).__nigriSent);
  expect(sent.length).toBe(2);
  const by = Object.fromEntries(sent.map((b: any) => [b.class_section, b]));
  expect(Object.keys(by).sort()).toEqual(['B4 ET 1', 'B4 ET 2']);
  expect(by['B4 ET 1'].students.map((s: any) => s.name)).toEqual([lastFirst(students[0].name)]);
  expect(by['B4 ET 2'].students.map((s: any) => s.name)).toEqual([lastFirst(students[1].name)]);
  // Without the encoded PDFs: those letters turn up in them by chance.
  const words = JSON.stringify(sent, (k, v) => (k === 'report_base64' ? undefined : v));
  for (const no of ['A3', students[2].name, lastFirst(students[2].name)]) expect(words).not.toContain(no);
  await shot(teacher, 'after-sending-one-mark-per-nigri-class-status-line');
});
