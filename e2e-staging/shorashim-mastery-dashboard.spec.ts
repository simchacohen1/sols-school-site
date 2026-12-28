import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';

// Shorashim mastery, a boy and his teacher (rewritten 2026-12-27: boys no longer get the old page with its seven-activity path, it sends them to the new one).
//  1. The new page: a word is mastered only by right answers in 2 different meaning types; what is saved, his home and the teacher's page all agree.
//  2. The old teacher page, still used for the earlier records: its Class tab (Today / This week / All time, Right now, totals, hidden test accounts).
// The old path's own rules (5 of 7 activities, words mastered before that rule stay mastered) are unit tested: tests/shorashim-mastery, -path-core, -class-metrics.
// Runs on a preview channel of fun-torah-tools-staging with the fictional accounts, in the run's OWN temporary class (never the shared TEST-ALEF).
// It needs three boys: gh workflow run staging-browser-tests.yml ... -f students=3
// Set FTT_SHORASHIM_PREVIEW to the preview address and FTT_STAGING_CREDENTIALS_FILE to the ignored credentials file.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-mastery-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const CLASS = process.env.FTT_SHORASHIM_MASTERY_CLASS || '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const ROOT = 'posukPractice/shorashimLearning/classes/' + CLASS, DAY = 86400000;
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(15 * 60 * 1000);
test.skip(!SITE || !CLASS || students.length < 3 || !teacherAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials to run this');
test.beforeEach(({ browser }) => reviewCardsDone(browser));

const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}

