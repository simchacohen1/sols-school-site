import { expect, type Browser, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { loadCredentials, signInAdult } from './staging-common';

// Shared by posuk-smaller-parts.spec.ts (pages) and posuk-smaller-parts-send.spec.ts (send, grade, teacher save).
// Fictional staging accounts and the run's own temporary class only.
export const credentials = loadCredentials();
export const student = () => credentials!.studentAccounts.find(s => s.name === 'Test Student A1')!;
export const teacher = () => credentials!.adultAccounts.find(a => a.email === 'teacher.alef@funtorahtools-staging.test')!;
export const VIEW = { width: 1366, height: 768 };
export const LAUNCH = { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] };

export function shooter(dir: string) {
  return async (page: Page, name: string, fullPage = false) => { if (dir) { fs.mkdirSync(dir, { recursive: true }); if (fullPage) await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: path.join(dir, name + '.png'), fullPage }); } };
}
export async function teacherPage(browser: Browser, site: string, cls: string) {
  const page = await (await browser.newContext({ viewport: VIEW })).newPage();
  await signInAdult(page, teacher(), site);
  await page.goto(`${site}/record_pesukim/teacher.html?class=${cls}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#gradeTabBtn')).toBeVisible({ timeout: 60000 });
  // Bereishis 22 and 23 are open to practice and to send, in the temporary class only.
  const opened = await page.evaluate(async cls => {
    try {
      const w = window as any;
      for (const rule of ['p:Vayeira_22', 'p:ChayeiSarah_23']) await w.B3SiteSettings.manageClassAccessAction(cls, 'submissionOpenChange', { op: 'open', rule });
      await w.firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + cls + '/posukPracticeLimit').set({ startSefer: 'Bereishis', startPerek: 22, startPosuk: 1, endSefer: 'Bereishis', endPerek: 23, endPosuk: 20 });
      return true;
    } catch (e) { return String(e); }
  }, cls);
  expect(opened).toBe(true);
  return page;
}
export async function studentPage(browser: Browser, site: string, cls: string) {
  const page = await (await browser.newContext({ viewport: VIEW, permissions: ['microphone'] })).newPage();
  await page.goto(site + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(student().name);
  await page.locator('#classPinInput').fill(student().passcode);
  await page.locator('#studentSignInBtn').click();
  // He is in more than one class: always the run's temporary one.
  const mine = page.getByRole('button', { name: new RegExp(cls.replace(/^TEST-/, ''), 'i') });
  await mine.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await mine.first().isVisible()) await mine.first().click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  return page;
}
export const openPosuk = async (page: Page, site: string, perek: number, posuk: number) => {
  await page.goto(`${site}/record_pesukim/student.html?sefer=Bereishis&perek=${perek}&posuk=${posuk}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#combinedRecordBtn, #splitOffBtn').filter({ visible: true }).first()).toBeVisible({ timeout: 60000 });
};
/* A clean start: parts an earlier run left unsent come back on their own, so throw them away. */
export async function wholePosuk(page: Page) {
  await page.waitForTimeout(3000);
  if (await page.locator('#splitOffBtn').isVisible()) { page.once('dialog', d => d.accept()); await page.locator('#splitOffBtn').click(); }
  await expect(page.locator('#combinedRecordBtn')).toBeVisible();
}
export async function recordPart(page: Page, i: number) {
  const row = page.locator(`.split-row[data-part="${i}"]`);
  await row.locator('.seal-btn').click();
  await expect(row.locator('.seal-btn')).toHaveText('⏹️', { timeout: 15000 });
  await page.waitForTimeout(1600);
  await row.locator('.seal-btn').click();
  await expect(row.locator('.status-tag')).toContainText(/and saved/, { timeout: 40000 });
}
export const bare = (t: string) => t.replace(/[^א-ת־ ]/g, '').replace(/ +/g, ' ').trim();
export const partTexts = async (page: Page) => (await page.locator('#splitList .split-he').allTextContents()).map(bare);
export const SMALL_1 = 'ויהיו חיי שרה | מאה שנה | ועשרים שנה | ושבע שנים | שני | חיי שרה'.split(' | ');
export const SMALL_9 = 'ויתן־לי | את־מערת המכפלה | אשר־לו | אשר | בקצה | שדהו | בכסף מלא | יתננה לי | בתוככם | לאחזת־קבר'.split(' | ');
