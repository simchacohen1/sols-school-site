import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { classAccess, freshBoys, openItem, signInFreshBoy, stagingDb, stagingSite } from './fresh-boys';
import { loadCredentials, signInAdult, FORBIDDEN_HOSTS } from './staging-common';
import { look, lineProblems, withoutLine } from '../e2e/helpers/steady-line';

// #1590: the real, signed-in screens with and without the permanent line, at 1366x768 and 1366x600. The local sweep
// (e2e/steady-notice-page-heights.spec.ts) sees only the opening card of many tools. One fictional boy, the run's own class, staging only.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="steady-notice-real-pages.spec.ts" -f students=5
const SITE = stagingSite(process.env.FTT_STEADYPAGES_PREVIEW);
const SHOTS = process.env.FTT_STEADYPAGES_SHOTS || path.join('staging-results', 'steady-pages-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const made = freshBoys(process.env.FTT_STEADYPAGES_BOYS), boy = made?.boys[0], CLASS = made?.classId || '';
test.skip(!SITE || !boy || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: needs FTT_STEADYPAGES_PREVIEW and fictional boys (students=5).');
test.setTimeout(20 * 60 * 1000);
test.describe.configure({ retries: 0 });
test.use({ actionTimeout: 45000 });
const SIZES = [{ width: 1366, height: 768 }, { width: 1366, height: 600 }];
const PAGES: Record<string, string> = {
  'Home': '/', 'Shorashim': '/shorashim/revamp/index.html', 'SOLS Shoroshim': '/sols-shoroshim/index.html', 'Halacha': '/halacha/index.html',
  'Posuk Practice': '/record_pesukim/student.html', 'Mishnayos Practice': '/record-mishnayos/student.html', 'Rashi Letters': '/rashi-letters/student.html', 'Quiz Center': '/weekly-quiz/index.html',
  'Practice Quiz': '/weekly-quiz/practice.html', 'Game Show': '/game-show/player.html', 'Multiplayer': '/multiplayer/index.html', 'Class Gallery': '/class-gallery/index.html', 'Yiddish': '/yiddish/index.html',
  'Student Rewards': '/student-rewards/student.html', 'My Files': '/class-pointer-prototype/my-files.html', 'Class Activities': '/class-activities/index.html', 'Sefer HaMitzvos': '/sefer-hamitzvos/index.html',
};
const TOOLS = ['posuk-practice-scroll', 'chazara', 'shorashim', 'rashi-letters', 'yiddish', 'gematria', 'halacha', 'sefer-hamitzvos', 'class-gallery', 'class-activities', 'student-rewards', 'my-island', 'daily-checklist', 'weekly-quiz', 'game-show', 'multiplayer-center', 'homework', 'sols-shoroshim'];
const contexts: BrowserContext[] = []; let on: Page, off: Page, sid = '';
const file = (s: string) => s.toLowerCase().replace(/\W+/g, '-');

// Homework works only on the main staging address, so (as in homework-accepted-parts.spec.ts) it is opened there with this branch's files.
const HW_SITE = 'https://fun-torah-tools-staging.web.app', LIVE = FORBIDDEN_HOSTS.filter(h => /firebaseio|cloudfunctions|firebaseapp|firebasestorage/.test(h));
async function serveBranch(c: BrowserContext, line: boolean) {
  await c.route(u => u.origin === HW_SITE, async r => {
    if (r.request().method() !== 'GET') return r.continue();
    const u = new URL(r.request().url()), got = await r.fetch({ url: SITE + u.pathname + u.search }).catch(() => null); if (!got || !got.ok()) return r.continue();
    const type = got.headers()['content-type'] || ''; let body: string | Buffer = await got.body();
    if (!u.pathname.startsWith('/staging/') && /text|javascript|json/.test(type) && LIVE.some(h => body.toString('utf8').toLowerCase().includes(h))) throw new Error(u.pathname + ' names a live server; refusing to serve it.');
    if (!line && u.pathname.endsWith('/class-pointer-prototype/activity-share.js')) body = withoutLine(body.toString('utf8'));
    return r.fulfill({ status: 200, headers: { 'content-type': type, 'cache-control': 'no-store' }, body });
  });
}
// One browser of the boy, with the line or without it. On the main staging address it gets this branch's files (see Homework).
async function boyPage(browser: Browser, line: boolean, site = SITE) {
  const c = await browser.newContext({ viewport: SIZES[0], permissions: ['microphone'], serviceWorkers: 'block' }); contexts.push(c);
  if (site !== SITE) await serveBranch(c, line);
  else if (!line) await c.route(/\/class-pointer-prototype\/activity-share\.js/, async r => { const a = await r.fetch(); await r.fulfill({ response: a, body: withoutLine(await a.text()) }); });
  // A made-up voice, so Chazara's timer runs without anybody speaking.
  await c.addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => {
    const a = new AudioContext(); await a.resume(); const o = a.createOscillator(), g = a.createGain(), d = a.createMediaStreamDestination(); o.type = 'sawtooth'; o.frequency.value = 180; g.gain.value = 0; o.connect(g); g.connect(d); o.start();
    let k = 0; setInterval(() => { g.gain.value = k++ % 5 === 4 ? 0 : .25; o.frequency.value = 150 + k % 7 * 12; }, 100); return d.stream; }; });
  const p = await c.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); await signInFreshBoy(p, site, made!, boy!); return p;
}

