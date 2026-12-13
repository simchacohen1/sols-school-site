import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { loadCredentials, signInAdult } from './staging-common';

// Rashi Letters "Redo": the teacher marks the letters AND asks for a redo. Staging preview channel, fictional accounts,
// your OWN temporary test class (see posuk-redo.spec.ts for how to create and delete it).
//   FTT_REDO_SITE=<preview url> FTT_REDO_CLASS=TEST-POSUK-REDO FTT_STAGING_CREDENTIALS_FILE=<file> [FTT_SHOT_DIR=<dir>] \
//     playwright test -c playwright.staging.config.ts rashi-redo --workers=1
const SITE = (process.env.FTT_REDO_SITE || '').replace(/\/$/, '');
// On GitHub Actions run with students=5: a fresh boy in his own temporary class (FTT_REDO_BOYS), so no leftovers of earlier
// runs and no other session's lesson can get in the way. Without it, the fixed boy Test Student A2 in FTT_REDO_CLASS.
const CI_BOYS = process.env.FTT_REDO_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_REDO_BOYS, 'utf8')) : null;
const CLASS = (CI_BOYS && CI_BOYS.classId) || process.env.FTT_REDO_CLASS || '';
const SHOTS = process.env.FTT_SHOT_DIR || '';
const credentials = loadCredentials();
test.skip(!SITE || !CLASS || !credentials, 'NOT VERIFIED: FTT_REDO_SITE, FTT_REDO_CLASS and credentials are required');
test.use({ viewport: { width: 1100, height: 900 } });

const STAGING_FN = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net';
async function relayFunctions(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/cloudfunctions\.net|\.run\.app/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
}
async function signInStudent(page: Page, st: { name: string; passcode: string }) {
  await relayFunctions(page);
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(st.name);
  await page.locator('#classPinInput').fill(st.passcode);
  await page.locator('#studentSignInBtn').click();
  try { await page.getByRole('button', { name: new RegExp(CLASS.replace(/^TEST-/, ''), 'i') }).click({ timeout: 15000 }); } catch (_e) { /* single-class */ }
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
async function shot(page: Page, name: string) {
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); }
}
// The student's own sign-in sends one (fake, small) recording exactly like the Rashi page does.
const sendReading = (page: Page) => page.evaluate(async fn => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const bytes = new Uint8Array(4000).map((_v, i) => (i * 7) % 251);
  const r = await fetch(fn + '/studentRewardsAutoAward?rashi=submit&section=zayin&durationMs=3000&words=' + encodeURIComponent('שלום|אבא'), {
    method: 'POST', headers: { 'Content-Type': 'audio/webm', Authorization: 'Bearer ' + token }, body: bytes });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}, STAGING_FN);
const studentStatus = (page: Page) => page.evaluate(async fn => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch(fn + '/studentRewardsAutoAward', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ action: 'rashi-student-status' }) });
  return r.json();
}, STAGING_FN);

const student = (): { id: string; name: string; passcode: string } => CI_BOYS ? CI_BOYS.boys[0]
  : { id: 'test_student_alef2', ...credentials!.studentAccounts.find(s => s.name === 'Test Student A2')! };
const teacher = () => credentials!.adultAccounts.find(a => a.email === 'teacher.alef@funtorahtools-staging.test')!;

