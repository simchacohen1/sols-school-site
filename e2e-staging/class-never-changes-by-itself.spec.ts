import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Bug on live: teacher pages kept switching the shared class to B3 ET while the owner worked in B3 WT.
// On a staging preview, with fictional classes only: the shared class is set to class A, then every teacher page
// is opened with a link to class B (like a stale ?class=et link) and with no link at all. The shared class must
// still be A afterwards, and a second tab opened on B must not move the first tab.
//   FTT_CLASSKEEP_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app   (set by the Actions run)
const SITE = String(process.env.FTT_CLASSKEEP_PREVIEW || process.env.FTT_PREVIEW_URL || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('The preview must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_CLASSKEEP_SHOTS || path.join('staging-results', 'class-keep-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !owner, 'Needs a staging preview address and the fictional staging credentials.');
test.setTimeout(300000);

const A = 'TEST-BEIS';   // the class the owner is working in
const B = 'TEST-ALEF';   // the class a stale link names
const PAGES = [
  { name: 'teacher-home', url: '/teacher-home.html' },
  { name: 'class-dashboard', url: '/class-dashboard/index.html' },
  { name: 'chazara-teacher', url: '/chazara/teacher.html' },
  { name: 'activity-history', url: '/activity-history/index.html' },
  { name: 'sync-to-nigri', url: '/sync-to-nigri/index.html' },
  { name: 'admin-class-access', url: '/admin.html?tab=access' },
  { name: 'davening-wt', url: '/davening_student_app_wt/index.html', noLink: true },
];
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const shared = (page: Page) => page.evaluate(() => {
  const o: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith('b3TeacherClass')) o[k] = localStorage.getItem(k)!; }
  return o;
});

test('opening teacher pages (linked to another class, or not linked) never changes the shared class', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  const uid = await page.evaluate(async ({ email, password }) => {
    const cred = await (window as any).firebase.auth().signInWithEmailAndPassword(email, password);
    return cred.user.uid as string;
  }, { email: owner!.email, password: owner!.password });
  // The owner has chosen class A for the whole site.
  const seed = async (p: Page) => p.evaluate(({ uid, A }) => {
    for (const k of ['b3TeacherClass:' + uid, 'b3TeacherClass:*', 'b3TeacherClassLast:' + uid, 'b3TeacherClassLast:*']) localStorage.setItem(k, A);
  }, { uid, A });
  await seed(page);

  const results: string[] = [];
  for (const p of PAGES) {
    const tab = await ctx.newPage();
    const urls = p.noLink ? [p.url] : [p.url + (p.url.includes('?') ? '&' : '?') + 'class=' + B, p.url];
    for (const u of urls) {
      await tab.goto(SITE + u, { waitUntil: 'domcontentloaded' });
      await tab.waitForTimeout(7000);   // let sign-in, the class gate and every panel finish loading
      const keys = await shared(tab);
      const bad = Object.entries(keys).filter(([, v]) => v !== A);
      if (bad.length) results.push(p.name + ' ' + u + ' changed the shared class: ' + JSON.stringify(keys));
      await shot(tab, p.name + (u.includes('class=') ? '-linked-to-other-class' : '-no-link'));
    }
    await tab.close();
  }
  expect(results, results.join('\n')).toEqual([]);
  await ctx.close();
});

test('a second tab opened on another class does not move the first tab', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const first = await ctx.newPage();
  await first.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await first.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  const uid = await first.evaluate(async ({ email, password }) => {
    const cred = await (window as any).firebase.auth().signInWithEmailAndPassword(email, password);
    return cred.user.uid as string;
  }, { email: owner!.email, password: owner!.password });
  await first.evaluate(({ uid, A }) => {
    for (const k of ['b3TeacherClass:' + uid, 'b3TeacherClass:*', 'b3TeacherClassLast:' + uid, 'b3TeacherClassLast:*']) localStorage.setItem(k, A);
  }, { uid, A });
  await first.goto(SITE + '/chazara/teacher.html?class=' + A, { waitUntil: 'domcontentloaded' });
  await first.waitForTimeout(6000);
  await shot(first, 'tab1-on-class-A');
  const second = await ctx.newPage();
  await second.goto(SITE + '/chazara/teacher.html?class=' + B, { waitUntil: 'domcontentloaded' });
  await second.waitForTimeout(6000);
  await shot(second, 'tab2-opened-on-class-B');
  await first.waitForTimeout(3000);
  expect(new URL(first.url()).searchParams.get('class'), 'tab 1 stays on its class').toBe(A);
  expect((await shared(first))['b3TeacherClass:*']).toBe(A);
  await shot(first, 'tab1-still-on-class-A');
  await ctx.close();
});