test.beforeAll(async ({ browser }) => {
  await stagingDb('PATCH', `b3Games/workspaces/b3-2026/classes/${CLASS}/toolGrants`, Object.fromEntries(TOOLS.map(t => [t, true])));
  await stagingDb('PATCH', `${classAccess(CLASS)}/defaultOn`, Object.fromEntries(TOOLS.map(t => [t, true])));
  for (const item of ['homework', 'sols-shoroshim']) await openItem(CLASS, item);
  [on, off] = [await boyPage(browser, true), await boyPage(browser, false)];
  sid = await on.evaluate(async () => (await (window as any).firebase.auth().currentUser.getIdTokenResult()).claims.b3StudentId);
  expect(sid).toBeTruthy();
});
test.afterAll(async () => {
  if (sid) await stagingDb('DELETE', `posukPractice/chazara/students/${sid}`).catch(() => undefined);
  for (const c of contexts) await c.close().catch(() => undefined);
});

// A card that says "closed" or "Checking…" is not the page: measuring it proves nothing (30 Dec 2026, Homework and SOLS Shoroshim).
const CARD = /closed right now|locked right now|Checking…|Checking access|still checking if this is open|Can't reach the server|Please sign in again/i;
const reallyOpen = async (what: string, two = [on, off]) => { for (const p of two) await expect.poll(async () => (await p.locator('body').innerText()).match(CARD)?.[0] || 'open', { timeout: 60000, message: what + ' is really open' }).toBe('open'); };

// Both pages at one size: what the line changes, and a picture of the page with it.
const onPage = () => on, offPage = () => off;
async function compare(what: string, [on, off] = [onPage(), offPage()]) {
  const problems: string[] = [];
  for (const size of SIZES) {
    for (const p of [on, off]) await p.setViewportSize(size); await on.waitForTimeout(1200);
    const [a, b] = [await look(off), await look(on)], at = `${what} ${size.width}x${size.height}: `;
    if (a.line || !b.line) problems.push(at + `the line is ${b.line ? 'also on the comparison page' : 'missing'}`);
    if (b.cover) problems.push(at + 'the page is covered: ' + b.cover);
    problems.push(...lineProblems(a, b).map(x => at + x));
    test.info().annotations.push({ type: 'line', description: `${at}page scroll ${a.extra}px without, ${b.extra}px with` }); console.log(`LINE ${at}page scroll ${a.extra}px without, ${b.extra}px with`);
    await on.screenshot({ path: path.join(SHOTS, `${file(what)}-${size.height}.png`) });
  }
  for (const p of [on, off]) await p.setViewportSize(SIZES[0]);
  for (const x of problems) console.log('LINE PROBLEM ' + x);
  expect.soft(problems, problems.join('\n')).toEqual([]);
}

for (const [name, at] of Object.entries(PAGES)) test(`${name}: the line takes only its own height`, async () => {
  await Promise.all([on, off].map(p => p.goto(SITE + at, { waitUntil: 'load', timeout: 60000 }))); await on.waitForTimeout(5000);
  for (const p of [on, off]) expect(new URL(p.url()).pathname, 'he stays on the page').toBe(new URL(SITE + at).pathname);
  await reallyOpen(name); await on.waitForTimeout(1500); await compare(name); await reallyOpen(name);
});

