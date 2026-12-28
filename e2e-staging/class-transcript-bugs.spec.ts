import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';
import { openMore } from './shorashim-nav';

// Bugs the boys said out loud in class on 21 and 22 Dec 2026, checked in real browsers on staging, with the run's OWN temporary class and
// the fictional boys only: Rashi sign-in card, Shorashim Back and stuck levels, closed races, Posuk Practice closed, Homework send more,
// and What's open, when during a break. (Class Pointer Give control: class-pointer-interactive.spec.ts and tests/class-transcript-bugs.test.cjs.)
const SITE = String(process.env.FTT_TRANSCRIPT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TRANSCRIPT_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_TRANSCRIPT_CLASS || '');
const SHOTS = process.env.FTT_TRANSCRIPT_SHOTS || path.join('staging-results', 'class-transcript-shots');
const TOKEN = String(process.env.ACCESS_TOKEN || '');
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com', W = 'b3-2026';
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const boys = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
test.skip(!SITE || !CLASS.startsWith('TEST-') || !TOKEN || !teacher || boys.length < 2, 'NOT VERIFIED: run on GitHub (Staging browser tests).');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
test.setTimeout(5 * 60 * 1000);

const rest = (p: string, init?: RequestInit) => fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(TOKEN)}`, init);
const put = async (p: string, v: unknown) => expect((await rest(p, { method: 'PUT', body: JSON.stringify(v) })).ok).toBe(true);
const LOCK = `b3Games/workspaces/${W}/oneLock/${CLASS}`, MC = `multiplayerCenter/workspaces/${W}/classes/${CLASS}`;
const contexts: BrowserContext[] = [];
const shot = (p: Page, name: string) => p.screenshot({ path: path.join(SHOTS, name + '.png') });
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx);
  const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p;
}
async function boyPage(browser: Browser, i = 0, site = SITE) {
  const p = await newPage(browser); if (site !== SITE) await branchFiles(p);
  await p.goto(site + '/', { waitUntil: 'domcontentloaded' });
  await p.locator('#studentNameInput').fill(boys[i].name);
  await p.locator('#classPinInput').fill(boys[i].passcode);
  await p.locator('#studentSignInBtn').click();
  const pick = p.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
  await pick.or(p.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  return p;
}
test.beforeAll(async () => {
  // Every tool starts closed: these are open for this class for an hour.
  for (const id of ['shorashim', 'gematria', 'rashi-letters', 'posuk-practice-scroll', 'homework', 'multiplayer-center']) await put(`${MC}/itemAccess/openUntil/${id}`, Date.now() + 3600000);
});
test.afterAll(async () => {
  for (const c of contexts.splice(0)) await c.close().catch(() => undefined);
  if (TOKEN && CLASS.startsWith('TEST-')) for (const p of [LOCK, `${MC}/schedule`, `${MC}/itemAccess`]) await rest(p, { method: 'DELETE' });
});

test('Rashi: a signed-in boy sees "Checking your account", never the sign-in card, and gets in', async ({ browser }) => {
  const s = await boyPage(browser);
  // Everything the card says while the page is loading.
  await s.addInitScript(() => {
    (window as any).__said = [];
    setInterval(() => { const g = document.getElementById('nameGate'); if (g && g.offsetParent) { const t = (g as HTMLElement).innerText.replace(/\s+/g, ' ').trim(), a = (window as any).__said; if (a[a.length - 1] !== t) a.push(t); } }, 50);
  });
  const missing: string[] = [];
  s.on('response', r => { if (/vendor\/firebase\/8\.10\.1/.test(r.url()) && r.status() >= 400) missing.push(r.url()); });
  await s.goto(SITE + '/rashi-letters/student.html', { waitUntil: 'domcontentloaded' });
  await expect(s.locator('#modeGate')).toBeVisible({ timeout: 60000 });
  const said: string[] = await s.evaluate(() => (window as any).__said);
  expect(said.join(' | ')).not.toMatch(/Sign in once|detective/);
  expect(missing).toEqual([]);
  await shot(s, '1-rashi-signed-in-boy-gets-in');
});

test('Rashi: the signed-in teacher gets the teacher preview', async ({ browser }) => {
  const t = await newPage(browser);
  await signInAdult(t, teacher!, SITE);
  await t.goto(`${SITE}/rashi-letters/student.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('#modeGate')).toBeVisible({ timeout: 60000 });
  await expect(t.locator('#nameGate')).toBeHidden();
  await shot(t, '1-rashi-teacher-student-view');
});

