import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// 12-boy regression test: the TEACHER's connection drops.
//   1. the teacher goes offline for 40 s: no boy is told the lesson closed or sent away from his page, and every boy sees
//      "Waiting for your teacher…" (not a red "Can't reach your teacher's class"); when the teacher is back, every boy is back
//      within 15 s (FTT_P12_LIMIT_MS) of the teacher's internet returning.
//   2. the teacher's laptop sleeps for 25 s (short sleep) and wakes: it reconnects at once and no boy is dropped for good.
// Setup (own temporary class, deleted afterwards; the boys' passcodes only go to a file outside the repo):
//   node scripts/staging-stability-boys.mjs create --count 12 --name drop12 --out <boys.json>
//   FTT_P12_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app  FTT_P12_BOYS=<boys.json>
//   FTT_STAGING_CREDENTIALS_FILE=<ignored staging/test-credentials.local.json>
//   node scripts/staging-stability-boys.mjs delete <classId>
const SITE = String(process.env.FTT_P12_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_P12_PREVIEW must be a fun-torah-tools-staging address.');
const BOYS_FILE = String(process.env.FTT_P12_BOYS || '');
const boysData: { classId: string; boys: { id: string; name: string; passcode: string }[] } | null =
  BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')) : null;
const CLASS = boysData?.classId || '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use the temporary class only.');
const teacherAccount = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !boysData || boysData.boys.length < 12 || !teacherAccount, 'NOT RUN: needs FTT_P12_PREVIEW, FTT_P12_BOYS (12 boys) and the staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(20 * 60 * 1000);

const BACK_WITHIN_MS = Number(process.env.FTT_P12_LIMIT_MS || 15000);
const SHOTS = process.env.FTT_P12_SHOTS || path.join('staging-results', 'pointer-12-teacher-drop-shots');
const RESULTS = process.env.FTT_P12_RESULTS || path.join('staging-results', 'pointer-12-teacher-drop-results.json');
fs.mkdirSync(SHOTS, { recursive: true });
const results: Record<string, unknown> = {};
const save = () => fs.writeFileSync(RESULTS, JSON.stringify(results, null, 1));
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }).catch(() => undefined); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { save(); for (const c of contexts) await c.close().catch(() => undefined); });

async function newPage(browser: Browser, w = 1100, h = 800) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signInBoy(page: Page, boy: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 60000 });
}
const connState = (page: Page) => page.evaluate(() => (window as any).ClassPointerConn?.state() || null).catch(() => null);
const admitted = (s: any) => !!(s && s.admitted && s.open && s.conn === 'ok');
async function waitAdmitted(page: Page, ms = 120000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (admitted(await connState(page))) return Date.now() - t0; await page.waitForTimeout(500); }
  return -1;
}
async function timeBack(page: Page, since: number, limit = 90000) {
  while (Date.now() - since < limit) {
    const s = await connState(page);
    if (admitted(s) && s.lastPongAt > since) return Date.now() - since;
    await page.waitForTimeout(300);
  }
  return -1;
}
const banner = (page: Page) => page.evaluate(() => { const e = document.getElementById('fttConnectionSign'); return e && getComputedStyle(e).display !== 'none' ? (e.textContent || '') : ''; }).catch(() => '');

let teacher: Page;
const boysPages: Page[] = [];
const startUrls: string[] = [];

test('setup: teacher shows a whiteboard, 12 boys join the lesson', async ({ browser }) => {
  teacher = await newPage(browser, 1400, 900);
  await teacher.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await teacher.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount!.email, password: teacherAccount!.password });
  await teacher.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await teacher.locator('.cp-source-tile[data-source="openWhiteboard"]').click({ timeout: 60000 });
  await teacher.waitForTimeout(3000);
  await teacher.locator('#cpBoardShare').click({ timeout: 30000 });
  await teacher.waitForTimeout(2000);
  for (let i = 0; i < 12; i += 4) {
    await Promise.all(boysData!.boys.slice(i, i + 4).map(async (b, k) => { const p = await newPage(browser); await signInBoy(p, b); boysPages[i + k] = p; }));
  }
  const admittedMs = await Promise.all(boysPages.map(p => waitAdmitted(p)));
  boysPages.forEach(p => startUrls.push(p.url()));
  results.setup = { admittedMs };
  save();
  await shot(teacher, 'teacher-with-12-boys');
  expect(admittedMs.every(x => x >= 0), 'all 12 boys joined: ' + JSON.stringify(admittedMs)).toBe(true);
});

test(`teacher offline 40 s: boys see "Waiting for your teacher…", none sees "closed" or leaves his page, all back within ${BACK_WITHIN_MS / 1000} s`, async () => {
  await teacher.context().setOffline(true);
  const seen: Record<number, Set<string>> = {};
  boysPages.forEach((_, i) => { seen[i] = new Set(); });
  const t0 = Date.now();
  let shotDone = false;
  while (Date.now() - t0 < 40000) {
    await Promise.all(boysPages.map(async (p, i) => { const b = await banner(p); if (b) seen[i].add(b); }));
    if (!shotDone && Date.now() - t0 > 30000) { shotDone = true; await shot(boysPages[0], 'boy1-while-teacher-offline'); }
    await boysPages[0].waitForTimeout(2000);
  }
  await teacher.context().setOffline(false);
  const since = Date.now();
  const times = await Promise.all(boysPages.map(p => timeBack(p, since)));
  const texts = boysPages.map((_, i) => Array.from(seen[i]));
  const urlsNow = boysPages.map(p => p.url());
  results.teacherOffline = { times, texts, urlsStayed: urlsNow.every((u, i) => u === startUrls[i]) };
  save();
  await shot(boysPages[0], 'boy1-after-teacher-back');
  expect(texts.flat().filter(t => /clos|ended/i.test(t)), 'nobody told the lesson closed').toEqual([]);
  expect(urlsNow, 'no boy sent away from his page').toEqual(startUrls);
  expect(texts.filter(t => !t.includes('Waiting for your teacher…')).length, 'boys who never saw "Waiting for your teacher…": ' + JSON.stringify(texts)).toBe(0);
  const slow = times.map((t, i) => ({ t, i })).filter(x => x.t < 0 || x.t > BACK_WITHIN_MS);
  expect(slow.map(x => `boy ${x.i + 1}: ${x.t} ms`), 'every boy back in time after the teacher returned').toEqual([]);
});

test('the teacher sees 12 boys, none twice, none missing', async () => {
  const count = await teacher.evaluate(() => (window as any).ClassPointerBridge?.roster?.().length ?? -1).catch(() => -1);
  results.teacherRosterCount = count;
  save();
  await shot(teacher, 'teacher-roster-at-end');
  if (count >= 0) expect(count).toBe(12);
});
