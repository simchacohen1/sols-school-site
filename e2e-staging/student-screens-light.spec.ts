import { test, expect, chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Class Pointer "Student Screens" must be light on the teacher's computer:
//  - grid: every boy's screen light (about 480p, about 3 pictures a second), asked of the BOY's computer;
//  - click a screen: only that one goes full quality, the others stay light;
//  - Student Screens closed (or the browser tab hidden): nothing is sent.
// The same spec measures the teacher browser's CPU and memory (all of its processes) in each phase, so it can be run
// against the old build (FTT_LIGHT_EXPECT=record) and the new one (FTT_LIGHT_EXPECT=light) and the results compared.
// Runs on a preview channel of fun-torah-tools-staging with fictional TEST-ALEF accounts only.
//   FTT_LIGHT_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_LIGHT_LABEL=before|after     FTT_LIGHT_EXPECT=record|light
//   FTT_LIGHT_BOYS=6                 FTT_STAGING_CREDENTIALS_FILE=<ignored credentials file>
//   FTT_LIGHT_CLASS=TEST-ALEF|TEST-BEIS (use TEST-BEIS when other sessions are using TEST-ALEF: one lesson per class)
//   FTT_LIGHT_EXTRA_BOYS_FILE=<ignored json [{"name","passcode"}] with more fictional boys of that class>
// Windows only for the CPU/memory numbers (it reads the process table with PowerShell).
const SITE = String(process.env.FTT_LIGHT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LIGHT_PREVIEW must be a fun-torah-tools-staging address.');
const LABEL = process.env.FTT_LIGHT_LABEL || 'run';
const EXPECT_LIGHT = process.env.FTT_LIGHT_EXPECT === 'light';
const WANT = Number(process.env.FTT_LIGHT_BOYS || 6);
const SHOTS = process.env.FTT_LIGHT_SHOTS || path.join('staging-results', 'student-screens-light-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const CLASS = process.env.FTT_LIGHT_CLASS || 'TEST-ALEF';
const CLASS_NAME = CLASS === 'TEST-BEIS' ? 'Test Class Beis' : 'Test Class Alef';
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === CLASS);
const extra: { name: string; passcode: string }[] = process.env.FTT_LIGHT_EXTRA_BOYS_FILE && fs.existsSync(process.env.FTT_LIGHT_EXTRA_BOYS_FILE)
  ? JSON.parse(fs.readFileSync(process.env.FTT_LIGHT_EXTRA_BOYS_FILE, 'utf8')) : [];
const boys = [...(credentials?.studentAccounts || []).filter(s => s.classId === CLASS), ...extra].slice(0, WANT);
test.skip(!SITE || !teacherAccount || boys.length < WANT, 'Needs FTT_LIGHT_PREVIEW, the fictional credentials and ' + WANT + ' fictional TEST-ALEF boys.');
test.setTimeout(1500000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, LABEL + '-' + String(n).padStart(2, '0') + '-' + name + '.png') }); };

// A moving 1920x1080 picture stands in for the screen the browser would ask the boy to choose (the real picker asks for
// up to 8 pictures a second, which is what this hands over).
const FAKE_SCREEN = () => {
  Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
    configurable: true,
    value: async () => {
      const canvas = document.createElement('canvas'); canvas.width = 1920; canvas.height = 1080;
      const ctx = canvas.getContext('2d')!; let f = 0;
      const paint = () => {
        f++;
        ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, 0, 1920, 1080);
        for (let i = 0; i < 60; i++) { ctx.fillStyle = `hsl(${(f * 9 + i * 23) % 360} 70% 55%)`; ctx.fillRect((i * 97 + f * 31) % 1700, (i * 53 + f * 17) % 900, 220, 120); }
        ctx.fillStyle = '#0f172a'; ctx.font = '64px sans-serif'; ctx.fillText('Student screen ' + f, 120, 160);
      };
      paint(); setInterval(paint, 130);
      return canvas.captureStream(8);
    },
  });
};

async function newStudentPage(browser: Browser, contexts: BrowserContext[]) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  contexts.push(ctx);
  await ctx.addInitScript(FAKE_SCREEN);
  return ctx.newPage();
}
async function signIn(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const alef = page.getByRole('button', { name: CLASS_NAME, exact: true });
  await alef.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ state: 'visible', timeout: 45000 });
  if (await alef.isVisible()) await alef.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const connected = (page: Page) => page.waitForFunction(() => (window as any).ClassPointerLinkStatus?.kind === 'ok', null, { timeout: 90000 });

