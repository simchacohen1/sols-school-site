import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { pages, wire, BASE } from './helpers/synthetic-site';
import { underBackHome } from './helpers/under-back-home';

// Owner, 24 Dec 2026: "← Back" and "🏠 Home" on every page, one pair, on a laptop and on a phone. Synthetic and local.
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough for this page sweep');
const SHOTS = process.env.FTT_NAV_SHOTS || '';
const LINK: Record<string, string> = { 'class-pointer-prototype/classroom.html': '?class=et&dashboard=teacher' };
// The two homes, pages that only send on to another page, pages shown inside another page, and samples a teacher downloads.
const NONE = /^(_apps-host|auth-hosting|e2e-staging)\/|^(index|teacher-home|404|addon-view)\.html$|samples\/|prototype\.html$|^(shakla|davening_student_app|work_timer_v4)\/index\.html$|student-share-window|teacher-preview\.html$|B3SchoolMarksBridge|^sols-site\/|^staging\/|^testing\//;
// Boys' practice pages that never ask who is signed in: Home is the boys' home.
const UNKNOWN = /^(kriah-assessment\/index|class-pointer-prototype\/(index|student-view))\.html$/;
for (const role of ['teacher', 'student'] as const) for (const [size, width, height] of [['laptop', 1366, 768], ['phone', 390, 844]] as const) {
  test.describe(`${role} ${size}`, () => {
    test.describe.configure({ mode: 'parallel' });
    for (const rel of pages().filter(p => !NONE.test(p))) test(rel, async ({ context }) => {
      test.setTimeout(60_000);
      await wire(context, role);
      const page = await context.newPage(); await page.setViewportSize({ width, height });
      await page.goto(BASE + '/' + rel + (LINK[rel] || ''), { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(1600);
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${size}-${role}-${rel.replace(/[\/]/g, '_')}.png`) }); }
      if (new URL(page.url()).pathname !== '/' + rel || rel === 'principal-watch/index.html') return;   // the page sent this visitor on
      const seen = await page.evaluate(() => {
        window.scrollTo({ top: 0, behavior: 'instant' });   // Story Timing scrolls itself to the paragraph in use
        const out: any = { covered: !!document.querySelector('#b3StudentLockCover:not([hidden]),#b3-gate-overlay'), count: document.querySelectorAll('#b3BackNav').length };
        for (const id of ['b3NavBack', 'b3NavHome']) {
          const el = document.getElementById(id), r = el?.getBoundingClientRect(); if (!r) { out[id] = 'missing'; continue; }
          const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          out[id] = r.width < 40 || r.left < 0 || r.right > innerWidth + 1 ? 'outside ' + JSON.stringify(r) : r.top > 200 ? 'too low ' + Math.round(r.top) : el!.contains(top) || top?.closest('#b3ClassGate') ? 'ok' : 'covered by ' + (top?.id || top?.className || top?.tagName);
        }
        out.home = (document.getElementById('b3NavHome') as HTMLAnchorElement)?.pathname;
        return out;
      });
      if (await page.getByText('This page is for teachers whose school syncs').isVisible()) return;   // its own screen, with 🏠 Home
      if (seen.covered) return;
      expect(await underBackHome(page), 'words under the buttons').toEqual([]);   // the locked or closed screen has its own 🏠 Home
      expect(seen).toMatchObject({ count: 1, b3NavBack: 'ok', b3NavHome: 'ok', home: role === 'teacher' && !UNKNOWN.test(rel) ? '/teacher-home.html' : '/index.html' });
    });
  });
}
