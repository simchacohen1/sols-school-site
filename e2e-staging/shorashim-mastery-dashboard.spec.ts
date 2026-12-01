import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Shorashim: the 5-activity mastery path (random order, seven activities) and the teacher's Class tab
// (Today / This week / All time, Right now, totals, hidden test accounts).
// Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only.
// Set FTT_SHORASHIM_PREVIEW to the preview address and FTT_STAGING_CREDENTIALS_FILE to the ignored credentials file.
const SITE = String(process.env.FTT_SHORASHIM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-mastery-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const CLASS = 'TEST-ALEF';
const SEVEN = ['match', 'mc', 'trace', 'g_match', 'g_shoot', 'g_whack', 'g_race'];
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(15 * 60 * 1000);
test.skip(!SITE || students.length < 3 || !teacherAccount, 'NOT VERIFIED: set FTT_SHORASHIM_PREVIEW and the fictional staging credentials to run this');

const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}

async function signInStudent(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Test Class Alef' });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

// Opens Shorashim and gives the fictional boy a clean record: the first `learned` words of his path learned.
// With `partial`, the first word was already MASTERED under the old rule (tracing + multiple choice + matching, last
// practised before the new rule went in): it must stay mastered, so the boy's mastered count does not drop.
async function startShorashim(page: Page, learned: number, opts: { partial?: boolean } = {}) {
  await page.goto(SITE + '/shorashim/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentHome')).toBeVisible({ timeout: 60000 });
  await page.waitForFunction(() => { try { return !!(window as any).B3Path && !!cloudStudentId && cloudEnabled === true && (window as any).B3Path.pathWords().words.length >= 12 && !!student(); } catch (_) { return false; } }, null, { timeout: 60000 });
  await page.waitForTimeout(3000); // let the page's own first cloud sync settle, or it can bring the old record back over the reset
  await page.evaluate(({ learned, partial }) => {
    const s = student(), w = (window as any).B3Path.pathWords().words;
    s.cards = {}; s.practice = {}; s.path = {}; s.stats = {}; s.dailyReview = null; delete s.presence;
    w.slice(0, learned).forEach((x: any, i: number) => {
      s.cards[x.keys[0]] = { itemKey: x.keys[0], itemType: 'shorashim', itemId: x.keys[0].split(':')[1], learnedAt: Date.now() - 86400000 * 3, createdAt: Date.now() - 86400000 * 3, reviewCount: 0 };
      if (partial && i === 0) { s.practice[x.keys[0]] = { trace: 1, mc: 1, match: 1, last: (window as any).ShorashimMastery.LEGACY_CUTOFF - 86400000 }; const d = new Date(), pad = (n: number) => String(n).padStart(2, '0'); s.dailyReview = { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, seen: { [x.keys[0]]: Date.now() }, completedAt: null }; }
    });
    saveDB();
  }, { learned, partial: !!opts.partial });
  // Wait until the clean record is really in the cloud, otherwise reloading merges the old progress back in.
  await expect.poll(() => page.evaluate(async n => {
    try {
      const v = (await cloudDb.ref(`${CLOUD_ROOT}/students/${cloudStudentId}`).once('value')).val() || {};
      return Object.keys(v.cards || {}).length === n && Object.keys(v.practice || {}).length <= 1;
    } catch (_) { return false; }
  }, learned), { timeout: 30000, intervals: [700] }).toBe(true);
  await page.goto(SITE + '/shorashim/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#pathCard')).toBeVisible({ timeout: 60000 });
}

const pathState = (page: Page) => page.evaluate(() => {
  const C = (window as any).ShorashimPathCore, M = (window as any).ShorashimMastery, s = student(), w = (window as any).B3Path.pathWords().words;
  const o = { countFor: M.countFor, batchSize: C.batchSizeOf(db.settings), games: true };
  const step = C.nextStep(s, w, o);
  return { type: step.type, stage: step.stage || null, batch: step.batch, percent: step.progress.percent, wordsDone: step.progress.wordsDone, total: step.progress.total, lastStage: s.path.lastStage || null, focus: (step.focus || []).length,
    status: step.status.map((x: any) => ({ done: x.doneCount, needed: x.needed, complete: x.complete })) };
});

