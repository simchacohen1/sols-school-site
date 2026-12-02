import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Class Pointer must never reload or redirect in a loop (owner and teacher).
//   FTT_LOOP_PREVIEW = staging preview address, FTT_LOOP_CLASS = temp class the owner teaches (staging-test-class.mjs create --teacher <owner uid>)
const SITE = String(process.env.FTT_LOOP_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LOOP_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_LOOP_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_LOOP_SHOTS || path.join('staging-results', 'pointer-no-reload-loop');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || !owner || !teacher, 'NOT VERIFIED: set FTT_LOOP_PREVIEW, FTT_LOOP_CLASS and the fictional credentials');
test.setTimeout(5 * 60 * 1000);

// Count top-level navigations (page loads, redirects, reloads) for a while after opening the page.
async function navigations(page: Page, url: string, ms = 14000) {
  let count = 0;
  const log: string[] = [];
  page.on('framenavigated', f => { if (f === page.mainFrame()) { count++; log.push(f.url().replace(SITE, '')); } });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(ms);
  return { count, log };
}

test('owner: Class Pointer never reloads in a loop', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.dismiss().catch(() => undefined));
  try {
    await signInAdult(page, owner!, SITE);
    const urls = [
      '/class-pointer-prototype/classroom.html?dashboard=teacher&class=' + CLASS,
      '/class-pointer-prototype/classroom.html?dashboard=teacher&class=et',
      '/class-pointer-prototype/dashboard.html',
      '/class-pointer-prototype/classroom.html?dashboard=teacher',
    ];
    let n = 0;
    for (const u of urls) {
      n++;
      const r = await navigations(page, SITE + u);
      console.log('OWNER', u, 'navigations:', r.count, r.log.join(' > '));
      await page.screenshot({ path: path.join(SHOTS, n + '-owner-' + u.split('?')[0].split('/').pop() + '.png') });
      expect(r.count, 'owner ' + u + ' navigated ' + r.log.join(' > ')).toBeLessThanOrEqual(3);
      page.removeAllListeners('framenavigated');
    }
  } finally { await ctx.close(); }
});

test('teacher: Class Pointer never reloads in a loop', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.dismiss().catch(() => undefined));
  try {
    await signInAdult(page, teacher!, SITE);
    const urls = ['/class-pointer-prototype/classroom.html?dashboard=teacher&class=TEST-ALEF', '/class-pointer-prototype/dashboard.html'];
    let n = 0;
    for (const u of urls) {
      n++;
      const r = await navigations(page, SITE + u);
      console.log('TEACHER', u, 'navigations:', r.count, r.log.join(' > '));
      await page.screenshot({ path: path.join(SHOTS, n + '-teacher-' + u.split('?')[0].split('/').pop() + '.png') });
      expect(r.count, 'teacher ' + u + ' navigated ' + r.log.join(' > ')).toBeLessThanOrEqual(3);
      page.removeAllListeners('framenavigated');
    }
  } finally { await ctx.close(); }
});

// A flicker without any reload is a page redrawing itself nonstop: count DOM changes per second once the page has settled.
async function churn(page: Page, url: string) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(8000); // settle
  const rate = await page.evaluate(() => new Promise<{ total: number; byTarget: Record<string, number>; sample: string[] }>(resolve => {
    let total = 0; const byTarget: Record<string, number> = {}; const sample: string[] = [];
    const mo = new MutationObserver(list => list.forEach(m => {
      total++;
      if (sample.length < 14 && (m.target as HTMLElement).id === 'pointerClassChoice') sample.push('+' + Array.from(m.addedNodes).map(n => (n as HTMLElement).textContent).join('|') + ' -' + Array.from(m.removedNodes).map(n => (n as HTMLElement).textContent).join('|'));
      const t = m.target as HTMLElement;
      const key = (t.id ? '#' + t.id : t.tagName + (t.className && typeof t.className === 'string' ? '.' + t.className.split(' ')[0] : '')) + ':' + m.type;
      byTarget[key] = (byTarget[key] || 0) + 1;
    }));
    mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    setTimeout(() => { mo.disconnect(); resolve({ total, byTarget, sample }); }, 5000);
  }));
  return rate;
}
test('owner: Class Pointer page is calm after it settles (no endless redraw)', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  try {
    await signInAdult(page, owner!, SITE);
    for (const u of ['/class-pointer-prototype/classroom.html?dashboard=teacher&class=' + CLASS, '/class-pointer-prototype/classroom.html?dashboard=teacher&class=et']) {
      const r = await churn(page, SITE + u);
      console.log('CHURN', u, JSON.stringify(r));
      // only the class pickers matter here (the page's own buttons update their state all the time)
      const pickers = Object.entries(r.byTarget).filter(([k]) => /Class|OPTION|SELECT/i.test(k)).reduce((n, [, v]) => n + v, 0);
      expect(pickers, 'class picker changes in 5s on ' + u + ' ' + JSON.stringify(r.byTarget)).toBeLessThan(10);
    }
  } finally { await ctx.close(); }
});
