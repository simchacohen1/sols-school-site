import { test, expect, devices, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInStudent } from './staging-common';

// Signed-in teachers go straight in (2026-12-13, follow-up to #1342).
// After the phone sign-in change, a page that thought it had just come back from Google waited on Google's answer
// (up to 20 s) before using the saved sign-in, and the home page showed its sign-in cards meanwhile.
//
// Checks, at a laptop (1366x768) and at iPhone size, as the fictional staging teacher (never live):
//  1. A teacher with a saved sign-in opens Teacher Home in a new tab quickly, and never sees a sign-in card first.
//  2. The same with an OLD "back from Google" flag in the tab (copied from another tab): no wait, no false message.
//  3. Teacher Home and the home page say "Loading…" (not the sign-in cards) while the sign-in is checked.
//  4. The home page never shows the Teacher Sign In card to a signed-in boy ("Test Student A1") or a signed-in teacher,
//     from the first moment of loading, after sign-in and after a reload.
//  5. Signed out, Teacher Home still ends on its sign-in card, and a fresh failed return from Google says why.
//
// The fictional teacher signs in with a password (a robot cannot use a real Google account). The site treats a password
// login in a teacher tab as "not the teacher" and swaps in the remembered Google login, so for THIS spec only the one
// provider check in site-settings.js is widened to accept the password login. Nothing else is changed.
//
//   FTT_SIGNINFAST_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app

const SITE = String(process.env.FTT_SIGNINFAST_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SIGNINFAST_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SIGNINFAST_SHOTS || path.join('staging-results', 'signin-fast-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF') as any;
test.skip(!SITE || !teacher, 'Needs FTT_SIGNINFAST_PREVIEW and the staging teacher account.');

const sizes = [
  { name: 'laptop', options: { viewport: { width: 1366, height: 768 } } },
  { name: 'iphone', options: (() => { const { defaultBrowserType, ...rest } = devices['iPhone 13']; return rest; })() },
];

async function newContext(browser: Browser, options: any, browserName: string): Promise<BrowserContext> {
  const opts = { ...options };
  if (browserName === 'firefox') { delete opts.isMobile; delete opts.hasTouch; }
  const context = await browser.newContext(opts);
  await context.route(/\/site-settings\.js(\?|$)/, async route => {
    const body = await (await route.fetch()).text();
    const widened = body.replace('p && p.providerId === "google.com"', 'p && (p.providerId === "google.com" || p.providerId === "password")');
    if (widened === body) throw new Error('site-settings.js provider check not found');
    await route.fulfill({ status: 200, contentType: 'application/javascript', body: widened });
  });
  return context;
}

// Puts the fictional teacher into the browser's remembered sign-in, the way a Google sign-in leaves it.
async function rememberTeacher(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!((window as any).firebase?.auth && (window as any).B3_FIREBASE_CONFIG), null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => {
    const fb = (window as any).firebase;
    const app = fb.apps.find((a: any) => a.name === 'FTTRememberedTeacher') || fb.initializeApp((window as any).B3_FIREBASE_CONFIG, 'FTTRememberedTeacher');
    await app.auth().setPersistence(fb.auth.Auth.Persistence.LOCAL);
    await app.auth().signInWithEmailAndPassword(email, password);
    localStorage.setItem('b3TeacherWasSignedIn', '1');
  }, { email: teacher.email, password: teacher.password });
  await page.close();
}

// Records, every 25 ms from the first moment, whether a sign-in card or the teacher page is on screen.
async function watchSignIn(page: Page) {
  await page.addInitScript(() => {
    const w = window as any; const t0 = performance.now(); w.__seen = {};
    const visible = (sel: string) => Array.from(document.querySelectorAll(sel)).some(e => {
      const r = (e as HTMLElement).getBoundingClientRect(); const cs = getComputedStyle(e as HTMLElement);
      const html = document.documentElement;
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !html.classList.contains('b3-teacher-pending') && !html.classList.contains('b3-loading');
    });
    const marks: Record<string, string> = { signInCard: '#login, #teacherSignInCard, #loginCard', teacherPage: '#thShell:not(.hidden)' };
    const iv = setInterval(() => { for (const k in marks) if (w.__seen[k] == null && visible(marks[k])) w.__seen[k] = Math.round(performance.now() - t0); }, 25);
    setTimeout(() => clearInterval(iv), 30000);
  });
}

