import { test, expect, type Browser, type BrowserContext, type FrameLocator, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { openUpload } from './class-activities-ui';

// Live competitions in Class Activities, end to end on a staging preview: a teacher and FOUR fictional boys, in this run's own temporary class.
//   the teacher uploads the sample -> boys play freely, no scores -> he opens a competition: everyone waits -> Start: all four begin together ->
//   points reach his leaderboard in about a second -> he shows it to the boys -> a refresh keeps the score -> Stop ends scoring for everyone ->
//   Reset -> a second round -> End frees the boys. The database refuses a boy who writes outside the rules. An activity without scores says so.
// Run on GitHub with students=4. Needs the liveScores rules (HIGH RISK) on the staging database.
const SITE = String(process.env.FTT_LIVECOMP_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LIVECOMP_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_LIVECOMP_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const SHOTS = process.env.FTT_LIVECOMP_SHOTS || path.join('staging-results', 'live-competition-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const names = ['Test Student A1', 'Test Student A2', 'Test Student A3', 'Test Student B1'];
const accounts = names.map(n => credentials?.studentAccounts.find(s => s.name === n)).filter(Boolean) as { name: string; passcode: string }[];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const SAMPLE = path.join(__dirname, '..', 'class-activities', 'samples', 'live-competition-sample.html');
const PLAIN = path.join(__dirname, 'fixtures', 'class-activity-progress.html');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signIn(page: Page, s: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(s.name);
  await page.locator('#classPinInput').fill(s.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: CLASS_LABEL });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async b => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, body);
const game = (page: Page): FrameLocator => page.frameLocator('iframe[sandbox]');
async function answerRight(page: Page, times: number) {
  for (let i = 0; i < times; i++) {
    const before = Number(((await game(page).locator('#status').textContent()) || '').replace(/\D/g, '') || 0);
    const right = await game(page).locator('#letter').getAttribute('data-answer');
    await game(page).locator('#answers').getByRole('button', { name: String(right), exact: true }).click();
    await expect(game(page).locator('#status')).toHaveText('Right answers: ' + (before + 1));
    await expect(game(page).locator('#answers button.right')).toHaveCount(0, { timeout: 5000 });
  }
}
const rows = (page: Page) => page.locator('#live .ls-row').evaluateAll(list => list.map(r => Array.from(r.children).map(c => c.textContent)));
async function expectTidy(page: Page) {
  const r = await page.evaluate(() => {
    const se = document.scrollingElement as HTMLElement;
    const seen = Array.from(document.querySelectorAll('.bar > *, #live button, #live h2, #live .ls-class, #live label, #live .ls-status, #live .ls-list, iframe[sandbox]')).filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'; });
    const hits: string[] = [];
    for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) {
      const a = seen[i].getBoundingClientRect(), b = seen[j].getBoundingClientRect();
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push((seen[i].id || seen[i].className) + ' / ' + (seen[j].id || seen[j].className));
    }
    const cut = seen.filter(e => e.tagName === 'BUTTON' && e.scrollWidth > e.clientWidth + 1).map(e => e.id);
    return { down: se.scrollHeight - innerHeight, wide: se.scrollWidth - innerWidth, hits, cut };
  });
  expect(r).toEqual({ down: 0, wide: 0, hits: [], cut: [] });
}

let teacher: Page, boys: Page[] = [], id = '';
test.describe.configure({ mode: 'serial' });
test.setTimeout(5 * 60 * 1000);
test.skip(!SITE || !CLASS || accounts.length < 4 || !teacherAccount, 'NOT VERIFIED: run on GitHub with students=4');

const open = async (page: Page, asTeacher = false) => {
  await page.goto(`${SITE}/class-activities/view.html?id=${id}` + (asTeacher ? '&class=' + CLASS : ''), { waitUntil: 'domcontentloaded' });
  await expect(page.locator('iframe[sandbox]')).toBeAttached({ timeout: 45000 });
};
test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser);
  await signInAdult(teacher, teacherAccount!, SITE);
  for (const a of accounts) { const p = await newPage(browser); await signIn(p, a); boys.push(p); }
});
test.afterAll(async () => {
  try {
    if (teacher && id) {
      await teacher.evaluate(async p => { const r = (window as any).firebase.database().ref(p); await r.update({ scores: null, names: null }).catch(() => undefined); }, `liveScores/b3-2026/${CLASS}/${id}`).catch(() => undefined);
      const mine = await call(teacher, { action: 'mine' });
      for (const a of mine.data.activities || []) if ((a.classIds || []).includes(CLASS)) await call(teacher, { action: 'delete', id: a.id });
    }
  } finally { for (const c of contexts) await c.close(); }
});

