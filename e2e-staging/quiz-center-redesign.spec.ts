import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Quiz Center teacher redesign (mockups 01 Home, 06 Give quiz, 07 Live quiz grid) on a staging PREVIEW channel, with a teacher
// and two fictional boys in a temporary class. Run it through GitHub Actions ("Staging browser tests"):
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="quiz-center-redesign.spec.ts" -f students=2
// The run gives FTT_QCR_PREVIEW, FTT_QCR_CLASS and FTT_QCR_SHOTS. Everything the spec writes lives under that class and is removed.
const SITE = String(process.env.FTT_QCR_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_QCR_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_QCR_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_QCR_CLASS must be a temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_QCR_SHOTS || path.join('staging-results', 'quiz-center-redesign');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(5 * 60 * 1000);
test.use({ actionTimeout: 20000 });
test.skip(!SITE || !CLASS || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_QCR_PREVIEW, FTT_QCR_CLASS and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + CLASS;
const TITLE = 'Redesign test quiz';
// 12 questions, so the live grid has two quick jumps (Q1–Q10, Q11–Q12). Question 1: "2" is right.
const QUIZ = () => ({
  title: TITLE, skillType: 'shorashim', sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
  questions: Array.from({ length: 12 }, (_, i) => i === 0
    ? { q: 'What is 1 + 1?', choices: ['2', '3', '4'], correctIndex: 0, skillType: 'general' }
    : { q: 'Question ' + (i + 1) + '?', choices: ['Right ' + (i + 1), 'Wrong A', 'Wrong B'], correctIndex: 0, skillType: 'general' }),
});

const contexts: BrowserContext[] = [];
let teacher: Page; const boys: Page[] = [];
async function newPage(browser: Browser, label: string) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => { console.log('DIALOG', label, d.message().slice(0, 200)); d.accept().catch(() => undefined); });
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
const liveRow = (name: string) => teacher.locator('#liveGrid tbody tr', { hasText: name });
const heads = () => teacher.locator('#liveGrid thead th.qhead');
const headTexts = async () => (await heads().allInnerTexts()).map(t => t.replace(/[^Q0-9]/g, ''));
// The page fits the window (no page scrolling) and no two visible buttons, links or fields sit on top of each other.
async function fitsAndNoOverlap(page: Page, where: string) {
  const r = await page.evaluate(() => {
    const els = [...document.querySelectorAll('#mainContent button, #mainContent a, #mainContent input:not([type=checkbox]), #mainContent select, header button, header a, header summary')]
      .filter(e => (e as HTMLElement).offsetParent && !(e as HTMLElement).closest('[data-overlap-ok], .hidden, .modal-overlay, details:not([open]) > :not(summary)'))
      .map(e => {
        // what can actually be seen: clip to every scrolling box it sits in (a button scrolled out of its own box is not on screen)
        const r = e.getBoundingClientRect(); let l = r.left, t = r.top, rt = r.right, bt = r.bottom;
        for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
          const cs = getComputedStyle(p);
          if (/(auto|scroll|hidden)/.test(cs.overflowY + cs.overflowX)) { const q = p.getBoundingClientRect(); l = Math.max(l, q.left); t = Math.max(t, q.top); rt = Math.min(rt, q.right); bt = Math.min(bt, q.bottom); }
        }
        return { t: (e.textContent || (e as HTMLInputElement).placeholder || e.id).trim().slice(0, 30), b: new DOMRect(l, t, Math.max(0, rt - l), Math.max(0, bt - t)) };
      })
      .filter(x => x.b.width > 2 && x.b.height > 2);
    const hits: string[] = [];
    for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
      const a = els[i].b, c = els[j].b;
      if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) {
        const inside = (x: DOMRect, y: DOMRect) => x.left >= y.left - 1 && x.right <= y.right + 1 && x.top >= y.top - 1 && x.bottom <= y.bottom + 1;
        if (!inside(a, c) && !inside(c, a)) hits.push(els[i].t + ' / ' + els[j].t);
      }
    }
    return { hits, pageH: document.documentElement.scrollHeight, pageW: document.documentElement.scrollWidth, h: innerHeight, w: innerWidth };
  });
  console.log('FIT', where, JSON.stringify({ pageH: r.pageH, h: r.h, pageW: r.pageW, w: r.w, hits: r.hits.length }));
  expect(r.hits, 'nothing overlaps: ' + where).toEqual([]);
  expect(r.pageW, 'no sideways page scrolling: ' + where).toBeLessThanOrEqual(r.w + 1);
  return r;
}

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser, 'teacher');
  for (let i = 0; i < 2; i++) boys.push(await newPage(browser, 'boy' + (i + 1)));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacher.evaluate(async ({ root, q }) => { await (window as any).firebase.database().ref(root + '/quizzes/qcr1').set(q); }, { root: QROOT, q: QUIZ() });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  for (let i = 0; i < 2; i++) await signInStudent(boys[i], students[i]);
});
test.afterAll(async () => {
  try { await teacher.evaluate(async ({ root }) => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => {}); }, { root: QROOT }); } catch { /* page already closed */ }
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('1. Home (01): Create a Quiz in one row on top, My Quizzes below with Ready to Give / Assigned / Archived tabs, search and a quiz row with its subject tag and every button', async () => {
  await teacher.waitForFunction(`!!(quizzes && quizzes.qcr1)`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');showSetupStep('library');setQuizTab('current')`);
  for (const t of ['Home', 'Quiz control']) await expect(teacher.locator('header .tabs').getByRole('button', { name: t })).toBeVisible();
  await expect(teacher.locator('#reportsMenu > summary')).toContainText('Reports');
  await expect(teacher.locator('.create-banner')).toContainText('Create a Quiz');
  for (const id of ['#createWrite', '#createImport', '#createGenerate', '#quizSearch', '#quizTabCurrent', '#quizTabGiven', '#quizTabPast', '#quizTabDrafts', '#quizTabLibrary']) await expect(teacher.locator(id)).toBeVisible();
  const card = teacher.locator('#quizList .quiz-item', { hasText: TITLE });
  await expect(card).toBeVisible();
  // 2026-12-14: one thin row per quiz with a subject tag (Shorashim here); Archive and Add to school library moved into the ⋯ menu
  await expect(card.locator('.qrow-subj')).toContainText('Shorashim');
  for (const name of ['Give to class', 'View', 'Edit']) await expect(card.getByRole('button', { name })).toBeVisible();
  await card.locator('.qrow-more > summary').click();
  for (const name of ['Archive', 'Add to school library']) await expect(card.getByRole('button', { name })).toBeVisible();
  await card.locator('.qrow-more > summary').click();
  // 2026-12-14 mockup: Create a Quiz is one row above My Quizzes, its three ways side by side; the tabs are Ready to Give / Assigned / Archived
  const [l, r] = await Promise.all([teacher.locator('.home-create').boundingBox(), teacher.locator('.home-quizzes').boundingBox()]);
  expect(l!.y + l!.height, 'Create a Quiz sits above My Quizzes').toBeLessThanOrEqual(r!.y + 1);
  const ways = await Promise.all(['#createWrite', '#createImport', '#createGenerate'].map(id => teacher.locator(id).boundingBox()));
  for (const b of ways) expect(Math.abs(b!.y - ways[0]!.y), 'the three ways share one row').toBeLessThan(3);
  expect(ways[0]!.x).toBeLessThan(ways[1]!.x); expect(ways[1]!.x).toBeLessThan(ways[2]!.x);
  await expect(teacher.locator('#quizTabCurrent')).toContainText('Ready to Give');
  await expect(teacher.locator('#quizTabGiven')).toContainText('Assigned');
  await expect(teacher.locator('#quizTabPast')).toContainText('Archived');
  // the Reports menu still holds Results and Student Progress
  await teacher.locator('#reportsMenu > summary').click();
  await expect(teacher.locator('#tabResults')).toBeVisible(); await expect(teacher.locator('#tabProgress')).toBeVisible();
  await teacher.locator('#reportsMenu > summary').click();
  // search filters the list
  await teacher.locator('#quizSearch').fill('no such quiz xyz');
  await expect(card).toHaveCount(0);
  await teacher.locator('#quizSearch').fill('');
  await expect(card).toBeVisible();
  for (const [w, h] of [[1366, 768], [1280, 720], [1366, 657]]) {
    await teacher.setViewportSize({ width: w, height: h }); await teacher.waitForTimeout(500);
    const f = await fitsAndNoOverlap(teacher, 'home ' + w + 'x' + h);
    expect(f.pageH, 'Home does not scroll at ' + w + 'x' + h).toBeLessThanOrEqual(f.h + 1);
    await shot(teacher, 'home-' + w + 'x' + h);
  }
  await teacher.setViewportSize({ width: 1366, height: 768 });
});

let link = '';
test('2. Give quiz (06): Choose → Edit → Give, Working on, the class or Only some students, 4 settings in one row, one big button', async () => {
  await teacher.locator('#quizList .quiz-item', { hasText: TITLE }).getByRole('button', { name: 'Give to class' }).click();
  await expect(teacher.locator('#stepAssign')).toBeVisible();
  await expect(teacher.locator('#setupStepper')).toBeVisible();
  await expect(teacher.locator('#giveWorkingOn')).toContainText(TITLE);
  await expect(teacher.locator('#giveWorkingOn')).toContainText('12 questions');
  await expect(teacher.locator('#giveClassPicker .class-choice.active')).toBeVisible({ timeout: 30000 });
  await expect(teacher.locator('#giveStudents label')).toHaveCount(2, { timeout: 30000 });
  // the four settings sit in one row
  const tops = await teacher.locator('#giveSettings .qset-field').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().top)));
  expect(tops.length).toBe(4); expect(Math.max(...tops) - Math.min(...tops), 'settings in one row').toBeLessThan(4);
  // Only some students opens the tick list beside the classes, and closes it again
  await expect(teacher.locator('#giveSomeWrap')).toBeHidden();
  await teacher.locator('#giveSomeBtn').click();
  await expect(teacher.locator('#giveSomeWrap')).toBeVisible();
  await expect(teacher.locator('#giveSomeWrap')).toContainText(students[0].name);
  await shot(teacher, 'give-only-some-students-open');
  await teacher.locator('#giveSomeBtn').click();
  await expect(teacher.locator('#giveSomeWrap')).toBeHidden();
  for (const [w, h] of [[1366, 768], [1280, 720], [1366, 657]]) {
    await teacher.setViewportSize({ width: w, height: h }); await teacher.waitForTimeout(500);
    const f = await fitsAndNoOverlap(teacher, 'give ' + w + 'x' + h);
    if (w === 1366 && h === 768) expect(f.pageH, 'Give fits at 1366x768').toBeLessThanOrEqual(f.h + 1);
    await shot(teacher, 'give-' + w + 'x' + h);
  }
  await teacher.setViewportSize({ width: 1366, height: 768 });
  await expect(teacher.locator('#giveBtn')).toContainText('Give quiz to students');
  await expect(teacher.locator('#giveBtn')).toBeEnabled({ timeout: 20000 });
  await teacher.locator('#giveBtn').click();
  await expect(teacher.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  const l2 = await teacher.locator('#giveLinkBox').inputValue();
  link = SITE + new URL(l2).pathname + '?launch=' + encodeURIComponent(new URL(l2).searchParams.get('launch') || '') + '&class=' + CLASS;
  await shot(teacher, 'give-done-link-shown');
  await teacher.locator('#giveOpenPanelBtn').click();
  await expect(teacher.locator('#liveQuizTitle')).toContainText(TITLE);
});

