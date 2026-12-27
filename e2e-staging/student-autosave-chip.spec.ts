import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// The "Saving… / ✓ Saved" chip must be visible on a student's own whiteboard (it used to sit behind the board layer).
// Runs on a preview channel of fun-torah-tools-staging with fictional TEST-ALEF accounts only.
//   FTT_CHIP_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_CHIP_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CHIP_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_CHIP_SHOTS || path.join('staging-results', 'student-autosave-chip-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const CLASS = 'TEST-ALEF';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === CLASS);
const studentAccount = credentials?.studentAccounts.find(a => a.classId === CLASS && a.name === 'Test Student A1');
test.skip(!SITE || !teacherAccount || !studentAccount, 'Needs FTT_CHIP_PREVIEW and the fictional staging credentials file.');
test.setTimeout(180000);

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

test('a student sees the Saved chip on their own whiteboard', async ({ browser }) => {
  const teacherCtx = await browser.newContext({ viewport: { width: 1300, height: 850 } });
  const studentCtx = await browser.newContext({ viewport: { width: 1000, height: 780 } });
  try {
    const teacher = await teacherCtx.newPage();
    await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
    await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
    await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
    await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(teacher.getByRole('button', { name: 'Whiteboard', exact: true })).toBeVisible({ timeout: 60000 });

    const student = await studentCtx.newPage();
    await student.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await student.locator('#studentNameInput').fill(studentAccount!.name);
    await student.locator('#classPinInput').fill(studentAccount!.passcode);
    await student.locator('#studentSignInBtn').click();
    const pick = student.getByRole('button', { name: /Class Alef/ });
    await pick.or(student.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible()) await pick.click();
    await expect(student.locator('#studentBar')).toBeVisible({ timeout: 45000 });

    await teacher.getByRole('button', { name: /^Student Whiteboards/ }).click();
    await expect(student.locator('#myBoard .boards-bar')).toBeVisible({ timeout: 60000 });
    const board = student.locator('#myBoard canvas').first();
    const box = (await board.boundingBox())!;
    await student.locator('#fttAnnotate .fa-tool[data-tool="pen"]').click().catch(() => undefined);
    await student.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
    await student.mouse.down();
    await student.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6, { steps: 12 });
    await student.mouse.up();

    // The chip says Saved, and nothing is drawn over it (it is made clickable only for this check).
    await expect(student.locator('.ftt-autosave')).toContainText('Saved', { timeout: 60000 });
    const onTop = await student.evaluate(() => {
      const chip = document.querySelector('.ftt-autosave') as HTMLElement;
      chip.style.pointerEvents = 'auto';
      const r = chip.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      chip.style.pointerEvents = 'none';
      return !!hit && (hit === chip || chip.contains(hit));
    });
    expect(onTop, 'the Saved chip is on top of the student whiteboard').toBe(true);
    await shot(student, 'student-board-saved-chip');
  } finally {
    await teacherCtx.close().catch(() => undefined);
    await studentCtx.close().catch(() => undefined);
  }
});
