import { test, expect, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// School usage report (owner + principal), on the session's own temporary class. Staging only.
// Test classes are hidden in the report; the full-page steps open it with ?showTestClasses=1 (works on staging addresses only).
//   node scripts/staging-test-class.mjs create --student test_student_alef --student test_student_alef2
//   FTT_USAGE_PREVIEW=<preview url> FTT_USAGE_CLASS=<class id> FTT_STAGING_CREDENTIALS_FILE=<fictional creds> -> run this spec
// The spec seeds Posuk Practice tries for the first student, attaches the temporary class to the fictional Alef teacher's
// invitation (so the owner's school list includes it) and removes both again at the end, also when it fails.
const SITE = String(process.env.FTT_USAGE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_USAGE_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_USAGE_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_USAGE_SHOTS || path.join('staging-results', 'school-usage-report');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const principal = credentials?.adultAccounts.find(a => a.role === 'principal');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher');
const BUSY = 'test_student_alef';
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const INVITE = 'b3Games/workspaces/b3-2026/teacherInvites/teacher_alef_funtorahtools_staging_test/classIds/' + CLASS;

test.skip(!SITE || !CLASS || !owner || !principal || !teacher, 'NOT VERIFIED: set FTT_USAGE_PREVIEW, FTT_USAGE_CLASS and the fictional credentials');
test.setTimeout(5 * 60 * 1000);

const keys = Array.from({ length: 10 }, (_, i) => `99_${i + 1}`);
const attemptPath = (k: string) => `posukPractice/attempts/${BUSY}/${k}/try1`;
async function patch(values: Record<string, unknown>) {
  const token = process.env.ACCESS_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
  const r = await fetch(`${DB}/.json?access_token=${encodeURIComponent(token)}`, { method: 'PATCH', body: JSON.stringify(values) });
  if (!r.ok) throw new Error('seed failed ' + r.status);
}
const INVITE_ROOT = INVITE.replace(/\/classIds\/.*$/, '');
let madeInvite = false;
// One Class Pointer lesson in the spec's own class (usage log: who / when / which class only), for tab 1.
const LESSON = `b3UsageLog/b3-2026/${CLASS}/zz_spec_cp_lesson`;
let lessonMatched = false;
async function read(p: string) {
  const token = process.env.ACCESS_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
  const r = await fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(token)}`);
  return r.ok ? r.json() : null;
}
test.beforeAll(async () => {
  // The report lists teachers from their invitation records; if the fictional Alef teacher has none here, make a minimal one (removed again at the end).
  const inv: any = await read(INVITE_ROOT);
  const v: Record<string, unknown> = { [INVITE]: true };
  if (!inv || !inv.name) { madeInvite = true; v[INVITE_ROOT + '/name'] = 'Test Teacher Alef'; v[INVITE_ROOT + '/schoolId'] = 'test_school'; }
  // The lesson is taught by the Alef teacher's sign-in when the class lists it, so it can be matched to him; otherwise it shows as "teacher not recorded".
  const uid = inv && typeof inv.claimedUid === 'string' ? inv.claimedUid : '';
  const tids: any = await read(`b3Games/workspaces/b3-2026/classes/${CLASS}/teacherIds`);
  lessonMatched = !!uid && !!tids && tids[uid] === true;
  v[LESSON] = { tool: 'class-pointer', by: uid || 'spec_unknown_teacher', at: Date.now() - 60000, s: 'spec_cp_1' };
  keys.forEach((k, i) => {
    const when = Date.now() - (i % 3) * 86400000 - Math.floor(i / 3) * 3600000;
    v[attemptPath(k)] = { timestamp: when, hebrewScore: 70 + i * 3, translationScore: 80, comprehensionScore: 60 + i * 4 };
  });
  await patch(v);
});
test.afterAll(async () => { await patch(Object.fromEntries([[madeInvite ? INVITE_ROOT : INVITE, null], [LESSON, null], ...keys.map(k => [attemptPath(k), null])])); });

const open = async (page: Page, url: string) => { await page.goto(url, { waitUntil: 'domcontentloaded' }); };

test('owner: school picker, three tabs, charts, flags and CSV downloads', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await signInAdult(page, owner!, SITE);
    // Reached from the Admin section of the owner's sidebar on Teacher Home.
    await open(page, `${SITE}/teacher-home.html`);
    const link = page.locator('#thSide [data-admin="school-usage-report"]');
    await expect(link).toBeVisible({ timeout: 60000 });
    await link.click();
    const frame = page.frameLocator('#thPaneFrame');
    await expect(frame.locator('#app')).toBeVisible({ timeout: 90000 });
    await expect(frame.locator('#fSchool option')).not.toHaveCount(0);
    await expect(frame.locator('#panel .card').first()).toBeVisible({ timeout: 120000 });
    await page.screenshot({ path: path.join(SHOTS, '1-owner-sidebar-opens-report.png') });
  } finally { await ctx.close(); }

  // Full page, so the tabs can be driven directly.
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const p = await ctx2.newPage();
  p.on('pageerror', e => errors.push(String(e)));
  try {
    await signInAdult(p, owner!, SITE);
    // The report hides every test class (TEST-..., "Temp Test"); this staging-only switch shows them, so the spec's own class appears.
    await open(p, `${SITE}/school-usage-report/index.html?showTestClasses=1`);
    await expect(p.locator('#app')).toBeVisible({ timeout: 90000 });
    await p.locator('#fSchool').selectOption({ label: 'Test School' });
    await p.locator('#periods button[data-p="month"]').click();
    await expect(p.locator('#status')).toContainText(/classes, \d+ students/, { timeout: 180000 });
    // Tab 1 · Class Pointer opens first: the seeded lesson makes the spec's own class yellow (1 lesson), with who taught it.
    await expect(p.locator('.tabs button[data-t="cp"]')).toHaveAttribute('aria-selected', 'true');
    await expect(p.locator('#kpTeachers')).toContainText(/Teachers who used Class Pointer this month\s*\d+ \/ \d+/);
    await expect(p.locator('#kpLessons')).toContainText(/Class Pointer lessons\s*\d+/);
    await expect(p.locator('#kpClasses')).toContainText(/\d+ \/ \d+/);
    const cpCard = p.locator('#kpGrid .ccard', { hasText: 'Temp Test' });
    await expect(cpCard).toContainText('1 lesson this month');
    await expect(cpCard).toHaveClass(/\byellow\b/);
    await expect(cpCard).toContainText(lessonMatched ? '👨‍🏫' : 'teacher not recorded');
    await expect(p.locator('#kpIdle')).toBeVisible();
    await cpCard.click();
    await expect(p.locator('#kpSide .cphead h3')).toContainText('Temp Test');
    await expect(p.locator('#kpSide')).toContainText('Lessons');
    await expect(p.locator('#kpSide .lsn')).toHaveCount(1);
    await expect(p.locator('#panel')).not.toContainText('Test Student');
    await p.screenshot({ path: path.join(SHOTS, '2a-class-pointer-tab-own-class.png') });
    // The Usage tab (redesigned, now 2 · Boys & games): tools grouped on the right, a card per class.
    await p.locator('.tabs button[data-t="usage"]').click();
    await expect(p.locator('#panel')).toContainText(/Tools used this month/);
    await expect(p.locator('#uvSide .tgh').first()).toBeVisible();
    await expect(p.locator('#uvGrid .ccard', { hasText: 'Temp Test' })).toBeVisible();
    // The seeded Posuk tries make the spec's own class active (a boy did something), so it is not red.
    await expect(p.locator('#uvGrid .ccard', { hasText: 'Temp Test' })).not.toHaveClass(/\bred\b/);
    // Usage tab has no student names.
    await expect(p.locator('#panel')).not.toContainText('Test Student A1');
    await p.screenshot({ path: path.join(SHOTS, '2-usage-tab-charts-and-tables.png'), fullPage: true });
    let dl = p.waitForEvent('download');
    await p.locator('#dl').click();
    let file = await dl; expect(file.suggestedFilename()).toMatch(/^school-usage-usage-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(fs.readFileSync((await file.path())!, 'utf8')).toContain('Activities');

    await p.locator('.tabs button[data-t="progress"]').click();
    await expect(p.locator('#panel')).toContainText('side by side');
    await expect(p.locator('#panel')).toContainText('Too little data to judge');
    await p.locator('#panel details summary', { hasText: 'Temp Test' }).click();
    await expect(p.locator('#panel')).toContainText('Test Student A2');
    await p.screenshot({ path: path.join(SHOTS, '3-progress-tab-class-and-boys.png'), fullPage: true });
    dl = p.waitForEvent('download'); await p.locator('#dl').click();
    file = await dl; expect(file.suggestedFilename()).toContain('progress');

    await p.locator('.tabs button[data-t="students"]').click();
    const a1 = p.locator('#panel tbody tr', { hasText: 'Test Student A1' }).filter({ hasText: 'Temp Test' });
    await expect(a1).toContainText('Posuk Practice');
    // A1 has at least the 10 Posuk tries this spec seeded (Activities column). A2 is a shared fictional boy that other
    // sessions' tests also use, so his row is only checked to be there, not to be empty.
    expect(Number((await a1.locator('td.n').innerText()).trim()), 'A1 activities include the 10 seeded tries').toBeGreaterThanOrEqual(10);
    await expect(p.locator('#panel tbody tr', { hasText: 'Test Student A2' }).filter({ hasText: 'Temp Test' })).toBeVisible();
    await p.screenshot({ path: path.join(SHOTS, '4-student-detail-tab.png'), fullPage: true });
    dl = p.waitForEvent('download'); await p.locator('#dl').click();
    file = await dl; expect(file.suggestedFilename()).toContain('students');
    expect(errors, 'page errors').toEqual([]);
  } finally { await ctx2.close(); }
});

test('principal sees only his own school; teacher is refused', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  try {
    await signInAdult(page, principal!, SITE);
    await open(page, `${SITE}/teacher-home.html`);
    await expect(page.locator('#phUsage')).toBeVisible({ timeout: 60000 });   // Principal Home tile
    await page.screenshot({ path: path.join(SHOTS, '5-principal-home-has-link.png') });
    await open(page, `${SITE}/school-usage-report/index.html`);
    await expect(page.locator('#app')).toBeVisible({ timeout: 90000 });
    await expect(page.locator('#schoolWrap')).toBeHidden();
    await expect(page.locator('#who')).toContainText('Test School');
    await expect(page.locator('#who')).not.toContainText('Test School Two');
    await expect(page.locator('#status')).toContainText(/classes, \d+ students/, { timeout: 180000 });
    await page.screenshot({ path: path.join(SHOTS, '6-principal-own-school-only.png'), fullPage: true });
  } finally { await ctx.close(); }
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 700 } });
  const t = await ctx2.newPage();
  try {
    await signInAdult(t, teacher!, SITE);
    await open(t, `${SITE}/school-usage-report/index.html`);
    await expect(t.locator('#gate')).toContainText('only for the owner and school principals', { timeout: 90000 });
    await expect(t.locator('#app')).toBeHidden();
    await t.screenshot({ path: path.join(SHOTS, '7-teacher-refused.png') });
  } finally { await ctx2.close(); }
});

test('small laptop and Chromebook sizes: nothing overlaps on the report', async ({ browser }) => {
  for (const [w, h] of [[1280, 720], [1024, 640], [1366, 768]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    try {
      await signInAdult(page, owner!, SITE);
      await open(page, `${SITE}/school-usage-report/index.html`);
      await expect(page.locator('#status')).toContainText(/classes, \d+ students/, { timeout: 180000 });
      const overlap = await page.evaluate(() => {
        const els = Array.from(document.querySelectorAll('header h1, .bar > *, .tabs button, #status, .toolbar > *, #panel .alert')) as HTMLElement[];
        const vis = els.filter(e => e.offsetWidth && e.offsetHeight);
        const hits: string[] = [];
        for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
          const a = vis[i].getBoundingClientRect(), b = vis[j].getBoundingClientRect();
          if (vis[i].contains(vis[j]) || vis[j].contains(vis[i])) continue;
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push(vis[i].tagName + ' x ' + vis[j].tagName);
        }
        return hits;
      });
      expect(overlap, `overlaps at ${w}x${h}`).toEqual([]);
      if (w === 1024) await page.screenshot({ path: path.join(SHOTS, '8-small-laptop-no-overlap.png') });
    } finally { await ctx.close(); }
  }
});
