import { test, expect, type Page } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, watchPage } from './staging-common';

// Posuk Practice icon: the owner's Sefer Torah picture shows on the Teacher Home tile (default Playful icons) and in the
// small tool-list icons (Games & tools), served byte-for-byte from the preview; the Clean set keeps its own picture.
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

test('Posuk Practice shows the new Sefer Torah icon on Teacher Home and in Games & tools', async ({ browser }) => {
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
    await expect(page.locator('html')).toHaveAttribute('data-th-icons', 'playful');

    const img = page.locator('.th-sec img[data-th-icon="posuk-practice-scroll"]').first();
    await expect(img).toBeVisible({ timeout: 30000 });
    await page.waitForFunction(() => { const i = document.querySelector('.th-sec img[data-th-icon="posuk-practice-scroll"]') as HTMLImageElement | null; return !!i && i.complete && i.naturalWidth > 0; });
    const src = (await img.getAttribute('src'))!;
    expect(src).toContain('assets/teacher-icons/posuk-practice-scroll.webp');
    expect(await servedSha(page, src), 'Teacher Home serves the new picture').toBe(repoSha('assets/teacher-icons/posuk-practice-scroll.webp'));
    await page.mouse.move(2, 2);
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(SHOTS, '01-teacher-home-new-posuk-icon.png') });
    const box = (await img.boundingBox())!;
    await page.screenshot({ path: path.join(SHOTS, '02-teacher-home-posuk-tile-closeup.png'), clip: { x: Math.max(0, box.x - 40), y: Math.max(0, box.y - 20), width: box.width + 80, height: box.height + 80 } });

    // Clean icon set keeps its own Posuk Practice picture
    await page.click('#thLook');
    await page.click('#thLookPop [data-look-icons="clean"]');
    await page.keyboard.press('Escape');
    await expect(img).toHaveAttribute('src', /assets\/teacher-icons-clean\/posuk-practice-scroll\.webp/);
    expect(await servedSha(page, (await img.getAttribute('src'))!), 'Clean set unchanged').toBe(repoSha('assets/teacher-icons-clean/posuk-practice-scroll.webp'));
    await page.click('#thLook');
    await page.click('#thLookPop [data-look-icons="playful"]');
    await page.keyboard.press('Escape');

    // Games & tools list uses the small copy of the same picture
    await page.goto(`${SITE}/games-tools-settings.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    const small = page.locator('img[src*="item-icons/posuk-practice-scroll.webp"]').first();
    await expect(small).toBeVisible({ timeout: 45000 });
    await page.waitForFunction(() => { const i = document.querySelector('img[src*="item-icons/posuk-practice-scroll.webp"]') as HTMLImageElement | null; return !!i && i.complete && i.naturalWidth > 0; });
    expect(await servedSha(page, (await small.getAttribute('src'))!), 'Games & tools serves the new picture').toBe(repoSha('assets/item-icons/posuk-practice-scroll.webp'));
    await small.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(SHOTS, '03-games-tools-list-new-posuk-icon.png') });

    expect(watch.productionRequests, 'requests to production').toEqual([]);
  } finally {
    await ctx.close();
  }
});
