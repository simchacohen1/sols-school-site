import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { loadCredentials, signInStudent, expectStagingIsolation } from './staging-common';

// Yiddish Story 2 reader: learned (green), practicing (orange) and new (blue) words, as in Story 1. A learned Story 1 word is
// green wherever it appears, also when it is not on the step's own review list. The text, word times and step locks stay as they were.
// On staging the Yiddish server is stood in for by the page (yiddish/api.js); the boy's made-up progress is put in this tab only.
const SITE = String(process.env.FTT_YVOCAB_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/.test(SITE)) throw new Error('FTT_YVOCAB_PREVIEW must be a fun-torah-tools-staging preview address.');
const RUN_CLASS = String(process.env.FTT_YVOCAB_CLASS || '');
const SHOTS = process.env.FTT_YVOCAB_SHOTS || path.join('staging-results', 'yiddish-story2-vocab-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const student = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && /A1$/.test(s.name)) || credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
test.skip(!student || !SITE, 'NOT VERIFIED: needs FTT_YVOCAB_PREVIEW and the fictional staging credentials.');
test.use({ viewport: { width: 1366, height: 768 } });
test.setTimeout(240000);

const box: any = { window: {} };
for (const f of ['content.js', 'story2/story.js', 'story2/words.js', 'story2/word-times.js']) vm.runInNewContext(fs.readFileSync(path.join('yiddish', f), 'utf8'), box);
const words1: any[] = box.window.YIDDISH_CONTENT.words, C = box.window.YIDDISH_STORY_2_CONTENT, paras: string[] = box.window.YIDDISH_STORY_2.paras, times = box.window.YIDDISH_STORY_2_WORD_TIMES.paras;
const id = (yi: string) => [...words1, ...C.words].find(w => w.yi === yi).id;
const plain = (s: string) => s.replace(/ײ/g, 'יי').replace(/װ/g, 'וו').replace(/ױ/g, 'וי').replace(/[֑-ׇ]/g, '');

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
// The colored words of the step on the screen: { word: [kinds] }.
const colored = async (page: Page) => {
  const list = await page.$$eval('#text .para:not([hidden]) .vw', a => a.map(e => [e.textContent || '', [...e.classList].filter(c => c !== 'vw').join(' ')]));
  const out: Record<string, string[]> = {};
  for (const [word, kind] of list) { const k = plain(word); out[k] = [...new Set([...(out[k] || []), kind])]; }
  return out;
};
const toWord = (page: Page, word: string) => page.evaluate(w => { const el = [...document.querySelectorAll<HTMLElement>('#text .para:not([hidden]) .vw')].find(e => (e.textContent || '').replace(/[\u0591-\u05C7]/g, '') === w); el?.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior }); }, word);

