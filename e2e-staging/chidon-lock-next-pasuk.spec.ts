import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Chumash חידון: when the teacher locks the class, "Next Posuk" must not get a boy past the lock on any posuk.
// Fictional staging accounts, the session's OWN temporary class. Set FTT_CHIDON_PREVIEW to the preview address.
const SITE = String(process.env.FTT_CHIDON_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CHIDON_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_CHIDON_SHOTS || path.join('staging-results', 'chidon-lock-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;
test.skip(!SITE || !alef.length || !teacherAccount, 'NOT VERIFIED: set FTT_CHIDON_PREVIEW and the fictional staging credentials');
let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test('locked class: Next Posuk in Chidon keeps the lock on every posuk', async ({ browser }) => {
  test.setTimeout(10 * 60 * 1000);
  let CLASS = '';
  try { tempClass('delete', 'TEST-CHIDON-LOCK'); } catch (_) { /* nothing left over */ }
  CLASS = tempClass('create', '--name', 'chidon-lock', '--student', 'test_student_alef', '--teacher', teacherAccount.uid);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const teacherCtx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  try {
    const s = await ctx.newPage(), t = await teacherCtx.newPage();
    s.on('dialog', d => d.accept().catch(() => undefined));
    await s.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await s.locator('#studentNameInput').fill(alef[0].name);
    await s.locator('#classPinInput').fill(alef[0].passcode);
    await s.locator('#studentSignInBtn').click();
    const name = 'Temp Test ' + CLASS.slice(5);
    const pick = s.getByRole('button', { name });
    await pick.or(s.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible()) await pick.click();
    await expect(s.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    await signInAdult(t, teacherAccount, SITE);

    const setWindow = async (win: Record<string, unknown> | null) => {
      await t.goto(`${SITE}/record_pesukim/teacher.html`, { waitUntil: 'domcontentloaded' });
      await expect.poll(() => t.evaluate(() => { try { return !!(window as any).firebase.auth().currentUser && typeof (window as any).firebase.database().ref === 'function'; } catch (e) { return false; } }), { timeout: 60000 }).toBe(true);
      await t.evaluate(async ([cls, w]) => {
        const ref = (window as any).firebase.database().ref(`b3Games/workspaces/b3-2026/classes/${cls}/posukPracticeLimit`);
        if (w) await ref.set(w); else await ref.remove();
      }, [CLASS, win] as const);
    };
    // The teacher opens only Bereishis 1:1-3 for the class.
    await setWindow({ startSefer: 'Bereishis', startPerek: 1, startPosuk: 1, endSefer: 'Bereishis', endPerek: 1, endPosuk: 3 });
    await s.goto(`${SITE}/record_pesukim/student.html?mode=quiz&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#perekSelect option[value="1"]')).toBeAttached({ timeout: 60000 });
    await s.selectOption('#perekSelect', '1');
    await expect(s.locator('#posukSelect option[value="3"]')).toBeAttached({ timeout: 60000 });
    await expect(s.locator('#posukSelect option[value="4"]')).toHaveCount(0);
    await s.selectOption('#posukSelect', '3');
    await s.waitForTimeout(3000);
    await shot(s, 'on-the-last-open-posuk');
    const press = async () => {
      await s.evaluate(() => (document.getElementById('nextPosukBtn') as HTMLButtonElement).click());
      await s.keyboard.press('Enter').catch(() => undefined);
      await s.waitForTimeout(3000);
    };
    await press();
    await shot(s, 'after-next-posuk-at-the-edge');
    expect(await s.locator('#posukSelect').inputValue(), 'Next Posuk must not go past the last open posuk').toBe('3');
    await expect(s.locator('#nextPosukBtn')).toBeDisabled();

    // The teacher narrows the window to 1:1-2 while the boy is on posuk 3: he must not stay on 3, and Next must not bring it back.
    await setWindow({ startSefer: 'Bereishis', startPerek: 1, startPosuk: 1, endSefer: 'Bereishis', endPerek: 1, endPosuk: 2 });
    await s.waitForTimeout(5000);
    await shot(s, 'teacher-narrowed-the-window');
    await press();
    await press();
    await shot(s, 'after-next-posuk-with-narrower-window');
    expect(['', '1', '2']).toContain(await s.locator('#posukSelect').inputValue());
    await expect(s.locator('#posukSelect option[value="3"]')).toHaveCount(0);

    // The teacher closes everything: Next does nothing at all.
    await setWindow({ closed: true });
    await s.waitForTimeout(5000);
    await press();
    await shot(s, 'teacher-closed-everything');
    await expect(s.locator('#posukSelect option[value]:not([value=""])')).toHaveCount(0);
    await expect(s.locator('#nextPosukBtn')).toBeDisabled();

    // The teacher opens the window again, the boy picks a posuk, then the teacher LOCKS the class: Next Posuk must not get past the lock.
    await setWindow({ startSefer: 'Bereishis', startPerek: 1, startPosuk: 1, endSefer: 'Bereishis', endPerek: 1, endPosuk: 3 });
    await s.waitForTimeout(5000);
    await s.selectOption('#perekSelect', '1');
    await expect(s.locator('#posukSelect option[value="2"]')).toBeAttached({ timeout: 30000 });
    await s.selectOption('#posukSelect', '1');
    await s.waitForTimeout(3000);
    await t.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    const lockBtn = t.locator('[data-cp-big="locked"]');
    await expect(lockBtn).toBeVisible({ timeout: 60000 });
    await lockBtn.click();
    await expect(t.locator('.cp-status')).toContainText('LOCKED', { timeout: 30000 });
    const cover = s.locator('#b3-gate-overlay, #b3StudentLockCover').first();
    await expect(cover).toBeVisible({ timeout: 60000 });
    await shot(s, 'class-locked-cover-showing');
    const before = await s.locator('#posukSelect').inputValue();
    const box = await s.locator('#nextPosukBtn').boundingBox();
    if (box) await s.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await press(); await press();
    await shot(s, 'after-next-posuk-while-class-locked');
    await expect(cover, 'the lock cover is still there after Next Posuk').toBeVisible();
    expect(await s.locator('#posukSelect').inputValue(), 'Next Posuk must not move while the class is locked').toBe(before);

  } finally {
    await ctx.close(); await teacherCtx.close();
    try { tempClass('delete', CLASS); } catch (_) { console.error('Could not delete the temporary class ' + CLASS); }
  }
});
