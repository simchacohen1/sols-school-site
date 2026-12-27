import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// SOLS Shoroshim & Shas Milim (sols-shoroshim/), signed in on staging:
//   1. Closed until his teacher opens it: no tile, the page is covered.
//   2. The teacher opens it with the new lock (What's open, when > Open one game…, under Learning games).
//   3. A B5 boy gets the B5 Shoroshim list and a B8 boy the B8 Shas Milim list, for the school's week 13. Both games are finished; the
//      scores are saved, the best one is kept, and a boy cannot change the week or another boy's score.
//   4. The teacher sees the scores, but cannot change the week until the owner ticks him; then he can, and the boy's open page follows.
//   5. The teacher closes it: the boy's open page is covered.
// One run at a time shares the school's staging week, which is put back at the end. The new lock is on ONLY for this run's own fictional
// classes. Run on GitHub (Staging browser tests). Fictional accounts only.
const SITE = String(process.env.FTT_SOLSLISTS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SOLSLISTS_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SOLSLISTS_SHOTS || path.join('staging-results', 'sols-shoroshim-shots');
const CLASS = String(process.env.FTT_SOLSLISTS_CLASS || '');     // "B5 …": both boys; the second boy signs in here
const CLASS2 = String(process.env.FTT_SOLSLISTS_CLASS2 || '');   // "B8 …": the first boy
const TOKEN = String(process.env.ACCESS_TOKEN || '');
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const WS = 'b3-2026', ID = 'sols-shoroshim', NAME = 'SOLS Shoroshim & Shas Milim', NODE = `solsShoroshim/${WS}`;
const NAMES: Record<string, string> = { [CLASS]: 'B5 Test ' + CLASS.slice(-6), [CLASS2]: 'B8 Test ' + CLASS2.slice(-8) };
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS.startsWith('TEST-') || !CLASS2.startsWith('TEST-') || !TOKEN || !owner || !teacher, 'NOT VERIFIED: run on GitHub (Staging browser tests).');
test.setTimeout(12 * 60 * 1000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await expect(page.locator('body')).toBeVisible({ timeout: 60000 }); await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const rest = (p: string, init?: RequestInit) => fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(TOKEN)}`, init);
const read = async (p: string) => (await rest(p)).json() as Promise<any>;
const put = async (p: string, v: unknown) => expect((await rest(p, { method: 'PUT', body: JSON.stringify(v) })).ok, p).toBe(true);
const clear = async () => {
  if (!TOKEN || !CLASS.startsWith('TEST-') || !CLASS2.startsWith('TEST-')) return;
  const paths = [`${NODE}/week`, `${NODE}/editors`];
  for (const c of [CLASS, CLASS2]) paths.push(`${NODE}/scores/${c}`, `b3Games/workspaces/${WS}/oneLockSwitch/testClasses/${c}`, `b3Games/workspaces/${WS}/oneLock/${c}`, `multiplayerCenter/workspaces/${WS}/classes/${c}/schedule`);
  for (const p of paths) await rest(p, { method: 'DELETE' });
};
const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.dismiss().catch(() => undefined));
  return page;
}
test.beforeAll(clear);
test.afterAll(async () => { await clear(); for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });

const hhmm = (m: number) => { m = Math.max(0, Math.min(1439, m)); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
async function meetsNow(c: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  const now = Number(p.hour) * 60 + Number(p.minute);
  await put(`multiplayerCenter/workspaces/${WS}/classes/${c}/schedule`, { days: { [String(p.weekday).toLowerCase().slice(0, 3)]: { a: { start: hhmm(now - 10), end: hhmm(now + 60) } } } });
}
async function signInBoy(page: Page, id: string, cls: string) {
  const member = await read(`b3Games/workspaces/${WS}/classes/${cls}/members/${id}`);
  const boy = credentials!.studentAccounts.find(s => s.name === member.name)!;
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: NAMES[cls], exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible().catch(() => false)) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  const claims = await page.evaluate(async () => (await (window as any).firebase.auth().currentUser.getIdTokenResult()).claims);
  expect([claims.b3ClassId, claims.b3StudentId]).toEqual([cls, id]);
}
const tile = (page: Page) => page.locator(`#gamesArea .game-card[data-game-id="${ID}"]`).first();
const covered = (page: Page) => page.getByText(/closed right now|Locked by your teacher/).first();
const openTool = (page: Page) => page.goto(`${SITE}/sols-shoroshim/index.html`, { waitUntil: 'domcontentloaded' });
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), 'no page scrolling').toBeLessThanOrEqual(0);