test('Story 2 reader colors learned, practicing and new words; text, timing and step locks unchanged', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  if (RUN_CLASS) {
    await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
    await page.locator('#studentNameInput').fill(student!.name);
    await page.locator('#classPinInput').fill(student!.passcode);
    await page.locator('#studentSignInBtn').click();
    const pick = page.getByRole('button', { name: 'Temp Test ' + RUN_CLASS.slice(5), exact: true });
    await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible().catch(() => false)) await pick.click();
    await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  } else await signInStudent(page, student!, SITE);

  // A boy who finished Story 1 (every word learned but two still practicing); his teacher opened 6 Story 2 steps.
  const one = Object.fromEntries(words1.map(w => [w.id, { credits: 2, rounds: 2 }]));
  one[id('שרייבן')] = { credits: 1, rounds: 1 }; one[id('צוויי')] = { credits: 0, rounds: 1 };
  const saved = JSON.stringify({ 1: { words: one }, 2: { words: { [id('מלכה')]: { credits: 2, rounds: 2 }, [id('פען')]: { credits: 1, rounds: 1 } } } });
  await page.evaluate(v => sessionStorage.setItem('yiddishStagingProgress', v), saved);
  await page.goto(SITE + '/yiddish/index.html?stagingStory2Open=6', { waitUntil: 'domcontentloaded' });
  await expectStagingIsolation(page);
  await expect(page.locator('#lesson')).toBeVisible({ timeout: 60000 });
  await page.goto(SITE + '/yiddish/story2/index.html?part=5', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#vocabLegend')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('#lessonCount')).toHaveText('Step 6 of 8');

  // Step 6: Story 1 words that are NOT on its review list are green too; the others follow his own progress.
  const six = await colored(page);
  for (const yi of ['נעכטן', 'גוטע', 'שיינע']) { expect(C.known[5]).not.toContain(id(yi)); expect(six[yi], yi).toEqual(['learned']); }
  expect(six['שרייבן']).toEqual(['practicing']);
  expect(six['מלכה']).toEqual(['learned']); expect(six['פען']).toEqual(['practicing']); expect(six['פאפיר']).toEqual(['new']);
  // Nothing else is colored: every colored word is on one of the two word lists, and no word of a later step.
  for (const yi of Object.keys(six)) expect([...words1, ...C.words.filter((w: any) => w.step <= 5)].map(w => w.yi)).toContain(yi);
  // The same colors as Story 1's reader.
  expect(await page.locator('.para:not([hidden]) .vw.learned').first().evaluate(e => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor])).toEqual(['rgb(17, 115, 59)', 'rgb(220, 245, 229)']);
  await toWord(page, 'נעכטן'); await page.waitForTimeout(700);
  await shot(page, 'step6-learned-story1-word-not-on-step-list');
  await toWord(page, 'פאפיר'); await page.waitForTimeout(700);
  await shot(page, 'step6-learned-practicing-and-new');

  // Every step he may open: the original text and every word's time are exactly the same after coloring.
  const same = async () => {
    const now = await page.$$eval('#text .para:not(.en)', a => a.map(e => ({ text: e.textContent, times: [...e.querySelectorAll<HTMLElement>('.w')].map(w => [Number(w.dataset.s), Number(w.dataset.e)]) })));
    expect(now.map(x => x.text)).toEqual(paras);
    now.forEach((x, p) => { if (times[p]) expect(x.times, 'paragraph ' + p).toEqual(times[p].t); });
  };
  for (let s = 0; s < 6; s++) { await page.locator('#lessonSelect').selectOption(String(s)); await same(); }
  // Going back a step colors by that step: פאפיר (step 6) appears in the text earlier, and is not colored there.
  await page.locator('#lessonSelect').selectOption('0');
  const first = await colored(page);
  expect(first['קעניג']).toEqual(['new']); expect(first['געלט']).toEqual(['learned']); expect(first['צוויי']).toEqual(['practicing']);
  expect(first['פאפיר']).toBeUndefined(); expect(first['טערקי']).toBeUndefined();
  await toWord(page, 'קעניג'); await page.waitForTimeout(700);
  await shot(page, 'step1-new-words');

  // Later steps stay closed.
  const options = await page.$$eval('#lessonSelect option', a => a.map(o => [(o as HTMLOptionElement).disabled, o.textContent]));
  expect(options.map(o => o[0])).toEqual([false, false, false, false, false, false, true, true]);
  await page.locator('#lessonSelect').selectOption('5');
  await expect(page.locator('#lessonNext')).toBeDisabled();
  await shot(page, 'steps-7-and-8-stay-locked');

  // The spoken word: at a colored word's own time that word lights up, solid orange with a ring, and goes back to green after.
  await expect.poll(() => page.locator('#audio').evaluate((a: HTMLAudioElement) => a.readyState), { timeout: 60000 }).toBeGreaterThan(0);
  const at = await page.evaluate(() => { const v = document.querySelector('.para:not([hidden]) .vw.learned')!, w = v.closest<HTMLElement>('.w')!; w.id = 'spoken-word'; return (Number(w.dataset.s) + Number(w.dataset.e)) / 2; });
  await page.locator('#audio').evaluate((a: HTMLAudioElement, t) => { a.currentTime = t; }, at);
  await expect(page.locator('#spoken-word')).toHaveClass(/\bon\b/, { timeout: 20000 });
  expect(await page.locator('#spoken-word').evaluate(e => { const v = getComputedStyle(e.querySelector('.vw')!), s = getComputedStyle(e); return [s.backgroundColor, v.backgroundColor, s.boxShadow !== 'none']; })).toEqual(['rgb(255, 176, 32)', 'rgba(0, 0, 0, 0)', true]);
  await page.locator('#spoken-word').evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior })); await page.waitForTimeout(500);
  await shot(page, 'spoken-word-on-a-learned-word');
  await page.locator('#audio').evaluate((a: HTMLAudioElement, t) => { a.currentTime = t; }, at + 8);
  await expect(page.locator('#spoken-word')).not.toHaveClass(/\bon\b/, { timeout: 20000 });

  // One screen, the legend covers nothing, and reading changed none of his progress.
  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  const [legend, text] = [await page.locator('#vocabLegend').boundingBox(), await page.locator('#text').boundingBox()];
  expect(legend!.y + legend!.height).toBeLessThanOrEqual(text!.y + 1);
  expect(text!.height).toBeGreaterThan(200);
  expect(JSON.parse(await page.evaluate(() => sessionStorage.getItem('yiddishStagingProgress') || ''))).toEqual(JSON.parse(saved));
  expect(errors).toEqual([]);
});
