import { test, expect, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// School usage report (owner + principal): the six sidebar pages, on the run's own temporary class. Staging only.
// Covers the period filter, cards, grades, Needs attention, class panel, search / filters / sorting, Export CSV of what is shown,
// test classes hidden, one screen with nothing overlapping, a principal's own classes only, and a teacher refused.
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
  // The lesson is taught by the Alef teacher's sign-in when his invitation has one, so it can be matched to him; otherwise it shows as "teacher not recorded".
  const uid = inv && typeof inv.claimedUid === 'string' ? inv.claimedUid : '';
  lessonMatched = !!uid;
  v[LESSON] = { tool: 'class-pointer', by: uid || 'spec_unknown_teacher', at: Date.now() - 60000, s: 'spec_cp_1' };
  keys.forEach((k, i) => {
    const when = Date.now() - (i % 3) * 86400000 - Math.floor(i / 3) * 3600000;
    v[attemptPath(k)] = { timestamp: when, hebrewScore: 70 + i * 3, translationScore: 80, comprehensionScore: 60 + i * 4 };
  });
  await patch(v);
});
test.afterAll(async () => { await patch(Object.fromEntries([[madeInvite ? INVITE_ROOT : INVITE, null], [LESSON, null], ...keys.map(k => [attemptPath(k), null])])); });

const PAGES = ['overview', 'classes', 'teaching', 'progress', 'students', 'activity'];
const URL = `${SITE}/school-usage-report/index.html`;
const go = (p: Page, id: string) => p.locator(`#nav [data-page="${id}"]`).click();
const ready = async (p: Page) => { await expect(p.locator('#app')).toBeVisible({ timeout: 90000 }); await expect(p.locator('#status')).toContainText(/\d+ classes, \d+ students/, { timeout: 180000 }); };
const openReport = async (p: Page, q = '?showTestClasses=1') => { await p.goto(URL + q, { waitUntil: 'domcontentloaded' }); await ready(p); };
const classBtn = (p: Page, act = 'class') => p.locator(`.rowbtn[data-act="${act}"][data-arg='"${CLASS}"']`);
const csvOf = async (p: Page, button = '#dl') => { const [d] = await Promise.all([p.waitForEvent('download'), p.locator(button).click()]); return { name: d.suggestedFilename(), text: fs.readFileSync((await d.path())!, 'utf8').replace(/^\uFEFF/, '') }; };
const dataLines = (t: string) => t.split(/\r?\n/).filter(Boolean).length - 1;
/** Page scroll, side scroll, content cut off in a box, and any two visible controls or texts that cover each other. */
const layoutProblems = (p: Page) => p.evaluate(() => {
  const out: string[] = [], d = document.documentElement;
  if (d.scrollHeight - innerHeight > 1) out.push('page scrolls ' + (d.scrollHeight - innerHeight));
  if (d.scrollWidth - innerWidth > 1) out.push('page scrolls sideways');
  document.querySelectorAll('#panel .tablewrap, #panel .leader').forEach(e => { if (e.scrollWidth - e.clientWidth > 1) out.push('table scrolls sideways ' + e.id + ' ' + (e.scrollWidth - e.clientWidth)); if (e.clientHeight < 100) out.push('table too short ' + e.id + ' ' + e.clientHeight); });
  document.querySelectorAll('#panel .graderows, #panel .attention').forEach(e => { if (e.scrollHeight - e.clientHeight > 1) out.push('cut off ' + e.className); });
  const shown = (e: Element) => { const r = e.getBoundingClientRect(); let l = r.left, t = r.top, rt = r.right, b = r.bottom;
    for (let q = e.parentElement; q; q = q.parentElement) { const o = getComputedStyle(q); if (o.overflowX === 'visible' && o.overflowY === 'visible') continue; const z = q.getBoundingClientRect(); l = Math.max(l, z.left); t = Math.max(t, z.top); rt = Math.min(rt, z.right); b = Math.min(b, z.bottom); }
    return rt - l > 1 && b - t > 1 ? { l, t, rt, b } : null; };
  const els = Array.from(document.querySelectorAll('#b3-report-bug-root, .brand, #who, #avatar, #nav button, #pageTitle, #pageSub, .actions button, .filterbar label, .filterbar select, #schoolOne, #rangeText, #noteBtn, #status, #panel button, #panel select, #panel input, #panel .statvalue, #panel .stathint, #panel h2, #panel th, #panel td, #panel #countLabel'));
  const vis = els.map(e => ({ e, r: shown(e) })).filter(x => x.r && getComputedStyle(x.e).position !== 'sticky');
  for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) { const a = vis[i], b = vis[j]; if (a.e.contains(b.e) || b.e.contains(a.e)) continue; if ((a.e.closest('td') || b.e.closest('td')) && (a.e.closest('th') || b.e.closest('th'))) continue; /* a row under the fixed table heading */
    if (a.r!.l < b.r!.rt - 1 && b.r!.l < a.r!.rt - 1 && a.r!.t < b.r!.b - 1 && b.r!.t < a.r!.b - 1) out.push((a.e.id || a.e.textContent || '').trim().slice(0, 30) + ' covers ' + (b.e.id || b.e.textContent || '').trim().slice(0, 30)); }
  return out.slice(0, 10);
});

