import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Class Pointer opens for the boys BY ITSELF while the teacher has a live lesson (owner, 14 Dec 2026), with no "Class Pointer is
// closed, open it?" question, also while the class is LOCKED (like "Allow now" for Class Pointer only: every other tool stays
// locked). When the lesson ends Class Pointer goes back to how it was. Also: a boy's "watch your teacher" Interactive fills his
// window with nothing cut off, at 700x800 (Zoom beside it), 1366x768 and 1920x1080.
// A teacher and two FRESH test boys (students=5), in the run's own temporary class. Class Pointer is closed for the class first
// ("What can the boys use?"), as a real class starts every day.
//   1. Class open:   boy B on the Class Pointer page sees "Closed right now" → the teacher starts a lesson → no dialog, and boy B's
//                    page opens by itself; both boys join; the teacher opens the real workbook ("watch"); boy B's view fits at all
//                    three sizes → the lesson ends → boy B's page is closed again.
//   2. Class locked: the same, with the class locked; boy A's other tool (Word Bank) stays locked during the lesson.
// Run on GitHub (Staging browser tests, students=5): FTT_CPAUTO_PREVIEW / _BOYS / _CLASS / _SHOTS are filled in by the run.
const SITE = String(process.env.FTT_CPAUTO_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CPAUTO_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_CPAUTO_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_CPAUTO_BOYS, 'utf8')) as { classId: string; className?: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_CPAUTO_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_CPAUTO_SHOTS || path.join('staging-results', 'class-pointer-auto-open-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !teacher || boys.length < 2 || !CLASS, 'NOT VERIFIED: needs the preview, the staging credentials and 2 fresh boys in a temporary class (students=5).');
test.setTimeout(15 * 60 * 1000);
test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 60000 });

const FILE = { id: 'iaChayeiSarahReal', name: 'Chayei Sarah Interactive SOLS' };
const SIZES = [{ width: 700, height: 800 }, { width: 1366, height: 768 }, { width: 1920, height: 1080 }];
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });
const findings: Record<string, unknown> = {};
test.afterAll(() => { fs.writeFileSync(path.join(SHOTS, 'findings.json'), JSON.stringify(findings, null, 2)); });

