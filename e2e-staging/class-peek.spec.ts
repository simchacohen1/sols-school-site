import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Peek: the class picker's "this tab only" choice. One fictional staging teacher with two temporary classes, in two real
// tabs of one browser (they share localStorage and each has its own sessionStorage, exactly like his own tabs).
//   FTT_PEEK_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app   FTT_STAGING_CREDENTIALS_FILE=<ignored local file>
const SITE = String(process.env.FTT_PEEK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PEEK_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_PEEK_SHOTS || path.join('staging-results', 'class-peek-shots');
fs.mkdirSync(SHOTS, { recursive: true });
type Adult = { role: string; email: string; password: string; uid?: string; classId?: string };
const teacher = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as Adult | undefined;
test.skip(!SITE || !teacher?.uid, 'Needs FTT_PEEK_PREVIEW and the fictional staging credentials.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(420000);

let CLS_A = '', CLS_B = '', n = 0;
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
const make = (name: string) => helper('create', '--name', name, '--student', 'test_student_alef', '--teacher', teacher!.uid!).split(/\s+/).pop()!;
test.beforeAll(() => { const run = Date.now().toString(36); CLS_A = make('peek-a-' + run); CLS_B = make('peek-b-' + run); });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  for (const id of [CLS_A, CLS_B]) if (id) { try { helper('delete', id); } catch { console.error('Could not delete the temporary class ' + id); } }
});

const NAME = (id: string) => 'Temp Test ' + id.slice(5);
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const tag = (p: Page) => p.locator('#fttTeacherClassBtn .ftt-class-name');
const peekTag = (p: Page) => p.locator('#fttPeekTag');
const peeks = async (p: Page, id: string) => { await expect(peekTag(p)).toBeVisible({ timeout: 45000 }); await expect(p.locator('#fttPeekName')).toHaveText(NAME(id)); await expect(peekTag(p)).toContainText('Peeking:'); };
const onShared = async (p: Page, id: string) => { await expect(tag(p)).toHaveText(NAME(id), { timeout: 45000 }); await expect(tag(p)).toBeVisible(); await expect(peekTag(p)).toHaveCount(0); };
// A mark on the window is lost by any reload or navigation: proves that a tab really was left alone.
const mark = (p: Page) => p.evaluate(() => { (window as any).__peekMark = 'same page'; });
const untouched = async (p: Page, why: string) => expect(await p.evaluate(() => (window as any).__peekMark), why).toBe('same page');
const pick = async (p: Page, id: string) => { await tag(p).click(); await p.locator('#fttTeacherClassMenu button', { hasText: NAME(id) }).click(); };
// The tag takes real room: it is inside the window and covers no other control of its bar.
async function tagIsClear(p: Page) {
  const bad = await p.evaluate(() => {
    const t = document.getElementById('fttPeekTag')!, r = t.getBoundingClientRect(), out: string[] = [];
    if (r.left < 0 || r.top < 0 || r.right > innerWidth + 1) out.push('outside the window');
    const root = t.closest('.th-top,.cp-topbar,#fttTeacherQuickStrip') || document.body;
    root.querySelectorAll('button,a,select').forEach(x => {
      if (t.contains(x)) return; const b = x.getBoundingClientRect(); if (!b.width || !b.height || getComputedStyle(x).visibility === 'hidden') return;
      if (b.left < r.right - 1 && b.right > r.left + 1 && b.top < r.bottom - 1 && b.bottom > r.top + 1) out.push(x.id || x.textContent!.trim());
    });
    // The tag may not push any other button of the bar out of the window, or make the page wider than it.
    if (root !== document.body) root.querySelectorAll('button,a,select').forEach(x => { const b = x.getBoundingClientRect(); if (b.width && b.height && getComputedStyle(x).visibility !== 'hidden' && b.right > innerWidth + 1) out.push('pushed out: ' + (x.id || x.textContent!.trim())); });
    if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page wider than the window: ' + document.documentElement.scrollWidth);
    const kids = [...t.children].map(c => c.getBoundingClientRect());
    kids.forEach((k, i) => { if (k.right > r.right + 1 || (i && k.left < kids[i - 1].right - 1)) out.push('its own parts'); });
    return out;
  });
  expect(bad, 'nothing overlaps the Peeking tag').toEqual([]);
}
async function teacherContext(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const first = await ctx.newPage();
  await first.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await first.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await first.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher!.email, password: teacher!.password });
  // The class all tabs start on.
  await first.evaluate(id => { const u = (window as any).firebase.auth().currentUser.uid; for (const k of [u, '*']) { localStorage.setItem('b3TeacherClass:' + k, id); localStorage.setItem('b3TeacherClassLast:' + k, id); } }, CLS_A);
  await first.close();
  return ctx;
}
async function open(ctx: BrowserContext, url: string) {
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  await page.goto(SITE + url, { waitUntil: 'domcontentloaded' });
  return page;
}

