import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Quiz Center teacher page, 2026-12-14, on a staging PREVIEW channel with a teacher in a temporary class:
//   1. one row per quiz, big and easy to read (owner, 2026-12-22): at least 6 whole quizzes show at 1366x768, the rest scroll in the list
//   2. subject tags with an icon, and the subject filter next to the search
//   3. Given quizzes: "x of y boys finished", the class average and a Results button
//   4. Rename from the ⋯ menu and from the ✎ Rename next to an "Any subject – <date>" name; change the subject from the ⋯ menu
// Run it through GitHub Actions ("Staging browser tests"):
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="quiz-center-compact-rows.spec.ts"
// The run gives FTT_QCC_PREVIEW, FTT_QCC_CLASS and FTT_QCC_SHOTS. Everything the spec writes lives under that class and is removed.
const SITE = String(process.env.FTT_QCC_PREVIEW || '').replace(/\/$/, '');
const CLASS = String(process.env.FTT_QCC_CLASS || '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_QCC_PREVIEW must be a fun-torah-tools-staging address.');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('FTT_QCC_CLASS must be a temporary TEST-… class, never the shared fixtures.');
const SHOTS = process.env.FTT_QCC_SHOTS || path.join('staging-results', 'quiz-center-compact-rows');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.describe.configure({ mode: 'serial' });
test.setTimeout(4 * 60 * 1000);
test.use({ actionTimeout: 20000 });
test.skip(!SITE || !CLASS || !teacherAccount, 'NOT VERIFIED: set FTT_QCC_PREVIEW, FTT_QCC_CLASS and the fictional staging credentials to run this');

const QROOT = 'b3Quiz/classes/' + CLASS;
const DAY = 86400000;
const questions = (k: number) => Array.from({ length: k }, (_, i) => ({ q: 'Question ' + (i + 1) + '?', choices: ['Right', 'Wrong A', 'Wrong B'], correctIndex: 0, skillType: 'general' }));
// 12 quizzes: every subject, two made-up names, one long name. Newest first by updatedAt.
const QUIZZES: Record<string, { title: string; skillType: string; subject?: string; k: number }> = {
  qcc01: { title: 'Vayeira 18:1-8 Comprehension', skillType: 'comprehension', k: 10 },
  qcc02: { title: 'Any subject – Dec 11', skillType: 'general', k: 8 },
  qcc03: { title: 'Shorashim set 4', skillType: 'shorashim', k: 12 },
  qcc04: { title: 'Mishnayos Brachos perek 1', skillType: 'general', subject: 'mishnayos', k: 6 },
  qcc05: { title: 'Hilchos Shabbos - Muktzah', skillType: 'general', subject: 'halacha', k: 9 },
  qcc06: { title: 'Yiddish words week 3', skillType: 'general', subject: 'yiddish', k: 15 },
  qcc07: { title: 'Lech Lecha 12:1-9 Translation', skillType: 'translation', k: 10 },
  qcc08: { title: 'Any subject – Dec 9', skillType: 'general', k: 5 },
  qcc09: { title: 'Parshas Vayeshev review with a very long name that has to shrink to fit on one line', skillType: 'mixed', k: 20 },
  qcc10: { title: 'Shorashim set 3', skillType: 'shorashim', k: 12 },
  qcc11: { title: 'Brachos quiz', skillType: 'general', subject: 'halacha', k: 7 },
  qcc12: { title: 'Vayishlach 32:4-13', skillType: 'comprehension', k: 10 },
};

