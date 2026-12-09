import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Add to Gallery (gallery-share.js) on a weak connection: a request that never arrives is tried again by itself, and a
// failure ends in plain words with the picture still in the box. The server function is faked here; the real server saved
// every request that reached it (Dec 7-8 logs), the failed one never arrived.
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough');
const SHOTS = path.join('test-results', 'gallery-send-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'gallery-share.js'), 'utf8');
const ORIGIN = 'http://gallery-fixture.test';
const ENDPOINT = /cloudfunctions\.net\/classGallerySubmit/;

async function open(page: Page, behaviour: (n: number) => 'abort' | 'ok' | 'busy') {
  const posts: number[] = [];
  await page.route(ORIGIN + '/**', route => {
    const u = route.request().url();
    if (u.endsWith('/gallery-share.js')) return route.fulfill({ contentType: 'text/javascript', body: SCRIPT });
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>My Learning</title><body style="font-family:sans-serif"><h1>My Learning</h1><p>Some work to share.</p><script src="/gallery-share.js"></script></body>' });
  });
  await page.route(ENDPOINT, route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (req.method() === 'GET') return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"ok":true,"ready":true,"version":1}' });
    posts.push(Date.now());
    const what = behaviour(posts.length);
    if (what === 'abort') return route.abort('failed');
    if (what === 'busy') return route.fulfill({ status: 503, headers: cors, contentType: 'application/json', body: '{"error":"Could not send your picture. Please try again."}' });
    return route.fulfill({ status: 201, headers: cors, contentType: 'application/json', body: '{"ok":true,"pending":true,"postId":"p1"}' });
  });
  await page.addInitScript(() => {
    sessionStorage.setItem('b3Games_studentId', 'test_student'); sessionStorage.setItem('b3Games_studentName', 'Test Student');
    sessionStorage.setItem('b3Games_studentClass', 'et'); sessionStorage.setItem('b3Games_classPin', '1234');
    // A tiny finished picture, so no screenshot library is needed.
    (window as any).FTTGalleryCaptureImage = async () => { const c = document.createElement('canvas'); c.width = 320; c.height = 180; const x = c.getContext('2d')!; x.fillStyle = '#fde68a'; x.fillRect(0, 0, 320, 180); x.fillStyle = '#92400e'; x.font = '24px sans-serif'; x.fillText('My work', 20, 90); return c; };
  });
  await page.goto(ORIGIN + '/index.html');
  await page.locator('#fttGalleryShareButton').click();
  await expect(page.locator('#fttGalleryShareDialog')).toBeVisible();
  await page.locator('#fttGalleryShareDialog [data-send]').click();
  return posts;
}
const status = (page: Page) => page.locator('#fttGalleryShareDialog [role=status]');

test('two lost requests are tried again by themselves and the third goes through', async ({ page }) => {
  test.setTimeout(60_000);
  const posts = await open(page, n => (n < 3 ? 'abort' : 'ok'));
  await expect(status(page)).toContainText('Trying again', { timeout: 10_000 });
  await page.screenshot({ path: path.join(SHOTS, '01-trying-again.png') });
  await expect(status(page)).toContainText('Sent!', { timeout: 20_000 });
  expect(posts.length).toBe(3);
  await page.screenshot({ path: path.join(SHOTS, '02-sent-after-retries.png') });
});

test('when every try is lost the boy is told plainly what to do, and his picture stays so he can tap Send again', async ({ page }) => {
  test.setTimeout(60_000);
  const posts = await open(page, () => 'abort');
  await expect(status(page)).toContainText('did not go through', { timeout: 25_000 });
  await expect(status(page)).toContainText('tap Send again');
  await expect(status(page)).not.toContainText(/Failed to fetch|aborted|timed out/i);
  expect(posts.length).toBe(3);
  await expect(page.locator('#fttGalleryShareDialog [data-send]')).toBeEnabled();
  await expect(page.locator('#fttGalleryShareDialog img')).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, '03-plain-failure-message.png') });
});

test('a busy server (503) is also tried again', async ({ page }) => {
  test.setTimeout(60_000);
  const posts = await open(page, n => (n < 2 ? 'busy' : 'ok'));
  await expect(status(page)).toContainText('Sent!', { timeout: 20_000 });
  expect(posts.length).toBe(2);
});