async function words(page: Page) { // Hebrew -> English of the words on the screen
  return new Map(await page.locator('.sols-main .sols-word').evaluateAll(l => l.map(w => [w.querySelector('.he')!.textContent!, w.querySelector('.en')!.textContent!] as [string, string])));
}
async function playMatching(page: Page, w: Map<string, string>, size: number) {
  await page.locator('.sols-practice [data-game=matching]').click();
  await shot(page, 'matching-choose-size');
  await page.locator(`[data-act=size][data-size="${size}"]`).click();
  await expect(page.locator('.sols-board .sols-tile')).toHaveCount(size * 2);
  await fits(page);
  await shot(page, 'matching-board');
  for (let i = 0; i < size; i++) {
    const he = page.locator('.sols-tile.hebrew').first(), text = (await he.textContent())!;
    await he.click();
    const cards = page.locator('.sols-tile:not(.hebrew):not(.gone)'), all = await cards.allTextContents();
    await cards.nth(all.indexOf(w.get(text)!)).click();
  }
  await expect(page.getByRole('heading', { name: 'Nice work!' })).toBeVisible();
}
async function playChoice(page: Page, w: Map<string, string>, wrong = 0) {
  await page.locator('.sols-practice [data-game=multiple-choice]').click();
  await page.locator('[data-act=size][data-size="10"]').click();
  for (let i = 0; i < 10; i++) {
    await expect(page.locator('.sols-gamemid')).toContainText(`${i + 1} / 10`);
    const right = w.get((await page.locator('.sols-question').textContent())!)!, texts = await page.locator('.sols-choice span:last-child').allTextContents();
    await page.locator('.sols-choice').nth(i < wrong ? (texts.indexOf(right) + 1) % texts.length : texts.indexOf(right)).click();
    if (i === 0) { await fits(page); await shot(page, 'multiple-choice-question'); }
  }
  await expect(page.getByRole('heading', { name: 'Round complete!' })).toBeVisible({ timeout: 5000 });
}
async function playFlashcards(page: Page, w: Map<string, string>) {
  await page.locator('.sols-practice [data-game=flashcards]').click();
  for (let i = 0; i < w.size; i++) {
    await expect(page.locator('.sols-gamebar .sols-clock')).toHaveText(`${i + 1} / ${w.size}`);
    const he = (await page.locator('.sols-fc-he').textContent())!;
    if (i === 0) { await expect(page.locator('#status')).toHaveText(''); await shot(page, 'flashcards-hebrew'); }   // no "Score saved" left from the last game
    await page.locator('.sols-flashcard').click();
    await expect(page.locator('.sols-fc-en')).toHaveText(w.get(he)!);
    if (i === 0) { await fits(page); await shot(page, 'flashcards-english'); }
    await page.getByRole('button', { name: i < 2 ? 'Still learning' : 'Got it!' }).click();
  }
  await expect(page.getByRole('heading', { name: 'All done!' })).toBeVisible();
  await expect(page.locator('.sols-message')).toContainText('Great job!');
  await shot(page, 'flashcards-done');
}
async function lockPage(page: Page, cls: string) {
  await page.goto(`${SITE}/one-lock.html?class=${encodeURIComponent(cls)}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#pick')).toHaveValue(cls, { timeout: 60000 });
  await expect(page.locator('#rows .grow')).toHaveCount(4, { timeout: 60000 });
}
async function openWithLock(page: Page, cls: string, picture = '') {
  await lockPage(page, cls);
  if (picture) await shot(page, picture);
  await page.locator(`#rows [data-cat=learning] [data-item="${ID}"]`).getByRole('button', { name: /^Open / }).click();
  await expect(page.locator('#status')).toHaveText(/ is open until /, { timeout: 60000 });
}

test('B5 boy, B8 boy, their teacher and the owner: list, games, scores, week and the new lock', async ({ browser }) => {
  for (const c of [CLASS, CLASS2]) {
    await put(`b3Games/workspaces/${WS}/classes/${c}/name`, NAMES[c]);
    await meetsNow(c);
    await put(`b3Games/workspaces/${WS}/oneLockSwitch/testClasses/${c}`, true);
  }
  // The school's week moves up by itself every Saturday at 10 PM New York time: this run sets week 13 as of now, so its week never depends on the date.
  await put(`${NODE}/week`, { week: 13, auto: true, at: Date.now(), by: '' });
  const b8 = Object.keys(await read(`b3Games/workspaces/${WS}/classes/${CLASS2}/members`))[0];
  const b5 = Object.keys(await read(`b3Games/workspaces/${WS}/classes/${CLASS}/members`)).find(id => id !== b8)!;
  const boy5 = await newPage(browser), boy8 = await newPage(browser), t = await newPage(browser), o = await newPage(browser);
  await signInBoy(boy5, b5, CLASS);
  await signInBoy(boy8, b8, CLASS2);
  await signInAdult(t, teacher!, SITE);
  const teacherUid = await t.evaluate(() => (window as any).firebase.auth().currentUser.uid);

  await test.step('1. Closed until the teacher opens it', async () => {
    await expect(boy5.locator('#lockedCard')).toBeVisible({ timeout: 60000 });
    await expect(tile(boy5)).toBeHidden();
    await openTool(boy5);
    await expect(covered(boy5)).toBeVisible({ timeout: 60000 });
    await shot(boy5, 'boy-page-closed-by-the-lock');
  });

  await test.step('2. The teacher opens it with the new lock, under Learning games', async () => {
    await openWithLock(t, CLASS, 'teacher-lock-pick-the-tool');
    await shot(t, 'teacher-lock-opened');
    await openWithLock(t, CLASS2);
  });

  await test.step('3a. The B5 boy: tile, B5 Shoroshim list for week 13, Matching and Multiple Choice, scores saved', async () => {
    await boy5.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(tile(boy5)).toBeVisible({ timeout: 60000 });
    await tile(boy5).scrollIntoViewIfNeeded();
    await shot(boy5, 'b5-home-with-the-tile');
    await tile(boy5).click();
    await expect(boy5).toHaveURL(/sols-shoroshim\/index\.html/);
    await expect(boy5.locator('#sols-words-title')).toHaveText(/B5\s*Your grade — Week 13/, { timeout: 60000 });
    await expect(boy5.locator('.sols-head')).toContainText('SOLS Shoroshim');
    await expect(boy5.locator('.sols-week')).toHaveCount(30);
    await fits(boy5);
    await expect(boy5.locator('.sols-week').first()).toBeVisible({ timeout: 60000 });   // the lock check has finished
    await expect(boy5.locator('#b3HomeButton')).toBeHidden({ timeout: 10000 });   // one way back only
    const card = await boy5.locator('.sols-layout').boundingBox(), bug = await boy5.getByText('Report a bug').first().boundingBox();
    if (bug) expect(card!.y + card!.height, 'Report a bug has its own space').toBeLessThanOrEqual(bug.y);
    await shot(boy5, 'b5-list-week-13');
    const he = await boy5.locator('.sols-main .he').first().boundingBox(), en = await boy5.locator('.sols-main .en').first().boundingBox();
    expect(he!.x, 'Hebrew on the right, English on the left').toBeGreaterThan(en!.x + en!.width);
    await expect(boy5.locator('.sols-side [data-act=pick]')).toHaveCount(0);   // his class gives his grade
    const w = await words(boy5);
    expect(w.size).toBe(10);
    await boy5.getByRole('button', { name: 'All Weeks So Far' }).click();
    await expect(boy5.locator('#sols-words-title')).toContainText('Weeks 1–13');
    await fits(boy5);
    await shot(boy5, 'b5-all-weeks-so-far');
    await boy5.getByRole('button', { name: 'This Week' }).click();
    await playMatching(boy5, w, 6);
    await expect(boy5.locator('#status')).toHaveText(/^Score saved\. Your best: \d+$/, { timeout: 30000 });
    await shot(boy5, 'b5-matching-score-saved');
    await boy5.getByRole('button', { name: 'Back to the list' }).click();
    await playChoice(boy5, w);
    await expect(boy5.locator('#status')).toHaveText('Score saved. Your best: 2125', { timeout: 30000 });
    await boy5.getByRole('button', { name: 'Back to the list' }).click();
    await playChoice(boy5, w, 2);
    await expect(boy5.locator('#status')).toHaveText('Score saved. Your best: 2125', { timeout: 30000 });   // the best one is kept
    await boy5.getByRole('button', { name: 'Back to the list' }).click();
    await playFlashcards(boy5, w);
    const s = await read(`${NODE}/scores/${CLASS}/${b5}`);   // Flashcards saves no score: still only the two games
    expect(Object.keys(s).sort()).toEqual(['sols-shoroshim-B5-w13-matching-6', 'sols-shoroshim-B5-w13-multiple-choice-10']);
    expect(s['sols-shoroshim-B5-w13-multiple-choice-10']).toMatchObject({ best: 2125, last: 1500, plays: 2 });
  });

  await test.step('3b. The B8 boy: B8 Shas Milim list for week 13, 25 weeks', async () => {
    await openTool(boy8);
    await expect(boy8.locator('#sols-words-title')).toHaveText(/B8\s*Your grade — Week 13/, { timeout: 60000 });
    await expect(boy8.locator('.sols-head')).toContainText('SOLS Shas Milim');
    await expect(boy8.locator('.sols-week')).toHaveCount(25);
    await fits(boy8);
    await shot(boy8, 'b8-list-week-13');
    await playChoice(boy8, await words(boy8));
    await expect(boy8.locator('#status')).toHaveText('Score saved. Your best: 2125', { timeout: 30000 });
    await shot(boy8, 'b8-multiple-choice-score-saved');
    expect(Object.keys(await read(`${NODE}/scores/${CLASS2}/${b8}`))).toEqual(['sols-shas-milim-B8-w13-multiple-choice-10']);
  });

  await test.step('A boy cannot change the week or another boy\'s score', async () => {
    const tries = await boy5.evaluate(async ([node, cls, other]) => {
      const f = (window as any).firebase, at = f.database.ServerValue.TIMESTAMP, uid = f.auth().currentUser.uid;
      const go = (p: string, v: unknown) => f.database().ref(p).set(v).then(() => 'saved', (e: any) => String(e.code || e.message));
      return [await go(node + '/week', { week: 1, auto: true, at, by: uid }), await go(`${node}/scores/${cls}/${other}/sols-shoroshim-B5-w13-matching-6`, { best: 1, last: 1, plays: 1, at })];
    }, [NODE, CLASS, b8]);
    for (const r of tries) expect(r).toMatch(/permission.denied/i);
  });

  await test.step('4. Teacher: tile, scores, and the week once the owner ticks him', async () => {
    await t.goto(`${SITE}/teacher-home.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
    const gate = t.locator('#b3ClassGate'), home = t.locator('#thHomeInner').getByText(NAME).first();
    await gate.or(home).first().waitFor({ timeout: 60000 });
    if (await gate.isVisible()) { await gate.locator('select').selectOption(CLASS); await gate.getByRole('button', { name: 'Open this class' }).click(); }
    await expect(home).toBeVisible({ timeout: 60000 });
    await home.scrollIntoViewIfNeeded();
    await shot(t, 'teacher-home-tile');
    const teacherPage = `${SITE}/sols-shoroshim/teacher.html?class=${encodeURIComponent(CLASS)}`;
    await t.goto(teacherPage, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#weekNow')).toHaveText('Week 13', { timeout: 60000 });
    await expect(t.locator('#cls')).toHaveValue(CLASS);
    await expect(t.locator('#grade')).toHaveValue('B5');
    await expect(t.locator('#rows')).toContainText('2125', { timeout: 30000 });
    await expect(t.locator('#weekEdit')).toBeHidden();
    await fits(t);
    await shot(t, 'teacher-scores-cannot-change-week');

    await signInAdult(o, owner!, SITE);
    await o.goto(teacherPage, { waitUntil: 'domcontentloaded' });
    await expect(o.locator('#weekEdit')).toBeVisible({ timeout: 60000 });
    await o.locator('#editorsBox summary').click();
    await o.locator(`#editors [data-uid="${teacherUid}"]`).check({ timeout: 30000 });
    await expect(o.locator('#status')).toHaveText('Saved');
    await fits(o);
    await shot(o, 'owner-lets-a-teacher-change-the-week');

    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#weekEdit')).toBeVisible({ timeout: 60000 });
    await expect(t.locator('#editorsBox')).toBeHidden();
    await openTool(boy5);
    await expect(boy5.locator('#sols-words-title')).toContainText('Week 13', { timeout: 60000 });
    await t.locator('#weekSel').selectOption('12');
    await t.locator('#weekAuto').uncheck();
    await t.locator('#weekSave').click();
    await expect(t.locator('#status')).toHaveText('Saved: Week 12 for the whole school', { timeout: 30000 });
    await expect(t.locator('#weekNote')).toContainText('Paused');
    await shot(t, 'teacher-changed-the-week-and-paused');
    await expect(boy5.locator('#sols-words-title')).toContainText('Week 12', { timeout: 30000 });   // his open page follows by itself
    await shot(boy5, 'b5-page-follows-to-week-12');
    expect(await read(`${NODE}/week`)).toMatchObject({ week: 12, auto: false, by: teacherUid });
  });

  await test.step('The teacher can play it for the class: a demo, nothing is saved', async () => {
    await expect(t.getByRole('link', { name: '▶ Play' })).toHaveCount(1);
    const before = JSON.stringify(await read(`${NODE}/scores/${CLASS}`));
    const d = await t.context().newPage();
    await d.goto(`${SITE}/sols-shoroshim/index.html?class=${encodeURIComponent(CLASS)}`, { waitUntil: 'domcontentloaded' });
    await expect(d.locator('#who')).toHaveText('Teacher demo', { timeout: 60000 });
    await expect(d.locator('#sols-words-title')).toContainText('B5', { timeout: 30000 });
    await playChoice(d, await words(d));
    await expect(d.locator('#status')).toHaveText('Teacher demo: scores are not saved.');
    await shot(d, 'teacher-demo-not-saved');
    expect(JSON.stringify(await read(`${NODE}/scores/${CLASS}`))).toBe(before);
    await d.goto(`${SITE}/sols-shoroshim/index.html?class=TEST-ALEF`, { waitUntil: 'domcontentloaded' });   // a class whose name has no grade
    await expect(d.getByText('Choose your grade to see your words.')).toBeVisible({ timeout: 60000 });
    await d.locator('.sols-side [data-act=pick]').selectOption('B7');
    await expect(d.locator('.sols-head')).toContainText('SOLS Shas Milim');
    await d.locator('.sols-othergrades [data-grade=B3]').click();
    await expect(d.locator('#sols-words-title')).toHaveText(/B3\s*Other grade — Week 12/);
    await fits(d);
    await shot(d, 'no-grade-class-chooses-grade');
    await d.close();
  });

  await test.step('5. The teacher closes Learning games: the boy\'s open page is covered', async () => {
    await lockPage(t, CLASS);
    const group = t.locator('#rows [data-cat=learning]');
    await expect(group).toHaveAttribute('data-state', /some|open/, { timeout: 60000 });
    if (await group.getAttribute('data-state') !== 'open') { await group.getByRole('button', { name: /^Open all/ }).click(); await expect(group).toHaveAttribute('data-state', 'open', { timeout: 60000 }); }
    await group.getByRole('button', { name: /^Close all/ }).click();
    if (await t.locator('#confirm').isVisible()) await t.locator('#confirm').getByRole('button', { name: 'Close it now' }).click();   // during a break it asks once more
    await expect(group).toHaveAttribute('data-state', 'closed', { timeout: 60000 });
    await expect(covered(boy5)).toBeVisible({ timeout: 90000 });
    await shot(boy5, 'b5-open-page-closed-by-teacher');
  });

  await test.step('6. A class where the new lock is off: the tile still shows (this test class has every tool open in the old lock)', async () => {
    await rest(`b3Games/workspaces/${WS}/oneLockSwitch/testClasses/${CLASS2}`, { method: 'DELETE' });
    await boy8.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(tile(boy8)).toBeVisible({ timeout: 60000 });
    await expect(tile(boy8).locator('.activity-closed-badge')).toHaveCount(0);
  });
});