async function signInStudent(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

// His own saved words on the new page, read and written by his own sign-in.
const mine = (page: Page, f: 'load' | 'clean') => page.evaluate(async ([f, cls]: any) => {
  const w = window as any, db = w.firebase.database(), id = sessionStorage.getItem('b3Games_studentId'), info = await w.FunTorahStudentClass.resolve(db, id);
  if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
  const store = w.ShorashimStore.forStudent(db, info.workspaceId, cls, id);
  if (f === 'clean') { for (const x of Object.keys((await store.load()).words || {})) await store.removeWord(x); await store.saveProfile({ level: 1, start: 1, startBy: 'test', placedAt: Date.now(), openLevels: [1], completed: [], lastActive: Date.now(), totalActiveSeconds: 0 }); return null; }
  return JSON.parse(JSON.stringify(await store.load()));
}, [f, CLASS]) as Promise<any>;
async function openNew(page: Page) {
  await page.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#v-home').or(page.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 60000 });
}
// An earlier record of the old page, written by the boy's own sign-in exactly as that page kept it: `words` learned, the first `done` of them right in 5 different activities today.
const oldRecord = (page: Page, name: string, words: string[], done: number, act = '') => page.evaluate(async ([root, name, words, done, act, DAY]: any) => {
  const w = window as any, now = Date.now(), d = new Date(), pad = (x: number) => String(x).padStart(2, '0'), day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const five = ['match', 'mc', 'trace', 'g_match', 'g_race'], r: any = { name, lastActive: now, cards: {}, practice: {}, stats: { daily: {}, tries: {}, masteredV2: {} } };
  words.forEach((k: string, i: number) => {
    r.cards[k] = { itemKey: k, itemType: 'shorashim', itemId: k.split(':')[1], learnedAt: now - 3 * DAY, createdAt: now - 3 * DAY, reviewCount: 0 };
    if (i < done) { r.practice[k] = Object.assign({ last: now }, Object.fromEntries(five.map(x => [x, 1]))); r.stats.tries[k] = 5; r.stats.masteredV2[k] = now; }
  });
  if (done) r.stats.daily[day] = { a: done * 5, r: done * 5, s: 300, st: Object.fromEntries(five.map(x => [x, done])), w: words.slice(0, done) };
  if (act) r.presence = { at: now, act };
  await w.firebase.database().ref(`${root}/students/${sessionStorage.getItem('b3Games_studentId')}`).set(r);
}, [ROOT, name, words, done, act, DAY]);

let teacher: Page, a1: Page, a2: Page, a3: Page;
let words: string[] = [];

test.beforeAll(async ({ browser }) => {
  a1 = await newPage(browser); a2 = await newPage(browser); a3 = await newPage(browser); teacher = await newPage(browser);
  await signInStudent(a1, students[0]); await signInStudent(a2, students[1]); await signInStudent(a3, students[2]);
  await signInAdult(teacher, teacherAccount!, SITE);
});
test.afterAll(async ({ browser }) => {
  for (const c of contexts) await c.close();
  // the older page's own records of this temporary class (deleting the class does not take them)
  const owner = credentials?.adultAccounts.find(a => a.role === 'owner'); if (!owner || !CLASS) return;
  const ctx = await browser.newContext(), p = await ctx.newPage();
  await signInAdult(p, owner, SITE);
  await p.evaluate(at => (window as any).firebase.database().ref(at).remove(), 'posukPractice/shorashimLearning/classes/' + CLASS).catch(e => console.warn('clean up failed', String(e).slice(0, 200)));
  await ctx.close();
});

test('new page: a word is mastered only after right answers in 2 different meaning types, and the boy and his teacher see the same count', async () => {
  const bank: any[] = JSON.parse(fs.readFileSync('shorashim/revamp/bank.json', 'utf8')).entries;
  await openNew(a1); await mine(a1, 'clean'); await openNew(a1); await expect(a1.locator('#tally .mastered')).toHaveAttribute('data-n', '0');
  const TYPES = ['heb_to_meaning', 'meaning_to_heb', 'odd_one_out', 'match'], types = (w: any) => TYPES.filter(k => Number(w.right?.[k]) > 0);
  // only Hebrew to meaning: however many right answers, nothing is mastered
  const plan = (games: string[]) => a1.evaluate(g => { (window as any).ShorashimRounds.planRound = () => g.map((game: string) => ({ game, n: 5 })); }, games);
  const play = async (max: number) => {
    let last = '', answered = 0;
    for (let i = 0; i < 500 && answered < max; i++) {
      await a1.waitForTimeout(150); if (await a1.locator('#v-done:not(.hidden), #v-levelup:not(.hidden)').count()) break;
      for (const id of ['#v-meet:not(.hidden) #meetGo', '#nextBtn:not(.hidden)']) if (await a1.locator(id).count()) { await a1.locator(id).click({ timeout: 2000 }).catch(() => undefined); break; }
      const right = await a1.evaluate(entries => { const he = document.querySelector('#v-q:not(.hidden) #qPrompt .he')?.textContent, en = document.querySelector('#v-q:not(.hidden) #qPrompt .en')?.textContent, on = Array.from(document.querySelectorAll('#v-q:not(.hidden) #choices .choice:not([disabled])')).map(b => (b as HTMLElement).dataset.id); return (entries as any[]).find(e => on.includes(e.id) && (he ? e.he === he : e.en === en))?.id || ''; }, bank.map(e => ({ id: e.id, he: e.he, en: e.en })));
      const at = right + (await a1.locator('#qCount').innerText().catch(() => '')); if (right && at !== last) { last = at; answered++; await a1.locator(`#choices .choice[data-id="${right}"]`).click({ timeout: 2000 }).catch(() => undefined); }
    }
    await a1.waitForTimeout(1500); return answered;
  };
  await plan(['mc', 'mc', 'mc']); await a1.locator('#startBtn').click(); expect(await play(15)).toBeGreaterThan(9);
  let saved = Object.values((await mine(a1, 'load')).words) as any[]; expect(saved.some(w => Number(w.right?.heb_to_meaning) >= 2), 'asked again in the same type').toBe(true);
  expect(saved.filter(w => w.s === 'mastered'), 'one question type is never enough').toEqual([]); await openNew(a1); await expect(a1.locator('#tally .mastered')).toHaveAttribute('data-n', '0'); await shot(a1, 'boy-one-type-nothing-mastered');
  // now meaning to Hebrew too
  await plan(['mc2', 'mc2', 'mc2']); await a1.locator('#startBtn').click(); await play(15);
  saved = Object.values((await mine(a1, 'load')).words) as any[]; const done = saved.filter(w => w.s === 'mastered'); expect(done.length).toBeGreaterThan(0); done.forEach(w => expect(types(w).length).toBeGreaterThanOrEqual(2));
  await openNew(a1); await expect(a1.locator('#tally .mastered')).toHaveAttribute('data-n', String(done.length)); await shot(a1, 'boy-two-types-mastered');
  await teacher.goto(`${SITE}/shorashim/revamp/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' }); await expect(teacher.locator('#t-body')).toBeVisible({ timeout: 60000 });
  await expect(teacher.locator('#boysBody tr', { hasText: students[0].name }).locator('td').nth(2)).toHaveText(String(done.length)); await shot(teacher, 'teacher-new-page-same-count');
});

test('Class tab: Today by default, the boy is listed with his activities, totals and the mastery rule', async () => {
  // real words of the class's catalog, as the old teacher page knows them
  await teacher.goto(`${SITE}/shorashim/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#cdFilter .cd-seg')).toBeVisible({ timeout: 90000 });
  words = await teacher.evaluate(() => { const C = (window as any).ShorashimClass, seen = new Set(), out: string[] = []; for (const x of (state.catalog.shorashim || [])) { if (C.isAvailable(x) && x.english && !seen.has(x.front)) { seen.add(x.front); out.push('shorashim:' + x.id); } if (out.length === 5) break; } return out; });
  expect(words).toHaveLength(5);
  // A1 did all five words today; A2 is in the middle of Target Shoot while the teacher looks: it shows under "Right now".
  await oldRecord(a1, students[0].name, words, 5); await oldRecord(a2, students[1].name, words, 0, 'g_shoot');

  await teacher.goto(`${SITE}/shorashim/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#cdFilter .cd-seg')).toBeVisible({ timeout: 90000 });
  await expect(teacher.locator('#cdFilter [data-period="today"]')).toHaveClass(/on/);
  await expect(teacher.locator('.cd-table')).toContainText(students[0].name, { timeout: 60000 });
  await expect(teacher.locator('.cd-rule')).toContainText('5 different activities');
  const row = teacher.locator('.cd-row', { hasText: students[0].name });
  await expect(row).toContainText('×');
  await expect(teacher.locator('#teacherStats')).toContainText('Boys who practised');
  await expect(teacher.locator('#teacherStats')).toContainText('Review complete today');
  await expect(teacher.locator('#teacherStats')).not.toContainText('Learned');
  await expect(teacher.locator('.cd-table thead')).not.toContainText('Learned');
  await expect(teacher.locator('#cdNow')).toContainText(students[1].name, { timeout: 60000 });
  await expect(teacher.locator('#cdNow')).toContainText('Target Shoot');
  await shot(teacher, 'teacher-class-today-default');
  const reviewText = await teacher.locator('#teacherStats .tstat', { hasText: 'Review complete today' }).innerText();
  expect(reviewText, 'A1 practised all five learned words today in the activities, so Review complete today is not 0').toMatch(/^Review complete today\s*[1-9]/);
});

test('Class tab: This week and All time follow the filter; test and demo accounts are hidden', async () => {
  await teacher.locator('#cdFilter [data-period="week"]').click();
  await expect(teacher.locator('#cdFilter [data-period="week"]')).toHaveClass(/on/);
  await expect(teacher.locator('.cd-note').first()).toContainText('this week');
  await expect(teacher.locator('#teacherStats')).not.toContainText('Review complete today'); // only meaningful for today
  await shot(teacher, 'teacher-class-this-week');
  await teacher.locator('#cdFilter [data-period="all"]').click();
  await expect(teacher.locator('.cd-table thead')).toContainText('Words mastered');
  await shot(teacher, 'teacher-class-all-time');

  // A boy called Shazak (a test account) never shows in the list or in the totals.
  await oldRecord(a3, students[2].name, words, 3);
  await teacher.reload({ waitUntil: 'domcontentloaded' }); await expect(teacher.locator('#cdFilter .cd-seg')).toBeVisible({ timeout: 90000 });
  await teacher.locator('#cdFilter [data-period="today"]').click();
  await expect(teacher.locator('.cd-table')).toContainText(students[2].name, { timeout: 60000 });
  const before = await teacher.locator('#teacherStats .tstat', { hasText: 'Boys who practised' }).innerText();
  await oldRecord(a3, 'Shazak', words, 3);
  await teacher.reload({ waitUntil: 'domcontentloaded' }); // the teacher's list of boys is read when the page opens
  await expect(teacher.locator('.cd-table')).toContainText(students[0].name, { timeout: 90000 });
  await expect(teacher.locator('.cd-table')).not.toContainText(students[2].name, { timeout: 60000 });
  await expect(teacher.locator('.cd-table')).not.toContainText('Shazak');
  await expect(teacher.locator('.cd-note').first()).toContainText('hidden from this page');
  const after = await teacher.locator('#teacherStats .tstat', { hasText: 'Boys who practised' }).innerText();
  expect(after).not.toEqual(before); // one fewer boy in "of N"
  await shot(teacher, 'teacher-class-test-account-hidden');
});
