import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Quiz Center fixes of 18 Dec 2026, on a staging PREVIEW channel, with a teacher and two fictional boys in YOUR OWN temporary class:
//   1. "Send marks to Nigri" works for an ENDED quiz from Results (top, More, bottom row); a second press sends nothing (no duplicate);
//      the page shows when it was last sent; a boy who did not take it gets no mark; after his make-up he goes in the one follow-up mark.
//   2. Score & review hidden: amber button that says so, one tap shows the boy his score; on Results a banner with "Show scores to boys".
//   3. The boy's screen: an answered question is blue with a dot and "➤ Sent", never a green tick.
// GitHub Actions: gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="quiz-center-weekly-fixes.spec.ts"
// Local:  node scripts/staging-test-class.mjs create --name qcw --student <id> --student <id> --teacher <uid>
//   FTT_QCW_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_QCW_CLASS=TEST-QCW FTT_STAGING_CREDENTIALS_FILE=<file> \
//     node scripts/pw-lock.cjs run <session> -- npx playwright test -c playwright.staging.config.ts e2e-staging/quiz-center-weekly-fixes.spec.ts --workers=1
// Nigri is replaced by an in-page stand-in (staging cannot reach Nigri), so nothing real is ever sent.
const SITE = String(process.env.FTT_QCW_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_QCW_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_QCW_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_QCW_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_QCW_SHOTS || path.join('staging-results', 'quiz-center-weekly-fixes');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);
test.use({ actionTimeout: 20000 });
test.skip(!SITE || !CLASS || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_QCW_PREVIEW, FTT_QCW_CLASS and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + CLASS;
const QUIZ = {
  title: 'Weekly fixes quiz', skillType: 'mixed', sourceLabel: '', createdAt: Date.now(), updatedAt: Date.now(), archived: false,
  questions: [
    { q: 'First question?', choices: ['First right', 'First wrong A', 'First wrong B'], correctIndex: 0, skillType: 'general' },
    { q: 'Second question?', choices: ['Second wrong A', 'Second right', 'Second wrong B'], correctIndex: 1, skillType: 'general' },
    { q: 'Third question?', choices: ['Third wrong A', 'Third wrong B', 'Third right'], correctIndex: 2, skillType: 'general' },
  ],
};

const contexts: BrowserContext[] = [];
let teacher: Page; const boys: Page[] = [];
let pageCount = 0;
async function newPage(browser: Browser, nigriStandIn = false) {
  const label = nigriStandIn ? 'teacher' : 'boy' + (++pageCount);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare,#cpIaView{display:none!important}';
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
        sendMarks: async (body: any) => { (window as any).__nigriSent.push(JSON.parse(JSON.stringify(body))); return { via: 'teacher', response: { ok: true, status: 200, json: async () => ({ status: 'success', test_id: 'MOCK-' + (window as any).__nigriSent.length, results: [] }) } }; },
      };
    });
  }
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => { console.log('DIALOG', label + ':', d.message().slice(0, 300).replace(/\n/g, ' | ')); d.accept().catch(() => undefined); });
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
const choice = (page: Page, text: string) => page.locator('.wq-choice', { hasText: text }).first();
async function answer(page: Page, text: string) { await choice(page, text).click(); await page.locator('#submitBtn').click(); }
async function answerAll(page: Page, picks: string[]) {
  for (let i = 0; i < picks.length; i++) {
    await expect(page.locator('#qmeta')).toContainText('Question ' + (i + 1) + ' of 3', { timeout: 15000 });
    await answer(page, picks[i]);
  }
  await expect(page.locator('#finishBtn')).toBeVisible({ timeout: 15000 });
  await page.locator('#finishBtn').click();
  await expect(page.locator('#completeCard')).toBeVisible({ timeout: 20000 });
}
const sentCount = () => teacher.evaluate(() => (window as any).__nigriSent.length) as Promise<number>;
const linkFor = (l: string) => SITE + new URL(l).pathname + '?launch=' + encodeURIComponent(new URL(l).searchParams.get('launch') || '') + '&class=' + CLASS;

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser, true);
  for (let i = 0; i < 2; i++) boys.push(await newPage(browser));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacher.evaluate(async ({ root, q }) => { await (window as any).firebase.database().ref(root + '/quizzes/qcw1').set(q); }, { root: QROOT, q: QUIZ });
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  for (let i = 0; i < 2; i++) await signInStudent(boys[i], students[i]);
});
test.afterAll(async () => {
  try { await teacher.evaluate(async ({ root }) => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => {}); }, { root: QROOT }); } catch { /* the class is deleted after the run anyway */ }
  for (const c of contexts) await c.close().catch(() => undefined);
});

