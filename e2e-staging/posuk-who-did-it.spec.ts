import { test, expect, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Posuk Practice teacher page, "Who did it?": boys down, pesukim across, and the one rule for being behind (more than half of the
// class recorded the pasuk and he did not; days never matter), also on the Class Report and Roster.
// Needs 8 fresh fictional boys of this run (students=8): their recordings are written to the staging database here and removed after.
// One boy also really records and sends a pasuk, so "tap a square to play" is checked with a real recording.
//   FTT_WDI_PREVIEW, FTT_WDI_CLASS, FTT_WDI_BOYS (file), FTT_WDI_SHOTS, ACCESS_TOKEN (staging database) — all set by the workflow.
const SITE = String(process.env.FTT_WDI_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WDI_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_WDI_CLASS || ''), BOYS_FILE = String(process.env.FTT_WDI_BOYS || ''), TOKEN = String(process.env.ACCESS_TOKEN || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_WDI_SHOTS || path.join('staging-results', 'posuk-who-did-it');
fs.mkdirSync(SHOTS, { recursive: true });
const boys: { id: string; name: string; passcode: string }[] = BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')).boys : [];
const teacher = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && /^teacher\.alef@/.test(a.email));
test.skip(!SITE || !CLASS || !TOKEN || boys.length < 8 || !teacher, 'NOT VERIFIED: needs students=8, the FTT_WDI_* variables, ACCESS_TOKEN and the fictional credentials');
test.setTimeout(8 * 60 * 1000);
test.use({ permissions: ['microphone'], launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] } });

const NAMES = ['Fictional Avi', 'Fictional Ben', 'Fictional Chaim', 'Fictional Dov', 'Fictional Eli', 'Fictional Fishel', 'Fictional Gavriel', 'Fictional Hillel'];
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com', WS = 'b3Games/workspaces/b3-2026/classes/' + CLASS;
async function patch(values: Record<string, unknown>) {
  const r = await fetch(`${DB}/.json?access_token=${encodeURIComponent(TOKEN)}`, { method: 'PATCH', body: JSON.stringify(values) });
  if (!r.ok) throw new Error('seed failed ' + r.status);
}
const DAY = 86400000, now = Date.now();
// Perek 44 from pasuk 18 is Vayigash. Who recorded pesukim 18 up to:
//   Avi 30, Ben 28, Chaim 28, Dov 26, Eli 26, Fishel 25 (not 20 and 22), Gavriel 21, Hillel nothing. Most of 8 boys = 5 or more.
const upTo = [30, 28, 28, 26, 26, 25, 21, 17], skips: Record<number, number[]> = { 5: [20, 22] };
// Reached by 5+: 18-26. Missing: Fishel 20, 22, 26 = 3; Gavriel 22-26 = 5; Hillel 18-26 = 9; the others 0.
const EXPECTED = [['Fictional Hillel', 9], ['Fictional Gavriel', 5], ['Fictional Fishel', 3], ['Fictional Avi', 0], ['Fictional Ben', 0], ['Fictional Chaim', 0], ['Fictional Dov', 0], ['Fictional Eli', 0]];
const REAL = 18;   // Avi sends this one himself

test.beforeAll(async () => {
  const v: Record<string, unknown> = {};
  v[`${WS}/toolGrants/posuk-practice-scroll`] = true;
  v[`${WS}/posukPracticeLimit`] = { startSefer: 'Bereishis', startPerek: 44, startPosuk: 1, endSefer: 'Bereishis', endPerek: 44, endPosuk: 34 };
  const policy = createRequire(path.resolve('package.json'))('./arcade-open-policy.js');
  v[`multiplayerCenter/workspaces/b3-2026/classes/${CLASS}/itemAccess/defaultOn`] = Object.fromEntries(policy.ITEMS.filter((i: any) => !i.exempt).map((i: any) => [i.id, true]));
  boys.slice(0, 8).forEach((b, i) => {
    v[`${WS}/members/${b.id}/name`] = NAMES[i];
    for (let p = 18; p <= upTo[i]; p++) {
      if ((skips[i] || []).includes(p) || (i === 0 && p === REAL)) continue;
      const key = `Vayigash_44_${p}`, id = `zzwdi_${p}`, waiting = p % 5 === 0;
      // Ben recorded everything 30 days ago: however long ago, he is not behind. Fishel recorded today and is.
      const at = now - (i === 1 ? 30 : i === 5 ? 0 : 4) * DAY - p * 1000;
      v[`posukPractice/submissions/${b.id}/${id}`] = { id, studentId: b.id, classId: CLASS, selectionKey: key, posukKeys: [key], sefer: 'Bereishis', perek: 44, startPosuk: p, endPosuk: p, submittedAt: at, timestamp: at,
        ...(waiting ? { status: 'pending' } : { status: (p + i) % 4 ? 'scored' : 'gold', score: (p + i) % 4 ? 6 + (p + i) % 4 : 10 }) };
    }
  });
  await patch(v);
});
// A full-size class for the last check: 14 more fictional boys, only in this run's own class.
const MORE = ['Aharon', 'Boruch', 'Dovid', 'Efraim', 'Gershon', 'Hershel', 'Levi', 'Menachem', 'Nosson', 'Pinchas', 'Shmuel', 'Tzvi', 'Yehoshua', 'Zalman'].map((n, i) => ({ id: `zzwdi_${CLASS.replace(/[^A-Za-z0-9]/g, '').slice(-24)}_${i}`, name: 'Fictional ' + n }));
test.afterAll(async () => {
  const v: Record<string, null> = {};
  for (const b of MORE) for (const k of [`b3Games/students/${b.id}`, `${WS}/members/${b.id}`, `posukPractice/submissions/${b.id}`]) v[k] = null;
  for (const b of boys) for (const k of ['submissions', 'reviews', 'attempts', 'students']) v[`posukPractice/${k}/${b.id}`] = null;
  if (TOKEN && boys.length) await patch(v);
});

