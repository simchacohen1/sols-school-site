import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Owner, 13 Dec (live, Interactive Workbook, B3 ET, page 7): in full screen the workbook page was cut off under the bottom
// toolbar, even after its own Fit page; in a normal window six rows sat above the page. A stand-in workbook (title bar, PDF
// toolbar with Fit page, hint line, one tall page that fits itself to its window, like a typical workbook file) is opened as an
// Interactive. Checked at 1366x768 and 1920x1080, normal window and full screen:
//  - normal window: only two rows above the activity (the main bar, and the tabs row holding the Interactive control line);
//  - full screen: the activity ends above the bottom toolbar, and after Fit page the whole page is on screen above it;
//  - no button of the top bar, the tabs row or the control line is cut off or off the screen.
//   FTT_IAFIT_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_IAFIT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_IAFIT_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_IAFIT_SHOTS || path.join('staging-results', 'interactive-fit-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boy = credentials?.studentAccounts.find((a: any) => a.classId === 'TEST-ALEF' && a.name === 'Test Student A1') as any;
test.skip(!SITE || !teacher?.uid || !boy, 'Needs FTT_IAFIT_PREVIEW and the fictional staging credentials file.');
test.setTimeout(480000);

// On GitHub Actions the run makes the temporary class (FTT_IAFIT_CLASS); locally this spec makes its own.
const CI_CLASS = String(process.env.FTT_IAFIT_CLASS || '');
let CLASS = CI_CLASS;
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { if (!CI_CLASS) CLASS = helper('create', '--name', 'ia-fit', '--student', 'test_student_alef', '--teacher', teacher.uid).split(/\s+/).pop()!; });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS && !CI_CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const STAMP = 'IA fit test ' + Date.now();

// The stand-in workbook: three bars on top, then a US-letter page that Fit page fits whole into the room left in its window.
const WORKBOOK = `<!doctype html><html><head><meta charset="utf-8"><title>Workbook</title><style>
html,body{margin:0;height:100%;font:15px system-ui,sans-serif}body{display:flex;flex-direction:column}
#t{background:#1e3a8a;color:#fff;padding:8px 12px;font-weight:800}#tb{display:flex;gap:8px;padding:6px 12px;background:#e2e8f0}
#tb button{padding:6px 12px}#hint{padding:3px 12px;background:#fef9c3;font-size:13px}
#area{flex:1;min-height:0;overflow:auto;background:#64748b;display:flex;justify-content:center;align-items:flex-start}
#page{background:#fff;border:10px solid #2563eb;box-sizing:border-box;position:relative;flex:none}
#page b{position:absolute;left:0;right:0;text-align:center;font-size:28px}#top{top:8px}#bot{bottom:8px}
</style></head><body><div id="t">Interactive Workbook · B3 ET</div>
<div id="tb"><button id="prev">◀</button><span id="pg">Page 7</span><button id="next">▶</button><button id="out">−</button><button id="in">+</button><button id="fit">Fit page</button></div>
<div id="hint">Tap an answer box to type. Use Fit page to see the whole page.</div>
<div id="area"><div id="page"><b id="top">TOP of page 7</b><b id="bot">BOTTOM of page 7</b></div></div>
<script>
var z=1,mode='fit',area=document.getElementById('area'),page=document.getElementById('page');
function fitSize(){var w=area.clientWidth-16,h=area.clientHeight-16;return Math.max(50,Math.min(w,h/(11/8.5)))}
function draw(){var w=mode==='fit'?fitSize():fitSize()*z;page.style.width=w+'px';page.style.height=(w*11/8.5)+'px';page.style.margin='8px'}
document.getElementById('fit').onclick=function(){mode='fit';z=1;draw();area.scrollTop=0};
document.getElementById('in').onclick=function(){mode='zoom';z*=1.5;draw()};
document.getElementById('out').onclick=function(){mode='zoom';z/=1.5;draw()};
addEventListener('resize',function(){if(mode==='fit')draw()});draw();
</script></body></html>`;

