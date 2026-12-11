import { test, expect, type Page } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, watchPage } from './staging-common';

// Posuk Practice icon: the owner's Sefer Torah picture is a Bold-style icon and shows on the Teacher Home tile only
// with the Bold icons; Playful (default) and the small tool-list icons (Games & tools) keep the original picture, and
// Clean keeps its own. Every picture is checked byte-for-byte against the repo.
// Staging preview + fictional teacher + the run's OWN temporary class only:
//   FTT_POSUKICON_PREVIEW, FTT_POSUKICON_CLASS, FTT_POSUKICON_SHOTS, FTT_STAGING_CREDENTIALS_FILE.
const SITE = String(process.env.FTT_POSUKICON_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_POSUKICON_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_POSUKICON_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_POSUKICON_SHOTS || path.join('staging-results', 'posuk-practice-icon');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || !teacherAccount, 'NOT VERIFIED: set FTT_POSUKICON_PREVIEW, FTT_POSUKICON_CLASS and the fictional credentials');
test.setTimeout(5 * 60 * 1000);

const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const repoSha = (f: string) => sha(fs.readFileSync(path.join(__dirname, '..', f)));
const servedSha = async (page: Page, src: string) => {
  const r = await page.request.get(new URL(src, page.url()).toString());
  expect(r.ok(), src).toBe(true);
  return sha(await r.body());
};

test('Posuk Practice icon: original in Playful and Games & tools, Sefer Torah in Bold, Clean unchanged', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const watch = await watchPage(page);
  try {
    await signInAdult(page, teacherAccount!, SITE);
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    const sel = page.getByLabel('Choose a class');
    const ready = page.locator('.th-sec').first();
    await sel.or(ready).first().waitFor({ timeout: 45000 });
    if (await sel.isVisible()) { await sel.selectOption(CLASS); await page.getByRole('button', { name: 'Open this class' }).click(); }
    await expect(ready).toBeVisible({ timeout: 45000 });

    const img = page.locator('.th-sec img[data-th-icon="posuk-practice-scroll"]').first();
    await expect(img).toBeVisible({ timeout: 30000 });
    const pickIcons = async (set: string) => {
      if (await page.locator('html').getAttribute('data-th-icons') === set) return;
      await page.click('#thLook');
      await page.click(`#thLookPop [data-look-icons="${set}"]`);
      await page.keyboard.press('Escape');
      await expect(page.locator('html')).toHaveAttribute('data-th-icons', set);
    };
    const checkSet = async (set: string, dir: string, shot: string, why: string) => {
      await pickIcons(set);
      await expect(img).toHaveAttribute('src', new RegExp(`assets/${dir}/posuk-practice-scroll\\.webp`));
      await page.waitForFunction(() => { const i = document.querySelector('.th-sec img[data-th-icon="posuk-practice-scroll"]') as HTMLImageElement | null; return !!i && i.complete && i.naturalWidth > 0; });
      expect(await servedSha(page, (await img.getAttribute('src'))!), why).toBe(repoSha(`assets/${dir}/posuk-practice-scroll.webp`));
      await page.mouse.move(2, 2);
      await page.waitForTimeout(800);
      const box = (await img.boundingBox())!;
      await page.screenshot({ path: path.join(SHOTS, shot), clip: { x: Math.max(0, box.x - 40), y: Math.max(0, box.y - 20), width: box.width + 80, height: box.height + 80 } });
    };
    await checkSet('playful', 'teacher-icons', '01-playful-original-posuk-icon.png', 'Playful serves its original picture');
    await page.screenshot({ path: path.join(SHOTS, '00-teacher-home-playful.png') });
    await checkSet('bold', 'teacher-icons-bold', '02-bold-sefer-torah-posuk-icon.png', 'Bold serves the Sefer Torah picture');
    await page.screenshot({ path: path.join(SHOTS, '02b-teacher-home-bold.png') });
    await checkSet('clean', 'teacher-icons-clean', '03-clean-posuk-icon.png', 'Clean set unchanged');
    await pickIcons('playful');

    // Games & tools list keeps the original small picture
    await page.goto(`${SITE}/games-tools-settings.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    const small = page.locator('img[src*="item-icons/posuk-practice-scroll.webp"]').first();
    await expect(small).toBeVisible({ timeout: 45000 });
    await page.waitForFunction(() => { const i = document.querySelector('img[src*="item-icons/posuk-practice-scroll.webp"]') as HTMLImageElement | null; return !!i && i.complete && i.naturalWidth > 0; });
    expect(await servedSha(page, (await small.getAttribute('src'))!), 'Games & tools serves the original picture').toBe(repoSha('assets/item-icons/posuk-practice-scroll.webp'));
    await small.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SHOTS, '04-games-tools-list-posuk-icon.png') });

    expect(watch.productionRequests, 'requests to production').toEqual([]);
  } finally {
    await ctx.close();
  }
});
