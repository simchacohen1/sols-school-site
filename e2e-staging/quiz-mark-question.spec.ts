import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Quiz Center marking, on a staging PREVIEW, with a teacher and SIX fresh fictional boys (run on GitHub with students=6):
//  1. a typed answer the same as the answer key marks itself correct when the boy sends it; close answers wait
//  2. "Mark this question" from a question column: every boy one after another, arrows, "3 of 6 marked", jump to the next one
//  3. matching answers that were already waiting are marked when the teacher opens the Quiz Center
//  gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="quiz-mark-question.spec.ts" -f students=6
// The staging function weeklyQuizStudent must be the branch's (or main's) copy.
const SITE = String(process.env.FTT_MARKQ_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_MARKQ_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_MARKQ_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_MARKQ_BOYS, 'utf8')) as { classId: string; className: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
const SHOTS = process.env.FTT_MARKQ_SHOTS || path.join('staging-results', 'quiz-mark-question');
fs.mkdirSync(SHOTS, { recursive: true });
const boysData = (FRESH?.boys || []).slice(0, 6);
const teacherAccount = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(8 * 60 * 1000);
test.skip(!SITE || !CLASS || boysData.length < 6 || !teacherAccount, 'NOT VERIFIED: run on GitHub with students=6 and the staging preview address.');

const QROOT = 'b3Quiz/classes/' + CLASS;
const QUIZ = {
  title: 'Mark this question test', skillType: 'comprehension', sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
  questions: [
    { type: 'freetext', q: 'Why did Avraham run to greet the guests?', modelAnswer: 'He loved doing chesed.', skillType: 'comprehension' },
    { type: 'freetext', q: 'How many malachim came to heal Avraham?', modelAnswer: 'one', skillType: 'comprehension' },
  ],
};
// Q2, key "one": the first three are the key, the last three are close but different.
const Q1 = ['  he loved   doing CHESED', 'He was kind.', 'He liked guests', 'He was happy', 'To do chesed', 'He saw them coming'];
const Q2 = ['one', 'One.', '  ONE ', 'ones', 'won', 'only 1'];

const contexts: BrowserContext[] = [];
let teacher: Page, launchId = ''; const boys: Page[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
    document.head.appendChild(style);
  }));
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => { console.log('DIALOG:', d.message().slice(0, 200)); d.accept().catch(() => undefined); });
  page.on('pageerror', e => console.log('PAGE-JS-ERROR', String(e).slice(0, 300)));
  return page;
}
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
const evalT = <T,>(fn: (a: any) => T | Promise<T>, arg?: any) => teacher.evaluate(fn as any, arg) as Promise<T>;
const read = (p: string) => evalT(async q => (await (window as any).firebase.database().ref(q).once('value')).val(), QROOT + '/' + p) as Promise<any>;
const idOf = (name: string) => teacher.evaluate(`Object.keys(roster).find(k => roster[k] && roster[k].name === ${JSON.stringify(name)}) || ''`) as Promise<string>;
const modal = () => teacher.locator('#markQuestionModal');
async function openTeacher() {
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
}

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser);
  for (let i = 0; i < 6; i++) boys.push(await newPage(browser));
  await signInAdult(teacher, teacherAccount!, SITE);
  await openTeacher();
  await evalT(async ({ root, quiz }) => { await (window as any).firebase.database().ref(root + '/quizzes/markq1').set(quiz); }, { root: QROOT, quiz: QUIZ });
  // A fresh class of boys starts with everything closed: the teacher opens the Quiz Center for it (🔒 What can the boys use?).
  await evalT(async cls => { await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/defaultOn/weekly-quiz').set(true); }, CLASS);
  await Promise.all(boys.map((b, i) => signInBoy(b, boysData[i])));
});
test.afterAll(async () => {
  try { await evalT(async root => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => {}); }, QROOT); } catch { /* the class is deleted by the caller */ }
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('1. six boys type answers: the ones that are the same as the key mark themselves, close ones wait', async () => {
  await teacher.waitForFunction(`!!(quizzes && quizzes.markq1)`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');currentQuizId='markq1';showSetupStep('assign')`);
  await expect(teacher.locator('#giveBtn')).toBeEnabled({ timeout: 30000 });
  await expect(teacher.locator('#giveStudents label')).toHaveCount(6, { timeout: 30000 });
  await teacher.locator('#givePacing').selectOption('self');
  await teacher.locator('#giveChange').selectOption('no');
  await teacher.locator('#giveShow').selectOption('reveal');
  await teacher.locator('#giveBtn').click();
  await expect(teacher.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  launchId = new URL(await teacher.locator('#giveLinkBox').inputValue()).searchParams.get('launch') || '';
  expect(launchId).not.toBe('');
  await teacher.locator('#giveOpenPanelBtn').click();
  await expect(teacher.locator('#liveGrid tbody tr')).toHaveCount(6, { timeout: 30000 });
  await Promise.all(boys.map(async (b, i) => {
    await b.goto(`${SITE}/weekly-quiz/index.html?launch=${encodeURIComponent(launchId)}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    for (const [qi, text] of [[1, Q1[i]], [2, Q2[i]]] as [number, string][]) {
      await expect(b.locator('#qmeta')).toContainText(`Question ${qi} of 2`, { timeout: 45000 });
      await b.locator('textarea.wq-free').fill(text, { timeout: 20000 });
      if (i === 1 && qi === 2) await shot(b, 'boy-types-One-with-a-period-key-is-one');
      await b.locator('#submitBtn').click({ timeout: 20000 });
      await expect(b.locator('textarea.wq-free').or(b.locator('#answerStatus:not(.hidden)')).first()).toBeVisible({ timeout: 20000 });
      if (qi === 1) await expect(b.locator('#qmeta')).toContainText('Question 2 of 2', { timeout: 20000 });
      else await expect(b.locator('#answerStatus')).toContainText('Sent', { timeout: 20000 });
    }
  }));
  // Marks are hidden, so every boy sees the same thing: nobody can tell from the page that he found the key.
  const said = await Promise.all(boys.map(b => b.locator('#answerStatus').innerText()));
  expect(new Set(said).size, said.join(' | ')).toBe(1);
  await shot(boys[0], 'boy-exact-answer-marks-hidden-says-only-Sent');
  await expect.poll(async () => Object.values(await read('responses/' + launchId) || {}).filter((r: any) => r && r[1]).length, { timeout: 30000 }).toBe(6);
  for (let i = 0; i < 6; i++) {
    const r = (await read(`responses/${launchId}/${await idOf(boysData[i].name)}`))[1];
    expect(!!r.pending, `"${Q2[i]}" waiting`).toBe(i >= 3);
    expect(r.points, `"${Q2[i]}" points`).toBe(i < 3 ? 1 : 0);
    expect(r.adjusted, 'marked by the quiz function, not by a teacher').toBe(false);
  }
  await expect(teacher.locator('#freeTextLeft')).toContainText('8', { timeout: 20000 });   // Q1: 5 waiting, Q2: 3 waiting
  await shot(teacher, 'teacher-live-grid-exact-answers-already-right');
});

test('2. from the Q2 column: Mark this question opens on the first boy left, "3 of 6 marked"; arrows and arrow keys move', async () => {
  await teacher.locator('#liveGrid th.qhead', { hasText: 'Q2' }).click();
  await expect(teacher.locator('#markQuestionBtn')).toContainText('Mark this question (3 left)');
  // The three close answers are waiting for the teacher: they are not counted as wrong, and none is named as a wrong answer.
  const results = teacher.locator('#qResultsModal');
  await expect(results.locator('.qr-stat.good b')).toHaveText('3');
  await expect(results.locator('.qr-stat.bad b')).toHaveText('0');
  await expect(results.locator('.qr-stat.wait')).toHaveText('3waiting for you (50%)');
  await expect(results.locator('.qr-wrong')).toHaveText('No answer is marked wrong so far.');
  await shot(teacher, 'teacher-Q2-results-3-waiting-not-wrong');
  await teacher.locator('#markQuestionBtn').click();
  await expect(modal()).toBeVisible();
  await expect(teacher.locator('#markQCount')).toHaveText('3 of 6 marked');
  await expect(teacher.locator('#markQQuestion')).toHaveText('How many malachim came to heal Avraham?');
  await expect(teacher.locator('#markQKey')).toHaveText('one');
  await expect(teacher.locator('#markQAnswer')).toHaveText('ones');
  await expect(teacher.locator('#markQResult')).toHaveText('Waiting for you to mark it');
  await shot(teacher, 'mark-window-3-of-6-marked');
  await teacher.keyboard.press('ArrowLeft');
  await expect(teacher.locator('#markQPlace')).toHaveText('Boy 3 of 6');
  await expect(teacher.locator('#markQResult')).toHaveText('✓ Correct (same as the answer key)');
  await shot(teacher, 'left-arrow-key-shows-a-boy-that-marked-itself');
  await teacher.keyboard.press('ArrowRight');
  await teacher.locator('#markQNext').click();
  await expect(teacher.locator('#markQPlace')).toHaveText('Boy 5 of 6');
  await teacher.locator('#markQPrev').click();
  await expect(teacher.locator('#markQAnswer')).toHaveText('ones');
  // It fits: every part is inside the window and nothing sits on anything else, on three screen sizes.
  for (const [w, h] of [[1366, 768], [1280, 720], [1024, 600]]) {
    await teacher.setViewportSize({ width: w, height: h });
    const bad = await evalT(() => {
      const box = document.getElementById('markQuestionBox')!, r = (e: Element) => e.getBoundingClientRect(), out: string[] = [], b = r(box);
      if (b.top < 0 || b.left < 0 || b.bottom > innerHeight || b.right > innerWidth) out.push('window off screen');
      if (box.scrollWidth > box.clientWidth + 1 || box.scrollHeight > box.clientHeight + 1) out.push('window content spills');
      // Nothing from the rest of the page (the class bar above all) lies on top of the window's title, count or buttons.
      for (const e of [...box.querySelectorAll('h2,#markQCount,button,input,.mq-part')].filter(e => (e as HTMLElement).offsetParent)) { const q = r(e); for (const [x, y] of [[q.left + 4, q.top + 4], [q.left + q.width / 2, q.top + q.height / 2], [q.right - 4, q.bottom - 4]]) { const top = document.elementFromPoint(x, y); if (!top || !box.contains(top)) { out.push((e.id || e.textContent) + ' is covered'); break; } } }
      const mid = document.querySelector('.mq-body')!; if (mid.scrollHeight > mid.clientHeight + 1) out.push('the short question needs scrolling');
      const parts = [...box.children].map(r);
      for (let i = 1; i < parts.length; i++) if (parts[i].top < parts[i - 1].bottom - 1) out.push('rows overlap ' + i);
      const ctl = [...box.querySelectorAll('button,input')].filter(e => (e as HTMLElement).offsetParent && !e.closest('.mq-body')).map(e => [e.id || e.textContent, r(e)] as [string, DOMRect]);
      ctl.forEach(([x, p], i) => ctl.slice(i + 1).forEach(([y, q]) => { if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) out.push(x + ' over ' + y); }));
      return out;
    });
    expect(bad, `${w}x${h}`).toEqual([]);
    if (w === 1024) await shot(teacher, 'mark-window-on-a-small-Chromebook-size');
    if (w === 1280) await shot(teacher, 'mark-window-1280x720');
  }
  await teacher.setViewportSize({ width: 1366, height: 768 });
});

test('3. Incorrect, points and Correct each jump to the next boy left, until all are marked', async () => {
  await teacher.locator('#markQWrong').click();
  await expect(teacher.locator('#markQAnswer')).toHaveText('won', { timeout: 20000 });
  await expect(teacher.locator('#markQCount')).toHaveText('4 of 6 marked');
  await shot(teacher, 'after-Mark-Incorrect-jumped-to-next-boy-4-of-6');
  await teacher.locator('#markQPoints').fill('0.5');
  await teacher.locator('#markQGive').click();
  await expect(teacher.locator('#markQAnswer')).toHaveText('only 1', { timeout: 20000 });
  await expect(teacher.locator('#markQCount')).toHaveText('5 of 6 marked');
  await teacher.locator('#markQRight').click();
  await expect(teacher.locator('#markQCount')).toHaveText('6 of 6 marked', { timeout: 20000 });
  await expect(teacher.locator('#markQStatus')).toContainText('Every answer to this question is marked');
  await shot(teacher, 'all-6-of-6-marked');
  const pts = []; for (const b of boysData) pts.push((await read(`responses/${launchId}/${await idOf(b.name)}/1`)).points);
  expect(pts).toEqual([1, 1, 1, 0, 0.5, 1]);
  await teacher.keyboard.press('Escape');
  await expect(modal()).toBeHidden();
  await expect(teacher.locator('#freeTextLeft')).toContainText('5');
});

test('4. the single-answer window still opens from one box and still marks one answer', async () => {
  await teacher.locator('#liveGrid tbody tr', { hasText: boysData[1].name }).locator('td.cell').first().click();
  const one = teacher.locator('#answerModal');
  await expect(one).toBeVisible();
  await expect(one).toContainText('Review answer');
  await expect(one).toContainText('He was kind.');
  await expect(one).toContainText('Waiting for you to mark it');
  await shot(teacher, 'single-answer-window-unchanged');
  await one.getByRole('button', { name: 'Mark Correct' }).click();
  await expect(one).toBeHidden({ timeout: 20000 });
  await expect(teacher.locator('#freeTextLeft')).toContainText('4', { timeout: 20000 });
});

test('5. a matching answer that was already waiting marks itself when the teacher opens the Quiz Center; teacher marks stay', async () => {
  // Put back what the old quiz function used to save: the exact answer, but waiting. And one exact answer a teacher marked wrong.
  const [first, second] = [await idOf(boysData[0].name), await idOf(boysData[1].name)];
  await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
  await evalT(async ({ base, first, second }) => {
    const db = (window as any).firebase.database();
    await db.ref(`${base}/${first}/0`).update({ pending: true, points: 0, correct: false, originalPoints: 0, originalCorrect: false, autoMarked: null });
    await db.ref(`${base}/${second}/1`).update({ points: 0, correct: false, adjusted: true });
  }, { base: `${QROOT}/responses/${launchId}`, first, second });
  await openTeacher();
  await teacher.evaluate(`showTab('results');openResultsLaunch(${JSON.stringify(launchId)})`);
  await expect.poll(async () => { const r = (await read(`responses/${launchId}/${first}`))[0]; return [!!r.pending, r.points, r.autoMarked === true]; }, { timeout: 30000 }).toEqual([false, 1, true]);
  const kept = (await read(`responses/${launchId}/${second}`))[1];
  expect([kept.points, kept.adjusted]).toEqual([0, true]);
  await expect(teacher.locator('#markLeftBanner')).toContainText('4 typed answers left to mark', { timeout: 20000 });
  await shot(teacher, 'reports-Q1-shows-how-many-are-left-to-mark');
});

test('6. Reports: the Q1 heading opens Mark this question too', async () => {
  await teacher.locator('#resultsTable th.mark-th button', { hasText: 'Q1' }).click();
  await expect(modal()).toBeVisible();
  await expect(teacher.locator('#markQCount')).toHaveText('2 of 6 marked');
  await expect(teacher.locator('#markQAnswer')).toHaveText('He liked guests');
  await teacher.locator('#markQRight').click();
  await expect(teacher.locator('#markQAnswer')).toHaveText('He was happy', { timeout: 20000 });
  await expect(teacher.locator('#markQCount')).toHaveText('3 of 6 marked');
  await shot(teacher, 'reports-mark-window-after-one-more-marked');
  await teacher.getByRole('button', { name: 'Close', exact: true }).and(teacher.locator('.mq-close')).click();
  await expect(modal()).toBeHidden();
});
