import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { pages, wire, BASE } from './helpers/synthetic-site';
import { overlapsAtEverySize } from './helpers/overlap-detector';

// The boys' "📌 Add to Gallery" button (gallery-share.js) must never sit on top of anything on any page, at a laptop,
// a small laptop and a Chromebook size. On live My Island it covered the shop's "🔒 Not yet" button (2026-12-13).
// The site-wide sweep (no-overlap-every-page) sees student pages behind the access screen, so the button met nothing
// there. Here the access gate is stood in by an "open" one, so the page itself is drawn under the button.
// Synthetic and local: no Firebase, no network.
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough for this page sweep');

const ROOT = path.resolve(__dirname, '..');
// Every page that loads the gallery button: directly, or through firebase-config.js (which loads it on every page).
const GALLERY_PAGES = pages().filter(rel => {
  const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  return /gallery-share\.js|firebase-config\.js/.test(html);
});
const NOT_TESTABLE_HERE = new Set(['class-gallery/index.html']);
const LINK: Record<string, string> = { 'class-pointer-prototype/classroom.html': '?class=et&dashboard=teacher' };
// Pages whose bottom buttons only show after a tap: tap first, so the check sees them.
// My Island: the Bakery (locked at the start, so its panel shows "🔒 Not yet"); the Beis Chabad is hidden until 20 people.
const BEFORE: Record<string, string> = { 'my-island/index.html': '[data-pick-shop="bakery"]' };

test.describe('Add to Gallery button covers nothing', () => {
  test.describe.configure({ mode: 'parallel' });
  for (const rel of GALLERY_PAGES) {
    test(rel, async ({ context }) => {
      test.setTimeout(90_000);
      test.skip(NOT_TESTABLE_HERE.has(rel), 'Needs an outside library');
      await wire(context, 'student');
      // An open access gate: the page shows as it does for a boy who may use it.
      await context.route(/\/game-gate\.js(\?|$)/, route => route.fulfill({ contentType: 'text/javascript', body: 'window.__b3GateStub=true;' }));
      const page = await context.newPage();
      await page.goto(BASE + '/' + rel + (LINK[rel] || ''), { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(2600);   // the button appears on the 2-second refresh at the latest
      const shown = await page.evaluate(() => { const b = document.getElementById('fttGalleryShareButton'); return !!b && !b.hidden && b.getBoundingClientRect().width > 0; });
      test.skip(!shown, 'This page shows no Add to Gallery button');
      if (BEFORE[rel]) await page.locator(BEFORE[rel]).first().click({ timeout: 15_000 });
      const problems = (await overlapsAtEverySize(page)).filter(p => p.includes('fttGalleryShareButton'));
      expect(problems, `Add to Gallery overlaps something on ${rel}:\n  ` + problems.join('\n  ')).toEqual([]);
    });
  }
});