let teacher: Page;
const row = (id: string) => teacher.locator(`#quizList .quiz-item[data-quiz-id="${id}"]`);
async function fitsAndNoOverlap(page: Page, where: string) {
  const r = await page.evaluate(() => {
    const els = [...document.querySelectorAll('#mainContent button, #mainContent a, #mainContent input:not([type=checkbox]), #mainContent select, #mainContent .qrow-subj, #mainContent .quiz-item-title, #mainContent .chip, #mainContent .qrow-finished, #mainContent .qrow-avg, header button, header a, header summary')]
      .filter(e => (e as HTMLElement).offsetParent && !(e as HTMLElement).closest('[data-overlap-ok], .hidden, .modal-overlay, details:not([open]) > :not(summary)'))
      .map(e => {
        const r = e.getBoundingClientRect(); let l = r.left, t = r.top, rt = r.right, bt = r.bottom;
        for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
          const cs = getComputedStyle(p);
          if (/(auto|scroll|hidden)/.test(cs.overflowY + cs.overflowX)) { const q = p.getBoundingClientRect(); l = Math.max(l, q.left); t = Math.max(t, q.top); rt = Math.min(rt, q.right); bt = Math.min(bt, q.bottom); }
        }
        return { t: (e.textContent || (e as HTMLInputElement).placeholder || e.id).trim().slice(0, 30), b: new DOMRect(l, t, Math.max(0, rt - l), Math.max(0, bt - t)) };
      })
      .filter(x => x.b.width > 2 && x.b.height > 2);
    const hits: string[] = [];
    for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
      const a = els[i].b, c = els[j].b;
      if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) {
        const inside = (x: DOMRect, y: DOMRect) => x.left >= y.left - 1 && x.right <= y.right + 1 && x.top >= y.top - 1 && x.bottom <= y.bottom + 1;
        if (!inside(a, c) && !inside(c, a)) hits.push(els[i].t + ' / ' + els[j].t);
      }
    }
    return { hits, pageH: document.documentElement.scrollHeight, pageW: document.documentElement.scrollWidth, h: innerHeight, w: innerWidth };
  });
  console.log('FIT', where, JSON.stringify({ pageH: r.pageH, h: r.h, pageW: r.pageW, w: r.w, hits: r.hits }));
  expect(r.hits, 'nothing overlaps: ' + where).toEqual([]);
  expect(r.pageW, 'no sideways page scrolling: ' + where).toBeLessThanOrEqual(r.w + 1);
  expect(r.pageH, 'no page scrolling: ' + where).toBeLessThanOrEqual(r.h + 1);
}
// every row keeps all its controls inside the row (nothing pushed off the end or cut off), on the tab that is open
async function rowsKeepControlsInside(page: Page, where: string) {
  const bad = await page.evaluate(() => [...document.querySelectorAll('#quizList .quiz-item.qrow')].flatMap(r => {
    const rb = r.getBoundingClientRect(), out: string[] = [];
    if (r.scrollWidth > r.clientWidth + 1) out.push((r.textContent || '').slice(0, 30) + ': row overflows');
    r.querySelectorAll('button, summary, .qrow-avg, .qrow-finished').forEach(b => { if (b.closest('.qrow-menu')) return; // the ⋯ menu's own items open outside the row on purpose
      const x = b.getBoundingClientRect(); if (x.width && (x.left < rb.left - 1 || x.right > rb.right + 1)) out.push((r.textContent || '').slice(0, 30) + ': ' + (b.textContent || '').trim().slice(0, 20) + ' is outside its row'); });
    return out;
  }));
  expect(bad, 'controls stay inside their rows: ' + where).toEqual([]);
}
const dbGet = (p: string) => teacher.evaluate(async (path) => (await (window as any).firebase.database().ref(path).once('value')).val(), p);

