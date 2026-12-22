import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// 21 Dec 2026: 43 of 403 bug reports showed a boy's home filter blocking www.gstatic.com, where pages loaded Firebase
// from first. Every page now loads our own copy (vendor/firebase/...) and never asks gstatic.com.
// With gstatic.com blocked, each page that names our copy must load it, ask gstatic.com for nothing, and end up
// with window.firebase. No sign-in, nothing is written.
//
//   FTT_OWNCOPY_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app

const SITE = String(process.env.FTT_OWNCOPY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_OWNCOPY_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_OWNCOPY_SHOTS || path.join('staging-results', 'firebase-own-copy');
fs.mkdirSync(SHOTS, { recursive: true });
test.skip(!SITE, 'Needs FTT_OWNCOPY_PREVIEW.');

const ROOT = path.join(__dirname, '..');
const SKIP = /^(node_modules|\.|preview-pointer-repair|vendor|staging-build|staging-results|docs|backup-before|e2e|tests|backend|test-results|scripts)/;
function pagesWithOwnCopy(): string[] {
  const out: string[] = [];
  (function walk(dir: string) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name), rel = path.relative(ROOT, p).split(path.sep).join('/');
      if (SKIP.test(rel) || rel.includes('/backup-before')) continue;
      if (e.isDirectory()) walk(p);
      else if (rel.endsWith('.html') && /<script\b[^>]*\bsrc=["'](?:\.\.\/)*vendor\/firebase\/[\d.]+\/firebase-app(?:-compat)?\.js["']/.test(fs.readFileSync(p, 'utf8'))) out.push(rel);
    }
  })(ROOT);
  return out.sort();
}

// 1. Every page: its Firebase script addresses (our own copy) answer 200 on the staging preview. Fast: plain requests.
test('every page names our own Firebase copy, and every such address loads on staging', async ({ request }) => {
  test.setTimeout(10 * 60 * 1000);
  const pages = pagesWithOwnCopy();
  expect(pages.length).toBeGreaterThan(50);
  const checked = new Map<string, number>();
  const problems: string[] = [];
  let onStaging = 0;
  for (const rel of pages) {
    const html = await request.get(SITE + '/' + rel, { timeout: 20000 });
    if (html.status() === 404) continue; // not part of the staging build
    onStaging++;
    const body = await html.text();
    if (/<script\b[^>]*src=["']https:\/\/www\.gstatic\.com\/firebasejs/.test(body)) problems.push(`${rel}: still has a gstatic.com Firebase script tag`);
    for (const m of body.matchAll(/<script\b[^>]*\bsrc=["']((?:\.\.\/)*vendor\/firebase\/[\d.]+\/firebase-[a-z-]+\.js)["']/g)) {
      const url = new URL(m[1], SITE + '/' + rel).href;
      if (!checked.has(url)) checked.set(url, (await request.get(url, { timeout: 20000 })).status());
      if (checked.get(url) !== 200) problems.push(`${rel}: ${m[1]} answers ${checked.get(url)}`);
    }
  }
  console.log(`${onStaging} pages on staging, ${checked.size} different Firebase files checked`);
  expect(problems, problems.join('\n')).toEqual([]);
  expect(onStaging).toBeGreaterThan(50);
});

// 2. Real browser, gstatic.com blocked: the boys' most used pages still get Firebase.
const BOY_PAGES = ['index.html', 'shorashim/index.html', 'game-show/player.html', 'class-gallery/index.html',
  'multiplayer/index.html', 'activity-history/index.html', 'record_pesukim/student.html', 'halacha/index.html'];
for (const rel of BOY_PAGES) {
  test(`gstatic.com blocked: ${rel} gets Firebase from our own copy`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    let gstaticAsked = 0;
    await page.route(/^https:\/\/www\.gstatic\.com\/firebasejs\//, route => { gstaticAsked++; return route.abort('connectionrefused'); });
    const own: number[] = [];
    page.on('response', res => { if (/\/vendor\/firebase\/[\d.]+\/firebase-app/.test(res.url())) own.push(res.status()); });
    await page.goto(SITE + '/' + rel, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await expect.poll(() => page.evaluate(() => !!(window as any).firebase?.initializeApp).catch(() => false), { timeout: 20000 }).toBe(true);
    expect(own).toContain(200);
    expect(gstaticAsked).toBe(0);
    if (rel === 'index.html') await page.screenshot({ path: path.join(SHOTS, '1-home-loads-with-gstatic-blocked.png') });
  });
}