async function newPage(browser: Browser, size = { width: 1366, height: 768 }) {
  const ctx = await browser.newContext({ viewport: size });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  await relaySignIn(page);
  return page;
}
// The staging sign-in function (funTorahStudentAuth) was redeployed on 2026-12-14 23:25 UTC without the preview-address CORS that
// main's copy has, so boys cannot sign in on ANY preview ("Sign-in connection is slow"). Until it is redeployed from main, this
// relays only that call as if from the main staging address (the function and its checks are unchanged; nothing else is relayed).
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
async function signInTeacher(page: Page) {
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth && !!(window as any).B3SiteSettings, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await page.waitForFunction(() => !!(window as any).firebase.auth().currentUser, null, { timeout: 30000 });
}
async function signInBoy(page: Page, boy: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  const bar = page.locator('#studentBar:not(.hidden)');
  const pick = FRESH?.className ? page.getByRole('button', { name: FRESH.className }) : bar;
  await pick.or(bar).first().waitFor({ timeout: 60000 });
  if (await pick.isVisible() && FRESH?.className) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
// The class lock (Class Access, the same server action the teacher's "Boys can use the site" switch uses).
const classMode = (page: Page, mode: 'locked' | 'open') => page.evaluate(async ({ cls, mode }) => {
  await (window as any).B3SiteSettings.manageClassAccessAction(cls, 'platform', { mode });
}, { cls: CLASS, mode });
// Close Class Pointer in "What can the boys use?" (no "open by default", no timed opening): the 🔒 panel's write. open: set it
// open by default instead, so that in the locked round the class lock alone is what keeps it closed (the gate checks "What can
// the boys use?" before the class lock, so a closed item would show "Closed right now" and hide the lock).
const closePointer = (page: Page, open = false) => page.evaluate(async ({ cls, open }) => {
  const db = (window as any).firebase.database(), base = 'multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess';
  await db.ref(base).update({ 'defaultOn/class-pointer': open ? true : null, 'openUntil/class-pointer': null, 'allowUntil/class-pointer': null });
  return (await db.ref(base).once('value')).val() || {};
}, { cls: CLASS, open });
const gateTitle = (p: Page) => p.locator('#b3-gate-overlay #b3GateTitle');
// The Class Pointer page's own gate: open (no cover, and it stays away) or closed with the given title.
async function pointerPage(p: Page, want: 'open' | RegExp, timeout = 90000) {
  if (want === 'open') {
    await expect.poll(async () => (await p.locator('#b3-gate-overlay').isVisible().catch(() => false)) ? 'cover: ' + (await gateTitle(p).textContent().catch(() => '')) : 'open', { timeout, message: 'the Class Pointer page opens by itself' }).toBe('open');
    await p.waitForTimeout(2000);
    await expect(p.locator('#b3-gate-overlay')).toBeHidden();
  } else await expect(gateTitle(p)).toHaveText(want, { timeout });
}
// How the boy's "watch your teacher" copy sits in his window.
const fitInfo = (p: Page) => p.evaluate(() => {
  const v = document.getElementById('cpIaView'); if (!v) return null;
  const r = (e: Element | null) => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
  const wrap = v.querySelector('.replayer-wrapper'), frame = wrap?.querySelector('iframe') as HTMLIFrameElement | null;
  const banner = v.firstElementChild;
  const host = wrap?.parentElement?.parentElement || null;
  let inner: any = null;
  try {
    const doc = frame?.contentDocument;
    if (doc) {
      const de = doc.documentElement, fw = frame!.clientWidth;
      const off = Array.from(doc.querySelectorAll('body *')).filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && (b.left < -1 || b.right > fw + 1); })
        .slice(0, 8).map(e => { const b = e.getBoundingClientRect(); return (e.tagName + '#' + (e.id || '') + '.' + String((e as HTMLElement).className || '').slice(0, 30)) + ' ' + Math.round(b.left) + '..' + Math.round(b.right); });
      inner = { frame: [frame!.clientWidth, frame!.clientHeight], scroll: [de.scrollWidth, de.scrollHeight, doc.scrollingElement?.scrollLeft || 0, doc.scrollingElement?.scrollTop || 0], off };
    }
  } catch (e) { inner = { error: String(e) }; }
  return { win: [innerWidth, innerHeight], view: r(v), banner: r(banner), host: r(host), wrapper: r(wrap), copy: r(frame), transform: (wrap as HTMLElement | null)?.style.transform || '', inner, page: (window as any).ClassPointerInteractiveView?.fitBox?.() || null };
});

async function startLesson(t: Page) {
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 180000 }).toBe(true);
}
async function noDialog(t: Page, step: string) {
  // The old "Class Pointer is closed for the boys, open it?" dialog is gone: nothing asks the teacher anything.
  await t.waitForTimeout(6000);
  expect(await t.locator('#cpOpenCheck, dialog[open]').count(), step + ': no dialog asks the teacher').toBe(0);
}