test('1. the teacher uploads the sample; the instructions for ChatGPT are there', async () => {
  await teacher.goto(`${SITE}/class-activities/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 });
  await openUpload(teacher);
  await teacher.locator('#how summary').click();
  await expect(teacher.locator('#howText')).toContainText('SolsLab.score(points)');
  await teacher.locator('#howText').evaluate(p => { p.scrollTop = p.scrollHeight; });
  await teacher.locator('#copyHow').scrollIntoViewIfNeeded();
  const under = await teacher.evaluate(() => {
    const box = document.querySelector('#uploadDlg .dlg')!.getBoundingClientRect(), x = document.getElementById('closeUpload')!.getBoundingClientRect();
    const top = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2);
    return { closeOnTop: !!top && !!top.closest('#closeUpload'), below: box.bottom <= innerHeight };
  });
  expect(under, 'the pop-up is not under the class bar and fits the screen').toEqual({ closeOnTop: true, below: true });
  await shot(teacher, 'teacher-chatgpt-instructions');
  await teacher.locator('#title').fill('Gematria sprint');
  await teacher.locator('#file').setInputFiles(SAMPLE);
  await teacher.locator('#upload').click();
  await expect(teacher.locator('#uploadErr')).toContainText('Uploaded', { timeout: 45000 });
  const mine = await call(teacher, { action: 'mine' });
  id = mine.data.activities.find((a: any) => a.name === 'Gematria sprint' && a.classIds.includes(CLASS)).id;
});

test('2. with no competition the boys play as usual and nothing is counted', async () => {
  await open(teacher, true);
  await expect(teacher.locator('#compete')).toBeVisible({ timeout: 30000 });
  await expect(teacher.locator('#live')).toBeHidden();
  await Promise.all(boys.map(b => open(b)));
  await answerRight(boys[0], 1);
  await expect(boys[0].locator('#myScore')).toBeHidden();
  await expect(boys[0].locator('#compete')).toBeHidden();
  await expectTidy(teacher);
  await shot(teacher, 'teacher-competition-button');
});

test('3. the teacher opens a competition: all four boys wait, and he sees who is ready', async () => {
  await teacher.locator('#compete').click();
  for (const b of boys) { await expect(b.locator('#hold')).toContainText('Get ready!', { timeout: 15000 }); await expect(b.locator('iframe[sandbox]')).toBeHidden(); }
  await expect(teacher.locator('#live .ls-status')).toHaveText('4 boys ready. Press Start.', { timeout: 20000 });
  await expect(teacher.locator('#live')).toContainText(CLASS_LABEL);
  expect((await rows(teacher)).map(r => r[1]).sort()).toEqual([...names].sort());
  await expectTidy(teacher); await expectTidy(boys[0]);
  await shot(teacher, 'teacher-four-boys-ready');
  await shot(boys[0], 'boy-waits-for-start');
});

test('4. Start: everyone begins at the same moment, from question one', async () => {
  for (const b of boys) await b.evaluate(() => {
    const hold = document.getElementById('hold')!; (window as any).__began = 0;
    new MutationObserver(() => { if (hold.hidden && !(window as any).__began) (window as any).__began = Date.now(); }).observe(hold, { attributes: true });
  });
  await teacher.locator('#lsStart').click();
  await expect(boys[1].locator('#hold .ls-big')).toHaveText(/^[123]$/, { timeout: 5000 });
  await shot(boys[1], 'boy-countdown');
  for (const b of boys) { await expect(b.locator('#hold')).toBeHidden({ timeout: 15000 }); await expect(game(b).locator('#status')).toHaveText('Right answers: 0'); }
  const began = await Promise.all(boys.map(b => b.evaluate(() => (window as any).__began as number)));
  const spread = Math.max(...began) - Math.min(...began);
  console.log('all four boys started within ' + spread + ' ms');
  expect(spread).toBeLessThan(700);
});

test('5. points reach the leaderboard in about a second, highest first with medals', async () => {
  await Promise.all([answerRight(boys[0], 2), answerRight(boys[1], 5), answerRight(boys[2], 3), answerRight(boys[3], 1)]);
  await expect.poll(() => rows(teacher), { timeout: 10000 }).toEqual([['🥇', names[1], '50'], ['🥈', names[2], '30'], ['🥉', names[0], '20'], ['4', names[3], '10']]);
  const times: number[] = [];
  for (let i = 0; i < 5; i++) {
    await teacher.waitForTimeout(1200);
    const want = String(20 + i * 10);
    const seen = teacher.locator('#live .ls-row', { hasText: names[3] }).locator('.ls-score');
    const right = await game(boys[3]).locator('#letter').getAttribute('data-answer');
    const t0 = Date.now();
    await game(boys[3]).locator('#answers').getByRole('button', { name: String(right), exact: true }).click();
    await expect(seen).toHaveText(want, { timeout: 5000 });
    times.push(Date.now() - t0);
  }
  console.log('from the boy\'s click to the teacher\'s leaderboard (ms): ' + times.join(', '));
  expect(Math.max(...times)).toBeLessThan(1500);
  await expect(boys[3].locator('#myScore')).toHaveText('⭐ 60');
  await expectTidy(teacher);
  await shot(teacher, 'teacher-live-leaderboard');
});

test('6. the boys see the leaderboard only when the teacher shows it; a refresh keeps the score', async () => {
  await expect(boys[0].locator('#live')).toBeHidden();
  await teacher.locator('#lsShow').check();
  for (const b of boys) await expect(b.locator('#live .ls-row')).toHaveCount(4, { timeout: 10000 });
  await expect(boys[0].locator('#live .ls-me .ls-name')).toHaveText(names[0]);
  await answerRight(boys[1], 2);
  await expect(boys[0].locator('#live .ls-row').first()).toContainText(names[1] + '70', { timeout: 5000 });
  await expectTidy(boys[0]);
  await shot(boys[0], 'boy-sees-leaderboard');
  await boys[2].reload({ waitUntil: 'domcontentloaded' });
  await expect(boys[2].locator('#myScore')).toHaveText('⭐ 30', { timeout: 45000 });
  await expect(boys[2].locator('iframe[sandbox]')).toBeVisible({ timeout: 45000 });
  await answerRight(boys[2], 1);
  await expect(boys[2].locator('#myScore')).toHaveText('⭐ 40');
});

test('7. a boy cannot change the competition or another boy\'s score', async () => {
  const r = await boys[0].evaluate(async p => {
    const fb = (window as any).firebase, db = fb.database(), TS = fb.database.ServerValue.TIMESTAMP;
    const me = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
    const round = (await db.ref(p + '/state/round').once('value')).val(), all = (await db.ref(p + '/scores').once('value')).val();
    const other = Object.keys(all).find(k => k !== me)!;
    const t = (x: Promise<unknown>) => x.then(() => 'ALLOWED', () => 'refused');
    return { stop: await t(db.ref(p + '/state/running').set(false)), other: await t(db.ref(p + '/scores/' + other).set({ s: 0, r: round, at: TS })),
      huge: await t(db.ref(p + '/scores/' + me).set({ s: 1e9, r: round, at: TS })), wipe: await t(db.ref(p + '/scores').remove()), rename: await t(db.ref(p + '/names/' + me).set('x')) };
  }, `liveScores/b3-2026/${CLASS}/${id}`);
  expect(r).toEqual({ stop: 'refused', other: 'refused', huge: 'refused', wipe: 'refused', rename: 'refused' });
});

test('8. Stop ends it for everyone and nothing more counts', async () => {
  await teacher.locator('#lsStop').click();
  for (const b of boys) { await expect(b.locator('#hold')).toContainText('Stop!', { timeout: 10000 }); await expect(b.locator('iframe[sandbox]')).toBeHidden(); }
  await expect(boys[1].locator('#hold')).toContainText('Your score: 70');
  const before = await rows(teacher);
  await teacher.waitForTimeout(3500);
  const late = await boys[0].evaluate(async p => {
    const fb = (window as any).firebase, me = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId, db = fb.database();
    const round = (await db.ref(p + '/state/round').once('value')).val();
    return db.ref(p + '/scores/' + me).set({ s: 500, r: round, at: fb.database.ServerValue.TIMESTAMP }).then(() => 'ALLOWED', () => 'refused');
  }, `liveScores/b3-2026/${CLASS}/${id}`);
  expect(late).toBe('refused');
  expect(await rows(teacher)).toEqual(before);
  await expectTidy(boys[1]);
  await shot(teacher, 'teacher-stopped');
  await shot(boys[1], 'boy-stopped-final-board');
});

test('9. Reset puts everyone back to 0 for a new round; End lets the boys go', async () => {
  await teacher.locator('#lsReset').click();
  await expect(teacher.locator('#live .ls-status')).toHaveText('4 boys ready. Press Start.', { timeout: 15000 });
  expect((await rows(teacher)).map(r => r[2])).toEqual(['0', '0', '0', '0']);
  await shot(teacher, 'teacher-after-reset');
  await teacher.locator('#lsStart').click();
  await expect(boys[0].locator('#hold')).toBeHidden({ timeout: 15000 });
  await expect(game(boys[0]).locator('#status')).toHaveText('Right answers: 0');
  await answerRight(boys[0], 1);
  await expect(teacher.locator('#live .ls-row').first()).toContainText(names[0] + '10', { timeout: 5000 });
  await teacher.locator('#lsEnd').click();
  await expect(teacher.locator('#live')).toBeHidden({ timeout: 10000 });
  for (const b of boys) { await expect(b.locator('#hold')).toBeHidden({ timeout: 10000 }); await expect(b.locator('#live')).toBeHidden(); await expect(b.locator('#myScore')).toBeHidden(); await expect(b.locator('iframe[sandbox]')).toBeVisible(); }
});

test('10. a full class of 25 fits on the teacher\'s screen, and an activity without scores says so', async () => {
  await teacher.evaluate(() => {
    const box = document.createElement('aside'); box.className = 'ls-panel'; box.id = 'full'; document.querySelector('.room')!.appendChild(box);
    const p = (window as any).B3LiveLeaderboard.teacherPanel(box, 'A class of 25 (made up)');
    p.render({ phase: 'running', show: true, rows: Array.from({ length: 25 }, (_, i) => ({ id: 'x' + i, name: 'Sample Boy ' + (i + 1), score: 500 - i * 20, place: i + 1, medal: ['🥇', '🥈', '🥉'][i] || '' })) });
  });
  const fit = await teacher.locator('#full .ls-list').evaluate(l => l.scrollHeight - l.clientHeight);
  await shot(teacher, 'teacher-25-boys-sample-names');
  expect(fit).toBeLessThanOrEqual(0);
  const html = fs.readFileSync(PLAIN, 'utf8');
  const up = await call(teacher, { action: 'upload', name: 'No scores here', classIds: [CLASS], html });
  expect(up.status).toBe(200);
  const keep = id; id = up.data.id;
  await open(teacher, true);
  await teacher.locator('#compete').click({ timeout: 30000 });
  await expect(teacher.locator('#live .ls-status')).toContainText('does not send scores', { timeout: 15000 });
  await teacher.locator('#lsEnd').click();
  id = keep;
});
