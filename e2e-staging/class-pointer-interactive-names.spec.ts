import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// The Interactive control bar names every boy (owner, 14 Dec 2026): green with ✓ when his page really shows it, red when not (hover
// gives the reason), a small "✓ x/y see it" count at the end, and tapping a red name sends it again to just him.
// Teacher at 1366x768, first with 2 fresh boys, then with 12: every name is fully on screen (nothing cut off or overlapping, no
// sideways scrolling in the bar, no page scrolling).
// Run on GitHub (Staging browser tests, students=12): FTT_IANAMES_PREVIEW / _BOYS / _CLASS / _SHOTS are filled in by the run.
const SITE = String(process.env.FTT_IANAMES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_IANAMES_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_IANAMES_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_IANAMES_BOYS, 'utf8')) as { classId: string; className?: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_IANAMES_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_IANAMES_SHOTS || path.join('staging-results', 'interactive-names-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 12) : [];
test.skip(!SITE || !teacher || boys.length < 12 || !CLASS, 'NOT VERIFIED: needs the preview, the staging credentials and 12 fresh boys in a temporary class (students=12).');
test.setTimeout(20 * 60 * 1000);
test.use({ actionTimeout: 60000 });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

// The staging sign-in function lost the preview-address CORS on 2026-12-14 (see class-pointer-auto-open.spec.ts): relay only it.
async function relaySignIn(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/^https:\/\/us-central1-fun-torah-tools-staging\.cloudfunctions\.net\/funTorahStudentAuth/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
}
async function newPage(browser: Browser, size = { width: 1366, height: 768 }) {
  const ctx = await browser.newContext({ viewport: size });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  await relaySignIn(page);
  return page;
}
async function signInBoy(page: Page, boy: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 60000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  const bar = page.locator('#studentBar:not(.hidden)');
  const pick = FRESH?.className ? page.getByRole('button', { name: FRESH.className }) : bar;
  await pick.or(bar).first().waitFor({ timeout: 90000 });
  if (await pick.isVisible() && FRESH?.className) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 60000 });
}

const FILE = { id: 'iaChayeiSarahReal', name: 'Chayei Sarah Interactive SOLS' };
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

const nameButtons = (t: Page) => t.locator('.cpia-bar .cpia-names button');
// Every name fully on screen and inside the bar, none overlapping, no sideways scrolling in the bar, no page scrolling.
async function expectNamesFit(t: Page, want: number, label: string) {
  const r = await t.evaluate(() => {
    const bar = document.querySelector('.cpia-bar') as HTMLElement, names = bar.querySelector('.cpia-names') as HTMLElement;
    const br = bar.getBoundingClientRect();
    const btns = Array.from(names.querySelectorAll('button')).map(b => { const x = b.getBoundingClientRect(); return { t: b.textContent || '', l: x.left, r: x.right, top: x.top, b: x.bottom, cls: b.className, title: b.title }; });
    const hits: string[] = [];
    for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
      const a = btns[i], c = btns[j];
      if (a.l < c.r - 1 && c.l < a.r - 1 && a.top < c.b - 1 && c.top < a.b - 1) hits.push(a.t + ' / ' + c.t);
    }
    // The bar's other parts (title, count, buttons) must not sit on a name either.
    const others = Array.from(bar.children).filter(e => e !== names && (e as HTMLElement).offsetWidth > 0).map(e => { const x = e.getBoundingClientRect(); return { t: (e.textContent || '').slice(0, 30), l: x.left, r: x.right, top: x.top, b: x.bottom }; });
    for (const o of others) for (const a of btns) if (a.l < o.r - 1 && o.l < a.r - 1 && a.top < o.b - 1 && o.top < a.b - 1) hits.push(a.t + ' / ' + o.t);
    const off = btns.filter(b => b.l < Math.max(0, br.left) - 1 || b.r > Math.min(innerWidth, br.right) + 1 || b.top < br.top - 1 || b.b > br.bottom + 1).map(b => b.t);
    const se = document.scrollingElement as HTMLElement;
    return { count: btns.length, hits, off, sideways: names.scrollWidth - names.clientWidth, pageScroll: se.scrollHeight - innerHeight, bar: [Math.round(br.width), Math.round(br.height)], btns };
  });
  console.log(label + ':', JSON.stringify({ ...r, btns: r.btns.map(b => b.t + ' [' + b.cls + ']') }));
  expect(r.count, label + ': one name per boy').toBe(want);
  expect.soft(r.hits, label + ': nothing overlaps a name').toEqual([]);
  expect.soft(r.off, label + ': no name is cut off').toEqual([]);
  expect.soft(r.sideways, label + ': the names do not scroll sideways').toBeLessThanOrEqual(1);
  expect.soft(r.pageScroll, label + ': no page scrolling').toBeLessThanOrEqual(2);
  return r;
}

