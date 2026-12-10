import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Every Admin item in the owner's Teacher Home sidebar must open a REAL, non-blank page in the in-page pane, and every class tool link must resolve, with nothing
// sitting on top of the page title. Staging preview channel + fictional owner + own temporary class.
//   FTT_OWNERLINKS_PREVIEW = the preview address, FTT_OWNERLINKS_CLASS = the temporary class id (TEST-...),
//   FTT_STAGING_CREDENTIALS_FILE = the ignored credentials file.
const SITE = String(process.env.FTT_OWNERLINKS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_OWNERLINKS_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_OWNERLINKS_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const SHOTS = process.env.FTT_OWNERLINKS_SHOTS || path.join('staging-results', 'owner-links-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
const INVITE = 'b3Games/workspaces/b3-2026/teacherInvites/owner_funtorahtools_staging_test';

test.skip(!SITE || !CLASS || !owner, 'Needs FTT_OWNERLINKS_PREVIEW, FTT_OWNERLINKS_CLASS and the staging credentials file.');
test.describe.configure({ mode: 'serial' });

let page: Page;
test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  page = await context.newPage();
  await signInAdult(page, owner!, SITE);
  await page.evaluate(async ({ invite, cls }) => {
    await (window as any).firebase.database().ref(invite).set({
      email: 'owner@funtorahtools-staging.test', name: 'Test Staging Owner', role: 'teacher', active: true, classIds: { [cls]: true }
    });
  }, { invite: INVITE, cls: CLASS });
});
test.afterAll(async () => {
  try { await page.evaluate(async invite => { await (window as any).firebase.database().ref(invite).remove(); }, INVITE); } catch (_) {}
  await page.context().close();
});

test('every sidebar item opens a real, non-blank page with nothing over the title', async () => {
  test.setTimeout(600000);
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#thSide')).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#homeClassPick option')).toHaveCount(1, { timeout: 30000 });
  await expect(page.locator('.th-sec').first()).toBeVisible({ timeout: 30000 });
  const tools = page.locator('#thSide [data-admin]');
  const labels = (await tools.evaluateAll(els => els.map(e => (e.textContent || '').trim())));
  expect(labels.length).toBeGreaterThanOrEqual(6);
  const problems: string[] = [];
  let n = 0;
  for (const label of labels) {
    n += 1;
    const button = tools.filter({ hasText: label }).first();
    const popup = page.waitForEvent('popup', { timeout: 1500 }).catch(() => null);
    await button.click();
    const opened = await popup;
    if (opened) { await opened.close(); continue; } // tools that open in their own tab are not panel tools
    const handle = await page.locator('#thPaneFrame').elementHandle();
    const frame = await handle!.contentFrame();
    let report = { text: '', title: '', url: '', overlap: '' };
    for (let i = 0; i < 30; i++) {
      await page.waitForTimeout(500);
      try {
        report = await frame!.evaluate(() => {
          const body = document.body;
          const vis = (el: Element) => { const r = (el as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(el as HTMLElement); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
          const back = Array.from(document.querySelectorAll('a,button')).filter(vis).filter(el => /^\s*[←⬅]/.test(el.textContent || ''));
          const heads = Array.from(document.querySelectorAll('h1,h2')).filter(vis).slice(0, 3);
          let overlap = '';
          for (const b of back) for (const h of heads) {
            if (b.contains(h) || h.contains(b)) continue;
            const a = b.getBoundingClientRect(), c = h.getBoundingClientRect();
            if (Math.min(a.right, c.right) - Math.max(a.left, c.left) > 2 && Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top) > 2) overlap = '"' + (b.textContent || '').trim() + '" over "' + (h.textContent || '').trim().slice(0, 40) + '"';
          }
          return { text: (body ? body.innerText : '').trim(), title: document.title, url: location.pathname + location.search, overlap };
        });
      } catch (_) { continue; }
      if (report.text.length > 40 && !/Page not found/i.test(report.text)) break;
    }
    await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) + '.png') });
    if (/Page not found|Go to sols\.tools|Not Found/i.test(report.text + ' ' + report.title)) problems.push(label + ': PAGE NOT FOUND (' + report.url + ')');
    else if (report.text.length <= 40) problems.push(label + ': BLANK panel (' + report.url + ', text length ' + report.text.length + ')');
    if (report.overlap) problems.push(label + ': OVERLAP ' + report.overlap);
    // Still on Teacher Home: the panel never navigates the whole tab away.
    expect(page.url()).toMatch(/teacher-home\.html/);
  }
  // The class tool links (Manage Class, Homework, ... under More) are normal links: each must resolve to a real page.
  await page.locator('#thHomeBtn').click();
  if (await page.locator('#thMoreBtn[aria-expanded="false"]').count()) await page.locator('#thMoreBtn').click();
  const hrefs = await page.locator('#thSide a.th-nav[href]').evaluateAll(els => els.map(e => [(e.textContent || '').trim(), (e as HTMLAnchorElement).href]));
  expect(hrefs.length).toBeGreaterThanOrEqual(4);
  for (const [label, href] of hrefs) {
    if (!href.startsWith(SITE)) continue;
    const res = await page.request.get(href);
    if (res.status() >= 400) problems.push(label + ': HTTP ' + res.status() + ' (' + href.replace(SITE, '') + ')');
  }
  expect(problems, 'sidebar panel problems').toEqual([]);
});
