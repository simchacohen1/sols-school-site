import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { freshBoys, openItem, signInFreshBoy, stagingDb, stagingSite } from './fresh-boys';

// The boys' "📌 Add to Gallery" button is gone from every page (owner, Dec 24, 2026); the Class Gallery page and its posts stay.
// The old button switched itself off on staging, so this also reads the script the site really serves.
// Run with the workflow input students=5 (fresh fictional boys in a temporary class of their own).
const SITE = stagingSite(process.env.FTT_NOGALLERY_PREVIEW);
const FRESH = freshBoys(process.env.FTT_NOGALLERY_BOYS);
const SHOTS = process.env.FTT_NOGALLERY_SHOTS || path.join('staging-results', 'nogallery-shots');
fs.mkdirSync(SHOTS, { recursive: true });
test.skip(!SITE || !FRESH || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: needs the workflow with students=5');
test.setTimeout(300000);

const PAGES: [string, string, string][] = [
  ['home', '/index.html', ''],
  ['my-island', '/my-island/index.html', 'my-island'],
  ['halacha', '/halacha/index.html', 'halacha'],
  ['yiddish-story-1', '/yiddish/story.html', 'yiddish'],
  ['yiddish-story-2', '/yiddish/story2/index.html', 'yiddish'],
];
const covered = (page: Page) => page.evaluate(() => { const l = document.getElementById('b3StudentLockCover'); return !!document.getElementById('b3-gate-overlay') || !!(l && !l.hidden); });

test('the script the site serves has no button, only the teacher toolbar', async ({ request }) => {
  const js = await (await request.get(SITE + '/gallery-share.js')).text();
  expect(js).toContain('teacher-global-controls.js');
  expect(js).not.toMatch(/fttGalleryShareButton|createElement\('button'\)|classGallerySubmit/);
});

test('a signed-in boy sees no Add to Gallery button; his Class Gallery still shows an earlier post', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const cls = FRESH!.classId, id = 'nogallery' + Date.now(), title = 'Post from before';
  const post = `b3Games/workspaces/b3-2026/classes/${cls}/resources/gallery/posts/${id}`;
  for (const item of ['my-island', 'halacha', 'yiddish', 'class-gallery']) await openItem(cls, item);
  await stagingDb('PUT', post, { studentId: FRESH!.boys[1].id, workspaceId: 'b3-2026', classId: cls, studentName: FRESH!.boys[1].name, className: cls, title, category: 'Other', subject: 'Other', galleryRoom: 'hallway', description: 'Fictional', status: 'approved', createdAt: Date.now(), timestamp: Date.now() });
  try {
    await signInFreshBoy(page, SITE, FRESH!, FRESH!.boys[0]);
    for (const [name, url] of PAGES) {
      // The toolbar comes from the same file the button was in. (Staging gives the Yiddish stories their settings itself, so that file is not loaded there.)
      const toolbar = name.startsWith('yiddish') ? null : page.waitForRequest(/teacher-global-controls\.js/, { timeout: 45000 });
      await page.goto(SITE + url, { waitUntil: 'domcontentloaded' });
      await toolbar;
      await expect.poll(() => covered(page), { timeout: 45000, message: name + ' is open for the boy' }).toBe(false);
      await page.waitForTimeout(3000);
      await page.screenshot({ path: path.join(SHOTS, name + '.png') });
      await expect(page.locator('#fttGalleryShareButton'), name).toHaveCount(0);
      await expect(page.getByText('Add to Gallery'), name).toHaveCount(0);
    }
    await page.goto(`${SITE}/class-gallery/index.html?class=${cls}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(title).first()).toBeVisible({ timeout: 90000 });
    await page.screenshot({ path: path.join(SHOTS, 'class-gallery-still-works.png') });
  } finally { await stagingDb('DELETE', post); }
});
