import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// "Allow now" in 🔒 What can the boys use?: the teacher locks the class, keeps his usual open list (Word Bank open), and lets ONE
// tool (Chayus Meter, closed in the normal list) through for 15 minutes. The fresh test boy can open Chayus Meter; Word Bank stays
// locked. Stop allowing locks Chayus Meter again; unlocking the class goes back to the normal list (Word Bank open, Chayus closed).
// Staging only: the fictional TEST-ALEF teacher and the run's own fresh boys class (students=5 on GitHub, FTT_ALLOW_BOYS).
// Needs the staging rules to have itemAccess/allowUntil (HIGH RISK PR). FTT_ALLOW_PREVIEW = the preview address.
const SITE = String(process.env.FTT_ALLOW_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ALLOW_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_ALLOW_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_ALLOW_BOYS, 'utf8')) as { classId: string; className: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || '');
const SHOTS = process.env.FTT_ALLOW_SHOTS || path.join('staging-results', 'allow-now-class-lock-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as ({ email: string; password: string } | undefined);
const boy = FRESH ? FRESH.boys[0] : null;
test.skip(!SITE || !CLASS || !teacherAccount || !boy, 'NOT VERIFIED: run on GitHub with students=5 (fresh boys) and the staging preview address.');
test.setTimeout(6 * 60 * 1000);

const ALLOWED = 'chayus-meter', USUAL = 'word-bank';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

async function newPage(browser: Browser, width = 1366, height = 768) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signInTeacher(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth && !!(window as any).B3SiteSettings, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
}
async function signInBoy(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy!.name);
  await page.locator('#classPinInput').fill(boy!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: FRESH!.className });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