test.beforeAll(async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttConnectionSign,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  teacher = await ctx.newPage();
  teacher.on('dialog', d => d.accept().catch(() => undefined));
  teacher.on('pageerror', e => console.log('PAGE-JS-ERROR', String(e).slice(0, 300)));
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(`${SITE}/weekly-quiz/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings, #panelLive').first()).toBeAttached({ timeout: 60000 });
  await teacher.waitForFunction('typeof WQ_CLASS !== "undefined" && !!WQ_CLASS', null, { timeout: 30000 });
  // boys of the class (real roster when it is there, otherwise three made-up ids just for this quiz record)
  let boys: string[] = await teacher.evaluate('rosterRowsForLaunch({ classId: WQ_CLASS }).map(x => x.id)') as string[];
  if (boys.length < 3) boys = ['qcc-boy-1', 'qcc-boy-2', 'qcc-boy-3'];
  const now = Date.now();
  const quizzes = Object.fromEntries(Object.entries(QUIZZES).map(([id, q], i) => [id, { title: q.title, skillType: q.skillType, ...(q.subject ? { subject: q.subject } : {}), sourceLabel: '', questions: questions(q.k), archived: false, createdAt: now - (i + 1) * DAY, updatedAt: now - i * 60000 }]));
  // one quiz already given and ended: 2 boys finished, 8/10 and 9/10 -> average 85%
  const launch = { quizId: 'qcc01', quizSnapshot: { title: QUIZZES.qcc01.title, skillType: 'comprehension', questions: questions(10) }, classId: await teacher.evaluate('WQ_CLASS'), targetStudents: null,
    expectedStudents: Object.fromEntries(boys.map(b => [b, true])), createdAt: now - DAY, started: false, endedAt: now - DAY + 3600000, deliveryType: 'link', mode: 'paced' };
  const answers = (right: number) => Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i, { answerIndex: i < right ? 0 : 1, correct: i < right, points: i < right ? 1 : 0, at: now - DAY }]));
  await teacher.evaluate(async ({ root, quizzes, launch, b0, b1, a8, a9 }) => {
    const db = (window as any).firebase.database();
    await db.ref(root + '/quizzes').update(quizzes);
    await db.ref(root + '/launches/qccL1').set(launch);
    await db.ref(root + '/responses/qccL1').set({ [b0]: a8, [b1]: a9 });
    await db.ref(root + '/completions/qccL1').set({ [b0]: { at: Date.now() }, [b1]: { at: Date.now() } });
  }, { root: QROOT, quizzes, launch, b0: boys[0], b1: boys[1], a8: answers(8), a9: answers(9) });
  expect(await dbGet(QROOT + '/quizzes/qcc12/title'), 'the test quizzes were written').toBe(QUIZZES.qcc12.title);
  expect(await dbGet(QROOT + '/launches/qccL1/quizId'), 'the given quiz was written').toBe('qcc01');
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#giveSettings')).toBeAttached({ timeout: 60000 });
  await teacher.waitForFunction(`!!(quizzes && quizzes.qcc12 && quizzes.qcc01)`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');showSetupStep('library');document.getElementById('quizSubjectFilter').value='';setQuizTab('current')`);
});
test.afterAll(async () => {
  try { await teacher.evaluate(async ({ root }) => { const db = (window as any).firebase.database(); for (const c of ['launches', 'responses', 'completions', 'quizzes', 'audit', 'settings']) await db.ref(root + '/' + c).remove().catch(() => {}); }, { root: QROOT }); } catch { /* page already closed */ }
  await teacher?.context().close().catch(() => undefined);
});

test('1. one row per quiz, tall and easy to read, at least 6 on screen at 1366x768, each with its subject tag', async () => {
  for (const id of Object.keys(QUIZZES)) await expect(row(id)).toBeVisible();
  const m = await teacher.evaluate(() => {
    const list = document.getElementById('quizList')!, box = list.getBoundingClientRect();
    const rows = [...list.querySelectorAll('.quiz-item.qrow')].map(r => r.getBoundingClientRect());
    return { fullyShown: rows.filter(r => r.top >= box.top - 1 && r.bottom <= box.bottom + 1).length, listScroll: list.scrollHeight - list.clientHeight, maxRowH: Math.max(...rows.map(r => r.height)), allInside: rows.every(r => r.top >= box.top - 1 && r.bottom <= box.bottom + 1), count: rows.length };
  });
  console.log('ROWS', JSON.stringify(m));
  expect(m.count).toBeGreaterThanOrEqual(12);
  expect(m.maxRowH, 'each quiz is still one line').toBeLessThanOrEqual(64);
  expect(m.fullyShown, 'at least 6 whole quizzes show').toBeGreaterThanOrEqual(6);
  // subject tags: picked subject wins, otherwise it comes from the Topic
  await expect(row('qcc04').locator('.qrow-subj')).toHaveText(/📘\s*Mishnayos/);
  await expect(row('qcc05').locator('.qrow-subj')).toHaveText(/⚖️\s*Halacha/);
  await expect(row('qcc06').locator('.qrow-subj')).toHaveText(/🗣️\s*Yiddish/);
  await expect(row('qcc03').locator('.qrow-subj')).toHaveText(/🌱\s*Shorashim/);
  await expect(row('qcc01').locator('.qrow-subj')).toHaveText(/📜\s*Chumash/);
  await expect(row('qcc02').locator('.qrow-subj')).toHaveText(/✏️\s*Other/);
  // the long name shrinks with … instead of making the row taller
  // (the list is full width since the 2026-12-14 layout, so the name may now fit; it must stay on one line and end in … when it does not)
  const t = await row('qcc09').locator('.quiz-item-title').evaluate(e => { const c = getComputedStyle(e); return { ws: c.whiteSpace, to: c.textOverflow, h: e.getBoundingClientRect().height }; });
  expect(t.ws, 'the long name stays on one line').toBe('nowrap'); expect(t.to, 'a name that does not fit ends in …').toBe('ellipsis'); expect(t.h).toBeLessThan(32);
  await fitsAndNoOverlap(teacher, 'current 1366x768');
  await rowsKeepControlsInside(teacher, 'current 1366x768');
  await shot(teacher, 'my-quizzes-1366x768');
});

