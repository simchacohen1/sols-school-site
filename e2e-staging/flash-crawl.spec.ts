import { test, expect, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { judgeFlash } from './flash-judge.cjs';

// FLASH CRAWL (never changes data): opens every teacher, admin and student page as the fictional owner, teacher and boy and
// records, frame by frame, what is on screen during the first 4 seconds (including every frame inside the page). A page "flashes"
// when it shows a wrong or old screen ("Checking your sign-in…", "No games are on right now", the old arcade, a default
// layout) before the real one. The judge lives in flash-judge.cjs (also unit tested). The test FAILS on any flash (set
// FTT_FLASH_REPORT_ONLY=1 to only list them) and on a loading spinner that stays too long.
const SITE = String(process.env.FTT_FLASH_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_FLASH_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_FLASH_CLASS || 'TEST-ALEF');
if (/^TEST-(BEIS)$/.test(CLASS)) throw new Error('not the shared BEIS class');
const STRICT = process.env.FTT_FLASH_REPORT_ONLY !== '1';   // fails on any flash; FTT_FLASH_REPORT_ONLY=1 only lists them
const creds = loadCredentials();
const owner = creds?.adultAccounts.find(a => a.role === 'owner');
const teacher = creds?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const boy = creds?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
test.skip(!SITE || !owner || !teacher || !boy, 'NOT RUN: needs FTT_FLASH_PREVIEW and the staging credentials.');
test.setTimeout(60 * 60 * 1000);

const SHOTS = process.env.FTT_FLASH_SHOTS || path.join('staging-results', 'flash');
fs.mkdirSync(SHOTS, { recursive: true });
const out: any = { site: SITE, generated: new Date().toISOString(), pages: [] as any[] };
const RUN_ID = Date.now();
const save = () => { if (out.pages.length) fs.writeFileSync(path.join(SHOTS, `flash-crawl-${RUN_ID}.json`), JSON.stringify(out, null, 1)); };
const flashes: string[] = [];

const q = (p: string) => p + (p.includes('?') ? '&' : '?') + 'class=' + CLASS;
const TEACHER_PAGES = [
  'teacher-home.html', 'admin.html', 'owner-admin.html', 'class-dashboard/index.html', 'class-pointer-prototype/dashboard.html?dashboard=teacher',
  'class-pointer-prototype/classroom.html?dashboard=teacher', 'multiplayer/index.html', 'class-activities/teacher.html', 'student-rewards/teacher.html',
  'weekly-quiz/teacher.html', 'chazara/teacher.html', 'game-show/teacher.html', 'gematria/teacher.html', 'halacha/teacher.html',
  'record_pesukim/teacher.html', 'record_pesukim/progress.html', 'rashi-letters/teacher.html', 'shorashim/teacher.html', 'word-bank/teacher.html',
  'yiddish/teacher.html', 'follow-teacher/teacher.html', 'student-report/index.html', 'school-usage-report/index.html', 'bug-reports/index.html',
  'teacher-student-split.html', 'teacher-preview-tool.html', 'whats-new/index.html', 'name-picker/index.html', 'work-timer/index.html',
  'davening_student_app_et/index.html', 'davening_student_app_wt/index.html', 'assignment-center/teacher.html', 'sync-to-nigri/index.html',
  'class-gallery/index.html', 'activity-history/index.html', 'daily-checklist/index.html', 'chavrusa/index.html', 'chayus-meter/index.html',
  'kriah-assessment/index.html', 'sefer-hamitzvos/index.html', 'hebrew-reading-validation/index.html',
];
const STUDENT_PAGES = [
  'index.html', 'multiplayer/index.html', 'multiplayer/game.html', 'multiplayer/playground.html', 'multiplayer/ice.html', 'class-activities/index.html',
  'student-rewards/index.html', 'student-rewards/student.html', 'weekly-quiz/index.html', 'weekly-quiz/practice.html', 'chazara/index.html',
  'game-show/player.html', 'gematria/index.html', 'halacha/index.html', 'record_pesukim/student.html', 'rashi-letters/student.html', 'shorashim/index.html',
  'word-bank/index.html', 'yiddish/index.html', 'yiddish/story.html', 'name-picker/index.html', 'work-timer/index.html', 'class-gallery/index.html',
  'class-pointer-prototype/student-view.html', 'class-pointer-prototype/index.html', 'davening_student_app_et/index.html', 'davening_student_app_wt/index.html',
  'assignment-center/student.html', 'daily-checklist/index.html', 'chavrusa/index.html', 'kriah-assessment/index.html', 'my-island/index.html', 'sols-shoroshim/index.html',
  'sefer-hamitzvos/index.html', 'chossid-lamdan.html', 'student-report/index.html',
];

// Runs in EVERY frame before the page's own scripts. Writes a new entry whenever the visible text changes (checked every
// animation frame and on every DOM change), so a one-frame flash is caught.
const RECORDER = `(() => {
  if (window.__flash) return;
  const t0 = performance.now(), states = [];
  const snap = () => {
    const b = document.body; if (!b) return;
    const vis = (b.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 220);
    const fr = [...document.querySelectorAll('iframe')].filter(f => f.offsetWidth > 30 && f.offsetHeight > 30).length;
    const cover = document.documentElement.classList.contains('b3-loading');
    const sig = vis + '|' + fr + '|' + cover;
    const last = states[states.length - 1];
    if (!last || last.sig !== sig) states.push({ t: Math.round(performance.now() - t0), sig, text: vis, frames: fr, cover });
  };
  const loop = () => { snap(); if (performance.now() - t0 < 4500) requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  try { new MutationObserver(snap).observe(document, { childList: true, subtree: true, attributes: true, characterData: true }); } catch (_) {}
  window.__flash = states;
})();`;

async function visit(ctx: BrowserContext, who: string, rel: string, afterLoad?: (page: any) => Promise<void>) {
  const page = await ctx.newPage();
  const rec: any = { who, page: rel };
  try {
    const t0 = Date.now();
    await page.goto(`${SITE}/${rel}`, { waitUntil: 'commit', timeout: 45000 });
    const early: string[] = [];
    for (const [i, ms] of [150, 450, 900, 1500].entries()) {
      const wait = ms - (Date.now() - t0); if (wait > 0) await page.waitForTimeout(wait);
      const file = `${who}-${rel.replace(/[^a-z0-9]+/gi, '_').slice(0, 60)}-${i + 1}.png`;
      await page.screenshot({ path: path.join(SHOTS, file) }).then(() => early.push(file)).catch(() => undefined);
    }
    if (afterLoad) await afterLoad(page);
    await page.waitForTimeout(3500);
    rec.finalPath = page.url().replace(SITE, '').slice(0, 160);
    rec.shots = early;
    const frames: any[] = [];
    for (const f of page.frames()) {
      const states = await f.evaluate(() => (window as any).__flash || null).catch(() => null);
      if (states) frames.push({ url: f.url().replace(SITE, '').slice(0, 100), top: f === page.mainFrame(), states });
    }
    rec.frames = frames;
    rec.flash = judgeFlash(frames);
    if (rec.flash.length) flashes.push(`${who} ${rel}: ${rec.flash.join(' / ')}`);
  } catch (e: any) { rec.error = String(e.message).split('\n')[0].slice(0, 200); }
  await page.close().catch(() => undefined);
  out.pages.push(rec); save();
}

async function newCtx(browser: any) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(RECORDER);
  ctx.on('page', p => p.on('dialog', d => d.dismiss().catch(() => undefined)));
  return ctx;
}