// The class lock itself (Class Access, the same server action the owner/teacher pages use).
const classMode = (page: Page, mode: 'locked' | 'open') => page.evaluate(async ({ cls, mode }) => {
  await (window as any).B3SiteSettings.manageClassAccessAction(cls, 'platform', { mode });
}, { cls: CLASS, mode });
const itemAccess = (page: Page) => page.evaluate(async cls => (await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess').once('value')).val() || {}, CLASS);

// A boy's tool page: "open" = the gate let him in (no cover after it has decided), "locked" = the cover names the class lock.
async function boySees(page: Page, tool: string, want: 'open' | 'locked') {
  await page.goto(`${SITE}/${tool}/index.html`, { waitUntil: 'domcontentloaded' });
  const title = page.locator('#b3-gate-overlay #b3GateTitle');
  if (want === 'locked') { await expect(title).toHaveText(/locked|Closed right now/i, { timeout: 45000 }); return; }
  // Open: the cover goes away and stays away.
  await expect.poll(async () => (await page.locator('#b3-gate-overlay').isVisible().catch(() => false)) ? 'cover' : 'open', { timeout: 45000 }).toBe('open');
  await page.waitForTimeout(3000);
  await expect(page.locator('#b3-gate-overlay')).toBeHidden();
}

test('class locked: Allow now lets only that tool through, Stop allowing and unlocking go back to the normal list', async ({ browser }) => {
  const teacher = await newPage(browser);
  await signInTeacher(teacher);
  const panelPage = await teacher.context().newPage();
  // The boy signs in while the class is still open (a locked class keeps new sign-ins out), then the teacher locks it.
  const boyPage = await newPage(browser, 1100, 760);
  await signInBoy(boyPage);
  try {
    await classMode(teacher, 'locked');
    await panelPage.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}&view=panel`, { waitUntil: 'domcontentloaded' });
    const usualSwitch = panelPage.locator(`[data-switch="${USUAL}"]`);
    await expect(usualSwitch).toBeVisible({ timeout: 60000 });
    // The usual list: Word Bank open (rest of today). Chayus Meter stays closed in it.
    if ((await usualSwitch.getAttribute('aria-checked')) !== 'true') await usualSwitch.click();
    await expect(usualSwitch).toHaveAttribute('aria-checked', 'true', { timeout: 30000 });
    const allowedSwitch = panelPage.locator(`[data-switch="${ALLOWED}"]`);
    if ((await allowedSwitch.getAttribute('aria-checked')) === 'true') await allowedSwitch.click();   // closed in the usual list
    await expect(allowedSwitch).toHaveAttribute('aria-checked', 'false', { timeout: 30000 });
    const strip = panelPage.locator('#allowStrip');
    await expect(strip).toContainText('Class is locked', { timeout: 45000 });
    // Nothing overlaps: on every card the name, Allow now and Open/Closed do not cover each other.
    const overlaps = await panelPage.evaluate(() => {
      const bad: string[] = [];
      const hit = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      document.querySelectorAll('.bp-item').forEach(card => {
        const nm = card.querySelector('.bp-nm'), al = card.querySelector('.bp-allow'), sw = card.querySelector('.bp-sw');
        if (!nm || !al || !sw) return;
        const r = document.createRange(); r.selectNodeContents(nm); const text = r.getBoundingClientRect();
        if (hit(text, al.getBoundingClientRect()) || hit(text, sw.getBoundingClientRect()) || hit(al.getBoundingClientRect(), sw.getBoundingClientRect())) bad.push(card.getAttribute('data-item') || '?');
      });
      return bad;
    });
    expect(overlaps).toEqual([]);
    // The page fits a 1366x768 screen: only the list scrolls inside its own box.
    expect(await panelPage.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true);
    await shot(panelPage, 'teacher-panel-class-locked-allow-now-buttons');

    // Allow now, for 15 minutes.
    await panelPage.locator('#itemTimerDlg').selectOption('15');
    await panelPage.locator(`[data-allow="${ALLOWED}"]`).click();
    await expect(strip).toContainText('Allowed during the lock: Chayus Meter', { timeout: 30000 });
    await expect(panelPage.locator(`[data-allow="${ALLOWED}"]`)).toHaveText('Stop allowing');
    const access = await itemAccess(teacher);
    const left = Number(access.allowUntil?.[ALLOWED]) - Date.now();
    expect(left).toBeGreaterThan(13 * 60000); expect(left).toBeLessThan(16 * 60000);
    expect(access.openUntil?.[ALLOWED]).toBeUndefined();   // the normal list is not changed
    expect(Number(access.openUntil?.[USUAL])).toBeGreaterThan(Date.now());
    await expect(panelPage.locator(`[data-switch="${ALLOWED}"]`)).toHaveAttribute('aria-checked', 'false');
    // After the page settles, the floating "Report a bug" pill covers nothing in the footer or the allow strip.
    await panelPage.waitForTimeout(1500);
    const pillCovers = await panelPage.evaluate(() => {
      const pill = document.getElementById('b3-report-bug-root');
      if (!pill || getComputedStyle(pill).display === 'none') return [];
      const p = pill.getBoundingClientRect(), out: string[] = [];
      document.querySelectorAll('.bp-foot label, .bp-foot select, .bp-foot a, #allowStrip span, #allowStrip button, [data-allow], [data-switch]').forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.width && p.left < r.right && r.left < p.right && p.top < r.bottom && r.top < p.bottom) out.push(el.tagName + ':' + (el.textContent || '').trim().slice(0, 30));
      });
      return out;
    });
    expect(pillCovers).toEqual([]);
    await shot(panelPage, 'teacher-panel-chayus-meter-allowed-15-min');

    // The boy: the allowed tool opens; the usual open tool is still locked.
    await boySees(boyPage, ALLOWED, 'open');
    await shot(boyPage, 'boy-allowed-tool-opens-during-lock');
    await boySees(boyPage, USUAL, 'locked');
    await shot(boyPage, 'boy-other-tool-stays-locked');

    // Stop allowing: locked again for the boy.
    await panelPage.locator('#allowStopAll').click();
    await expect(strip).toContainText('Class is locked', { timeout: 30000 });
    await expect(panelPage.locator(`[data-allow="${ALLOWED}"]`)).toHaveText('Allow now');
    await shot(panelPage, 'teacher-panel-after-stop-allowing');
    await boySees(boyPage, ALLOWED, 'locked');
    await shot(boyPage, 'boy-tool-locked-after-stop-allowing');

    // Allow again, then unlock the class: the normal list is back (allowances removed, Word Bank open, Chayus Meter closed).
    await panelPage.locator(`[data-allow="${ALLOWED}"]`).click();
    await expect(strip).toContainText('Allowed during the lock', { timeout: 30000 });
    await classMode(teacher, 'open');
    await expect(strip).toBeHidden({ timeout: 45000 });
    await expect(panelPage.locator(`[data-allow="${ALLOWED}"]`)).toHaveCount(0);
    await expect.poll(async () => Object.keys((await itemAccess(teacher)).allowUntil || {}).length, { timeout: 30000 }).toBe(0);
    await shot(panelPage, 'teacher-panel-class-unlocked-normal-list');
    await boySees(boyPage, USUAL, 'open');
    await boySees(boyPage, ALLOWED, 'locked');
    await shot(boyPage, 'boy-after-unlock-normal-list');
  } finally {
    await classMode(teacher, 'open').catch(() => undefined);
  }
});
