import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { wire, BASE } from './helpers/synthetic-site';
import { overlapsAtEverySize } from './helpers/overlap-detector';

// Class timer (class-timer-student.js): with a teacher's timer running, EVERY student page shows the countdown strip at
// the top, and the strip never covers anything and never makes a page scroll that did not scroll without it (1366x768
// and the usual sweep sizes). Synthetic and local: the database answers with one running timer for the boy's class.
// The real database, teacher and boys are tested on staging (e2e-staging/class-timer.spec.ts).
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough for this page sweep');

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { STUDENT_PAGES } = require('../tests/student-lock-pages.manifest.cjs');
const LINK: Record<string, string> = { 'class-pointer-prototype/classroom.html': '?class=et&dashboard=teacher' };
const NOT_TESTABLE_HERE = new Set(['class-gallery/index.html']);

// The boy is signed in to class ET, and ET has a 5-minute timer "Finish page 7" running.
async function withTimer(context: BrowserContext, state: 'running' | 'paused' = 'running') {
  await context.addInitScript((state) => {
    const w = window as any, fb = w.firebase;
    if (!fb) return;
    const timer = state === 'running'
      ? { state: 'running', endsAt: Date.now() + 5 * 60000, durationMs: 5 * 60000, label: 'Finish page 7', runId: 'synthtimer01', at: Date.now(), by: 'synthetic-teacher' }
      : { state: 'paused', remainingMs: 90000, durationMs: 5 * 60000, label: 'Finish page 7', runId: 'synthtimer01', at: Date.now(), by: 'synthetic-teacher' };
    const snap = (v: any) => ({ val: () => v, exists: () => v != null, forEach: () => {}, key: 'x', numChildren: () => 0 });
    const timerRef = (p: string): any => ({
      on: (_e: string, cb: Function) => { setTimeout(() => cb(snap(p === 'classTimer/b3-2026/et' ? timer : p === '.info/serverTimeOffset' ? 0 : null)), 0); return cb; },
      off: () => {}, once: async () => snap(p === 'classTimer/b3-2026/et' ? timer : null), child: (c: string) => timerRef(p + '/' + c),
      set: async () => {}, remove: async () => {}, toString: () => p,
    });
    const orig = fb.database;
    const patched: any = Object.assign(() => { const d = orig(); return { ...d, ref: (p?: string) => (/^(classTimer\/|\.info\/serverTimeOffset)/.test(p || '') ? timerRef(p!) : d.ref(p)) }; }, orig);
    fb.database = patched; fb.apps[0].database = patched;
    const user = fb.auth().currentUser;
    user.getIdTokenResult = async () => ({ claims: { b3StudentId: 'test_student', b3ClassId: 'et' } });
  }, state);
}

// The strip, started by student-lock.js; on a page where the synthetic stand-ins keep student-lock.js from reaching
// the database, it is started directly (same file, same placement), so its layout is still checked on every page.
async function stripShown(page: Page) {
  const strip = page.locator('#b3ClassTimerStrip');
  try { await strip.waitFor({ state: 'visible', timeout: 5000 }); return; } catch { /* start it directly */ }
  await page.evaluate(async () => {
    const w = window as any;
    if (!w.B3ClassTimerStudent) await new Promise<void>((ok, bad) => { const s = document.createElement('script'); s.src = '/class-timer-student.js?v=e2e'; s.onload = () => ok(); s.onerror = () => bad(new Error('no strip script')); document.head.appendChild(s); });
    w.B3ClassTimerStudent.start(w.firebase.database(), { base: location.origin + '/' });
  });
  await strip.waitFor({ state: 'visible', timeout: 5000 });
}

// True when the page scrolls with the strip but did not scroll without it (strip, its room and any shrink-to-fit taken away).
const stripMakesScroll = (page: Page) => page.evaluate(() => {
  const html = document.documentElement, se = document.scrollingElement || html, s = document.getElementById('b3ClassTimerStrip');
  const scrolls = () => se.scrollHeight > innerHeight + 2;
  if (!s || !scrolls()) return false;
  const keep = { zoom: document.body.style.zoom, pad: html.style.paddingTop, box: html.style.boxSizing, display: s.style.display };
  s.style.display = 'none'; document.body.style.zoom = ''; html.style.paddingTop = ''; html.style.boxSizing = '';
  const without = scrolls();
  s.style.display = keep.display; document.body.style.zoom = keep.zoom; html.style.paddingTop = keep.pad; html.style.boxSizing = keep.box;
  return !without;
});

// What is really drawn at the countdown's spot: "visible" alone does not notice a full-screen cover on top of the strip.
const stripOnTop = (page: Page) => page.evaluate(() => {
  const t = document.querySelector('#b3ClassTimerStrip .b3t-time');
  if (!t) return 'no strip';
  const r = t.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return hit && hit.closest('#b3ClassTimerStrip') ? 'on top' : 'covered by ' + (hit ? hit.tagName + (hit.id ? '#' + hit.id : '') : 'nothing');
});

