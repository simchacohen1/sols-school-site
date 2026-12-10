import { test, expect, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Posuk Practice teacher page, Translations tab: posuk text as large as the boys see it, buttons right next to it; one recording is saved to ALL the
//    teacher's classes, "Which classes" turns one class off and on again; ▶ plays it back; Delete removes it everywhere.
// Fictional classes and fictional staging accounts only.
//   FTT_PTR_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_PTR_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PTR_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_PTR_SHOTS || path.join('staging-results', 'posuk-teacher-translations-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
type Adult = { role: string; email: string; password: string; uid?: string; classId?: string };
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as Adult | undefined;
test.skip(!SITE || !teacher?.uid, 'NOT VERIFIED: needs FTT_PTR_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(300000);
test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] } });

// On GitHub Actions the run gives one temporary class (FTT_PTR_CLASS) and cannot create more, so the second class is the
// teacher's fixed fictional class TEST-ALEF (only the Bereishis 2:3 recording is touched, and it is removed again).
// Locally, two own temporary classes are made and deleted.
const PROVIDED = String(process.env.FTT_PTR_CLASS || '');
let CLS_A = PROVIDED, CLS_B = PROVIDED ? 'TEST-ALEF' : '';
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
const idOf = (out: string) => out.split(/\s+/).pop()!;
test.beforeAll(() => {
  if (PROVIDED) return;
  const run = String(Date.now()).slice(-8);
  CLS_A = idOf(helper('create', '--name', 'ptta-' + run, '--student', 'test_student_alef', '--teacher', teacher!.uid!));
  CLS_B = idOf(helper('create', '--name', 'pttb-' + run, '--student', 'test_student_alef', '--teacher', teacher!.uid!));
});
test.afterAll(() => {
  if (PROVIDED) return;
  for (const c of [CLS_A, CLS_B]) if (c) { try { helper('delete', c); } catch { console.error('Could not delete the temporary class ' + c); } }
});

async function signedIn(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: ['microphone'] });
  const page = await ctx.newPage();
  const problems: string[] = [];
  page.on('pageerror', e => problems.push('pageerror: ' + String(e).slice(0, 300)));
  page.on('dialog', d => d.accept().catch(() => undefined));
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher!.email, password: teacher!.password });
  return { ctx, page, problems };
}
async function openTeacher(page: Page, cls: string) {
  await page.goto(`${SITE}/record_pesukim/teacher.html?class=${cls}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#gradeList, .cr')).toBeVisible({ timeout: 90000 });
}
const noPageScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.body.scrollHeight <= innerHeight + 1);
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const has = (page: Page, p: string) => page.evaluate(async p => (await (window as any).firebase.database().ref(p).once('value')).exists(), p);
const KEY = 'Bereishis_2_3';
const trPath = (cls: string) => 'posukPractice/translationAudio/' + cls + '/' + KEY;

test('Translations: large posuk, buttons beside it, one recording for all classes, Which classes, play, delete', async ({ browser }) => {
  const { ctx, page, problems } = await signedIn(browser);
  const openRow = async (cls: string) => {
    await openTeacher(page, cls);
    await page.locator('#translationsTabBtn').click();
    await expect(page.locator('#trPerek')).toBeVisible({ timeout: 60000 });
    await page.locator('#trPerek').selectOption('Bereishis|2');
    const r = page.locator('.tr-row[data-posuk="3"]');
    await expect(r.locator('.tr-controls button').first()).toBeVisible({ timeout: 60000 });
    return r;
  };
  try {
    let row = await openRow(CLS_A);
    if (await row.locator('button[data-role="delete"]').count()) { await row.locator('button[data-role="delete"]').click(); await expect(row.locator('button[data-role="record"]')).toBeVisible({ timeout: 30000 }); }
    // As large as the boys see it (2rem), with the Record button right next to the text.
    expect(await row.locator('.tr-text').evaluate(e => getComputedStyle(e).fontSize)).toBe('32px');
    const [t, c] = await Promise.all([row.locator('.tr-text').boundingBox(), row.locator('.tr-controls').boundingBox()]);
    expect(t!.x - (c!.x + c!.width), 'the buttons sit right next to the posuk').toBeLessThanOrEqual(30);
    expect(t!.x - (c!.x + c!.width)).toBeGreaterThanOrEqual(0);
    await shot(page, '03-translations-before');
    // Record once.
    await row.locator('button[data-role="record"]').click();
    await expect(row.locator('button[data-role="stop"]')).toBeVisible();
    await page.waitForTimeout(2500);
    await row.locator('button[data-role="stop"]').click();
    await expect(row.locator('.tr-done')).toHaveText('✓ Recorded', { timeout: 30000 });
    for (const r of ['play', 'rerecord', 'delete', 'classes']) await expect(row.locator(`button[data-role="${r}"]`)).toBeVisible();
    // Saved for BOTH of the teacher's test classes.
    expect(await has(page, trPath(CLS_A))).toBe(true);
    expect(await has(page, trPath(CLS_B))).toBe(true);
    // ▶ plays it back.
    await row.locator('button[data-role="play"]').click();
    expect(await row.locator('audio').getAttribute('src')).toMatch(/^data:audio\//);
    await shot(page, '04-translations-recorded');
    // Which classes: turn class B off, then on again.
    await row.locator('button[data-role="classes"]').click();
    const boxB = row.locator(`.tr-classes input[data-class="${CLS_B}"]`);
    await expect(boxB).toBeChecked();
    await shot(page, '05-translations-which-classes');
    await boxB.uncheck();
    await expect.poll(() => has(page, trPath(CLS_B)), { timeout: 20000 }).toBe(false);
    expect(await has(page, trPath(CLS_A))).toBe(true);
    await expect(row.locator('button[data-role="classes"]')).toContainText('/');
    await boxB.check();
    await expect.poll(() => has(page, trPath(CLS_B)), { timeout: 20000 }).toBe(true);
    expect(await noPageScroll(page), 'Translations fits 1366x768').toBe(true);
    const overlaps = await overlapsAtEverySize(page);
    expect(overlaps, 'Translations overlaps:\n' + overlaps.join('\n')).toEqual([]);
    // Opening the OTHER class shows the same recording.
    row = await openRow(CLS_B);
    await expect(row.locator('.tr-done')).toHaveText('✓ Recorded');
    await row.locator('button[data-role="play"]').click();
    await expect.poll(() => row.locator('audio').getAttribute('src'), { timeout: 20000 }).toMatch(/^data:audio\//);
    await shot(page, '06-translations-other-class');
    // Delete removes it from every class.
    await row.locator('button[data-role="delete"]').click();
    await expect(row.locator('button[data-role="record"]')).toBeVisible({ timeout: 30000 });
    expect(await has(page, trPath(CLS_A))).toBe(false);
    expect(await has(page, trPath(CLS_B))).toBe(false);
    expect(problems, 'no script errors').toEqual([]);
  } finally {
    // Leave nothing behind in any of this teacher's classes, also when a step failed.
    await page.evaluate(async key => {
      const ids: string[] = ((0, eval)('typeof trClasses !== "undefined" ? trClasses : []') as any[]).map((c: any) => c.id);
      await Promise.all(ids.map(id => (window as any).firebase.database().ref('posukPractice/translationAudio/' + id + '/' + key).remove().catch(() => undefined)));
    }, KEY).catch(() => undefined);
    await ctx.close();
  }
});
