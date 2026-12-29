import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadCredentials, signInAdult } from './staging-common';

// Issue 1578: the Yiddish teacher page shows which boy knows which word. The real page on staging, with THIS BRANCH'S server code
// running inside the test (staging has no Yiddish server) and only made-up boys and progress in memory.
const require_ = createRequire(path.resolve('package.json'));
const core = './backend/functions/yiddish-service/core.cjs';
const { makeService, defaults } = require_(core);
const words1 = require_('./backend/functions/yiddish-service/words.json') as { id: string; yi: string; en: string }[];
const story2 = require_('./backend/functions/yiddish-service/story2.json');
const SITE = String(process.env.FTT_YCHART_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/.test(SITE)) throw new Error('FTT_YCHART_PREVIEW must be a fun-torah-tools-staging preview address.');
const CLASS = String(process.env.FTT_YCHART_CLASS || '');
const SHOTS = process.env.FTT_YCHART_SHOTS || path.join('staging-results', 'yiddish-chart-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const teacherAccount = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !CLASS || !teacherAccount, 'NOT VERIFIED: needs the staging preview, the run\'s own class and the fictional staging credentials.');
test.use({ viewport: { width: 1366, height: 768 } });
test.setTimeout(4 * 60 * 1000);
let n = 0;
// Nothing may cover or hide the page: the sign-in cover and the loading cover (b3-loading.js) are gone.
const uncovered = (page: Page) => expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).visibility + (document.documentElement.classList.contains('b3-loading') ? ' loading' : '')), { timeout: 45000 }).toBe('visible');
const shot = async (page: Page, name: string) => { await uncovered(page); n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const cell = (page: Page, boy: string, word: string) => page.locator(`#wordChart .wc-cell[data-boy="${boy}"][data-word="${word}"]`);

test('teacher sees who knows which word: filters, boy, word and cell, Back, another class, ET and WT', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept().catch(() => undefined));
  const memory: Record<string, any> = {}, calls: string[] = [];
  let writes = 0, asOwner = false;
  const owner = fs.readFileSync(core, 'utf8').match(/t\.email==='([^']+)'/)![1];
  const service = makeService({ get: async (p: string) => structuredClone(memory[p] ?? null), set: async () => { writes++; }, tx: async () => { writes++; } },
    async () => ({ uid: 'teacher', email: asOwner ? owner : 'teacher@test', email_verified: true }));
  const base = (c: string) => 'yiddishPrivate/classes/b3-2026/' + c;
  const addClass = (c: string, boys: Record<string, string>, open1: number, open2: number) => {
    const config = defaults(); config.unlocked = { [c]: Math.ceil(open1 / 2) }; config.unlockedSteps = { [c]: open1 }; config.sections.forEach((s: any) => { s.verified = true; });
    memory[base(c) + '/config'] = config; memory[base(c) + '/story2/config'] = { version: 0, unlockedSteps: { [c]: open2 } };
    memory['b3Games/workspaces/b3-2026/contentGrants/' + c + '/yiddishWineMerchant'] = true;
    memory['b3Games/workspaces/b3-2026/classes/' + c] = { active: true, toolGrants: { yiddish: true }, members: Object.fromEntries(Object.entries(boys).map(([id, name]) => [id, { name, active: true }])) };
  };
  // 18 boys: b1 learned a lot, b2 a little, b18 nothing; the second class has other boys.
  const boys = Object.fromEntries(Array.from({ length: 18 }, (_, i) => ['b' + (i + 1), 'Test Boy ' + String(i + 1).padStart(2, '0')]));
  addClass(CLASS, boys, 6, 3); addClass('TEST-OTHER', { o1: 'Other Boy' }, 1, 0);
  memory['b3Games/workspaces/b3-2026/teachers/teacher'] = { active: true, classIds: { [CLASS]: true, 'TEST-OTHER': true } };
  const day = Date.UTC(2026, 11, 20, 17);
  for (let i = 1; i <= 17; i++) memory[base(CLASS) + '/students/b' + i] = { lastActive: day, words: Object.fromEntries(words1.slice(0, Math.max(3, 24 - i)).map((w, k) => [w.id, { credits: (i + k) % 4 === 0 ? 1 : 2, rounds: 2, lastSeen: day }])) };
  memory[base(CLASS) + '/students/b2'] = { lastActive: day, words: { [words1[0].id]: { credits: 1, rounds: 3, lastSeen: day } } };
  memory[base(CLASS) + '/story2/students/b2'] = { lastActive: day, words: { [words1[0].id]: { credits: 2, rounds: 2, lastSeen: day }, [story2.sections[0].words[0]]: { credits: 1, rounds: 1, lastSeen: day } } };
  // b3 learned every word of Story 1 and of the open steps of Story 2.
  const all = (ids: string[]) => ({ lastActive: day, words: Object.fromEntries(ids.map(id => [id, { credits: 2, rounds: 2, lastSeen: day }])) });
  const words2: string[] = story2.sections.flatMap((s: any) => s.words);
  memory[base(CLASS) + '/students/b3'] = all(words1.map(w => w.id)); memory[base(CLASS) + '/story2/students/b3'] = all(words2.slice(0, 12));
  // B3 ET and WT share one page.
  const b3 = defaults(); b3.unlocked = { et: 4, wt: 1 }; b3.unlockedSteps = { et: 8, wt: 1 }; memory['yiddishPrivate/config'] = b3;
  memory['posukPractice/allowedStudents'] = { e1: { name: 'ET Boy', classId: 'et' }, w1: { name: 'WT Boy', classId: 'wt' } };
  const before = JSON.stringify(memory);

  await page.exposeFunction('__realYiddish', async (body: any) => { calls.push(body.action); try { return { value: await service(body, 'chart') }; } catch (e: any) { return { error: String(e.message), status: e.code || 500 }; } });
  await page.addInitScript(() => { Object.defineProperty(window, 'YiddishStagingFixture', { set() { /* not used here */ }, get: () => async (action: string, data: any) => { const r = await (window as any).__realYiddish({ action, ...data }); if (r.error) throw Object.assign(new Error(r.error), { status: r.status }); return r.value; } }); });
  await signInAdult(page, teacherAccount!, SITE);
  const open = async (c: string) => { await page.goto(SITE + '/yiddish/teacher.html?class=' + c, { waitUntil: 'domcontentloaded' }); await expect(page.locator('#notice')).toHaveText('Progress loaded.', { timeout: 60000 }); await expect(page.locator('#wordChart .wc-table')).toBeVisible(); await uncovered(page); };

  // The whole class and all 32 words of Story 1 at a glance.
  await open(CLASS);
  await page.locator('#wordChartSection').evaluate(e => e.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior }));
  expect(await page.locator('#wordChart tbody tr').count()).toBe(18); expect(await page.locator('#wordChart .wc-word').count()).toBe(32);
  await expect(cell(page, 'b18', words1[0].id)).toHaveAttribute('aria-label', /Test Boy 18, .* \(money\): Not started/);
  await expect(cell(page, 'b1', words1[31].id)).toHaveAttribute('aria-label', /Not opened yet/);
  await expect(cell(page, 'b2', words1[0].id), 'learned in Story 2').toHaveAttribute('aria-label', /: Learned/);
  await shot(page, 'story1-whole-class');
  const box = page.locator('#wordChart .wc-scroll');
  expect(await box.evaluate(e => e.scrollWidth - e.clientWidth), 'Story 1 fits without sliding sideways at 1366').toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'the page itself never slides sideways').toBeLessThanOrEqual(0);

  // Both stories: the names and the words stay in place while it slides.
  await page.locator('#wcStory').selectOption('all'); expect(await page.locator('#wordChart .wc-word').count()).toBe(64);
  await box.evaluate(e => { e.scrollLeft = 500; e.scrollTop = 200; }); await page.waitForTimeout(200);
  const pos = await page.evaluate(() => { const r = (q: string) => document.querySelector(q)!.getBoundingClientRect(), b = r('#wordChart .wc-scroll'); return { name: r('#wordChart tbody tr:last-child .wc-name').left - b.left, head: r('#wordChart .wc-word').top - b.top }; });
  expect(Math.abs(pos.name)).toBeLessThan(4); expect(pos.head).toBeGreaterThanOrEqual(0); expect(pos.head).toBeLessThan(60);
  await shot(page, 'both-stories-names-stay');

  // A cell, a boy and a word; Back returns to the same filters, place and button.
  const at = await box.evaluate(e => [e.scrollLeft, e.scrollTop]);
  const target = await page.evaluate(() => { const b = document.querySelector('#wordChart .wc-scroll')!.getBoundingClientRect(), e = document.elementFromPoint(b.left + b.width * .6, b.top + b.height * .7)!.closest<HTMLElement>('.wc-cell')!; return [e.dataset.boy!, e.dataset.word!]; });
  // "Does not jump" is what the teacher sees: where the chart sits on his screen. The scroll number alone also changes when something above the
  // chart (the top bar) changes height and the browser keeps the chart in place, so it is only logged, with the heights above the chart.
  const place = () => page.evaluate(() => { const r = (q: string) => document.querySelector(q)?.getBoundingClientRect(); return { chart: Math.round(r('#wordChartSection')!.top), scrollY: Math.round(scrollY), above: [...document.body.children].slice(0, 12).map(e => e.tagName + (e.id ? '#' + e.id : '') + ':' + Math.round(e.getBoundingClientRect().height)).join(' '), main: Math.round(r('main')!.top + scrollY), notice: Math.round(r('#notice')!.height), section: Math.round(r('#wordChartSection')!.top + scrollY) }; });
  const top = await place(); console.log('PLACE before', JSON.stringify(top));
  await cell(page, target[0], target[1]).click(); await expect(page.locator('#wordChart h3')).toContainText(boys[target[0]]);
  const opened = await place(); console.log('PLACE opened', JSON.stringify(opened)); expect(Math.abs(opened.chart - top.chart), 'the page does not jump').toBeLessThanOrEqual(1);
  await page.locator('.wc-back').click(); const back = await place(); console.log('PLACE back', JSON.stringify(back)); expect(Math.abs(back.chart - top.chart), 'Back returns to the same place on the screen').toBeLessThanOrEqual(1);
  expect(await box.evaluate(e => [e.scrollLeft, e.scrollTop])).toEqual(at); await expect(page.locator('#wcStory')).toHaveValue('all');
  expect(await page.evaluate(() => { const a = document.activeElement as HTMLElement; return [a.dataset.boy, a.dataset.word]; })).toEqual(target);
  await page.locator('#wcStory').selectOption('1');
  await cell(page, 'b2', words1[0].id).click();
  await expect(page.locator('#wordChart')).toContainText('Practiced in Story 1: right on the first try 1 of the 2 times needed · 3 finished rounds'); await expect(page.locator('#wordChart')).toContainText('Practiced in Story 2: right on the first try 2 of the 2');
  await shot(page, 'one-boy-one-word'); await page.locator('.wc-back').click();
  await page.locator(`#wordChart .wc-word button[data-word="${words1[0].id}"]`).click(); await expect(page.locator('#wordChart h3')).toContainText('money'); await expect(page.locator('#wordChart')).toContainText('of 18 boys learned it'); await shot(page, 'one-word-who-knows-it'); await page.locator('.wc-back').click();
  await page.locator('#wordChart .wc-name button[data-boy="b1"]').click(); await expect(page.locator('#wordChart h3')).toHaveText('Test Boy 01'); await expect(page.locator('#wordChart')).toContainText('Story 2'); await shot(page, 'one-boy-all-his-words'); await page.locator('.wc-back').click();

  // Story 2 against the server's own answer: a boy the server lets into a step is "not started" there, any other step is "not opened yet".
  // The same server code is asked on a copy of the records, signed in as each boy: none, part and all of Story 1 done.
  const lets = async (id: string) => {
    const copy = structuredClone(memory), get = async (p: string) => structuredClone(copy[p] ?? null);
    copy['b3Games/students/' + id + '/profile'] = { name: boys[id], passcode: '1234', active: true }; copy['b3Games/students/' + id + '/memberships'] = { a: { workspaceId: 'b3-2026', classId: CLASS, active: true } };
    const server = makeService({ get, set: async (p: string, v: any) => { copy[p] = v; }, tx: async (p: string, f: (v: any) => any) => { const v = f(await get(p)); if (v !== undefined) copy[p] = v; } }, async () => null);
    const { token } = await server({ action: 'login', studentId: id, classId: CLASS, pin: '1234' }), open: boolean[] = [];
    for (let s = 0; s < 8; s++) open.push(await server({ action: 'start', token, story: 2, group: Math.floor(s / 2), part: s % 2 }).then(() => true, () => false));
    return open;
  };
  await page.locator('#wcStory').selectOption('2');
  for (const id of ['b18', 'b1', 'b3']) {
    const open = await lets(id); expect(open.slice(3), id + ': closed steps').toEqual([false, false, false, false, false]);
    for (let s = 0; s < 8; s++) for (const w of words2.slice(s * 4, s * 4 + 4)) await expect(cell(page, id, w), id + ' step ' + (s + 1)).toHaveAttribute('aria-label', id === 'b3' && s < 3 ? /: Learned$/ : open[s] ? /: Not started$/ : /: Not opened yet$/);
  }
  await expect(page.locator('#wordChart tbody tr').filter({ has: page.locator('[data-boy="b3"]') }).locator('.wc-sum')).toHaveText('12/12');
  await page.locator('#wordChartSection').evaluate(e => e.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior })); await shot(page, 'story2-open-and-closed-steps');
  await page.locator('#wcStory').selectOption('1');

  // Filters, kept after Refresh progress.
  await page.locator('#wcStep').selectOption('1'); expect(await page.locator('#wordChart .wc-word').count()).toBe(4);
  await page.locator('#wcShow').selectOption('practicing'); await shot(page, 'filter-step1-practicing');
  await page.locator('#reload').click(); await expect(page.locator('#notice')).toHaveText('Progress loaded.'); await expect(page.locator('#wcShow')).toHaveValue('practicing'); await expect(page.locator('#wcStep')).toHaveValue('1');
  await page.locator('#wcShow').selectOption('all'); await page.locator('#wcStep').selectOption('all'); await page.locator('#wcSearch').fill('money'); expect(await page.locator('#wordChart .wc-word').count()).toBe(1);

  // Smaller screens: still no sliding of the page itself.
  await page.locator('#wcSearch').fill('');
  for (const [w, h] of [[1280, 720], [1024, 768]]) { await page.setViewportSize({ width: w, height: h }); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), w + ' wide').toBeLessThanOrEqual(0); }
  await page.locator('#wordChartSection').evaluate(e => e.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior }));
  await shot(page, 'small-screen-1024'); await page.setViewportSize({ width: 1366, height: 768 });

  // Another class shows only its own boys. B3: ET and WT, each with its own open steps.
  await open('TEST-OTHER'); expect(await page.locator('#wordChart tbody .wc-name').allTextContents()).toEqual(['Other Boy']); await expect(page.locator('body')).not.toContainText('Test Boy 01');
  asOwner = true; await open('et');
  expect(await page.locator('#wordChart tbody .wc-name').allTextContents()).toEqual(['ET Boy', 'WT Boy']);
  await expect(cell(page, 'e1', words1[31].id)).toHaveAttribute('aria-label', /Not started/); await expect(cell(page, 'w1', words1[31].id)).toHaveAttribute('aria-label', /Not opened yet/);
  await page.locator('#track').selectOption('wt'); expect(await page.locator('#wordChart tbody .wc-name').allTextContents()).toEqual(['WT Boy']);

  // Looking changed nothing: only the page's own loading was asked, and nothing was written.
  expect([...new Set(calls)]).toEqual(['teacherLoad']); expect(writes).toBe(0); expect(JSON.stringify(memory)).toBe(before); expect(errors).toEqual([]);
});