test('Chazara: the lists keep their room in and after a session, and the timer and mic go on', async () => {
  const items = Object.fromEntries(Array.from({ length: 31 }, (_, i) => ['Bereishis_1_' + (i + 1), { sefer: 'Bereishis', perek: 1, pasuk: i + 1, addedAt: Date.now() }]));
  await stagingDb('PUT', `posukPractice/chazara/students/${sid}/cycle`, { items, next: 'Bereishis_1_1', round: 1, started: false, updatedAt: Date.now() });
  for (const p of [on, off]) { await p.goto(SITE + '/chazara-cycle/index.html', { waitUntil: 'domcontentloaded' }); await expect(p.locator('#start')).toBeVisible({ timeout: 45000 }); }
  await compare('Chazara start');
  for (const p of [on, off]) { await p.locator('#micBtn').click(); await expect(p.locator('#micTitle')).toHaveText('Mic is on ✓', { timeout: 20000 }); await p.locator('#minuteButtons .chip', { hasText: /^5 minutes/ }).click(); await p.locator('#startBtn').click(); await expect(p.locator('#live')).toBeVisible(); }
  const secs = async () => { const [m, s] = String(await on.locator('#timer').textContent()).split(':').map(Number); return m * 60 + s; }, t0 = await secs();
  for (const [btn, box, name] of [['#viewMany', '#liveMany', 'Chazara many pesukim'], ['#viewRead', '#liveRead', 'Chazara hands-free']]) { for (const p of [on, off]) { await p.locator(btn).click(); await expect(p.locator(box)).toBeVisible(); } await compare(name); }
  expect(await secs() - t0, 'the timer kept running').toBeGreaterThan(4);
  await expect(on.locator('#listen'), 'the mic still hears him').toHaveAttribute('data-heard', /^[1-9]/, { timeout: 10000 });
  for (const p of [on, off]) { await p.locator('#finishBtn').click(); await expect(p.locator('#finishGrid')).toBeVisible({ timeout: 30000 }); }
  await compare('Chazara where did you finish');
  for (const p of [on, off]) { await p.locator('#finishSkip').click(); await p.locator('#finishDone').click(); }
});

test('Homework, with an assignment open: the line takes only its own height', async ({ browser }) => {
  const teacher = loadCredentials()?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF' && /^teacher\.alef@/.test(a.email));
  expect(teacher, 'the fictional teacher').toBeTruthy();
  const c = await browser.newContext({ viewport: SIZES[0] }); contexts.push(c); await serveBranch(c, true); const t = await c.newPage(); t.on('dialog', d => d.accept().catch(() => undefined));
  await signInAdult(t, teacher!, HW_SITE); await t.goto(HW_SITE + '/assignment-center/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' }); await expect(t.locator('#app')).toBeVisible({ timeout: 60000 });
  const api = (body: any) => t.evaluate(async b => (window as any).HomeworkCommon.call(b, await (window as any).firebase.auth().currentUser.getIdToken()), { classId: CLASS, ...body });
  const items = [{ type: 'workbook', details: { workbook: 'B3 Chayei Sarah Workbook 1', pages: [1, 2, 3] } }, { type: 'other', details: { text: 'Read the story' } }];
  const id = (await api({ action: 'create', type: 'workbook', title: 'Fictional homework for the line', details: '', items })).id;
  try {
    await api({ action: 'publish', assignmentId: id });
    const two = [await boyPage(browser, true, HW_SITE), await boyPage(browser, false, HW_SITE)];
    for (const p of two) { await p.goto(HW_SITE + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' }); const card = p.locator(`[data-assignment-card="${id}"]`); await expect(card).toBeVisible({ timeout: 60000 }); if ((await card.getAttribute('open')) === null) await card.locator('summary').first().click(); await expect(card.locator('[data-workbook-box] [data-page]')).toHaveCount(3, { timeout: 30000 }); }
    await reallyOpen('Homework', two); await compare('Homework', two); await reallyOpen('Homework', two);
  } finally { await api({ action: 'deletePermanently', assignmentId: id, confirm: true }); }
});