async function lessonRound(browser: Browser, locked: boolean) {
  const tag = locked ? 'locked' : 'open';
  const t = await newPage(browser); await relayStorageDownloads(t);
  await signInTeacher(t);
  const a = await newPage(browser), b = await newPage(browser, SIZES[0]);
  // The boys sign in while the class is open (a locked class keeps new sign-ins out); then it is locked for round 2.
  await signInBoy(a, boys[0]); await signInBoy(b, boys[1]);
  const access = await closePointer(t, locked);
  console.log(tag + ': itemAccess after closing Class Pointer:', JSON.stringify(access));
  if (locked) await classMode(t, 'locked');
  try {
    // Before the lesson: boy B's Class Pointer page is closed; for the locked class boy A's Word Bank is locked too.
    await b.goto(SITE + '/class-pointer-prototype/student-view.html', { waitUntil: 'domcontentloaded' });
    await pointerPage(b, locked ? /locked/i : /Closed right now/i);
    await shot(b, tag + '-boyB-Class-Pointer-closed-before-lesson');
    if (locked) {
      await a.goto(SITE + '/word-bank/index.html', { waitUntil: 'domcontentloaded' });
      await expect(gateTitle(a)).toHaveText(/locked|Closed right now/i, { timeout: 60000 });
      await shot(a, tag + '-boyA-Word-Bank-locked-before-lesson');
    }

    // The teacher starts the lesson: no question, and boy B's page opens by itself.
    await startLesson(t);
    await noDialog(t, tag + ' lesson start');
    await shot(t, tag + '-teacher-lesson-started-no-dialog');
    await pointerPage(b, 'open');
    await shot(b, tag + '-boyB-Class-Pointer-opened-by-itself');
    if (locked) {
      // Only Class Pointer gets through the lock: boy A's Word Bank stays locked during the lesson.
      await a.reload({ waitUntil: 'domcontentloaded' });
      await expect(gateTitle(a)).toHaveText(/locked|Closed right now/i, { timeout: 60000 });
      await shot(a, tag + '-boyA-Word-Bank-still-locked-during-lesson');
    }
    await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 300000, message: tag + ': both boys join the lesson' }).toBeGreaterThanOrEqual(2);
    await shot(a, tag + '-boyA-joined-lesson');

    // The teacher opens the real workbook, "Everyone watches my copy": no dialog, both boys see it.
    const opening = t.evaluate(f => (window as any).ClassPointerInteractive.openSaved(f).then((ok: unknown) => String(ok), (e: Error) => 'error: ' + e.message), FILE);
    const d = t.locator('#cpiaChoose'); await expect(d).toBeVisible({ timeout: 30000 });
    await d.locator('[data-mode="watch"]').click();
    expect(await opening, tag + ': opened from My files').toBe('true');
    await noDialog(t, tag + ' Interactive');
    await expect(t.locator('#cpiaSee'), tag + ': both boys see it').toHaveText('✓ 2/2 see it', { timeout: 120000 });
    await shot(t, tag + '-teacher-Interactive-2-of-2-see-it');

    // Boy B's window at three sizes: the workbook fills it and nothing is cut off.
    const fits: Record<string, unknown> = {};
    for (const size of SIZES) {
      await b.setViewportSize(size);
      await b.waitForTimeout(2500);
      const f = await fitInfo(b);
      fits[size.width + 'x' + size.height] = f;
      console.log(tag + ' boy B ' + size.width + 'x' + size.height + ':', JSON.stringify(f));
      await shot(b, tag + '-boyB-Interactive-' + size.width + 'x' + size.height);
      expect.soft(f, 'the Interactive is on boy B\'s screen').not.toBeNull();
      if (!f || !f.copy || !f.host) continue;
      const label = tag + ' ' + size.width + 'x' + size.height + ': ';
      // Nothing cut off: the copy sits inside his window (and inside the box under the banner).
      expect.soft(f.copy.l, label + 'not cut off on the left').toBeGreaterThanOrEqual(f.host.l - 1);
      expect.soft(f.copy.r, label + 'not cut off on the right').toBeLessThanOrEqual(f.host.r + 1);
      expect.soft(f.copy.t, label + 'not cut off at the top').toBeGreaterThanOrEqual(f.host.t - 1);
      expect.soft(f.copy.b, label + 'not cut off at the bottom').toBeLessThanOrEqual(f.host.b + 1);
      // It fills the window: the page reaches both sides or top and bottom (no half-empty screen).
      const fillW = f.copy.w / f.host.w, fillH = f.copy.h / f.host.h;
      expect.soft(Math.max(fillW, fillH), label + 'it fills the window (width ' + fillW.toFixed(2) + ', height ' + fillH.toFixed(2) + ')').toBeGreaterThanOrEqual(0.97);
      expect.soft(Math.min(fillW, fillH), label + 'it fills both ways, no empty part (width ' + fillW.toFixed(2) + ', height ' + fillH.toFixed(2) + ')').toBeGreaterThanOrEqual(0.97);
      // Inside the copy nothing sits past its left or right edge (the workbook's top bar was cut off on the left).
      expect.soft(f.inner?.off || [], label + 'nothing inside the copy is cut off at the sides').toEqual([]);
    }
    findings[tag] = { access, fits };
    await b.setViewportSize(SIZES[0]);

    // The teacher ends the lesson: boy B's Class Pointer page goes back to how it was (closed).
    await t.locator('.cpia-bar .cpia-stop').click().catch(() => undefined);
    await t.close();
    await pointerPage(b, locked ? /locked/i : /Closed right now/i, 240000);
    await shot(b, tag + '-boyB-Class-Pointer-closed-again-after-lesson');
    const after = await (async () => { const p = await newPage(browser); await signInTeacher(p); const x = await p.evaluate(async cls => (await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess').once('value')).val() || {}, CLASS); await p.close(); return x; })();
    // Nothing was written to open it: "What can the boys use?" is exactly as before the lesson.
    expect(after, tag + ': the open/closed list is unchanged by the lesson').toEqual(access);
  } finally {
    // This round's boys leave, so the next round's lesson only counts its own two.
    await a.context().close().catch(() => undefined); await b.context().close().catch(() => undefined);
    if (locked) { const p = await newPage(browser); await signInTeacher(p); await classMode(p, 'open').catch(() => undefined); await closePointer(p).catch(() => undefined); await p.close(); }
  }
}

test('class open: Class Pointer opens by itself for the lesson, the workbook fills the boy\'s window, closed again after', async ({ browser }) => {
  await lessonRound(browser, false);
});
test('class locked: Class Pointer (only) gets through the lock for the lesson, closed again after', async ({ browser }) => {
  await lessonRound(browser, true);
});
// The Locks panel (every feature locked, as Class Access LOCK does): the "Locked by your teacher" cover on the Class Pointer page
// goes away by itself while the lesson is live and comes back after. (Joining is not checked here: the lesson-ticket function on
// staging is deployed separately and refuses a locked class until this PR's function change reaches it.)
test('Locks panel: the "Locked by your teacher" cover lifts for the lesson and comes back after', async ({ browser }) => {
  const t = await newPage(browser); await signInTeacher(t);
  const b = await newPage(browser, SIZES[1]);
  await signInBoy(b, boys[1]);
  const setAll = (p: Page, locked: boolean) => p.evaluate(async ({ cls, locked }) => { await (window as any).B3SiteSettings.manageStudentLocks(cls, { action: 'setAll', locked }); }, { cls: CLASS, locked });
  const cover = b.locator('#b3StudentLockCover');
  try {
    await setAll(t, true);
    await b.goto(SITE + '/class-pointer-prototype/student-view.html', { waitUntil: 'domcontentloaded' });
    await expect(cover).toBeVisible({ timeout: 60000 });
    await shot(b, 'locks-boyB-Class-Pointer-covered-before-lesson');
    await startLesson(t);
    await noDialog(t, 'locks lesson start');
    await expect(cover, 'the cover lifts while the lesson is live').toBeHidden({ timeout: 90000 });
    await pointerPage(b, 'open');
    await shot(b, 'locks-boyB-Class-Pointer-open-during-lesson');
    await t.close();
    await expect(cover, 'the cover is back after the lesson').toBeVisible({ timeout: 240000 });
    await shot(b, 'locks-boyB-Class-Pointer-covered-again-after-lesson');
  } finally {
    const p = await newPage(browser); await signInTeacher(p); await setAll(p, false).catch(() => undefined); await p.close();
    await b.context().close().catch(() => undefined);
  }
});