test('Rashi: teacher marks letters AND asks for a redo: opens for sending (even closed), badge, message, resend clears it', async ({ browser }) => {
  test.setTimeout(300000);
  // Leftovers of earlier runs sit under the fixed boy (not the class) and make the send answer "already submitted": the owner
  // tries to clear them first (a fresh CI boy has none). The hardened rules may refuse that write; then carry on.
  if (!CI_BOYS) {
    const ownerAcct = credentials!.adultAccounts.find(a => a.role === 'owner')!;
    const octx = await browser.newContext(); const op = await octx.newPage();
    await signInAdult(op, ownerAcct, SITE);
    await op.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
    const cleared = await op.evaluate(async id => { const db = (window as any).firebase.database(); try { for (const p of ['recordings', 'recordingHistory', 'dailySubmissions']) await db.ref('rashiLetters/' + p + '/' + id).remove(); return 'ok'; } catch (e: any) { return String(e && e.message || e); } }, student().id);
    console.log('LEFTOVER CLEANUP', cleared);
    await octx.close();
  }
  const tctx = await browser.newContext(); const tp = await tctx.newPage();
  tp.on('pageerror', e => console.log('TEACHER PAGEERROR', e.message));
  await relayFunctions(tp);
  await signInAdult(tp, teacher(), SITE);
  await tp.goto(SITE + '/rashi-letters/teacher.html?class=' + CLASS + '&tab=recordings', { waitUntil: 'domcontentloaded' });
  await expect(tp.locator('#approveLegacyAllBtn')).toBeAttached({ timeout: 60000 });
  await tp.waitForFunction(() => !!((window as any).firebase && (window as any).firebase.auth().currentUser), null, { timeout: 60000 });
  await tp.waitForTimeout(3000);
  const rule = (op: string) => tp.evaluate(async ({ op, cls }) => { try { await (window as any).B3SiteSettings.manageClassAccessAction(cls, 'submissionOpenChange', { op, rule: 'r:zayin' }); return true; } catch (e) { console.log('RULEERR', String(e && e.message || e)); return String(e && e.message || e); } }, { op, cls: CLASS });
  const ro = await rule('open'); console.log('RULEOPEN', ro); expect(ro).toBe(true);

  const sctx = await browser.newContext(); const sp = await sctx.newPage();
  await signInStudent(sp, student());
  const first = await sendReading(sp);
  expect(first.status).toBe(200); expect(first.body.ok).toBe(true); expect(first.body.pointsCharged).toBe(2);
  await sp.waitForTimeout(4000);

  await tp.reload({ waitUntil: 'domcontentloaded' });
  // "To mark" lists the boys who are waiting and opens one recording at a time: open A2's.
  const item = tp.locator('#recQueue .rq-item').filter({ hasText: student().name }).first();
  await expect(item).toBeVisible({ timeout: 60000 });
  await item.click();
  const card = tp.locator('.rcard').filter({ hasText: student().name }).first();
  await expect(card).toBeVisible({ timeout: 60000 });
  await card.locator('[data-l]').first().click();                     // one letter not read right
  await card.locator('[data-redo]').click();
  await card.locator('[data-field="redoNote"]').fill('Read it slower, please');
  await expect(card.locator('[data-field="msg"]')).toContainText(/Redo requested/, { timeout: 40000 });
  await expect(card.locator('[data-field="status"]')).toContainText('Redo requested');
  await shot(tp, 'rashi-1-teacher-marked-and-redo-requested');

  // The page fits on one screen (AGENTS.md "No long lists"): every tab at 1366x768 with the real teacher bar, no page
  // scrolling, the letter scores without side-scrolling, one Teacher/Student switch and no old lock checkbox.
  await tp.setViewportSize({ width: 1366, height: 768 });
  await tp.waitForTimeout(800);
  const pageScroll = () => tp.evaluate(() => (document.scrollingElement || document.documentElement).scrollHeight - innerHeight);
  await expect(tp.locator('#viewSwitch a')).toHaveCount(1);
  await expect(tp.locator('#lockToggle')).toHaveCount(0);
  await expect(tp.locator('#b3ToolVersions')).toBeHidden();   // the site-wide "Teacher version / Student version" row is not a second switch
  for (const [tab, name] of [['#rtTabMark', 'rashi-1b-tab-to-mark-1366x768'], ['#rtTabBoys', 'rashi-1c-tab-boys-1366x768'], ['#rtTabLetters', 'rashi-1d-tab-letter-scores-1366x768']]) {
    await tp.locator(tab).click();
    await expect(tp.locator(tab)).toHaveAttribute('aria-selected', 'true');
    await tp.waitForTimeout(1500);
    expect(await pageScroll(), 'page scroll on ' + tab).toBeLessThanOrEqual(1);
    if (tab === '#rtTabLetters') expect(await tp.locator('#letterHolder').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await tp.screenshot({ path: path.join(SHOTS, name + '.png') }); }
  }
  await tp.locator('#rtTabMark').click();

  // the boy: redo reported by the server, open for sending even though the teacher closes it
  expect(await rule('close')).toBe(true);
  const st = await studentStatus(sp);
  expect(st.sections.zayin.redo).toBe(true); expect(st.sections.zayin.redoNote).toBe('Read it slower, please');
  expect(st.sections.zayin.canRerecord).toBe(true); expect(st.open.zayin).toBe(true);
  await sp.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  const tile = sp.locator('a.game-card[data-game-id="rashi-letters"]').first();
  await expect(tile).toBeVisible({ timeout: 60000 });
  await expect(tile.locator('.b3-grade-badge')).toHaveText('redo', { timeout: 40000 });
  await shot(sp, 'rashi-2-boy-home-red-redo-badge-on-rashi-tile');
  const thread = await tp.evaluate(async ({ fn, cls, sid }) => {
    const token = await (window as any).firebase.auth().currentUser.getIdToken();
    const r = await fetch(fn + '/homeworkPortal', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ action: 'dmThread', classId: cls, studentId: sid }) });
    return r.json();
  }, { fn: STAGING_FN, cls: CLASS, sid: student().id });
  expect(JSON.stringify(thread.messages || [])).toContain('Please record');

  const again = await sendReading(sp);
  expect(again.status).toBe(200); expect(again.body.ok).toBe(true); expect(again.body.attempt).toBe(2);
  const after = await studentStatus(sp);
  expect(after.sections.zayin.redo).toBe(false);
  expect(after.sections.zayin.status).toBe('pending');
  await tctx.close(); await sctx.close();
});