test('owner: six pages, filters, class panel, scores, students, activity log and CSV of what is shown', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  const p = await ctx.newPage(), errors: string[] = [];
  p.on('pageerror', e => errors.push(String(e)));
  try {
    await signInAdult(p, owner!, SITE);
    await openReport(p);
    await p.locator('#fSchool').selectOption({ label: 'Test School' });
    await ready(p);
    await expect(p.locator('#period')).toHaveValue('week');
    await expect(p.locator('#nav button')).toHaveCount(6);

    // Overview
    for (const id of ['stBoys', 'stClasses', 'stTeachers', 'stLessons']) await expect(p.locator('#' + id + ' .statvalue')).toHaveText(/\d|Not enough data/);
    await expect(p.locator('#panel')).toContainText('Engagement by grade');
    await expect(p.locator('#panel')).toContainText('Needs attention');
    expect(await layoutProblems(p), 'overview').toEqual([]);
    await p.screenshot({ path: path.join(SHOTS, '1-owner-overview.png') });
    let f = await csvOf(p);
    expect(f.name).toMatch(/^school-usage-overview-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv$/);

    // Needs attention opens the matching, already filtered, list.
    await p.locator('#atNoLesson').click();
    await expect(p.locator('#nav [data-page="teaching"]')).toHaveAttribute('aria-current', 'page');
    await expect(p.locator('#set-status')).toHaveValue('nolessons');
    await expect(classBtn(p)).toHaveCount(0);   // the spec's own class has a lesson

    // Class usage: search, filter, sorting; the CSV is what the table shows.
    await go(p, 'classes');
    const rows = p.locator('#table-classes tbody tr'), all = await rows.count();
    await p.locator('#search').fill(CLASS.toLowerCase().includes('zz') ? CLASS : (await classBtn(p).innerText()).trim());
    await expect(classBtn(p)).toBeVisible();
    await expect(p.locator('#search')).toBeFocused();
    const some = await rows.count(); expect(some).toBeLessThanOrEqual(all);
    f = await csvOf(p); expect(dataLines(f.text), 'the CSV has the rows on screen').toBe(some);
    await p.locator('#search').fill('');
    await expect(rows).toHaveCount(all);
    const names = () => p.locator('#table-classes tbody .rowbtn').allInnerTexts();
    const before = await names();
    await p.locator('#table-classes th button', { hasText: /^Class/ }).first().click();
    if (all > 1) expect((await names()).join('|')).not.toBe(before.join('|'));
    expect(await layoutProblems(p), 'class usage').toEqual([]);
    await p.screenshot({ path: path.join(SHOTS, '2-class-usage.png') });

    // Class panel: numbers only, no boy names; Escape closes it.
    await classBtn(p).click();
    await expect(p.locator('#drawerTitle')).toBeVisible();
    await expect(p.locator('#dwLessons')).toContainText('1');
    await expect(p.locator('#drawer')).toContainText('Posuk Practice');
    await expect(p.locator('#drawer')).not.toContainText('Test Student');
    await p.screenshot({ path: path.join(SHOTS, '3-class-panel.png') });
    await p.keyboard.press('Escape');
    await expect(p.locator('#drawerback')).toBeHidden();

    // Class Pointer
    await go(p, 'teaching');
    await expect(p.locator('#table-teaching tr', { has: classBtn(p) })).toContainText('Not known');   // opened, but its end was never recorded
    await p.locator('#panel .seg button, #panel [role="tab"]').filter({ hasText: 'No named use' }).first().click();
    await expect(p.locator('#teacherList')).toBeVisible();
    await expect(p.locator('#panel .seg')).not.toContainText('Did not');
    expect(await layoutProblems(p), 'class pointer').toEqual([]);
    await p.screenshot({ path: path.join(SHOTS, '4-class-pointer.png') });

    // Learning progress: the ten seeded tries give a score to a class with half its boys active.
    await go(p, 'progress');
    await expect(p.locator('#table-progress tr', { has: classBtn(p, 'progress') })).toContainText(/%|Not enough data/);
    expect(await layoutProblems(p), 'learning progress').toEqual([]);
    await p.screenshot({ path: path.join(SHOTS, '5-learning-progress.png') });
    await classBtn(p, 'progress').click();
    await expect(p.locator('#drawer')).toContainText('Test Student A1');
    await p.screenshot({ path: path.join(SHOTS, '6-class-scores-by-boy.png') });
    await p.locator('#drawerClose').click();

    // Students: one class at a time.
    await go(p, 'students');
    await p.locator('#set-studentClass').selectOption(CLASS);
    const a1 = p.locator('#table-students tbody tr', { hasText: 'Test Student A1' });
    await expect(a1).toContainText('Active'); await expect(a1).toContainText('Posuk Practice');
    await p.locator('#search').fill('A1');
    await expect(p.locator('#table-students tbody tr')).toHaveCount(1);
    f = await csvOf(p); expect(f.text).toContain('Test Student A1'); expect(dataLines(f.text)).toBe(1);
    expect(await layoutProblems(p), 'students').toEqual([]);
    await p.screenshot({ path: path.join(SHOTS, '7-students.png') });

    // Activity log
    await go(p, 'activity');
    await expect(p.locator('#table-lessons')).toBeVisible();
    f = await csvOf(p); expect(f.name).toContain('school-usage-activity');
    expect(await layoutProblems(p), 'activity log').toEqual([]);
    await p.screenshot({ path: path.join(SHOTS, '8-activity-log.png') });
    await p.locator('#tab-games').click();
    await expect(p.locator('#table-games, #panel .empty').first()).toBeVisible();

    // Periods. A period before anything was recorded says "Not enough data", never 0.
    await go(p, 'overview');
    for (const v of ['today', 'lastweek', 'month', 'week']) { await p.locator('#period').selectOption(v); await expect(p.locator('#stBoys')).toBeVisible(); await expect(p.locator('#rangeText')).toHaveText(/\d{4}/); }
    await p.locator('#period').selectOption('custom');
    await p.locator('#fFrom').fill('2026-11-01'); await p.locator('#fTo').fill('2026-11-07'); await p.locator('#fTo').dispatchEvent('change');
    await expect(p.locator('#rangeText')).toContainText('Nov 1');
    await expect(p.locator('#stLessons')).toContainText('Not enough data');
    expect(await layoutProblems(p), 'custom dates').toEqual([]);
    await p.screenshot({ path: path.join(SHOTS, '9-custom-dates-not-enough-data.png') });

    // Without the staging-only switch every test class is hidden.
    await openReport(p, '');
    await go(p, 'classes');
    await expect(classBtn(p)).toHaveCount(0);
    expect(errors, 'page errors').toEqual([]);
  } finally { await ctx.close(); }
});

