import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Quiz Center Results: an older quiz he opens is the one shown, and it stays open, although "Quiz history" is on "This Week" and there is a
// newer quiz this week. The title and date asked about before sending are the older quiz's. YOUR OWN temporary class, a teacher and two
// fictional boys; in this browser only, the class is given the Nigri class "B3 ET". Nigri is an in-page stand-in and every send is refused
// at the last question: nothing is sent, not even to the stand-in.
const SITE = String(process.env.FTT_KEEPOPEN_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_KEEPOPEN_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_KEEPOPEN_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_KEEPOPEN_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_KEEPOPEN_SHOTS || path.join('staging-results', 'quiz-results-keeps-open-quiz');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);
test.skip(!SITE || !CLASS || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_KEEPOPEN_PREVIEW, FTT_KEEPOPEN_CLASS and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + CLASS, OLD = 'older-quiz', NEW = 'newer-quiz';
const lastFirst = (name: string) => name.split(' ').reverse().join(' ');
const said: string[] = [];
let teacher: Page, n = 0, ids: string[] = [];
const shot = async (name: string) => { n += 1; await teacher.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const run = <T,>(fn: (a: any) => T | Promise<T>, arg?: any) => teacher.evaluate(fn as any, arg) as Promise<T>;
const title = () => teacher.locator('#resultsQuizTitle'), openId = () => teacher.evaluate('resultsLaunchId') as Promise<string>;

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
  teacher.on('dialog', d => { said.push(d.message()); console.log('DIALOG:', d.message().slice(0, 300)); d.dismiss().catch(() => undefined); });
  teacher.on('pageerror', e => console.log('PAGE-JS-ERROR', String(e).slice(0, 300)));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await expect.poll(async () => (ids = await teacher.evaluate(`${JSON.stringify(students.map(s => s.name))}.map(n => Object.keys(roster).find(k => roster[k] && roster[k].name === n) || '')`) as string[]).filter(Boolean).length, { timeout: 60000 }).toBe(2);
  // The older quiz is from Mon, Dec 14, 2026; the newer one is from today. Both ended, one boy took each.
  await run(async ({ root, cls, oldId, newId, a, na }) => {
    const db = (window as any).firebase.database();
    for (const [id, name, skill, at] of [[oldId, 'Older quiz', 'translation', new Date(2026, 11, 14, 10).getTime()], [newId, 'Newer quiz', 'comprehension', Date.now() - 6e4]] as any[]) {
      await db.ref(root + '/launches/' + id).set({ quizId: id, classId: cls, createdAt: at, started: false, endedAt: at + 1000, mode: 'self', showScore: true, attemptGroupId: id, attemptNumber: 1,
        quizSnapshot: { title: name, skillType: skill, questions: [{ q: 'First question?', choices: ['Right', 'Wrong'], correctIndex: 0, skillType: skill }] } });
      await db.ref(root + '/responses/' + id + '/' + a).set({ 0: { choiceIndex: 0, correct: true, points: 1, name: na, submittedAt: at } });
      await db.ref(root + '/completions/' + id + '/' + a).set({ completedAt: at, name: na, correct: 1, answered: 1, total: 1, pct: 100 });
    }
  }, { root: QROOT, cls: CLASS, oldId: OLD, newId: NEW, a: ids[0], na: students[0].name });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(`typeof allLaunches === 'object' && !!allLaunches['${OLD}'] && !!allLaunches['${NEW}'] && typeof roster === 'object' && !!roster[${JSON.stringify(ids[1])}]`, null, { timeout: 60000 });
});
test.afterAll(async () => { await teacher?.context().close().catch(() => undefined); });   // the class and all it wrote are deleted by the caller

test('1. Results on the older quiz opens the older quiz, with "This Week" still chosen', async () => {
  await teacher.evaluate(`showTab('results')`);
  await expect(teacher.locator('#resultsDateFilter')).toHaveValue('week');
  await expect(title()).toHaveText('Newer quiz', { timeout: 20000 });   // none opened yet: the newest one, as before
  // The real way there: Home, Assigned, the Results button of the older quiz.
  await teacher.evaluate(`showTab('setup')`); await teacher.locator('#quizTabGiven').click();
  await teacher.locator(`.qrow.given[data-launch-id="${OLD}"] .qrow-results`).click();
  await expect(teacher.locator('#panelResults')).toBeVisible();
  await expect(title()).toHaveText('Older quiz'); expect(await openId()).toBe(OLD);
  await expect(teacher.locator('#launchHistory .launch-item.active')).toContainText('Older quiz');
  await shot('results-opens-the-older-quiz-with-this-week-chosen');
});

test('2. new answers and a new quiz arriving do not move the page', async () => {
  await run(async ({ root, newId, b, nb }) => { await (window as any).firebase.database().ref(root + '/responses/' + newId + '/' + b).set({ 0: { choiceIndex: 1, correct: false, points: 0, name: nb, submittedAt: Date.now() } }); await (window as any).refreshQuizLaunch(newId); }, { root: QROOT, newId: NEW, b: ids[1], nb: students[1].name });
  await run(async ({ root, cls }) => { await (window as any).firebase.database().ref(root + '/launches/third-quiz').set({ quizId: 'third', classId: cls, createdAt: Date.now(), started: false, endedAt: Date.now(), mode: 'self', attemptGroupId: 'third-quiz', attemptNumber: 1, quizSnapshot: { title: 'Third quiz', skillType: 'mixed', questions: [{ q: 'Q?', choices: ['A', 'B'], correctIndex: 0 }] } }); }, { root: QROOT, cls: CLASS });
  await expect(teacher.locator('#launchHistory')).toContainText('Third quiz', { timeout: 20000 });
  await expect(title()).toHaveText('Older quiz'); expect(await openId()).toBe(OLD);
});

test('3. before sending, the subject box and the last question name the older quiz and its date; nothing is sent', async () => {
  await expect(teacher.locator('#resultsNigriBtn')).toBeEnabled({ timeout: 30000 });
  await teacher.locator('#resultsNigriBtn').click();
  const box = teacher.locator('#fttNigriTopicDialog');
  await expect(box).toContainText('“Older quiz” (B3 ET, Mon, Dec 14, 2026)');
  await expect(teacher.locator('#fttNigriTopicSelect')).toHaveValue('Chumash Translation');
  await shot('subject-box-names-the-older-quiz-and-its-date');
  said.length = 0; await box.getByRole('button', { name: 'Use this subject' }).click();
  await expect.poll(() => said.length).toBe(1);
  expect(said[0]).toContain('for “Older quiz” to Nigri'); expect(said[0]).toContain('Date in Nigri: Mon, Dec 14, 2026 (the day the quiz was given)');
  expect(said[0]).not.toMatch(/Newer quiz|Third quiz/);
  expect(await run(() => (window as any).__nigriSent.length)).toBe(0);
});

test('4. changing the filter himself still opens the first quiz of that list', async () => {
  await teacher.locator('#resultsDateFilter').selectOption('all'); await expect(title()).toHaveText('Older quiz');
  await teacher.locator('#resultsDateFilter').selectOption('week'); await expect(title()).toHaveText('Third quiz');
});
