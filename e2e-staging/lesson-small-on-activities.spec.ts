import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials } from './staging-common';
import { findOverlaps } from '../e2e/helpers/overlap-detector';

// A teacher's shared screen must not get in the way of a boy's game: on a game or an activity it opens in a small column beside
// the page, he can hide it, his choice is remembered on the next pages, and "Show large to everyone" opens it large.
// One teacher and two fictional boys in this test's OWN temporary class.
//   FTT_LESSONSMALL_PREVIEW = the preview address, FTT_STAGING_CREDENTIALS_FILE = the ignored credentials file.
const SITE = String(process.env.FTT_LESSONSMALL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LESSONSMALL_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LESSONSMALL_SHOTS || path.join('staging-results', 'lesson-small-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const WS = 'b3-2026', DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
test.skip(!SITE || alef.length < 2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_LESSONSMALL_PREVIEW and the fictional staging credentials to run this');
test.setTimeout(12 * 60 * 1000);

let CLASS = '', ownerToken = '', n = 0;
const contexts: BrowserContext[] = [];
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8', env: { ...process.env, FTT_STAGING_ID_TOKEN: ownerToken } }).trim().split(/\s+/).pop()!;

// A picture that changes by itself stands in for the screen the browser would ask the teacher to choose.
const FAKE_SCREEN = () => {
  Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { configurable: true, value: async () => {
    const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 720;
    const ctx = canvas.getContext('2d')!; let f = 0;
    setInterval(() => { f++; ctx.fillStyle = '#fef9c3'; ctx.fillRect(0, 0, 1280, 720); ctx.fillStyle = '#14532d'; ctx.font = '700 84px sans-serif'; ctx.fillText("Teacher's shared screen", 150, 340); ctx.fillRect(100 + (f * 20) % 1000, 460, 90, 60); }, 200);
    return canvas.captureStream(8);
  } });
};
async function newPage(browser: Browser, viewport: { width: number; height: number }, fake = false) {
  const ctx = await browser.newContext({ viewport });
  contexts.push(ctx);
  if (fake) await ctx.addInitScript(FAKE_SCREEN);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signIn(page: Page, s: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(s.name);
  await page.locator('#classPinInput').fill(s.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
test.beforeAll(async () => {
  const cfg = await (await fetch('https://fun-torah-tools-staging.web.app/staging/firebase-config.generated.js')).text();
  const key = JSON.parse(/Object\.freeze\((\{.*?\})\)/.exec(cfg)![1]).apiKey;
  const r: any = await (await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(key), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: (ownerAccount as any).email, password: (ownerAccount as any).password, returnSecureToken: true }) })).json();
  if (!r.idToken) throw new Error('could not sign in the staging owner to make the temporary class');
  ownerToken = r.idToken;
  const members: Record<string, any> = await (await fetch(`${DB}/b3Games/workspaces/${WS}/classes/TEST-ALEF/members.json?auth=${encodeURIComponent(ownerToken)}`)).json() || {};
  const ids = alef.slice(0, 2).map(s => Object.keys(members).find(id => (members[id]?.name || '').trim().toLowerCase() === s.name.trim().toLowerCase()) || '');
  if (ids.some(id => !id)) throw new Error('could not match the fictional boys to their ids');
  CLASS = tempClass('create', '--name', 'lesson-small-' + Date.now().toString(36), ...ids.flatMap(id => ['--student', id]), '--teacher', (teacherAccount as any).uid);
});
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { tempClass('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

const overlay = (p: Page) => p.locator('#fttTeacherLessonOverlay');
const where = (p: Page) => p.evaluate(() => {
  const o = document.getElementById('fttTeacherLessonOverlay')!, r = o.getBoundingClientRect(), v = o.querySelector('video')!;
  return { left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height), vw: document.documentElement.clientWidth, body: Math.round(document.body.getBoundingClientRect().right), scroll: document.documentElement.scrollHeight - innerHeight, playing: !v.paused && v.videoWidth > 0 };
});
// Everything of the page that is drawn under the lesson column (should be nothing).
const under = (p: Page) => p.evaluate(() => {
  const o = document.getElementById('fttTeacherLessonOverlay')!, r = o.getBoundingClientRect(), bad: string[] = [];
  for (const el of Array.from(document.querySelectorAll('button,a[href],input,select,textarea,canvas,iframe,img,h1,h2,h3,p'))) {
    if (o.contains(el)) continue;
    const box = el.getBoundingClientRect(), s = getComputedStyle(el), b = { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height };
    // A row that scrolls inside its own box (the Yiddish game shelf) is cut off at that box's edge, not under the lesson.
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') { const q = p.getBoundingClientRect(); b.right = Math.min(b.right, q.right); b.width = b.right - b.left; }
    if (b.width < 4 || b.height < 4 || s.visibility === 'hidden' || s.display === 'none' || b.bottom <= 0 || b.top >= innerHeight) continue;
    if (b.right > r.left + 1 && b.left < r.right && b.bottom > r.top && b.top < r.bottom) bad.push(el.tagName + '#' + el.id + ' ' + (el.textContent || '').trim().slice(0, 30));
  }
  return bad;
});
const GAMES: [string, string][] = [
  ['tag-lobby', '/multiplayer/playground.html?classId=CLASS'], ['dreidel-on-ice', '/multiplayer/ice.html?classId=CLASS'], ['shorashim', '/shorashim/revamp/'],
  ['class-activity', '/class-activities/view.html'], ['chazara', '/chazara-cycle/'], ['gematria', '/gematria/'], ['game-show', '/game-show/player.html'], ['halacha', '/halacha/'], ['yiddish', '/yiddish/'],
];

test("a shared screen stays beside a boy's game, can be hidden, and opens large when the teacher asks", async ({ browser }) => {
  const teacher = await newPage(browser, { width: 1366, height: 768 }, true);
  await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, teacherAccount as any);
  await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => teacher.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);
  await expect(teacher.locator('[data-action="quick-large"]'), 'nothing shared yet: no button').toBeHidden();

  // He is in a game when the teacher starts to share her screen.
  const boy = await newPage(browser, { width: 1366, height: 768 }), other = await newPage(browser, { width: 1366, height: 768 });
  await signIn(boy, alef[0]); await signIn(other, alef[1]);
  const linked = (p: Page) => p.waitForFunction(() => (window as any).ClassPointerLinkStatus?.kind === 'ok', null, { timeout: 90000 });
  await boy.goto(SITE + '/multiplayer/playground.html?classId=' + CLASS, { waitUntil: 'domcontentloaded' });
  await linked(boy); await linked(other);
  const scrollBefore = await boy.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  await shot(boy, 'boy-in-game-before-the-share');
  await teacher.evaluate(() => (document.getElementById('shareScreen') as HTMLButtonElement).click());
  await expect(overlay(boy)).toBeVisible({ timeout: 60000 });
  await expect.poll(async () => (await where(boy)).playing, { timeout: 60000 }).toBe(true);
  let w = await where(boy);
  console.log('game', JSON.stringify(w), 'scroll before', scrollBefore);
  expect(w.width, 'small on a game').toBe(250);
  expect(w.body, 'the page ends where the lesson starts').toBeLessThanOrEqual(w.left + 1);
  await boy.waitForTimeout(1500); expect.soft(await under(boy)).toEqual([]);
  await shot(boy, 'boy-in-game-lesson-is-small-beside-it');
  // On the home page it still opens large.
  await expect(overlay(other)).toBeVisible({ timeout: 60000 });
  expect((await where(other)).width).toBe(1366);
  await shot(other, 'boy-on-home-page-lesson-is-large');

  // 24 Dec 2026: he presses Back to Activity on Home. It stays closed when his page loads again, and he can open it himself.
  await other.locator('#fttTeacherLessonOverlay button').filter({ hasText: 'Back to Activity' }).first().click();
  await expect(overlay(other)).toBeHidden();
  await other.reload({ waitUntil: 'domcontentloaded' }); await linked(other);
  const openAgain = other.locator('#fttShowTeacherLesson');
  await expect(openAgain).toBeVisible({ timeout: 60000 });
  await other.waitForTimeout(6000);
  await expect(overlay(other), 'still closed after the page loaded again').toBeHidden();
  await shot(other, 'boy-on-home-page-closed-lesson-stays-closed-after-reload');
  await openAgain.click(); await expect(overlay(other)).toBeVisible();

  // Every game and activity: beside the page, nothing under it, nothing overlapping.
  for (const [name, url] of GAMES) {
    await boy.goto(SITE + url.replace('CLASS', CLASS), { waitUntil: 'domcontentloaded' });
    await linked(boy);
    await expect(overlay(boy), name).toBeVisible({ timeout: 60000 });
    await expect.poll(async () => (await where(boy)).playing, { timeout: 60000 }).toBe(true);
    await boy.waitForTimeout(1500);
    const at = await where(boy), bad = await under(boy), over = await findOverlaps(boy);
    console.log(name, JSON.stringify(at), JSON.stringify(bad), JSON.stringify(over));
    await shot(boy, 'small-beside-' + name);
    expect.soft(at.width <= 250 || at.height <= 140, name + ': a column or a row, never the whole screen').toBe(true);
    expect.soft(bad, name + ': nothing under the lesson').toEqual([]);
    expect.soft(over, name + ': nothing overlaps').toEqual([]);
  }

  // A real running game: two boys play a round of Tag with the lesson beside it.
  for (const p of [boy, other]) { await p.goto(SITE + '/multiplayer/playground.html?game=tag&pgdebug=1&classId=' + CLASS, { waitUntil: 'domcontentloaded' }); await expect(p.locator('#pgLobby')).toBeVisible({ timeout: 60000 }); await linked(p); await expect(overlay(p)).toBeVisible({ timeout: 60000 }); }
  await boy.locator('#pgCreate').click();
  const join = other.locator('#pgRooms .pg-room').getByRole('button', { name: 'Join' });
  await expect(join).toBeVisible({ timeout: 40000 }); await join.click();
  await expect(boy.locator('#pgStart')).toContainText('2 players', { timeout: 30000 }); await boy.locator('#pgStart').click();
  const game = (p: Page) => p.evaluate(() => (window as any).__pgDebug.state());
  await expect.poll(async () => (await game(boy)).phase, { timeout: 40000 }).toBe('play');
  await expect.poll(async () => (await where(boy)).playing, { timeout: 60000 }).toBe(true);
  await boy.waitForTimeout(1500);
  const x0 = (await game(boy)).x; await boy.keyboard.down('ArrowLeft'); await boy.waitForTimeout(500); await boy.keyboard.up('ArrowLeft');
  const x1 = (await game(boy)).x; await boy.keyboard.down('ArrowRight'); await boy.waitForTimeout(900); await boy.keyboard.up('ArrowRight');
  expect.soft(Math.max(Math.abs(x1 - x0), Math.abs((await game(boy)).x - x1)), 'his keys still move him').toBeGreaterThan(1);
  await shot(boy, 'boy-playing-tag-lesson-beside-the-game');
  expect.soft(await under(boy), 'nothing of the running game is under the lesson').toEqual([]);
  expect.soft(await findOverlaps(boy)).toEqual([]);

  // Hide, and it stays hidden on the next pages, also on the home page.
  await boy.goto(SITE + '/multiplayer/playground.html?classId=' + CLASS, { waitUntil: 'domcontentloaded' });
  await linked(boy); await expect(overlay(boy)).toBeVisible({ timeout: 60000 });
  await boy.locator('#fttHideTeacherShare').click();
  await expect.poll(async () => (await where(boy)).width).toBe(46);
  await boy.waitForTimeout(700); expect.soft(await under(boy)).toEqual([]);
  await boy.waitForTimeout(10000);
  await expect(overlay(boy), 'the tab stays, so he can bring it back').toBeVisible();
  await shot(boy, 'boy-hid-the-lesson');
  await boy.goto(SITE + '/shorashim/revamp/', { waitUntil: 'domcontentloaded' });
  await linked(boy); await expect(overlay(boy)).toBeVisible({ timeout: 60000 });
  expect((await where(boy)).width, 'remembered on the next page').toBe(46);
  await boy.locator('#fttHideTeacherShare').click();
  await expect.poll(async () => (await where(boy)).width).toBe(250);
  await expect.poll(async () => (await where(boy)).playing, { timeout: 20000 }).toBe(true);

  // The teacher needs everyone.
  await boy.locator('#fttHideTeacherShare').click();
  await expect(teacher.locator('[data-action="quick-large"]')).toBeVisible();
  await shot(teacher, 'teacher-show-large-to-everyone-button');
  expect.soft(await findOverlaps(teacher)).toEqual([]);
  await teacher.setViewportSize({ width: 1024, height: 640 }); await teacher.waitForTimeout(1200);
  await shot(teacher, 'teacher-small-laptop'); expect.soft(await findOverlaps(teacher)).toEqual([]);
  await teacher.setViewportSize({ width: 1366, height: 768 }); await teacher.waitForTimeout(800);
  await teacher.locator('[data-action="quick-large"]').click();
  await expect.poll(async () => (await where(boy)).width, { timeout: 15000 }).toBe(1366);
  await expect.poll(async () => (await where(boy)).playing, { timeout: 20000 }).toBe(true);
  await shot(boy, 'boy-sees-it-large-after-the-teacher-pressed');
  await boy.goto(SITE + '/multiplayer/playground.html?classId=' + CLASS, { waitUntil: 'domcontentloaded' });
  await linked(boy); await expect(overlay(boy)).toBeVisible({ timeout: 60000 });
  expect((await where(boy)).width, 'large on his next page too').toBe(1366);
  await boy.locator('#fttShrinkTeacherShare').click();
  await expect.poll(async () => (await where(boy)).width, 'he can go back to small').toBe(250);

  // A small window: a row at the top, still nothing covered.
  await boy.setViewportSize({ width: 900, height: 640 });
  await expect.poll(async () => (await where(boy)).width).toBeGreaterThan(800);
  expect((await where(boy)).height).toBeLessThan(140);
  await boy.waitForTimeout(700); expect.soft(await under(boy)).toEqual([]);
  await shot(boy, 'narrow-window-lesson-is-a-row-on-top');
  await boy.setViewportSize({ width: 1366, height: 768 });

  // The teacher stops: the page gets its full width back.
  await teacher.evaluate(() => (document.getElementById('stopScreen') as HTMLButtonElement).click());
  await expect(overlay(boy)).toBeHidden({ timeout: 30000 });
  await expect.poll(() => boy.evaluate(() => document.documentElement.style.paddingRight)).toBe('');
  await expect(teacher.locator('[data-action="quick-large"]')).toBeHidden();
  await boy.waitForTimeout(1500);
  await shot(boy, 'boy-after-the-teacher-stopped');
  expect.soft(await findOverlaps(boy)).toEqual([]);
});
