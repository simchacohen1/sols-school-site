import { test, expect, type Page, type Browser } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Teacher Home → Approvals pop-up: Rashi recordings is listed and opens the Rashi Letters recordings list, each queue
// shows how many items wait ("Posuk recordings · 7"), and queues with nothing waiting are greyed out.
// The fictional TEST-ALEF teacher on the run's own temporary class. The owner turns on Rashi Letters and Posuk Practice
// for that class first (temporary class only).
//   FTT_THAPPR_PREVIEW, FTT_THAPPR_CLASS, FTT_THAPPR_SHOTS, FTT_STAGING_CREDENTIALS_FILE.
const SITE = String(process.env.FTT_THAPPR_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_THAPPR_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_THAPPR_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_THAPPR_SHOTS || path.join('staging-results', 'teacher-home-approval-counts');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && /^teacher\.alef@/.test(a.email));
test.skip(!SITE || !CLASS || !owner || !teacher, 'NOT VERIFIED: set FTT_THAPPR_PREVIEW, FTT_THAPPR_CLASS and the fictional credentials');
test.setTimeout(6 * 60 * 1000);

async function enableTools(browser: Browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  try {
    await signInAdult(page, owner!, SITE);
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => (window as any).firebase?.auth?.().currentUser, null, { timeout: 45000 });
    const result = await page.evaluate(async id => {
      const ref = (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + id + '/toolGrants');
      await ref.update({ 'rashi-letters': true, 'posuk-practice-scroll': true });
      return (await ref.once('value')).val() || {};
    }, CLASS);
    expect(result['rashi-letters'], 'Rashi Letters is on for the temporary class').toBe(true);
    return result as Record<string, boolean>;
  } finally { await ctx.close(); }
}

async function openHome(page: Page) {
  // Same class choice as teacher-home-redesign.spec.ts.
  await signInAdult(page, teacher!, SITE);
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  const sel = page.getByLabel('Choose a class');
  const ready = page.locator('.th-sec').first();
  await sel.or(ready).first().waitFor({ timeout: 45000 });
  if (await sel.isVisible()) {
    await sel.selectOption(CLASS);
    await page.getByRole('button', { name: 'Open this class' }).click();
  }
  await expect(ready).toBeVisible({ timeout: 45000 });
  const pick = page.locator('#homeClassPick');
  if ((await pick.inputValue()) !== CLASS) await pick.selectOption(CLASS);
  await expect(page.locator('.th-side [data-side="approvals"]')).toBeVisible({ timeout: 45000 });
}

test('Approvals lists Rashi recordings with counts; empty queues are greyed out; Rashi opens its recordings list', async ({ browser }) => {
  const grants = await enableTools(browser);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    await openHome(page);
    await page.locator('.th-side [data-side="approvals"]').click();
    const modal = page.locator('#approvalsModal');
    await expect(modal).toBeVisible();
    const rashi = modal.locator('a[data-grant="rashi-letters"]');
    await expect(rashi).toBeVisible();
    expect(await rashi.getAttribute('href')).toBe('rashi-letters/teacher.html?tab=recordings&class=' + encodeURIComponent(CLASS));

    // Every count finishes loading.
    await expect(modal.locator('a[data-loading]')).toHaveCount(0, { timeout: 60000 });
    const rows = await modal.locator('a[data-grant]').evaluateAll(els => els.map(e => ({
      grant: (e as HTMLElement).dataset.grant || '', text: (e.querySelector('.ap-title') as HTMLElement).textContent || '',
      empty: e.classList.contains('is-empty'), color: getComputedStyle(e).color, box: e.getBoundingClientRect().toJSON(),
    })));
    console.log('Approvals rows: ' + JSON.stringify(rows.map(r => [r.grant, r.text, r.empty])));
    const enabled = ['chazara', 'shorashim', 'posuk-practice-scroll', 'rashi-letters', 'student-rewards', 'homework'].filter(g => grants[g] === true);
    expect(rows.map(r => r.grant).sort()).toEqual(enabled.sort());

    // Rashi and Posuk counts load for a real teacher (numbers, never left blank).
    for (const g of ['rashi-letters', 'posuk-practice-scroll']) {
      const r = rows.find(x => x.grant === g)!;
      expect(r.text, g + ' shows a count').toMatch(/ · \d+$/);
    }
    // A known zero is greyed out; a positive count is not.
    for (const r of rows) {
      const m = / · (\d+)$/.exec(r.text);
      if (m) expect(r.empty, r.text + (Number(m[1]) === 0 ? ' is greyed out' : ' is not greyed out')).toBe(Number(m[1]) === 0);
      else expect(r.empty, r.text + ' (count unknown) is not greyed out').toBe(false);
    }
    const posuk = rows.find(x => x.grant === 'posuk-practice-scroll')!;
    expect(Number(/ · (\d+)$/.exec(posuk.text)![1]), 'the run class has Posuk recordings waiting').toBeGreaterThan(0);
    // Nothing overlaps inside the pop-up.
    for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i].box, b = rows[j].box;
      expect(a.bottom <= b.top || b.bottom <= a.top || a.right <= b.left || b.right <= a.left, rows[i].grant + ' / ' + rows[j].grant + ' overlap').toBe(true);
    }
    expect(await modal.locator('.b3-prize-badge:visible').count(), 'no second (red) count inside the pop-up').toBe(0);
    await page.screenshot({ path: path.join(SHOTS, '01-approvals-popup-with-counts.png') });

    await rashi.click();
    await page.waitForURL(/rashi-letters\/teacher\.html\?tab=recordings/, { timeout: 30000 });
    await expect(page.locator('#recPanel')).toBeVisible({ timeout: 45000 });
    await expect(page.locator('#recList')).not.toContainText('Loading…', { timeout: 45000 });
    await page.screenshot({ path: path.join(SHOTS, '02-rashi-recordings-opened.png') });
  } finally { await ctx.close(); }
});
