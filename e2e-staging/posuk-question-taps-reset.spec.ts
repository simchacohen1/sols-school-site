import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { loadCredentials } from './staging-common';

// Chumash חידון questions (record_pesukim/student.html?mode=quiz): words a boy tapped on one posuk must not stay tapped, unseen, on
// the next one. They did, and the server then refused every answer on a shorter posuk: "Could not check your answer".
// Fictional boy, the run's own temporary class, the real staging grading function. Run it with the "Staging browser tests" workflow.
const SITE = (process.env.FTT_TAPS_SITE || '').replace(/\/$/, '');
const CLASS = process.env.FTT_TAPS_CLASS || '';
const SHOTS = process.env.FTT_SHOT_DIR || '';
const TOKEN = process.env.ACCESS_TOKEN || '';
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const boy = loadCredentials()?.studentAccounts.find(s => s.name === 'Test Student A1');
test.skip(!SITE || !CLASS || !boy || !TOKEN, 'NOT VERIFIED: FTT_TAPS_SITE, FTT_TAPS_CLASS, ACCESS_TOKEN and credentials are required');
test.use({ viewport: { width: 1366, height: 768 } });

// Posuk 2 shows 12 words (joined words count as one), posuk 1 shows 7: taps on the last two words of the long one do not exist in the short one.
const item = (question: string, phrase: string, words: number[]) => ({ question, expectedAnswer: 'test', sourceFact: 'test', answerHebrewPhrases: [phrase], answerWordSets: [words] });
const QUESTIONS: Record<string, unknown> = {
  Bereishis_1_2_phrases_v7: { generatedAt: 1, items: [item('Test: what was on the water?', 'מרחפת', [9]), item('Test: what was the land?', 'תהו', [2])] },
  Bereishis_1_1_phrases_v7: { generatedAt: 1, items: [item('Test: what did Hashem do?', 'ברא', [1]), item('Test: when?', 'בראשית', [0])] },
};
const qPath = (key: string) => 'posukPractice/generatedQuestions/' + key;
async function db(method: string, where: string, value?: unknown) {
  const r = await fetch(`${DB}/${where}.json?access_token=${encodeURIComponent(TOKEN)}`, { method, body: value === undefined ? undefined : JSON.stringify(value) });
  if (!r.ok) throw new Error(`staging ${method} ${where} failed: ${r.status}`);
  return r.json();
}
const before: Record<string, unknown> = {};
test.beforeAll(async () => {
  for (const key of Object.keys(QUESTIONS)) { before[key] = await db('GET', qPath(key)); await db('PUT', qPath(key), QUESTIONS[key]); }
  await db('PUT', `b3Games/workspaces/b3-2026/classes/${CLASS}/posukPracticeLimit`, { startSefer: 'Bereishis', startPerek: 1, startPosuk: 1, endSefer: 'Bereishis', endPerek: 1, endPosuk: 31 });
});
let attempts: string[] = [];
test.afterAll(async () => {   // put the shared question sets back as they were, and remove what this boy saved here
  for (const key of Object.keys(before)) await db('PUT', qPath(key), before[key]);
  for (const a of attempts) await db('DELETE', a);
});

async function relayFunctions(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/cloudfunctions\.net|\.run\.app/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
}
async function shot(page: Page, name: string) { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } }

test('a boy taps words on a long posuk, goes to a shorter one, and his answer there is checked', async ({ page }) => {
  test.setTimeout(240000);
  await relayFunctions(page);
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  try { await page.getByRole('button', { name: new RegExp(CLASS.replace(/^TEST-/, ''), 'i') }).click({ timeout: 15000 }); } catch (_e) { /* single class */ }
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });

  // Answers he saved here in an earlier run would lock the words: start clean.
  const url = SITE + '/record_pesukim/student.html?sefer=Bereishis&perek=1&posuk=2&mode=quiz';
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  const words = page.locator('#questionWordChoices .word-choice');
  await expect(words.first()).toBeVisible({ timeout: 60000 });
  const id = await page.evaluate('studentId') as string;
  attempts = ['Bereishis_1_1', 'Bereishis_1_2'].map(k => `posukPractice/attempts/${id}/${k}`);
  for (const a of attempts) await db('DELETE', a);
  await page.reload({ waitUntil: 'domcontentloaded' });

  // Long posuk: two taps near its end, then he leaves without checking.
  await expect(page.locator('#questionText')).toHaveText('Test: what was on the water?', { timeout: 60000 });
  expect(await words.count()).toBe(12);
  await words.nth(10).click(); await words.nth(11).click();
  await expect(page.locator('#questionWordChoices .word-choice.selected')).toHaveCount(2);
  // Going to the next question and back keeps them (same posuk).
  await page.locator('#questionNextBtn').click();
  await expect(page.locator('#questionWordChoices .word-choice.selected')).toHaveCount(0);
  await page.locator('#questionPrevBtn').click();
  await expect(page.locator('#questionWordChoices .word-choice.selected')).toHaveCount(2);
  await page.locator('#questionWordChoices').scrollIntoViewIfNeeded();
  await shot(page, 'taps-1-long-posuk-two-words-tapped-near-the-end');

  // He presses Prev Posuk, to the short posuk, on the same page (no reload).
  await page.locator('#prevPosukBtn').click();
  await expect(page.locator('#questionText')).toHaveText('Test: what did Hashem do?', { timeout: 60000 });
  expect(await words.count()).toBe(7);
  await expect(page.locator('#questionWordChoices .word-choice.selected')).toHaveCount(0);
  await page.locator('#questionWordChoices').scrollIntoViewIfNeeded();
  await shot(page, 'taps-2-short-posuk-starts-with-nothing-tapped');

  await words.nth(1).click();
  const graded = page.waitForResponse(r => /gradequestionanswer/i.test(r.url()) && r.request().method() === 'POST' && /selectionIndices/.test(r.request().postData() || ''), { timeout: 60000 });
  await page.locator('#checkWordSelectionBtn').click();
  const res = await graded;
  expect(JSON.parse(res.request().postData()!).selectionIndices).toEqual([1]);
  expect(res.status()).toBe(200);
  await expect(page.locator('#comprehensionResult')).toContainText('Got it!', { timeout: 20000 });
  await expect(page.locator('#comprehensionGradingMsg')).not.toContainText('Could not check');
  await page.locator('#comprehensionResult').scrollIntoViewIfNeeded();
  await shot(page, 'taps-3-short-posuk-answer-checked-got-it');

  // Weak internet: on his next question the first check is lost and the second gets a server error. It tries again by itself.
  await expect(page.locator('#questionText')).toHaveText('Test: when?', { timeout: 20000 });
  let checks = 0;
  await page.route(/gradequestionanswer/i, async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    checks += 1;
    if (checks === 1) return route.abort('connectionreset');
    if (checks === 2) return route.fulfill({ status: 502, headers: { 'access-control-allow-origin': new URL(SITE).origin }, json: { error: 'test' } });
    return route.fallback();
  });
  await words.nth(0).click();
  await page.locator('#checkWordSelectionBtn').click();
  await expect(page.locator('#comprehensionGradingMsg')).toContainText('Still checking', { timeout: 10000 });
  await shot(page, 'taps-4-weak-internet-still-checking');
  await expect(page.locator('#comprehensionResult')).toContainText('Got it!', { timeout: 30000 });
  expect(checks).toBe(3);
  await shot(page, 'taps-5-weak-internet-got-it-without-pressing-again');
});
