import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Opening sols.tools again and again must never leave a signed-in teacher on the "Teacher & administrator sign in" card.
// Staging preview and fictional accounts only; nothing is written.
const SITE = String(process.env.FTT_LANDING_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LANDING_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_LANDING_SHOTS || path.join('staging-results', 'landing-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
test.skip(!SITE || !credentials, 'Needs a staging preview address and the fictional staging credentials.');
test.setTimeout(15 * 60 * 1000);
const TIMES = 25;

// Where the saved sign-in is kept (names of the places only, never a value).
const copies = (page: Page) => page.evaluate(async () => {
  const has = (s: Storage) => Object.keys(s).filter(k => k.startsWith('firebase:authUser')).map(k => k.split(':').pop());
  const db = await new Promise<string[]>(resolve => {
    const r = indexedDB.open('firebaseLocalStorageDb');
    r.onerror = () => resolve(['(cannot open)']);
    r.onsuccess = () => {
      try {
        const q = r.result.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage').getAllKeys();
        q.onsuccess = () => { r.result.close(); resolve(q.result.map(k => String(k)).filter(k => k.startsWith('firebase:authUser')).map(k => k.split(':').pop()!)); };
      } catch { r.result.close(); resolve(['(empty)']); }
    };
  });
  return { session: has(sessionStorage), local: has(localStorage), indexedDb: db };
});

for (const [file, name, address, savedTwice] of [
  ['plain', 'as the test account is', '/', false],
  ['google', 'saved twice, like a real Google teacher', '/', true],
  ['direct', 'Teacher Home opened directly (comparison)', '/teacher-home.html', false]
] as const) {
  test(`${TIMES} times, ${name}: always Teacher Home, never the sign-in card`, async ({ browser }) => {
    const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
    const failed: unknown[] = [];
    try {
      await signInAdult(page, credentials!.adultAccounts.find(a => a.role === 'teacher')!, SITE);
      await page.waitForTimeout(3000);
      if (savedTwice) await page.evaluate(async () => {
        // What Google sign-in does here (site-settings.js): this tab keeps one copy, the remembered app another.
        const fb = (window as any).firebase, P = fb.auth.Auth.Persistence, user = fb.auth().currentUser;
        const saved = (fb.apps.find((a: any) => a.name === 'FTTRememberedTeacher') || fb.initializeApp(fb.app().options, 'FTTRememberedTeacher')).auth();
        // The page treats a login as a teacher's only when Google is one of its providers; Firebase keeps this mark in the saved copy.
        const inner = user._delegate || user;
        inner.providerData.push({ ...inner.providerData[0], providerId: 'google.com' });
        await saved.setPersistence(P.LOCAL);
        await saved.updateCurrentUser(user);
        await fb.auth().setPersistence(P.SESSION);
        await fb.auth().updateCurrentUser(user);
      });
      const start = await copies(page);
      for (let i = 1; i <= TIMES; i += 1) {
        await page.goto(SITE + address, { waitUntil: 'commit' });
        await page.waitForURL(/teacher-home/, { timeout: 45000 });
        const shell = page.locator('#thShell'), card = page.locator('#teacherSignInStatus');
        await expect(shell.or(card).filter({ visible: true }).first()).toBeVisible({ timeout: 45000 });
        if (await shell.isVisible()) {
          if (savedTwice && i === 1) {
            const kinds = await page.evaluate(() => (window as any).firebase.auth().currentUser.providerData.map((p: any) => p.providerId));
            expect(kinds, 'the account still counts as a Google login').toContain('google.com');
          }
          continue;
        }
        const now = await copies(page);
        await page.waitForTimeout(6000);
        const shownLater = await shell.isVisible();
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(8000);
        const afterReload = await shell.isVisible();
        failed.push({ i, now, shownLater, afterReload });
        if (!afterReload) break;
      }
      fs.writeFileSync(path.join(SHOTS, 'repeat-' + file + '.json'), JSON.stringify({ start, failed }, null, 1));
      expect(failed).toEqual([]);
    } finally { await page.context().close(); }
  });
}
