import { test, expect } from '@playwright/test';
import path from 'node:path';

// New Shorashim page: an open tab nobody touches must not add study minutes. The page's real counter, with real mouse and key events and a fake clock.
test('a tab left open adds at most 30 seconds; touching the page counts again', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-16T15:00:00Z') });
  await page.setContent('<button style="width:300px;height:200px">word</button>');
  await page.addScriptTag({ path: path.join(process.cwd(), 'shorashim/revamp/active-time.js') });
  await page.evaluate(() => { const w = window as any; w.c = w.ShorashimActive.watch(w.ShorashimActive.create(), document); w.c.reset(); });
  const take = () => page.evaluate(() => (window as any).c.take());
  await page.clock.pauseAt(new Date('2026-12-16T15:10:00Z'));
  await take();
  await page.mouse.move(50, 50);
  await page.clock.fastForward(20 * 60 * 1000);
  expect(await take()).toBe(30);
  await page.clock.fastForward(20 * 60 * 1000);
  expect(await take()).toBe(0);
  for (let i = 0; i < 3; i++) { await page.keyboard.press('a'); await page.clock.fastForward(20000); }
  expect(await take()).toBe(60);
});
