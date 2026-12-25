import { test, expect } from '@playwright/test';
import path from 'node:path';
import { expectStagingIsolation, loadCredentials, signInAdult } from './staging-common';

const site = String(process.env.FTT_SEFERDEC27_PREVIEW || '').replace(/\/$/, '');
const shots = process.env.FTT_SEFERDEC27_SHOTS || '';
const cardsByDay = [[577], [578,579,580,581], [582,583,584,585], [586,587], [588], [589], [590]];

test('signed-in staging page selects all fourteen Dec 27–Jan 2 coloring cards', async ({ page }, testInfo) => {
  test.setTimeout(120000);
  expect(site).toMatch(/^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/);
  const adult = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
  if (!adult) throw new Error('Fictional staging owner missing.');
  await signInAdult(page, adult, site);
  await page.goto(site + '/sefer-hamitzvos/', { waitUntil: 'domcontentloaded' });
  await expectStagingIsolation(page);
  await expect(page.locator('#teacherBrowse')).toBeVisible({ timeout: 30000 });
  await page.clock.setFixedTime(new Date('2026-12-27T14:00:00Z'));
  await page.locator('#today').click();
  const image = page.locator('#outline');
  for (const [i, cards] of cardsByDay.entries()) {
    await expect(page.locator('#civilDate')).toContainText(i < 5 ? 'December ' + (27 + i) : 'January ' + (i - 4));
    await expect(page.locator('#dayCards button')).toHaveCount(cards.length);
    for (const card of cards) {
      await page.locator('#dayCards [data-card="' + card + '"]').click();
      await expect(image).toHaveAttribute('src', 'coloring-v2/' + card + '.png?v=20261227-week');
      await expect.poll(() => image.evaluate(img => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 1000)).toBe(true);
      if (card === 584 || card === 589) {
        const file = 'sefer-card-' + card + '.png';
        await image.screenshot({ path: shots ? path.join(shots, file) : testInfo.outputPath(file) });
      }
    }
    if (i + 1 < cardsByDay.length) await page.locator('#tomorrow').click();
  }
});
