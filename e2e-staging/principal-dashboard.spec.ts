import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';
import { loadCredentials, signInAdult } from './staging-common';

// Principal Dashboard on Principal Home: headline, cards, time picker, Customize (show/hide + reorder, saved per principal),
// drill-downs from a tool and from a subject with a back button, and owner "view as" being read only.
// Read only: it writes nothing to the database. Staging only, fictional accounts only.
//   FTT_PRINCIPAL_PREVIEW=<preview url> FTT_STAGING_CREDENTIALS_FILE=<fictional creds> -> run this spec
const SITE = String(process.env.FTT_PRINCIPAL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PRINCIPAL_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_PRINCIPAL_SHOTS || path.join('staging-results', 'principal-dashboard');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const principal = credentials?.adultAccounts.find(a => a.role === 'principal');
test.skip(!SITE || !owner || !principal, 'NOT VERIFIED: set FTT_PRINCIPAL_PREVIEW and the fictional credentials');
test.setTimeout(6 * 60 * 1000);

const shot = (page: Page, name: string, full = false) => page.screenshot({ path: path.join(SHOTS, name), fullPage: full });
const noPageScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
const cardIds = (page: Page) => page.locator('#pdGrid [data-card]').evaluateAll(els => els.map(e => (e as HTMLElement).dataset.card));

async function dashboardReady(page: Page) {
  await expect(page.locator('#principalDashboard .pd-sentence')).not.toContainText('Loading', { timeout: 90000 });
  await expect(page.locator('#pdGrid')).toBeVisible({ timeout: 90000 });
}

test('dashboard: headline, cards, period, customize, drill-downs, view-as read only', async ({ browser }) => {
  const errors: string[] = [];
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await signInAdult(page, principal!, SITE);
    await page.goto(`${SITE}/teacher-home.html`, { waitUntil: 'domcontentloaded' });
    await dashboardReady(page);
    await page.evaluate(k => localStorage.removeItem(k), await page.evaluate(() => 'b3PrincipalDash:v1:' + (window as any).firebase.auth().currentUser.uid));

    // 1. Headline is one plain sentence; the three tiles are still below it.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await dashboardReady(page);
    const sentence = (await page.locator('#pdSentence').innerText()).trim();
    expect(sentence).toMatch(/^This week: .*(teachers? used sols\.tools|Not enough data yet|no teachers)/);
    for (const id of ['phStudentReport', 'phUsage', 'phExport']) await expect(page.locator('#' + id)).toBeVisible();
    // The three report buttons are one slim row inside the dashboard header, next to the time picker.
    for (const id of ['phStudentReport', 'phUsage', 'phExport']) await expect(page.locator('#principalDashboard #' + id)).toBeVisible();
    const btnBox = await page.locator('#phUsage').boundingBox();
    expect(btnBox!.height, 'slim buttons').toBeLessThan(48);
    expect(await noPageScroll(page), 'default view fits 1366x768 with no page scrolling').toBeLessThanOrEqual(2);
    expect(await page.locator('#pdGrid [data-card]').count()).toBe(4);
    const cols = await page.locator('#pdGrid [data-card]').evaluateAll(els => new Set(els.map(e => Math.round(e.getBoundingClientRect().top))).size);
    expect(cols, 'the four cards sit side by side in one row').toBe(1);
    // Default cards, in order.
    expect(await cardIds(page)).toEqual(['activity', 'notStarted', 'participation', 'trend']);
    await shot(page, '1-dashboard-default.png');

    await page.locator('[data-act="period"][data-id="lastweek"]').click();
    await expect(page.locator('#pdSentence')).toContainText(/^Last week:/);
    await shot(page, '1b-dashboard-last-week.png');
    await page.locator('[data-act="period"][data-id="week"]').click();

    // Nothing overlaps, at laptop / small laptop / Chromebook sizes, with real data on the page.
    expect(await overlapsAtEverySize(page), 'overlaps on the principal home').toEqual([]);

    // 2. Time picker changes the sentence.
    await page.locator('[data-act="period"][data-id="last30"]').click();
    await expect(page.locator('#pdSentence')).toContainText(/^The last 30 days:|^The Last 30 days:/i);
    await page.locator('[data-act="period"][data-id="lastweek"]').click();
    await expect(page.locator('#pdSentence')).toContainText(/^Last week:/);
    await page.locator('[data-act="period"][data-id="week"]').click();

    // 3. Customize: show another card, hide one, move one, and it is saved for this principal.
    const gridBefore = await page.locator('#pdGrid').boundingBox();
    await page.locator('#pdCustBtn').click();
    await expect(page.locator('#pdCustomize')).toBeVisible();
    const gridDuring = await page.locator('#pdGrid').boundingBox();
    expect(gridDuring!.y, 'Customize opens over the page, cards do not move').toBe(gridBefore!.y);
    await shot(page, '2-customize-panel.png');
    await page.locator('[data-act="toggle"][data-id="tools"]').check();
    await page.locator('[data-act="toggle"][data-id="notStarted"]').uncheck();
    await page.locator('[data-act="down"][data-id="activity"]').click();
    await page.locator('[data-act="custdone"]').click();
    expect(await cardIds(page)).toEqual(['activity', 'participation', 'trend', 'tools']);
    await shot(page, '3-dashboard-customized.png');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await dashboardReady(page);
    expect(await cardIds(page), 'the layout survives a reload').toEqual(['activity', 'participation', 'trend', 'tools']);

    // 4. Drill-down A: Most-used tools -> Class Pointer -> every teacher who used it -> a teacher -> back, back.
    await page.locator('[data-card="tools"] [data-act="card-open"]').click();
    await expect(page.locator('#pdBack')).toBeVisible();
    await page.locator('#principalDashboard [data-act="tool"][data-id="pointer"]').first().click();
    await expect(page.locator('#principalDashboard')).toContainText('Every teacher who used Class Pointer');
    await shot(page, '4-drilldown-class-pointer-teachers.png');
    expect(await noPageScroll(page), 'drill-down fits the screen').toBeLessThanOrEqual(2);
    const teacherLink = page.locator('#principalDashboard .pd-table [data-act="teacher"]').first();
    if (await teacherLink.count()) {
      await teacherLink.click();
      await expect(page.locator('#principalDashboard')).toContainText('Every tool');
      await page.locator('#pdBack').click();
    }
    await page.locator('#pdBack').click();
    await page.locator('#pdBack').click();
    await expect(page.locator('#pdGrid')).toBeVisible();

    // 5. Drill-down B: pick the Shorashim subject -> every boy in the school with his level; then one boy -> all his subjects.
    await page.locator('#pdFTool').selectOption('shorashim');
    await expect(page.locator('#principalDashboard')).toContainText('Shorashim: every boy', { timeout: 15000 });
    await expect(page.locator('#pdView .pd-table').first()).toBeVisible({ timeout: 120000 });
    await expect(page.locator('#principalDashboard')).not.toContainText('Loading the boys');
    await shot(page, '5-drilldown-shorashim-every-boy.png');
    expect(await noPageScroll(page), 'every-boy list scrolls inside its box, not the page').toBeLessThanOrEqual(2);
    expect(await page.locator('#pdView details.pd-group').count(), 'grouped by class').toBeGreaterThan(0);
    await page.locator('#pdSearch').fill('zzzz-nobody');
    await expect(page.locator('#pdView details.pd-group:visible')).toHaveCount(0);
    await page.locator('#pdSearch').fill('');
    await page.locator('[data-act="collapse"]').click();
    expect(await page.locator('#pdView details.pd-group[open]').count()).toBe(0);
    await page.locator('[data-act="expand"]').click();
    const boy = page.locator('#principalDashboard .pd-table [data-act="boy"]').first();
    if (await boy.count()) {
      await boy.click();
      await expect(page.locator('#principalDashboard')).toContainText('Latest activity');
      for (const subject of ['Shorashim', 'Posuk Practice', 'Weekly Quiz']) await expect(page.locator('#principalDashboard')).toContainText(subject);
      await shot(page, '6-drilldown-one-boy-all-subjects.png');
      await page.locator('#pdBack').click();
    }
    await page.locator('#pdBack').click();
    await expect(page.locator('#pdGrid')).toBeVisible();
    await page.locator('#pdCustBtn').click();
    for (const id of ['activity', 'notStarted', 'participation', 'trend', 'tools', 'pointer', 'quiz', 'newTools']) await page.locator(`[data-act="toggle"][data-id="${id}"]`).check();
    await page.locator('[data-act="custdone"]').click();
    await page.locator('[data-act="period"][data-id="last30"]').click();
    await shot(page, '8-all-eight-cards-last-30-days.png', true);
    await page.locator('[data-act="period"][data-id="week"]').click();
    await page.locator('#pdCustBtn').click();
    await page.locator('[data-act="custreset"]').click();
    await page.locator('[data-act="custdone"]').click();
    expect(await cardIds(page)).toEqual(['activity', 'notStarted', 'participation', 'trend']);
    await ctx.close();

    // 6. Owner "view as" the principal: same dashboard, read only (changes are not saved).
    const octx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const op = await octx.newPage();
    op.on('pageerror', e => errors.push(String(e)));
    await signInAdult(op, owner!, SITE);
    await op.goto(`${SITE}/teacher-home.html`, { waitUntil: 'domcontentloaded' });
    await op.waitForFunction(() => !!(window as any).B3TeacherPreview && !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 60000 });
    const pHref = await op.evaluate(async email => {
      const w = window as any;
      const list = await w.B3TeacherPreview.list(w.firebase.database(), 'b3-2026', { authorized: true, role: 'admin' }, w.firebase.auth().currentUser.uid);
      const t = list.filter((x: any) => String(x.email).toLowerCase() === email.toLowerCase()).find((x: any) => x.accountType === 'principal');
      return t ? 'teacher-home.html?previewTeacher=' + encodeURIComponent(t.id) + '&previewType=' + t.type : '';
    }, principal!.email);
    expect(pHref).not.toBe('');
    await op.goto(`${SITE}/${pHref}`, { waitUntil: 'domcontentloaded' });
    await expect(op.locator('#teacherPreviewBanner')).toContainText('Viewing as', { timeout: 60000 });
    await dashboardReady(op);
    await op.locator('#pdCustBtn').click();
    await expect(op.locator('#pdCustomize')).toContainText('read-only');
    await op.locator('[data-act="toggle"][data-id="quiz"]').check();
    const saved = await op.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('b3PrincipalDash')).map(k => localStorage.getItem(k)));
    expect(saved.every(v => !v || !String(v).includes('"quiz"') || !String(v).includes('shown":["activity","notStarted","participation","trend","quiz"'))).toBeTruthy();
    await shot(op, '7-owner-view-as-principal-dashboard.png');
    await octx.close();
  } finally {
    expect(errors, errors.join('\n')).toEqual([]);
  }
});
