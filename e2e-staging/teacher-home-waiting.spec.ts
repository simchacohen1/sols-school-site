import { test, expect, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Teacher Home "Waiting for you": red totals on the tiles / menu and one line on top with a class tag, for ALL of the teacher's own classes.
// The fictional TEST-ALEF teacher with the run's own TWO temporary classes ("ET Test" and "WT Test"; the page is told these two are the
// teacher's classes, because the shared fixture and other runs' classes are on the same account); the spec puts real waiting items in the staging database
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
const principal = credentials?.adultAccounts.find(a => a.role === 'principal');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && /^teacher\.alef@/.test(a.email));
test.skip(!SITE || !CLASS || !CLASS2 || !owner || !teacher, 'NOT VERIFIED: set the FTT_THWAIT_* variables and the fictional credentials');
test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);

const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com', WS = 'b3Games/workspaces/b3-2026';
const BOY1 = 'test_student_alef', BOY2 = 'test_student_alef2'; // both are in CLASS, only BOY1 is in CLASS2
const RASHI_SECTION = 'words4';
let rashiBefore: unknown = null; // a fixture recording in the same place is put back afterwards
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
  v[`${WS}/classes/${CLASS}/name`] = 'B3 ET Test'; v[`${WS}/classes/${CLASS2}/name`] = 'B3 WT Test';
  await patch(v); // part of the temporary classes, deleted with them
  const lists = await read(`${WS}/teachers`) || {};
  console.log(new Date().toISOString(), 'start: accounts listing this run\'s class:', Object.values(lists).filter((t: any) => t?.classIds?.[CLASS]).length);
  rashiBefore = await read(`rashiLetters/recordings/${BOY2}/${RASHI_SECTION}`);
  const now = Date.now();
  await seed({
    [recording(BOY1, 1)]: { id: RUN + '_1', status: 'pending', timestamp: now, createdAt: now },
    [recording(BOY2, 2)]: { id: RUN + '_2', status: 'pending', timestamp: now, createdAt: now },
    [recording(BOY2, 3)]: { id: RUN + '_3', status: 'pending', timestamp: now, createdAt: now },
    [`studentRewards/pointRequests/${RUN}_chz`]: { status: 'pending', source: 'chazara', practiceStudentId: BOY2, workspaceClassId: CLASS, amount: 1, reason: 'Playwright', createdAt: now },
    [`b3BugReports/reports/${RUN}_bug`]: { id: RUN + '_bug', at: now, source: 'student', role: 'student', status: 'pending_teacher', classId: CLASS, className: 'Temp', studentId: BOY1, studentName: 'Test Student A1', reason: 'stuck', page: '/' },
    [`b3BugReports/byClass/${CLASS}/${RUN}_bug`]: true,
    // The second class has its own work waiting.
    [`studentRewards/pointRequests/${RUN}_chz2`]: { status: 'pending', source: 'chazara', practiceStudentId: BOY1, workspaceClassId: CLASS2, amount: 1, reason: 'Playwright', createdAt: now },
    [`b3BugReports/reports/${RUN}_bug2`]: { id: RUN + '_bug2', at: now, source: 'student', role: 'student', status: 'pending_teacher', classId: CLASS2, className: 'Temp', studentId: BOY1, studentName: 'Test Student A1', reason: 'stuck', page: '/' },
    [`b3BugReports/byClass/${CLASS2}/${RUN}_bug2`]: true,
    // Shorashim: one recording waits in each class (the everyday page has no recordings at all; the tile must open the list that has them).
    [`studentRewards/pointRequests/${RUN}_sho`]: { status: 'pending', source: 'shorashim-recording', practiceStudentId: BOY2, studentName: 'Test Student A2', workspaceClassId: CLASS, eventId: RUN + 'ev', amount: 2, reason: 'Playwright', createdAt: now },
    [`studentRewards/pointRequests/${RUN}_sho2`]: { status: 'pending', source: 'shorashim-recording', practiceStudentId: BOY1, studentName: 'Test Student A1', workspaceClassId: CLASS2, eventId: RUN + 'ev2', amount: 2, reason: 'Playwright', createdAt: now },
    // Rashi: a reading sent while it was open, for an item that is closed for sending now (the live bug: the page can hide these).
    [`studentRewards/pointRequests/${RUN}_rashi`]: { status: 'pending', source: 'rashi-recording', practiceStudentId: BOY2, studentName: 'Test Student A2', workspaceClassId: CLASS, sectionId: RASHI_SECTION, attemptId: RUN + '_att', amount: 2, reason: 'Playwright', createdAt: now },
    [`rashiLetters/recordings/${BOY2}/${RASHI_SECTION}`]: { attemptId: RUN + '_att', requestId: RUN + '_rashi', status: 'pending', storagePath: 'rashi-letters/' + RUN + '.webm', words: [], attempt: 1, createdAt: now },
    // Someone else's class: the owner's bug list has it, but it is not the owner's own class.
    [`b3BugReports/reports/${RUN}_bug3`]: { id: RUN + '_bug3', at: now, source: 'student', role: 'student', status: 'pending_teacher', classId: RUN + '_notmine', className: 'Not mine', studentId: BOY1, studentName: 'Test Student A1', reason: 'stuck', page: '/' },
    [`b3BugReports/byClass/${RUN}_notmine/${RUN}_bug3`]: true,
  });
});
test.afterAll(async () => { if (made.size) await patch({ ...Object.fromEntries([...made].map(k => [k, null])), [`rashiLetters/recordings/${BOY2}/${RASHI_SECTION}`]: rashiBefore }); });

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
// This account also teaches the shared fixture and the classes of other runs going on now: the page sees the run's two classes only.
async function onlyMyTwo(page: Page) {
  await page.context().route(/\/teacher-home(\.html)?(\?|$)/, async route => {
    const r = await route.fetch(), body = await r.text(), from = 'const ids=access.classIds||[],snaps=';
    if (!body.includes(from)) throw new Error('teacher-home.html changed');
    await route.fulfill({ response: r, body: body.replace(from, () => `const ids=(access.classIds||[]).filter(x=>${JSON.stringify([CLASS, CLASS2])}.includes(x)),snaps=`) });
  });
}
async function openHome(page: Page, account: { email: string; password: string }, two = true) {
  await allowHomework(page);
  if (two) await onlyMyTwo(page);
  await page.context().addInitScript(() => { try { localStorage.setItem('b3Games_workspaceSeedAt', String(Date.now())); } catch { /* no storage on this page */ } });
  await signInAdult(page, account, SITE);
  // The once-a-day school setup at the owner's sign-in (migrateWorkspaceData) replaces the owner's teacher record and so empties the class list.
  // Here it counts as already done today (below); other runs' sign-ins can still do it, so this run's own two temporary classes are put back when gone.
  const uid = await (await page.waitForFunction(() => (window as any).firebase?.auth?.().currentUser?.uid, null, { timeout: 30000 })).jsonValue();
  const list = async () => Object.keys(await read(`${WS}/teachers/${uid}/classIds`) || {}), listed = await list();
  const gone = [CLASS, CLASS2].filter(c => !listed.includes(c));
  console.log(new Date().toISOString(), account === owner ? 'owner' : 'teacher', 'class list:', listed.length, gone.length ? 'PUT BACK ' + gone.join() : 'has both');
  if (gone.length) await patch(Object.fromEntries(gone.flatMap(c => [[`${WS}/teachers/${uid}/classIds/${c}`, true], [`${WS}/classes/${c}/teacherIds/${uid}`, true]])));
  expect(await list(), 'staging setup: the run\'s two classes are on the account\'s class list').toEqual(expect.arrayContaining([CLASS, CLASS2]));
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
// {homework: {classId: n}, ...}
const line = (page: Page) => page.$$eval('#thWaiting a[data-class]', els => els.reduce((o, e) => { const d = (e as HTMLElement).dataset; (o[d.waiting!] ||= {})[d.class!] = Number(e.querySelector('strong')!.textContent); return o; }, {} as Record<string, Record<string, number>>));
const sum = (o?: Record<string, number>) => Object.values(o || {}).reduce((a, b) => a + b, 0);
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
    console.log('line: ' + (await page.locator('#thWaiting').innerText()).replace(/\s+/g, ' '));
    expect(A.homework, 'homework handed in').toEqual({ [CLASS]: 1 });
    expect(A.posuk, 'Posuk recordings, per class').toEqual({ [CLASS]: one + two, [CLASS2]: one });
    expect(A.messages, 'unread messages').toEqual({ [CLASS]: 2 });
    expect(A.bugs, 'bug reports, per class').toEqual({ [CLASS]: 1, [CLASS2]: 1 });
    expect(A.chazara, 'a Chazara request in each class').toEqual({ [CLASS]: 1, [CLASS2]: 1 });
    expect(A.rewards[CLASS], 'prize purchase').toBeGreaterThanOrEqual(1);
    expect(A.rewards[CLASS2] || 0, 'the second boy is not in the second class').toBeLessThan(A.rewards[CLASS]);
    await expect(page.locator('#thWaiting [data-item="chazara"]')).toHaveText(/Chazara\s*ET Test\s*1\s*·\s*WT Test\s*1/);
    // The tiles and the menu show the totals (a boy in both classes once).
    const posuk = one + two;
    expect(await tile(page, 'posuk-practice-scroll')).toBe(posuk);
    expect(await tile(page, 'student-rewards')).toBe(A.rewards[CLASS]);
    expect(await tile(page, 'chazara')).toBe(2);
    expect(await badge(page, '.th-side [data-side="homework"] > [data-wait="homework"]')).toBe(1);
    expect(await badge(page, '.th-side [data-side="homework"] > [data-wait="messages"]')).toBe(2);
    expect(await badge(page, '.th-side [data-side="approvals"] > .th-badge')).toBe(1 + posuk + sum(A.rashi) + 2 + sum(A.shorashim) + A.rewards[CLASS]);
    expect(await badge(page, '#thMoreBtn > .th-badge'), 'the bug reports show on the folded More').toBe(2);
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
    await expect.poll(() => tile(page, 'posuk-practice-scroll'), { timeout: 15000 }).toBe(posuk + 1);
    expect((await line(page)).posuk[CLASS]).toBe(posuk + 1);
    await page.screenshot({ path: path.join(SHOTS, '02-new-recording-counted-live.png') });
    await patch({ [recording(BOY2, 4) + '/status']: 'graded' });
    await expect.poll(() => tile(page, 'posuk-practice-scroll'), { timeout: 15000 }).toBe(posuk);

    // The Approvals pop-up: a tab for each class, with the same numbers.
    await page.locator('.th-side [data-side="approvals"]').click();
    const posukRow = page.locator('#approvalsModal a[data-grant="posuk-practice-scroll"]');
    await expect(posukRow).toContainText('· ' + posuk, { timeout: 45000 });
    await page.locator(`#approvalsTabs [data-class="${CLASS2}"]`).click();
    await expect(posukRow).toContainText(one ? '· ' + one : '· 0', { timeout: 45000 });
    await expect(posukRow).toHaveAttribute('href', new RegExp('class=' + CLASS2 + '$'));
    await page.screenshot({ path: path.join(SHOTS, '03-approvals-tab-per-class.png') });
    await page.locator('#approvalsClose').click();

    // Picking the other class changes nothing on the line and asks for nothing again: both classes are still counted.
    const before = (await page.locator('#thWaiting').innerText()).replace(/\s+/g, ' ');
    await pick(page, CLASS2);
    expect((await page.locator('#thWaiting').innerText()).replace(/\s+/g, ' ')).toBe(before);
    expect(await tile(page, 'posuk-practice-scroll')).toBe(posuk);
    await page.waitForTimeout(600);
    expect(await noScroll(page)).toBe(true);
    await page.screenshot({ path: path.join(SHOTS, '04-other-class-picked-same-counts.png') });

    // A tile with work in both classes: the teacher picks. Homework waits only in the other class: never moved there without asking.
    await page.locator('.th-sec [data-tool="chazara"]').click();
    await expect(page.locator('#waitPickList a')).toHaveCount(2);
    await expect(page.locator(`#waitPickList a[data-class="${CLASS}"] .th-badge`)).toHaveText('1');
    await page.screenshot({ path: path.join(SHOTS, '05-tile-which-class.png') });
    await page.keyboard.press('Escape');
    await expect(page.locator('#waitPick')).toBeHidden();
    await page.locator('.th-side [data-side="homework"]').click();
    await expect(page.locator(`#waitPickList a[data-class="${CLASS2}"]`)).toContainText('Nothing waiting');
    await expect(page.locator(`#waitPickList a[data-class="${CLASS}"]`)).toContainText('Homework 1 · Messages 2');
    await page.locator('#waitPickClose').click();

    // "All classes": the line, and each class's own numbers on its card.
    await page.locator('#homeClassPick').selectOption('all');
    await expect(page.locator('.th-ov-card')).toHaveCount(2);
    expect((await page.locator('#thWaiting').innerText()).replace(/\s+/g, ' ')).toBe(before);
    const card = (c: string, sel: string) => badge(page, `.th-ov-card[data-class="${c}"] ${sel} > .th-badge`);
    for (const c of [CLASS, CLASS2]) expect(await card(c, '.th-ov-open'), 'class total').toBe(Object.values(await line(page)).reduce((n, x) => n + (x[c] || 0), 0));
    expect(await page.locator(`.th-ov-card[data-class="${CLASS2}"] .th-ov-chips .th-badge`).count(), 'tool counts on the card').toBeGreaterThan(0);
    await page.waitForTimeout(600);
    expect(await noScroll(page), 'All classes fits one screen').toBe(true);
    await page.screenshot({ path: path.join(SHOTS, '06-all-classes-counts.png') });
    const allOverlaps = await overlapsAtEverySize(page);
    expect(allOverlaps, allOverlaps.join(' | ')).toEqual([]);
    await page.setViewportSize({ width: 1366, height: 768 });
    await pick(page, CLASS);

    // Edit mode shows no counts; leaving it brings them back.
    await page.locator('#thEditBtn').click();
    expect(await page.locator('#thBody .th-badge').count()).toBe(0);
    await expect(page.locator('#thWaiting')).toBeHidden();
    await page.locator('#thEditBtn').click();
    expect(await tile(page, 'posuk-practice-scroll')).toBe(posuk);

    // Tapping opens the right page in the right class, also when the other class is picked.
    for (const [key, cls, want, see, name] of [
      ['homework', CLASS, /assignment-center\/teacher\.html\?view=assignments&class=/, '#screenAssignments', '07-homework-opened'],
      ['messages', CLASS, /assignment-center\/teacher\.html\?view=messages&class=/, '#screenMessages', '08-messages-opened'],
      ['rewards', CLASS, /student-rewards\/teacher\.html\?tab=Prize%20Store&class=/, '', '09-rewards-opened'],
      ['bugs', CLASS2, /bug-reports\/index\.html/, '#app', '10-bug-reports-opened'],
      ['posuk', CLASS, /record_pesukim\/teacher\.html\?class=/, '', '11-posuk-opened'],
      ['chazara', CLASS2, /chazara\/teacher\.html\?class=/, '', '12-chazara-other-class-opened'],
    ] as [string, string, RegExp, string, string][]) {
      await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
      await pick(page, cls === CLASS ? CLASS2 : CLASS);
      await page.locator(`#thWaiting a[data-waiting="${key}"][data-class="${cls}"]`).click({ timeout: 70000 });
      await page.waitForURL(u => want.test(u.href) && u.searchParams.get('class') === cls, { timeout: 30000 });
      if (see) await expect(page.locator(see)).toBeVisible({ timeout: 45000 }); else await page.waitForTimeout(6000);
      await page.screenshot({ path: path.join(SHOTS, name + '.png') });
    }
  } finally { await ctx.close(); }
});