test('Peek from the class tag: only this tab switches, the tag shows, Back ends it, normal picking moves both tabs', async ({ browser }) => {
  const ctx = await teacherContext(browser);
  const one = await open(ctx, '/activity-history/index.html'), two = await open(ctx, '/multiplayer/index.html?class=' + CLS_A);   // as Teacher Home links it
  await onShared(one, CLS_A); await onShared(two, CLS_A);
  await shot(two, 'tab-2-before-on-shared-class');
  await mark(two);

  await tag(one).click();
  const peekBtn = one.locator(`#fttTeacherClassMenu [data-peek-class="${CLS_B}"]`);
  await expect(peekBtn).toBeVisible();
  await expect(one.locator(`#fttTeacherClassMenu [data-peek-class="${CLS_A}"]`), 'no Peek at the class he is already on').toHaveCount(0);
  await shot(one, 'tab-1-class-menu-with-peek');
  await peekBtn.click();
  await peeks(one, CLS_B); await tagIsClear(one);
  await shot(one, 'tab-1-peeking');
  await two.waitForTimeout(3000);
  await untouched(two, 'the other tab did not refresh'); await onShared(two, CLS_A);
  await shot(two, 'tab-2-still-on-shared-class');

  // It lasts in this tab: a refresh and another page. A new tab starts on the shared class.
  await one.reload({ waitUntil: 'domcontentloaded' }); await peeks(one, CLS_B);
  await one.goto(SITE + '/multiplayer/index.html?class=' + CLS_B, { waitUntil: 'domcontentloaded' }); await peeks(one, CLS_B);
  await expect(one.locator('#status, .notice').first()).toContainText(NAME(CLS_B), { timeout: 45000 });
  const three = await open(ctx, '/activity-history/index.html'); await onShared(three, CLS_A); await three.close();

  await one.locator('#fttPeekBack').click();
  await onShared(one, CLS_A); await untouched(two, 'Back does not refresh the other tab either');
  await shot(one, 'tab-1-after-back');

  // Normal picking works as before.
  await pick(one, CLS_B);
  await onShared(one, CLS_B); await onShared(two, CLS_B);
  expect(await two.evaluate(() => (window as any).__peekMark), 'a normal pick does move the other tab').toBeUndefined();
  await shot(two, 'tab-2-followed-a-normal-pick');
});

test('while peeking: a switch in another tab does not move it, a normal pick ends the peek for all tabs, closing the tab ends it', async ({ browser }) => {
  const ctx = await teacherContext(browser);
  const one = await open(ctx, '/activity-history/index.html'), two = await open(ctx, '/activity-history/index.html');
  await onShared(one, CLS_A); await onShared(two, CLS_A);
  await tag(one).click(); await one.locator(`#fttTeacherClassMenu [data-peek-class="${CLS_B}"]`).click(); await peeks(one, CLS_B);
  await one.waitForLoadState('load'); await mark(one);
  await pick(two, CLS_B); await onShared(two, CLS_B);
  await pick(two, CLS_A); await onShared(two, CLS_A);
  await one.waitForTimeout(2000); await untouched(one, 'the peeking tab stays put'); await peeks(one, CLS_B);
  // Choosing the peeked class by its name makes it the class for every tab.
  await one.locator('#fttPeekName').click(); await one.locator('#fttTeacherClassMenu button', { hasText: NAME(CLS_B) }).click();
  await onShared(one, CLS_B); await onShared(two, CLS_B);
  // Peek again and close the tab: nothing is left behind.
  await tag(one).click(); await one.locator(`#fttTeacherClassMenu [data-peek-class="${CLS_A}"]`).click(); await peeks(one, CLS_A);
  await one.close();
  await onShared(two, CLS_B);
  const later = await open(ctx, '/activity-history/index.html'); await onShared(later, CLS_B);
});

