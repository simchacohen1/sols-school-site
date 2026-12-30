import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// "3 typed answers left to mark", but the teacher cannot find them (#1686): they are in a make-up, while the page shows the original.
// Runs in YOUR OWN temporary class (never TEST-ALEF / TEST-BEIS) with a teacher and two fictional boys. The three tries and their answers are
// written the way the page and the quiz function save them. Nigri is an in-page stand-in: nothing real is ever sent.
const SITE = String(process.env.FTT_FIND_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_FIND_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_FIND_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_FIND_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_FIND_SHOTS || path.join('staging-results', 'quiz-find-typed-answers');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);
test.skip(!SITE || !CLASS || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_FIND_PREVIEW, FTT_FIND_CLASS and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + CLASS;
let teacher: Page, n = 0, ids: string[] = [];
const shot = async (name: string) => { n += 1; await teacher.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const run = <T,>(fn: (a: any) => T | Promise<T>, arg?: any) => teacher.evaluate(fn as any, arg) as Promise<T>;
const results = (id: string) => teacher.evaluate(`showTab('results');openResultsLaunch(${JSON.stringify(id)})`);
const row = (name: string, where: string) => teacher.locator('#fttPendingAnswers .pending-answer', { hasText: name }).filter({ hasText: where });

test.beforeAll(async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => {
    (window as any).__nigriSent = [];
    (window as any).B3NigriGate = { ready: Promise.resolve({ allowed: true, reason: 'teacher' }) };
    (window as any).NigriConnect = { ready: Promise.resolve({ role: 'teacher', saved: true }), state: { role: 'teacher', saved: true, ready: true }, cannotSync: async () => null, ensureConnected: async () => null, onChange: () => {},
      sendMarks: async (body: any) => { (window as any).__nigriSent.push(JSON.parse(JSON.stringify(body))); return { via: 'teacher', response: { ok: true, status: 200, json: async () => ({ status: 'success', test_id: 'MOCK-1', results: [] }) } }; } };
  });
  teacher = await ctx.newPage();
  teacher.on('dialog', d => { console.log('DIALOG:', d.message().slice(0, 300)); d.accept().catch(() => undefined); });
  teacher.on('pageerror', e => console.log('PAGE-JS-ERROR', String(e).slice(0, 300)));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await expect.poll(async () => (ids = await teacher.evaluate(`${JSON.stringify(students.map(s => s.name))}.map(n => Object.keys(roster).find(k => roster[k] && roster[k].name === n) || '')`) as string[]).filter(Boolean).length, { timeout: 60000 }).toBe(2);
  await run(async ({ root, cls, a, b, na, nb }) => {
    const db = (window as any).firebase.database(), now = Date.now();
    const snap = { title: 'Find the typed answers', skillType: 'comprehension', questions: [0, 1, 2].map(i => ({ type: 'freetext', q: 'Typed question ' + (i + 1) + '?', modelAnswer: 'Model answer ' + (i + 1), skillType: 'comprehension' })) };
    const base = (id: string, at: number, extra: any) => Object.assign({ quizId: 'find1', quizSnapshot: snap, classId: cls, createdAt: at, started: false, endedAt: at + 1000, mode: 'self', showScore: false, attemptGroupId: id, attemptNumber: 1 }, extra);
    const ans = (name: string, marked: boolean, i: number) => ({ type: 'freetext', answer: { text: 'Fictional answer ' + (i + 1) }, choiceIndex: -1, points: marked ? 1 : 0, originalPoints: 0, correct: marked, originalCorrect: false, ...(marked ? { adjusted: true } : { pending: true }), name, submittedAt: now });
    const three = (name: string, marks: boolean[]) => Object.fromEntries(marks.map((m, i) => [i, ans(name, m, i)]));
    const put = async (id: string, launch: any, resp: any, done: any) => { await db.ref(root + '/launches/' + id).set(launch); await db.ref(root + '/responses/' + id).set(resp); await db.ref(root + '/completions/' + id).set(done); };
    const fin = (name: string) => ({ completedAt: now, name, correct: 0, answered: 3, total: 3, pct: 0 });
    // Case 1: the original is fully marked; boy B's make-up has three waiting answers. (No shared attempt group: exactly how "Make-up" saves it.)
    await put('find-orig', base('find-orig', now - 9e5, {}), { [a]: three(na, [true, true, true]) }, { [a]: fin(na) });
    await put('find-makeup', base('find-makeup', now - 8e5, { targetStudents: { [b]: true }, deliveryType: 'makeup', makeupOf: 'find-orig', note: 'Make-up' }), { [b]: three(nb, [false, false, false]) }, { [b]: fin(nb) });
    // Case 2: boy A has a waiting answer in the original AND a finished retake with one waiting: only the retake counts.
    await put('two-orig', base('two-orig', now - 7e5, {}), { [a]: three(na, [false, true, true]) }, { [a]: fin(na) });
    await put('two-retake', base('two-retake', now - 6e5, { targetStudents: { [a]: true }, retakeOf: 'two-orig', attemptGroupId: 'two-orig', attemptNumber: 2 }), { [a]: three(na, [true, true, false]) }, { [a]: fin(na) });
  }, { root: QROOT, cls: CLASS, a: ids[0], b: ids[1], na: students[0].name, nb: students[1].name });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(`typeof allLaunches === 'object' && !!allLaunches['find-makeup'] && !!allLaunches['two-retake'] && typeof roster === 'object' && !!roster[${JSON.stringify(ids[1])}]`, null, { timeout: 60000 });
});
test.afterAll(async () => { await teacher?.context().close().catch(() => undefined); });   // the class and all it wrote are deleted by the caller