let launchId = '';
test('1. boy: an answered question is blue with a dot and "➤ Sent", never a green tick', async () => {
  await teacher.waitForFunction(`!!(quizzes && quizzes.qcw1)`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');currentQuizId='qcw1';showSetupStep('assign')`);
  await expect(teacher.locator('#giveBtn')).toBeEnabled({ timeout: 30000 });
  await expect.poll(() => teacher.locator('#giveStudents label').count(), { timeout: 30000 }).toBeGreaterThan(0);
  await teacher.locator('#giveBtn').click();
  await expect(teacher.locator('#giveResult')).toBeVisible({ timeout: 30000 });
  const l = await teacher.locator('#giveLinkBox').inputValue();
  launchId = new URL(l).searchParams.get('launch') || '';
  await teacher.locator('#giveOpenPanelBtn').click();

  await boys[0].goto(linkFor(l), { waitUntil: 'domcontentloaded' });
  await expect(boys[0].locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await answer(boys[0], 'First wrong A');                       // a WRONG answer: it must not look "right"
  await expect(boys[0].locator('#qmeta')).toContainText('Question 2 of 3', { timeout: 15000 });
  await boys[0].locator('#questionNav button').first().click();
  const status = boys[0].locator('#answerStatus');
  await expect(status).toContainText('➤ Sent');
  await expect(status).not.toContainText('✓');
  await expect(status).toHaveClass(/\bsent\b/);
  const nav1 = boys[0].locator('#questionNav button').first();
  await expect(nav1).toHaveClass(/answered/);
  const look = await nav1.evaluate(b => ({ bg: getComputedStyle(b).backgroundColor, mark: getComputedStyle(b, '::after').content }));
  console.log('ANSWERED BUTTON', JSON.stringify(look));
  expect(look.bg, 'answered is not the green "right" colour').not.toBe('rgb(229, 245, 236)');
  expect(look.mark).toContain('•');
  await expect(boys[0].locator('#navKey')).toContainText('answered (not marked yet)');
  await shot(boys[0], 'boy-answered-blue-dot-sent-no-green-tick');
});

test('2. teacher: "Scores hidden · Show to boys" in amber; one tap and the boy who finished sees his score', async () => {
  const btn = teacher.locator('#scoreReleaseBtn');
  await expect(btn).toContainText('Scores hidden', { timeout: 20000 });
  await expect(btn).toHaveClass(/score-hidden/);
  await shot(teacher, 'teacher-scores-hidden-amber-button');
  // Boy 1 finishes (he answered Q1 wrong): his score is NOT shown yet.
  await boys[0].locator('#questionNav button').nth(1).click();
  await answer(boys[0], 'Second right');
  await expect(boys[0].locator('#qmeta')).toContainText('Question 3 of 3', { timeout: 15000 });
  await answer(boys[0], 'Third right');
  await expect(boys[0].locator('#finishBtn')).toBeVisible({ timeout: 15000 });
  await boys[0].locator('#finishBtn').click();
  await expect(boys[0].locator('#completeCard')).toBeVisible({ timeout: 20000 });
  await expect(boys[0].locator('#completeMessage')).toContainText('when your teacher shares it');
  await expect(boys[0].locator('#completeScore')).toBeHidden();
  await shot(boys[0], 'boy-finished-score-hidden');
  // One tap.
  await btn.click();
  await expect(btn).toContainText('Boys see scores', { timeout: 15000 });
  await expect(btn).toHaveClass(/score-shown/);
  await expect(boys[0].locator('#completeScore')).toBeVisible({ timeout: 20000 });
  await expect(boys[0].locator('#completeScore')).toContainText('67%');
  await shot(teacher, 'teacher-after-one-tap-boys-see-scores');
  await shot(boys[0], 'boy-sees-his-score-after-one-tap');
});

test('3. after End quiz: Results has Send marks to Nigri (top, More, bottom), "Not sent yet"; a boy who did not take it gets no mark', async () => {
  await teacher.locator('#liveBar button.danger', { hasText: 'End quiz' }).click();
  // (Another quiz may be out in the same test class; what matters is that THIS one ended.)
  await expect.poll(() => teacher.evaluate(`!!((allLaunches[${JSON.stringify(launchId)}] || {}).endedAt)`), { timeout: 20000 }).toBe(true);
  await teacher.evaluate((id) => { (window as any).showTab('results'); (window as any).openResultsLaunch(id); }, launchId);
  await expect(teacher.locator('#resultsQuizTitle')).toHaveText('Weekly fixes quiz', { timeout: 20000 });
  await expect(teacher.locator('#resultsNigriTopBtn')).toBeVisible({ timeout: 20000 });
  await expect(teacher.locator('#resultsNigriBtn')).toBeVisible();
  await expect(teacher.locator('#resultsNigriInfo')).toHaveText('Not sent to Nigri yet.');
  await teacher.locator('#resultsMenu > summary').click();
  await expect(teacher.locator('#resultsNigriMoreBtn')).toBeVisible();
  await shot(teacher, 'results-ended-quiz-more-menu-has-send-marks-to-nigri');
  await teacher.locator('#resultsMenu > summary').click();
  await shot(teacher, 'results-ended-quiz-not-sent-yet-bottom-row');

  await teacher.locator('#resultsNigriBtn').click();
  await expect.poll(sentCount, { timeout: 30000 }).toBe(1);
  const body = await teacher.evaluate(() => (window as any).__nigriSent[0]);
  console.log('SENT', JSON.stringify(body));
  expect(body.students.map((s: any) => String(s.name).toLowerCase())).toEqual([students[0].name.toLowerCase()]);   // boy 2 did not take it: no mark
  expect(body.students[0].mark).toBe(67);
  await expect(teacher.locator('#resultsNigriStatus')).toContainText('Sent 1 mark to Nigri (mark #MOCK-1)', { timeout: 20000 });
  await expect(teacher.locator('#resultsNigriInfo')).toContainText(/Last sent to Nigri: .*\(mark #MOCK-1\) · 1 boy/, { timeout: 20000 });
  await shot(teacher, 'results-sent-shows-last-sent-time-and-mark');
});

test('4. sending again from More sends nothing (no duplicate) and says it is already in Nigri', async () => {
  await teacher.locator('#resultsMenu > summary').click();
  await teacher.locator('#resultsNigriMoreBtn').click();
  await expect(teacher.locator('#resultsNigriStatus')).toContainText('already in Nigri, so nothing new was sent (no second mark)', { timeout: 20000 });
  expect(await sentCount()).toBe(1);
  await shot(teacher, 'results-send-again-no-duplicate');
});

test('5. the boy who missed it takes a make-up: only he is sent, once, in the one follow-up mark', async () => {
  await expect(teacher.locator('#notTakenBanner')).toContainText(students[1].name, { timeout: 20000 });
  await teacher.locator('#notTakenBanner button', { hasText: 'Make-up' }).click();
  await expect(teacher.locator('#makeupModal')).toBeVisible();
  await teacher.locator('#makeupGiveBtn').click();
  await expect(teacher.locator('#makeupResult')).toBeVisible({ timeout: 20000 });
  const mk = await teacher.locator('#makeupLinkBox').inputValue();
  await teacher.evaluate(() => (window as any).closeMakeupDialog());
  await boys[1].goto(linkFor(mk), { waitUntil: 'domcontentloaded' });
  await expect(boys[1].locator('#quizCard')).toBeVisible({ timeout: 45000 });
  await answerAll(boys[1], ['First right', 'Second right', 'Third right']);
  // Back on the original quiz's Results: the make-up counts for him.
  await teacher.evaluate(`(async (id) => { await refreshQuizLaunch(id); const mkId = Object.keys(allLaunches).find(k => allLaunches[k].makeupOf === id); if (mkId) await refreshQuizLaunch(mkId); openResultsLaunch(id); })(${JSON.stringify(launchId)})`);
  await expect(teacher.locator('#resultsNigriBtn')).toContainText('Send marks to Nigri (1)', { timeout: 30000 });
  await teacher.locator('#resultsNigriBtn').click();
  await expect.poll(sentCount, { timeout: 30000 }).toBe(2);
  const late = await teacher.evaluate(() => (window as any).__nigriSent[1]);
  console.log('SENT LATE', JSON.stringify(late));
  expect(late.test_name).toBe('Weekly fixes quiz (late boys)');
  expect(late.students.map((s: any) => [String(s.name).toLowerCase(), s.mark])).toEqual([[students[1].name.toLowerCase(), 100]]);
  await expect(teacher.locator('#resultsNigriInfo')).toContainText('2 boys', { timeout: 20000 });
  await shot(teacher, 'results-make-up-boy-sent-in-follow-up-only');
  await teacher.locator('#resultsNigriBtn').click();
  await expect(teacher.locator('#resultsNigriStatus')).toContainText('nothing new was sent', { timeout: 20000 });
  expect(await sentCount()).toBe(2);
});

test('6. Results: hidden scores show a banner with one-tap "Show scores to boys"', async () => {
  await teacher.locator('#resultsMenu > summary').click();
  await expect(teacher.locator('#resultsScoreBtn')).toContainText('shown to boys');
  await teacher.locator('#resultsScoreBtn').click();
  const banner = teacher.locator('#scoreHiddenBanner');
  await expect(banner).toBeVisible({ timeout: 20000 });
  await expect(banner).toContainText('Scores are hidden from the boys.');
  await expect(banner).toContainText('finished and cannot see');
  await shot(teacher, 'results-scores-hidden-banner-with-show-button');
  await teacher.locator('#showScoresBtn').click();
  await expect(banner).toBeHidden({ timeout: 20000 });
  await expect.poll(() => teacher.evaluate(`allLaunches[${JSON.stringify(launchId)}].showScore`), { timeout: 15000 }).toBe(true);
  await shot(teacher, 'results-after-show-scores-banner-gone');
});
