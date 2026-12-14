import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// The owner's REAL workbook (Chayei Sarah, 4.3 MB, 79 page pictures, Teacher Labs helper), which the B3 ET boys saw nothing of on
// 2026-12-14. It is NOT in the repo: it sits only in the fictional staging teacher's My files (id iaChayeiSarahReal, put there by hand
// for this test). The teacher opens it from My files, as in class, in both modes; the spec records what each boy's frame shows and
// every error on the three pages. Skips itself when the file is not in My files.
//   FTT_IAREAL_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app   (GitHub Actions sets this and FTT_IAREAL_CLASS)
const SITE = String(process.env.FTT_IAREAL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_IAREAL_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_IAREAL_SHOTS || path.join('staging-results', 'real-workbook-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const CLASS = String(process.env.FTT_IAREAL_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use the temporary class only.');
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = (credentials?.studentAccounts || []).filter((s: any) => s.classId === 'TEST-ALEF' && /^Test Student A[12]$/.test(s.name))
  .sort((x: any, y: any) => x.name.localeCompare(y.name)).map((s: any) => ({ name: s.name as string, passcode: s.passcode as string }));
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'Needs FTT_IAREAL_PREVIEW, FTT_IAREAL_CLASS (temporary class) and the staging credentials.');
test.setTimeout(900000);
test.use({ actionTimeout: 60000, viewport: { width: 1366, height: 768 } });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

const FILE = { id: 'iaChayeiSarahReal', name: 'Chayei Sarah Interactive SOLS' };

const boyScreen = (p: Page) => p.evaluate(() => {
  const v = document.getElementById('cpIaView') as HTMLElement | null;
  const frame = v?.querySelector('iframe') as HTMLIFrameElement | null;
  let text = ''; try { text = (frame?.contentDocument?.body?.innerText || '').slice(0, 80); } catch { text = '(own copy: locked frame)'; }
  return { view: !!v, banner: (v?.querySelector('.cpia-banner') as HTMLElement | null)?.textContent || '', frame: !!frame,
    waiting: (v?.querySelector('.cpia-stage > div') as HTMLElement | null)?.style.display !== 'none' ? (v?.querySelector('.cpia-stage > div') as HTMLElement | null)?.textContent || '' : '', text };
});

// The workbook's own status line and current page picture, read inside whatever frame holds it (sandboxed frames included).
async function workbookState(p: Page) {
  for (const f of p.frames()) {
    const r = await f.evaluate(() => {
      const st = document.getElementById('state'), img = document.getElementById('sheet') as HTMLImageElement | null;
      return st || img ? { state: st?.textContent || '', page: document.getElementById('pageNum')?.textContent || '', img: !!img, imgLoaded: !!img && img.complete && img.naturalWidth > 0, imgSrcLen: img?.getAttribute('src')?.length || 0 } : null;
    }).catch(() => null);
    if (r) return { frame: f.url().slice(0, 40), ...r };
  }
  return null;
}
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
const errors: string[] = [];
const watchErrors = (p: Page, who: string) => {
  p.on('pageerror', e => errors.push(who + ' pageerror: ' + String(e.message).slice(0, 200)));
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(who + ' ' + m.type() + ': ' + m.text().slice(0, 200)); });
};

test('the real Chayei Sarah workbook from My files: do the boys get it, in both modes?', async ({ browser }) => {
  const mk = async () => { const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c); return c.newPage(); };
  const t = await mk();
  await relayStorageDownloads(t); watchErrors(t, 'teacher');
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 180000 }).toBe(true);

  const signIn = async (p: Page, boy: { name: string; passcode: string }) => {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    const bar = p.locator('#studentBar:not(.hidden)');
    if (!(await bar.isVisible().catch(() => false))) {
      await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
      await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
      const pick = p.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
      await pick.or(bar).first().waitFor({ timeout: 60000 });
      if (await pick.isVisible()) await pick.click();
    }
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  };
  const a = await mk(), b = await mk(); watchErrors(a, 'boyA'); watchErrors(b, 'boyB');
  await signIn(a, boys[0]); await signIn(b, boys[1]);
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 300000 }).toBeGreaterThanOrEqual(2);

  const results: Record<string, unknown> = {};
  for (const mode of ['watch', 'own'] as const) {
    // Open it from My files, as the teacher did in class.
    const opening = t.evaluate(f => (window as any).ClassPointerInteractive.openSaved(f).then((ok: unknown) => String(ok), (e: Error) => 'error: ' + e.message), FILE);
    const d = t.locator('#cpiaChoose'); await expect(d).toBeVisible({ timeout: 30000 });
    await d.locator(`[data-mode="${mode}"]`).click();
    console.log(mode + ' openSaved:', await opening);
    await expect(t.locator('#cpInteractive')).toBeVisible({ timeout: 60000 });
    const started = Date.now();
    // Wait up to 90 s for each boy's copy; record what is there either way.
    const got = async (p: Page) => { const s = await boyScreen(p); return s.view && s.frame && !s.waiting; };
    await expect.poll(async () => (await got(a)) && (await got(b)), { timeout: 90000 }).toBe(true).catch(() => undefined);
    const sa = await boyScreen(a), sb = await boyScreen(b);
    const wt = await workbookState(t), wa = await workbookState(a), wb = await workbookState(b);
    const bar = (await t.locator('.cpia-bar').innerText().catch(() => '')).replace(/\s+/g, ' ');
    results[mode] = { seconds: Math.round((Date.now() - started) / 1000), teacherBar: bar, teacherWorkbook: wt, boyA: sa, boyAWorkbook: wa, boyB: sb, boyBWorkbook: wb };
    console.log(mode + ':', JSON.stringify(results[mode]));
    await shot(t, mode + '-teacher'); await shot(a, mode + '-boyA'); await shot(b, mode + '-boyB');
    expect.soft(!!wa?.imgLoaded, mode + ': boy A sees the workbook page').toBe(true);
    expect.soft(!!wb?.imgLoaded, mode + ': boy B sees the workbook page').toBe(true);
    await t.locator('.cpia-bar .cpia-stop').click();
    await expect(t.locator('#cpInteractive')).toBeHidden({ timeout: 30000 });
    await t.waitForTimeout(3000);
  }
  console.log('Errors:', JSON.stringify(errors.slice(0, 40)));
  fs.writeFileSync(path.join(SHOTS, 'findings.json'), JSON.stringify({ results, errors }, null, 2));
});