/* ---------- playing each activity the way a boy does ---------- */
const finishCard = (page: Page) => page.locator('#pathAfterGo');
const englishOf = (page: Page, front: string) => page.evaluate(f => { const w = (window as any).ShorashimPractice.words().find((x: any) => x.front === f); return w ? w.english : ''; }, front);

async function playMatching(page: Page) {
  for (let i = 0; i < 40 && !(await finishCard(page).isVisible()); i++) {
    const key = await page.evaluate(() => { const el = document.querySelector('#paLeft .pa-tile:not(.matched)') as HTMLElement | null; return el ? el.dataset.key : null; });
    if (!key) { await page.waitForTimeout(300); continue; }
    await page.locator(`#paLeft .pa-tile[data-key="${key}"]`).click();
    await page.locator(`#paRight .pa-tile[data-key="${key}"]`).click();
  }
}
async function playMultipleChoice(page: Page) {
  for (let i = 0; i < 40 && !(await finishCard(page).isVisible()); i++) {
    const front = (await page.locator('.pa-prompt').first().textContent({ timeout: 3000 }).catch(() => null)) || '';
    if (!front) { await page.waitForTimeout(300); continue; }
    const english = await englishOf(page, front.trim());
    await page.locator('#paChoices .pa-choice-btn', { hasText: new RegExp('^\\s*' + english.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$') }).first().click();
    await page.waitForTimeout(1100);
  }
}
async function playTracing(page: Page) {
  for (let i = 0; i < 30 && !(await finishCard(page).isVisible()); i++) {
    await page.waitForFunction(() => !!(window as any).__shorashimTrace, null, { timeout: 15000 }).catch(() => undefined);
    if (await finishCard(page).isVisible()) break;
    // Strokes that run along the ink of every letter, in screen coordinates.
    const strokes: { x: number; y: number }[][] = await page.evaluate(() => {
      const t = (window as any).__shorashimTrace; if (!t) return [];
      const ink = document.getElementById('trInk') as HTMLCanvasElement, r = ink.getBoundingClientRect(), out: { x: number; y: number }[][] = [];
      t.letterMasks.forEach((mask: Uint8Array) => {
        for (let y = 0; y < Math.round(t.height * t.scale); y += 5) {
          let x = 0;
          while (x < t.smallW) {
            if (mask[y * t.smallW + x]) { const x0 = x; while (x < t.smallW && mask[y * t.smallW + x]) x++; const pts = []; for (let xx = x0; xx < x; xx += 4) pts.push({ x: r.left + (xx / t.scale) * r.width / t.width, y: r.top + (y / t.scale) * r.height / t.height }); pts.push({ x: r.left + ((x - 1) / t.scale) * r.width / t.width, y: r.top + (y / t.scale) * r.height / t.height }); out.push(pts); } else x++;
          }
        }
      });
      return out;
    });
    for (const s of strokes) {
      await page.mouse.move(s[0].x, s[0].y); await page.mouse.down();
      for (const p of s.slice(1)) await page.mouse.move(p.x, p.y);
      await page.mouse.up();
    }
    const next = page.locator('#trNext:not(.hidden)');
    if (await next.isVisible().catch(() => false)) await next.click();
    await page.waitForTimeout(400);
  }
}
async function playMatchGame(page: Page) {
  await page.waitForFunction(() => { try { return !!matchState; } catch (_) { return false; } }, null, { timeout: 15000 });
  const pairs: number[][] = await page.evaluate(() => { const m: any = {}; matchState.tiles.forEach((t: any, i: number) => { (m[t.key] = m[t.key] || []).push(i); }); return Object.values(m) as number[][]; });
  for (const [a, b] of pairs) { await page.locator('#matchGrid .match-tile').nth(a).click(); await page.locator('#matchGrid .match-tile').nth(b).click(); }
}
async function playShoot(page: Page) {
  for (let i = 0; i < 400 && !(await finishCard(page).isVisible()); i++) {
    const hit = await page.evaluate(() => {
      const st = shootState, arena = document.getElementById('shootArena');
      if (!st || !arena || st.locked || st.index >= st.pool.length) return null;
      const c = st.pool[st.index], t = st.targets.find((x: any) => x.card.itemKey === c.itemKey), r = arena.getBoundingClientRect();
      return t ? { x: r.left + t.x + t.w / 2, y: r.top + t.y + t.h / 2 } : null;
    });
    if (hit) await page.mouse.click(hit.x, hit.y);
    await page.waitForTimeout(150);
  }
}
async function playWhack(page: Page) {
  for (let i = 0; i < 900 && !(await finishCard(page).isVisible()); i++) {
    await page.evaluate(() => {
      const st = whackState; if (!st || st.locked || st.finished) return;
      const b = document.querySelector('.mole.up') as HTMLElement | null;
      if (b && st.correct && b.dataset.key === st.correct.itemKey) b.click();
    });
    await page.waitForTimeout(60);
  }
}
async function playRace(page: Page) {
  for (let i = 0; i < 300 && !(await finishCard(page).isVisible()); i++) {
    await page.evaluate(() => {
      const st = raceState; if (!st || st.locked || st.finished || !st.correct) return;
      const eng = getItem(st.correct.itemKey).english;
      const b = [...document.querySelectorAll('.race-answer')].find(x => x.textContent === eng) as HTMLElement | undefined;
      if (b) b.click();
    });
    await page.waitForTimeout(200);
  }
}
const PLAYERS: Record<string, (p: Page) => Promise<void>> = { match: playMatching, mc: playMultipleChoice, trace: playTracing, g_match: playMatchGame, g_shoot: playShoot, g_whack: playWhack, g_race: playRace };

// One "Continue my path" session: press the button, say which activity came up, play it, and show the result card.
async function pathSession(page: Page, label: string, force?: string) {
  if (force) await page.evaluate(s => { const p = student().path; p.pending = s; }, force);
  const before = await pathState(page);
  await page.evaluate(() => { goScreen('studentHome'); });
  await expect(page.locator('#pathCard')).toBeVisible({ timeout: 60000 });
  await page.waitForTimeout(500);
  await page.locator('#pathContinue').click();
  const stage = await page.evaluate(() => student().path.pending);
  expect(SEVEN, 'the path picked one of the seven').toContain(stage);
  await expect(page.locator('#pathRunBar:visible, #pathGameBar:visible').first()).toBeVisible({ timeout: 20000 });
  await shot(page, `${label}-${stage}-running`);
  await PLAYERS[stage](page);
  await expect(finishCard(page)).toBeVisible({ timeout: 90000 });
  await shot(page, `${label}-${stage}-done`);
  const after = await pathState(page);
  return { stage, before, after };
}

let teacher: Page, a1: Page, a2: Page, a3: Page;
const seen: string[] = [];

test.beforeAll(async ({ browser }) => {
  a1 = await newPage(browser); a2 = await newPage(browser); a3 = await newPage(browser); teacher = await newPage(browser);
  await signInStudent(a1, students[0]); await signInStudent(a2, students[1]); await signInStudent(a3, students[2]);
  await signInAdult(teacher, teacherAccount!, SITE);
});
test.afterAll(async () => { for (const c of contexts) await c.close(); });

test('path card: after learning, the seven activities and the 5-activity rule are shown (and learning comes first)', async () => {
  await startShorashim(a1, 2);
  await expect(a1.locator('.path-chips')).toContainText('Learn the new words');
  await expect(a1.locator('.path-next')).toContainText('learn');
  await shot(a1, 'student-path-learn-first');
  await startShorashim(a1, 6, { partial: true }); // word 1 was mastered under the old rule, words 2 to 6 are the batch
  const chips = await a1.locator('.path-chip').allTextContents();
  for (const label of ['Matching', 'Multiple Choice', 'Tracing', 'Match', 'Target Shoot', 'Whack-a-Word', 'Word Race']) expect(chips.join('|')).toContain(label);
  expect(chips.join('|')).not.toContain('Shoresh');
  await expect(a1.locator('.path-rule')).toContainText('5 different activities');
  await expect(a1.locator('.path-pct')).toContainText('of the way to mastered');
  await shot(a1, 'student-path-card-seven-chips');
  // The word that was mastered under the old rule is still mastered (grandfathered) and is not in the batch again; the rest need 5.
  const legacy = await a1.evaluate(() => { const w = (window as any).B3Path.pathWords().words[0]; return { mastered: (window as any).ShorashimMastery.isMasteredGroup(student(), { keys: w.keys }), flagged: student().practice[w.keys[0]].legacy === 1 }; });
  expect(legacy).toEqual({ mastered: true, flagged: true });
  const st = await pathState(a1);
  expect(st.total).toBe(5);
  expect(st.status[0]).toMatchObject({ done: 0, needed: 5, complete: false });
  expect(st.wordsDone).toBe(0);
});

test('a boy goes through random activities, never the same one twice in a row, until the batch is mastered', async () => {
  let prev = '';
  for (let i = 0; i < 6; i++) {
    const r = await pathSession(a1, `student-batch1-session${i + 1}`);
    seen.push(r.stage);
    expect(r.stage, 'never the same activity twice in a row').not.toBe(prev);
    expect(r.after.lastStage).toBe(r.stage);
    prev = r.stage;
    if (r.after.batch > 1 || r.after.type === 'learn') break;
  }
  const st = await pathState(a1);
  expect(st.batch, 'batch 1 is finished and batch 2 is unlocked').toBe(2);
  expect(new Set(seen).size, 'the activities were different from each other').toBe(seen.length);
  await a1.goto(SITE + '/shorashim/index.html', { waitUntil: 'domcontentloaded' });
  await expect(a1.locator('#pathCard')).toBeVisible({ timeout: 60000 });
  await shot(a1, 'student-batch1-mastered-next-batch');
});

test('every one of the seven activities runs from the path and credits the word', async () => {
  // Batch 2: learn five more words, then force each activity not yet seen in the random run above.
  await a1.evaluate(() => {
    const s = student(), w = (window as any).B3Path.pathWords().words;
    w.slice(6, 11).forEach((x: any) => { s.cards[x.keys[0]] = { itemKey: x.keys[0], itemType: 'shorashim', itemId: x.keys[0].split(':')[1], learnedAt: Date.now() - 86400000, createdAt: Date.now() - 86400000, reviewCount: 0 }; });
    saveDB();
  });
  for (const stage of SEVEN.filter(s => !seen.includes(s))) {
    const r = await pathSession(a1, `student-batch2-${stage}`, stage);
    seen.push(r.stage);
    expect(r.stage).toBe(stage);
    const credited = await a1.evaluate(s => { const p = student().practice; return Object.values(p).filter((x: any) => x[s] > 0).length; }, stage);
    expect(credited, `${stage} credited the words`).toBeGreaterThan(0);
  }
  expect([...new Set(seen)].sort()).toEqual([...SEVEN].sort());
});

test('Class tab: Today by default, the boy is listed with his activities, totals and the mastery rule', async () => {
  // A2 is in the middle of Target Shoot while the teacher looks: it shows under "Right now".
  await startShorashim(a2, 5);
  await a2.evaluate(() => { student().path.pending = 'g_shoot'; });
  await a2.locator('#pathContinue').click();
  await expect(a2.locator('#shootArena')).toBeVisible({ timeout: 30000 });
  await a2.waitForTimeout(2500);

  await teacher.goto(`${SITE}/shorashim/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#cdFilter .cd-seg')).toBeVisible({ timeout: 90000 });
  await expect(teacher.locator('#cdFilter [data-period="today"]')).toHaveClass(/on/);
  await expect(teacher.locator('.cd-table')).toContainText(students[0].name, { timeout: 60000 });
  await expect(teacher.locator('.cd-rule')).toContainText('5 different activities');
  const row = teacher.locator('.cd-row', { hasText: students[0].name });
  await expect(row).toContainText('×');
  await expect(teacher.locator('#teacherStats')).toContainText('Boys who practised');
  await expect(teacher.locator('#teacherStats')).toContainText('Review complete today');
  await expect(teacher.locator('#teacherStats')).not.toContainText('Learned');
  await expect(teacher.locator('.cd-table thead')).not.toContainText('Learned');
  await expect(teacher.locator('#cdNow')).toContainText(students[1].name, { timeout: 60000 });
  await expect(teacher.locator('#cdNow')).toContainText('Target Shoot');
  await shot(teacher, 'teacher-class-today-default');
  const reviewText = await teacher.locator('#teacherStats .tstat', { hasText: 'Review complete today' }).innerText();
  expect(reviewText, 'A1 practised all five learned words today in the activities, so Review complete today is not 0').toMatch(/^Review complete today\s*[1-9]/);
});

test('Class tab: This week and All time follow the filter; test and demo accounts are hidden', async () => {
  await teacher.locator('#cdFilter [data-period="week"]').click();
  await expect(teacher.locator('#cdFilter [data-period="week"]')).toHaveClass(/on/);
  await expect(teacher.locator('.cd-note').first()).toContainText('this week');
  await expect(teacher.locator('#teacherStats')).not.toContainText('Review complete today'); // only meaningful for today
  await shot(teacher, 'teacher-class-this-week');
  await teacher.locator('#cdFilter [data-period="all"]').click();
  await expect(teacher.locator('.cd-table thead')).toContainText('Words mastered');
  await shot(teacher, 'teacher-class-all-time');

  // A boy called Shazak (a test account) never shows in the list or in the totals.
  const idOf = async () => a3.evaluate(() => ({ id: cloudStudentId, root: CLOUD_ROOT, name: cloudStudentName }));
  await startShorashim(a3, 3);
  const me = await idOf();
  await teacher.locator('#cdFilter [data-period="today"]').click();
  await expect(teacher.locator('.cd-table')).toContainText(students[2].name, { timeout: 60000 });
  const before = await teacher.locator('#teacherStats .tstat', { hasText: 'Boys who practised' }).innerText();
  await a3.evaluate(async ({ id, root }) => { cloudStudentName = 'Shazak'; await cloudDb.ref(`${root}/students/${id}/name`).set('Shazak'); }, me);
  await a3.goto('about:blank'); // his page would otherwise save his real name straight back
  try {
    await teacher.reload({ waitUntil: 'domcontentloaded' }); // the teacher's list of boys is read when the page opens
    await expect(teacher.locator('.cd-table')).toContainText(students[0].name, { timeout: 90000 });
    await expect(teacher.locator('.cd-table')).not.toContainText(students[2].name, { timeout: 60000 });
    await expect(teacher.locator('.cd-table')).not.toContainText('Shazak');
    await expect(teacher.locator('.cd-note').first()).toContainText('hidden from this page');
    const after = await teacher.locator('#teacherStats .tstat', { hasText: 'Boys who practised' }).innerText();
    expect(after).not.toEqual(before); // one fewer boy in "of N"
    await shot(teacher, 'teacher-class-test-account-hidden');
  } finally {
    await a3.goto(SITE + '/shorashim/index.html', { waitUntil: 'domcontentloaded' });
    await a3.waitForFunction(() => { try { return !!cloudStudentId && cloudEnabled === true; } catch (_) { return false; } }, null, { timeout: 60000 });
    await a3.evaluate(async ({ id, root, name }) => { await cloudDb.ref(`${root}/students/${id}/name`).set(name); }, me);
    await a3.waitForTimeout(1500);
  }
});
