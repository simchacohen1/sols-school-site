import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { loadCredentials } from './staging-common';

// A WORKBOOK-SIZED Interactive (about 4 MB, mostly pictures inside the file, which do not compress), like the real B3 ET workbook
// the boys saw nothing of on 2026-12-14, in both modes. Earlier Interactive specs only used a tiny activity. For each mode it records
// what each boy has on his screen after a minute, with screenshots.
//   FTT_IABIG_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app   (GitHub Actions sets this and FTT_IABIG_CLASS)
const SITE = String(process.env.FTT_IABIG_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_IABIG_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_IABIG_SHOTS || path.join('staging-results', 'big-interactive-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const CLASS = String(process.env.FTT_IABIG_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use the temporary class only.');
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = (credentials?.studentAccounts || []).filter((s: any) => s.classId === 'TEST-ALEF' && /^Test Student A[12]$/.test(s.name))
  .sort((x: any, y: any) => x.name.localeCompare(y.name)).map((s: any) => ({ name: s.name as string, passcode: s.passcode as string }));
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'Needs FTT_IABIG_PREVIEW, FTT_IABIG_CLASS (temporary class) and the staging credentials.');
test.setTimeout(900000);
test.use({ actionTimeout: 60000, viewport: { width: 1366, height: 768 } });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

const STAMP = 'Big workbook ' + Date.now().toString(36);
const MB = 4;
const PICTURES = Array.from({ length: 6 }, (_, i) => `<img alt="page ${i + 1}" style="display:block;width:300px;height:30px;background:#ddd" src="data:image/png;base64,${randomBytes(Math.floor(MB * 1024 * 1024 * 0.74 / 6)).toString('base64')}">`).join('');
const ACTIVITY = `<!doctype html><html><head><title>${STAMP}</title></head><body style="font:28px system-ui;margin:30px">
<h1>Workbook page 1: which letter is Beis?</h1><button>Alef</button><button>Beis</button>${PICTURES}</body></html>`;

const boyScreen = (p: Page) => p.evaluate(() => {
  const v = document.getElementById('cpIaView') as HTMLElement | null;
  const frame = v?.querySelector('iframe') as HTMLIFrameElement | null;
  let text = ''; try { text = (frame?.contentDocument?.body?.innerText || '').slice(0, 80); } catch { text = '(own copy: locked frame)'; }
  return { view: !!v, banner: (v?.querySelector('.cpia-banner') as HTMLElement | null)?.textContent || '', frame: !!frame,
    waiting: (v?.querySelector('.cpia-stage > div') as HTMLElement | null)?.style.display !== 'none' ? (v?.querySelector('.cpia-stage > div') as HTMLElement | null)?.textContent || '' : '', text };
});

test('a 4 MB workbook: do the boys get it, in "Everyone watches" and in "Each boy gets his own copy"?', async ({ browser }) => {
  console.log('Activity size (bytes):', Buffer.byteLength(ACTIVITY));
  const mk = async () => { const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c); return c.newPage(); };
  const t = await mk();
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
  const a = await mk(), b = await mk();
  await signIn(a, boys[0]); await signIn(b, boys[1]);
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 300000 }).toBeGreaterThanOrEqual(2);

  const results: Record<string, unknown> = {};
  for (const mode of ['watch', 'own'] as const) {
    const chooser = t.waitForEvent('filechooser');
    await t.locator('[data-source="openInteractive"]').click().catch(async () => { await t.locator('#openInteractive').evaluate((e: HTMLElement) => e.click()); });
    await (await chooser).setFiles({ name: STAMP + '.html', mimeType: 'text/html', buffer: Buffer.from(ACTIVITY) });
    const d = t.locator('#cpiaChoose'); await expect(d).toBeVisible({ timeout: 30000 });
    await d.locator(`[data-mode="${mode}"]`).click();
    await expect(t.locator('#cpInteractive')).toBeVisible({ timeout: 60000 });
    const started = Date.now();
    // Wait up to 90 s for each boy's copy; record what is there either way.
    const got = async (p: Page) => { const s = await boyScreen(p); return s.view && s.frame && !s.waiting; };
    await expect.poll(async () => (await got(a)) && (await got(b)), { timeout: 90000 }).toBe(true).catch(() => undefined);
    const sa = await boyScreen(a), sb = await boyScreen(b);
    const bar = (await t.locator('.cpia-bar').innerText().catch(() => '')).replace(/\s+/g, ' ');
    results[mode] = { seconds: Math.round((Date.now() - started) / 1000), teacherBar: bar, boyA: sa, boyB: sb };
    console.log(mode + ':', JSON.stringify(results[mode]));
    await shot(t, mode + '-teacher'); await shot(a, mode + '-boyA'); await shot(b, mode + '-boyB');
    expect.soft(sa.view && sa.frame && !sa.waiting, mode + ': boy A has the workbook').toBe(true);
    expect.soft(sb.view && sb.frame && !sb.waiting, mode + ': boy B has the workbook').toBe(true);
    await t.locator('.cpia-bar .cpia-stop').click();
    await expect(t.locator('#cpInteractive')).toBeHidden({ timeout: 30000 });
    await t.waitForTimeout(3000);
  }
  fs.writeFileSync(path.join(SHOTS, 'findings.json'), JSON.stringify(results, null, 2));
});
