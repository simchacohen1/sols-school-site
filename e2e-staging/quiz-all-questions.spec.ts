import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Quiz control: all 29 questions in ONE table that scrolls sideways, with the names (left) and Score (right) fixed and the
// Q1–Q10 buttons as quick jumps only. The 11 fictional boys and their answers exist only in this browser page; the one saved
// quiz is in the run's own temporary class and is removed at the end.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="quiz-all-questions.spec.ts"
const SITE = String(process.env.FTT_ALLQ_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_ALLQ_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ALLQ_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_ALLQ_CLASS must be your own temporary TEST-… class.');
const SHOTS = process.env.FTT_ALLQ_SHOTS || path.join('staging-results', 'quiz-all-questions');
fs.mkdirSync(SHOTS, { recursive: true });
const teacherAccount = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (name: string) => { n += 1; await teacher.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
test.describe.configure({ mode: 'serial' });
test.setTimeout(4 * 60 * 1000);
test.skip(!SITE || !CLASS || !teacherAccount, 'NOT VERIFIED: set FTT_ALLQ_PREVIEW, FTT_ALLQ_CLASS and the fictional staging credentials');

const QROOT = 'b3Quiz/classes/' + CLASS;
let ctx: BrowserContext, teacher: Page;
const ev = (js: string) => teacher.evaluate(js) as Promise<any>;
const fake = (nq: number) => teacher.evaluate(nq => (0, eval)(`(function(nq){
  const words = [['Where was Avraham sitting?', ['At the opening of the tent', 'Under a palm tree', 'On a camel', 'By the well']], ['How many guests came?', ['Three', 'Two', 'Four', 'Ten']], ['What did Avraham run to bring?', ['A calf', 'A dove', 'A fish', 'A goat']]];
  const qs = [], t = {}, r = {}, st = {};
  for (let i = 0; i < nq; i++) { qs.push({ q: words[i % 3][0], type: 'mc', choices: words[i % 3][1], correctIndex: 0 }); st[i] = { open: i < 12 }; }
  for (let b = 1; b <= 11; b++) { const id = 'demo_boy_' + String(b).padStart(2, '0'), name = 'Demo Boy ' + String(b).padStart(2, '0'); t[id] = true; roster[id] = { name }; r[id] = {};
    for (let k = 0; k < Math.min(nq, 15 + b); k++) { const m = (b * 7 + k * 3) % 5; r[id][k] = { type: 'mc', choiceIndex: m === 0 ? 1 : m === 1 ? 2 : 0, points: m < 2 ? 0 : 1, correct: m >= 2, name }; } }
  liveLaunch.quizSnapshot = { title: 'Vayeira review', questions: qs }; liveLaunch.targetStudents = t; liveLaunch.questionStates = st; liveResponses = r; currentQ = 0; gridView = 0; gridJumpLeft = -1;
  renderLive(); renderLiveGrid(true); document.getElementById('liveGrid').parentElement.scrollLeft = 0;
})(${nq})`), nq);
// What a teacher sees: which question columns are fully between the two fixed columns, and where those columns are.
const look = () => teacher.evaluate(() => {
  const table = document.getElementById('liveGrid')!, wrap = table.parentElement!, W = wrap.getBoundingClientRect(), r = (e: Element) => e.getBoundingClientRect();
  const name = r(table.querySelector('tbody td.stname')!), score = r(table.querySelector('tbody td.live-mark')!), headName = r(table.querySelector('th.stcol')!), headScore = r(table.querySelector('th.scorecol')!), footScore = r(table.querySelector('tfoot td.scorecol')!);
  const heads = [...table.querySelectorAll('th.qhead')], seen = heads.map((h, i) => [i + 1, r(h)] as [number, DOMRect]).filter(([, b]) => b.left >= name.right - 1 && b.right <= score.left + 1).map(x => x[0]);
  // Nothing shows through the fixed columns: the top thing at their edges and middle is that column itself.
  const rows = [...table.querySelectorAll('tbody tr')].slice(0, 3), through: string[] = [];
  rows.forEach((tr, i) => { const nm = tr.querySelector('td.stname')!, sc = tr.querySelector('td.live-mark')!; for (const [e, tag] of [[nm, 'name'], [sc, 'score']] as [Element, string][]) { const b = r(e); for (const x of [b.left + 2, b.left + b.width / 2, b.right - 2]) { const top = document.elementFromPoint(x, b.top + b.height / 2); if (!top || !(top === e || e.contains(top))) through.push(tag + ' row ' + (i + 1)); } } });
  return { total: heads.length, seen, scroll: wrap.scrollLeft, max: wrap.scrollWidth - wrap.clientWidth, nameLeft: Math.round(name.left - W.left), headNameLeft: Math.round(headName.left - W.left), scoreRight: Math.round(W.right - score.right), headScoreRight: Math.round(W.right - headScore.right), footScoreRight: Math.round(W.right - footScore.right), through,
    pageW: document.documentElement.scrollWidth - innerWidth, pageH: document.documentElement.scrollHeight - innerHeight };
});
const jump = (q: string) => teacher.locator('#questionStrip button', { hasText: q }).click();
const active = () => teacher.locator('#questionStrip button.active');

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); teacher = await ctx.newPage();
  teacher.on('dialog', d => d.accept().catch(() => undefined));
  teacher.on('pageerror', e => console.log('PAGE-JS-ERROR', String(e).slice(0, 300)));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  await teacher.evaluate(async ({ root, cls }) => {
    const db = (window as any).firebase.database();
    await db.ref(root + '/launches/allq1').set({ quizId: 'allq', classId: cls, createdAt: Date.now(), startedAt: Date.now(), started: true, mode: 'test', activeQuestion: 0, questionStates: { 0: { open: true } }, quizSnapshot: { title: 'Vayeira review', questions: [{ q: 'Where was Avraham sitting?', choices: ['At the tent', 'By the well'], correctIndex: 0 }] } });
    await db.ref(root + '/settings/activeLaunchByClass/' + cls).set('allq1');
  }, { root: QROOT, cls: CLASS });
  await teacher.waitForFunction(`!!(allLaunches && allLaunches.allq1)`, null, { timeout: 30000 });
  await ev(`showTab('live');selectRunning('allq1')`);
  await teacher.waitForFunction(`activeLaunchId === 'allq1' && !!liveLaunch`, null, { timeout: 30000 });
});
test.afterAll(async () => {
  await teacher?.evaluate(async root => { const db = (window as any).firebase.database(); await db.ref(root + '/launches/allq1').remove(); await db.ref(root + '/settings').remove(); }, QROOT).catch(() => undefined);
  await ctx?.close();
});