// ---- Teacher browser: its own Chrome with a unique profile folder, so every one of its processes can be found ----
const TAG = 'ftt-light-' + process.pid + '-' + Date.now();
type Proc = { cpuSeconds: number; workingSetMB: number; privateMB: number; processes: number };
let teacherPids: number[] = [];
function findTeacherPids() {
  // The teacher's browser and every process it started (renderers, GPU, network...), found by walking the process tree
  // down from the process whose command line carries this run's own profile folder. Done once: it is slow.
  const script = `$all = Get-CimInstance Win32_Process; $ids = @{}; ` +
    `$all | Where-Object { $_.CommandLine -like '*${TAG}*' } | ForEach-Object { $ids[[int]$_.ProcessId] = $true }; ` +
    `do { $n = $ids.Count; $all | Where-Object { $ids.ContainsKey([int]$_.ParentProcessId) } | ForEach-Object { $ids[[int]$_.ProcessId] = $true } } while ($ids.Count -gt $n); ` +
    `Write-Output (($ids.Keys | Sort-Object) -join ',')`;
  teacherPids = execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim().split(',').filter(Boolean).map(Number);
  console.log('STEP teacher browser processes found:', teacherPids.length);
}
function teacherProcesses(): Proc & { at: number } {
  const script = `$p = Get-Process -Id ${teacherPids.join(',')} -ErrorAction SilentlyContinue; ` +
    `Write-Output ('{0}|{1}|{2}|{3}' -f ($p | Measure-Object -Property CPU -Sum).Sum, (($p | Measure-Object -Property WorkingSet64 -Sum).Sum / 1MB), (($p | Measure-Object -Property PrivateMemorySize64 -Sum).Sum / 1MB), @($p).Count)`;
  const out = execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim().split('|').map(Number);
  return { cpuSeconds: out[0], workingSetMB: out[1], privateMB: out[2], processes: out[3], at: Date.now() };
}
const tileStats = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll<HTMLVideoElement>('#boardsView .board-tile video')).map(v => ({
  w: v.videoWidth, h: v.videoHeight, frames: (v.getVideoPlaybackQuality?.().totalVideoFrames ?? 0),
})));
type Phase = { name: string; seconds: number; cpuPercentOfOneCore: number; workingSetMB: number; privateMB: number; processes: number; tiles: { w: number; h: number; fps: number }[] };
async function measure(page: Page, name: string, seconds: number): Promise<Phase> {
  const a = teacherProcesses(), s1 = await tileStats(page), t0 = Date.now();
  await page.waitForTimeout(seconds * 1000);
  const s2 = await tileStats(page), t1 = Date.now(), b = teacherProcesses(), secs = (t1 - t0) / 1000, cpuSecs = (b.cpuSeconds - a.cpuSeconds) * (secs / ((b.at - a.at) / 1000));
  const phase: Phase = {
    name, seconds: Math.round(secs), cpuPercentOfOneCore: Math.round((cpuSecs / secs) * 1000) / 10,
    workingSetMB: Math.round(b.workingSetMB), privateMB: Math.round(b.privateMB), processes: b.processes,
    tiles: s2.map((t, i) => ({ w: t.w, h: t.h, fps: Math.round(((t.frames - (s1[i]?.frames ?? 0)) / secs) * 10) / 10 })),
  };
  console.log('PHASE', LABEL, JSON.stringify(phase));
  return phase;
}

