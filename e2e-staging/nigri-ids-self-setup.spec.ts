import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Nigri IDs self-setup on a staging PREVIEW channel, with a fictional teacher and YOUR OWN temporary fictional class:
//   node scripts/staging-test-class.mjs create --name nigri-ids --student test_student_alef --student test_student_alef2 --student test_student_alef3 --teacher <uid> ...
//   FTT_NI_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_NI_CLASS=TEST-NIGRI-IDS FTT_STAGING_CREDENTIALS_FILE=<file> \
//     node scripts/pw-lock.cjs run <session> -- npx playwright test -c playwright.staging.config.ts e2e-staging/nigri-ids-self-setup.spec.ts --workers=1
// then delete the class again (node scripts/staging-test-class.mjs delete TEST-NIGRI-IDS).
// Nigri and the sync service are replaced by a stand-in at the network (staging cannot reach Nigri), so nothing real is ever read or
// sent. All names, ids and passwords here are made up.
const SITE = String(process.env.FTT_NI_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_NI_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_NI_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_NI_CLASS must be your own temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_NI_SHOTS || path.join('staging-results', 'nigri-ids-self-setup');
fs.mkdirSync(SHOTS, { recursive: true });
const teacher = loadCredentials()?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || !teacher, 'NOT VERIFIED: set FTT_NI_PREVIEW, FTT_NI_CLASS and the fictional staging credentials to run this');
test.setTimeout(6 * 60 * 1000);

const FAKE_PASSWORD = 'Fake-Pa55word!-never-real';
const GRADE = 'Temp Test ' + CLASS.slice(5);       // our class is named "Temp Test <slug>"; the fake Nigri grade has the same words
const DIRECTORY = {
  courses: [
    { className: GRADE + ' - Davening', classGrade: GRADE, coursID: '9001' }, { className: GRADE + ' - Morning Class 1', classGrade: GRADE, coursID: '9002' },
    { className: 'B9 XX - Davening', classGrade: 'B9 XX', coursID: '9003' }],
  grades: [{ classGrade: GRADE }, { classGrade: 'B9 XX' }],
  classCount: 2
};

type Logged = { method: string; path: string; body: string };
async function newTeacherPage(ctx: BrowserContext, log: Logged[], opts: { gate: boolean; directoryStatus?: number }) {
  await ctx.addInitScript((allowed: boolean) => {
    // Like the real gate, this answers only once the teacher's Google sign-in is back on the page.
    const answer = allowed ? { allowed: true, reason: 'teacher' } : { allowed: false, reason: 'school_off' };
    const ready = new Promise(resolve => { const t = setInterval(() => { const w = window as any; if (w.firebase && w.firebase.apps && w.firebase.apps.length && w.firebase.auth().currentUser) { clearInterval(t); resolve(answer); } }, 100); });
    (window as any).B3NigriGate = { ready, result: { reason: answer.reason } };
  }, opts.gate);
  let savedLogin = '';
  await ctx.route(/nigrisync\.onrender\.com|staging-disabled\.invalid/, async route => {
    const req = route.request(), url = new URL(req.url());
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (status: number, body: any) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (url.pathname === '/health') return json(200, { ok: true });
    log.push({ method: req.method(), path: url.pathname, body: req.postData() || '' });
    if (url.pathname === '/nigri-login') {
      if (req.method() === 'GET') return json(200, savedLogin ? { saved: true, hint: savedLogin.slice(-3) } : { saved: false });
      if (req.method() === 'PUT') { savedLogin = String(JSON.parse(req.postData() || '{}').username || ''); return json(200, { saved: true, hint: savedLogin.slice(-3) }); }
    }
    if (url.pathname === '/nigri-directory' && req.method() === 'POST') {
      if (opts.directoryStatus && opts.directoryStatus !== 200) return json(opts.directoryStatus, { error: 'Your school does not sync to Nigri.', code: 'school_off' });
      return json(200, DIRECTORY);
    }
    if (url.pathname === '/nigri-ids') {
      if (req.method() === 'PUT') { const b = JSON.parse(req.postData() || '{}'); return json(200, { saved: true, classCount: 2, courseCount: (b.courses || []).length, matchedClassCount: Object.keys(b.siteClasses || {}).length }); }
      if (req.method() === 'GET') return json(200, { saved: false });
    }
    return json(404, {});
  });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  page.on('pageerror', e => console.log('PAGE-JS-ERROR', String(e).slice(0, 300)));
  return page;
}

