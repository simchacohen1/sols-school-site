import { test, expect, type BrowserContext, type Page, type CDPSession } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Live Screens with 12 fictional boys on a staging preview: the teacher presses Student Screens and sees every boy's page live,
// the boys click nothing, private fields are masked, boys send nothing when the grid is closed, and the teacher's computer stays light.
//   FTT_LIVESCR_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<ignored staging/test-credentials.local.json>   (teacher account only)
// Needs the 12 fictional boys: node scripts/staging-test-boys.mjs create 12   (and delete 12 after). Their passcodes stay in staging-results/.
const SITE = String(process.env.FTT_LIVESCR_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LIVESCR_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LIVESCR_SHOTS || path.join('staging-results', 'live-screens-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
// On GitHub Actions (students=12) FTT_LIVESCR_BOYS is the run's own boys file, with its own temporary class.
const CI_BOYS = /\.json$/.test(process.env.FTT_LIVESCR_BOYS || '') ? JSON.parse(fs.readFileSync(process.env.FTT_LIVESCR_BOYS!, 'utf8')) : null;
const BOYS_FILE = path.join('staging-results', 'livescr-boys.local.json');
const boys: { id: string; name: string; passcode: string }[] = CI_BOYS ? CI_BOYS.boys : fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')).boys : [];
const HOW_MANY = CI_BOYS ? CI_BOYS.boys.length : Number(process.env.FTT_LIVESCR_BOYS || 12);
test.skip(!SITE || !teacher?.uid || boys.length < HOW_MANY, 'Needs FTT_LIVESCR_PREVIEW, the staging credentials file and the fictional boys.');
test.setTimeout(900000);
test.use({ actionTimeout: 60000 });

let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => {
  if (CI_BOYS) { if (!/^TEST-[A-Z0-9-]+$/.test(CI_BOYS.classId) || ['TEST-ALEF', 'TEST-BEIS'].includes(CI_BOYS.classId)) throw new Error('Use the temporary class only.'); CLASS = CI_BOYS.classId; return; }
  const ids = boys.slice(0, HOW_MANY).flatMap(b => ['--student', b.id]);
  CLASS = helper('create', '--name', 'live-screens', '--teacher', teacher.uid, ...ids).split(/\s+/).pop()!;
});
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS && !CI_BOYS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

// Main-thread busy time of one page, from the browser's own counters (seconds of work).
const busy = async (cdp: CDPSession) => {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const get = (k: string) => metrics.find(m => m.name === k)?.value || 0;
  return { task: get('TaskDuration'), script: get('ScriptDuration'), at: Date.now() };
};
const cpuOver = async (cdp: CDPSession, ms: number) => {
  const a = await busy(cdp); await new Promise(r => setTimeout(r, ms)); const b = await busy(cdp);
  const wall = (b.at - a.at) / 1000;
  return { mainThreadPercentOfOneCore: Math.round(((b.task - a.task) / wall) * 1000) / 10, scriptPercent: Math.round(((b.script - a.script) / wall) * 1000) / 10 };
};
// Whole-browser CPU (teacher + 12 boys together, every process), as percent of ONE core, from the browser's process list.
const browserCpu = async (cdp: CDPSession, ms: number) => {
  const sum = async () => ((await cdp.send('SystemInfo.getProcessInfo' as any)) as any).processInfo.reduce((t: number, p: any) => t + p.cpuTime, 0);
  const a = await sum(), t0 = Date.now(); await new Promise(r => setTimeout(r, ms)); const b = await sum();
  return Math.round(((b - a) / ((Date.now() - t0) / 1000)) * 1000) / 10;
};

test(`Student Screens shows ${HOW_MANY} boys' sols.tools pages live, masked, light, and silent when closed`, async ({ browser }) => {
  const report: Record<string, unknown> = { boys: HOW_MANY, cores: os.cpus().length, cpuModel: os.cpus()[0]?.model };
  const mk = async (w: number, h: number) => { const ctx = await browser.newContext({ viewport: { width: w, height: h } }); contexts.push(ctx); const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };

  // Teacher opens the classroom for the temporary class.
  const t = await mk(1366, 768);
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

  // 12 boys sign in. Nobody clicks Share My Screen.
  const pages: Page[] = [];
  for (const boy of boys.slice(0, HOW_MANY)) {
    const s = await mk(1280, 720); pages.push(s);
    await s.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
    await s.locator('#studentNameInput').fill(boy.name);
    await s.locator('#classPinInput').fill(boy.passcode);
    await s.locator('#studentSignInBtn').click();
    const pick = s.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
    await pick.or(s.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 60000 });
    if (await pick.isVisible()) await pick.click();
    await expect(s.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  }
  await expect.poll(async () => (await t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0)), { timeout: 240000 }).toBeGreaterThanOrEqual(HOW_MANY);

  // Before the grid is open the boys record and send nothing, ; their line is there already.
  await t.waitForTimeout(3000);
  const quiet = await Promise.all(pages.map(p => p.evaluate(() => ({ rec: (window as any).ClassPointerLiveMirrorStudent?.state?.().recording || false, note: !!document.getElementById('cpMirrorNote') }))));
  expect(quiet.every(q => !q.rec && q.note), 'boys are silent before the teacher opens the grid').toBe(true);

  // A private field on one boy's page: it must never reach the teacher.
  await pages[0].evaluate(() => {
    const box = document.createElement('div'); box.style.cssText = 'position:fixed;right:20px;top:90px;background:#fff;padding:8px;border:1px solid #888;z-index:5';
    box.innerHTML = '<input id="livescrPw" type="password" value="SECRETPW123"><br><input id="livescrPin" name="studentPin" value="987654"><br><input id="livescrAnswer" value="plain answer">';
    document.body.appendChild(box);
  });

  // The ONE press: the teacher's existing Student Screens button.
  const teacherCdp = await t.context().newCDPSession(t);
  await teacherCdp.send('Performance.enable');
  const idleBefore = await cpuOver(teacherCdp, 5000);
  await t.getByRole('button', { name: /^Student Screens/ }).click();
  await expect.poll(() => t.locator('.board-tile').count(), { timeout: 60000 }).toBe(HOW_MANY);
  await expect.poll(() => t.evaluate(() => document.querySelectorAll('.board-tile .board-mirror .replayer-wrapper').length), { timeout: 120000 }).toBe(HOW_MANY);
  await t.waitForTimeout(4000);
  await shot(t, `teacher-grid-${HOW_MANY}-boys-live`);
  const note = await pages[0].locator('#cpMirrorNote').boundingBox();
  expect(note, 'the boy sees the small note while the teacher is viewing').not.toBeNull();
  await shot(pages[0], 'boy-sees-note-while-viewed');
  const notes = await Promise.all(pages.map(p => p.locator('#cpMirrorNote').textContent()));
  expect(notes.every(x => /Your teacher or principal may view your SOLS Tools screen\./.test(x || ''))).toBe(true);

  // Privacy: the secret strings are nowhere in the teacher's replay.
  const leaked = await t.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll('.board-mirror iframe').forEach(f => { try { const html = (f as HTMLIFrameElement).contentDocument?.documentElement.outerHTML || ''; if (/SECRETPW123|987654/.test(html)) out.push('leak'); } catch { /* not readable */ } });
    return out;
  });
  expect(leaked, 'password and PIN values never reach the teacher').toEqual([]);

  // Live: a boy's page changes and the teacher's tile follows (small tiles update a few times a second).
  await pages[1].evaluate(() => { document.title = 'x'; const d = document.createElement('div'); d.id = 'livescrMark'; d.textContent = 'LIVE-MARK-ONE'; d.style.cssText = 'position:fixed;left:40%;top:40%;font:700 40px sans-serif;background:#ffeb3b;padding:10px;z-index:5'; document.body.appendChild(d); });
  await t.waitForTimeout(4000);
  console.log('DIAG teacher', JSON.stringify(await t.evaluate(() => ({ n: document.querySelectorAll('.board-mirror iframe').length, count: (window as any).ClassPointerLiveMirror?.count?.(), stats: (window as any).ClassPointerLiveMirror?.stats?.(), txt: Array.from(document.querySelectorAll('.board-mirror iframe')).slice(0,3).map(f => { try { const d = (f as HTMLIFrameElement).contentDocument; return d ? (d.body?.innerText || '').slice(0,120) : 'NO-DOC'; } catch (e) { return 'ERR ' + e; } }) }))));
  console.log('DIAG boy1', JSON.stringify(await pages[1].evaluate(() => ({ st: (window as any).ClassPointerLiveMirrorStudent?.state?.(), mark: !!document.getElementById('livescrMark') }))));
  await expect.poll(() => t.evaluate(() => Array.from(document.querySelectorAll('.board-mirror iframe')).some(f => { try { return /LIVE-MARK-ONE/.test((f as HTMLIFrameElement).contentDocument?.body.innerText || ''); } catch { return false; } })), { timeout: 15000 }).toBe(true);

  // Teacher CPU: grid open, 12 boys quiet, then 12 boys busy (mouse + scrolling in every page).
  const gridIdle = await cpuOver(teacherCdp, 15000);
  const busyTimer = (async () => { for (let i = 0; i < 80; i++) { await Promise.all(pages.map((p, k) => p.mouse.move(100 + ((i * 37 + k * 50) % 900), 100 + ((i * 23 + k * 40) % 500)).catch(() => undefined))); await t.waitForTimeout(150); } })();
  const gridBusy = await cpuOver(teacherCdp, 12000);
  await busyTimer;
  const browserAll = await browserCpu(await browser.newBrowserCDPSession(), 8000);

  // Click a boy: his page large and smooth.
  await t.locator('.board-tile').first().click();
  await expect.poll(() => t.evaluate(() => !!document.querySelector('.board-mirror-large .replayer-wrapper')), { timeout: 60000 }).toBe(true);
  await t.waitForTimeout(3000);
  await shot(t, 'teacher-one-boy-large');
  const levels = await Promise.all(pages.map(p => p.evaluate(() => (window as any).ClassPointerLiveMirrorStudent?.state?.().level)));
  expect(levels.filter(l => l === 'full').length, 'only the opened boy is full').toBe(1);
  expect(levels.filter(l => l === 'light').length).toBe(HOW_MANY - 1);
  const oneLarge = await cpuOver(teacherCdp, 12000);
  await t.getByRole('button', { name: /Back to gallery/ }).click();

  // The boy's own computer: how busy is his page while it is mirrored (light) vs not.
  const boyCdp = await pages[2].context().newCDPSession(pages[2]);
  await boyCdp.send('Performance.enable');
  const boyMirrored = await cpuOver(boyCdp, 10000);

  // Closing the grid: every boy goes quiet and his line stays.
  await t.getByRole('button', { name: /^My Whiteboard/ }).first().click();
  await expect.poll(async () => (await Promise.all(pages.map(p => p.evaluate(() => (window as any).ClassPointerLiveMirrorStudent?.state?.().recording || !document.getElementById('cpMirrorNote'))))).some(Boolean), { timeout: 40000 }).toBe(false);
  await shot(pages[0], 'boy-line-stays-after-grid-closed');
  const boyQuiet = await cpuOver(boyCdp, 10000);
  const idleAfter = await cpuOver(teacherCdp, 5000);

  Object.assign(report, { teacher: { idleBeforeGrid: idleBefore, gridOpenBoysQuiet: gridIdle, gridOpenBoysBusy: gridBusy, oneBoyLarge: oneLarge, idleAfterClose: idleAfter }, wholeBrowserAllPagesPercentOfOneCore: browserAll, boy: { whileMirroredLight: boyMirrored, notMirrored: boyQuiet } });
  fs.writeFileSync(path.join(SHOTS, 'cpu-report.json'), JSON.stringify(report, null, 2));
  console.log('LIVE SCREENS CPU REPORT ' + JSON.stringify(report));
});
