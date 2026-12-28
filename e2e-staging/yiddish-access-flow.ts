import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { signInAdult } from './staging-common';

// The steps of issue 1580, for two specs: yiddish-story2-teacher-access.spec.ts (this branch's server code inside the test, made-up records in
// memory) and yiddish-story2-deployed-function.spec.ts (the yiddishApi function deployed on staging, records of the run's own class).
const require_ = createRequire(path.resolve('package.json'));
const { defaults } = require_('./backend/functions/yiddish-service/core.cjs');
const words1 = require_('./backend/functions/yiddish-service/words.json') as { id: string }[];
export type Backend = { get: (p: string) => Promise<any>; set: (p: string, v: any) => Promise<void>; attach: (page: Page, who: string) => Promise<void>; addBoy: (id: string, name: string, passcode: string) => Promise<void> };
type Account = { name: string; passcode: string };

export async function teacherAccessFlow({ browser, site: SITE, classId: CLASS, shots: SHOTS, boys, teacher: teacherAccount, backend }:
  { browser: Browser; site: string; classId: string; shots: string; boys: Account[]; teacher: { email: string; password: string }; backend: Backend }) {
  fs.mkdirSync(SHOTS, { recursive: true });
  const base = 'yiddishPrivate/classes/b3-2026/' + CLASS, errors: string[] = [], contexts: BrowserContext[] = [];
  let n = 0;
  // Nothing may cover or hide the page: the sign-in cover (game-gate.js) and the loading cover (b3-loading.js) are gone.
  const uncovered = (page: Page) => expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).visibility + (document.documentElement.classList.contains('b3-loading') ? ' loading' : '')), { timeout: 45000 }).toBe('visible');
  const shot = async (page: Page, name: string) => { await uncovered(page); n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
  // The class's Story 1 lessons: all steps open, and its teacher took one word out.
  const config = defaults(); config.unlocked = { [CLASS]: 4 }; config.unlockedSteps = { [CLASS]: 8 }; config.sections.forEach((s: any) => { s.verified = true; });
  const removed = config.sections[1].words.pop(), classWords = config.sections.flatMap((s: any) => s.words);
  await backend.set(base + '/config', config);
  await backend.set('b3Games/workspaces/b3-2026/contentGrants/' + CLASS + '/yiddishWineMerchant', true);
  await backend.set('b3Games/workspaces/b3-2026/classes/' + CLASS + '/toolGrants/yiddish', true);

  const newPage = async (b: Browser, who: string) => {
    const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx);
    const page = await ctx.newPage(); page.on('pageerror', e => errors.push(who + ': ' + e.message));
    await backend.attach(page, who);
    return page;
  };
  const [teacher, none, part] = [await newPage(browser, 'teacher'), await newPage(browser, 'boy-none'), await newPage(browser, 'boy-part')];
  const signInBoy = async (page: Page, i: number) => {
    const boy = boys[i];
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
    await page.locator('#studentNameInput').fill(boy.name); await page.locator('#classPinInput').fill(boy.passcode); await page.locator('#studentSignInBtn').click();
    const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
    await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible().catch(() => false)) await pick.click();
    await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    const id = await page.evaluate(() => sessionStorage.getItem('b3Games_studentId') || ''); expect(id).not.toBe('');
    await backend.addBoy(id, boy.name, boy.passcode);
    return id;
  };
  const [, idNone, idPart] = await Promise.all([signInAdult(teacher, teacherAccount, SITE), signInBoy(none, 0), signInBoy(part, 1)]);
  await backend.set(base + '/students/' + idPart, { words: Object.fromEntries(words1.slice(0, 6).map(w => [w.id, { credits: 1, rounds: 1 }])) });
  const before = await backend.get(base + '/students/' + idPart);

  const story2 = (page: Page) => page.locator('#storyPath .story-chip').nth(1);
  const setSteps = async (steps: number) => { await teacher.locator('#s2et').selectOption(String(steps)); await expect(teacher.locator('#notice')).toContainText('Saved and confirmed by the server: Story 2', { timeout: 20000 }); };
  const direct = (page: Page, data: any) => page.evaluate(async d => { try { await (window as any).YiddishAPI.call('start', { story: 2, ...d }); return 'started'; } catch (e: any) { return e.status + ' ' + e.message; } }, data);
  const library = async (page: Page) => { await page.goto(SITE + '/yiddish/index.html', { waitUntil: 'domcontentloaded' }); await expect(page.locator('#lesson')).toBeVisible({ timeout: 60000 }); };
  const reader = (page: Page, p: number) => page.goto(SITE + '/yiddish/story2/index.html?part=' + p, { waitUntil: 'domcontentloaded' });

  // Nothing open: locked in the library, in the reader and on the server.
  await teacher.goto(SITE + '/yiddish/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#notice')).toHaveText('Progress loaded.', { timeout: 60000 });
  await expect(teacher.locator('#roster')).toContainText('🔒 Closed');
  await Promise.all([library(none), library(part)]);
  for (const p of [none, part]) { await expect(story2(p)).toContainText('🔒'); expect(await direct(p, { group: 0, part: 0 })).toBe('403 Your teacher has not opened Story 2 yet.'); }
  await shot(none, 'closed-library');
  await reader(none, 0);
  await uncovered(none); await expect(none.locator('.locked-note')).toBeVisible();
  await expect(none.locator('.locked-note')).toContainText('Your teacher has not opened Story 2 yet.', { timeout: 30000 }); await expect(none.locator('#text')).toBeHidden();
  await shot(none, 'closed-reader');

  // The teacher opens steps 1-3: the reader opens by itself, and both boys can read and practice, steps 1-3 only.
  await setSteps(3);
  await expect(teacher.locator('#roster')).toContainText('Open, not started'); await teacher.locator('#roster').scrollIntoViewIfNeeded(); await shot(teacher, 'teacher-opened-3-steps');
  await expect(none.locator('#text')).toBeVisible({ timeout: 30000 });
  expect(await none.$$eval('#lessonSelect option', a => a.map(o => (o as HTMLOptionElement).disabled))).toEqual([false, false, false, true, true, true, true, true]);
  await reader(none, 7); await expect(none.locator('#lessonCount')).toHaveText('Step 3 of 8', { timeout: 30000 }); await expect(none.locator('#lessonNext')).toBeDisabled(); await uncovered(none); await expect(none.locator('#text')).toBeVisible();
  await shot(none, 'boy-with-no-story1-practice-reads-step3');
  await library(none); await library(part);
  for (const p of [none, part]) {
    await expect(story2(p)).not.toContainText('🔒'); await story2(p).click();
    expect(await p.$$eval('#segments button:not(:disabled)', a => a.length)).toBe(3);
    expect(await direct(p, { group: 1, part: 1 })).toBe('403 This step is not open yet.');
    expect(await direct(p, { group: 1 })).toBe('403 This step is not open yet.');
  }
  await shot(part, 'boy-with-some-story1-practice-story2-open');
  // Story 1 words are named as such, never "you know this": this boy has practiced none of them.
  await expect(none.locator('#words .word.known .status').first()).toHaveText('From Story 1'); await expect(none.locator('body')).not.toContainText('you know this');
  await none.locator('#words').scrollIntoViewIfNeeded(); await shot(none, 'words-from-story-1');
  // The class's own Story 1 words, the same for both boys and the teacher, without the word the teacher took out and without any boy's records.
  const list = (page: Page) => page.evaluate(async () => (await (window as any).YiddishAPI.call('status', { story: 2 })).story1Words);
  const forTeacher = await teacher.evaluate(async c => (window as any).YiddishAPI.call('teacherStory1Words', { classId: c, idToken: await (window as any).firebase.auth().currentUser.getIdToken() }), CLASS);
  expect(await list(none)).toEqual(classWords); expect(await list(part)).toEqual(classWords); expect(forTeacher).toEqual({ classId: CLASS, story1Words: classWords }); expect(classWords).not.toContain(removed);
  // With pull request 1581 in: the reader's colors use that list, for the teacher too (without the list its legend says "standard word list").
  if (/id="vocabEarlier"/.test(fs.readFileSync('yiddish/story2/index.html', 'utf8'))) for (const p of [teacher, part]) {
    await p.goto(SITE + '/yiddish/story2/index.html?part=2&class=' + CLASS, { waitUntil: 'domcontentloaded' });
    await expect(p.locator('#vocabEarlier')).toHaveText('Previously introduced', { timeout: 30000 }); await expect(p.locator('#text .vw.earlier').first()).toBeAttached();
    if (p === teacher) { await p.goto(SITE + '/yiddish/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' }); await expect(p.locator('#notice')).toHaveText('Progress loaded.', { timeout: 60000 }); }
  }
  // A whole practice round, on the page, is saved.
  await none.locator('#segments button').first().click(); await none.locator('#start').click();
  for (let i = 0; i < 20 && !(await none.getByText('Round complete!').isVisible()); i++) {
    const id = await none.evaluate(() => (0, eval)('round && round.question && round.question.wordId') as string | null);
    if (id && await none.locator(`#answers button[data-answer="${id}"]:not(:disabled)`).count()) await none.locator(`#answers button[data-answer="${id}"]`).click();
    await none.waitForTimeout(700);
  }
  await expect(none.getByText('Round complete!')).toBeVisible({ timeout: 20000 });
  expect(Object.keys((await backend.get(base + '/story2/students/' + idNone)).words)).toHaveLength(8);
  await shot(none, 'boy-with-no-story1-practice-finished-a-round');
  expect(await backend.get(base + '/students/' + idPart), 'Story 1 progress is unchanged').toEqual(before);

  // Closed again while one boy is in Story 2 and the other is reading: both close by themselves, and the server refuses.
  await reader(part, 0); await expect(part.locator('#text')).toBeVisible({ timeout: 30000 });
  await setSteps(0);
  await uncovered(part); await expect(part.locator('.locked-note')).toBeVisible({ timeout: 30000 }); await expect(part.locator('.locked-note')).toContainText('Your teacher has not opened Story 2 yet.', { timeout: 30000 }); await expect(part.locator('#text')).toBeHidden();
  expect(await direct(part, { group: 0, part: 0 })).toMatch(/^403/);
  await library(none); await expect(story2(none)).toContainText('🔒');
  // And opened again: his saved round is still there.
  await setSteps(1);
  await expect(part.locator('#text')).toBeVisible({ timeout: 30000 });
  expect(Object.keys((await backend.get(base + '/story2/students/' + idNone)).words)).toHaveLength(8);
  await shot(teacher, 'teacher-reopened-1-step');
  expect(errors).toEqual([]);
  return { teacher, none, part, close: async () => { for (const c of contexts) await c.close().catch(() => undefined); } };
}