// The number the tool's own page shows, for each badge.
const numberIn = async (page: Page, sel: string) => { const l = page.locator(sel).first(); return (await l.count()) ? Number((await l.textContent())!.replace(/\D/g, '') || 0) : 0; };
const ON_PAGE: Record<string, { number: (p: Page) => Promise<number>; row?: string }> = {
  homework: { number: p => numberIn(p, '#waitBadge') }, messages: { number: p => numberIn(p, '#messagesCount') },
  posuk: { number: p => numberIn(p, '#gradeTabCount'), row: '#gradeWaiting .wt-card' }, rashi: { number: p => numberIn(p, '#cntWaiting'), row: '#recQueue [data-qid]' },
  chazara: { number: p => numberIn(p, '#approvalCount') }, shorashim: { number: p => numberIn(p, '#recordingsBadge') },
  rewards: { number: p => numberIn(p, '.waiting-store .queue-count') }, bugs: { number: p => numberIn(p, '#tabs button[aria-pressed="true"]'), row: '#list button.row' },
};
async function everyBadgeMatches(page: Page, shot: string) {
  const L = await line(page), seen: string[] = [];
  for (const key of Object.keys(L)) for (const cls of Object.keys(L[key])) {
    const href = await page.locator(`#thWaiting a[data-waiting="${key}"][data-class="${cls}"]`).getAttribute('href');
    const tool = await page.context().newPage(), want = key === 'messages' ? sum(L[key]) : L[key][cls]; // Messages is one inbox for all own classes
    await tool.setViewportSize({ width: 1366, height: 768 });
    await tool.goto(SITE + '/' + href, { waitUntil: 'domcontentloaded' });
    await expect.poll(() => ON_PAGE[key].number(tool), { timeout: 60000, message: `${key} in ${cls}: Teacher Home says ${want}, the page must too` }).toBe(want);
    if (ON_PAGE[key].row) await expect(tool.locator(ON_PAGE[key].row!)).toHaveCount(want);
    await tool.waitForTimeout(500);
    await tool.screenshot({ path: path.join(SHOTS, `${shot}-${key}-${cls === CLASS ? 'ET' : 'WT'}-home-${want}-page-${want}.png`) });
    seen.push(key); await tool.close();
  }
  return new Set(seen);
}

