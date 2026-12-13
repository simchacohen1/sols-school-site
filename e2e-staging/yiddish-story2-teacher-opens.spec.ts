import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInStudent, expectStagingIsolation } from './staging-common';

// Yiddish Story 2 (Living Dream), option A: the teacher opens each step when ready; the other steps stay closed.
// On staging the Yiddish server is stood in for by the page itself (yiddish/api.js): ?stagingStory1Done=1 plays a boy
// who finished Story 1, and ?stagingStory2Open=N plays a teacher who opened the first N Story 2 steps (default 0).
// The teacher's real "Story 2 steps open" picker and the server check are covered by tests/yiddish-story2-browser.test.cjs.
// Run on GitHub Actions: gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="yiddish-story2-teacher-opens.spec.ts"
// The branch's own preview (set by the Actions run); the main staging address still has the old Yiddish page.
const SITE = String(process.env.FTT_YS2_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/.test(SITE)) throw new Error('FTT_YS2_PREVIEW must be a fun-torah-tools-staging preview address.');
const credentials = loadCredentials();
const RUN_CLASS = String(process.env.FTT_YS2_CLASS || '');
const SHOTS = process.env.FTT_YS2_SHOTS || path.join('staging-results', 'yiddish-story2-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const student = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && /A1$/.test(s.name)) || credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
test.skip(!student || !SITE, 'NOT VERIFIED: needs FTT_YS2_PREVIEW and the fictional staging credentials.');
test.use({ viewport: { width: 1366, height: 768 } });
test.setTimeout(240000);

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const seen: string[] = [];
const pageScrolls = (page: Page) => page.evaluate(() => document.scrollingElement!.scrollHeight - window.innerHeight);

async function openLibrary(page: Page, query: string) {
  await page.goto(SITE + '/yiddish/index.html' + query, { waitUntil: 'domcontentloaded' });
  await expectStagingIsolation(page);
  await page.waitForFunction(() => !document.getElementById('lesson')?.hidden && document.querySelector('#storyPath .story-chip'), null, { timeout: 60000 }).catch(async e => {
    const state = await page.evaluate(() => ({ path: document.getElementById('storyPath')?.outerHTML.slice(0, 300), lessonHidden: document.getElementById('lesson')?.hidden, bodyClass: document.body.className, width: innerWidth }));
    throw new Error('Library did not draw the story path: ' + JSON.stringify(state) + ' errors: ' + JSON.stringify(seen.slice(-8)));
  });
  await page.waitForTimeout(800);
}

test('Story 2 steps stay closed until the teacher opens them, on one 1366x768 screen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => { errors.push(e.message); seen.push('pageerror: ' + e.message); });
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') seen.push(m.type() + ': ' + m.text().slice(0, 200)); });
  if (RUN_CLASS) {
    // Sign in to the run's own temporary class (named "Temp Test <id>"), where the tools are open; TEST-ALEF keeps games closed.
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
    await page.locator('#studentNameInput').fill(student!.name);
    await page.locator('#classPinInput').fill(student!.passcode);
    await page.locator('#studentSignInBtn').click();
    const pick = page.getByRole('button', { name: 'Temp Test ' + RUN_CLASS.slice(5), exact: true });
    await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible().catch(() => false)) await pick.click();
    await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  } else {
    await signInStudent(page, student!, SITE);
  }

  // 1. Before Story 1 is finished: Story 2 is locked.
  await openLibrary(page, '');
  const chips0 = await page.$$eval('#storyPath .story-chip', a => a.map(x => x.textContent || ''));
  expect(chips0[1]).toMatch(/Story 2: Living Dream 🔒/);
  await shot(page, 'story1-boy-story2-locked');
  expect(await pageScrolls(page), 'no page scrolling').toBeLessThanOrEqual(0);

  // 2. Story 1 finished, teacher has opened nothing yet: Story 2 is his story, every step closed.
  await openLibrary(page, '?stagingStory1Done=1&stagingStory2Open=0');
  const chips1 = await page.$$eval('#storyPath .story-chip', a => a.map(x => x.textContent || ''));
  expect(chips1[1]).toMatch(/Story 2: Living Dream/);
  expect(await page.$$eval('#segments button:not(:disabled)', a => a.length)).toBeLessThanOrEqual(1);
  await shot(page, 'story2-nothing-opened-yet');
  expect(await pageScrolls(page), 'no page scrolling').toBeLessThanOrEqual(0);

  // 3. Teacher opens steps 1-2: those two open, 3-8 stay closed.
  await openLibrary(page, '?stagingStory2Open=2');
  await expect(page.locator('#readStory')).toContainText(/Story 2: Living Dream/);
  expect(await page.$$eval('#segments button:not(:disabled)', a => a.length)).toBe(2);
  await shot(page, 'story2-teacher-opened-2-steps');
  expect(await pageScrolls(page), 'no page scrolling').toBeLessThanOrEqual(0);

  // Practice on a closed step is refused; on an open step it starts.
  const refused = await page.evaluate(async () => { try { await (window as any).YiddishAPI.call('start', { story: 2, group: 1, part: 0 }); return 'started'; } catch (e: any) { return e.message; } });
  expect(refused).toMatch(/not open yet/);

  // 4. The Story 2 reader: only steps 1-2 can be chosen.
  await page.goto(SITE + '/yiddish/story2/index.html?part=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Array.from((document.getElementById('lessonSelect') as HTMLSelectElement)?.options || []).some(o => o.disabled), null, { timeout: 30000 });
  const opts = await page.$$eval('#lessonSelect option', a => a.map(o => ({ disabled: (o as HTMLOptionElement).disabled, text: o.textContent })));
  expect(opts.filter(o => !o.disabled).length).toBe(2);
  expect(opts.slice(2).every(o => o.disabled && /🔒/.test(o.text || ''))).toBe(true);
  await page.waitForTimeout(800);
  await shot(page, 'story2-reader-steps-3-to-8-locked');
  const readerOver = await pageScrolls(page);
  // Nothing sits on top of anything at the bottom: Report a bug, the home pill and the picture numbers.
  const boxes = [];
  for (const loc of [page.getByRole('button', { name: 'Report a bug' }), page.locator('#b3HomeButton'), page.locator('#thumbs')]) {
    const b = await loc.first().isVisible().catch(() => false) ? await loc.first().boundingBox() : null;
    if (b) boxes.push(b);
  }
  const hit = (a: any, b: any) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(hit(boxes[i], boxes[j]), 'reader bottom controls overlap ' + JSON.stringify([boxes[i], boxes[j]])).toBe(false);
  console.log('Story 2 reader page height over 768: ' + readerOver);

  // 5. Teacher opens two more: steps 1-4 open.
  await openLibrary(page, '?stagingStory2Open=4');
  expect(await page.$$eval('#segments button:not(:disabled)', a => a.length)).toBe(4);
  await shot(page, 'story2-teacher-opened-4-steps');
  expect(await pageScrolls(page), 'no page scrolling').toBeLessThanOrEqual(0);

  // 6. Teacher opens all 8: a picture of every step, to check how it looks and which words are in it.
  await openLibrary(page, '?stagingStory2Open=8');
  const steps = page.locator('#segments button');
  expect(await steps.count()).toBe(8);
  for (let i = 0; i < 8; i++) {
    await steps.nth(i).click();
    await expect(steps.nth(i)).toHaveClass(/active/);
    await page.waitForTimeout(500);
    await shot(page, 'story2-step-' + (i + 1));
    expect(await pageScrolls(page), 'step ' + (i + 1) + ': no page scrolling').toBeLessThanOrEqual(0);
  }

  // 7. Story 1 Sound Builder: גלייך is built ending in a final ך (it showed a regular כ before).
  const built = await page.evaluate(() => {
    const w = [...(window as any).eval('WORDS').values()].find((x: any) => x.yi === 'גלייך');
    (window as any).eval('soundGame={group:group,ids:[' + JSON.stringify(w.id) + '],wordIndex:0,cursor:0,placed:new Set(),transitioning:false,lastCorrect:null,feedback:"",wrongChoice:null};soundGameRender()');
    return w.id;
  });
  expect(built).toBeTruthy();
  for (const choice of ['יַי', 'ך']) {
    await page.locator('.sound-option', { hasText: new RegExp('^' + choice + '$') }).first().click();
    await page.waitForTimeout(700);
  }
  await expect(page.locator('.sound-complete')).toBeVisible();
  expect((await page.textContent('.sound-word') || '').replace(/[֑-ׇ\s]/g, '')).toBe('גלייך');
  await shot(page, 'story1-sound-builder-glaych-final-chaf');

  expect(readerOver, 'Story 2 reader fits 1366x768').toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});