test('2. the subject filter next to the search shows only that subject (on Ready to Give and Assigned)', async () => {
  const f = teacher.locator('#quizSubjectFilter');
  const search = teacher.locator('#quizSearch');
  const [fb, sb] = await Promise.all([f.boundingBox(), search.boundingBox()]);
  expect(Math.abs(fb!.y + fb!.height / 2 - (sb!.y + sb!.height / 2)), 'the filter sits next to the search').toBeLessThan(6);
  await f.selectOption('halacha');
  await expect(teacher.locator('#quizList .quiz-item.qrow')).toHaveCount(2);
  for (const id of ['qcc05', 'qcc11']) await expect(row(id)).toBeVisible();
  await shot(teacher, 'subject-filter-halacha');
  await f.selectOption('mishnayos');
  await expect(teacher.locator('#quizList .quiz-item.qrow')).toHaveCount(1);
  await teacher.evaluate(`setQuizTab('given')`);
  await expect(teacher.locator('#quizList .qrow.given')).toHaveCount(0);
  await f.selectOption('chumash');
  await expect(teacher.locator('#quizList .qrow.given[data-launch-id="qccL1"]')).toBeVisible();
  await f.selectOption('');
  await teacher.evaluate(`setQuizTab('current')`);
  await expect(teacher.locator('#quizList .quiz-item.qrow[data-quiz-id^="qcc"]')).toHaveCount(12);
});

test('3. the ⋯ menu: change a quiz\'s subject (saved), and every old button is still there', async () => {
  const r = row('qcc12');
  await r.locator('.qrow-more > summary').click();
  const menu = r.locator('.qrow-menu');
  await expect(menu).toBeVisible();
  for (const name of ['✎ Rename…', 'Archive', 'Add to school library']) await expect(menu.getByRole('button', { name })).toBeVisible();
  const mb = await menu.boundingBox();
  expect(mb!.y + mb!.height, 'the menu is fully on screen').toBeLessThanOrEqual(768);
  await shot(teacher, 'row-menu-open');
  await menu.getByRole('button', { name: /Yiddish/ }).click();
  await expect(r.locator('.qrow-subj')).toHaveText(/Yiddish/);
  await expect.poll(() => dbGet(QROOT + '/quizzes/qcc12/subject')).toBe('yiddish');
  expect(await dbGet(QROOT + '/quizzes/qcc12/skillType'), 'the Topic is not changed').toBe('comprehension');
  // a click outside closes the menu
  await r.locator('.qrow-more > summary').click(); await expect(menu).toBeVisible();
  await teacher.locator('#homeQuizzesTitle').click(); await expect(menu).toBeHidden();
});

test('4. rename: ✎ Rename next to "Any subject – Dec 11", and Rename… in the ⋯ menu; saved and kept after reload', async () => {
  const r = row('qcc02');
  await expect(r.locator('.qrow-autoname')).toBeVisible();
  await expect(row('qcc01').locator('.qrow-autoname')).toHaveCount(0);
  await r.locator('.qrow-autoname').click();
  const box = r.locator('input.qrow-rename');
  await expect(box).toBeFocused();
  await shot(teacher, 'rename-box-open');
  await box.fill('Gemara Brachos 2a');
  await box.press('Enter');
  await expect(r.locator('.quiz-item-title')).toHaveText('Gemara Brachos 2a');
  await expect(r.locator('.qrow-autoname')).toHaveCount(0);
  await expect.poll(() => dbGet(QROOT + '/quizzes/qcc02/title')).toBe('Gemara Brachos 2a');
  // Escape leaves the name as it was
  const r8 = row('qcc08');
  await r8.locator('.qrow-more > summary').click();
  await r8.getByRole('button', { name: '✎ Rename…' }).click();
  await r8.locator('input.qrow-rename').fill('Should not be saved');
  await r8.locator('input.qrow-rename').press('Escape');
  await expect(r8.locator('.quiz-item-title')).toHaveText('Any subject – Dec 9');
  // from the menu, then Enter
  await r8.locator('.qrow-more > summary').click();
  await r8.getByRole('button', { name: '✎ Rename…' }).click();
  await r8.locator('input.qrow-rename').fill('Halacha: Brachos on fruit');
  await r8.locator('input.qrow-rename').press('Enter');
  await expect.poll(() => dbGet(QROOT + '/quizzes/qcc08/title')).toBe('Halacha: Brachos on fruit');
  await teacher.reload({ waitUntil: 'domcontentloaded' });
  await teacher.waitForFunction(`!!(quizzes && quizzes.qcc02)`, null, { timeout: 30000 });
  await teacher.evaluate(`showTab('setup');showSetupStep('library');setQuizTab('current')`);
  await expect(row('qcc02').locator('.quiz-item-title')).toHaveText('Gemara Brachos 2a');
  await expect(row('qcc08').locator('.quiz-item-title')).toHaveText('Halacha: Brachos on fruit');
  await expect(row('qcc12').locator('.qrow-subj')).toHaveText(/Yiddish/);
  await shot(teacher, 'after-rename-and-subject-reload');
});