for (const who of ['teacher', 'owner'] as const) test(`${who}: every red number is exactly what the tool's page shows, also with "only what I have opened" ticked`, async ({ browser }) => {
  test.setTimeout(12 * 60 * 1000);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    await openHome(page, who === 'teacher' ? teacher! : owner!);
    await settled(page);
    const seen = await everyBadgeMatches(page, '20-' + who);
    for (const k of ['posuk', 'rashi', 'chazara', 'shorashim', 'rewards', 'bugs', 'homework']) expect([...seen], 'checked: ' + k).toContain(k);
    const before = await line(page);
    // The box on the Rashi and Posuk marking lists: what it hides there is no longer counted here (the live bug: 16 on the tile, nothing on the page).
    await page.evaluate(() => { localStorage.setItem('b3RashiGradeOpenOnly', '1'); localStorage.setItem('b3PosukGradeOpenOnly', '1'); });
    await page.reload({ waitUntil: 'domcontentloaded' }); await pick(page, CLASS); await settled(page);
    const after = await line(page);
    expect(sum(after.rashi), 'the closed reading is hidden').toBeLessThan(sum(before.rashi));
    expect(sum(after.posuk)).toBeLessThanOrEqual(sum(before.posuk));
    await page.screenshot({ path: path.join(SHOTS, `21-${who}-box-ticked-home.png`) });
    for (const [key, p] of [['rashi', 'rashi-letters/teacher.html?tab=recordings'], ['posuk', 'record_pesukim/teacher.html?x=1']]) {
      const tool = await ctx.newPage();
      await tool.goto(`${SITE}/${p}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
      await tool.locator(key === 'rashi' ? '#recQueue .rq-opt' : '#mainContent > *').first().waitFor({ timeout: 60000 }); await tool.waitForTimeout(4000);
      expect(await ON_PAGE[key].number(tool), key + ' with the box ticked').toBe((after[key] || {})[CLASS] || 0);
      await tool.screenshot({ path: path.join(SHOTS, `22-${who}-box-ticked-${key}-page.png`) }); await tool.close();
    }
    // The tile itself: Shorashim opens the recordings list, not the page without recordings.
    await page.evaluate(() => { localStorage.removeItem('b3RashiGradeOpenOnly'); localStorage.removeItem('b3PosukGradeOpenOnly'); });
    expect(await page.locator('.th-sec [data-tool="shorashim"]').getAttribute('href')).toContain('shorashim/teacher.html?tab=recordings');
  } finally { await ctx.close(); }
});

test('owner: own classes only; a refund request counts on Student Rewards; small windows and the dark look fit', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    await openHome(page, owner!);
    await settled(page);
    expect(await badge(page, '[data-admin="bug-reports"] > .th-badge'), "the owner's own Bug reports item").toBe(2);
    const before = await tile(page, 'student-rewards');
    const enrolled = await read('studentRewards/enrollments/b3_' + CLASS);
    const rid = Object.keys(enrolled || {})[0];
    expect(rid).toBeTruthy();
    await seed({ [`studentRewards/refundRequests/${rid}/${RUN}_refund`]: { status: 'pending', kind: 'purchase', requestedAt: new Date().toISOString(), reason: 'Playwright' } });
    await expect.poll(() => tile(page, 'student-rewards'), { timeout: 20000 }).toBe(before + 1);
    expect(await noScroll(page)).toBe(true);
    await page.screenshot({ path: path.join(SHOTS, '13-owner-refund-counted-live.png') });
    const overlaps = await overlapsAtEverySize(page);
    expect(overlaps, overlaps.join(' | ')).toEqual([]);
    await page.evaluate(() => document.documentElement.setAttribute('data-th-colors', 'dark'));
    await page.setViewportSize({ width: 1280, height: 720 }); await page.waitForTimeout(600);
    expect(await noScroll(page)).toBe(true);
    expect(await badTiles(page)).toEqual([]);
    await page.screenshot({ path: path.join(SHOTS, '14-dark-look-1280x720.png') });
  } finally { await ctx.close(); }
});

test('owner, the page as it is: only the classes on the owner\'s own list are counted, never the whole school', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    await openHome(page, owner!, false);
    await expect(page.locator('#thWaiting')).not.toHaveClass(/is-loading|hidden/, { timeout: 70000 });
    const mine = await page.$$eval('#homeClassPick option', els => els.map(e => (e as HTMLOptionElement).value).filter(v => v !== 'all' && !v.startsWith('__')));
    const school = Object.keys(await (await fetch(url(`${WS}/classes`) + '&shallow=true')).json());
    expect(school.length, 'the school has more classes than the owner teaches').toBeGreaterThan(mine.length);
    const own = Object.keys(await read(`${WS}/teachers/${await page.evaluate(() => (window as any).firebase.auth().currentUser.uid)}/classIds`) || {});
    for (const c of await page.$$eval('#thWaiting a[data-class]', els => els.map(e => (e as HTMLElement).dataset.class!))) { expect(mine).toContain(c); expect(own).toContain(c); }
    expect(await page.locator('#thWaiting').innerText()).not.toContain('Not mine');
    expect(await noScroll(page), 'one screen with every class the owner teaches').toBe(true);
    await page.screenshot({ path: path.join(SHOTS, '15-owner-own-classes-only.png') });
  } finally { await ctx.close(); }
});

test('principal: the supervised teachers\' classes are not the principal\'s own, so none of their work is counted; a class of the principal\'s own is', async ({ browser }) => {
  test.skip(!principal, 'NOT VERIFIED: no fictional principal in the credentials');
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  try {
    // The fictional principal has two classes and supervises nobody. Here the page is told that TEST-ALEF comes from a supervised teacher.
    await allowHomework(page);
    await page.context().route(/\/teacher-home(\.html)?(\?|$)/, async route => {
      const r = await route.fetch(), body = await r.text(), from = 'const principal=access.accountType==="principal";';
      if (!body.includes(from)) throw new Error('teacher-home.html changed');
      await route.fulfill({ response: r, body: body.replace(from, () => `access={...access,supervisedTeachers:{t1:{name:'Test Teacher',classIds:{'TEST-ALEF':true}}}};` + from) });
    });
    await signInAdult(page, principal!, SITE);
    await page.goto(SITE + '/teacher-home.html?classes=1', { waitUntil: 'domcontentloaded' });
    const sel = page.getByLabel('Choose a class'), ready = page.locator('.th-sec, .th-ov').first();
    await sel.or(ready).first().waitFor({ timeout: 45000 });
    if (await sel.isVisible()) { await sel.selectOption({ index: 1 }); await page.getByRole('button', { name: 'Open this class' }).click(); }
    await expect(ready).toBeVisible({ timeout: 45000 });
    await page.locator('#homeClassPick').selectOption('all');
    await settled(page);
    expect(await page.$$eval('#thWaiting a[data-class]', els => els.map(e => (e as HTMLElement).dataset.class))).not.toContain('TEST-ALEF');
    await expect(page.locator('.th-ov-card')).toHaveCount(2);
    expect(await page.locator('.th-ov-card[data-class="TEST-ALEF"] .th-badge').count(), 'the supervised teacher\'s class').toBe(0);
    expect(await page.locator('.th-ov-card:not([data-class="TEST-ALEF"]) .th-badge').count(), 'the principal\'s own class').toBeGreaterThan(0);
    await page.screenshot({ path: path.join(SHOTS, '16-principal-no-supervised-counts.png') });
  } finally { await ctx.close(); }
});
