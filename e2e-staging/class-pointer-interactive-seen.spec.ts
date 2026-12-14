import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// "Who really sees it" (2026-12-14), with the owner's REAL Chayei Sarah workbook (4.3 MB, in the fictional staging teacher's My files
// only, id iaChayeiSarahReal; never in the repo), a teacher and two FRESH test boys, in both modes:
//   1. both boys' pages report it is on screen: the bar shows "✓ 2 / 2 see it";
//   2. something covers boy B's screen: "⚠ 1 / 2", and the line under the bar names him with "something on his screen covers it";
//   3. boy A goes to another tab: named with "he is on another tab or window";
//   4. boy B's copy is lost and his page does not ask for it again: "no answer from his page"; ↻ Send again brings it back;
//   5. what each page sends to the live log (codes and counts, never a name).
// Run on GitHub (Staging browser tests, students=5): FTT_IASEEN_PREVIEW / _BOYS / _CLASS / _SHOTS are filled in by the run.
const SITE = String(process.env.FTT_IASEEN_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_IASEEN_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_IASEEN_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_IASEEN_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_IASEEN_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_IASEEN_SHOTS || path.join('staging-results', 'interactive-seen-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !teacher || boys.length < 2 || !CLASS, 'Needs the preview, the staging credentials and 2 fresh boys in a temporary class (students=5).');
test.setTimeout(900000);
test.use({ actionTimeout: 60000, viewport: { width: 1366, height: 768 } });

const FILE = { id: 'iaChayeiSarahReal', name: 'Chayei Sarah Interactive SOLS' };
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

// My files downloads on a preview address: the staging bucket allows only the main staging address (not a preview channel).
async function relayStorageDownloads(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/firebasestorage\.googleapis\.com\/v0\/b\/fun-torah-tools-staging[^/]*\/o\/[^?]+\?alt=media/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization', 'access-control-allow-methods': 'GET, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
}
// Every live-log record a page sends (the body, recorded when it is sent: on staging the server may refuse it, because staging
// functions are deployed separately and do not have iaLog until the owner deploys them; the answer is kept when there is one).
const logs: { who: string; body: any; status: number }[] = [];
function watchLog(p: Page, who: string) {
  p.on('request', req => {
    if (!/classPointerShareAuth/.test(req.url()) || req.method() !== 'POST') return;
    let body: any = null; try { body = JSON.parse(req.postData() || 'null'); } catch { body = null; }
    if (body?.action !== 'iaLog') return;
    const row = { who, body, status: 0 }; logs.push(row);
    req.response().then(r => { row.status = r?.status() || 0; }, () => undefined);
  });
}
const pill = (t: Page) => t.locator('#cpiaSee');
const note = (t: Page) => t.locator('#cpiaSeeNote');

// The bar and the names line fit: no page scrolling, nothing overlapping in the bar.
async function expectFits(t: Page) {
  const r = await t.evaluate(() => {
    const se = document.scrollingElement as HTMLElement;
    const els = Array.from(document.querySelectorAll('.cpia-bar > *, #cpiaSeeNote > *')).filter(e => (e as HTMLElement).offsetWidth > 0);
    const hits: string[] = [];
    for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
      const x = els[i].getBoundingClientRect(), y = els[j].getBoundingClientRect();
      if (x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1) hits.push((els[i].textContent || '') + ' / ' + (els[j].textContent || ''));
    }
    return { scroll: se.scrollHeight - innerHeight, hits };
  });
  expect.soft(r.scroll, 'no page scrolling').toBeLessThanOrEqual(2);
  expect.soft(r.hits, 'nothing in the bar or the names line overlaps').toEqual([]);
}

test('who really sees it: the real workbook, two fresh boys, both modes', async ({ browser }) => {
  const mk = async () => { const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c); const p = await c.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const t = await mk(); await relayStorageDownloads(t); watchLog(t, 'teacher');
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 180000 }).toBe(true);
  // A test class starts with Class Pointer closed for the boys: the new "open it?" dialog may ask; open it.
  const openCheck = t.locator('#cpOpenCheckOpen');
  if (await openCheck.isVisible({ timeout: 8000 }).catch(() => false)) await openCheck.click();

  const signIn = async (p: Page, boy: { name: string; passcode: string }, where: string) => {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
    await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
    await expect(p.locator('#studentBar:not(.hidden)')).toBeVisible({ timeout: 60000 });
    if (where !== '/') await p.goto(SITE + where, { waitUntil: 'domcontentloaded' });
  };
  const a = await mk(), b = await mk(); watchLog(a, 'boyA'); watchLog(b, 'boyB');
  await signIn(a, boys[0], '/'); await signIn(b, boys[1], '/class-pointer-prototype/student-view.html');
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 300000 }).toBeGreaterThanOrEqual(2);
  const nameB = boys[1].name, nameA = boys[0].name;
  const results: Record<string, unknown> = {};

  for (const mode of ['watch', 'own'] as const) {
    const opening = t.evaluate(f => (window as any).ClassPointerInteractive.openSaved(f).then((ok: unknown) => String(ok), (e: Error) => 'error: ' + e.message), FILE);
    const d = t.locator('#cpiaChoose'); await expect(d).toBeVisible({ timeout: 30000 });
    await d.locator(`[data-mode="${mode}"]`).click();
    expect(await opening, mode + ': opened from My files').toBe('true');
    const check = t.locator('#cpOpenCheckOpen');
    if (await check.isVisible({ timeout: 3000 }).catch(() => false)) await check.click();
    const started = Date.now();

    // 1. Both boys really see it.
    await expect(pill(t), mode + ': both boys see it').toHaveText('✓ 2/2 see it', { timeout: 90000 });
    const allSeconds = Math.round((Date.now() - started) / 1000);
    await expect(note(t)).toBeHidden();
    await expectFits(t);
    await shot(t, mode + '-teacher-2-of-2-see-it'); await shot(a, mode + '-boyA-sees-it'); await shot(b, mode + '-boyB-sees-it');

    // 1b. The bottom bar's Share place belongs to the Interactive, like a whiteboard: shared, Stop sharing, Show to students.
    const state = t.locator('#cpiaShareState'), stopShare = t.locator('.fa-actions [data-action="quick-stop"]');
    await expect(state, mode + ': the bottom bar says it is shared').toContainText('📡 Shared with the boys', { timeout: 20000 });
    await expect(state, mode + ': the bottom bar says 2/2 see it').toContainText('📡 Shared with the boys · ✓ 2/2 see it', { timeout: 5000 });
    await expect(stopShare).toBeVisible(); await expect(stopShare).toContainText('Stop sharing');
    await expect(t.locator('.fa-actions [data-action="quick-send"]')).toContainText('Send to students');
    await expect(t.locator('.cp-joined'), mode + ': the top bar does not say nothing is shown').not.toContainText('nothing shown');
    await shot(t, mode + '-teacher-bottom-bar-shared-2-of-2');
    await stopShare.click();
    await expect(state, mode + ': Stop sharing').toContainText('🔒 Only you see it', { timeout: 20000 });
    await expect(pill(t)).toHaveText('🔒 Only you see it');
    await expect(t.locator('.cp-joined'), mode + ': stopped sharing: the top bar says nothing is shown').toContainText('nothing shown', { timeout: 10000 });
    await expect(t.locator('#cpInteractive')).toBeVisible();
    for (const [who, p] of [['A', a], ['B', b]] as const)
      await expect.poll(() => p.evaluate(() => (window as any).ClassPointerInteractiveView?.seen?.() || ''), { timeout: 30000, message: mode + ': boy ' + who + ' no longer sees it' }).toBe('');
    await shot(t, mode + '-teacher-stopped-only-you-see-it'); await shot(b, mode + '-boyB-after-stop-sharing');
    await expect(stopShare).toContainText('Show to students');
    await stopShare.click();
    await expect(pill(t), mode + ': Show to students brings it back to both').toHaveText('✓ 2/2 see it', { timeout: 90000 });
    await expect(state, mode + ': the bottom bar reaches 2/2 too (not stuck at 0/2)').toContainText('📡 Shared with the boys · ✓ 2/2 see it', { timeout: 5000 });
    await shot(t, mode + '-teacher-shown-again-2-of-2'); await shot(a, mode + '-boyA-shown-again');

    // 2. Something covers boy B's screen (like a lock screen on top).
    await b.evaluate(() => { const c = document.createElement('div'); c.id = 'testCover'; c.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#333'; document.body.append(c); });
    await expect(pill(t)).toHaveText('⚠ 1/2 see it', { timeout: 20000 });
    await expect(note(t)).toContainText(nameB + ' (something on his screen covers it)', { timeout: 10000 });
    await expect(t.locator('#cpiaAgain')).toBeVisible();
    await expectFits(t);
    await shot(t, mode + '-teacher-boyB-covered-named');
    await b.evaluate(() => document.getElementById('testCover')?.remove());
    await expect(pill(t)).toHaveText('✓ 2/2 see it', { timeout: 20000 });

    // 3. Boy A switches to another tab.
    await a.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    await expect(note(t)).toContainText(nameA + ' (he is on another tab or window)', { timeout: 20000 });
    await shot(t, mode + '-teacher-boyA-other-tab-named');
    await a.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
    await expect(pill(t)).toHaveText('✓ 2/2 see it', { timeout: 20000 });

    // 4. Boy B's copy is lost (closed) and his page cannot ask for it again: only Send again can fix it.
    await b.evaluate(() => {
      const w = window as any, br = w.ClassPointerBridge, real = br.sendTeacher;
      w.__realSend = real; br.sendTeacher = (m: any) => (m && m.type === 'ia-resync') ? false : real(m);
      w.ClassPointerInteractiveView.reset();
    });
    await expect(note(t)).toContainText(nameB + ' (no answer from his page)', { timeout: 40000 });
    await expect(pill(t)).toHaveText('⚠ 1/2 see it');
    await shot(t, mode + '-teacher-boyB-no-answer-Send-again');
    await shot(b, mode + '-boyB-copy-lost');
    await t.locator('#cpiaAgain').click();
    await expect(pill(t), mode + ': Send again brings it back').toHaveText('✓ 2/2 see it', { timeout: 90000 });
    await shot(t, mode + '-teacher-after-Send-again-2-of-2'); await shot(b, mode + '-boyB-after-Send-again');
    await b.evaluate(() => { const w = window as any; w.ClassPointerBridge.sendTeacher = w.__realSend; });

    // 5. Self-heal: his copy closes and his page asks for it again by itself.
    await b.evaluate(() => (window as any).ClassPointerInteractiveView.reset());
    await expect(pill(t), mode + ': a lost copy comes back by itself').toHaveText('✓ 2/2 see it', { timeout: 60000 });
    const healSeconds = Math.round((Date.now() - started) / 1000);

    results[mode] = { allSeeSeconds: allSeconds, healDoneAt: healSeconds, bar: (await t.locator('.cpia-bar').innerText()).replace(/\s+/g, ' '), seeing: await t.evaluate(() => (window as any).ClassPointerInteractive.seeing()) };
    console.log(mode + ':', JSON.stringify(results[mode]));
    await t.locator('.cpia-bar .cpia-stop').click();
    await expect(t.locator('#cpInteractive')).toBeHidden({ timeout: 30000 });
    await t.waitForTimeout(3000);
  }

  // The live log: codes, counts, times and the class id only; never a boy's name or passcode.
  const text = JSON.stringify(logs);
  for (const boy of boys) { expect(text.includes(boy.name), 'no name in the log').toBe(false); expect(text.includes(boy.passcode), 'no passcode in the log').toBe(false); }
  expect(logs.some(l => l.who !== 'teacher' && l.body.why === 'shown'), 'boys log when it came up').toBe(true);
  console.log('Log records:', JSON.stringify(logs.map(l => ({ who: l.who, status: l.status, body: l.body }))));
  fs.writeFileSync(path.join(SHOTS, 'findings.json'), JSON.stringify({ results, logs }, null, 2));
});