test('5. Assigned: "x of y boys finished", the class average and a Results button that opens the results', async () => {
  await teacher.evaluate(`setQuizTab('given')`);
  const g = teacher.locator('#quizList .qrow.given[data-launch-id="qccL1"]');
  await expect(g).toBeVisible({ timeout: 30000 });
  await expect(g.locator('.qrow-finished')).toHaveText(/^2 of \d+ boys finished$/, { timeout: 30000 });
  await expect(g.locator('.qrow-avg')).toHaveText('Avg 85%');
  await expect(g.getByRole('button', { name: /^Results/ })).toBeVisible();
  expect((await g.boundingBox())!.height, 'the given row is one line').toBeLessThanOrEqual(64);
  await fitsAndNoOverlap(teacher, 'given 1366x768');
  await rowsKeepControlsInside(teacher, 'given 1366x768 (long class name)');
  await teacher.waitForTimeout(500);
  await shot(teacher, 'given-finished-average-results');
  await g.getByRole('button', { name: /^Results/ }).click();
  await expect(teacher.locator('#panelResults')).toBeVisible();
  await expect(teacher.locator('#resultsQuizTitle')).toHaveText(QUIZZES.qcc01.title);
  await shot(teacher, 'results-opened-from-given');
});

test('6. no page scrolling and nothing overlapping at laptop, small laptop and Chromebook sizes', async () => {
  await teacher.evaluate(`showTab('setup');showSetupStep('library');setQuizTab('current')`);
  for (const [w, h] of [[1366, 768], [1280, 720], [1366, 657]]) {
    await teacher.setViewportSize({ width: w, height: h }); await teacher.waitForTimeout(400);
    await teacher.evaluate(`setQuizTab('current')`); await fitsAndNoOverlap(teacher, 'current ' + w + 'x' + h); await rowsKeepControlsInside(teacher, 'current ' + w + 'x' + h);
    await teacher.evaluate(`setQuizTab('given')`); await fitsAndNoOverlap(teacher, 'given ' + w + 'x' + h); await rowsKeepControlsInside(teacher, 'given ' + w + 'x' + h);
    await teacher.waitForTimeout(500);
    await shot(teacher, 'given-' + w + 'x' + h);
  }
  await teacher.setViewportSize({ width: 1366, height: 768 });
});

