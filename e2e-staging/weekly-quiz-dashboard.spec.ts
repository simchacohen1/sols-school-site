import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Weekly Quiz teacher page redesign (three sections, bottom action bar, More panel) on a staging PREVIEW channel,
// with a teacher and two fictional boys in YOUR OWN temporary class:
//   node scripts/staging-test-class.mjs create --name wq-dash --student test_student_alef --student test_student_alef2 --teacher <teacher.alef uid>
//   FTT_WQ_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_WQ_CLASS=TEST-WQ-DASH FTT_STAGING_CREDENTIALS_FILE=<file> \
//     node scripts/pw-lock.cjs run <session> -- npx playwright test -c playwright.staging.config.ts e2e-staging/weekly-quiz-dashboard.spec.ts --workers=1
// then delete the class again. Nigri is replaced by an in-page stand-in (staging cannot reach Nigri), so nothing real is ever sent.
const SITE = String(process.env.FTT_WQ_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_WQ_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WQ_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_WQ_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_WQ_SHOTS || path.join('staging-results', 'weekly-quiz-dashboard');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string, fullPage = false) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png'), fullPage }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(5 * 60 * 1000);
test.use({ actionTimeout: 20000 });
test.skip(!SITE || !CLASS || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_WQ_PREVIEW, FTT_WQ_CLASS and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + CLASS;
const QUIZ = (title: string) => ({
  title, skillType: 'mixed', sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
  questions: [
    { q: 'What is 1 + 1?', choices: ['2', '3', '4'], correctIndex: 0, skillType: 'general' },
    { q: 'Second question?', choices: ['Second wrong A', 'Second right', 'Second wrong B'], correctIndex: 1, skillType: 'general' },
  ],
});

const contexts: BrowserContext[] = [];
let teacher: Page; const boys: Page[] = [];
let pageCount = 0;
async function newPage(browser: Browser, nigriStandIn = false) {
  const label = nigriStandIn ? 'teacher' : 'boy' + (++pageCount);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  if (nigriStandIn) {
    await ctx.addInitScript(() => {
      (window as any).__nigriSent = [];
      (window as any).B3NigriGate = { ready: Promise.resolve({ allowed: true, reason: 'teacher' }) };
      (window as any).NigriConnect = {
        ready: Promise.resolve({ role: 'teacher', saved: true }), state: { role: 'teacher', saved: true, ready: true },
        cannotSync: async () => null, onChange: () => {},
        sendMarks: async (body: any) => { (window as any).__nigriSent.push(JSON.parse(JSON.stringify(body))); return { via: 'teacher', response: { ok: true, status: 200, json: async () => ({ status: 'success', test_id: 'MOCK-' + (window as any).__nigriSent.length }) } }; },
      };
    });
  }
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => { console.log('DIALOG:', d.message().slice(0, 200)); d.accept().catch(() => undefined); });
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE', label, m.text().slice(0, 300)); });
  page.on('pageerror', e => console.log('PAGE-JS-ERROR', label, String(e).slice(0, 300)));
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
const choice = (page: Page, text: string) => page.locator('.wq-choice', { hasText: text }).first();
async function answer(page: Page, text: string) { await choice(page, text).click(); await page.locator('#submitBtn').click(); }
const liveRow = (name: string) => teacher.locator('#liveGrid tbody tr', { hasText: name });
const tile = (label: string) => teacher.locator('#liveSummary .summary', { hasText: label }).locator('b');

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser, true);
  for (let i = 0; i < 2; i++) boys.push(await newPage(browser));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacherEval(async ({ root, q1 }) => { await (window as any).firebase.database().ref(root + '/quizzes/wqdash1').set(q1); }, { root: QROOT, q1: QUIZ('Dashboard quiz') });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  for (let i = 0; i < 2; i++) await signInStudent(boys[i], students[i]);
});
test.afterAll(async () => {
  try { await teacherEval(async ({ root }) => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => {}); }, { root: QROOT }); } catch { /* page already closed */ }
  for (const c of contexts) await c.close().catch(() => undefined);
});

