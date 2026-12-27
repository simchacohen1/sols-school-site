import { test, expect } from '@playwright/test';
import { wire, BASE } from './helpers/synthetic-site';

// While a principal is watching, the teacher's top bar also holds the "Principal is viewing" tag. Every button must stay whole and inside the
// bar, none on top of another, at every window size (27 Dec 2026: at 1024 wide Full screen was cut off). Without the tag nothing changes.
// The real principal, teacher and boys are tested on staging (e2e-staging/principal-watch.spec.ts).
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough');
test('every top bar button is whole beside the principal tag', async ({ context }) => {
  await wire(context, 'teacher');
  const page = await context.newPage();
  await page.goto(BASE + '/class-pointer-prototype/classroom.html?class=et&dashboard=teacher', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.cp-topbar')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('.cp-topbar #b3BackNav')).toBeVisible({ timeout: 20000 });
  await page.waitForFunction(() => !!(window as any).ClassPointerWatchers?.showTag);
  const look = () => page.evaluate(() => {
    const bar = document.querySelector('.cp-topbar')!, edge = bar.getBoundingClientRect().right, bad: string[] = [], seen: string[] = [];
    const all = Array.from(bar.querySelectorAll<HTMLElement>('button,a,select,#cpWatchTag')).filter(e => e.offsetWidth && e.checkVisibility() && !e.closest('.cp-topmenu'));
    const name = (e: HTMLElement) => (e.id || e.textContent || e.tagName).trim().slice(0, 30);
    all.forEach((e, i) => {
      const r = e.getBoundingClientRect(); seen.push((e.textContent || '').trim());
      if (r.right > edge + 1) bad.push('cut off: ' + name(e));
      if (e.tagName !== 'SELECT' && e.scrollWidth > e.clientWidth + 1) bad.push('words do not fit: ' + name(e));
      for (const o of all.slice(i + 1)) { const q = o.getBoundingClientRect(); if (!e.contains(o) && !o.contains(e) && Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1) bad.push(name(e) + ' on ' + name(o)); }
    });
    return { bad, seen: seen.join('|') };
  });
  for (const [width, height] of [[1366, 768], [1280, 720], [1024, 768]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => (window as any).ClassPointerWatchers.showTag(true)); await page.waitForTimeout(500);
    const r = await look();
    for (const word of ['Back', 'Home', 'My files', 'Poll', 'Groups', 'Timer', 'Lock', 'Menu', 'Full screen', 'Principal is viewing']) expect(r.seen, `at ${width}`).toContain(word);
    expect(r.bad, `with the tag at ${width}x${height}`).toEqual([]);
    await page.evaluate(() => (window as any).ClassPointerWatchers.showTag(false)); await page.waitForTimeout(300);
    expect((await look()).bad, `without the tag at ${width}x${height}`).toEqual([]);
  }
});