test(`Student Screens is light on the teacher's computer with ${WANT} boys sharing (${LABEL})`, async ({ browser }) => {
  const contexts: BrowserContext[] = [];
  const profile = path.join(os.tmpdir(), TAG);
  const teacherCtx = await chromium.launchPersistentContext(profile, { headless: true, viewport: { width: 1600, height: 1000 } });
  try {
    const teacher = teacherCtx.pages()[0] || await teacherCtx.newPage();
    await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
    await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
    await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
    await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(teacher.getByRole('button', { name: /^Student Screens/ })).toBeVisible({ timeout: 60000 });
    await expect.poll(() => teacher.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

    // The boys come in on different student pages, as in a real class.
    const pagesFor = ['/rashi-letters/student.html', '/daily-checklist/index.html', '/weekly-quiz/practice.html'];
    const students: Page[] = [];
    for (const [i, boy] of boys.entries()) {
      const page = await newStudentPage(browser, contexts);
      await signIn(page, boy); console.log('STEP signed in', boy.name);
      await page.goto(SITE + pagesFor[i % pagesFor.length], { waitUntil: 'domcontentloaded' });
      students.push(page);
    }
    for (const page of students) await connected(page);
    console.log('STEP all boys connected to class');

    await teacher.getByRole('button', { name: /^Student Screens/ }).click();
    for (const [i, page] of students.entries()) {
      const start = page.locator('#fttActivityScreenShare button', { hasText: /Share My Screen/ }).first();
      await expect(start).toBeVisible({ timeout: 60000 });
      const popup = page.context().waitForEvent('page', { timeout: 15000 }).catch(() => null);
      await start.click();
      const opened = await popup; if (opened) await opened.waitForLoadState('domcontentloaded');
      await expect(page.locator('#fttActivityScreenShare button').first()).toContainText('Sharing · Stop', { timeout: 60000 });
      console.log('boy', i + 1, 'sharing');
    }
    const videos = teacher.locator('#boardsView .board-tile video');
    await expect.poll(async () => (await tileStats(teacher)).filter(t => t.w > 0).length, { timeout: 120000 }).toBe(WANT);
    await shot(teacher, 'teacher-grid-with-boys-sharing');

    findTeacherPids();
    const phases: Phase[] = [];
    // 1. The grid.
    await teacher.waitForTimeout(8000);
    phases.push(await measure(teacher, 'grid (all screens small)', 25));
    await shot(teacher, 'teacher-grid-measured');

    // 2. One screen opened large.
    await teacher.locator('#boardsView .board-tile').first().click();
    await teacher.waitForTimeout(8000);
    const focusStats = await teacher.evaluate(() => {
      const v = document.querySelector<HTMLVideoElement>('#boardsView .boards-screen video, #boardsView video:not([hidden])');
      return v ? { w: v.videoWidth, h: v.videoHeight } : null;
    });
    console.log('large view picture', JSON.stringify(focusStats));
    const largeBefore = await teacher.evaluate(() => { const v = Array.from(document.querySelectorAll<HTMLVideoElement>('#boardsView video')).find(x => x.offsetParent && x.closest('.boards-focus, [class*="focus"]')); return v ? v.getVideoPlaybackQuality().totalVideoFrames : -1; });
    phases.push(await measure(teacher, 'one screen open large, others light', 25));
    const largeAfter = await teacher.evaluate(() => { const v = Array.from(document.querySelectorAll<HTMLVideoElement>('#boardsView video')).find(x => x.offsetParent && x.closest('.boards-focus, [class*="focus"]')); return v ? v.getVideoPlaybackQuality().totalVideoFrames : -1; });
    console.log('large picture frames over the phase', largeBefore, '->', largeAfter);
    await shot(teacher, 'teacher-one-screen-large');
    const levels = await teacher.evaluate(() => {
      const q = (window as any).ClassPointerScreenQuality; const b = (window as any).ClassPointerBridge;
      return q && b ? Array.from(b.presence().values()).filter((m: any) => m.admitted).map((m: any) => q.wanted(m)) : null;
    });
    console.log('levels asked while one is large', JSON.stringify(levels));

    // 3. Back to the gallery: light again.
    await teacher.getByRole('button', { name: /Back to gallery/ }).click();
    await teacher.waitForTimeout(6000);
    phases.push(await measure(teacher, 'back in the grid', 15));
    const save = (extra: object = {}) => fs.writeFileSync(path.join(SHOTS, `measurements-${LABEL}.json`), JSON.stringify({ label: LABEL, site: SITE, boys: WANT, phases, ...extra }, null, 2));
    save();

    // 4. Student Screens closed (back to My Whiteboard): nothing is sent. (The old build can overload the teacher's tab so far that it crashes
    // here; that is recorded as a result for the "before" run and is a failure for the "after" run.)
    try {
    await teacher.getByRole('button', { name: /My Whiteboard/ }).first().click({ timeout: 30000 });
    await teacher.waitForTimeout(5000);
    const closed = teacherProcesses(); await teacher.waitForTimeout(15000); const closedAfter = teacherProcesses();
    const closedSecs = (closedAfter.at - closed.at) / 1000;
    const closedPhase = { name: 'Student Screens closed (nothing on view)', seconds: Math.round(closedSecs), cpuPercentOfOneCore: Math.round(((closedAfter.cpuSeconds - closed.cpuSeconds) / closedSecs) * 1000) / 10, workingSetMB: Math.round(closedAfter.workingSetMB), privateMB: Math.round(closedAfter.privateMB), processes: closedAfter.processes, tiles: [] as any[] };
    console.log('PHASE', LABEL, JSON.stringify(closedPhase));
    phases.push(closedPhase);
    await shot(teacher, 'teacher-student-screens-closed');

    // 5. Reopened: the pictures come back by themselves.
    await teacher.getByRole('button', { name: /^Student Screens/ }).click();
    await expect.poll(async () => {
      const a = await tileStats(teacher); await teacher.waitForTimeout(3000); const b = await tileStats(teacher);
      return b.filter((t, i) => t.frames > (a[i]?.frames ?? 0)).length;
    }, { timeout: 60000 }).toBe(WANT);
    await shot(teacher, 'teacher-student-screens-reopened-pictures-back');

    save();
    } catch (e) {
      if (EXPECT_LIGHT) throw e;
      console.log('TEACHER PAGE PROBLEM in the old build:', String(e).split('\n')[0]);
      save({ teacherPageProblem: String(e).split('\n')[0] });
      return;
    }

    if (EXPECT_LIGHT) {
      const grid = phases[0], large = phases[1];
      // Grid: small (480p at most) and slow (5 or fewer a second) for every screen.
      for (const t of grid.tiles) { expect(t.h, 'grid picture is about 480p or smaller').toBeLessThanOrEqual(520); expect(t.fps, 'grid is slow').toBeLessThanOrEqual(5.5); expect(t.fps, 'grid still moves').toBeGreaterThan(0.5); }
      // Large: that one is back to full size.
      expect(focusStats!.h, 'the screen opened large is sharp').toBeGreaterThan(700);
      expect(largeAfter - largeBefore, 'the large screen keeps moving').toBeGreaterThan(20);
      // The others were asked to stay light.
      expect(levels!.filter(l => l === 'full').length).toBe(1);
      expect(levels!.filter(l => l === 'light').length).toBe(WANT - 1);
    }
  } finally {
    for (const c of contexts) await c.close().catch(() => undefined);
    await teacherCtx.close().catch(() => undefined);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});
