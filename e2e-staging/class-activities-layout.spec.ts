import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { menuAction, openUpload } from './class-activities-ui';

// Class Activities at phone width and half-screen width: nothing may overflow sideways, buttons stay reachable.
// Same environment variables as class-activities.spec.ts. Uses the session's own temporary class.
const SITE = String(process.env.FTT_ACTIVITIES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ACTIVITIES_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_ACTIVITIES_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_ACTIVITIES_SHOTS || path.join('staging-results', 'class-activities-layout');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const student = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const FIXTURE = path.join(__dirname, 'fixtures', 'class-activity-sample.html');
const SIZES = [{ name: 'phone', width: 375, height: 812 }, { name: 'half-screen', width: 640, height: 800 }];

test.skip(!SITE || !CLASS || !student || !teacherAccount, 'NOT VERIFIED: set FTT_ACTIVITIES_PREVIEW, FTT_ACTIVITIES_CLASS and the fictional credentials');
test.setTimeout(4 * 60 * 1000);

const noSideScroll = async (page: Page, what: string) => {
  const info = await page.evaluate(() => ({
    over: document.documentElement.scrollWidth - window.innerWidth,
    // Which elements reach past the right edge (so a failure names the culprit).
    wide: Array.from(document.querySelectorAll('body *')).filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1; }).slice(0, 6).map(e => e.tagName + '#' + e.id + '.' + String(e.className).slice(0, 40) + ' right=' + Math.round(e.getBoundingClientRect().right) + ' pos=' + getComputedStyle(e).position),
  }));
  expect(info.over, what + ' must not scroll sideways: ' + JSON.stringify(info.wide)).toBeLessThanOrEqual(1);
};
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async b => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return r.json();
}, body);

test('teacher and student pages fit phone and half-screen widths', async ({ browser }) => {
  const tctx = await browser.newContext({ viewport: { width: 1100, height: 800 } }), sctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  const t = await tctx.newPage(), s = await sctx.newPage();
  t.on('dialog', d => d.accept().catch(() => undefined));
  try {
    await signInAdult(t, teacherAccount!, SITE);
    const mine = await call(t, { action: 'mine' });
    for (const a of mine.activities || []) if (a.name.includes('Layout check')) await call(t, { action: 'delete', id: a.id });
    await call(t, { action: 'upload', name: 'Layout check: a long activity title that has to wrap nicely on a small screen', classIds: [CLASS], html: fs.readFileSync(FIXTURE, 'utf8') });
    await s.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await s.locator('#studentNameInput').fill(student!.name);
    await s.locator('#classPinInput').fill(student!.passcode);
    await s.locator('#studentSignInBtn').click();
    const pick = s.getByRole('button', { name: CLASS_LABEL });
    await pick.or(s.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible()) await pick.click();
    await expect(s.locator('#studentBar')).toBeVisible({ timeout: 45000 });

    for (const size of SIZES) {
      await t.setViewportSize({ width: size.width, height: size.height });
      await s.setViewportSize({ width: size.width, height: size.height });

      // No ?class= here: that would also make the site's own top bar show this long test class name, which is wider than a phone.
      await t.goto(SITE + '/class-activities/teacher.html', { waitUntil: 'domcontentloaded' });
      await expect(t.locator('#classPick')).toBeVisible({ timeout: 45000 });
      await t.locator('#classPick').selectOption(CLASS);
      await expect(t.locator('#list .row').first()).toBeVisible({ timeout: 45000 });
      await noSideScroll(t, 'teacher page at ' + size.name);
      await t.screenshot({ path: path.join(SHOTS, `teacher-${size.name}.png`), fullPage: true });
      for (const label of ['Open', 'Hide from students', 'More actions']) await expect(t.getByRole('button', { name: label }).first()).toBeVisible();
      await t.getByRole('button', { name: 'More actions' }).first().click();
      for (const label of ['Rename', 'Replace file', 'Move to folder', 'Which classes', 'Saved progress', 'Reset progress', 'Archive', 'Delete']) await expect(t.getByRole('menuitem', { name: label })).toBeVisible();
      await t.keyboard.press('Escape');

      await s.goto(SITE + '/class-activities/index.html', { waitUntil: 'domcontentloaded' });
      await expect(s.locator('#cards .card').first()).toBeVisible({ timeout: 45000 });
      await noSideScroll(s, 'student list at ' + size.name);
      await s.screenshot({ path: path.join(SHOTS, `student-list-${size.name}.png`) });

      await s.locator('#cards .card').first().click();
      const frame = s.frameLocator('iframe');
      await expect(frame.locator('#title')).toHaveText('Sample activity is running', { timeout: 45000 });
      await noSideScroll(s, 'student viewer at ' + size.name);
      const box = await s.locator('iframe').boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(size.width - 2);   // the activity fills the width
      expect(box!.height).toBeGreaterThan(size.height * 0.7);      // and most of the height
      await expect(s.locator('#b3NavBack')).toBeVisible();
      await s.screenshot({ path: path.join(SHOTS, `student-viewer-${size.name}.png`) });
    }
  } finally {
    try { const mine = await call(t, { action: 'mine' }); for (const a of mine.activities || []) if (a.name.includes('Layout check')) await call(t, { action: 'delete', id: a.id }); } catch (_) { /* best effort */ }
    await tctx.close(); await sctx.close();
  }
});
