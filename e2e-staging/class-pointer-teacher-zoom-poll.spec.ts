import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Live report 3 Dec: the teacher zoomed (Ctrl + mouse wheel) while sharing; the boys saw the poll but could not tap an answer and one
// boy's screen looked wrong. In the session's OWN temporary class: the teacher shares a whiteboard, zooms it with Ctrl + wheel and
// shrinks his window (what browser zoom does to the page), then sends a poll. Each boy (on the home page and on another page) must
// have the whole lesson picture inside his own screen, see the poll as an open dialog fully inside his screen, and TAP an answer
// (a real click: it fails if anything covers the button); the teacher must see the answer.
//   FTT_ZOOMPOLL_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_ZOOMPOLL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ZOOMPOLL_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_ZOOMPOLL_SHOTS || path.join('staging-results', 'zoom-poll-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
type Adult = { role: string; email: string; password: string; uid?: string; classId?: string };
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as Adult | undefined;
const boys = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A1');
test.skip(!SITE || !teacher?.uid || boys.length < 1, 'Needs FTT_ZOOMPOLL_PREVIEW and the fictional staging credentials file.');
test.setTimeout(420000);

let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'zoom-poll', '--student', 'test_student_alef', '--teacher', teacher!.uid!).split(/\s+/).pop()!; });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

const lessonShown = (page: Page) => page.evaluate(() => {
  const o = document.getElementById('fttTeacherLessonOverlay');
  return !!o && getComputedStyle(o).display !== 'none' && o.getBoundingClientRect().width > 0;
});
// Everything the boy must be able to see: the lesson overlay and the poll dialog sit fully inside HIS window.
const insideScreen = (page: Page, selector: string) => page.evaluate((sel) => {
  const el = document.querySelector(sel) as HTMLElement | null; if (!el) return { found: false } as any;
  const r = el.getBoundingClientRect();
  return { found: true, left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: window.innerWidth, h: window.innerHeight };
}, selector);

test('teacher zooms (Ctrl + wheel) and shrinks his window; the boy’s picture fits his screen and he can tap the poll', async ({ browser }) => {
  const mk = async (w: number, h: number) => { const ctx = await browser.newContext({ viewport: { width: w, height: h } }); contexts.push(ctx); const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const t = await mk(1400, 900);
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher!.email, password: teacher!.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

  // A boy on the home page and a smaller laptop-sized window.
  const b = boys[0];
  const s = await mk(1100, 700);
  await s.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(s.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await s.locator('#studentNameInput').fill(b.name);
  await s.locator('#classPinInput').fill(b.passcode);
  await s.locator('#studentSignInBtn').click();
  const pick = s.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(s.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(s.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await expect(t.getByText(/^[1-9]\d* of \d+ joined/)).toBeVisible({ timeout: 150000 });

  // Whiteboard shown to students, then zoomed with Ctrl + the mouse wheel over the lesson.
  await t.locator('[data-source="openWhiteboard"]').click();
  await t.locator('[data-action="quick-stop"]').click();
  await expect(t.locator('[data-action="quick-stop"]')).toContainText('Stop sharing');
  await expect.poll(() => lessonShown(s), { timeout: 90000 }).toBe(true);
  const box = (await t.locator('#stage').boundingBox())!;
  await t.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 3; i++) { await t.keyboard.down('Control'); await t.mouse.wheel(0, -300); await t.keyboard.up('Control'); await t.waitForTimeout(400); }
  const zoomText = await t.locator('.pdf-zoom-label').first().textContent().catch(() => '');
  console.log('TEACHER ZOOM LABEL', zoomText);
  await shot(t, 'teacher-zoomed-with-ctrl-wheel');
  // What the browser's own page zoom does to the page: the same window, fewer CSS pixels (200% zoom = half the size).
  await t.setViewportSize({ width: 700, height: 450 });
  await t.waitForTimeout(1500);
  await shot(t, 'teacher-window-at-200-percent-page-zoom');

  // The boy's lesson picture must still fit entirely inside his own screen.
  await expect.poll(() => lessonShown(s), { timeout: 30000 }).toBe(true);
  const ov = await insideScreen(s, '#fttTeacherLessonOverlay');
  expect(ov.found).toBe(true);
  expect(ov.left).toBeGreaterThanOrEqual(-1); expect(ov.top).toBeGreaterThanOrEqual(-1);
  expect(ov.right).toBeLessThanOrEqual(ov.w + 1); expect(ov.bottom).toBeLessThanOrEqual(ov.h + 1);
  const vid = await s.evaluate(() => { const v = document.querySelector('#fttTeacherLessonOverlay video') as HTMLVideoElement | null; if (!v) return null; const r = v.getBoundingClientRect(); return { w: r.width, h: r.height, vw: v.videoWidth, vh: v.videoHeight, iw: window.innerWidth, ih: window.innerHeight }; });
  console.log('BOY VIDEO', JSON.stringify(vid));
  expect(vid).not.toBeNull(); expect(vid!.w).toBeLessThanOrEqual(vid!.iw + 1); expect(vid!.h).toBeLessThanOrEqual(vid!.ih + 1);
  await shot(s, 'boy-picture-fits-his-screen-after-teacher-zoom');

  // Poll: the dialog is open and fully on the boy's screen, and a REAL tap on an answer works.
  await t.getByRole('button', { name: /Poll/ }).click();
  await t.getByRole('button', { name: 'Send', exact: true }).click();
  const yes = s.getByRole('button', { name: '👍 Yes', exact: true });
  await expect(yes).toBeVisible({ timeout: 60000 });
  const dlg = await insideScreen(s, 'dialog.cp-poll[open]');
  console.log('BOY POLL DIALOG', JSON.stringify(dlg));
  expect(dlg.found).toBe(true);
  expect(dlg.left).toBeGreaterThanOrEqual(-1); expect(dlg.top).toBeGreaterThanOrEqual(-1);
  expect(dlg.right).toBeLessThanOrEqual(dlg.w + 1); expect(dlg.bottom).toBeLessThanOrEqual(dlg.h + 1);
  await shot(s, 'boy-sees-the-poll-fully-on-screen');
  await yes.click();                               // fails if anything covers or blocks the button
  await expect(s.getByText('✅ You picked: 👍 Yes', { exact: true })).toBeVisible({ timeout: 30000 });
  await expect(t.locator('dialog.cp-poll .cp-poll-roster li', { hasText: b.name })).toContainText('Yes', { timeout: 30000 });
  await shot(t, 'teacher-sees-the-boys-answer');
});