test('Shorashim: Back goes to his levels, and his last hard word no longer holds Level 11', async ({ browser }) => {
  const s = await boyPage(browser);
  const open = async () => { await s.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' }); await expect(s.locator('#v-home').or(s.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 60000 }); };
  await open();
  const id = await s.evaluate(() => sessionStorage.getItem('b3Games_studentId'));
  const own = (step: string) => s.evaluate(async ([step, id, cls]: any) => {
    const w = window as any, db = w.firebase.database(), info = await w.FunTorahStudentClass.resolve(db, id);
    if (info.classId !== cls) throw new Error('wrong class ' + info.classId);
    const store = w.ShorashimStore.forStudent(db, info.workspaceId, info.classId, id), E = w.ShorashimEngine;
    for (const x of Object.keys((await store.load()).words || {})) await store.removeWord(x);
    if (step === 'clean') return;
    const bank = await (await fetch('bank.json')).json(), ids = bank.levels[10].ids, today = w.ShorashimStore.schoolDay(), m: any = {};
    ids.forEach((x: string) => { m[x] = Object.assign(E.newWord(today), { s: 'mastered', sp: 4, right: { heb_to_meaning: 2, meaning_to_heb: 2 }, due: '2099-01-01' }); });
    m[ids[0]] = Object.assign(E.newWord(today), { s: 'needs', sp: 1, right: { heb_to_meaning: 12 }, wrong: { heb_to_meaning: 12 } });
    for (const x of ids) await store.saveWord(x, m[x]);
    await store.saveProfile({ level: 11, start: 11, startBy: 'test', placedAt: Date.now(), openLevels: [11], completed: [], lastActive: Date.now(), totalActiveSeconds: 0 });
  }, [step, id, CLASS]);
  try {
    await own('stuck'); await open();
    await expect(s.locator('#lvlTag')).toHaveAttribute('data-level', '23'); await expect(s.locator('#levelTitle')).toHaveText('My words now');   // saved as Level 11 of the old levels of 10 (now 21 and 22)
    const back = s.locator('header .back');
    await expect(back).toBeHidden();
    await shot(s, '2-shorashim-past-level-11');
    await s.locator('#startBtn').click();
    await expect(s.locator('#v-home')).toBeHidden();
    await expect(back).toHaveText('← Back to my words');
    await shot(s, '2-shorashim-back-to-my-levels');
    await back.click();
    await expect(s.locator('#v-home')).toBeVisible(); await expect(back).toBeHidden();
    // the browser's own Back
    await openMore(s); await s.locator('#rewardsBtn').click(); await expect(s.locator('#v-rewards')).toBeVisible();
    await s.goBack(); await expect(s.locator('#v-home')).toBeVisible();
    expect(s.url()).toContain('/shorashim/revamp/');
  } finally { await own('clean').catch(() => undefined); }
});

test('Races: a closed race is forgotten; he starts a new one, and a friend with an old link is offered it', async ({ browser }) => {
  const a = await boyPage(browser, 0), b = await boyPage(browser, 1), dead = '/gematria/index.html?b3Multiplayer=join&b3MultiplayerRoom=0001';
  await a.goto(SITE + dead, { waitUntil: 'domcontentloaded' });
  await expect(a.locator('#raceBox')).toContainText('That game closed.', { timeout: 60000 });
  expect(a.url()).not.toContain('b3MultiplayerRoom');
  await shot(a, '3-race-closed-start-a-new-game');
  await a.getByRole('button', { name: 'Start a new game' }).click();
  await expect(a.locator('#raceBox')).toContainText('Waiting for friends to join', { timeout: 45000 });
  await b.goto(SITE + dead, { waitUntil: 'domcontentloaded' });
  await expect(b.locator('#raceBox')).toContainText('wants to play!', { timeout: 60000 });
  await shot(b, '3-race-closed-friend-is-waiting');
  await b.locator('#raceBox').getByRole('button', { name: 'Join', exact: true }).click();
  await expect(a.locator('#raceBox')).toContainText('Your race is ready!', { timeout: 45000 });
  await shot(a, '3-race-both-boys-in');
});

test('Posuk Practice: closed, a tap on a posuk says so', async ({ browser }) => {
  const s = await boyPage(browser);
  await s.goto(SITE + '/record_pesukim/student.html', { waitUntil: 'domcontentloaded' });
  await expect(s.locator('#scrollPlaceholder')).toBeVisible({ timeout: 60000 });
  await s.evaluate(async () => { (window as any).B3GameGate.isLocked = () => true; await (window as any).loadSelectedPesukim(); });
  await expect(s.locator('#fetchMsg')).toHaveText('🔒 Posuk Practice is closed right now. Ask your teacher.');
  await shot(s, '5-posuk-practice-closed');
});

// The homework pages open only on the main staging address (staging-guard.js), never on a branch's preview. So this test opens the main
// staging address, and the browser gets every page file from this branch's preview.
const MAIN = 'https://fun-torah-tools-staging.web.app';
const branchFiles = (p: Page) => p.context().route(MAIN + '/**', async route => {
  const res = await route.fetch({ url: route.request().url().replace(MAIN, SITE) }); await route.fulfill({ response: res });
});
test('Homework: after handing in he sees "Forgot a page? Send more"', async ({ browser }) => {
  const t = await newPage(browser); await branchFiles(t);
  const s = await boyPage(browser, 0, MAIN);
  const boyId = await s.evaluate(() => sessionStorage.getItem('b3Games_studentId'));
  await signInAdult(t, teacher!, MAIN);
  await t.goto(`${MAIN}/assignment-center/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('#app')).toBeVisible({ timeout: 45000 });
  const api = (body: any) => t.evaluate(async b => (window as any).HomeworkCommon.call(b, await (window as any).firebase.auth().currentUser.getIdToken()), { classId: CLASS, ...body });
  const made: any = await api({ action: 'create', title: 'Workbook page 12', details: 'Send a picture of page 12.', type: 'workbook', studentIds: [boyId], publishNow: true });
  try {
    await s.goto(MAIN + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' });
    const card = s.locator(`[data-assignment-card="${made.id}"]`);
    await expect(card).toBeVisible({ timeout: 45000 }); await card.locator('summary').first().click();
    await card.locator('textarea').last().fill('I did page 12.');
    await card.getByRole('button', { name: 'Hand In Homework' }).click();
    await s.getByRole('tab', { name: /Handed In/i }).click();
    await expect(card).toBeVisible({ timeout: 45000 });
    if (!(await card.locator('[data-files-pick]').isVisible())) await card.locator('summary').first().click();
    await expect(card.getByRole('button', { name: '📎 Forgot a page? Send more' })).toBeVisible();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    await card.locator('[data-files-input]').setInputFiles({ name: 'page 13.png', mimeType: 'image/png', buffer: png });
    await card.locator('[data-files-send]').click();
    await expect(card.locator('[data-file-id]')).toHaveCount(1, { timeout: 45000 });
    await shot(s, '4-homework-handed-in-sent-one-more');
  } finally { await api({ action: 'delete', assignmentId: made.id }).catch(() => undefined); }
});

test("What's open, when: closing during a break asks first", async ({ browser }) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  const day = String(p.weekday).toLowerCase(), m = Number(p.hour) * 60 + Number(p.minute), hm = (x: number) => String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0');
  test.skip(m < 30 || m > 1400, 'too close to midnight for a break around now');
  await put(`${MC}/schedule`, { days: { [day]: { a: { start: hm(m - 20), end: hm(m - 5) }, b: { start: hm(m + 20), end: hm(m + 30) } } } });
  await put(LOCK, { class: { [day]: { b1: { open: { recess: { on: true, at: 1, by: 'Test' } } } } }, log: [{ at: Date.now() - 60000, by: 'Test Teacher', did: 'close', what: 'Recess games', until: Date.now(), who: 'class' }] });
  const t = await newPage(browser);
  await signInAdult(t, teacher!, SITE);
  await t.goto(`${SITE}/one-lock.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const recess = t.locator('#rows [data-cat=recess]');
  await expect(recess).toHaveAttribute('data-state', 'open', { timeout: 60000 });
  await recess.getByRole('button', { name: /^Close all/ }).click();
  await expect(t.locator('#confirm')).toContainText('It is break until');
  await shot(t, '7-closing-during-a-break-asks');
  await t.locator('#confirm').getByRole('button', { name: 'Keep it open' }).click();
  await expect(recess).toHaveAttribute('data-state', 'open');
  await t.getByRole('button', { name: 'Who changed it' }).click();
  await expect(t.locator('#logList')).toContainText('Test Teacher closed Recess games');
  await shot(t, '7-who-changed-it');
  await t.locator('#logClose').click();
  await recess.getByRole('button', { name: /^Close all/ }).click(); await t.locator('#confirm').getByRole('button', { name: 'Close it now' }).click();
  await expect(recess).toHaveAttribute('data-state', 'closed', { timeout: 60000 });
  await shot(t, '7-closed-after-yes');
  // The real save (oneLockSave) wrote it down: newest first, with his name, and it shows in the list.
  const log = async () => Object.values(((await (await rest(LOCK + '/log')).json()) || {}) as any) as any[];
  await expect.poll(async () => (await log())[0], { timeout: 30000 }).toMatchObject({ did: 'close', what: 'Recess games', who: 'class' });
  const first = (await log())[0];
  expect(first.by).toBeTruthy(); expect(Math.abs(Date.now() - first.at)).toBeLessThan(5 * 60000); expect(first.until).toBeGreaterThan(Date.now());
  await t.locator('#nowLong').getByRole('button', { name: '15 min', exact: true }).click();
  await t.locator('#rows [data-cat=davening]').getByRole('button', { name: /^Open all/ }).click();
  await expect(t.locator('#rows [data-cat=davening]')).toHaveAttribute('data-state', 'open', { timeout: 60000 });
  await expect.poll(async () => (await log()).map(x => x.did + ' ' + x.what), { timeout: 30000 }).toEqual(['open Davening', 'close Recess games', 'close Recess games']);
  await t.getByRole('button', { name: 'Who changed it' }).click();
  await expect(t.locator('#logList .logrow')).toHaveCount(3);
  await expect(t.locator('#logList .logrow').first()).toContainText(first.by + ' opened Davening until');
  await shot(t, '7-who-changed-it-real-saves');
});
