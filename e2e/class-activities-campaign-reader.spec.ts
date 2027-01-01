import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { overlapsAtEverySize } from './helpers/overlap-detector';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { school, me, teacher } = require('../tests/helpers/class-activities-campaign-world.cjs');

// One coordinator reads the mivtza's report and nothing else (issue #1705): the real pages and server code, a pretend database and sign-in.
const ROOT = path.join(__dirname, '..'), SITE = 'https://sols.test', REAL = /^\/(class-activities\/|site-class\.js)/, coord = teacher('coord'), stranger = teacher('nobody');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const PEOPLE: Record<string, any> = { me, coord, stranger };
// signedIn: who is signed in when the page opens. picks: whom the Google window gives, one after the other ('' = the window was closed).
async function open(page: Page, w: any, file: string, signedIn: string, picks: string[] = []) {
  const asked: any[] = [];
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url()), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (u.pathname.endsWith('/firebase-app-compat.js')) return route.fulfill({ contentType: 'text/javascript', body: `(function(){var P=${JSON.stringify(picks)},L=[],K='fakeUser';
      var make=n=>n?{uid:n,getIdToken:async()=>n}:null,was=sessionStorage.getItem(K),A={currentUser:make(was===null?${JSON.stringify(signedIn)}:was),
        onAuthStateChanged:f=>{L.push(f);setTimeout(()=>f(A.currentUser));return()=>{L=L.filter(x=>x!==f)}},setPersistence:async()=>{},
        set:n=>{sessionStorage.setItem(K,n);A.currentUser=make(n);L.slice().forEach(f=>f(A.currentUser))},
        signInWithPopup:async()=>{var n=P.shift();if(!n)throw Object.assign(new Error('closed'),{code:'auth/popup-closed-by-user'});A.set(n)},signOut:async()=>A.set('')};
      var auth=()=>A;auth.GoogleAuthProvider=function(){this.setCustomParameters=()=>{}};auth.Auth={Persistence:{SESSION:'session'}};window.firebase={apps:[1],auth:auth,database:()=>({})}})()` });
    if (u.origin === SITE) {
      const f = path.join(ROOT, u.pathname);
      return REAL.test(u.pathname) && fs.existsSync(f) ? route.fulfill({ contentType: TYPES[path.extname(f)] || 'text/plain', body: fs.readFileSync(f) }) : route.fulfill({ contentType: 'text/javascript', body: '' });
    }
    if (u.pathname !== '/classActivities') return route.abort();
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const who = PEOPLE[(route.request().headers().authorization || '').replace('Bearer ', '')], body = route.request().postDataJSON(); asked.push(body.action);
    try { return await route.fulfill({ headers: cors, json: await w.run(who, body) }); } catch (e: any) { return route.fulfill({ status: e.code || 500, headers: cors, json: { error: e.message } }); }
  });
  await page.goto(SITE + '/class-activities/' + file);
  return asked;
}
const shot = (p: Page, name: string) => p.screenshot({ path: test.info().outputPath(name + '.png') });
const fits = async (p: Page) => { expect(await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true); expect(await overlapsAtEverySize(p)).toEqual([]); await p.setViewportSize({ width: 1366, height: 768 }); };
async function started() {
  const s = await school(), id = await s.give(); await s.send(id, 'a0', 'sec01', 'e1', 'I helped'); await s.send(id, 'b0', 'sec01', 'e2', 'I shared'); await s.decide(id, 'sec01', 'a0', 'e1', 'approve');
  for (const p of [coord, stranger]) s.w.accounts[p.email] = { uid: p.uid, email: p.email, verified: true, google: true, disabled: false, claims: {} };
  return s;
}

test('the owner lets one coordinator see the report, and takes it away', async ({ page }) => {
  const { w } = await started(); await open(page, w, 'campaign-report.html', 'me'); await expect(page.locator('.tile')).toHaveCount(23); await fits(page);
  await page.getByRole('button', { name: 'Who can see this' }).click(); await expect(page.locator('#box')).toContainText('mivtza-report.html'); await fits(page); await shot(page, '01-owner-nobody-yet');
  await page.getByRole('button', { name: 'Let them see it' }).click(); await expect(page.locator('#status')).toContainText('Type their email first');
  await page.getByLabel('Coordinator’s email').fill('new@example.test'); await page.getByRole('button', { name: 'Let them see it' }).click(); await expect(page.locator('#status')).toContainText('has not signed in here'); await expect(page.getByLabel('Coordinator’s email')).toHaveValue('new@example.test'); await fits(page);
  await page.getByLabel('Coordinator’s email').fill(coord.email); await page.getByRole('button', { name: 'Let them see it' }).click(); await expect(page.locator('#box')).toContainText(coord.email + ' can see this report.'); await fits(page); await shot(page, '02-owner-added');
  expect(w.data.teacherAddons.campaignReader.uid).toBe('coord');
  await page.reload(); await page.getByRole('button', { name: 'Who can see this' }).click(); await page.getByRole('button', { name: 'Remove' }).click(); await expect(page.locator('#status')).toContainText('Removed'); await expect(page.getByLabel('Coordinator’s email')).toBeVisible();
  expect(w.data.teacherAddons.campaignReader).toBeUndefined(); await page.getByRole('button', { name: 'All classes' }).click(); await expect(page.locator('.tile')).toHaveCount(23);
});

test('the coordinator signs in, reads every class and downloads the file, but can change nothing; then it is taken away', async ({ page }) => {
  const { w } = await started(); await w.run(me, { action: 'campaignReader', email: coord.email });
  const asked = await open(page, w, 'mivtza-report.html', '', ['', 'stranger', 'coord']), google = page.getByRole('button', { name: 'Sign in with Google' });
  await expect(google).toBeVisible(); expect(asked).toEqual([]); await fits(page); await shot(page, '03-coordinator-sign-in');
  await google.click(); await expect(page.locator('#msg')).toContainText('did not finish');
  await google.click(); await expect(page.locator('#msg')).toContainText('This account cannot see this report'); await expect(page.locator('#app')).toBeHidden(); await fits(page); await shot(page, '04-wrong-account');
  await page.getByRole('button', { name: 'Use another account' }).click(); await expect(page.locator('.tile')).toHaveCount(23); await expect(page.locator('#totals')).toContainText('1approved acts'); await fits(page); await shot(page, '05-coordinator-report');
  for (const no of [/Who can see/, /Upload/, /Approve$/]) await expect(page.getByRole('button', { name: no })).toHaveCount(0); await expect(page.getByRole('link')).toHaveCount(0);
  await page.locator('[data-class=sec01]').click(); await expect(page.locator('.item')).toContainText('Ari 0'); await fits(page); await shot(page, '06-coordinator-class');
  await page.getByRole('button', { name: 'All classes' }).click(); const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download for a spreadsheet' }).click()]);
  const text = fs.readFileSync(await file.path(), 'utf8'); expect(text.split('\r\n')).toHaveLength(3); expect(text).toContain('Ari 0');
  await page.locator('[data-class=sec01]').click(); await expect(page.locator('.item')).toBeVisible(); await page.getByRole('button', { name: 'All classes' }).click();
  await w.run(me, { action: 'campaignReader', remove: true }); await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.locator('#msg')).toContainText('cannot see this report'); await expect(page.locator('#app')).toBeHidden(); await expect(page.locator('.tile')).toHaveCount(0);
  expect([...new Set(asked)]).toEqual(['campaignReport']);
  await page.getByRole('button', { name: 'Sign out' }).click(); await expect(google).toBeVisible();
});