test('first sign-in reads the teacher\'s own classes, (no students), matches them to ours, and saves; the password goes nowhere else', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 1000 } });
  const log: Logged[] = [];
  const page = await newTeacherPage(ctx, log, { gate: true });
  let n = 0;
  const shot = (name: string) => page.screenshot({ path: path.join(SHOTS, String(++n).padStart(2, '0') + '-' + name + '.png') });
  try {
    await signInAdult(page, teacher!, SITE);
    await page.goto(SITE + '/sync-to-nigri/index.html', { waitUntil: 'domcontentloaded' });
    // Before he connects there is no class reader: it builds on the existing sign-in, not a second one.
    const connectBox = page.locator('#modeChooser section.ftt-nc');
    await expect(connectBox).toBeVisible({ timeout: 90000 });
    await expect(page.locator('section.ftt-ni')).toBeHidden();
    await shot('before-first-sign-in');

    // The page has asked the service about his login (so his Google sign-in is ready) before he types
    await expect.poll(() => log.some(l => l.method === 'GET' && l.path === '/nigri-login'), { timeout: 60000 }).toBe(true);
    // The one sign-in
    await connectBox.locator('input[placeholder="Nigri username"]').fill('fakeuser@example.test');
    await connectBox.locator('input[type="password"]').fill(FAKE_PASSWORD);
    await connectBox.getByRole('button', { name: 'Connect' }).click();

    // Then the classes are read at once, with the same login
    const box = page.locator('section.ftt-ni');
    await expect(box).toContainText('Found 2 classes, 3 courses', { timeout: 60000 });
    await expect(box).toContainText('1 class has no class of ours');
    await expect(box).toContainText('our class "Temp Test ' + CLASS.slice(5) + '"');
    await expect(box).toContainText('no class of ours matches this one yet');
    // No students are read or shown here any more: their ids come from the owner's import in admin
    await expect(box.locator('table, select')).toHaveCount(0);
    await shot('found-classes-and-course-ids');
    await box.getByRole('button', { name: 'Save these classes' }).click();
    await expect(box).toContainText('Saved ✓', { timeout: 30000 });
    await shot('saved');

    // What was sent where
    const withPassword = log.filter(l => l.body.includes(FAKE_PASSWORD));
    expect(withPassword.map(l => l.method + ' ' + l.path).sort(), 'the password only goes to the sign-in and the one read').toEqual(['POST /nigri-directory', 'PUT /nigri-login']);
    const save = log.find(l => l.method === 'PUT' && l.path === '/nigri-ids')!;
    const payload = JSON.parse(save.body);
    expect(Object.keys(payload).sort()).toEqual(['courses', 'siteClasses']);
    expect(Object.keys(payload.siteClasses)).toEqual([GRADE]);
    expect(save.body).not.toMatch(/childID|boys|Fakeboy/);
    expect(save.body).not.toContain(FAKE_PASSWORD);
    expect(payload.courses.every((c: any) => Object.keys(c).sort().join() === 'classGrade,className,coursID')).toBe(true);
    // Nothing keeps it on the page, in storage or on screen
    const leaks = await page.evaluate((pw: string) => ({
      local: JSON.stringify(Object.assign({}, localStorage)).includes(pw), session: JSON.stringify(Object.assign({}, sessionStorage)).includes(pw),
      dom: document.documentElement.outerHTML.includes(pw), fields: Array.from(document.querySelectorAll('input')).some(i => (i as HTMLInputElement).value.includes(pw))
    }), FAKE_PASSWORD);
    expect(leaks).toEqual({ local: false, session: false, dom: false, fields: false });
  } finally {
    await ctx.close();
  }
});

test('a school that does not sync to Nigri gets no class reader, and a refused read shows the plain reason (no password)', async ({ browser }) => {
  const off = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const offPage = await newTeacherPage(off, [], { gate: false });
  try {
    await signInAdult(offPage, teacher!, SITE);
    await offPage.goto(SITE + '/sync-to-nigri/index.html', { waitUntil: 'domcontentloaded' });
    await offPage.waitForTimeout(6000);
    await expect(offPage.locator('section.ftt-ni')).toHaveCount(0);
    await expect(offPage.locator('#modeChooser section.ftt-nc')).toHaveCount(0);
  } finally { await off.close(); }

  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const log: Logged[] = [];
  const page = await newTeacherPage(ctx, log, { gate: true, directoryStatus: 403 });
  try {
    await signInAdult(page, teacher!, SITE);
    await page.goto(SITE + '/sync-to-nigri/index.html', { waitUntil: 'domcontentloaded' });
    const connectBox = page.locator('#modeChooser section.ftt-nc');
    await expect(connectBox).toBeVisible({ timeout: 90000 });
    await expect.poll(() => log.some(l => l.method === 'GET' && l.path === '/nigri-login'), { timeout: 60000 }).toBe(true);
    await connectBox.locator('input[placeholder="Nigri username"]').fill('fakeuser@example.test');
    await connectBox.locator('input[type="password"]').fill(FAKE_PASSWORD);
    await connectBox.getByRole('button', { name: 'Connect' }).click();
    const box = page.locator('section.ftt-ni');
    await expect(box).toContainText('Your school does not sync to Nigri.', { timeout: 60000 });
    expect(await page.evaluate((pw: string) => document.documentElement.outerHTML.includes(pw), FAKE_PASSWORD)).toBe(false);
    await page.screenshot({ path: path.join(SHOTS, '05-refused-read.png') });
  } finally { await ctx.close(); }
});
