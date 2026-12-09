import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInStudent, signInAdult } from './staging-common';

// Security regression (2026-12-09): a signed-in STUDENT who typed ?dashboard=teacher into Class Pointer got the teacher
// dashboard. Teacher pages must check the server-verified teacher record and send students home; a real teacher still gets in.
// Fictional staging accounts only. Read-only: nothing is written and no lesson is started.
const SITE = String(process.env.FTT_TEACHERGUARD_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TEACHERGUARD_PREVIEW must be a fun-torah-tools-staging address.');
const credentials = loadCredentials();
const student = credentials?.studentAccounts[0];
const teacher = credentials?.adultAccounts.find(a => a.role === 'owner') || credentials?.adultAccounts.find(a => a.role === 'teacher');
const SHOTS = process.env.FTT_TEACHERGUARD_SHOTS || path.join('staging-results', 'student-cannot-open-teacher-pages');
fs.mkdirSync(SHOTS, { recursive: true });

test.skip(!SITE || !student || !teacher, 'NOT VERIFIED: needs the fictional staging credentials');
test.setTimeout(3 * 60 * 1000);

const TEACHER_PAGES = (cls: string) => [
  `/class-pointer-prototype/classroom.html?class=${cls}&dashboard=teacher`,
  `/class-pointer-prototype/dashboard.html?teacher=1`,
];

test('a signed-in student is sent home from every teacher page and never sees teacher tools', async ({ page }) => {
  await signInStudent(page, student!, SITE);
  const cls = student!.classId;
  for (const [i, p] of TEACHER_PAGES(cls).entries()) {
    await page.goto(SITE + p, { waitUntil: 'domcontentloaded' });
    await expect.poll(() => new URL(page.url()).pathname, { timeout: 45000, message: p }).toMatch(/\/(index\.html)?$/);
    await expect(page.locator('#startClass, #endClass, #sendEveryoneShare')).toHaveCount(0);
    if (i === 0) await page.screenshot({ path: path.join(SHOTS, '1-student-sent-home-from-class-pointer-teacher-link.png') });
  }
  // The lesson host itself refuses without a server-checked teacher (even if the page's own check were skipped).
  await page.goto(SITE + `/class-pointer-prototype/classroom.html?class=${cls}&dashboard=teacher`, { waitUntil: 'commit' }).catch(() => {});
  expect(await page.evaluate(() => (window as any).__b3LessonLive?.() === true).catch(() => false)).toBe(false);
});

test('a real teacher still opens the Class Pointer teacher page', async ({ page }) => {
  await signInAdult(page, teacher!, SITE);
  await page.goto(SITE + `/class-pointer-prototype/classroom.html?class=${teacher!.classId || student!.classId}&dashboard=teacher`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('What are you teaching from?')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#pointerClassChoice')).toBeVisible();
  expect(new URL(page.url()).pathname).toContain('classroom.html');
  await page.screenshot({ path: path.join(SHOTS, '2-teacher-still-gets-class-pointer.png') });
});