test('owner: opens inside Teacher Home from the sidebar, with nothing covered', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    await signInAdult(page, owner!, SITE);
    await page.goto(`${SITE}/teacher-home.html`, { waitUntil: 'domcontentloaded' });
    const link = page.locator('#thSide [data-admin="school-usage-report"]');
    await expect(link).toBeVisible({ timeout: 60000 });
    await link.click();
    const frame = page.frameLocator('#thPaneFrame');
    await expect(frame.locator('#app')).toBeVisible({ timeout: 90000 });
    await expect(frame.locator('#stBoys')).toBeVisible({ timeout: 180000 });
    await expect(frame.locator('#nav button')).toHaveCount(6);
    await page.screenshot({ path: path.join(SHOTS, '10-inside-teacher-home.png') });
  } finally { await ctx.close(); }
});

test('principal: own school and own classes only, all six pages; a teacher is refused', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage(), errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  try {
    await signInAdult(page, principal!, SITE);
    await page.goto(`${SITE}/teacher-home.html`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#phUsage')).toBeVisible({ timeout: 60000 });
    await openReport(page);
    await expect(page.locator('#schoolWrap')).toBeHidden();
    // The rules let only the owner read school names, so a principal's page may say "My school"; it never names another school.
    await expect(page.locator('#who')).toContainText('Your school:');
    await expect(page.locator('#who')).not.toContainText('Test School Two');
    expect(await page.locator('#fSchool option').count()).toBe(1);
    const mine: string[] = await page.evaluate(async () => { const fb = (window as any).firebase; const r = (await fb.database().ref('b3Games/workspaces/b3-2026/teachers/' + fb.auth().currentUser.uid).once('value')).val() || {}; return Object.keys(r.classIds || {}).filter(k => r.classIds[k]); });
    await go(page, 'classes');
    const seen = await page.locator('#table-classes .rowbtn').evaluateAll(els => els.map(e => JSON.parse((e as HTMLElement).dataset.arg!)));
    expect(seen.filter(id => !mine.includes(id)), 'only classes assigned to this principal').toEqual([]);
    for (const id of PAGES) { await go(page, id); expect(await layoutProblems(page), 'principal ' + id).toEqual([]); await page.screenshot({ path: path.join(SHOTS, `11-principal-${id}.png`) }); }
    expect(errors, 'page errors').toEqual([]);
  } finally { await ctx.close(); }
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 700 } });
  const t = await ctx2.newPage();
  try {
    await signInAdult(t, teacher!, SITE);
    await t.goto(URL, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#gate')).toContainText('only for the owner and school principals', { timeout: 90000 });
    await expect(t.locator('#app')).toBeHidden();
    await t.screenshot({ path: path.join(SHOTS, '12-teacher-refused.png') });
  } finally { await ctx2.close(); }
});

test('small laptop and Chromebook: every page fits one screen with nothing overlapping', async ({ browser }) => {
  for (const [w, h] of [[1280, 720], [1024, 640]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    try {
      await signInAdult(page, owner!, SITE);
      await openReport(page);
      await page.locator('#fSchool').selectOption({ label: 'Test School' }); await ready(page);
      for (const id of PAGES) { await go(page, id); expect(await layoutProblems(page), `${id} at ${w}x${h}`).toEqual([]); }
      await go(page, 'overview');
      await page.screenshot({ path: path.join(SHOTS, `13-overview-${w}x${h}.png`) });
    } finally { await ctx.close(); }
  }
});
