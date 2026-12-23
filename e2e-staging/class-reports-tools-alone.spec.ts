import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Class Reports reuses each tool's own page. Opened by itself, every one of those pages must be as it always was: no report mode,
// its own header and menus showing, no page errors. The same pages on the main staging site are the "before" picture.
const SITE = String(process.env.FTT_CRA_PREVIEW || '').replace(/\/$/, ''), CLASS = String(process.env.FTT_CRA_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CRA_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_CRA_SHOTS || path.join('staging-results', 'class-reports-tools-alone');
fs.mkdirSync(SHOTS, { recursive: true });
const teacher = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && /^teacher\.alef@/.test(a.email));
test.skip(!SITE || !CLASS || !teacher, 'NOT VERIFIED: needs the FTT_CRA_* variables and the fictional teacher');
test.setTimeout(6 * 60 * 1000);

// page, and something of its own that Class Reports hides and the page alone must show
const PAGES: [string, string, string][] = [
  ['posuk', 'record_pesukim/teacher.html', '.tab-bar'], ['rashi', 'rashi-letters/teacher.html', '.rt-tabs'],
  ['shorashim', 'shorashim/revamp/teacher.html', '.tswitch'], ['chazara', 'chazara-cycle/teacher.html', 'body>header'],
  ['quiz', 'weekly-quiz/teacher.html', '.tabs'], ['rewards', 'student-rewards/teacher.html', '.side'],
  ['checklist', 'daily-checklist/teacher.html', '#app>.bar'], ['chayus', 'chayus-meter/teacher.html', '.toolbar'],
  ['mishnayos', 'record-mishnayos/teacher.html', '#viewSwitch'], ['gematria', 'gematria/teacher.html', 'body>header'],
  ['yiddish', 'yiddish/teacher.html', 'body>header'], ['wordbank', 'word-bank/teacher.html', '#classSelect'], ['halacha', 'halacha/teacher.html', 'body>header'],
];
test('every tool page opened by itself is not in report mode and shows its own menus', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), home = await ctx.newPage();
  await signInAdult(home, teacher!, SITE);
  await home.waitForTimeout(3000);
  for (const [id, url, own] of PAGES) await test.step(id, async () => {
    const page = await ctx.newPage(), errors: string[] = [];
    page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
    await page.goto(`${SITE}/${url}?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect.soft(page.locator(own).first(), id + ' shows its own ' + own).toBeVisible({ timeout: 45000 });
    await page.waitForTimeout(1500);
    expect.soft(await page.evaluate(() => ({ report: !!(window as any).B3Report, style: !!document.getElementById('b3ReportStyle'), cls: document.documentElement.classList.contains('b3-report'), hidden: document.querySelectorAll('[data-report-hidden]').length })), id).toEqual({ report: false, style: false, cls: false, hidden: 0 });
    expect.soft(errors, id + ': no page errors').toEqual([]);
    await page.screenshot({ path: path.join(SHOTS, id + '.png') });
    await page.close();
  });
});
