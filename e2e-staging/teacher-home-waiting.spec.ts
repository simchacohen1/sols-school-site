import { test, expect, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Teacher Home "Waiting for you": red counts on the tiles / menu and one line on top, for the selected class only.
// The fictional TEST-ALEF teacher with the run's own TWO temporary classes; the spec puts real waiting items in the staging database
// (homework handed in, Posuk recordings, a Chazara request, a prize purchase, an unread message, a bug report) and removes them after.
//   FTT_THWAIT_PREVIEW, FTT_THWAIT_CLASS, FTT_THWAIT_CLASS2, FTT_THWAIT_SHOTS, FTT_STAGING_CREDENTIALS_FILE. ci:owner-teaches
const SITE = String(process.env.FTT_THWAIT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_THWAIT_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_THWAIT_CLASS || ''), CLASS2 = String(process.env.FTT_THWAIT_CLASS2 || '');
for (const c of [CLASS, CLASS2]) if (c && (!/^TEST-[A-Z0-9-]+$/.test(c) || ['TEST-ALEF', 'TEST-BEIS'].includes(c))) throw new Error('Use your own temporary classes.');
const SHOTS = process.env.FTT_THWAIT_SHOTS || path.join('staging-results', 'teacher-home-waiting');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && /^teacher\.alef@/.test(a.email));
test.skip(!SITE || !CLASS || !CLASS2 || !owner || !teacher, 'NOT VERIFIED: set the FTT_THWAIT_* variables and the fictional credentials');
test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);

const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com', WS = 'b3Games/workspaces/b3-2026';
const BOY1 = 'test_student_alef', BOY2 = 'test_student_alef2'; // both are in CLASS, only BOY1 is in CLASS2
const RUN = 'zzwait' + CLASS.replace(/[^A-Za-z0-9]/g, '').slice(-14);
const token = () => process.env.ACCESS_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
const url = (p: string) => `${DB}/${p}.json?access_token=${encodeURIComponent(token())}`;
async function patch(values: Record<string, unknown>) {
  const r = await fetch(url(''), { method: 'PATCH', body: JSON.stringify(values) });
  if (!r.ok) throw new Error('seed failed ' + r.status);
}
async function read(p: string): Promise<any> { const r = await fetch(url(p)); if (!r.ok) throw new Error('read failed ' + r.status); return r.json(); }
const made = new Set<string>();
async function seed(values: Record<string, unknown>) { Object.keys(values).forEach(k => made.add(k)); await patch(values); }
const recording = (boy: string, n: number) => `posukPractice/submissions/${boy}/${RUN}_${n}`;
const pendingOf = (o: any) => Object.values(o || {}).filter((s: any) => s && s.id && s.status === 'pending').length;

test.beforeAll(async () => {
  const grants = { homework: true, 'posuk-practice-scroll': true, 'rashi-letters': true, chazara: true, shorashim: true, 'student-rewards': true };
  const v: Record<string, unknown> = {};
  for (const c of [CLASS, CLASS2]) for (const [k, on] of Object.entries(grants)) v[`${WS}/classes/${c}/toolGrants/${k}`] = on;
  await patch(v); // part of the temporary classes, deleted with them
  const now = Date.now();
  await seed({
    [recording(BOY1, 1)]: { id: RUN + '_1', status: 'pending', timestamp: now, createdAt: now },
    [recording(BOY2, 2)]: { id: RUN + '_2', status: 'pending', timestamp: now, createdAt: now },
    [recording(BOY2, 3)]: { id: RUN + '_3', status: 'pending', timestamp: now, createdAt: now },
    [`studentRewards/pointRequests/${RUN}_chz`]: { status: 'pending', source: 'chazara', practiceStudentId: BOY2, workspaceClassId: CLASS, amount: 1, reason: 'Playwright', createdAt: now },
    [`b3BugReports/reports/${RUN}_bug`]: { id: RUN + '_bug', at: now, source: 'student', role: 'student', status: 'pending_teacher', classId: CLASS, className: 'Temp', studentId: BOY1, studentName: 'Test Student A1', reason: 'stuck', page: '/' },
    [`b3BugReports/byClass/${CLASS}/${RUN}_bug`]: true,
  });
});
test.afterAll(async () => { if (made.size) await patch(Object.fromEntries([...made].map(k => [k, null]))); });