test('1. the original quiz shows no waiting answer, the send is stopped by three, and the page says they are in a make-up', async () => {
  await results('find-orig');
  const send = teacher.locator('#resultsNigriBtn');
  await expect(send).toHaveAttribute('title', /3 typed answers left to mark/, { timeout: 30000 });
  await expect(send).toBeDisabled();
  await expect(teacher.locator('#resultsTable td.pending')).toHaveCount(0);   // the owner's report: nothing to find in the table
  await expect(teacher.locator('#markLeftBanner')).toContainText('3 typed answers left to mark. Some are in another try of this quiz (make-up).');
  await expect(teacher.locator('#resultsNigriPending')).toHaveText('Show the 3 typed answers to mark');
  await shot('original-open-says-three-are-in-the-make-up');
});

test('2. the list names the boy, the try and each question, fits the window, and Escape closes it without marking', async () => {
  await teacher.locator('#markLeftBanner button').click();
  const list = teacher.locator('#fttPendingAnswers');
  await expect(list.locator('h2')).toHaveText('3 typed answers left to mark');
  for (const q of [1, 2, 3]) await expect(row(students[1].name, 'Make-Up · Question ' + q)).toBeVisible();
  const box = (await list.locator('.modal-box').boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(768);
  await shot('list-of-the-three-answers-with-make-up-and-question');
  await teacher.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  expect(await run(async ({ root, b }) => Object.values((await (window as any).firebase.database().ref(root + '/responses/find-makeup/' + b).once('value')).val()).filter((r: any) => r.pending === true).length, { root: QROOT, b: ids[1] })).toBe(3);
});

test('3. "Mark it" opens that very answer; the list counts down; the send opens only after the last one', async () => {
  await teacher.locator('#resultsNigriPending').click();
  const list = teacher.locator('#fttPendingAnswers'), modal = teacher.locator('#answerModal');
  await row(students[1].name, 'Question 2').getByRole('button').click();
  await expect(modal).toContainText('Fictional answer 2'); await expect(modal).toContainText('Waiting for you to mark it');
  await shot('mark-it-opens-question-2-of-the-make-up');
  await modal.getByRole('button', { name: 'Mark Correct' }).click();
  await expect(list.locator('h2')).toHaveText('2 typed answers left to mark', { timeout: 20000 });
  await expect(row(students[1].name, 'Question 2')).toHaveCount(0);
  await expect(teacher.locator('#resultsNigriBtn')).toBeDisabled();
  await row(students[1].name, 'Question 1').getByRole('button').click();
  await modal.getByRole('button', { name: 'Mark Incorrect' }).click();
  await expect(list.locator('h2')).toHaveText('1 typed answer left to mark', { timeout: 20000 });
  await row(students[1].name, 'Question 3').getByRole('button').click();
  await modal.getByRole('button', { name: 'Mark Correct' }).click();
  await expect(list.locator('h2')).toHaveText('Every typed answer is marked', { timeout: 20000 });
  await shot('list-says-every-typed-answer-is-marked');
  await list.getByRole('button', { name: 'Close' }).click();
  await expect(teacher.locator('#resultsNigriBtn')).toBeEnabled();
  await expect(teacher.locator('#resultsNigriPending')).toBeHidden();
  const saved = await run(async ({ root, b }) => (await (window as any).firebase.database().ref(root + '/responses/find-makeup/' + b).once('value')).val(), { root: QROOT, b: ids[1] }) as any;
  expect([0, 1, 2].map(i => [saved[i].points, !!saved[i].pending, saved[i].answer.text])).toEqual([[0, false, 'Fictional answer 1'], [1, false, 'Fictional answer 2'], [1, false, 'Fictional answer 3']]);
  expect(await run(() => (window as any).__nigriSent.length)).toBe(0);
});

test('4. a finished retake counts instead of the original: only its answer is listed, from either try; the old one never stops the send', async () => {
  for (const id of ['two-orig', 'two-retake']) {
    await results(id);
    await expect(teacher.locator('#resultsNigriPending')).toHaveText('Show the typed answer to mark', { timeout: 20000 });
    await teacher.locator('#resultsNigriPending').click();
    await expect(teacher.locator('#fttPendingAnswers .pending-answer')).toHaveCount(1);
    await expect(row(students[0].name, 'Retake 2 · Question 3')).toBeVisible();
    if (id === 'two-orig') await shot('retake-counts-only-its-own-answer-is-listed');
    if (id === 'two-orig') await teacher.keyboard.press('Escape');
  }
  await row(students[0].name, 'Question 3').getByRole('button').click();
  await teacher.locator('#answerModal').getByRole('button', { name: 'Mark Correct' }).click();
  await expect(teacher.locator('#fttPendingAnswers h2')).toHaveText('Every typed answer is marked', { timeout: 20000 });
  await teacher.keyboard.press('Escape');
  await results('two-orig');
  await expect(teacher.locator('#resultsNigriBtn')).toBeEnabled({ timeout: 20000 });
  await expect(teacher.locator('#markLeftBanner')).toContainText('1 typed answer left to mark in this try.');
  await expect(teacher.locator('#markLeftBanner')).toContainText('does not stop the marks');
  await shot('old-try-answer-does-not-stop-the-send');
});