test('Teacher Home and Class Pointer: Peek is in their own class box, and the tag fits at every window size', async ({ browser }) => {
  const ctx = await teacherContext(browser);
  const home = await open(ctx, '/teacher-home.html'), two = await open(ctx, '/teacher-home.html');
  for (const p of [home, two]) await expect(p.locator('#homeClassPick')).toHaveValue(CLS_A, { timeout: 60000 });
  await expect(home.locator('#homeClassPick optgroup[data-ftt-peek] option[value="peek:' + CLS_B + '"]')).toHaveCount(1, { timeout: 30000 });
  await expect(home.locator('#homeClassPick option[value="peek:' + CLS_A + '"]')).toHaveCount(0);
  await shot(home, 'teacher-home-before');
  await mark(two);
  await home.locator('#homeClassPick').selectOption('peek:' + CLS_B);
  await peeks(home, CLS_B); await expect(home.locator('#homeClassPick')).toHaveValue(CLS_B); await expect(home.locator('.th-classpick')).toBeHidden();
  for (const [w, h] of [[1536, 864], [1440, 900], [1366, 768], [1280, 720], [1024, 768]]) {
    await home.setViewportSize({ width: w, height: h }); await home.waitForTimeout(700); await tagIsClear(home); await shot(home, 'teacher-home-peeking-' + w);
  }
  await untouched(two, 'the other Teacher Home did not refresh'); await expect(two.locator('#homeClassPick')).toHaveValue(CLS_A); await expect(peekTag(two)).toHaveCount(0);
  await shot(two, 'other-teacher-home-still-on-shared-class');

  // Class Pointer opened in the peeking tab: the tag takes the place of its class box.
  await home.goto(SITE + '/class-pointer-prototype/classroom.html?dashboard=teacher&class=' + CLS_B, { waitUntil: 'domcontentloaded' });
  await peeks(home, CLS_B);
  for (const [w, h] of [[1536, 864], [1440, 900], [1366, 768], [1280, 720], [1024, 768]]) {
    await home.setViewportSize({ width: w, height: h }); await home.waitForTimeout(1500); await tagIsClear(home); await shot(home, 'class-pointer-peeking-' + w);
  }
  await home.locator('#fttPeekBack').click();
  await expect(home.locator('#pointerClassChoice')).toHaveValue(CLS_A, { timeout: 60000 }); await expect(peekTag(home)).toHaveCount(0);
  await expect(home.locator('#pointerClassChoice option[value="peek:' + CLS_B + '"]'), 'Class Pointer offers Peek too').toHaveCount(1, { timeout: 30000 });
  await untouched(two, 'the other tab was left alone to the end');

  // Back on Teacher Home works without a reload.
  await home.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(home.locator('#homeClassPick')).toHaveValue(CLS_A, { timeout: 60000 });
  await home.locator('#homeClassPick option[value="peek:' + CLS_B + '"]').waitFor({ state: 'attached', timeout: 30000 });
  await home.locator('#homeClassPick').selectOption('peek:' + CLS_B); await peeks(home, CLS_B);
  await home.locator('#fttPeekBack').click();
  await expect(home.locator('#homeClassPick')).toHaveValue(CLS_A); await expect(home.locator('.th-classpick')).toBeVisible(); await expect(peekTag(home)).toHaveCount(0);
});
