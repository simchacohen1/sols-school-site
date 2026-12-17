import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Live bug 17 Dec 2026: the teacher shared from a Class Pointer tab that only watches, and no boy saw the whiteboard or the Interactive
// ("0/9 see it"). The rule: the tab that SHARES runs the lesson, the other one shows Student Screens, whichever was opened first.
//   1. Student Screens is opened first. Whiteboard in the second tab: no question, the lesson moves there, both boys see the board, and the
//      first tab goes on showing Student Screens;
//   2. the Interactive there: 2/2 see it, while the first tab leaves Student Screens, opens it again and is refreshed: never less than 2/2;
//   3. Whiteboard in the watching tab while the other shares: he is asked, and Cancel changes nothing;
//   4. the sharing tab is refreshed: the boys come back and Student Screens reconnects by itself (with PR 1437);
//   5. the teaching tab is CLOSED and only the watching tab is left (what happened live at 11:19): sharing there reaches both boys;
//   6. a boy on a closed activity sees the lock, and the teacher's page knows it is closed.
// Run on GitHub (Staging browser tests): FTT_TEACHHERE_PREVIEW / _BOYS / _CLASS / _SHOTS are filled in by the run.
const SITE = String(process.env.FTT_TEACHHERE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TEACHHERE_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_TEACHHERE_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_TEACHHERE_BOYS, 'utf8')) as { classId: string; className?: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_TEACHHERE_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_TEACHHERE_SHOTS || path.join('staging-results', 'teach-here-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !teacher || boys.length < 2 || !CLASS, 'NOT VERIFIED: needs the preview, the staging credentials and 2 fresh boys in a temporary class.');
test.setTimeout(15 * 60 * 1000);
test.use({ actionTimeout: 60000 });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

// The staging sign-in function does not answer a preview address (see class-pointer-auto-open.spec.ts): relay only it.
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
  const ctx = await browser.newContext({ viewport: size }); contexts.push(ctx);
  const page = await ctx.newPage(); page.on('dialog', d => d.accept().catch(() => undefined));
  await relaySignIn(page); return page;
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
const owns = (p: Page) => p.evaluate(() => { const w = window as any; return w.ClassPointerBridge?.started?.() === true && w.ClassPointerTeacherTabs?.isCompanion?.() === false; }).catch(() => false);
const companion = (p: Page) => p.evaluate(() => (window as any).ClassPointerTeacherTabs?.isCompanion?.() === true).catch(() => false);
const joined = (p: Page) => p.evaluate(() => new Set(Array.from((window as any).ClassPointerBridge?.presence?.().values() || []).filter((m: any) => m.connection?.open).map((m: any) => m.studentId)).size).catch(() => 0);
// The teacher's picture is really on the boy's screen: the lesson is up and its video has a picture.
const seesLesson = (p: Page) => p.evaluate(() => { const o = document.getElementById('fttTeacherLessonOverlay'), v = o?.querySelector('video'); return !!o && o.getBoundingClientRect().width > 0 && !!v && v.videoWidth > 0; }).catch(() => false);

test('one tab shares, the other shows Student Screens, and the boys follow the one that shares', async ({ browser }) => {
  const screens = await newPage(browser);
  await screens.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await screens.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await screens.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  const classroom = `${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`;
  const live = () => screens.locator('.board-tile .board-mirror .replayer-wrapper').count();

  // 1. Student Screens first, as Teacher Home opens it; then a second tab to share from.
  await screens.goto(classroom + '&view=screens', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => owns(screens), { timeout: 180000 }).toBe(true);
  const kids: Page[] = [];
  for (const boy of boys) { const s = await newPage(browser, { width: 1280, height: 720 }); await signInBoy(s, boy); kids.push(s); }
  await expect.poll(() => joined(screens), { timeout: 300000, message: 'both boys join' }).toBe(2);
  await expect.poll(live, { timeout: 120000 }).toBe(2);
  const share = await screens.context().newPage(); share.on('dialog', d => d.accept().catch(() => undefined));
  await share.goto(classroom, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => companion(share), { timeout: 60000 }).toBe(true);
  const from = Date.now();
  await share.locator('[data-source="openWhiteboard"]').click();
  await expect.poll(() => owns(share), { timeout: 60000, message: 'the sharing tab runs the lesson' }).toBe(true);
  await expect(share.locator('#cpTeachHere'), 'no question').toHaveCount(0);
  await expect.poll(() => joined(share), { timeout: 120000, message: 'both boys follow by themselves' }).toBe(2);
  console.log('both boys followed', Math.round((Date.now() - from) / 1000), 'seconds after the click');
  await share.getByRole('button', { name: /Show to students/ }).first().click();
  for (const [i, s] of kids.entries()) await expect.poll(() => seesLesson(s), { timeout: 90000, message: 'boy ' + (i + 1) + ' sees the whiteboard' }).toBe(true);
  await expect.poll(() => companion(screens), { timeout: 60000, message: 'the first tab only watches now' }).toBe(true);
  await expect.poll(live, { timeout: 120000, message: 'Student Screens is live there again' }).toBe(2);
  await expect(screens.locator('#cpTakenOverNotice:visible')).toHaveCount(0);
  for (const [i, s] of kids.entries()) expect(await seesLesson(s), 'boy ' + (i + 1) + ' still sees the whiteboard').toBe(true);
  await screens.waitForTimeout(2000);
  await shot(share, 'sharing-tab-whiteboard'); await shot(screens, 'other-tab-student-screens-same-moment'); await shot(kids[0], 'boy1-sees-the-whiteboard'); await shot(kids[1], 'boy2-sees-the-whiteboard');

  // 2. The Interactive, with the watching tab doing everything it can.
  await share.evaluate(() => { void (window as any).ClassPointerInteractive.open({ html: '<!doctype html><title>Pesukim</title><body><h1>Parsha workbook test page</h1><button>Next</button></body>', name: 'Workbook test', mode: 'own' }); });
  const pill = share.locator('#cpiaSee');
  await expect(pill).toHaveText('✓ 2/2 see it', { timeout: 120000 });
  const tabButton = (name: string) => screens.locator(`.cp-workspace-tab[data-workspace="${name}"]`);
  const steady = async (what: string) => {
    for (let i = 0; i < 16; i++) { expect(await pill.textContent(), what + ': the boys keep seeing it').toBe('✓ 2/2 see it'); await share.waitForTimeout(500); }
    expect(await owns(share), what + ': the sharing tab stays in charge').toBe(true);
  };
  await tabButton('teach').click(); await steady('left Student Screens');
  await tabButton('screens').click(); await steady('opened Student Screens');
  await screens.goto(classroom + '&view=screens', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => companion(screens), { timeout: 60000 }).toBe(true);
  await expect.poll(live, { timeout: 120000, message: 'after a refresh it opens on Student Screens by itself' }).toBe(2);
  await steady('refreshed');
  await shot(share, 'sharing-tab-interactive-2-of-2'); await shot(screens, 'other-tab-student-screens-during-interactive'); await shot(kids[0], 'boy1-sees-the-interactive');

  // 3. Sharing from the watching tab while the other one shares: asked first.
  await tabButton('teach').click();
  await screens.locator('[data-source="openWhiteboard"]').click();
  await expect(screens.locator('#cpTeachHere')).toBeVisible();
  await shot(screens, 'watching-tab-is-asked-first');
  await screens.locator('#cpTeachHere').getByRole('button', { name: 'Cancel' }).click();
  await steady('Cancel');

  // 4. The SHARING tab is refreshed: it runs the lesson again, the boys come back, and Student Screens reconnects with nobody touching it.
  await tabButton('screens').click();
  await expect.poll(live, { timeout: 60000 }).toBe(2);
  await screens.evaluate(() => { (window as any).__same = true; });
  await share.reload({ waitUntil: 'domcontentloaded' });
  await expect.poll(() => owns(share), { timeout: 90000, message: 'the refreshed tab runs the lesson again' }).toBe(true);
  await expect.poll(() => joined(share), { timeout: 120000, message: 'both boys are back' }).toBe(2);
  await expect.poll(() => joined(screens), { timeout: 60000, message: 'Student Screens has both boys again' }).toBe(2);
  await expect.poll(async () => { const t = await screens.locator('.board-tile').allInnerTexts(); return t.length === 2 && !t.some(x => /Reconnecting|another tab or app|Old picture/.test(x)); }, { timeout: 90000, message: 'both tiles are live again' }).toBe(true);
  expect(await screens.evaluate(() => (window as any).__same), 'the Student Screens tab was not refreshed').toBe(true);
  expect(await companion(screens), 'and it still only watches').toBe(true);
  await shot(screens, 'student-screens-back-after-sharing-tab-was-refreshed');

  // 5. The teaching tab is closed. One Class Pointer tab is left, and it was only watching: what he shares there reaches the boys.
  await share.close();
  await expect.poll(() => joined(screens), { timeout: 30000 }).toBe(0);
  await tabButton('teach').click();
  await screens.evaluate(() => { void (window as any).ClassPointerInteractive.open({ html: '<!doctype html><title>Pesukim</title><body><h1>Parsha workbook test page</h1></body>', name: 'Workbook test', mode: 'own' }); });
  await expect.poll(() => owns(screens), { timeout: 30000, message: 'the only tab left runs the lesson' }).toBe(true);
  await expect(screens.locator('#cpTeachHere'), 'no question').toHaveCount(0);
  await expect(screens.locator('#cpiaSee')).toHaveText('✓ 2/2 see it', { timeout: 120000 });
  await shot(screens, 'only-one-tab-left-interactive-2-of-2'); await shot(kids[0], 'boy1-sees-it-from-the-only-tab');
  await screens.evaluate(() => (window as any).ClassPointerInteractive.stop?.(true));
  await screens.locator('[data-source="openWhiteboard"]').click();
  await screens.getByRole('button', { name: /Show to students/ }).first().click();
  for (const [i, s] of kids.entries()) await expect.poll(() => seesLesson(s), { timeout: 90000, message: 'boy ' + (i + 1) + ' sees the whiteboard from the only tab' }).toBe(true);
  await shot(screens, 'only-one-tab-left-whiteboard'); await shot(kids[1], 'boy2-sees-the-whiteboard-from-the-only-tab');

  // 6. An activity that is closed for the class: the boy is behind the lock and the teacher's page knows.
  await kids[0].goto(SITE + '/shorashim/index.html', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => kids[0].evaluate(() => (window as any).B3GameGate?.isLocked?.()), { timeout: 60000, message: 'Shorashim is closed for this class' }).toBe(true);
  await expect.poll(() => screens.evaluate(() => Array.from((window as any).ClassPointerBridge.presence().values()).some((m: any) => m.closed === true && /Shorashim/i.test(m.activity))), { timeout: 60000 }).toBe(true);
  await shot(kids[0], 'boy1-closed-shorashim-shows-the-lock');
});