// Owner, 2026-12-22: the page was too small. Big and easy to read on a normal laptop (1366x768) and on 1920x1080, on Home, Assigned,
// Quiz control and Reports: every word at least 16px, tall rows, big buttons, and the full width of the window used.
async function smallText(page: Page) {
  return page.evaluate(() => {
    const out = new Set<string>();
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const t = (walk.currentNode.textContent || '').trim(), e = walk.currentNode.parentElement;
      if (!t || !e || !e.closest('#mainContent, header .header-inner') || !e.offsetParent || e.closest('[aria-hidden="true"], .sr-only, .wq-sr, option, script, style, details:not([open]) > :not(summary)')) continue;
      const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
      const px = parseFloat(getComputedStyle(e).fontSize);
      if (px < 16) out.add(px + 'px ' + e.tagName.toLowerCase() + '.' + String(e.className).slice(0, 30) + ': ' + t.slice(0, 40));
    }
    document.querySelectorAll('#mainContent input, #mainContent select').forEach(e => { if ((e as HTMLElement).offsetParent && parseFloat(getComputedStyle(e).fontSize) < 16) out.add('control ' + e.id); });
    return [...out];
  });
}
test('7. big and easy to read, full width, on Home, Assigned, Quiz control, Results and Student Progress', async () => {
  // a quiz that is still out, so Quiz control has a real grid: the same boys and answers as the ended one
  await teacher.evaluate(async (root) => {
    const db = (window as any).firebase.database();
    const l = (await db.ref(root + '/launches/qccL1').once('value')).val(); delete l.endedAt; l.createdAt = Date.now(); l.started = true;
    for (let i = Object.keys(l.expectedStudents).length; i < 11; i++) l.expectedStudents['qcc-boy-more-' + i] = true;   // a class of 11
    const a = (await db.ref(root + '/responses/qccL1').once('value')).val();
    await db.ref(root + '/launches/qccL2').set(l); await db.ref(root + '/responses/qccL2').set(a);
  }, QROOT);
  await teacher.waitForFunction(`!!(allLaunches && allLaunches.qccL2)`, null, { timeout: 30000 });
  const screens: [string, string][] = [
    ['home', `showTab('setup');showSetupStep('library');setQuizTab('current')`],
    ['assigned', `showTab('setup');showSetupStep('library');setQuizTab('given')`],
    ['quiz-control', `showTab('live');selectRunning('qccL2')`],
    ['results', `showTab('results');openResultsLaunch('qccL1')`],
    ['progress', `showTab('progress')`],
    ['give', `showTab('setup');giveQuizToClass('qcc01')`],
  ];
  const problems: string[] = [];
  for (const [w, h] of [[1366, 768], [1920, 1080]]) {
    await teacher.setViewportSize({ width: w, height: h });
    for (const [name, js] of screens) {
      await teacher.evaluate(js); await teacher.waitForTimeout(1200);
      await shot(teacher, 'big-' + name + '-' + w + 'x' + h);
      const where = name + ' ' + w + 'x' + h;
      for (const s of await smallText(teacher)) problems.push(where + ': ' + s);
      const m = await teacher.evaluate(() => {
        const box = document.querySelector('.panel.active')!.getBoundingClientRect();
        const rows = [...document.querySelectorAll('#quizList .quiz-item.qrow')].filter(r => (r as HTMLElement).offsetParent);
        const btns = [...document.querySelectorAll('#quizList .quiz-item-actions button')].filter(b => (b as HTMLElement).offsetParent);
        return { side: innerWidth - box.width, over: document.documentElement.scrollWidth - innerWidth, row: rows.length ? Math.min(...rows.map(r => r.getBoundingClientRect().height)) : 99, btn: btns.length ? Math.min(...btns.map(b => b.getBoundingClientRect().height)) : 99 };
      });
      if (m.side > 60) problems.push(where + ': ' + Math.round(m.side) + 'px of the width is empty');
      if (m.over > 1) problems.push(where + ': the page scrolls sideways');
      if (m.row < 48) problems.push(where + ': a quiz row is only ' + m.row + 'px tall');
      if (m.btn < 36) problems.push(where + ': a row button is only ' + m.btn + 'px tall');
      if (name === 'quiz-control') {
        // without the staging-only notice bar, so the height is the one teachers get on the real site
        await teacher.addStyleTag({ content: '.b3-staging-notice{display:none!important}' });
        await teacher.evaluate(() => window.dispatchEvent(new Event('resize'))); await teacher.waitForTimeout(600);
        const seen = await teacher.evaluate(() => {
          const box = document.querySelector('.wq-responses .grid-wrap')!.getBoundingClientRect(), foot = document.querySelector('#liveGrid tfoot td')!.getBoundingClientRect();
          const rows = [...document.querySelectorAll('#liveGrid tbody tr')].map(r => r.getBoundingClientRect());
          return { rows: rows.length, seen: rows.filter(r => r.bottom <= Math.min(box.bottom, foot.top) + 2).length };
        });
        console.log('LIVE ROWS', where, JSON.stringify(seen));
        await shot(teacher, 'live-class-of-11-' + w + 'x' + h);
        if (seen.seen < Math.min(11, seen.rows)) problems.push(where + ': only ' + seen.seen + ' of ' + seen.rows + ' boys show without scrolling');
      }
      if (name === 'results' || name === 'progress') {
        const cut = await teacher.evaluate(() => { return Math.max(...[...document.querySelectorAll('.panel.active .grid-wrap')].map(b => b.scrollWidth - b.clientWidth)); });
        if (cut > 2) problems.push(where + ': a table is cut off by ' + cut + 'px');
      }
      if (name === 'home' || name === 'assigned') { await fitsAndNoOverlap(teacher, where); await rowsKeepControlsInside(teacher, where); }
    }
  }
  await teacher.setViewportSize({ width: 1366, height: 768 });
  expect(problems, 'everything is big and uses the whole width').toEqual([]);
});
