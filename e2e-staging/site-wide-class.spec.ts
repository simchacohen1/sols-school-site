import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// One class choice for the whole teacher site. Runs on a staging preview of the branch, in the session's OWN two
// temporary fictional classes (scripts/staging-test-class.mjs), with a fictional staging teacher. Pages that are
// open at the same time in one browser are the "tabs": they share the saved choice exactly as real tabs do.
//   FTT_SITECLASS_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_SITECLASS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SITECLASS_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SITECLASS_SHOTS || path.join('staging-results', 'site-class-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
type Adult = { role: string; email: string; password: string; uid?: string; classId?: string };
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as Adult | undefined;
test.skip(!SITE || !teacher?.uid, 'Needs FTT_SITECLASS_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(420000);

let CLS_A = '', CLS_B = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
const make = (name: string) => helper('create', '--name', name, '--student', 'test_student_alef', '--teacher', teacher!.uid!).split(/\s+/).pop()!;
const contexts: BrowserContext[] = [];
test.beforeAll(() => { const run = Date.now().toString(36); CLS_A = make('siteclass-a-' + run); CLS_B = make('siteclass-b-' + run); });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  for (const id of [CLS_A, CLS_B]) if (id) { try { helper('delete', id); } catch { console.error('Could not delete the temporary class ' + id); } }
});

const NAME = (id: string) => 'Temp Test ' + id.slice(5);
const tag = (page: Page) => page.locator('#fttTeacherClassBtn .ftt-class-name');
const label = (page: Page) => page.locator('#fttTeacherClassBtn .ftt-class-label');
const expectTag = (page: Page, id: string, timeout = 45000) => expect(tag(page)).toHaveText(NAME(id), { timeout });

async function teacherContext(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 850 } });
  contexts.push(ctx);
  const first = await ctx.newPage();
  first.on('dialog', d => d.accept().catch(() => undefined));
  await first.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await first.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await first.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher!.email, password: teacher!.password });
  return { ctx, first };
}
async function open(ctx: BrowserContext, url: string) {
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  await page.goto(SITE + url, { waitUntil: 'domcontentloaded' });
  return page;
}
async function switchTo(page: Page, id: string) {
  await tag(page).click();
  await page.locator('#fttTeacherClassMenu button', { hasText: NAME(id) }).click();
}

test('the class chosen once is used by every teacher page, in every open tab, and kept', async ({ browser }) => {
  const { ctx, first } = await teacherContext(browser);
  // The teacher's shared class is A (a ?class= link alone no longer sets it: tests/class-never-changes-by-itself.test.cjs).
  await first.evaluate(id => { const u = (window as any).firebase.auth().currentUser.uid; for (const k of [u, '*']) { localStorage.setItem('b3TeacherClass:' + k, id); localStorage.setItem('b3TeacherClassLast:' + k, id); } }, CLS_A);
  const a = await open(ctx, `/weekly-quiz/teacher.html?class=${CLS_A}`);
  await expectTag(a, CLS_A);
  await expect(a.locator('#fttTeacherClassBtn')).toBeVisible();
  await shot(a, 'tab-A-weekly-quiz-on-class-A');

  // Other teacher pages, opened with NO class in the link, land on A, never on the first class or ET.
  const posuk = await open(ctx, '/record_pesukim/teacher.html');
  const history = await open(ctx, '/activity-history/index.html');
  const multiplayer = await open(ctx, '/multiplayer/index.html?class=' + CLS_A);   // as Teacher Home links it; without a class the page asks
  const showTeacher = await open(ctx, '/game-show/teacher.html');
  await expectTag(posuk, CLS_A); await expectTag(history, CLS_A); await expectTag(multiplayer, CLS_A); await expectTag(showTeacher, CLS_A);
  await expect(multiplayer.locator('#status, .notice').first()).toContainText(NAME(CLS_A), { timeout: 45000 });
  await shot(posuk, 'posuk-practice-grading-also-on-A');
  await shot(multiplayer, 'multiplayer-center-also-on-A');

  // The tag is big and has its own colour.
  const box = await tag(a).evaluate(el => { const b = el.closest('button')!; const cs = getComputedStyle(b); return { h: b.getBoundingClientRect().height, bg: cs.backgroundColor, fs: parseFloat(cs.fontSize) }; });
  expect(box.h).toBeGreaterThanOrEqual(40); expect(box.fs).toBeGreaterThanOrEqual(20);
  const colourA = box.bg;

  // Switch on tab A: every other open tab moves to B on its own.
  await switchTo(a, CLS_B);
  await expectTag(a, CLS_B);
  await expectTag(posuk, CLS_B); await expectTag(history, CLS_B); await expectTag(multiplayer, CLS_B); await expectTag(showTeacher, CLS_B);
  await expect(multiplayer.locator('#status, .notice').first()).toContainText(NAME(CLS_B), { timeout: 45000 });
  const colourB = await tag(posuk).evaluate(el => getComputedStyle(el.closest('button')!).backgroundColor);
  expect(colourB, 'each class has its own colour').not.toBe(colourA);
  await shot(posuk, 'other-tab-followed-to-class-B-posuk');
  await shot(multiplayer, 'other-tab-followed-to-class-B-multiplayer');

  // It stays after a refresh and for a page opened later (the next day it is the same saved choice).
  await posuk.reload({ waitUntil: 'domcontentloaded' });
  await expectTag(posuk, CLS_B);
  const later = await open(ctx, '/class-activities/teacher.html');
  await expectTag(later, CLS_B);
  const stored = await later.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('b3TeacherClass:')).map(k => localStorage.getItem(k)));
  expect(stored.every(v => v === CLS_B)).toBe(true);
  await shot(later, 'class-activities-opened-later-on-B');
  await first.close();
});

