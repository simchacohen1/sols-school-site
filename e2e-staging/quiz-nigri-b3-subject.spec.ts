import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// B3 "Send marks to Nigri": the suggested Nigri subject is shown before the first send and can be changed; the last question shows the subject
// and the date; late boys go under the first mark's subject. YOUR OWN temporary class (never TEST-ALEF / TEST-BEIS), a teacher and two fictional
// boys. In this browser only, the class is given the Nigri class "B3 ET". Nigri is an in-page stand-in: nothing real is ever sent.
const SITE = String(process.env.FTT_B3SUBJ_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_B3SUBJ_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_B3SUBJ_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_B3SUBJ_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_B3SUBJ_SHOTS || path.join('staging-results', 'quiz-nigri-b3-subject');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);
test.skip(!SITE || !CLASS || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_B3SUBJ_PREVIEW, FTT_B3SUBJ_CLASS and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + CLASS, QUIZ = 'subject-quiz';
const lastFirst = (name: string) => name.split(' ').reverse().join(' ');
const said: string[] = [];
let teacher: Page, n = 0, ids: string[] = [], refuse = false;
const shot = async (name: string) => { n += 1; await teacher.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const run = <T,>(fn: (a: any) => T | Promise<T>, arg?: any) => teacher.evaluate(fn as any, arg) as Promise<T>;
const sent = () => run(() => (window as any).__nigriSent.map((b: any) => ({ topic: b.topic, topic_id: b.topic_id, class_section: b.class_section, test_name: b.test_name, date: b.date, boys: b.students.map((s: any) => s.name) }))) as Promise<any[]>;
const saved = () => run(async ({ root, id }) => (await (window as any).firebase.database().ref(root + '/launches/' + id).once('value')).val(), { root: QROOT, id: QUIZ }) as Promise<any>;
const box = () => teacher.locator('#fttNigriTopicDialog'), send = () => teacher.locator('#resultsNigriBtn');

test.beforeAll(async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.route('**/weekly-nigri-roster.js*', r => r.fulfill({ contentType: 'application/javascript', body: 'window.WEEKLY_NIGRI_ROSTER = ' + JSON.stringify({
    rosters: { [CLASS]: ['fic_one', 'fic_two'] }, names: { fic_one: lastFirst(students[0].name), fic_two: lastFirst(students[1].name) }, classSections: { [CLASS]: 'B3 ET' }, classTitles: {} }) + ';' }));
  await ctx.addInitScript(() => {
    (window as any).__nigriSent = [];
    (window as any).B3NigriGate = { ready: Promise.resolve({ allowed: true, reason: 'teacher' }) };
    (window as any).NigriConnect = { ready: Promise.resolve({ role: 'teacher', saved: true }), state: { role: 'teacher', saved: true, ready: true }, cannotSync: async () => null, ensureConnected: async () => null, onChange: () => {},
      sendMarks: async (body: any) => { (window as any).__nigriSent.push(JSON.parse(JSON.stringify(body))); return { via: 'teacher', response: { ok: true, status: 200, json: async () => ({ status: 'success', test_id: 'MOCK-' + (window as any).__nigriSent.length, results: [] }) } }; } };
  });
  teacher = await ctx.newPage();
  teacher.on('dialog', d => { said.push(d.message()); console.log('DIALOG:', d.message().slice(0, 300)); (refuse ? d.dismiss() : d.accept()).catch(() => undefined); });
  teacher.on('pageerror', e => console.log('PAGE-JS-ERROR', String(e).slice(0, 300)));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await expect.poll(async () => (ids = await teacher.evaluate(`${JSON.stringify(students.map(s => s.name))}.map(n => Object.keys(roster).find(k => roster[k] && roster[k].name === n) || '')`) as string[]).filter(Boolean).length, { timeout: 60000 }).toBe(2);
  // An ended Translation quiz from Mon, Dec 14, 2026. Only the first boy has taken it.
  await run(async ({ root, cls, id, a, na }) => {
    const db = (window as any).firebase.database(), at = new Date(2026, 11, 14, 10).getTime();
    await db.ref(root + '/launches/' + id).set({ quizId: 'subj1', classId: cls, createdAt: at, started: false, endedAt: at + 1000, mode: 'self', showScore: false, attemptGroupId: id, attemptNumber: 1,
      quizSnapshot: { title: 'Subject quiz', skillType: 'translation', questions: [{ q: 'First question?', choices: ['Right', 'Wrong'], correctIndex: 0, skillType: 'translation' }] } });
    await db.ref(root + '/responses/' + id + '/' + a).set({ 0: { choiceIndex: 0, correct: true, points: 1, name: na, submittedAt: at } });
    await db.ref(root + '/completions/' + id + '/' + a).set({ completedAt: at, name: na, correct: 1, answered: 1, total: 1, pct: 100 });
  }, { root: QROOT, cls: CLASS, id: QUIZ, a: ids[0], na: students[0].name });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(`typeof allLaunches === 'object' && !!allLaunches['${QUIZ}'] && typeof roster === 'object' && !!roster[${JSON.stringify(ids[1])}]`, null, { timeout: 60000 });
  await teacher.evaluate(`showTab('results');openResultsLaunch('${QUIZ}')`);
});
test.afterAll(async () => { await teacher?.context().close().catch(() => undefined); });   // the class and all it wrote are deleted by the caller

test('1. the suggested subject is shown, already chosen, with the class and the quiz date; Cancel and Escape send nothing', async () => {
  await expect(send()).toBeEnabled({ timeout: 30000 });
  await send().click();
  await expect(teacher.locator('#fttNigriTopicSelect')).toHaveValue('Chumash Translation');
  await expect(box()).toContainText('“Subject quiz” (B3 ET, Mon, Dec 14, 2026)');
  expect(await box().locator('option').allInnerTexts()).toEqual(['Choose a subject…', 'Shoroshim', 'Chumash Comprehension', 'Chumash Translation', 'Chumash Havana', 'Chumash', 'Chumash-Rashi', 'Chumash-HW', 'Halacha-Yahadus', 'Parsha']);
  await shot('suggested-subject-already-chosen-and-can-be-changed');
  await box().getByRole('button', { name: 'Cancel' }).click();
  await expect(box()).toHaveCount(0);
  await expect(teacher.locator('#resultsNigriStatus')).toContainText('Nothing was sent');
  await send().click(); await expect(box()).toBeVisible(); await teacher.keyboard.press('Escape'); await expect(box()).toHaveCount(0);
  expect(await sent()).toEqual([]);
});

test('2. the last question shows the subject and the date; saying no there sends and saves nothing', async () => {
  refuse = true; said.length = 0;
  await send().click(); await teacher.locator('#fttNigriTopicSelect').selectOption('Parsha');
  await box().getByRole('button', { name: 'Use this subject' }).click();
  await expect.poll(() => said.length).toBe(1);
  expect(said[0]).toContain('Nigri subject: Parsha\nDate in Nigri: Mon, Dec 14, 2026 (the day the quiz was given)');
  refuse = false;
  expect(await sent()).toEqual([]);
  const l = await saved(); expect([l.nigriTopic, l.nigriMarks, l.nigriMarksEntry]).toEqual([undefined, undefined, undefined]);
});

test('3. the subject he changed to is what Nigri gets; the quiz itself keeps its own subject; pressing again sends nothing', async () => {
  await send().click();
  await expect(teacher.locator('#fttNigriTopicSelect')).toHaveValue('Chumash Translation');
  await teacher.locator('#fttNigriTopicSelect').selectOption('Parsha');
  await box().getByRole('button', { name: 'Use this subject' }).click();
  await expect(teacher.locator('#resultsNigriStatus')).toContainText('Sent 1 mark', { timeout: 30000 });
  expect(await sent()).toEqual([{ topic: 'Parsha', class_section: 'B3 ET', test_name: 'Subject quiz', date: '2026-12-14', boys: [lastFirst(students[0].name)] }]);
  const l = await saved(); expect([l.nigriTopic, l.quizSnapshot.skillType]).toEqual(['Parsha', 'translation']);
  await shot('sent-under-the-subject-he-chose');
  said.length = 0; await send().click();
  await expect.poll(() => said.join(' ')).toContain('already in Nigri, so nothing new was sent');
  await expect(box()).toHaveCount(0); expect((await sent()).length).toBe(1);
});

test('4. a boy who finishes late goes in the follow-up mark under the first subject, without being asked, and the last question says why', async () => {
  await run(async ({ root, id, b, nb }) => {
    const db = (window as any).firebase.database(), at = Date.now();
    await db.ref(root + '/responses/' + id + '/' + b).set({ 0: { choiceIndex: 0, correct: true, points: 1, name: nb, submittedAt: at } });
    await db.ref(root + '/completions/' + id + '/' + b).set({ completedAt: at, name: nb, correct: 1, answered: 1, total: 1, pct: 100 });
    await (window as any).refreshQuizLaunch(id);
  }, { root: QROOT, id: QUIZ, b: ids[1], nb: students[1].name });
  await expect(send()).toHaveText('Send marks to Nigri (1)', { timeout: 20000 });
  said.length = 0; await send().click();
  await expect(teacher.locator('#resultsNigriStatus')).toContainText('MOCK-2', { timeout: 30000 });
  await expect(box()).toHaveCount(0);
  expect(said.at(-1)).toContain('Nigri subject: Parsha (the same as the first mark, so this quiz stays under one subject');
  expect(said.at(-1)).toContain('(today; the quiz was given Mon, Dec 14, 2026)');
  const all = await sent(); expect([all.length, all[1].topic, all[1].test_name, all[1].boys]).toEqual([2, 'Parsha', 'Subject quiz (late boys)', [lastFirst(students[1].name)]]);
  const l = await saved(); expect([l.nigriMarks[ids[0]].testId, l.nigriMarks[ids[1]].testId]).toEqual(['MOCK-1', 'MOCK-2']);
  await shot('late-boy-sent-under-the-same-subject');
});