// The staging Homework server only accepts the main staging address, not preview addresses: pass its calls on to the same real server from there.
async function allowHomework(page: Page) {
  await page.context().route('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/homeworkPortal', async route => {
    const cors = { 'access-control-allow-origin': SITE, 'access-control-allow-headers': 'content-type,authorization', 'access-control-allow-methods': 'POST' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    try {
      const r = await route.fetch({ headers: { ...route.request().headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
      await route.fulfill({ response: r, headers: { ...r.headers(), ...cors } });
    } catch { await route.abort().catch(() => undefined); } // the page moved on
  });
  // The Homework page also refuses unknown preview addresses (staging-guard.js). Allow this one; it still insists on the staging project.
  // Both files keep their own copy of the address list; only this preview is let through, and only for the staging project.
  const allow = async (file: RegExp, from: string, to: string) => page.context().route(file, async route => {
    const r = await route.fetch(), body = await r.text();
    if (!body.includes(from)) throw new Error(String(file) + ' changed');
    await route.fulfill({ response: r, body: body.replace(from, () => to) });
  });
  const mine = JSON.stringify(new URL(SITE).hostname);
  await allow(/assignment-center\/staging-guard\.js/, 'var hostOk = ', 'var hostOk = host === ' + mine + ' || ');
  await allow(/assignment-center\/homework-common\.js/, '(host === STAGING_HOST ||', '(host === ' + mine + ' || host === STAGING_HOST ||');
}
// On every tile with a count: the picture is still there, and picture, count and name each have their own space inside the tile.
const badTiles = (page: Page) => page.$$eval('.th-tile.has-wait', els => els.flatMap(t => {
  const box = (s: string) => t.querySelector(s)!.getBoundingClientRect(), T = t.getBoundingClientRect(), I = box('.th-ic'), B = box('.th-badge'), N = box('.th-name');
  const hit = (a: DOMRect, b: DOMRect) => a.left < b.right - .5 && b.left < a.right - .5 && a.top < b.bottom - .5 && b.top < a.bottom - .5;
  const out = [I, B, N].some(r => r.left < T.left - .5 || r.right > T.right + .5 || r.top < T.top - .5 || r.bottom > T.bottom + .5);
  return I.width < 28 || hit(I, B) || hit(B, N) || hit(I, N) || out ? [(t as HTMLElement).dataset.tool + ' ' + JSON.stringify([I.width, I.height, hit(I, B), hit(B, N), hit(I, N), out])] : [];
}));
async function openHome(page: Page, account: { email: string; password: string }) {
  await allowHomework(page);
  await signInAdult(page, account, SITE);
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  const sel = page.getByLabel('Choose a class'), ready = page.locator('.th-sec').first();
  await sel.or(ready).or(page.locator('.th-ov')).first().waitFor({ timeout: 45000 });
  if (await sel.isVisible()) { await sel.selectOption(CLASS); await page.getByRole('button', { name: 'Open this class' }).click(); }
  await pick(page, CLASS);
}
async function pick(page: Page, id: string) {
  const p = page.locator('#homeClassPick');
  if ((await p.inputValue()) !== id) await p.selectOption(id);
  await expect(page.locator('.th-sec').first()).toBeVisible({ timeout: 45000 });
}
// Every count has answered, and none of them failed.
const closePrizePop = async (page: Page) => { for (const b of await page.locator('#b3PrizePop button').all()) await b.click().catch(() => undefined); };
const settled = async (page: Page) => {
  await expect(page.locator('#thWaiting')).not.toHaveClass(/is-loading|hidden/, { timeout: 70000 });
  await expect(page.locator('#thWaiting')).not.toContainText('Could not check');
};
const line = (page: Page) => page.$$eval('#thWaiting a', els => Object.fromEntries(els.map(e => [(e as HTMLElement).dataset.waiting, Number(e.querySelector('strong')!.textContent)])));
const badge = async (page: Page, sel: string) => { const b = page.locator(sel); return (await b.count()) ? Number((await b.first().innerText()).replace(/\D/g, '')) : 0; };
const tile = (page: Page, id: string) => badge(page, `.th-sec [data-tool="${id}"] > .th-badge`);
const noScroll = (page: Page) => page.evaluate(() => { const b = document.getElementById('thHomeBox')!; return document.documentElement.scrollHeight <= innerHeight + 1 && b.scrollHeight <= b.clientHeight + 1; });

test('teacher: counts per class, live changes, class switch, links, one screen, nothing overlaps', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    await openHome(page, teacher!);
    const uid = await page.evaluate(() => (window as any).firebase.auth().currentUser.uid);

    // A homework assignment made through the real server, then one boy's work marked as handed in; plus an unread message.
    const aid = await page.evaluate(async ({ cls, boy }) => {
      const t = await (window as any).firebase.auth().currentUser.getIdToken();
      const call = async (b: any) => { const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/homeworkPortal', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ classId: cls, ...b }) }); const d = await r.json(); if (!r.ok) throw new Error(d.error); return d; };
      await call({ action: 'create', type: 'other', title: 'Playwright waiting', details: '', publishNow: true, studentIds: [boy] });
      return (await call({ action: 'teacherList' })).assignments[0].id;
    }, { cls: CLASS, boy: BOY1 });
    const hw = `assignmentCenter/workspaces/b3-2026/classes/${CLASS}`;
    made.add(hw);
    await patch({ [`${hw}/students/${BOY1}/assignments/${aid}`]: { id: aid, status: 'submitted', submittedAt: Date.now(), updatedAt: Date.now(), answer: 'Playwright' } });
    await seed({ [`assignmentCenter/workspaces/b3-2026/dmSummary/adults/${uid}/${CLASS}/${BOY2}`]: { unread: 2, lastAt: Date.now(), lastText: 'Playwright', lastRole: 'student' } });

    // A prize purchase by the boy who is only in the first class. The boy's reward account is made by the server's own class sync.
    const load = await page.evaluate(async () => {
      const t = await (window as any).firebase.auth().currentUser.getIdToken();
      const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/studentRewardsTeacher', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ action: 'load' }) });
      return { status: r.status, root: (await r.json()).root || {} };
    });
    expect(load.status, 'Student Rewards server answers on staging').toBe(200);
    const rid = Object.keys(load.root.enrollments['b3_' + CLASS] || {}).find(id => load.root.students[id]?.b3StudentId === BOY2)!;
    expect(rid, 'the boy has a rewards account in this class').toBeTruthy();
    await seed({
      [`studentRewards/rewards/${RUN}_prize`]: { id: RUN + '_prize', name: 'Playwright prize', cost: 1, active: true, ownerClassId: 'b3_' + CLASS },
      [`studentRewards/redemptionsByStudent/${rid}/${RUN}_buy`]: { rewardId: RUN + '_prize', rewardName: 'Playwright prize', cost: 1, status: 'pending', requestedAt: new Date().toISOString() },
      [`studentRewards/pendingPurchases/${RUN}_buy`]: { studentId: rid, at: Date.now() },
    });

    const [one, two] = [pendingOf(await read('posukPractice/submissions/' + BOY1)), pendingOf(await read('posukPractice/submissions/' + BOY2))];
    await page.reload({ waitUntil: 'domcontentloaded' });
    await pick(page, CLASS);
    await settled(page);
    const A = await line(page);
    console.log('class 1: ' + await page.locator('#thWaiting').innerText());
    expect(A.homework, 'homework handed in').toBe(1);
    expect(A.posuk, 'Posuk recordings of this class').toBe(one + two);
    expect(A.messages, 'unread messages').toBe(2);
    expect(A.bugs, 'bug reports').toBe(1);
    expect(A.chazara, 'Chazara request').toBeGreaterThanOrEqual(1);
    expect(A.rewards, 'prize purchase').toBeGreaterThanOrEqual(1);
    // The same numbers on the tiles and in the menu.
    expect(await tile(page, 'posuk-practice-scroll')).toBe(A.posuk);
    expect(await tile(page, 'student-rewards')).toBe(A.rewards);
    expect(await tile(page, 'chazara')).toBe(A.chazara);
    expect(await badge(page, '.th-side [data-side="homework"] > [data-wait="homework"]')).toBe(1);
    expect(await badge(page, '.th-side [data-side="homework"] > [data-wait="messages"]')).toBe(2);
    expect(await badge(page, '.th-side [data-side="approvals"] > .th-badge')).toBe(A.homework + A.posuk + (A.rashi || 0) + A.chazara + (A.shorashim || 0) + A.rewards);
    expect(await badge(page, '#thMoreBtn > .th-badge'), 'the bug report shows on the folded More').toBe(1);
    expect(await page.locator('.b3-prize-badge, .b3-hw-unread').count(), 'no second count').toBe(0);
    expect(await page.locator('.th-badge').first().evaluate(e => getComputedStyle(e).backgroundColor)).toBe('rgb(220, 38, 38)');
    await page.waitForTimeout(600);
    expect(await noScroll(page), 'one screen at 1366x768').toBe(true);
    await page.screenshot({ path: path.join(SHOTS, '01-waiting-counts-1366x768.png') });
    // The site's own "New prize purchase" pop-up (prize-alerts.js) answers the purchase made above: close it, as a teacher would.
    await closePrizePop(page);
    for (const [w, h] of [[1366, 768], [1280, 720], [1100, 700]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(500);
      expect(await badTiles(page), `tiles with a count at ${w}x${h}`).toEqual([]);
    }
    const overlaps = await overlapsAtEverySize(page);
    expect(overlaps, overlaps.join(' | ')).toEqual([]);
    await page.setViewportSize({ width: 1366, height: 768 });

    // Live, with no reload: a new recording arrives, then the teacher has marked it.
    await seed({ [recording(BOY2, 4)]: { id: RUN + '_4', status: 'pending', timestamp: Date.now() } });
    await expect.poll(() => tile(page, 'posuk-practice-scroll'), { timeout: 15000 }).toBe(A.posuk + 1);
    expect((await line(page)).posuk).toBe(A.posuk + 1);
    await page.screenshot({ path: path.join(SHOTS, '02-new-recording-counted-live.png') });
    await patch({ [recording(BOY2, 4) + '/status']: 'graded' });
    await expect.poll(() => tile(page, 'posuk-practice-scroll'), { timeout: 15000 }).toBe(A.posuk);

    // The Approvals pop-up shows the same numbers.
    await page.locator('.th-side [data-side="approvals"]').click();
    await expect(page.locator('#approvalsModal a[data-grant="posuk-practice-scroll"]')).toContainText('· ' + A.posuk, { timeout: 45000 });
    await page.locator('#approvalsClose').click();

    // The other class: only its own boy, none of the first class's work.
    await pick(page, CLASS2);
    await settled(page);
    const B = await line(page);
    console.log('class 2: ' + await page.locator('#thWaiting').innerText());
    expect(B.posuk).toBe(one);
    expect([B.homework, B.messages, B.bugs], 'nothing from the other class').toEqual([undefined, undefined, undefined]);
    expect(B.rewards || 0, 'the second boy is not in this class, so his purchase is not counted').toBeLessThan(A.rewards);
    expect(await badge(page, '.th-side [data-side="homework"] > .th-badge')).toBe(0);
    expect(await noScroll(page)).toBe(true);
    await page.screenshot({ path: path.join(SHOTS, '03-other-class-own-counts.png') });

    // Edit mode shows no counts; leaving it brings them back.
    await page.locator('#thEditBtn').click();
    expect(await page.locator('.th-badge').count()).toBe(0);
    await expect(page.locator('#thWaiting')).toBeHidden();
    await page.locator('#thEditBtn').click();
    expect(await tile(page, 'posuk-practice-scroll')).toBe(one);

    // Tapping opens the right page.
    for (const [key, want, see, name] of [
      ['homework', /assignment-center\/teacher\.html\?view=assignments&class=/, '#screenAssignments', '04-homework-opened'],
      ['messages', /assignment-center\/teacher\.html\?view=messages&class=/, '#screenMessages', '05-messages-opened'],
      ['rewards', /student-rewards\/teacher\.html\?tab=Prize%20Store&class=/, '', '06-rewards-opened'],
      ['bugs', /bug-reports\/index\.html/, '#app', '07-bug-reports-opened'],
      ['posuk', /record_pesukim\/teacher\.html\?class=/, '', '08-posuk-opened'],
    ] as [string, RegExp, string, string][]) {
      await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
      await pick(page, CLASS);
      await page.locator(`#thWaiting a[data-waiting="${key}"]`).click({ timeout: 70000 });
      await page.waitForURL(want, { timeout: 30000 });
      if (see) await expect(page.locator(see)).toBeVisible({ timeout: 45000 }); else await page.waitForTimeout(6000);
      await page.screenshot({ path: path.join(SHOTS, name + '.png') });
    }
  } finally { await ctx.close(); }
});

test('owner: a refund request of this class counts on Student Rewards; small windows and the dark look fit', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    await openHome(page, owner!);
    await settled(page);
    expect(await badge(page, '[data-admin="bug-reports"] > .th-badge'), "the owner's own Bug reports item").toBe((await line(page)).bugs);
    const before = (await line(page)).rewards || 0;
    const enrolled = await read('studentRewards/enrollments/b3_' + CLASS);
    const rid = Object.keys(enrolled || {})[0];
    expect(rid).toBeTruthy();
    await seed({ [`studentRewards/refundRequests/${rid}/${RUN}_refund`]: { status: 'pending', kind: 'purchase', requestedAt: new Date().toISOString(), reason: 'Playwright' } });
    await expect.poll(() => tile(page, 'student-rewards'), { timeout: 20000 }).toBe(before + 1);
    expect(await noScroll(page)).toBe(true);
    await page.screenshot({ path: path.join(SHOTS, '09-owner-refund-counted-live.png') });
    const overlaps = await overlapsAtEverySize(page);
    expect(overlaps, overlaps.join(' | ')).toEqual([]);
    await page.evaluate(() => document.documentElement.setAttribute('data-th-colors', 'dark'));
    await page.setViewportSize({ width: 1280, height: 720 }); await page.waitForTimeout(600);
    expect(await noScroll(page)).toBe(true);
    expect(await badTiles(page)).toEqual([]);
    await page.screenshot({ path: path.join(SHOTS, '10-dark-look-1280x720.png') });
  } finally { await ctx.close(); }
});
