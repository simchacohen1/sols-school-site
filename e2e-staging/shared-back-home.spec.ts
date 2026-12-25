import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, watchPage, type PageWatch } from './staging-common';
import { underBackHome } from '../e2e/helpers/under-back-home';
import { openItem, stagingDb, stagingSite } from './fresh-boys';

// Owner, 24 Dec 2026: "← Back" and "🏠 Home", one pair on every page, for the teacher and the boys, on a laptop and on a phone.
// Back never leaves a boy stuck on a locked page. Fictional accounts and this run's own temporary class.
const SITE = stagingSite(process.env.FTT_BACKHOME_PREVIEW);
const CLASS = process.env.FTT_BACKHOME_CLASS || '';
const SHOTS = process.env.FTT_BACKHOME_SHOTS || path.join('staging-results', 'backhome-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const cred = loadCredentials();
const boyAccount = cred?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const teacherAccount = cred?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || !boyAccount || !teacherAccount || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: runs in the Staging browser tests workflow');
test.setTimeout(8 * 60 * 1000);
const SIZES = [['laptop', 1366, 768], ['phone', 390, 844]] as const;
const shot = (p: Page, name: string) => p.screenshot({ path: path.join(SHOTS, name + '.png') });
const lockOf = (id: string) => `b3Games/workspaces/b3-2026/classes/${CLASS}/locks/features/${id}`;
const at = (p: Page) => new URL(p.url()).pathname;
let watch: PageWatch;

// Both buttons are on the screen, at the top, and a tap really lands on them.
async function pair(p: Page, what: string, home: string) {
  await expect(p.locator('#b3NavHome'), what).toBeVisible({ timeout: 60000 });
  await expect(p.locator('#b3NavHome'), what).toHaveAttribute('href', new RegExp(home.replace('.', '\\.') + '$'), { timeout: 45000 });
  await expect(p.locator('#b3-slow-load')).toHaveCount(0, { timeout: 45000 });
  await p.waitForTimeout(3000);
  const bad = await p.evaluate(() => ['b3NavBack', 'b3NavHome'].map(id => {
    const e = document.getElementById(id)!, r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return r.left < 0 || r.right > innerWidth + 1 || r.top > 200 ? id + ' off the screen' : e.contains(t) ? '' : id + ' covered by ' + (t?.id || t?.className);
  }).filter(Boolean));
  expect(bad, what).toEqual([]);
  expect(await underBackHome(p), what + ': words under the buttons').toEqual([]);
}
test.afterEach(() => { expect(watch.productionRequests, 'requests to production').toEqual([]); });

async function signInBoy(boy: Page, site: string) {
  await boy.goto(site + '/', { waitUntil: 'domcontentloaded' });
  await boy.locator('#studentNameInput').fill(boyAccount!.name); await boy.locator('#classPinInput').fill(boyAccount!.passcode); await boy.locator('#studentSignInBtn').click();
  const pick = boy.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(boy.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(boy.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await expect(boy.locator('#b3BackNav'), 'not on the home page itself').toHaveCount(0);
}

test('boy: Back and Home on each of his pages', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), boy = await ctx.newPage(); watch = await watchPage(boy);
  const TOOLS: [string, string][] = [['gematria', '/gematria/index.html'], ['word-bank', '/word-bank/index.html'], ['rashi-letters', '/rashi-letters/student.html'], ['posuk-practice-scroll', '/record_pesukim/student.html'],
    ['shorashim', '/shorashim/revamp/index.html'], ['multiplayer-center', '/multiplayer/index.html'], ['my-island', '/my-island/index.html'], ['chazara', '/chazara-cycle/index.html'], ['class-activities', '/class-activities/index.html'], ['student-rewards', '/student-rewards/student.html'], ['sols-shoroshim', '/sols-shoroshim/index.html']];
  for (const [id] of TOOLS) await openItem(CLASS, id);
  await signInBoy(boy, SITE);

  const seen: Record<string, string> = {};
  for (const [id, url] of TOOLS) for (const [size, width, height] of SIZES) {
    await boy.setViewportSize({ width, height });
    await boy.goto(`${SITE}${url}?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(boy.locator('#b3NavHome, #b3-gate-overlay').first()).toBeAttached({ timeout: 60000 }); await boy.waitForTimeout(2500);
    if (await boy.locator('#b3-gate-overlay').isVisible()) { seen[id + ' ' + size] = 'closed'; await expect(boy.locator('#b3-gate-overlay a', { hasText: '🏠 Home' })).toBeVisible(); }
    else { seen[id + ' ' + size] = 'open'; await pair(boy, id + ' ' + size, '/index.html'); }
    await shot(boy, `boy-${size}-${id}`);
  }
  console.log('boy pages', JSON.stringify(seen));
  expect(Object.values(seen).filter(v => v === 'open').length, 'most pages were really open').toBeGreaterThan(12);
  await ctx.close();
});

test('boy: Back goes to the page before, and he is never stuck on a locked page', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), boy = await ctx.newPage(); watch = await watchPage(boy);
  for (const id of ['gematria', 'word-bank']) await openItem(CLASS, id);
  await signInBoy(boy, SITE);

  // Back = the page before; Home = the boys' home.
  await boy.setViewportSize({ width: 1366, height: 768 });
  await boy.goto(SITE + '/word-bank/index.html', { waitUntil: 'domcontentloaded' }); await pair(boy, 'word bank', '/index.html');
  await boy.goto(SITE + '/gematria/index.html', { waitUntil: 'domcontentloaded' }); await pair(boy, 'gematria', '/index.html');
  await boy.locator('#b3NavBack').click(); await expect.poll(() => at(boy), { timeout: 30000 }).toBe('/word-bank/index.html');
  await pair(boy, 'word bank again', '/index.html');
  await boy.locator('#b3NavHome').click(); await expect.poll(() => at(boy), { timeout: 30000 }).toMatch(/^\/(index\.html)?$/);

  // The page behind him is locked: Back goes past it.
  await stagingDb('PUT', lockOf('gematria'), { locked: true, by: 'staging-test', at: Date.now() });
  try {
    await boy.goto(SITE + '/gematria/index.html', { waitUntil: 'domcontentloaded' });
    const cover = boy.locator('#b3StudentLockCover'); await expect(cover).toBeVisible({ timeout: 60000 });
    await expect(cover.getByRole('link', { name: '🏠 Home' })).toBeVisible(); await boy.waitForTimeout(1500); await shot(boy, 'boy-laptop-locked-page-has-home');
    await boy.goto(SITE + '/word-bank/index.html', { waitUntil: 'domcontentloaded' }); await pair(boy, 'after a locked page', '/index.html');
    await boy.locator('#b3NavBack').click(); await expect.poll(() => at(boy), { timeout: 30000 }).toMatch(/^\/(index\.html)?$/);
    // Locked while he was away: he lands on it, and Home takes him out.
    // Four times: a boy taps the moment the lock shows, while the page behind it is still opening.
    const went: string[] = [], t0 = Date.now(); boy.on('framenavigated', f => { if (f === boy.mainFrame()) went.push(`${Date.now() - t0} ${new URL(f.url()).pathname}`); });
    boy.on('request', r => { if (r.isNavigationRequest() && r.frame() === boy.mainFrame()) went.push(`${Date.now() - t0} asks ${new URL(r.url()).pathname}`); });
    for (let round = 1; round <= 4; round++) {
    await stagingDb('PUT', lockOf('gematria'), null);
    await boy.goto(SITE + '/gematria/index.html', { waitUntil: 'domcontentloaded' }); await pair(boy, 'gematria open again', '/index.html');
    await boy.goto(SITE + '/word-bank/index.html', { waitUntil: 'domcontentloaded' }); await pair(boy, 'word bank', '/index.html');
    await stagingDb('PUT', lockOf('gematria'), { locked: true, by: 'staging-test', at: Date.now() });
    went.length = 0; await boy.locator('#b3NavBack').click(); await expect(cover).toBeVisible({ timeout: 60000 });
    await cover.getByRole('link', { name: '🏠 Home' }).click(); went.push('tapped Home');
    await expect(boy.locator('#studentBar'), 'Home from the locked page, round ' + round).toBeVisible({ timeout: 20000 }).catch(e => { throw new Error(e.message + '\nWent: ' + went.join(' | ')); });
    }
  } finally { await stagingDb('PUT', lockOf('gematria'), null); }

  // Opened from a link in a new tab: nothing to go back to, so Back = Home.
  const link = boy.waitForEvent('popup'); await boy.evaluate(u => { window.open(u); }, SITE + '/word-bank/index.html');
  const fresh = await link; await pair(fresh, 'opened from a link', '/index.html');
  await fresh.locator('#b3NavBack').click(); await expect.poll(() => at(fresh), { timeout: 30000 }).toMatch(/^\/(index\.html)?$/);
  await ctx.close();
});

test('teacher: Back and Home beside the class pill and the lock', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), t = await ctx.newPage(); watch = await watchPage(t);
  t.on('dialog', d => d.accept().catch(() => undefined));
  await signInAdult(t, teacherAccount as any, SITE);
  await t.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
  const PAGES: [string, string][] = [['quiz-center', '/weekly-quiz/teacher.html'], ['posuk-practice', '/record_pesukim/teacher.html'], ['class-reports', '/class-reports/index.html'], ['class-activities', '/class-activities/teacher.html'],
    ['prize-store', '/student-rewards/teacher.html'], ['whats-new', '/whats-new/index.html'], ['shorashim', '/shorashim/revamp/teacher.html'], ['class-pointer', '/class-pointer-prototype/classroom.html'], ['sols-shoroshim', '/sols-shoroshim/teacher.html'], ['boys-page-gematria', '/gematria/index.html']];
  for (const [name, url] of PAGES) for (const [size, width, height] of SIZES) {
    await t.setViewportSize({ width, height });
    await t.goto(`${SITE}${url}?class=${CLASS}${name === 'class-pointer' ? '&dashboard=teacher' : ''}`, { waitUntil: 'domcontentloaded' });
    const start = t.getByRole('button', { name: 'Open this class' }); if (await start.isVisible().catch(() => false)) await start.click();
    if (name !== 'class-pointer') await expect(t.locator('#fttTeacherQuickLock')).toBeVisible({ timeout: 60000 });   // Class Pointer has its own lock in its bar
    await pair(t, name + ' ' + size, '/teacher-home.html');
    await shot(t, `teacher-${size}-${name}`);
  }
  await t.setViewportSize({ width: 1366, height: 768 });
  await t.goto(`${SITE}/teacher-home.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' }); await expect(t.locator('#thShell')).toBeVisible({ timeout: 60000 });
  await t.goto(`${SITE}/whats-new/index.html`, { waitUntil: 'domcontentloaded' }); await pair(t, 'whats new', '/teacher-home.html');
  await t.goto(`${SITE}/class-reports/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' }); await pair(t, 'reports', '/teacher-home.html');
  await t.locator('#b3NavBack').click(); await expect.poll(() => at(t), { timeout: 30000 }).toBe('/whats-new/index.html');
  await pair(t, 'whats new again', '/teacher-home.html');
  await t.locator('#b3NavHome').click(); await expect.poll(() => at(t), { timeout: 30000 }).toBe('/teacher-home.html');
  await ctx.close();
});

// Homework only opens on the main staging address (its guard refuses a branch's preview), so the browser stays on that
// address and gets every page file from this branch's preview.
test('homework: Back and Home for the teacher and the boy', async ({ browser }) => {
  const MAIN = 'https://fun-torah-tools-staging.web.app';
  await openItem(CLASS, 'homework');
  const open = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const p = await ctx.newPage(); watch = await watchPage(p);
    // After watchPage: the newest page route is asked first.
    await p.route(MAIN + '/**', async r => { await r.fulfill({ response: await r.fetch({ url: r.request().url().replace(MAIN, SITE) }) }); });
    return p;
  };
  const t = await open(); await signInAdult(t, teacherAccount as any, MAIN);
  const b = await open(); await signInBoy(b, MAIN);
  for (const [size, width, height] of SIZES) {
    await t.setViewportSize({ width, height });
    await t.goto(`${MAIN}/assignment-center/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#app')).toBeVisible({ timeout: 60000 }); await pair(t, 'teacher homework ' + size, '/teacher-home.html'); await shot(t, `teacher-${size}-homework`);
    await b.setViewportSize({ width, height });
    await b.goto(MAIN + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' });
    await pair(b, 'boy homework ' + size, '/index.html'); await shot(b, `boy-${size}-homework`);
  }
  await t.context().close(); await b.context().close();
});
