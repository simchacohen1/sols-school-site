import { test, expect } from '@playwright/test';
import { pages, wire, BASE } from './helpers/synthetic-site';
import { overlapsAtEverySize } from './helpers/overlap-detector';

// Live Screens: while the teacher is viewing, every boy's page shows the small note "Your teacher or principal can see your sols.tools screen".
// That note must never sit on top of other text or controls, on any student page, at any window size (AGENTS.md "Nothing may overlap").
// The recorder itself is replaced by a stand-in here: only the note matters for this check.
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough');
const LINK: Record<string, string> = { 'class-pointer-prototype/classroom.html': '?class=et&dashboard=teacher' };
const SKIP = new Set(['class-gallery/index.html', 'class-pointer-prototype/classroom.html', 'class-pointer-prototype/student-share-window.html', 'class-pointer-prototype/student-view.html']);

test.describe('student pages: the Live Screens note overlaps nothing', () => {
  test.describe.configure({ mode: 'parallel' });
  for (const rel of pages()) {
    test(rel, async ({ context }) => {
      test.setTimeout(90_000);
      test.skip(SKIP.has(rel), 'Not a page boys use while mirrored');
      await wire(context, 'student');
      const page = await context.newPage();
      await page.goto(BASE + '/' + rel + (LINK[rel] || ''), { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(1500);
      test.skip(new URL(page.url()).pathname !== '/' + rel, 'The page sends a signed-out visitor elsewhere, so it is not a page a mirrored boy stays on');
      await page.evaluate(() => { (window as any).rrweb = { record: () => () => undefined }; });
      await page.addScriptTag({ url: BASE + '/class-pointer-prototype/live-mirror-student.js' });
      await page.evaluate(() => (window as any).ClassPointerLiveMirrorStudent.ask('light', () => undefined));
      await expect(page.locator('#cpMirrorNote')).toBeVisible();
      await page.waitForTimeout(800);
      const problems = await overlapsAtEverySize(page);
      expect(problems, `The Live Screens note overlaps something on ${rel}:\n  ` + problems.join('\n  ')).toEqual([]);
    });
  }
});