// Opens the lock panel ("What can the boys use?") and records what it shows while it loads.
async function openLock(page: any) {
  const btn = page.locator('#fttTeacherQuickLock, #fttHomeBoysBtn').first();
  await btn.waitFor({ state: 'visible', timeout: 30000 }).catch(() => undefined);
  await page.evaluate(() => { const a = (window as any).__flash; if (a) a.length = 0; }).catch(() => undefined);
  await btn.click({ timeout: 5000 }).catch(() => undefined);
  await page.screenshot({ path: path.join(SHOTS, 'lock-panel-0.png') }).catch(() => undefined);
}

test('teacher: first seconds of every teacher page', async ({ browser }) => {
  const ctx = await newCtx(browser); const p = await ctx.newPage();
  await signInAdult(p, teacher!, SITE); await p.waitForTimeout(3000); await p.close();
  for (const rel of TEACHER_PAGES) await visit(ctx, 'teacher', rel.startsWith('teacher-home') ? rel : q(rel));
  await visit(ctx, 'teacher-lock', q('teacher-home.html'), openLock);
  await ctx.close();
});

test('owner: first seconds of every teacher page', async ({ browser }) => {
  const ctx = await newCtx(browser); const p = await ctx.newPage();
  await signInAdult(p, owner!, SITE); await p.waitForTimeout(3000); await p.close();
  for (const rel of TEACHER_PAGES) await visit(ctx, 'owner', rel.startsWith('teacher-home') ? rel : q(rel));
  await visit(ctx, 'owner-lock', q('teacher-home.html'), openLock);
  await ctx.close();
});

test('boy: first seconds of every student page', async ({ browser }) => {
  const ctx = await newCtx(browser); const p = await ctx.newPage();
  await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await p.locator('#studentNameInput').fill(boy!.name); await p.locator('#classPinInput').fill(boy!.passcode); await p.locator('#studentSignInBtn').click();
  await p.getByRole('button', { name: /Test Class Alef/i }).click({ timeout: 15000 }).catch(() => undefined);
  await p.locator('#studentBar').waitFor({ state: 'visible', timeout: 60000 });
  await p.waitForTimeout(3000); await p.close();
  for (const rel of STUDENT_PAGES) await visit(ctx, 'boy', rel);
  await ctx.close();
});

test.afterAll(() => {
  out.flashes = flashes; save();
  fs.writeFileSync(path.join(SHOTS, 'flash-summary.txt'), flashes.length ? flashes.join('\n') : 'no flashes');
  if (STRICT) expect(flashes, 'pages that flash a wrong or old screen').toEqual([]);
});
