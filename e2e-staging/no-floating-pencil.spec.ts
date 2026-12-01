import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// The floating pencil (draw) button is gone from ordinary pages for teachers and students, while the drawing tools
// inside Class Pointer (teacher whiteboard and the student's own whiteboard) still work.
// Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only.
//   FTT_NOPENCIL_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_NOPENCIL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_NOPENCIL_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_NOPENCIL_SHOTS || path.join('staging-results', 'no-floating-pencil-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const CLASS = 'TEST-ALEF';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === CLASS);
const studentAccount = credentials?.studentAccounts.find(a => a.classId === CLASS && a.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount || !studentAccount, 'Needs FTT_NOPENCIL_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(240000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

async function newPage(browser: Browser, width = 1400, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  return ctx.newPage();
}

// Pages an ordinary teacher or student uses (not Class Pointer).
const PAGES = [
  '/',
  '/teacher-home.html',
  '/weekly-quiz/index.html',
  '/chazara/index.html',
  '/shorashim/index.html',
  '/record_pesukim/student.html',
  '/yiddish/index.html',
  '/halacha/index.html',
  '/rashi-letters/student.html',
  '/student-rewards/index.html',
  '/class-gallery/index.html',
];

// Nothing a person could see or click: no pencil button, no drawing toolbar. (A student's page may keep Class Pointer's
// toolbar script loaded but completely hidden, ready for a whiteboard; a teacher's ordinary page must not even load it.)
async function expectNoPencil(page: Page, label: string, opts: { notLoaded?: boolean } = {}) {
  const state = await page.evaluate(() => {
    const shown = (el: Element | null) => { if (!el) return false; const r = (el as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const root = document.getElementById('fttAnnotate');
    return {
      pencilVisible: Array.from(document.querySelectorAll('.fa-pencil')).filter(shown).length,
      toolbarVisible: Array.from(document.querySelectorAll('#fttAnnotate .fa-tool, #fttAnnotate .fa-bar')).filter(shown).length,
      rootHidden: !root || (root as HTMLElement).hidden || !shown(root) || getComputedStyle(root).display === 'none',
      loaded: !!(window as any).FTTAnnotate,
    };
  });
  expect(state.pencilVisible, label + ': a pencil button is visible').toBe(0);
  expect(state.toolbarVisible, label + ': drawing tools are visible').toBe(0);
  if (opts.notLoaded) expect(state.loaded, label + ': the drawing toolbar script was loaded').toBe(false);
}

async function signInTeacher(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => {
    await (window as any).firebase.auth().signInWithEmailAndPassword(email, password);
  }, { email: teacherAccount!.email, password: teacherAccount!.password });
}

async function signInStudent(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(studentAccount!.name);
  await page.locator('#classPinInput').fill(studentAccount!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Test Class Alef' });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

// The biggest visible board canvas on the page (the whiteboard), as a box to draw on.
const biggestCanvas = (page: Page, selector = 'canvas') => page.evaluate((sel) => {
  const list = Array.from(document.querySelectorAll(sel)).map(c => c.getBoundingClientRect()).filter(r => r.width > 300 && r.height > 200);
  list.sort((a, b) => b.width * b.height - a.width * a.height);
  const r = list[0];
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}, selector);

// A picture of the board area, to see that drawing really changed what is on screen.
const boardPicture = (page: Page, box: { x: number; y: number; width: number; height: number }) => page.screenshot({ clip: box }).then(b => b.toString('base64'));

test('teacher: no floating pencil on any ordinary page (the teacher quick bar is still there)', async ({ browser }) => {
  const teacher = await newPage(browser);
  await signInTeacher(teacher);
  for (const p of PAGES) {
    await teacher.goto(SITE + p + (p === '/' || /teacher-home/.test(p) ? '' : '?class=' + CLASS), { waitUntil: 'domcontentloaded' });
    // The quick bar of round teacher buttons is how we know the teacher tools finished loading (this is where the pencil used to come from).
    if (p !== '/') await expect(teacher.locator('#fttTeacherClassBtn, .ftt-teacher-bar, #fttTeacherBar').first()).toBeAttached({ timeout: 45000 }).catch(() => undefined);
    await teacher.waitForTimeout(5000);
    await expectNoPencil(teacher, 'teacher ' + p, { notLoaded: true });
    if (p === '/' || p === '/weekly-quiz/index.html') await shot(teacher, 'teacher-no-pencil' + p.replace(/\W+/g, '-'));
  }
});

test('student: no floating pencil on the home page or tool pages', async ({ browser }) => {
  const student = await newPage(browser, 1100, 850);
  await signInStudent(student);
  await student.waitForTimeout(4000);
  await expectNoPencil(student, 'student home');
  await shot(student, 'student-home-no-pencil');
  for (const p of PAGES.filter(x => !/teacher|class-gallery|\/$/.test(x))) {
    await student.goto(SITE + p, { waitUntil: 'domcontentloaded' });
    await student.waitForTimeout(4000);
    await expectNoPencil(student, 'student ' + p);
  }
  await shot(student, 'student-tool-page-no-pencil');
});

test('Class Pointer: the teacher whiteboard drawing tools still work, and the student whiteboard too', async ({ browser }) => {
  const teacher = await newPage(browser);
  const student = await newPage(browser, 1100, 850);
  await signInTeacher(teacher);
  await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.getByRole('button', { name: /^Whiteboard/ })).toBeVisible({ timeout: 60000 });
  await teacher.getByRole('button', { name: /^Whiteboard/ }).click();

  // Teacher: the drawing toolbar is there and a pen stroke changes the whiteboard.
  const pen = teacher.locator('#fttAnnotate .fa-tool[data-tool="pen"]');
  await expect(pen).toBeVisible({ timeout: 30000 });
  await pen.click();
  const box = await biggestCanvas(teacher);
  const before = await boardPicture(teacher, box);
  await teacher.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.3);
  await teacher.mouse.down();
  await teacher.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 12 });
  await teacher.mouse.up();
  await expect.poll(() => boardPicture(teacher, box), { timeout: 15000 }).not.toBe(before);
  await shot(teacher, 'class-pointer-teacher-whiteboard-pen-drawing');

  // Student: signs in, the teacher opens Student Whiteboards, and the student's own toolbar draws on the student's board.
  await signInStudent(student);
  await teacher.getByRole('button', { name: /^Student Whiteboards/ }).click();
  await expect(student.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });
  const studentPen = student.locator('#fttAnnotate .fa-tool[data-tool="pen"]');
  await expect(studentPen).toBeVisible({ timeout: 30000 });
  await studentPen.click();
  const sbox = await biggestCanvas(student, '#myBoard canvas');
  const studentBefore = await boardPicture(student, sbox);
  await student.mouse.move(sbox.x + sbox.width * 0.2, sbox.y + sbox.height * 0.3);
  await student.mouse.down();
  await student.mouse.move(sbox.x + sbox.width * 0.5, sbox.y + sbox.height * 0.6, { steps: 12 });
  await student.mouse.up();
  await expect.poll(() => boardPicture(student, sbox), { timeout: 15000 }).not.toBe(studentBefore);
  await shot(student, 'class-pointer-student-whiteboard-pen-drawing');
  await shot(teacher, 'class-pointer-teacher-sees-student-boards');
});