test('1. all 29 questions are in one table; names and Score stay put at the start, middle and end', async () => {
  for (const [w, h] of [[1366, 768], [1280, 720], [1024, 768]]) {
    await teacher.setViewportSize({ width: w, height: h }); await fake(29); await teacher.waitForTimeout(500);
    const start = await look();
    expect(start.total).toBe(29); expect(start.seen[0], `${w}: starts at Q1`).toBe(1); expect(start.max, 'it scrolls sideways').toBeGreaterThan(50);
    await shot(`all-questions-${w}-start`);
    const box = teacher.locator('.wq-responses .grid-wrap');
    await box.evaluate(e => { e.scrollLeft = (e.scrollWidth - e.clientWidth) / 2; }); await teacher.waitForTimeout(200);
    const mid = await look(); await shot(`all-questions-${w}-middle`);
    await box.evaluate(e => { e.scrollLeft = e.scrollWidth; }); await teacher.waitForTimeout(200);
    const end = await look(); await shot(`all-questions-${w}-end`);
    expect(end.seen.at(-1), `${w}: ends at Q29`).toBe(29);
    for (const m of [start, mid, end]) {
      expect(m.through, `${w}: nothing shows through the fixed columns`).toEqual([]);
      expect([m.nameLeft, m.headNameLeft, m.scoreRight, m.headScoreRight, m.footScoreRight], `${w}: fixed columns do not move`).toEqual([start.nameLeft, start.headNameLeft, start.scoreRight, start.headScoreRight, start.footScoreRight]);
      expect(m.nameLeft).toBeLessThanOrEqual(5); expect(m.scoreRight).toBeLessThanOrEqual(5);
      expect(m.pageW, 'the page itself never scrolls sideways').toBeLessThanOrEqual(1);
      if (w > 1100) expect(m.pageH, 'the page itself never scrolls down').toBeLessThanOrEqual(1);
    }
  }
  await teacher.setViewportSize({ width: 1366, height: 768 });
});

test('2. the Q1–Q10 buttons only jump along the table; Next brings the current question into view; new answers do not move it', async () => {
  await fake(29); await teacher.waitForTimeout(300);
  await expect(teacher.locator('#questionStrip button')).toHaveText(['Q1–Q10', 'Q11–Q20', 'Q21–Q29']);
  await jump('Q11'); await teacher.waitForTimeout(250);
  expect((await look()).seen[0]).toBe(11); await expect(active()).toHaveText('Q11–Q20');
  await expect(teacher.locator('#liveQShort')).toHaveText('Q1 of 29'); await expect(teacher.locator('#openBtn')).toContainText('Q1');
  await shot('jumped-to-Q11-current-question-is-still-Q1');
  const at = (await look()).scroll;
  await ev(`liveResponses.demo_boy_01[20] = { type: 'mc', choiceIndex: 0, points: 1, correct: true }; renderLiveGrid(true)`);
  expect(Math.abs((await look()).scroll - at), 'a new answer does not move the table').toBeLessThan(2);
  await jump('Q21'); await teacher.waitForTimeout(250);
  expect((await look()).seen).toContain(29); await expect(active()).toHaveText('Q21–Q29');
  await teacher.locator('.wq-responses .grid-wrap').evaluate(e => { e.scrollLeft = 0; });
  await expect(active()).toHaveText('Q1–Q10');
  for (let i = 0; i < 20; i++) await teacher.locator('.wq-qstrip').getByRole('button', { name: /Next/ }).click();
  await expect(teacher.locator('#liveQShort')).toHaveText('Q21 of 29');
  await teacher.waitForTimeout(250); expect((await look()).seen).toContain(21);
  // "Select" ticks the group in view, never questions he cannot see.
  await jump('Q11'); await teacher.waitForTimeout(250); await teacher.locator('#gridSelectBox').check();
  expect(await ev('selectedQuestions()')).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  await teacher.locator('#gridSelectBox').uncheck();
});