test('3. Live grid (07): boys × every question in one table, ✓ / ✗ as answers come in, correct count, score per boy', async () => {
  await expect(teacher.locator('#liveGrid tbody tr')).toHaveCount(2, { timeout: 30000 });
  expect(await headTexts()).toEqual(['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10', 'Q11', 'Q12']);
  await expect(teacher.locator('#questionStrip button')).toHaveText(['Q1–Q10', 'Q11–Q12']);
  for (const b of boys) await b.goto(link, { waitUntil: 'domcontentloaded' });
  for (const b of boys) await expect(b.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await boys[0].locator('.wq-choice', { hasText: '2' }).first().click(); await boys[0].locator('#submitBtn').click();
  await boys[1].locator('.wq-choice', { hasText: '3' }).first().click(); await boys[1].locator('#submitBtn').click();
  await expect(liveRow(students[0].name).locator('td.cell.correct')).toHaveCount(1, { timeout: 10000 });
  await expect(liveRow(students[1].name).locator('td.cell.incorrect')).toHaveCount(1, { timeout: 10000 });
  await expect(teacher.locator('#liveGrid tfoot td.cor').first()).toHaveText('1/2');
  await expect(liveRow(students[0].name).locator('td.live-mark')).toContainText('1/12');
  for (const name of ['Score & review', 'Make-up', 'End quiz']) await expect(teacher.locator('#liveBar').getByRole('button', { name: new RegExp(name) })).toBeVisible();
  for (const [w, h] of [[1366, 768], [1280, 720], [1366, 657]]) {
    await teacher.setViewportSize({ width: w, height: h }); await teacher.waitForTimeout(600);
    const f = await fitsAndNoOverlap(teacher, 'live ' + w + 'x' + h);
    expect(f.pageH, 'Quiz control does not scroll at ' + w + 'x' + h).toBeLessThanOrEqual(f.h + 1);
    await shot(teacher, 'live-grid-answers-' + w + 'x' + h);
  }
  await teacher.setViewportSize({ width: 1366, height: 768 });
});

test('4. every question stays in the table; the quick jump keeps the current question, Previous / Next move it', async () => {
  await teacher.locator('#questionStrip button', { hasText: 'Q11' }).click();
  await expect(teacher.locator('#questionStrip button', { hasText: 'Q11' })).toHaveClass(/active/);
  await expect(teacher.locator('#liveQShort')).toHaveText('Q1 of 12');
  for (let i = 0; i < 10; i++) await teacher.locator('.wq-qstrip').getByRole('button', { name: /Next/ }).click();
  await expect(teacher.locator('#liveQShort')).toHaveText('Q11 of 12');
  await teacher.locator('.wq-qstrip').getByRole('button', { name: /Previous/ }).click();
  await expect(teacher.locator('#liveQShort')).toHaveText('Q10 of 12');
  expect(await headTexts()).toEqual(['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10', 'Q11', 'Q12']);
  await teacher.locator('.wq-qstrip').getByRole('button', { name: /Next/ }).click();
  await expect(teacher.locator('#liveQShort')).toHaveText('Q11 of 12');
  await teacher.locator('#questionStrip button', { hasText: 'Q11' }).click();   // the group "Select" ticks
  await shot(teacher, 'live-all-12-questions-q11-current');
});

test('5. Select questions + Lock selected / Open selected / Reveal answer reach the boys', async () => {
  const nav = (b: Page, k: number) => b.locator('#questionNav button', { hasText: new RegExp('^' + k + '$') });
  await teacher.locator('#gridSelectBox').check();
  await expect(teacher.locator('#liveGrid thead input.qsel:checked')).toHaveCount(2);
  await expect(teacher.locator('#openBtn')).toHaveText(/Open selected/);
  await expect(teacher.locator('#lockBtn')).toHaveText(/Lock selected/);
  await shot(teacher, 'live-select-questions-ticked');
  await teacher.locator('#lockBtn').click();                                          // asks first (accepted), then locks Q11 and Q12
  await expect(heads().nth(10)).toHaveAttribute('data-open', '0', { timeout: 15000 });
  await expect(heads().nth(11)).toHaveAttribute('data-open', '0');
  await expect(nav(boys[0], 11)).toBeDisabled({ timeout: 20000 });
  await expect(nav(boys[0], 12)).toBeDisabled();
  await shot(boys[0], 'boy-questions-11-12-locked');
  await teacher.locator('#openBtn').click();
  await expect(heads().nth(10)).toHaveAttribute('data-open', '1', { timeout: 15000 });
  await expect(nav(boys[1], 11)).toBeEnabled({ timeout: 20000 });
  await expect(nav(boys[0], 11)).toBeEnabled({ timeout: 20000 });
  await teacher.locator('#revealBtn').click();
  await expect.poll(() => teacher.evaluate('[10,11].map(i => !!(liveLaunch.questionStates[i] && liveLaunch.questionStates[i].reveal))'), { timeout: 15000 }).toEqual([true, true]);
  await expect(teacher.locator('#revealBtn')).toHaveText('Hide answer');
  await teacher.locator('#revealBtn').click();
  await expect.poll(() => teacher.evaluate('[10,11].map(i => !!(liveLaunch.questionStates[i] && liveLaunch.questionStates[i].reveal))'), { timeout: 15000 }).toEqual([false, false]);
  // untick one: only Q12 is locked
  await teacher.locator('#liveGrid thead input.qsel').nth(10).click();
  await expect(teacher.locator('#liveGrid thead input.qsel:checked')).toHaveCount(1);
  await teacher.locator('#lockBtn').click();
  await expect(heads().nth(11)).toHaveAttribute('data-open', '0', { timeout: 15000 });
  await expect(heads().nth(10)).toHaveAttribute('data-open', '1');
  await expect(nav(boys[0], 12)).toBeDisabled({ timeout: 20000 });
  await expect(nav(boys[0], 11)).toBeEnabled({ timeout: 20000 });
  // Select questions off: the buttons act on the current question again (Q11)
  await teacher.locator('#gridSelectBox').uncheck();
  await expect(teacher.locator('#liveGrid thead input.qsel')).toHaveCount(0);
  await expect(teacher.locator('#lockBtn')).toHaveText(/Lock Q11$/);
  await teacher.locator('#lockBtn').click();
  await expect(heads().nth(10)).toHaveAttribute('data-open', '0', { timeout: 15000 });
  await expect(teacher.locator('#liveQState')).toHaveText('LOCKED');
  await teacher.locator('#openBtn').click();
  await expect(teacher.locator('#liveQState')).toHaveText('OPEN', { timeout: 15000 });
  await shot(teacher, 'live-after-lock-open-selected');
});

test('6. the bottom bar still works: Make-up opens, no Show on Zoom, End quiz ends it', async () => {
  await teacher.locator('#liveBar').getByRole('button', { name: /Make-up/ }).click();
  await expect(teacher.locator('#makeupModal')).toBeVisible();
  await teacher.locator('#makeupModal').getByRole('button', { name: 'Close' }).click();
  await expect(teacher.locator('#liveBar')).not.toContainText('Zoom'); await expect(teacher.locator('#zoomBtn, #zoomOverlay')).toHaveCount(0);
  const endedId = await teacher.evaluate('activeLaunchId') as string;
  await teacher.locator('#liveBar').getByRole('button', { name: 'End quiz' }).click();
  await teacher.waitForFunction(`allLaunches[${JSON.stringify(endedId)}] && allLaunches[${JSON.stringify(endedId)}].endedAt`, null, { timeout: 20000 });
  await shot(teacher, 'live-quiz-ended');
});