// Preview addresses are not on every staging server's list: pass the calls on to the same real server from the main staging address.
async function relay(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/cloudfunctions\.net|\.run\.app/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    try { const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } }); await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } }); }
    catch { await route.abort().catch(() => undefined); }
  });
  // "This parsha" must not depend on the week the test runs in.
  await page.route(/hebcal\.com\/hebcal/, route => {
    const d = new Date(Date.now() + DAY), date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, json: { items: [{ category: 'parashat', date, title: 'Parashat Vayigash', hebrew: 'פרשת ויגש' }] } });
  });
}
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const noPageScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.body.scrollHeight <= innerHeight + 1);
const grid = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.wdi-t tbody tr')].map(tr => ({
  name: tr.querySelector('.wdi-n')!.textContent, missing: tr.querySelector('td.wdi-m')!.textContent, red: tr.querySelectorAll('td.wdi-x').length,
})));
const box = (page: Page) => page.evaluate(() => { const b = document.querySelector('.wdi-grid')!; return { x: b.scrollWidth - b.clientWidth, y: b.scrollHeight - b.clientHeight }; });

test('a boy sends a pasuk; the teacher sees who did what, who is missing, and hears it', async ({ browser }) => {
  // ---- The boy ----
  const sp = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  const tp = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  const problems: string[] = [];
  tp.on('pageerror', e => problems.push(String(e).slice(0, 300)));
  await relay(tp); await relay(sp);
  await signInAdult(tp, teacher!, SITE);
  await tp.goto(`${SITE}/record_pesukim/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(tp.locator('#whoTabBtn')).toBeVisible({ timeout: 90000 });
  await tp.evaluate(cls => (window as any).B3SiteSettings.manageClassAccessAction(cls, 'submissionOpenChange', { op: 'open', rule: 'p:Vayigash_44' }), CLASS);

  await sp.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await sp.locator('#studentNameInput').fill(boys[0].name);
  await sp.locator('#classPinInput').fill(boys[0].passcode);
  await sp.locator('#studentSignInBtn').click();
  await expect(sp.locator('#studentBar')).toBeVisible({ timeout: 60000 });
  await sp.goto(`${SITE}/record_pesukim/student.html?sefer=Bereishis&perek=44&posuk=${REAL}`, { waitUntil: 'domcontentloaded' });
  const rec = sp.locator('#combinedRecordBtn');
  await expect(rec).toBeEnabled({ timeout: 90000 });
  await rec.click();
  await expect(rec).toHaveText('⏹️', { timeout: 15000 });
  await sp.waitForTimeout(4000);
  await rec.click();
  await expect(sp.locator('#combinedStatus')).toContainText(/Recorded and saved/, { timeout: 60000 });
  sp.on('dialog', d => d.accept().catch(() => undefined));
  const sent = sp.waitForResponse(r => r.request().method() === 'POST' && /posuk-submit/.test(r.request().postData() || ''), { timeout: 60000 });
  await sp.locator('#combinedSubmitBtn').click();
  expect((await (await sent).json()).ok, 'his recording was sent').toBe(true);
  await shot(sp, '00-boy-sent-his-recording');

  // ---- The teacher: first tab, this parsha ----
  await expect(tp.locator('.tab-bar .tab-btn').first()).toContainText('Who did it?');
  await tp.locator('#whoTabBtn').click();
  await expect(tp.locator('.wdi-t')).toBeVisible({ timeout: 60000 });
  await expect(tp.locator('[data-mode=parsha]')).toContainText('This parsha · Vayigash');
  await expect(tp.locator('.wdi-t thead .wdi-groups')).toContainText('Perek 44');
  expect((await grid(tp)).map(r => [r.name, r.missing === '✓' ? 0 : Number(r.missing!.replace('Missing ', ''))])).toEqual(EXPECTED);
  const wide = await box(tp);
  expect(wide.x, 'a whole parsha scrolls sideways').toBeGreaterThan(0);
  expect(wide.y, 'and never down').toBeLessThanOrEqual(0);
  await shot(tp, '01-this-parsha');
  const nameLeft = () => tp.locator('.wdi-t tbody .wdi-n').first().evaluate(e => Math.round(e.getBoundingClientRect().left));
  const before = await nameLeft();
  await tp.locator('.wdi-grid').evaluate(e => { e.scrollLeft = 700; });
  await tp.waitForTimeout(200);
  expect(await nameLeft(), 'the names stay put').toBe(before);
  await shot(tp, '02-this-parsha-scrolled-names-fixed');

  // ---- One perek fits on one screen ----
  await tp.locator('[data-perek]').selectOption('44');
  await expect(tp.locator('.wdi-modes label')).toHaveClass(/on/);
  await expect(tp.locator('.wdi-t thead .wdi-groups')).toHaveCount(0);
  const rows = await grid(tp);
  expect(rows.map(r => [r.name, r.red])).toEqual(EXPECTED);
  const fit = await box(tp);
  expect(fit.x, 'a perek needs no sideways scrolling').toBeLessThanOrEqual(0);
  expect(fit.y).toBeLessThanOrEqual(0);
  expect(await tp.locator('[data-boyname]').evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent)), 'names are shown in full').toEqual([]);
  expect(await noPageScroll(tp)).toBe(true);
  const cell = (boy: number, p: number) => tp.locator(`[data-sid="${boys[boy].id}"][data-play="Vayigash_44_${p}"]`);
  await expect(cell(0, REAL)).toContainText('⏳');
  await expect(cell(1, 19)).toContainText('✓'); await expect(cell(1, 19).locator('small')).toHaveText(/^\d+$/);
  await expect(tp.locator('td.wdi-x')).toHaveCount(17);
  expect(await tp.locator('td.wdi-x').evaluateAll(els => els.every(e => /^rgb\(254, 202, 202\)$/.test(getComputedStyle(e).backgroundColor)))).toBe(true);
  await expect(tp.locator('.wdi-t thead th.due')).toHaveCount(9);
  await shot(tp, '03-one-perek-fits');

  // ---- Tap a boy: his list ----
  await tp.locator(`[data-boyname="${boys[5].id}"]`).click();
  await expect(tp.locator('.wdi-foot')).toContainText('Fictional Fishel');
  await expect(tp.locator('.wdi-foot .wdi-chip')).toHaveText(['44:20', '44:22', '44:26']);
  await shot(tp, '04-tap-a-boy-his-missing-list');
  await tp.locator('[data-close]').click();

  // ---- Tap a square: it plays; again: it stops; leaving the tab: silent ----
  await cell(0, REAL).click();
  await expect(tp.locator('.wdi-say')).toContainText('Playing', { timeout: 30000 });
  await expect(cell(0, REAL)).toHaveClass(/playing/);
  const audio = tp.locator('#mainContent audio');
  await expect.poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime), { timeout: 10000 }).toBeGreaterThan(0);
  await shot(tp, '05-tap-a-square-it-plays');
  await cell(0, REAL).click();
  await expect(audio).toHaveCount(0);
  await cell(0, REAL).click();
  await expect(tp.locator('.wdi-say')).toContainText('Playing', { timeout: 30000 });
  const held = await audio.elementHandle();
  await tp.locator('#overviewTabBtn').click();
  expect(await held!.evaluate((a: any) => a.paused), 'silent after he left the tab').toBe(true);

  // ---- The same rule on the other tabs ----
  await expect(tp.locator('#crTbody tr.cr-row')).toHaveCount(8, { timeout: 60000 });
  await expect(tp.locator('#crNeedTitle')).toContainText('Needs Attention (3) · Perek 44');
  await expect(tp.locator('#crTbody tr.cr-row .cr-pill')).toHaveText(['Missing 9', 'Missing 5', 'Missing 3', ...Array(5).fill('✓ Up to date')]);
  await expect(tp.locator('#crTbody tr.cr-row').filter({ hasText: 'Fictional Ben' }), '30 days ago is not behind').toContainText('Up to date');
  await expect(tp.locator('.cr')).not.toContainText(/Overdue|\d+ days/);
  expect(await noPageScroll(tp)).toBe(true);
  await shot(tp, '06-class-report-same-rule');
  await tp.locator('#crMoreBtn').click();
  await expect(tp.locator('#crMoreBody')).toContainText('Missing pesukim', { timeout: 60000 });
  await shot(tp, '07-class-report-more');
  await tp.locator('#rosterTabBtn').click();
  await expect(tp.locator('.roster-row').filter({ hasText: 'Fictional Gavriel' })).toContainText('Missing 5', { timeout: 60000 });
  await shot(tp, '08-roster-same-rule');

  // ---- Custom range, the longest perek, every window size ----
  await tp.locator('#whoTabBtn').click();
  await expect(tp.locator('.wdi-t')).toBeVisible({ timeout: 60000 });
  await tp.locator('[data-mode=custom]').click();
  await tp.locator('[data-c=fv]').selectOption('20');
  await expect(tp.locator('.wdi-t .wdi-nums th')).toHaveCount(15 + 2);
  await tp.locator('[data-c=tv]').selectOption('24');
  await expect(tp.locator('.wdi-t .wdi-nums th')).toHaveCount(5 + 2);
  expect((await grid(tp)).slice(0, 3).map(r => r.missing)).toEqual(['Missing 5', 'Missing 3', 'Missing 2']);
  await shot(tp, '09-custom-range');
  expect(await overlapsAtEverySize(tp), 'custom range').toEqual([]);
  await tp.setViewportSize({ width: 1366, height: 768 });
  await tp.locator('[data-perek]').selectOption('24');
  await expect(tp.locator('.wdi-t .wdi-nums th')).toHaveCount(67 + 2, { timeout: 30000 });
  await tp.waitForTimeout(300);
  expect((await box(tp)).x, 'even the longest perek (67 pesukim) fits').toBeLessThanOrEqual(0);
  await shot(tp, '10-longest-perek-67-pesukim-fits');
  expect(await overlapsAtEverySize(tp), 'longest perek').toEqual([]);
  await tp.locator('[data-mode=parsha]').click();
  await expect(tp.locator('.wdi-t thead .wdi-groups')).toBeVisible();
  expect(await overlapsAtEverySize(tp), 'this parsha').toEqual([]);
  await tp.setViewportSize({ width: 1366, height: 768 });

  // ---- A full-size class (22 boys): one perek still fits on one screen ----
  const v: Record<string, unknown> = {};
  MORE.forEach((b, i) => {
    v[`b3Games/students/${b.id}/profile`] = { id: b.id, name: b.name, active: true, classId: CLASS };
    v[`${WS}/members/${b.id}`] = { active: true, name: b.name, studentId: b.id };
    for (let p = 1; p <= 34 - i; p++) v[`posukPractice/submissions/${b.id}/zzwdi_${p}`] = { id: 'zzwdi_' + p, studentId: b.id, classId: CLASS, selectionKey: `x_44_${p}`, posukKeys: [`${p < 18 ? 'Mikeitz' : 'Vayigash'}_44_${p}`],
      sefer: 'Bereishis', perek: 44, startPosuk: p, endPosuk: p, submittedAt: now - p * 1000, ...(p > 28 ? { status: 'pending' } : { status: 'gold', score: 10 - (p + i) % 4 }) };
  });
  await patch(v);
  await tp.reload({ waitUntil: 'domcontentloaded' });
  await tp.addStyleTag({ content: '.b3-staging-notice{display:none!important}' });   // only on staging, never on the real site
  await expect(tp.locator('#gradeTabBtn')).toHaveClass(/active/, { timeout: 90000 });   // recordings wait, so the page opens on Marking by itself first
  await expect(tp.locator('#gradeWaiting')).toBeVisible({ timeout: 60000 });
  await tp.locator('#whoTabBtn').click();
  await expect(tp.locator('.wdi-t tbody tr')).toHaveCount(22, { timeout: 90000 });
  await tp.locator('[data-perek]').selectOption('44');
  await expect(tp.locator('.wdi-t .wdi-nums th')).toHaveCount(34 + 2);
  await tp.waitForTimeout(400);
  await shot(tp, '11-full-class-22-boys-one-perek');
  const full = await box(tp);
  expect(full.x, '22 boys: no sideways scrolling').toBeLessThanOrEqual(0);
  expect(full.y, '22 boys: no scrolling down').toBeLessThanOrEqual(0);
  expect(await tp.locator('td.wdi-m, .wdi-t td button').evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth + 1).length), 'nothing is cut off').toBe(0);
  expect(await noPageScroll(tp)).toBe(true);
  expect(await overlapsAtEverySize(tp), '22 boys').toEqual([]);
  expect(problems, 'no script errors').toEqual([]);
});