test('a live Class Pointer lesson keeps its class, then follows the shared choice when it ends', async ({ browser }) => {
  const { ctx, first } = await teacherContext(browser);
  const a = await open(ctx, '/weekly-quiz/teacher.html?class=' + CLS_B);
  await expectTag(a, CLS_B);
  // On the Class Pointer page the class being taught is its own big coloured picker (the page has one toolbar).
  const picker = (p: Page) => p.locator('#pointerClassChoice');
  const expectPicker = (p: Page, id: string, timeout = 45000) => expect(picker(p).locator('option:checked')).toHaveText(NAME(id), { timeout });
  const live = (p: Page) => p.waitForFunction(() => (window as any).__b3LessonLive && (window as any).__b3LessonLive(), null, { timeout: 90000 });
  const lesson = await open(ctx, '/class-pointer-prototype/classroom.html?dashboard=teacher&class=' + CLS_B);
  await expectPicker(lesson, CLS_B);
  await live(lesson);   // the lesson opens by itself
  await shot(lesson, 'lesson-live-on-class-B');

  // Another tab moves the site to A: ordinary tabs follow, the live lesson stays on B.
  await switchTo(a, CLS_A);
  await expectTag(a, CLS_A);
  await expect(lesson.locator('html')).toHaveAttribute('data-b3-held', '1', { timeout: 20000 });
  await expectPicker(lesson, CLS_B, 20000);
  expect(new URL(lesson.url()).searchParams.get('class')).toBe(CLS_B);
  await shot(lesson, 'lesson-still-on-B-while-site-is-on-A');
  await shot(a, 'other-tab-on-A');

  // Once the lesson ends it follows the shared choice again.
  await lesson.evaluate(() => (document.getElementById('endClass') as HTMLButtonElement).click());
  await lesson.waitForFunction(() => !(window as any).__b3LessonLive(), null, { timeout: 30000 });
  await expectPicker(lesson, CLS_A, 30000);
  expect(new URL(lesson.url()).searchParams.get('class')).toBe(CLS_A);
  await shot(lesson, 'lesson-ended-follows-A');

  // The first tab has moved to A and opens A's lesson by itself. A second tab on A would then only be its Student Screens
  // window (teacher-tabs.js: one lesson per class), never a live lesson of its own, so close the first tab before opening it.
  await lesson.close();

  // Switching on the live lesson's own tab is the one way to move it (it asks first and ends that lesson).
  const lesson2 = await open(ctx, '/class-pointer-prototype/classroom.html?dashboard=teacher&class=' + CLS_A);
  await expectPicker(lesson2, CLS_A);
  await live(lesson2);
  await picker(lesson2).selectOption(CLS_B);
  await expectPicker(lesson2, CLS_B, 45000);
  await expectTag(a, CLS_B, 45000);
  await shot(lesson2, 'switched-on-the-lesson-tab-itself');
  await first.close();
});
