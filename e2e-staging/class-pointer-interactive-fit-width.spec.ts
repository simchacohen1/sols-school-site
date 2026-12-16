import { test, expect, type BrowserContext, type FrameLocator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';
import { selfFitWorkbook, wideWorkbook } from './fixtures/wide-workbook';

// Owner, 15 Dec 2026: an HTML workbook's pages stayed small, also in full screen (the Chayei Sarah file limits its page to 840 px).
// Now the page fills the width, like fit to width in a PDF, for the teacher and the boys (class-pointer-prototype/interactive-fit.js).
// Checked with a large stand-in workbook and, when it is in the fictional teacher's My files, the real Chayei Sarah file:
// in a window and in full screen, 1366x768 and 1920x1080, both ways of giving it to the boys; no sideways scrolling; taps and
// typing land where they were aimed; the workbook's own Fit page still shows the whole page. The "before" pictures are taken with
// interactive-fit.js blocked, which also proves that an activity still opens without it.
//   FTT_IAWIDTH_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_IAWIDTH_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_IAWIDTH_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_IAWIDTH_SHOTS || path.join('staging-results', 'interactive-fit-width-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
// With students=5 the run makes its own boys; the usual fictional ones can turn up in this class from another run at the same time.
const FRESH = process.env.FTT_IAWIDTH_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_IAWIDTH_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const boys: any[] = FRESH ? FRESH.boys.slice(0, 2) : ['Test Student A1', 'Test Student A2'].map(n => credentials?.studentAccounts.find((a: any) => a.classId === 'TEST-ALEF' && a.name === n) as any);
const CI_CLASS = String(FRESH?.classId || process.env.FTT_IAWIDTH_CLASS || '');
test.skip(!SITE || !teacher?.uid || !boys[0] || (!!CI_CLASS && !boys[1]), 'Needs FTT_IAWIDTH_PREVIEW and the fictional staging credentials file.');
test.setTimeout(900000);
test.use({ actionTimeout: 45000 });

let CLASS = CI_CLASS;
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { if (!CI_CLASS) CLASS = helper('create', '--name', 'ia-width', '--student', 'test_student_alef', '--teacher', teacher.uid).split(/\s+/).pop()!; });
// Each test closes its pages: a teacher left open from the test before would still be in the class.
test.afterEach(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS && !CI_CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const STAMP = 'IA width test ';
const REAL = { id: 'iaChayeiSarahReal', name: 'Chayei Sarah Interactive SOLS' };
const BLOCK = /interactive-fit\.js/;

async function newPage(width: number, height: number, browser: any) {
  const ctx = await browser.newContext({ viewport: { width, height } }); contexts.push(ctx);
  const p = await ctx.newPage(); p.on('dialog', (d: any) => d.accept().catch(() => undefined));
  // Another run with the same fictional teacher can take the lesson over: then the log says so, with the lessons of the class.
  p.on('console', (m: any) => { if (m.text().startsWith('TAKEN OVER')) console.log(m.text()); });
  await p.addInitScript(() => document.addEventListener('class-pointer-taken-over', e => { const w = window as any, id = new URLSearchParams(location.search).get('class'); console.log('TAKEN OVER ' + JSON.stringify((e as CustomEvent).detail)); w.firebase.database().ref('b3Games/workspaces/' + w.B3_APP_CONTEXT.workspaceId + '/classes/' + id + '/classPointerSessions').once('value').then((x: any) => console.log('TAKEN OVER, lessons: ' + JSON.stringify(x.val()))).catch((err: Error) => console.log('TAKEN OVER, lessons not readable: ' + err.message)); }));
  // Boys download a big activity from storage too; live storage lets the site do that, the staging one only its main address.
  await relayStorageDownloads(p as Page); return p as Page;
}
// A preview address is not on the staging Storage CORS list; the test passes My files downloads along (as in class-pointer-real-workbook).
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
async function openTeacher(t: Page) {
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openInteractive"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 180000 }).toBe(true);
}
async function signInBoy(p: Page, boy: any) {
  await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
  await p.locator('#studentNameInput').fill(boy.name);
  await p.locator('#classPinInput').fill(boy.passcode);
  await p.locator('#studentSignInBtn').click();
  const pick = p.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(p.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 60000 });
  if (await pick.isVisible()) await pick.click();
  await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

const tFrame = (t: Page) => t.frameLocator('#cpInteractive iframe');
const bFrame = (b: Page) => b.frameLocator('#cpIaView iframe').last();
const setFull = async (t: Page, on: boolean) => {
  await t.evaluate(want => { const full = document.getElementById('stage')!.classList.contains('lesson-fullscreen'); if (want !== full) (document.getElementById(want ? 'fullScreenLesson' : 'exitFullScreenLesson') as HTMLButtonElement).click(); }, on);
  await expect.poll(() => t.evaluate(() => document.getElementById('stage')!.classList.contains('lesson-fullscreen'))).toBe(on);
  await t.waitForTimeout(1500);
};
// How wide the page is compared with the place the activity has, and whether anything goes past an edge.
async function fill(p: Page, frame: FrameLocator, holder: string) {
  const page = (await frame.locator('#paper').boundingBox())!, box = (await p.locator(holder).boundingBox())!;
  const inner = await frame.locator('html').evaluate(e => e.scrollWidth - e.clientWidth);
  const outer = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  return { fill: page.width / box.width, left: page.x - box.x, right: box.x + box.width - page.x - page.width, sideways: Math.max(inner, outer), width: Math.round(page.width) };
}
const measured: Record<string, unknown> = {};
async function fills(p: Page, frame: FrameLocator, holder: string, what: string) {
  await expect.poll(async () => (await fill(p, frame, holder)).fill, { timeout: 30000, message: what + ': the page fills the width' }).toBeGreaterThan(0.93);
  const f = await fill(p, frame, holder); measured[what] = f;
  expect(f.left, what + ': not cut off on the left').toBeGreaterThanOrEqual(-1);
  expect(f.right, what + ': not cut off on the right').toBeGreaterThanOrEqual(-1);
  expect(f.sideways, what + ': no sideways scrolling').toBeLessThanOrEqual(0);
}
const HOLD = '#cpInteractive', BOY = '#cpIaView';
const lastTap = (f: FrameLocator) => f.locator('body').evaluate(() => (window as any).__taps.at(-1) || null);
// Clicks a spot on the page (percent of the page) and checks that the workbook got exactly that spot.
async function tapLands(p: Page, frame: FrameLocator, what: string, toTop = true) {
  if (toTop) await frame.locator('html').evaluate(e => e.scrollTo(0, 0));
  const r = (await frame.locator('#paper').boundingBox())!, top = r.y + r.height * .1;
  await p.mouse.click(r.x + r.width * .83, top);
  await expect.poll(() => lastTap(frame), { message: what + ': the tap arrived' }).not.toBeNull();
  const [x, y] = (await lastTap(frame))!;
  expect(Math.abs(x - 83), what + ': across').toBeLessThan(.6); expect(Math.abs(y - 10), what + ': down').toBeLessThan(.6);
}
async function typeInBlank(p: Page, frame: FrameLocator, blank: string, text: string, what: string) {
  const el = frame.locator(blank).first(); await el.scrollIntoViewIfNeeded();
  const r = (await el.boundingBox())!; await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await p.keyboard.type(text);
  await expect(el, what + ': typing lands in the blank').toHaveValue(text);
}
async function choose(t: Page, mode: string, page = '#paper') { const d = t.locator('#cpiaChoose'); await expect(d).toBeVisible({ timeout: 45000 }); await d.locator(`[data-mode="${mode}"]`).click(); await expect(t.locator('#cpInteractive')).toBeVisible({ timeout: 60000 }); await expect(tFrame(t).locator(page)).toBeVisible({ timeout: 45000 }); }
async function openFile(t: Page, mode: string, html = wideWorkbook(), page = '#paper') {
  const chooser = t.waitForEvent('filechooser');
  await t.evaluate(() => (document.getElementById('openInteractive') as HTMLButtonElement).click());
  await (await chooser).setFiles({ name: STAMP + Date.now() + '.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  await choose(t, mode, page);
}
async function openReal(t: Page, mode: string) {
  const opening = t.evaluate(f => (window as any).ClassPointerInteractive.openSaved(f).then(() => '', (e: Error) => e.message), REAL);
  await Promise.race([choose(t, mode), opening.then(e => { if (e) throw new Error('Chayei Sarah from My files: ' + e); })]); await opening;
}
async function stop(t: Page) { await t.evaluate(() => (window as any).ClassPointerInteractive.stop()); await expect(t.locator('#cpInteractive')).toBeHidden({ timeout: 20000 }); await t.waitForTimeout(1500); }

// The workbook's own Fit page button (the same one brings Fit width back). -> the page it shows; the whole page must be on the screen.
const pressFit = async (p: Page, f: FrameLocator) => { await f.locator('#zoom').evaluate(e => (e as HTMLElement).click()); await p.waitForTimeout(1500); };
async function fitPage(p: Page, f: FrameLocator, frame: string, what: string) {
  await f.locator('html').evaluate(e => e.scrollTo(0, 0)); await pressFit(p, f);
  const r = (await f.locator('#paper').boundingBox())!, box = (await p.locator(frame).last().boundingBox())!;
  measured[what] = { width: Math.round(r.width), height: Math.round(r.height), room: Math.round(box.height) };
  expect(r.y + r.height, what + ': the whole page is on the screen').toBeLessThanOrEqual(box.y + box.height + 1);
  return r.width;
}

async function removeStandIns(t: Page) {
  // Remove the stand-in files from the fictional teacher's My files.
  await t.evaluate(async stamp => {
    const fb = (window as any).firebase, uid = fb.auth().currentUser.uid, found = await fb.storage().ref((window as any).FTTSavedWorkCore.teacherPrefix(uid)).listAll();
    for (const ref of found.items) { if (!ref.name.endsWith('.json')) continue; const m = await ref.getMetadata(); if (m.customMetadata?.kind === 'interactive' && String(m.customMetadata?.displayName || '').startsWith(stamp.trim())) await ref.delete(); }
  }, STAMP);
}

// ---------- Words typed with the DRAW toolbar's Text tool ----------
// The typed (red) words on the toolbar's drawing layer: their box in window pixels.
const inkBox = (t: Page) => t.evaluate(() => {
  const c = document.querySelector('#fttAnnotate .fa-ink') as HTMLCanvasElement, k = c.width / innerWidth, d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  let x1 = 1e9, y1 = 1e9, x2 = -1, y2 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const i = (y * c.width + x) * 4; if (d[i + 3] > 120 && d[i] > 150 && d[i + 1] < 90 && d[i + 2] < 90) { if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; } }
  return x2 < 0 ? null : { x: x1 / k, y: y1 / k, w: (x2 - x1 + 1) / k, h: (y2 - y1 + 1) / k };
});
async function pickText(t: Page) {
  await t.evaluate(() => { const a = (window as any).FTTAnnotate; if (a.state().mode !== 'open') a.open(); });
  await t.locator('#fttAnnotate .fa-tool[data-tool="text"]').click();
  await t.locator('#fttAnnotate .fa-sizes.fa-words .fa-size[data-px="16"]').click(); await t.waitForTimeout(1000);
}
// Where the words are: their left edge and top as a fraction of the workbook's page, and their width as a fraction of it.
const onPage = async (t: Page) => { const i = await inkBox(t), r = (await tFrame(t).locator('#paper').boundingBox())!; return i ? { fx: (i.x - r.x) / r.width, fy: (i.y - r.y) / r.height, fw: i.w / r.width, page: r.width } : null; };
// Scrolls the workbook until that spot of its page is in the middle of the screen (words scrolled away are not drawn).
const bringBack = (t: Page, fy: number) => tFrame(t).locator('#paper').evaluate((e, at) => { const r = e.getBoundingClientRect(); window.scrollBy(0, r.top + r.height * at - innerHeight * .55); }, fy);
async function staysPut(t: Page, was: { fx: number; fy: number; fw: number }, what: string, scroll = true) {
  if (scroll) await bringBack(t, was.fy);
  const off = async () => { const n = await onPage(t); return n ? Math.max(Math.abs(n.fx - was.fx), Math.abs(n.fy - was.fy), Math.abs(n.fw - was.fw)) : 9; };
  await expect.poll(off, { message: what + ': the words are on the same spot of the page, and as big on it', timeout: 10000 }).toBeLessThan(.006);
  // A notice that opens above the workbook moves it; this only allows for a move between the two measurements (the next test checks every painted frame).
  await t.waitForTimeout(500); await expect.poll(off, { message: what + ': and stay there', timeout: 1500, intervals: [100] }).toBeLessThan(.006);
}

test('words typed with the Text tool land where he clicks on the enlarged workbook, in full screen at 1366x768 and 1920x1080', async ({ browser }) => {
  const t = await newPage(1366, 768, browser);
  // What closed the typing box, what was in it, and where the cursor was: told when the words do not arrive.
  await t.addInitScript(() => {
    const real = Element.prototype.remove, seen: unknown[] = []; (window as any).__boxes = seen;
    Element.prototype.remove = function () { if (this.classList?.contains('fa-editor')) { const a = document.activeElement; seen.push({ text: (this as HTMLTextAreaElement).value, cursor: a ? a.tagName + '.' + a.className : '', focus: document.hasFocus(), by: String(new Error().stack).split('\n').slice(2, 8).map(l => l.trim()).join(' | ') }); } return real.call(this); };
  });
  const closed = () => t.evaluate(() => JSON.stringify((window as any).__boxes.slice(-2)));
  await openTeacher(t);
  // Before: the workbook at its old size.
  await t.route(BLOCK, r => r.abort()); await openReal(t, 'watch'); await setFull(t, true);
  await tFrame(t).locator('#jump').selectOption('7'); await t.waitForTimeout(1500); await shot(t, 'BEFORE-text-tool-1366-full-screen');
  await setFull(t, false); await stop(t); await t.unroute(BLOCK);

  for (const file of ['stand-in', 'Chayei Sarah']) for (const [w, h] of [[1366, 768], [1920, 1080]]) {
    const what = `${file}, ${w}x${h} full screen`, f = tFrame(t), name = (file === 'stand-in' ? 'standin-' : 'chayei-sarah-') + w;
    await t.setViewportSize({ width: w, height: h });
    if (file === 'stand-in') await openFile(t, 'watch'); else { await openReal(t, 'watch'); await f.locator('#jump').selectOption('7'); }
    await setFull(t, true); await pickText(t);
    await fills(t, f, HOLD, what + ': before typing');
    // He clicks 20% across the page, in the middle of what is on the screen.
    const page = (await f.locator('#paper').boundingBox())!, hold = (await t.locator('#cpInteractive iframe').boundingBox())!;
    const zoom = hold.width / await f.locator('html').evaluate(() => innerWidth); expect(zoom, what + ': enlarged').toBeGreaterThan(1.3);
    const x = page.x + page.width * .2, y = Math.max(page.y, hold.y) + (hold.y + hold.height - Math.max(page.y, hold.y)) * .6;
    await t.mouse.click(x, y);
    const editor = t.locator('#fttAnnotate .fa-editor'); await expect(editor).toBeVisible();
    expect(Math.abs(await editor.evaluate(e => parseFloat(getComputedStyle(e).fontSize)) - 16 * zoom), what + ': as big as the worksheet\'s own words').toBeLessThan(.6);
    await t.keyboard.type('HRivkah'); await shot(t, 'AFTER-text-tool-typing-' + name);
    await t.keyboard.press('Enter');
    await expect.poll(() => inkBox(t)).not.toBeNull().catch(async () => { throw new Error(what + ': the typed words did not arrive. The typing box: ' + await closed()); });
    await t.waitForTimeout(700);
    const ink = (await inkBox(t))!;
    expect(Math.abs(ink.x - x), what + ': starts where he clicked, across').toBeLessThan(5 * zoom);
    expect(ink.y - y, what + ': not above the click').toBeGreaterThan(-3 * zoom); expect(ink.y - y, what + ': right at the click, down').toBeLessThan(9 * zoom);
    // Again and again, quickly: the words always arrive.
    for (let round = 1; round <= 6; round++) {
      await t.locator('#fttAnnotate .fa-undo').click(); await expect.poll(() => inkBox(t)).toBeNull();
      await t.mouse.click(x, y); await expect(editor).toBeVisible(); await t.keyboard.type('HRivkah'); await t.keyboard.press('Enter');
      await expect.poll(() => inkBox(t)).not.toBeNull().catch(async () => { throw new Error(what + ', round ' + round + ': the typed words did not arrive. The typing box: ' + await closed()); });
    }
    await t.waitForTimeout(700);
    const was = (await onPage(t))!; measured[what + ': typed words'] = { aimed: { x, y }, ink, zoom };
    await shot(t, 'AFTER-text-tool-typed-' + name);

    const by = await f.locator('html').evaluate(e => { const a = e.scrollTop; e.scrollTop += 40; return e.scrollTop - a; }); expect(by, 'it scrolls').toBe(40);
    await staysPut(t, was, what + ', scrolled', false); await shot(t, 'AFTER-text-tool-scrolled-' + name);
    await setFull(t, false); await staysPut(t, was, what + ', out of full screen');
    await setFull(t, true); await staysPut(t, was, what + ', back in full screen');
    await t.setViewportSize(w === 1366 ? { width: 1920, height: 1080 } : { width: 1366, height: 768 }); await t.waitForTimeout(1200);
    await staysPut(t, was, what + ', the other screen size');
    await t.setViewportSize({ width: w, height: h }); await t.waitForTimeout(1200);
    await f.locator('#zoom').evaluate(e => (e as HTMLElement).click()); await t.waitForTimeout(1200); await staysPut(t, was, what + ', his Fit page');
    await f.locator('#zoom').evaluate(e => (e as HTMLElement).click()); await fills(t, f, HOLD, what + ': Fit width'); await staysPut(t, was, what + ', Fit width again');
    await t.locator('#fttAnnotate .fa-undo').click(); await expect.poll(() => inkBox(t), { message: what + ': Undo takes the words away' }).toBeNull(); await setFull(t, false); await stop(t);
  }
  fs.writeFileSync(path.join(SHOTS, 'measured-text.json'), JSON.stringify(measured, null, 2));
  await removeStandIns(t);
});

// Owner, 15 Dec 2026: words reopened 30 pixels lower than they were. A row above the workbook (a boy who joined and does not see it yet)
// pushed the workbook down, and the words followed late or, while being typed, not at all.
test('typed words never leave their spot when the workbook is pushed down or up, in full screen and out, at 1366x768 and 1920x1080', async ({ browser }) => {
  const t = await newPage(1366, 768, browser); await openTeacher(t);
  const editor = t.locator('#fttAnnotate .fa-editor'), f = tFrame(t), report: Record<string, unknown> = {};
  await t.evaluate(() => {
    const w = window as any, frame = () => document.querySelector('#cpInteractive iframe')!.getBoundingClientRect();
    const ink = () => { const c = document.querySelector('#fttAnnotate .fa-ink') as HTMLCanvasElement, k = c.width / innerWidth, d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const i = (y * c.width + x) * 4; if (d[i + 3] > 120 && d[i] > 150 && d[i + 1] < 90 && d[i + 2] < 90) return y / k; } return NaN; };
    // The top of the painted words (or of the typing box), measured from the top of the workbook's frame.
    w.__gap = () => ink() - frame().top;
    // Where the last press on the drawing layer came down, measured the same way.
    document.addEventListener('pointerdown', e => { if ((e.target as Element).closest?.('.fa-capture')) w.__press = e.clientY - frame().top; }, true);
    w.__boxGap = () => (document.querySelector('#fttAnnotate .fa-editor') as HTMLElement).getBoundingClientRect().top - frame().top;
    // What is about to be drawn: a size watcher started in a frame runs after every other change in it, right before the drawing. (Looking
    // any later can catch a page that a timer has moved but that is not drawn yet, which nobody ever sees.)
    const drawn = (look: () => void) => new Promise<void>(r => requestAnimationFrame(() => { const e = document.createElement('i'); e.style.cssText = 'position:fixed;width:1px;height:1px'; document.body.append(e); const ro = new ResizeObserver(() => { ro.disconnect(); e.remove(); look(); r(); }); ro.observe(e); }));
    // Looks after every painting: how far were the words ever from their spot, and how far did the workbook move?
    w.__watch = async (go: (() => void) | null, ms: number) => { const g = w.__gap(), top = frame().top; let worst = 0, moved = 0, looks = 0, wrong = 0; if (go) go(); for (const s = performance.now(); performance.now() - s < ms;) await drawn(() => { looks += 1; const n = Math.abs(w.__gap() - g); if (!(n <= 2)) wrong += 1; worst = Math.max(worst, Number.isFinite(n) ? n : 999); moved = Math.max(moved, Math.abs(frame().top - top)); }); return { worst, moved, looks, wrong }; };
    // A row above the workbook opens or closes: the Interactive's own notice line.
    w.__row = (on: boolean) => { document.querySelector('#cpInteractive .cpia-note')!.textContent = on ? 'A notice above the workbook' : ''; };
  });
  const row = (on: boolean) => t.evaluate(v => (window as any).__row(v), on);
  const gap = () => t.evaluate(() => (window as any).__gap() as number), boxGap = () => t.evaluate(() => (window as any).__boxGap() as number);
  // Presses a spot of the workbook: the page can be pushed up or down at any time (boys come and go), so it is measured each time.
  const frameBox = async () => (await t.locator('#cpInteractive iframe').boundingBox())!;
  const pressAt = async (right: number, down: number) => { const b = await frameBox(); await t.mouse.click(b.x + right, b.y + down); await expect(editor).toBeVisible(); return t.evaluate(() => (window as any).__press as number); };
  const undo = async () => { await t.locator('#fttAnnotate .fa-undo').click(); await t.waitForTimeout(150); };

  for (const [w, h] of [[1366, 768], [1920, 1080]]) for (const full of [false, true]) {
    const what = w + 'x' + h + (full ? ' full screen' : ' window'), out: Record<string, unknown> = report[what] = {} as any;
    await t.setViewportSize({ width: w, height: h }); await openFile(t, 'watch'); await setFull(t, full); await pickText(t); await fills(t, f, HOLD, what);
    const hold = await frameBox(), right = hold.width * .4, down = hold.height * .6;
    // Finished words, and the row opens and closes: right in every painted frame.
    const first = await pressAt(right, down); await t.keyboard.type('HRivkah'); await t.keyboard.press('Enter'); await t.waitForTimeout(500); const rest = await gap();
    for (const on of [true, false]) {
      const r = await t.evaluate(v => (window as any).__watch(() => (window as any).__row(v), 700), on); out['row ' + (on ? 'opens' : 'closes')] = r;
      expect(r.moved, what + ': the workbook really moved').toBeGreaterThan(10); expect(r.looks).toBeGreaterThan(3);
      expect(r.worst, what + ': the words were never off their spot').toBeLessThanOrEqual(2);
    }
    // The words are opened again right after a move: the box is on the words, and what is saved is where they were.
    await pressAt(right + 10, rest + 6); await expect(editor).toHaveValue('HRivkah'); const box = await boxGap(); await t.keyboard.press('Escape');
    await row(true); await pressAt(right + 10, rest + 6); await expect(editor).toHaveValue('HRivkah');
    out['opened again'] = { still: box, moved: await boxGap() }; expect(Math.abs(await boxGap() - box), what + ': opened again on its own spot').toBeLessThanOrEqual(1);
    await t.keyboard.press('End'); await t.keyboard.type('x'); await row(false); await t.waitForTimeout(300); expect(Math.abs(await boxGap() - box), what + ': the typing box goes along').toBeLessThanOrEqual(1);
    await t.keyboard.press('Enter'); await t.waitForTimeout(400); expect(Math.abs(await gap() - rest), what + ': edited words').toBeLessThanOrEqual(2); await undo();
    // Undo takes the words away, the row opens while he types new ones: saved exactly where he clicked on the page.
    await undo(); expect(await gap()).toBeNaN();
    const again = await pressAt(right, down); await t.keyboard.type('HRiv'); await row(true); await t.waitForTimeout(400); if (w === 1366) await shot(t, 'words-stay-row-opened-while-typing-' + (full ? 'full' : 'window'));
    await t.keyboard.type('kah'); await t.keyboard.press('Enter'); await t.waitForTimeout(500); const off = (await gap() - again) - (rest - first); out['row opened while typing'] = off;
    if (w === 1366) await shot(t, 'words-stay-saved-' + (full ? 'full' : 'window'));
    expect(Math.abs(off), what + ': typed while the row opened').toBeLessThanOrEqual(2); const saved = await gap();
    // Cleared, the row closes, and Undo: back on the same spot.
    await t.locator('#fttAnnotate .fa-clear').click(); await expect.poll(gap).toBeNaN(); await row(false); await t.waitForTimeout(400); await undo();
    out['Undo after a move'] = await gap() - saved; expect(Math.abs(await gap() - saved), what + ': Undo after a move').toBeLessThanOrEqual(2);
    await undo(); await setFull(t, false); await stop(t);
  }

  // The real thing: a boy joins while the teacher types, and his page does not show the workbook, so the "Not seeing it" row opens.
  await t.setViewportSize({ width: 1366, height: 768 }); await openFile(t, 'watch'); await pickText(t);
  const hold = await frameBox(); await pressAt(hold.width * .4, hold.height * .6); await t.keyboard.type('HRivkah'); await t.keyboard.press('Enter'); await t.waitForTimeout(500); const rest = await gap(), was = (await frameBox()).y;
  const a = await newPage(1366, 768, browser); await a.route(/interactive-view\.js/, r => r.abort()); await signInBoy(a, boys[0]);
  const seen = { worst: 0, moved: 0, looks: 0, wrong: 0, notice: false };
  for (const until = Date.now() + 120000; Date.now() < until;) { const r = await t.evaluate(() => (window as any).__watch(null, 2000)); seen.worst = Math.max(seen.worst, r.worst); seen.moved = Math.max(seen.moved, r.moved); seen.looks += r.looks; seen.wrong += r.wrong; if (await t.locator('#cpiaSeeNote').isVisible()) { seen.notice = true; break; } }
  report['a boy joins'] = { ...seen, down: (await frameBox()).y - was }; await shot(t, 'words-stay-a-boy-joined');
  console.log(JSON.stringify(report)); fs.writeFileSync(path.join(SHOTS, 'measured-words-stay.json'), JSON.stringify(report, null, 2));
  expect(seen.notice, 'the row for a boy who does not see it opened').toBe(true); expect(Math.abs((report['a boy joins'] as any).down), 'and pushed the workbook down').toBeGreaterThan(10);
  expect(seen.worst, 'a boy joins: the words were never off their spot').toBeLessThanOrEqual(2); expect(Math.abs(await gap() - rest)).toBeLessThanOrEqual(2);
  await stop(t); await removeStandIns(t);
});

test('an HTML workbook page fills the width for the teacher and the boys, in and out of full screen', async ({ browser }) => {
  const t = await newPage(1366, 768, browser);
  const a = await newPage(1366, 768, browser), b = boys[1] && CI_CLASS ? await newPage(1920, 1080, browser) : null;
  const all = [a, ...(b ? [b] : [])];
  await openTeacher(t);
  for (const [i, p] of all.entries()) await signInBoy(p, boys[i]);
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 300000 }).toBeGreaterThanOrEqual(all.length);

  // ---------- Before: the same workbook without interactive-fit.js ----------
  for (const p of [t, ...all]) await p.route(BLOCK, r => r.abort());
  const oldFit: Record<number, number> = {}, TF = '#cpInteractive iframe', BF = '#cpIaView iframe';
  for (const mode of ['own', 'watch']) {
    await openReal(t, mode);
    for (const p of all) await expect(bFrame(p).locator('#paper')).toBeVisible({ timeout: 90000 });
    if (mode === 'own') await shot(t, 'BEFORE-teacher-1366-window');
    await setFull(t, true);
    measured['before ' + mode] = await fill(t, tFrame(t), HOLD);
    if (mode === 'own') await shot(t, 'BEFORE-teacher-1366-full-screen');
    if (mode === 'own') for (const [w, h] of [[1920, 1080], [1366, 768]]) {
      await t.setViewportSize({ width: w, height: h }); await t.waitForTimeout(1200);
      oldFit[w] = await fitPage(t, tFrame(t), TF, 'before, Fit page ' + w); await shot(t, 'BEFORE-fit-page-button-teacher-' + w); await pressFit(t, tFrame(t));
    }
    await shot(a, 'BEFORE-boy-1366-' + mode);
    if (mode === 'own') { await t.setViewportSize({ width: 1920, height: 1080 }); await t.waitForTimeout(1200); await shot(t, 'BEFORE-teacher-1920-full-screen'); if (b) await shot(b, 'BEFORE-boy-1920-own'); await t.setViewportSize({ width: 1366, height: 768 }); }
    await setFull(t, false); await stop(t);
  }
  for (const p of [t, ...all]) await p.unroute(BLOCK);

  // ---------- After ----------
  for (const file of ['stand-in', 'Chayei Sarah']) for (const mode of ['own', 'watch']) {
    const what = file + ', ' + mode, real = file !== 'stand-in', tag = (real ? 'real-' : 'standin-') + mode;
    if (real) await openReal(t, mode); else await openFile(t, mode);
    for (const p of all) await expect(bFrame(p).locator('#paper')).toBeVisible({ timeout: 90000 });
    await fills(t, tFrame(t), HOLD, what + ': teacher 1366 window'); if (real) await shot(t, 'AFTER-teacher-1366-window-' + mode);
    for (const p of all) await fills(p, bFrame(p), BOY, what + ': boy ' + p.viewportSize()!.width + ', teacher in a window');
    await setFull(t, true);
    await fills(t, tFrame(t), HOLD, what + ': teacher 1366 full screen'); if (real) await shot(t, 'AFTER-teacher-1366-full-screen-' + mode);
    for (const p of all) { await fills(p, bFrame(p), BOY, what + ': boy ' + p.viewportSize()!.width); if (real) await shot(p, 'AFTER-boy-' + p.viewportSize()!.width + '-' + mode); }

    if (!real) {
      await tapLands(t, tFrame(t), what + ': teacher');
      await typeInBlank(t, tFrame(t), '#blank', 'Avraham', what + ': teacher');
      if (mode === 'own') for (const p of all) { await tapLands(p, bFrame(p), what + ': boy ' + p.viewportSize()!.width); await typeInBlank(p, bFrame(p), '#blank', 'Efron', what + ': boy'); await shot(p, 'AFTER-boy-typed-' + p.viewportSize()!.width); }
      else {
        // One boy gets a turn: his tap on his picture lands on the same spot of the teacher's page.
        await tFrame(t).locator('html').evaluate(e => e.scrollTo(0, 0)); await t.waitForTimeout(800);
        await t.evaluate(() => { const x = document.querySelector('.cpia-names button') as HTMLButtonElement; (window as any).ClassPointerInteractive.setController(x.dataset.key); });
        const turn = async () => { for (const p of all) if (await p.locator('.cpia-catch').isVisible()) return p; return null; };
        await expect.poll(async () => !!(await turn()), { timeout: 20000 }).toBe(true); const p = (await turn())!; await p.waitForTimeout(800);
        const r = (await bFrame(p).locator('#paper').boundingBox())!, count = await tFrame(t).locator('body').evaluate(() => (window as any).__taps.length);
        const y = r.y + r.height * .12; await p.mouse.click(r.x + r.width * .25, y);
        await expect.poll(() => tFrame(t).locator('body').evaluate(() => (window as any).__taps.length), { timeout: 15000 }).toBeGreaterThan(count);
        const [tx, ty] = (await lastTap(tFrame(t)))!; expect(Math.abs(tx - 25), 'boy’s turn: across').toBeLessThan(1); expect(Math.abs(ty - 12), 'boy’s turn: down').toBeLessThan(1);
        await shot(p, 'AFTER-boy-has-a-turn'); await t.evaluate(() => (window as any).ClassPointerInteractive.setController(''));
      }
      // The workbook's own Fit page still shows the whole page, and Fit width fills the screen again.
      await tFrame(t).locator('html').evaluate(e => e.scrollTo(0, 0));
      await tFrame(t).locator('#zoom').click(); await t.waitForTimeout(1200);
      const whole = (await tFrame(t).locator('#paper').boundingBox())!, hold = (await t.locator('#cpInteractive iframe').boundingBox())!;
      const bar = (await tFrame(t).locator('#controls').boundingBox())!;
      expect(whole.y + whole.height, what + ': Fit page shows the whole page').toBeLessThanOrEqual(hold.y + hold.height + 1);
      expect(whole.y, what + ': Fit page: its top is under the buttons').toBeGreaterThanOrEqual(bar.y + bar.height - 1);
      expect(whole.height / (hold.y + hold.height - bar.y - bar.height), what + ': Fit page is as big as the screen allows').toBeGreaterThan(0.93);
      await tapLands(t, tFrame(t), what + ': teacher, Fit page', false);
      if (mode === 'own') await shot(t, 'AFTER-teacher-fit-page-biggest-whole-page');
      await tFrame(t).locator('#zoom').click(); await fills(t, tFrame(t), HOLD, what + ': Fit width again');
    } else if (mode === 'own') {
      // The real file: type in a printed blank on page 7.
      await tFrame(t).locator('#jump').selectOption('7'); await typeInBlank(t, tFrame(t), '#overlay input', 'שרה', what + ': teacher');
      await fills(t, tFrame(t), HOLD, what + ': page 7'); await shot(t, 'AFTER-teacher-typed-on-page-7');
      await bFrame(a).locator('#jump').selectOption('7'); await typeInBlank(a, bFrame(a), '#overlay input', 'Efron', what + ': boy'); await shot(a, 'AFTER-boy-typed-on-page-7');
      await bFrame(a).locator('#overlay input').first().fill('');
      // Its own Fit page button, in full screen: one whole page as big as the screen allows, never the old small size.
      for (const [w, h] of [[1920, 1080], [1366, 768]]) {
        await t.setViewportSize({ width: w, height: h }); await t.waitForTimeout(1500);
        const now = await fitPage(t, tFrame(t), TF, what + ': Fit page ' + w); await shot(t, 'AFTER-fit-page-button-teacher-' + w);
        expect(now / oldFit[w], what + ': Fit page ' + w + ' is bigger than the old small size').toBeGreaterThan(1.05);
        await pressFit(t, tFrame(t)); await fills(t, tFrame(t), HOLD, what + ': Fit width again ' + w); await shot(t, 'AFTER-fit-width-button-again-teacher-' + w);
      }
      await fitPage(a, bFrame(a), BF, what + ': boy, Fit page'); await shot(a, 'AFTER-fit-page-button-boy-1366');
      await pressFit(a, bFrame(a)); await fills(a, bFrame(a), BOY, what + ': boy, Fit width again');
    }

    await t.setViewportSize({ width: 1920, height: 1080 }); await t.waitForTimeout(1500);
    await fills(t, tFrame(t), HOLD, what + ': teacher 1920 full screen'); if (real) await shot(t, 'AFTER-teacher-1920-full-screen-' + mode);
    for (const p of all) await fills(p, bFrame(p), BOY, what + ': boy ' + p.viewportSize()!.width + ', teacher 1920');
    if (!real) await tapLands(t, tFrame(t), what + ': teacher 1920');
    await setFull(t, false); await fills(t, tFrame(t), HOLD, what + ': teacher 1920 window'); if (real && mode === 'own') await shot(t, 'AFTER-teacher-1920-window');
    await t.setViewportSize({ width: 1366, height: 768 }); await t.waitForTimeout(800);
    await fills(t, tFrame(t), HOLD, what + ': back to 1366');
    await stop(t);
  }
  // ---------- A workbook that fits its own page to the window is left alone (the fit that was already live) ----------
  await openFile(t, 'own', selfFitWorkbook, '#page');
  for (const p of all) await expect(bFrame(p).locator('#page')).toBeVisible({ timeout: 90000 });
  for (const [w, h] of [[1366, 768], [1920, 1080]]) for (const full of [false, true]) {
    await t.setViewportSize({ width: w, height: h }); await setFull(t, full); await t.waitForTimeout(1500);
    const at = 'self-fitting workbook, ' + w + (full ? ' full screen' : ' window');
    for (const [p, f, hold] of [[t, tFrame(t), '#cpInteractive iframe'], ...all.map(p => [p, bFrame(p), '#cpIaView iframe'])] as [Page, FrameLocator, string][]) {
      const pg = (await f.locator('#page').boundingBox())!, area = (await f.locator('#area').boundingBox())!, fr = (await p.locator(hold).last().boundingBox())!;
      expect(pg.y + pg.height, at + ': the whole page is on the screen').toBeLessThanOrEqual(fr.y + fr.height + 1);
      expect(pg.height / area.height, at + ': as tall as it was').toBeGreaterThan(0.9);
      expect(await f.locator('html').evaluate(() => innerWidth), at + ': not enlarged').toBe(Math.round(fr.width));
    }
    if (full) await shot(t, 'self-fitting-workbook-unchanged-' + w);
  }
  await setFull(t, false); await t.setViewportSize({ width: 1366, height: 768 }); await stop(t);

  fs.writeFileSync(path.join(SHOTS, 'measured.json'), JSON.stringify(measured, null, 2)); console.log(JSON.stringify(measured));
  await removeStandIns(t);
});
