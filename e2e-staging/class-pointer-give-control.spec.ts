import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';
import { wideWorkbook } from './fixtures/wide-workbook';

// Class Pointer Interactive, "give a boy control" (B3 WT, 17 Dec 2026: the teacher could not give Leibel control to turn the workbook
// pages; B3 ET, 16 Dec: a boy with control could click but not type).
// Teacher + 2 boys, a workbook in "Everyone watches my copy":
//  1. boy A's name is RED (his page has not said it shows the activity): tapping it gives him control (it used to only send it again);
//  2. he turns the page (Next ▶), taps a blank and TYPES in it (English and Hebrew, Backspace), and SCROLLS the page with his wheel;
//     the teacher's copy and boy B's copy show it;
//  3. boy B, without control, cannot type into it;
//  4. ↩ Take back: one click, and A's typing no longer reaches it.
// GitHub Actions (Staging browser tests, specs=class-pointer-give-control.spec.ts) fills in FTT_GIVECTL_PREVIEW / _CLASS / _SHOTS.
const SITE = String(process.env.FTT_GIVECTL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_GIVECTL_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_GIVECTL_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use the temporary class only.');
const SHOTS = process.env.FTT_GIVECTL_SHOTS || path.join('staging-results', 'give-control-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = (credentials?.studentAccounts || []).filter((s: any) => s.classId === 'TEST-ALEF' && /^Test Student A[12]$/.test(s.name))
  .sort((x: any, y: any) => x.name.localeCompare(y.name)).map((s: any) => ({ name: s.name as string, passcode: s.passcode as string }));
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'NOT VERIFIED: needs FTT_GIVECTL_PREVIEW, FTT_GIVECTL_CLASS (temporary class) and the staging credentials.');
test.setTimeout(15 * 60 * 1000);
test.use({ actionTimeout: 60000 });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

const banner = (p: Page) => p.evaluate(() => (document.querySelector('#cpIaView .cpia-banner') as HTMLElement | null)?.textContent || '');
// Where on HIS screen a boy must tap to hit an element of the copy he sees (the copy is scaled to fit).
const replayPoint = (p: Page, selector: string) => p.evaluate((sel) => {
  const frame = document.querySelector('#cpIaView iframe') as HTMLIFrameElement | null;
  const el = frame?.contentDocument?.querySelector(sel) as HTMLElement | null;
  if (!frame || !el) return null;
  const r = frame.getBoundingClientRect(), scale = r.width / (frame.offsetWidth || r.width), e = el.getBoundingClientRect();
  return { x: r.left + (e.left + e.width / 2) * scale, y: r.top + (e.top + e.height / 2) * scale };
}, selector);
// What a boy's copy shows (the copy has no scripts; its fields carry the value the teacher's page has).
const copyState = (p: Page) => p.evaluate(() => {
  const doc = (document.querySelector('#cpIaView iframe') as HTMLIFrameElement | null)?.contentDocument;
  return { page: doc?.getElementById('pageNum')?.textContent || '', blank: (doc?.getElementById('blank') as HTMLInputElement | null)?.value || '' };
});
// The teacher's own (live) activity: the workbook's page, the blank and how far it is scrolled.
async function teacherState(t: Page) {
  // The activity frame in the lesson area (the teacher's page may hold other copies of it, e.g. a Student Screens tile).
  const f = await (await t.locator('#cpInteractive iframe.cpia-frame').first().elementHandle())?.contentFrame();
  {
    if (!f) return null;
    const r = await f.evaluate(() => {
      const blank = document.getElementById('blank') as HTMLInputElement | null;
      if (!blank || !document.getElementById('paper')) return null;
      return { page: document.getElementById('pageNum')?.textContent || '', blank: blank.value, scrolled: Math.round((document.scrollingElement?.scrollTop || 0) + (document.getElementById('workspace')?.scrollTop || 0)) };
    }).catch(() => null);
    if (r) return r;
  }
  return null;
}

test('a boy given control (even from a red name) turns pages, clicks, types and scrolls; Take back ends it in one click', async ({ browser }) => {
  const newPage = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx);
    const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p;
  };
  const t = await newPage();
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 180000 }).toBe(true);
  { const open = t.locator('#cpOpenCheckOpen'); if (await open.isVisible({ timeout: 8000 }).catch(() => false)) await open.click(); }

  const signIn = async (p: Page, boy: { name: string; passcode: string }) => {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    const bar = p.locator('#studentBar:not(.hidden)');
    if (!(await bar.isVisible().catch(() => false))) {
      await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
      await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
      const pick = p.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
      await pick.or(bar).first().waitFor({ timeout: 60000 });
      if (await pick.isVisible()) await pick.click();
    }
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  };
  const a = await newPage(), b = await newPage();
  await signIn(a, boys[0]); await signIn(b, boys[1]);
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 300000 }).toBeGreaterThanOrEqual(2);

  // Open the workbook, "Everyone watches my copy".
  const chooser = t.waitForEvent('filechooser');
  await t.locator('[data-source="openInteractive"]').click();
  await (await chooser).setFiles({ name: 'Give control workbook.html', mimeType: 'text/html', buffer: Buffer.from(wideWorkbook(12, 40)) });
  const choose = t.locator('#cpiaChoose'); await expect(choose).toBeVisible({ timeout: 30000 }); await choose.locator('[data-mode="watch"]').click();
  await expect(t.locator('#cpInteractive')).toBeVisible({ timeout: 30000 });
  const bar = t.locator('.cpia-bar'), names = t.locator('.cpia-bar .cpia-names button');
  await expect(bar).toContainText('Control: You');
  for (const p of [a, b]) await expect.poll(async () => (await copyState(p)).page, { timeout: 90000 }).toBe('1 / 12');
  await expect(t.locator('#cpiaSee')).toHaveText('✓ 2/2 see it', { timeout: 60000 });

  // 1. Boy A's name goes RED, then the teacher taps it.
  const btnA = names.filter({ hasText: boys[0].name });
  // Something covers his screen, so his own page reports that he does not see it (as in class: on another page, behind a window).
  await a.evaluate(() => { const c = document.createElement('div'); c.id = 'testCover'; c.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#333'; document.body.append(c); });
  await expect(btnA).toHaveClass(/cpia-nosee/, { timeout: 60000 });
  await expect(btnA).toHaveAttribute('title', /Tap to send it again to just him and give him control/);
  await shot(t, 'teacher-boyA-name-red-before-giving-control');
  await btnA.click();
  await a.evaluate(() => document.getElementById('testCover')?.remove());
  await expect(bar).toContainText('Control: ' + boys[0].name, { timeout: 10000 });
  await expect(t.getByRole('button', { name: 'Take back' })).toBeEnabled();
  await expect.poll(() => banner(a), { timeout: 60000 }).toContain('Your turn');
  expect(await banner(b)).toContain('watch your teacher');
  await expect(btnA).toHaveClass(/cpia-sees/, { timeout: 60000 });
  await shot(t, 'teacher-red-name-tapped-boyA-has-control');
  await shot(a, 'boyA-Your-turn-banner');

  // 2a. He turns the page himself.
  const next = await replayPoint(a, '#next');
  expect(next, 'Next button in his copy').not.toBeNull();
  await a.mouse.click(next!.x, next!.y);
  await expect.poll(async () => (await teacherState(t))?.page, { timeout: 20000 }).toBe('2 / 12');
  for (const p of [a, b]) await expect.poll(async () => (await copyState(p)).page, { timeout: 30000 }).toBe('2 / 12');
  await shot(a, 'boyA-turned-to-page-2');

  // 2b. He scrolls the page with his mouse wheel (the blank is below what the teacher's screen shows).
  const before = (await teacherState(t))!.scrolled;
  const mid = await replayPoint(a, '#info');
  await a.mouse.move(mid!.x, mid!.y);
  for (let i = 0; i < 3; i++) { await a.mouse.wheel(0, 120); await a.waitForTimeout(150); }
  await expect.poll(async () => (await teacherState(t))!.scrolled, { timeout: 20000 }).toBeGreaterThan(before + 100);
  // His copy follows the teacher's scroll before he taps the blank.
  await a.waitForTimeout(1500);
  await shot(t, 'teacher-page-scrolled-by-boyA');

  // 2c. He taps the blank and types: English letters and numbers (real key presses), Hebrew (as a Hebrew keyboard sends it), Backspace.
  // He keeps scrolling (as a boy would) until the blank is on his screen.
  const copyBottom = () => a.evaluate(() => { const r = (document.querySelector('#cpIaView iframe') as HTMLElement).getBoundingClientRect(); return Math.min(r.bottom, innerHeight) - 20; });
  let blank = await replayPoint(a, '#blank');
  for (let i = 0; i < 10 && blank && blank.y > await copyBottom(); i++) {
    await a.mouse.wheel(0, 120); await a.waitForTimeout(1200); blank = await replayPoint(a, '#blank');
  }
  console.log('blank in his copy at', JSON.stringify(blank), 'copy ends at', await copyBottom());
  expect(blank && blank.y < await copyBottom(), 'the blank is on his screen after scrolling').toBe(true);
  await a.mouse.click(blank!.x, blank!.y);
  await a.waitForTimeout(500);
  await a.keyboard.type('Avraham 7x', { delay: 60 });
  await a.keyboard.press('Backspace');
  await a.evaluate(() => { for (const key of [' ', 'ש', 'ל', 'ו', 'ם']) document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
  await expect.poll(async () => (await teacherState(t))?.blank, { timeout: 20000 }).toBe('Avraham 7 שלום');
  for (const p of [a, b]) await expect.poll(async () => (await copyState(p)).blank, { timeout: 30000 }).toBe('Avraham 7 שלום');
  await shot(a, 'boyA-typed-in-the-blank');
  await shot(b, 'boyB-sees-boyA-typing');
  await shot(t, 'teacher-sees-boyA-typing');

  // 3. Boy B has no control: his typing (even sent straight to the teacher) never reaches the activity.
  await b.keyboard.type('zz');
  await b.evaluate(() => { const w = window as any, v = w.ClassPointerInteractiveView; w.ClassPointerBridge.sendTeacher({ type: 'ia-text', id: v.id(), text: 'HACK' }); w.ClassPointerBridge.sendTeacher({ type: 'ia-key', id: v.id(), key: 'Backspace' }); });
  await t.waitForTimeout(2500);
  expect((await teacherState(t))!.blank).toBe('Avraham 7 שלום');

  // 4. Take back: one click; A's turn ends at once and his typing no longer reaches it.
  await t.getByRole('button', { name: 'Take back' }).click();
  await expect(bar).toContainText('Control: You');
  await expect.poll(() => banner(a), { timeout: 20000 }).toContain('watch your teacher');
  await a.keyboard.type('qq');
  await a.evaluate(() => { const w = window as any, v = w.ClassPointerInteractiveView; w.ClassPointerBridge.sendTeacher({ type: 'ia-text', id: v.id(), text: 'LATE' }); });
  await t.waitForTimeout(2500);
  expect((await teacherState(t))!.blank).toBe('Avraham 7 שלום');
  await shot(t, 'teacher-after-Take-back-Control-You');
  await shot(a, 'boyA-after-Take-back-watching');

  await t.locator('.cpia-stop').click();
  await expect(t.locator('#cpInteractive')).toBeHidden();

  // Clean up: the workbook was kept in the teacher's My files; remove it.
  await t.evaluate(async () => {
    const fb = (window as any).firebase, prefix = (window as any).FTTSavedWorkCore.teacherPrefix(fb.auth().currentUser.uid);
    const found = await fb.storage().ref(prefix).listAll();
    for (const ref of found.items) { if (!ref.name.endsWith('.json')) continue; const m = await ref.getMetadata(); if (m.customMetadata?.kind === 'interactive' && String(m.customMetadata?.displayName || '').startsWith('Give control workbook')) await ref.delete(); }
  }).catch(() => undefined);
});