// Records whether the home page's Teacher Sign In card was ever on screen.
async function watchTeacherCard(page: Page) {
  await page.addInitScript(() => {
    const w = window as any; w.__teacherCardSeen = 0;
    const iv = setInterval(() => {
      const c = document.getElementById('teacherSignInCard');
      if (!c || document.documentElement.classList.contains('b3-loading')) return;
      const r = c.getBoundingClientRect(); const cs = getComputedStyle(c);
      if (r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden') w.__teacherCardSeen += 1;
    }, 25);
    setTimeout(() => clearInterval(iv), 30000);
  });
}

for (const size of sizes) {
  test(`${size.name}: a signed-in teacher opens Teacher Home straight away, no sign-in card first`, async ({ browser, browserName }, info) => {
    const context = await newContext(browser, size.options, browserName);
    await rememberTeacher(context);
    for (const [label, oldFlag] of [['new tab', false], ['new tab with an old back-from-Google flag', true]] as const) {
      const page = await context.newPage();
      if (oldFlag) await page.addInitScript(() => { if (!sessionStorage.getItem('__seeded')) { sessionStorage.setItem('__seeded', '1'); sessionStorage.setItem('b3GoogleRedirectSignIn', String(Date.now() - 30 * 60 * 1000)); } });
      await watchSignIn(page);
      await page.goto(SITE + '/teacher-home.html', { waitUntil: 'commit' });
      await page.waitForFunction(() => (window as any).__seen?.teacherPage != null, null, { timeout: 20000 });
      const seen = await page.evaluate(() => (window as any).__seen);
      console.log(`${info.project.name} ${size.name} ${label}:`, JSON.stringify(seen));
      expect(seen.signInCard, `${label}: no sign-in card before the teacher page`).toBeUndefined();
      expect(seen.teacherPage, `${label}: Teacher Home shows within 6 s`).toBeLessThan(6000);
      if (oldFlag) expect(await page.evaluate(() => sessionStorage.getItem('b3GoogleRedirectSignIn'))).toBeNull();
      await page.screenshot({ path: path.join(SHOTS, `${info.project.name}-${size.name}-0${oldFlag ? 2 : 1}-teacher-home-signed-in${oldFlag ? '-old-flag' : ''}.png`) });
      await page.close();
    }
    await context.close();
  });

  test(`${size.name}: "Loading…" (not the sign-in cards) while the sign-in is checked`, async ({ browser, browserName }, info) => {
    const context = await newContext(browser, size.options, browserName);
    await rememberTeacher(context);
    for (const [pagePath, shot] of [['/teacher-home.html', '03-teacher-home-loading'], ['/', '04-home-loading']] as const) {
      const page = await context.newPage();
      await watchSignIn(page);
      // What the loading cover says, read the first time it is on screen.
      await page.addInitScript(() => {
        const w = window as any; w.__cover = null;
        const iv = setInterval(() => {
          const html = document.documentElement;
          if (w.__cover == null && html.classList.contains('b3-loading')) w.__cover = getComputedStyle(html, '::before').content;
        }, 5);
        setTimeout(() => clearInterval(iv), 15000);
      });
      await page.goto(SITE + pagePath, { waitUntil: 'commit' });
      await page.waitForFunction(() => (window as any).__cover != null, null, { timeout: 15000 });
      expect(await page.evaluate(() => (window as any).__cover), `${pagePath}: the loading cover says Loading…`).toContain('Loading…');
      await page.screenshot({ path: path.join(SHOTS, `${info.project.name}-${size.name}-${shot}.png`) });
      await page.waitForTimeout(3000);
      expect(await page.evaluate(() => (window as any).__seen.signInCard), `${pagePath}: no sign-in card for a signed-in teacher`).toBeUndefined();
      await page.close();
    }
    await context.close();
  });

  test(`${size.name}: home page, a signed-in boy and a signed-in teacher never see the Teacher Sign In card`, async ({ browser, browserName }, info) => {
    test.skip(!boy, 'Needs a fictional TEST-ALEF boy.');
    // The boy.
    const boyContext = await newContext(browser, size.options, browserName);
    const page = await boyContext.newPage();
    await signInStudent(page, boy, SITE);
    await page.waitForTimeout(3000);
    await expect(page.locator('#studentBar')).toBeVisible();
    await expect(page.locator('#teacherSignInCard'), 'boy, right after sign-in').toBeHidden();
    await page.screenshot({ path: path.join(SHOTS, `${info.project.name}-${size.name}-06-boy-home-no-teacher-card.png`) });
    await watchTeacherCard(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    await page.waitForTimeout(3000);
    expect(await page.evaluate(() => (window as any).__teacherCardSeen), 'boy: the teacher card never appears while the page reloads').toBe(0);
    await expect(page.locator('#teacherSignInCard')).toBeHidden();
    await page.screenshot({ path: path.join(SHOTS, `${info.project.name}-${size.name}-07-boy-home-after-reload.png`) });
    await boyContext.close();
    // The teacher (saved sign-in, new tab).
    const teacherContext = await newContext(browser, size.options, browserName);
    await rememberTeacher(teacherContext);
    const tpage = await teacherContext.newPage();
    await watchTeacherCard(tpage);
    await tpage.goto(SITE + '/?stay=1', { waitUntil: 'domcontentloaded' });
    await expect(tpage.locator('#studentBar')).toBeVisible({ timeout: 30000 });
    await tpage.waitForTimeout(3000);
    expect(await tpage.evaluate(() => (window as any).__teacherCardSeen), 'teacher: the teacher card never appears').toBe(0);
    await tpage.screenshot({ path: path.join(SHOTS, `${info.project.name}-${size.name}-08-teacher-home-page-no-teacher-card.png`) });
    await teacherContext.close();
  });

  test(`${size.name}: signed out, Teacher Home ends on its sign-in card; a failed return from Google says why`, async ({ browser, browserName }, info) => {
    const context = await newContext(browser, size.options, browserName);
    const page = await context.newPage();
    const start = Date.now();
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#login')).toBeVisible({ timeout: 15000 });
    console.log(`${info.project.name} ${size.name} signed-out sign-in card after ${Date.now() - start} ms`);
    await expect(page.locator('#teacherSignInStatus')).not.toContainText('did not finish');
    // A fresh trip to Google that came back with no login.
    await page.evaluate(() => sessionStorage.setItem('b3GoogleRedirectSignIn', String(Date.now())));
    const again = Date.now();
    await page.goto(SITE + '/teacher-home.html?again=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#teacherSignInStatus')).toContainText('Google sign-in did not finish', { timeout: 15000 });
    expect(Date.now() - again, 'the failed return is reported within 10 s').toBeLessThan(10000);
    await page.screenshot({ path: path.join(SHOTS, `${info.project.name}-${size.name}-05-failed-return-message.png`) });
    await context.close();
  });
}