async function newPage(width: number, height: number, browser: any) {
  const ctx = await browser.newContext({ viewport: { width, height } }); contexts.push(ctx);
  const p = await ctx.newPage(); p.on('dialog', (d: any) => d.accept().catch(() => undefined)); return p as Page;
}
async function openTeacher(t: Page) {
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openInteractive"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 90000 }).toBe(true);
}
async function signInBoy(p: Page) {
  await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await p.locator('#studentNameInput').fill(boy.name);
  await p.locator('#classPinInput').fill(boy.passcode);
  await p.locator('#studentSignInBtn').click();
  const pick = p.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(p.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

// Rows of controls above the activity: distinct lines of visible buttons/tabs/bars between the window top and the frame.
const layout = (t: Page) => t.evaluate(() => {
  const frame = document.querySelector('#cpInteractive iframe') as HTMLElement;
  const f = frame.getBoundingClientRect();
  const vis = (el: Element) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const ctrls = Array.from(document.querySelectorAll('button,a,select,[role="tab"],#connectionStatus,.cpia-note')).filter(el => vis(el) && el.getBoundingClientRect().bottom <= f.top + 1 && !(el as HTMLElement).closest('#fttAnnotate,.cp-topmenu,dialog'));
  const rows: number[] = [];
  for (const el of ctrls) { if (!(el.textContent || '').trim() && (el.id === 'connectionStatus' || el.classList.contains('cpia-note'))) continue; const c = (el.getBoundingClientRect().top + el.getBoundingClientRect().bottom) / 2; if (!rows.some(r => Math.abs(r - c) < 14)) rows.push(c); }
  // Anything cut off: outside the window, or clipped by its own bar (the bars hide what does not fit).
  const cut: string[] = [];
  for (const el of Array.from(document.querySelectorAll('.cp-topbar button,.cp-topbar a,.cp-topbar select,.cp-tabs-row button,#cpInteractive .cpia-bar button,.cp-tabs-row .cpia-bar button'))) {
    if (!vis(el)) continue; const r = el.getBoundingClientRect();
    const bar = (el as HTMLElement).closest('.cpia-bar,.cp-topbar,.cp-tabs-row') as HTMLElement; const b = bar.getBoundingClientRect();
    const inNames = (el as HTMLElement).closest('.cpia-names'); // boy names scroll sideways in their own strip
    if (r.left < -1 || r.right > innerWidth + 1 || (!inNames && (r.right > b.right + 1 || r.left < b.left - 1))) cut.push((el.id || el.textContent || '').trim().slice(0, 30));
  }
  const tools = (window as any).FTTAnnotate?.actionsRect?.();
  return { rows: rows.length, frame: { top: f.top, bottom: f.bottom, height: f.height }, tools: tools ? { top: tools.top, bottom: tools.bottom } : null, cut, inline: document.body.classList.contains('cp-ia-inline'), w: innerWidth, h: innerHeight };
});
const pageBox = async (t: Page) => (await t.frameLocator('#cpInteractive iframe').locator('#page').boundingBox())!;
const fitPage = (t: Page) => t.frameLocator('#cpInteractive iframe').locator('#fit').click();
const enterFull = async (t: Page) => {
  await t.evaluate(() => (document.getElementById('fullScreenLesson') as HTMLButtonElement).click());
  await expect.poll(() => t.evaluate(() => document.getElementById('stage')!.classList.contains('lesson-fullscreen') || !!document.fullscreenElement), { timeout: 10000 }).toBe(true);
  await t.waitForTimeout(1500);
};
const leaveFull = async (t: Page) => {
  await t.evaluate(async () => { const b = document.getElementById('exitFullScreenLesson') as HTMLButtonElement | null; if (b && !b.hidden) b.click(); else if (document.fullscreenElement) await document.exitFullscreen(); });
  await t.waitForTimeout(1200);
};

async function checkNormal(t: Page, what: string) {
  const l = await layout(t);
  expect(l.inline, what + ': the Interactive control line sits in the tabs row').toBe(true);
  expect(l.rows, what + ': at most two rows above the activity').toBeLessThanOrEqual(2);
  expect(l.cut, what + ': no button cut off').toEqual([]);
  await fitPage(t);
  const p = await pageBox(t);
  expect(p.y + p.height, what + ': the whole page is on screen').toBeLessThanOrEqual(l.frame.bottom + 1);
  if (l.tools) expect(p.y + p.height, what + ': above the bottom toolbar').toBeLessThanOrEqual(l.tools.top + 1);
  return { l, p };
}
async function checkFull(t: Page, what: string) {
  await enterFull(t);
  const l = await layout(t);
  expect(l.inline, what + ': in full screen the control line is on top of the activity').toBe(false);
  expect(l.cut, what + ': no button cut off').toEqual([]);
  expect(l.tools, what + ': the bottom toolbar is there').not.toBeNull();
  expect(l.frame.bottom, what + ': the activity ends above the bottom toolbar').toBeLessThanOrEqual(l.tools!.top + 1);
  await fitPage(t);
  await t.waitForTimeout(400);
  const p = await pageBox(t);
  expect(p.y + p.height, what + ': after Fit page the whole page is above the bottom toolbar').toBeLessThanOrEqual(l.tools!.top + 1);
  expect(p.y, what + ': and its top is on screen').toBeGreaterThanOrEqual(0);
  return { l, p };
}

test('Interactive workbook: two rows above the page, and in full screen the whole page fits above the bottom toolbar (1366x768, 1920x1080)', async ({ browser }) => {
  const t = await newPage(1366, 768, browser);
  const s = await newPage(1366, 768, browser);
  await openTeacher(t);
  await signInBoy(s);
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 180000 }).toBeGreaterThanOrEqual(1);

  const chooser = t.waitForEvent('filechooser');
  await t.locator('[data-source="openInteractive"]').click();
  await (await chooser).setFiles({ name: STAMP + '.html', mimeType: 'text/html', buffer: Buffer.from(WORKBOOK) });
  const d = t.locator('#cpiaChoose'); await expect(d).toBeVisible({ timeout: 30000 }); await d.locator('[data-mode="watch"]').click();
  await expect(t.locator('#cpInteractive')).toBeVisible({ timeout: 30000 });
  await expect(t.frameLocator('#cpInteractive iframe').locator('#page')).toBeVisible({ timeout: 30000 });
  await t.waitForTimeout(1500);

  // 1366x768, normal window, then full screen.
  const a = await checkNormal(t, '1366x768 window');
  await shot(t, 'teacher-1366x768-two-rows-above-the-workbook');
  const af = await checkFull(t, '1366x768 full screen');
  expect(af.p.height, 'full screen shows the page bigger than the window').toBeGreaterThan(a.p.height);
  await shot(t, 'teacher-1366x768-full-screen-whole-page-above-toolbar');
  // Zoom in inside the workbook still works, and Fit page brings the whole page back.
  await t.frameLocator('#cpInteractive iframe').locator('#in').click();
  await shot(t, 'teacher-1366x768-full-screen-zoomed-in');
  await fitPage(t);
  const back = await pageBox(t);
  expect(back.y + back.height).toBeLessThanOrEqual(af.l.tools!.top + 1);
  await leaveFull(t);
  expect((await layout(t)).inline, 'back in the window: the control line returns to the tabs row').toBe(true);

  // 1920x1080, normal window, then full screen.
  await t.setViewportSize({ width: 1920, height: 1080 });
  await t.waitForTimeout(1500);
  await checkNormal(t, '1920x1080 window');
  await shot(t, 'teacher-1920x1080-two-rows-above-the-workbook');
  await checkFull(t, '1920x1080 full screen');
  await shot(t, 'teacher-1920x1080-full-screen-whole-page-above-toolbar');
  await leaveFull(t);

  // The boy still sees the activity.
  await expect(s.locator('#cpIaView')).toBeVisible({ timeout: 60000 });
  await shot(s, 'boy-sees-the-workbook');

  // Close it and remove the test file from the teacher's My files.
  await t.locator('#cpInteractive .cpia-stop, .cp-tabs-row .cpia-stop').first().click();
  await expect(t.locator('#cpInteractive')).toBeHidden({ timeout: 20000 });
  expect(await t.evaluate(() => document.body.classList.contains('cp-ia-inline')), 'the tabs row is back to normal').toBe(false);
  await t.evaluate(async (stamp) => {
    const fb = (window as any).firebase, uid = fb.auth().currentUser.uid, prefix = (window as any).FTTSavedWorkCore.teacherPrefix(uid);
    const found = await fb.storage().ref(prefix).listAll();
    for (const ref of found.items) { if (!ref.name.endsWith('.json')) continue; const m = await ref.getMetadata(); if (m.customMetadata?.kind === 'interactive' && String(m.customMetadata?.displayName || '').startsWith(stamp)) await ref.delete(); }
  }, 'IA fit test ');
});