let link = '';
test('1. give the quiz, open Quiz control: slim top row, question strip, the grid, the bar, the shared class, More closed', async () => {
  await teacher.waitForFunction(`!!(quizzes && quizzes.wqdash1)`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');currentQuizId='wqdash1';showSetupStep('assign')`);
  await expect(teacher.locator('#giveClassPicker .class-choice.active')).toBeVisible({ timeout: 30000 });
  await expect(teacher.locator('#giveBtn')).toBeEnabled({ timeout: 20000 });
  await expect(teacher.locator('#giveStudents label')).toHaveCount(2, { timeout: 30000 });
  await teacher.locator('#giveBtn').click();
  await expect(teacher.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  const l = await teacher.locator('#giveLinkBox').inputValue();
  link = SITE + new URL(l).pathname + '?launch=' + encodeURIComponent(new URL(l).searchParams.get('launch') || '') + '&class=' + CLASS;
  await teacher.locator('#giveOpenPanelBtn').click();

  for (const sel of ['#liveQuizTitle', '#liveStatus', '.wq-setup button:has-text("Copy link")', '.wq-setup button:has-text("Open all")', '.wq-setup button:has-text("Lock all")', '#liveMore > summary', '#liveQShort', '#openBtn', '#lockBtn', '#revealBtn', '#liveGrid']) await expect(teacher.locator(sel)).toBeVisible();
  await expect(teacher.locator('#liveQuizTitle')).toContainText('Dashboard quiz');
  await expect(teacher.locator('#liveQShort')).toHaveText('Q1 of 2');
  await expect(teacher.locator('#liveStatus')).toContainText('Out');
  await expect(teacher.locator('#liveClassTag')).toContainText('Temp Test ' + CLASS.slice(5));   // the shared class, shown (no page-local class picker)
  await expect(teacher.locator('#liveClassSelect')).toHaveCount(0);
  for (const name of ['Score & review', 'Make-up', 'Show on Zoom', 'End quiz']) await expect(teacher.locator('#liveBar').getByRole('button', { name: new RegExp(name) })).toBeVisible();
  await expect(teacher.locator('#liveBar #nigriMarksBtn')).toBeVisible({ timeout: 20000 });
  // More is closed: its contents are not on screen until the teacher opens it.
  await expect(teacher.locator('#liveMore')).not.toHaveJSProperty('open', true);
  await expect(teacher.locator('#liveSettings select').first()).toBeHidden();
  await expect(teacher.locator('#moveAllSelect')).toBeHidden();
  await expect(teacher.locator('#liveGrid tbody tr')).toHaveCount(2, { timeout: 30000 });
  await expect(teacher.locator('#liveGrid tfoot')).toContainText('Correct (out of 2)');
  await shot(teacher, 'teacher-quiz-control-more-closed');
});

test('2. Live Student Responses update within a few seconds of a boy answering', async () => {
  for (const b of boys) await b.goto(link, { waitUntil: 'domcontentloaded' });
  for (const b of boys) await expect(b.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await expect(teacher.locator('#liveGrid .pdot.on')).toHaveCount(2, { timeout: 40000 });
  await expect(tile('Answers submitted')).toHaveText('0');
  const t0 = Date.now();
  await answer(boys[0], '2');
  await expect(liveRow(students[0].name).locator('td.cell.correct')).toBeVisible({ timeout: 8000 });
  const seen = Date.now() - t0;
  console.log('ANSWER SHOWN ON TEACHER PAGE AFTER', seen, 'ms');
  expect(seen).toBeLessThan(8000);
  await expect(tile('Answers submitted')).toHaveText('1');
  await expect(liveRow(students[0].name).locator('td.live-mark')).toContainText('(50%)');
  await expect(teacher.locator('#liveUpdated')).toContainText('Updated');
  await answer(boys[1], '3');
  await expect(liveRow(students[1].name).locator('td.cell.incorrect')).toBeVisible({ timeout: 8000 });
  await expect(tile('Total students')).toHaveText('2');
  await shot(teacher, 'teacher-answers-arrive-live');
});

test('3. screenshots at 1366, 1024 and 800 wide: nothing runs off the page or overlaps in the bar', async () => {
  for (const [w, h] of [[1366, 768], [1024, 768], [800, 900]]) {
    await teacher.setViewportSize({ width: w, height: h });
    await teacher.waitForTimeout(600);
    const info = await teacher.evaluate(() => {
      const r = (s: string) => { const e = document.querySelector(s) as HTMLElement | null; if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      const bar = [...document.querySelectorAll('#liveBar button')].filter(b => (b as HTMLElement).offsetParent).map(b => b.getBoundingClientRect());
      let overlap = 0; for (let i = 0; i < bar.length; i++) for (let j = i + 1; j < bar.length; j++) { const a = bar[i], c = bar[j]; if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) overlap++; }
      const sections = [...document.querySelectorAll('.wq-live > section')].map(e => e.getBoundingClientRect());
      let secOverlap = 0; for (let i = 0; i < sections.length; i++) for (let j = i + 1; j < sections.length; j++) { const a = sections[i], c = sections[j]; if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) secOverlap++; }
      return { scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth, overlap, secOverlap, bar: r('#liveBar'), table: r('.wq-responses .grid-wrap'), tableScroll: (document.querySelector('.wq-responses .grid-wrap') as HTMLElement).scrollWidth - (document.querySelector('.wq-responses .grid-wrap') as HTMLElement).clientWidth };
    });
    console.log('WIDTH', w, JSON.stringify(info));
    expect(info.scrollW, 'page does not scroll sideways at ' + w).toBeLessThanOrEqual(info.innerW + 1);
    expect(info.overlap, 'bar buttons overlap at ' + w).toBe(0);
    expect(info.secOverlap, 'sections overlap at ' + w).toBe(0);
    await teacher.evaluate('window.scrollTo(0,0)');
    await shot(teacher, 'teacher-quiz-control-' + w + 'px-wide-top');
    await shot(teacher, 'teacher-quiz-control-' + w + 'px-wide-full-page', true);
  }
  await teacher.setViewportSize({ width: 1366, height: 768 });
});

test('4. More panel: settings, Move everyone and One student all work from there', async () => {
  await teacher.locator('#liveMore > summary').click();
  await expect(teacher.locator('#liveSettings select').first()).toBeVisible();
  await expect(teacher.locator('#moveAllSelect')).toBeVisible();
  await expect(teacher.locator('#moveOneStudent')).toBeVisible();
  await expect(teacher.locator('#runSelect')).toBeVisible();
  await expect(teacher.locator('#liveLinkBox')).toBeVisible();
  await expect(teacher.getByRole('button', { name: /Next question for everyone/ })).toBeVisible();
  await shot(teacher, 'teacher-more-panel-open-settings-move-everyone-one-student');
  // a setting changed here reaches the boys (stored on the quiz)
  await teacher.locator('#liveShow').selectOption('end');
  await expect.poll(() => teacher.evaluate('liveLaunch && liveLaunch.settings && liveLaunch.settings.showCorrect'), { timeout: 15000 }).toBe('end');
  // Move one student to question 2: his page follows
  await teacher.locator('#moveOneStudent').selectOption({ label: students[1].name });
  await teacher.locator('#moveOneSelect').selectOption('1');
  await teacher.getByRole('button', { name: 'Move him', exact: true }).first().click();
  await expect(boys[1].locator('#qmeta')).toContainText('Question 2 of 2', { timeout: 20000 });
  // Move everyone to question 2
  await teacher.locator('#moveAllSelect').selectOption('1');
  await teacher.getByRole('button', { name: 'Move everyone there' }).click();
  await expect(boys[0].locator('#qmeta')).toContainText('Question 2 of 2', { timeout: 20000 });
  await expect(teacher.locator('#liveQShort')).toHaveText('Q2 of 2');
  await expect(teacher.locator('#liveGrid th.qcurrent')).toContainText('Q2');
  await teacher.locator('#liveMore > summary').click();          // close More again
  await expect(teacher.locator('#liveMore')).not.toHaveJSProperty('open', true);
  await shot(teacher, 'teacher-after-move-everyone-question-2');
});

test('5. the question strip, the grid clicks (box, heading, name) and Auto-refresh', async () => {
  await expect(teacher.locator('#liveQState')).toHaveText('OPEN');
  await teacher.locator('#lockBtn').click();
  await expect(teacher.locator('#liveQState')).toHaveText('LOCKED', { timeout: 15000 });
  await teacher.locator('#openBtn').click();
  await expect(teacher.locator('#liveQState')).toHaveText('OPEN', { timeout: 15000 });
  await teacher.locator('#revealBtn').click();
  await expect(teacher.locator('#revealBtn')).toHaveText('Hide answer', { timeout: 15000 });
  await teacher.locator('#revealBtn').click();
  await expect(teacher.locator('#revealBtn')).toHaveText('Reveal answer', { timeout: 15000 });
  await teacher.locator('.wq-qstrip').getByRole('button', { name: /Previous/ }).click();
  await expect(teacher.locator('#liveQShort')).toHaveText('Q1 of 2');
  await expect(teacher.locator('#liveGrid th.qcurrent')).toContainText('Q1');
  await expect(liveRow(students[0].name).locator('td.cell')).toHaveCount(2);      // the grid always shows every question
  await teacher.locator('.wq-qstrip').getByRole('button', { name: /Next/ }).click();
  await expect(teacher.locator('#liveQShort')).toHaveText('Q2 of 2');
  await teacher.locator('#questionStrip button').first().click();                 // the question numbers still jump to a question
  await expect(teacher.locator('#liveQShort')).toHaveText('Q1 of 2');
  // a heading shows that question and its results; a box opens the answer review; a name opens Move him / Retake
  await teacher.locator('#liveGrid th.qhead').first().click();
  await expect(teacher.locator('#qResultsModal')).toBeVisible();
  await expect(teacher.locator('#qResultsModal')).toContainText('What is 1 + 1?');
  await expect(teacher.locator('#qResultsModal')).toContainText('Correct answer');
  await shot(teacher, 'teacher-question-and-its-answers-from-column-heading');
  await teacher.locator('#qResultsModal').getByRole('button', { name: 'Close' }).click();
  await expect(teacher.locator('#qResultsModal')).toBeHidden();
  await liveRow(students[1].name).locator('td.cell').first().click();
  await expect(teacher.locator('#answerModal')).toBeVisible();
  await teacher.evaluate('closeAnswerModal()');
  await expect(teacher.locator('#answerModal')).toBeHidden();
  await liveRow(students[1].name).locator('td.stname').click();
  await expect(teacher.locator('#boyMenu')).toBeVisible();
  await expect(teacher.locator('#boyMenu')).toContainText(students[1].name);
  await shot(teacher, 'teacher-boy-name-menu-move-him-retake');
  await teacher.locator('#boyMenuQ').selectOption('1');
  await teacher.locator('#boyMenu').getByRole('button', { name: 'Move him' }).click();
  await expect(teacher.locator('#boyMenu')).toBeHidden();
  await expect(boys[1].locator('#qmeta')).toContainText('Question 2 of 2', { timeout: 20000 });
  await liveRow(students[1].name).locator('td.stname').click();
  await expect(teacher.locator('#boyMenu').getByRole('button', { name: 'Retake' })).toBeVisible();
  await teacher.keyboard.press('Escape');
  await expect(teacher.locator('#boyMenu')).toBeHidden();
  // Auto-refresh off freezes the grid; Refresh now updates it
  await teacher.locator('#liveAutoRefresh').uncheck();
  await expect(teacher.locator('#liveRefreshNow')).toBeVisible();
  await teacher.locator('#liveAutoRefresh').check();
  await expect(teacher.locator('#liveRefreshNow')).toBeHidden();
});

test('5b. 1366x768, 11 boys answering 10 questions: no page scrolling; with 25 questions the grid scrolls sideways with the names frozen', async () => {
  await teacher.setViewportSize({ width: 1366, height: 768 });
  await teacher.evaluate('window.scrollTo(0,0)');
  // Pretend the quiz has 10 questions and was given to 11 boys who are answering (page only, nothing is written to the database).
  const fake = (nq: number) => teacher.evaluate((nq) => {
    const ev = (x: string) => (0, eval)(x);
    ev("if (!window.__sv) window.__sv = { q: liveLaunch.quizSnapshot.questions, t: liveLaunch.targetStudents, r: liveResponses, c: currentQ }");
    ev("(function(nq){ const qs = []; for (let i = 0; i < nq; i++) qs.push({ q: 'Question ' + (i + 1), type: 'mc', choices: ['a', 'b', 'c'], correctIndex: 0 }); liveLaunch.quizSnapshot.questions = qs;"
      + " const t = {}, r = {}, qst = {}; for (let i = 1; i <= 11; i++) { const id = 'boy_' + String(i).padStart(2, '0'); t[id] = true; roster[id] = { name: 'Boy ' + String(i).padStart(2, '0') }; r[id] = {}; for (let k = 0; k < Math.min(nq, 3 + (i % 6)); k++) { const m = (i * 7 + k * 3) % 5; r[id][k] = { type: 'mc', choiceIndex: m === 0 ? 1 : 0, points: m === 0 ? 0 : (m === 1 ? 0.5 : 1), correct: m !== 0 && m !== 1, name: 'Boy ' + i }; } }"
      + " for (let i = 0; i < nq; i++) qst[i] = { open: i < 4 }; liveLaunch.targetStudents = t; liveLaunch.questionStates = qst; liveResponses = r; currentQ = 2; })(" + nq + ")");
    ev('renderLive(); renderLiveGrid(true)');
  }, nq);
  await fake(10);
  await teacher.waitForTimeout(700);
  const metrics = () => teacher.evaluate(() => {
    const box = (s: string) => { const e = document.querySelector(s) as HTMLElement | null; if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
    const wrap = document.querySelector('.wq-responses .grid-wrap') as HTMLElement;
    const signIn = [...document.querySelectorAll('#mainContent > button')].filter(b => (b as HTMLElement).offsetParent && /Google teacher sign-in/.test(b.textContent || '')).length;
    return {
      rows: document.querySelectorAll('#liveGrid tbody tr').length, cols: document.querySelectorAll('#liveGrid thead th.qhead').length,
      wrapClient: wrap.clientHeight, wrapScroll: wrap.scrollHeight, wrapClientW: wrap.clientWidth, wrapScrollW: wrap.scrollWidth, overflowY: getComputedStyle(wrap).overflowY,
      pageH: document.documentElement.scrollHeight, pageW: document.documentElement.scrollWidth, inner: window.innerHeight, innerW: window.innerWidth, signIn,
      title: box('#liveQuizTitle'), status: box('#liveStatus'), copy: box('.wq-setup button'), more: box('#liveMore > summary'),
      setup: box('.wq-setup'), strip: box('.wq-qstrip'), grid: box('.wq-responses'), bar: box('#liveBar'),
    };
  });
  const m = await metrics();
  console.log('ELEVEN', JSON.stringify(m));
  await shot(teacher, 'teacher-1366x768-eleven-boys-ten-questions-no-page-scroll');
  expect(m.rows).toBe(11); expect(m.cols).toBe(10);
  expect(m.signIn, 'the Google sign-in button is hidden when already signed in').toBe(0);
  expect(m.pageH, 'the page does not scroll').toBeLessThanOrEqual(m.inner + 1);
  expect(m.pageW, 'the page does not scroll sideways').toBeLessThanOrEqual(m.innerW + 1);
  expect(Math.max(m.title!.t, m.status!.t, m.copy!.t, m.more!.t) - Math.min(m.title!.t, m.status!.t, m.copy!.t, m.more!.t), 'the top is one slim row').toBeLessThan(30);
  expect(m.strip!.t, 'the question strip is under the top row').toBeGreaterThanOrEqual(m.setup!.b - 1);
  expect(m.grid!.t).toBeGreaterThanOrEqual(m.strip!.b - 1);
  expect(m.grid!.b).toBeLessThanOrEqual(m.bar!.t + 1);
  expect(m.bar!.b, 'the bar is at the bottom of the window').toBeLessThanOrEqual(m.inner + 1);
  expect(m.wrapScrollW, '10 questions fit across without scrolling sideways').toBeLessThanOrEqual(m.wrapClientW + 1);
  expect(m.wrapScroll, 'all 11 boys fit without scrolling').toBeLessThanOrEqual(m.wrapClient + 1);
  // many more questions: the grid scrolls sideways inside its own box, the names stay in view
  await fake(25);
  await teacher.waitForTimeout(500);
  const m2 = await metrics();
  console.log('TWENTYFIVE', JSON.stringify(m2));
  expect(m2.wrapScrollW).toBeGreaterThan(m2.wrapClientW + 20);
  expect(m2.pageW, 'the page itself still does not scroll sideways').toBeLessThanOrEqual(m2.innerW + 1);
  expect(m2.pageH).toBeLessThanOrEqual(m2.inner + 1);
  await teacher.evaluate("document.querySelector('.wq-responses .grid-wrap').scrollLeft = 99999");
  await teacher.waitForTimeout(200);
  const frozen = await teacher.evaluate(() => {
    const wrap = document.querySelector('.wq-responses .grid-wrap') as HTMLElement, name = document.querySelector('#liveGrid td.stname') as HTMLElement, last = [...document.querySelectorAll('#liveGrid thead th.qhead')].pop() as HTMLElement;
    return { wrapLeft: wrap.getBoundingClientRect().left, nameLeft: name.getBoundingClientRect().left, nameVisible: name.getBoundingClientRect().width > 50, scrollLeft: wrap.scrollLeft, lastRight: last.getBoundingClientRect().right, wrapRight: wrap.getBoundingClientRect().right };
  });
  console.log('FROZEN', JSON.stringify(frozen));
  expect(frozen.scrollLeft).toBeGreaterThan(50);
  expect(Math.abs(frozen.nameLeft - frozen.wrapLeft), 'the names stay frozen at the left').toBeLessThan(4);
  expect(frozen.nameVisible).toBe(true);
  await shot(teacher, 'teacher-1366x768-twenty-five-questions-scrolled-sideways-names-frozen');
  // put the real quiz back
  await teacher.evaluate("(0, eval)('liveLaunch.quizSnapshot.questions = window.__sv.q; liveLaunch.targetStudents = window.__sv.t; liveResponses = window.__sv.r; currentQ = window.__sv.c; delete window.__sv; renderLive(); renderLiveGrid(true)')");
  // More opens as a panel over the page and fits on screen.
  await teacher.locator('#liveMore > summary').click();
  const mb = await teacher.evaluate("(() => { const b = document.querySelector('.wq-more-body').getBoundingClientRect(); return { t: b.top, b: b.bottom, l: b.left, r: b.right, w: window.innerWidth, h: window.innerHeight, pageH: document.documentElement.scrollHeight }; })()") as any;
  expect(mb.b).toBeLessThanOrEqual(mb.h + 1); expect(mb.l).toBeGreaterThanOrEqual(0); expect(mb.r).toBeLessThanOrEqual(mb.w + 1);
  expect(mb.pageH).toBeLessThanOrEqual(mb.h + 1);
  await shot(teacher, 'teacher-1366x768-more-panel-open');
  await teacher.locator('#liveMore > summary').click();
});

test('6. the bottom bar: Score & review, Make-up, Show on Zoom, Send marks to Nigri, End quiz', async () => {
  const before = await teacher.locator('#scoreReleaseBtn').innerText();
  await teacher.locator('#scoreReleaseBtn').click();
  await expect.poll(() => teacher.locator('#scoreReleaseBtn').innerText(), { timeout: 15000 }).not.toBe(before);
  await teacher.locator('#liveBar').getByRole('button', { name: /Make-up/ }).click();
  await expect(teacher.locator('#makeupModal')).toBeVisible();
  await shot(teacher, 'teacher-make-up-dialog-from-the-bar');
  await teacher.locator('#makeupModal').getByRole('button', { name: 'Close' }).click();
  await teacher.locator('#zoomBtn').click();
  await expect(teacher.locator('#zoomOverlay')).toBeVisible();
  await shot(teacher, 'teacher-show-on-zoom-from-the-bar');
  await teacher.locator('#zoomExit').click();
  await expect(teacher.locator('#zoomOverlay')).toBeHidden();
  // Send marks to Nigri (stand-in): the whole flow still sends the class's marks and the rows show it
  await teacher.locator('#nigriMarksBtn').click();
  await expect(teacher.locator('#nigriMarksStatus')).toContainText('Sent', { timeout: 25000 });
  const sent = await teacherEval(() => (window as any).__nigriSent);
  expect(sent.length).toBe(1);
  await expect(liveRow(students[0].name).locator('.nigri-sent')).toBeVisible({ timeout: 15000 });
  await expect(tile('Marks sent')).toHaveText('2', { timeout: 15000 });
  await shot(teacher, 'teacher-send-marks-to-nigri-done-marks-sent-count', true);
  // End quiz
  const endedId = await teacher.evaluate('activeLaunchId') as string;
  await teacher.locator('#liveBar').getByRole('button', { name: 'End quiz' }).click();
  await teacher.waitForFunction(`allLaunches[${JSON.stringify(endedId)}] && allLaunches[${JSON.stringify(endedId)}].endedAt`, null, { timeout: 20000 });
  await shot(teacher, 'teacher-quiz-ended');
});
