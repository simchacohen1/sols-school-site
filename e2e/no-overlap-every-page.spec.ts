import { test, expect } from '@playwright/test';
import { pages, wire, BASE } from './helpers/synthetic-site';
import { overlapsAtEverySize } from './helpers/overlap-detector';

// Site-wide rule: nothing on the screen may ever overlap anything else (AGENTS.md, "Nothing may overlap").
// Opens EVERY page of the site, once as a signed-in teacher and once as a student, at a laptop, a small laptop and a
// Chromebook window size (top and bottom of the page), and fails if any visible text, button, link, field, image or
// icon sits on top of another one. Synthetic and local: no Firebase, no network, no real classes.
// To keep a deliberate layering out of the check, mark the element data-overlap-ok="why it is meant to overlap".
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough for this page sweep');

// Pages that open only from a link that names the class or a session.
const LINK: Record<string, string> = { 'class-pointer-prototype/classroom.html': '?class=et&dashboard=teacher', 'index.html': '?boys=1' }; // ?boys=1: a teacher stays on the boys' home page
// Pages that need an outside 3D/PDF library the sweep blocks, so they show only their own error screen here.
const NOT_TESTABLE_HERE = new Set(['class-gallery/index.html']);

for (const role of ['teacher', 'student'] as const) {
  test.describe(`${role}: no overlaps on any page`, () => {
    test.describe.configure({ mode: 'parallel' });
    for (const rel of pages()) {
      test(rel, async ({ context }) => {
        test.setTimeout(90_000);
        test.skip(NOT_TESTABLE_HERE.has(rel), 'Needs an outside library');
        await wire(context, role);
        const page = await context.newPage();
        await page.goto(BASE + '/' + rel + (LINK[rel] || ''), { waitUntil: 'domcontentloaded' });
        await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => undefined);
        await page.waitForTimeout(1200);
        const problems = await overlapsAtEverySize(page);
        expect(problems, `Things overlap on ${rel} as ${role}:\n  ` + problems.join('\n  ')).toEqual([]);
      });
    }
  });
}