test.describe('class timer strip on every student page', () => {
  test.describe.configure({ mode: 'parallel' });
  for (const rel of Object.keys(STUDENT_PAGES).sort()) {
    test(rel, async ({ context }) => {
      test.setTimeout(90_000);
      test.skip(NOT_TESTABLE_HERE.has(rel), 'Needs an outside library');
      await wire(context, 'student');
      await withTimer(context);
      const page = await context.newPage();
      await page.setViewportSize({ width: 1366, height: 768 });
      await page.goto(BASE + '/' + rel + (LINK[rel] || ''), { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(800);
      await stripShown(page);
      await expect(page.locator('#b3ClassTimerStrip')).toContainText('Finish page 7');
      await expect(page.locator('#b3ClassTimerStrip')).toContainText(/[45]:\d\d/);
      // At the top of the window, full width, in its own row (nothing of the page above it).
      const box = await page.locator('#b3ClassTimerStrip').boundingBox();
      expect(box && Math.round(box.y)).toBe(0);
      await page.waitForTimeout(3200);   // pinned top bars are moved below the strip within a few seconds
      expect(await stripOnTop(page), `${rel}: nothing covers the timer strip`).toBe('on top');
      expect(await stripMakesScroll(page), `${rel}: the timer strip makes the page scroll at 1366x768`).toBe(false);
      const problems = await overlapsAtEverySize(page);
      expect(problems, `Things overlap on ${rel} with the class timer showing:\n  ` + problems.join('\n  ')).toEqual([]);
    });
  }
});

// Regression (staging 2026-12-14): the "Games are closed" cover (fixed, inset:0, higher z-index) hid the strip and Time's up.
test('a full-screen cover such as "Games are closed" starts below the strip instead of hiding it', async ({ context }) => {
  await wire(context, 'student');
  await withTimer(context);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(BASE + '/gematria/index.html', { waitUntil: 'domcontentloaded' });
  await stripShown(page);
  await page.evaluate(() => {
    const a = document.createElement('div'); a.id = 'coverInset';
    a.style.cssText = 'position:fixed;inset:0;z-index:2147483635;background:#f5f7fa';
    const b = document.createElement('div'); b.id = 'coverVh';
    b.style.cssText = 'position:fixed;top:0;left:0;width:300px;height:100vh;z-index:2147483640;background:#ddd';
    document.body.append(a, b);
  });
  await expect.poll(() => stripOnTop(page), { timeout: 3000, message: 'the strip is not hidden by the cover' }).toBe('on top');
  const boxes = await page.evaluate(() => ['coverInset', 'coverVh'].map((id) => { const r = document.getElementById(id)!.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }));
  expect(boxes, 'both covers run from under the strip to the bottom of the window').toEqual([[32, 768], [32, 768]]);
});

test('mute button turns the beep off and stays off on the next page', async ({ context }) => {
  await wire(context, 'student');
  await withTimer(context);
  const page = await context.newPage();
  await page.goto(BASE + '/gematria/index.html', { waitUntil: 'domcontentloaded' });
  await stripShown(page);
  const mute = page.locator('#b3ClassTimerStrip .b3t-mute');
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await mute.click();   // a real click: a full-screen cover now starts below the strip, and the games-closed gate lets the strip's button through
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect(mute).toHaveText('🔕');
  await page.goto(BASE + '/halacha/index.html', { waitUntil: 'domcontentloaded' });
  await stripShown(page);
  await expect(page.locator('#b3ClassTimerStrip .b3t-mute')).toHaveAttribute('aria-pressed', 'true');
});

test('a paused timer shows (paused) and does not count down', async ({ context }) => {
  await wire(context, 'student');
  await withTimer(context, 'paused');
  const page = await context.newPage();
  await page.goto(BASE + '/gematria/index.html', { waitUntil: 'domcontentloaded' });
  await stripShown(page);
  await expect(page.locator('#b3ClassTimerStrip')).toContainText('1:30 (paused)');
  await page.waitForTimeout(2000);
  await expect(page.locator('#b3ClassTimerStrip')).toContainText('1:30 (paused)');
});

test('teacher bar has the ⏱ button; it opens presets, a label box and Custom without covering anything', async ({ context }) => {
  await wire(context, 'teacher');
  const page = await context.newPage();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(BASE + '/gematria/index.html?class=et', { waitUntil: 'domcontentloaded' });
  const btn = page.locator('#fttTeacherQuickTimer');
  await expect(btn).toBeVisible({ timeout: 15_000 });
  await btn.click();
  const panel = page.locator('#fttClassTimerPanel');
  await expect(panel).toBeVisible();
  for (const m of [1, 2, 3, 5, 10]) await expect(panel.locator(`[data-minutes="${m}"]`)).toBeVisible();
  await expect(page.locator('#fttClassTimerLabel')).toBeVisible();
  await expect(page.locator('#fttClassTimerCustom')).toBeVisible();
  const p = await panel.boundingBox();
  expect(p && p.y + p.height <= 768).toBe(true);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  const problems = await overlapsAtEverySize(page);
  expect(problems, 'Things overlap with the ⏱ button in the bar:\n  ' + problems.join('\n  ')).toEqual([]);
});

test('Class Pointer: the ⏱ button sits in the dark top bar', async ({ context }) => {
  await wire(context, 'teacher');
  const page = await context.newPage();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(BASE + '/class-pointer-prototype/classroom.html?class=et&dashboard=teacher', { waitUntil: 'domcontentloaded' });
  // The offline stand-in keeps Class Pointer's top bar hidden (no lesson): the button must be inside it; staging checks it on screen.
  await expect(page.locator('.cp-topbar #fttTeacherQuickTimer')).toBeAttached({ timeout: 15_000 });
  const problems = await overlapsAtEverySize(page);
  expect(problems, 'Things overlap in Class Pointer with the ⏱ button:\n  ' + problems.join('\n  ')).toEqual([]);
});