test('Interactive bar: each boy green ✓ or red with the reason, tap red resends to him; 2 boys, then 12, at 1366x768', async ({ browser }) => {
  const t = await newPage(browser); await relayStorageDownloads(t);
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.waitForFunction(() => !!(window as any).firebase.auth().currentUser, null, { timeout: 30000 });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 180000 }).toBe(true);
  const joined = () => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0);

  // 1. Two boys.
  const pages: Page[] = [];
  for (const boy of boys.slice(0, 2)) { const p = await newPage(browser, { width: 1100, height: 700 }); await signInBoy(p, boy); pages.push(p); }
  await expect.poll(joined, { timeout: 300000, message: 'both boys join' }).toBeGreaterThanOrEqual(2);
  const opening = t.evaluate(f => (window as any).ClassPointerInteractive.openSaved(f).then((ok: unknown) => String(ok), (e: Error) => 'error: ' + e.message), FILE);
  const d = t.locator('#cpiaChoose'); await expect(d).toBeVisible({ timeout: 30000 });
  await d.locator('[data-mode="watch"]').click();
  expect(await opening, 'opened the workbook from My files').toBe('true');
  await expect(t.locator('#cpiaSee'), '2 boys: the small count').toHaveText('✓ 2/2 see it', { timeout: 120000 });
  await expect(nameButtons(t).and(t.locator('.cpia-sees'))).toHaveCount(2, { timeout: 20000 });
  for (const boy of boys.slice(0, 2)) {
    const b = nameButtons(t).filter({ hasText: boy.name });
    await expect(b, boy.name + ' is green').toHaveClass(/cpia-sees/);
    await expect(b).toHaveCSS('background-color', 'rgb(21, 128, 61)');
    await expect(b).toHaveAttribute('title', new RegExp('^' + boy.name + ' sees it'));
  }
  // The count sits at the end of the names.
  const order = await t.evaluate(() => { const names = document.querySelector('.cpia-bar .cpia-names')!.getBoundingClientRect(), see = document.getElementById('cpiaSee')!.getBoundingClientRect(); return see.left >= names.right - 1; });
  expect(order, 'the count comes after the names').toBe(true);
  await expectNamesFit(t, 2, '2 boys');
  await shot(t, 'teacher-2-boys-both-green');

  // 2. Boy B's screen is covered: his name turns red, and hovering says why.
  const [a, b] = pages, nameB = boys[1].name;
  await b.evaluate(() => { const c = document.createElement('div'); c.id = 'testCover'; c.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#333'; document.body.append(c); });
  const btnB = nameButtons(t).filter({ hasText: nameB });
  await expect(btnB, nameB + ' turns red').toHaveClass(/cpia-nosee/, { timeout: 30000 });
  await expect(btnB).toHaveCSS('background-color', 'rgb(185, 28, 28)');
  await expect(btnB).toHaveAttribute('title', new RegExp(nameB + ' does not see it: something on his screen covers it'));
  await expect(t.locator('#cpiaSee')).toHaveText('⚠ 1/2 see it');
  await btnB.hover();
  await shot(t, 'teacher-boyB-red-covered-hover-reason');
  await b.evaluate(() => document.getElementById('testCover')?.remove());
  await expect(btnB, nameB + ' green again').toHaveClass(/cpia-sees/, { timeout: 30000 });

  // 3. Boy B's copy is lost and his page cannot ask for it again: red "no answer"; tapping his red name sends it to just him.
  const resendTo: string[] = [];
  await b.evaluate(() => {
    const w = window as any, br = w.ClassPointerBridge, real = br.sendTeacher;
    w.__realSend = real; br.sendTeacher = (m: any) => (m && m.type === 'ia-resync') ? false : real(m);
    w.ClassPointerInteractiveView.reset();
  });
  await expect(btnB).toHaveAttribute('title', new RegExp(nameB + ' does not see it: no answer from his page'), { timeout: 45000 });
  // What the teacher's page says when the name is tapped: it must name just him.
  await t.evaluate(() => { const w = window as any, B = w.ClassPointerBridge, real = B.status; w.__said = []; B.status = (x: string) => { w.__said.push(String(x)); return real.call(B, x); }; });
  await shot(t, 'teacher-boyB-red-no-answer');
  await btnB.click();
  await expect(t.locator('#cpiaSee'), 'tapping his red name brings it back').toHaveText('✓ 2/2 see it', { timeout: 90000 });
  await expect(btnB).toHaveClass(/cpia-sees/);
  resendTo.push(...await t.evaluate(() => (window as any).__said as string[]));
  console.log('Teacher status after tapping the red name:', resendTo.join(' | '));
  expect(resendTo, 'sent again to just him').toContain('Sending it again to ' + nameB + '.');
  void a;
  await shot(t, 'teacher-after-tapping-red-name-green-again');
  await b.evaluate(() => { const w = window as any; w.ClassPointerBridge.sendTeacher = w.__realSend; });

  // 4. Ten more boys: twelve names, all green, all fully on screen at 1366x768.
  for (const boy of boys.slice(2, 12)) { const p = await newPage(browser, { width: 900, height: 640 }); await signInBoy(p, boy); pages.push(p); }
  await expect.poll(joined, { timeout: 420000, message: '12 boys join' }).toBeGreaterThanOrEqual(12);
  await expect(t.locator('#cpiaSee'), '12 boys: the small count').toHaveText('✓ 12/12 see it', { timeout: 240000 });
  await expect(nameButtons(t).and(t.locator('.cpia-sees'))).toHaveCount(12, { timeout: 30000 });
  const twelve = await expectNamesFit(t, 12, '12 boys');
  await shot(t, 'teacher-12-boys-all-green');
  // One red among twelve, still all on screen.
  const last = pages[11], nameL = boys[11].name;
  await last.evaluate(() => { const c = document.createElement('div'); c.id = 'testCover'; c.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#333'; document.body.append(c); });
  await expect(nameButtons(t).filter({ hasText: nameL })).toHaveClass(/cpia-nosee/, { timeout: 30000 });
  await expectNamesFit(t, 12, '12 boys, one red');
  await shot(t, 'teacher-12-boys-one-red');
  fs.writeFileSync(path.join(SHOTS, 'findings.json'), JSON.stringify({ twelve, resend: resendTo }, null, 2));
});
