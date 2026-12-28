import { test, expect } from '@playwright/test';
import path from 'node:path';
import crypto from 'node:crypto';
import { STAGING_PROJECT, loadCredentials, signInAdult } from './staging-common';
import { teacherAccessFlow } from './yiddish-access-flow';

// Issue 1580 on the REAL staging server: the pages call the deployed function yiddishApi in fun-torah-tools-staging (backend/functions-staging/yiddish.js)
// and it reads and writes the staging database. Only this run's own temporary class and the fictional boys are used; everything written is removed.
// Skipped (NOT VERIFIED) until this version is deployed: staging also had an older yiddishApi, from before Story 2.
const FN = `https://us-central1-${STAGING_PROJECT}.cloudfunctions.net/yiddishApi`, DB = `https://${STAGING_PROJECT}-default-rtdb.firebaseio.com/`;
const TOKEN = String(process.env.ACCESS_TOKEN || '');
const SITE = String(process.env.FTT_YDEPLOYED_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/.test(SITE)) throw new Error('FTT_YDEPLOYED_PREVIEW must be a fun-torah-tools-staging preview address.');
const CLASS = String(process.env.FTT_YDEPLOYED_CLASS || '');
const SHOTS = process.env.FTT_YDEPLOYED_SHOTS || path.join('staging-results', 'ydeployed-shots');
const credentials = loadCredentials();
const boys = ['A1', 'A2'].map(k => credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name.endsWith(k)));
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !CLASS || !boys[0] || !boys[1] || !owner, 'NOT VERIFIED: needs the staging preview, the run\'s own class and the fictional staging credentials.');
test.setTimeout(7 * 60 * 1000);

const OWN = ['yiddishPrivate/classes/b3-2026/' + CLASS, 'b3Games/workspaces/b3-2026/contentGrants/' + CLASS, 'b3Games/workspaces/b3-2026/classes/' + CLASS + '/toolGrants/yiddish'];
const sessions = new Set<string>();
// Only this run's own class, and the Yiddish sign-ins this run made.
const db = async (method: string, p: string, v?: any) => {
  if (!OWN.some(o => p === o || p.startsWith(o + '/')) && !(method === 'DELETE' && sessions.has(p))) throw new Error('refusing to touch ' + p);
  const r = await fetch(DB + p + '.json?access_token=' + encodeURIComponent(TOKEN), { method, body: v === undefined ? undefined : JSON.stringify(v) });
  if (!r.ok) throw new Error(method + ' ' + p + ' ' + r.status); return r.json();
};
test.afterAll(async () => {
  if (!TOKEN || !/^TEST-[A-Z0-9-]+$/.test(CLASS) || /^TEST-(ALEF|BEIS)$/.test(CLASS)) return;
  for (const p of [...sessions, OWN[0], OWN[1]]) await db('DELETE', p);
});

test('on the deployed staging function: the teacher opens and closes Story 2 and the boys follow', async ({ browser }) => {
  if (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || /^TEST-(ALEF|BEIS)$/.test(CLASS)) throw new Error('needs its own temporary class');
  const probe = await fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"action":"status"}' });
  test.skip(probe.headers.get('x-staging-version') !== 'story2-teacher-only', 'NOT VERIFIED: this version of yiddishApi is not deployed on staging.');
  expect(TOKEN, 'staging database token').not.toBe('');
  const seen: string[] = [];
  const run = await teacherAccessFlow({ browser, site: SITE, classId: CLASS, shots: SHOTS, boys: boys as any, teacher: owner!, backend: {
    get: p => db('GET', p), set: async (p, v) => { await db('PUT', p, v); }, addBoy: async () => { /* the run's class already has him */ },
    attach: async page => {
      page.on('response', r => { if (r.url() === FN && r.request().method() === 'POST') seen.push(String(r.status())); });
      page.on('request', r => { if (r.url() !== FN || r.method() !== 'POST') return; const t = r.postDataJSON()?.token; if (/^[a-f0-9]{48}$/.test(t || '')) sessions.add('yiddishPrivate/sessions/' + crypto.createHash('sha256').update(t).digest('hex')); });
      await page.addInitScript(url => {
        Object.defineProperty(window, 'YiddishStagingFixture', { set() { /* the page's stand-in is not used here */ }, get: () => async (action: string, data: any) => {
          const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, token: sessionStorage.getItem('yiddishSession'), ...data }) }), body = await r.json();
          if (!r.ok) throw Object.assign(new Error(body.error), { status: r.status, details: body.details });
          return body;
        } });
      }, FN);
    },
  } });
  expect(seen.filter(s => s === '200').length, 'answers from the deployed function').toBeGreaterThan(10);
  expect(seen.filter(s => s.startsWith('5'))).toEqual([]);

  // Signed out, another class's teacher, and the live site's address are refused.
  const post = (body: any, origin = SITE) => fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(body) });
  expect((await post({ action: 'status', story: 2 })).status).toBe(401);
  expect((await post({ action: 'teacherLoad', classId: CLASS, idToken: 'x' })).status).toBe(403);
  for (const o of ['https://sols.tools', 'https://www.sols.tools']) expect((await post({ action: 'status' }, o)).headers.get('access-control-allow-origin')).toBeNull();
  const alef = credentials!.adultAccounts.find(a => a.email.startsWith('teacher.alef@'))!, page = await (await browser.newContext()).newPage();
  await signInAdult(page, alef, SITE);
  const idToken = await page.evaluate(() => (window as any).firebase.auth().currentUser.getIdToken());
  expect((await post({ action: 'teacherStory1Words', classId: CLASS, idToken })).status, 'the class\'s own teacher').toBe(200);
  expect((await post({ action: 'teacherStory1Words', classId: 'TEST-BEIS', idToken })).status, 'another class').toBe(403);
  await page.context().close(); await run.close();
});
