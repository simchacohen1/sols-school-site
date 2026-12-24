import { test, expect, Page, BrowserContext } from '@playwright/test';
import path from 'node:path';
import { wire, BASE } from './helpers/synthetic-site';
import { overlapsAtEverySize } from './helpers/overlap-detector';

// Rashi Letters "Letters I mix up" on the real student page with a made-up boy and an in-memory database.
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough');
const SHOTS = path.resolve(__dirname, '..', 'test-results', 'rashi-mixups');
const ME = 'rashiLetters/progress/test_student';
const pair = (open: number, last = 1) => ({ n: open, open, streak: 0, last, clearedAt: 0 });

async function openBoy(context: BrowserContext, mixups: any) {
  await wire(context, 'student');
  // The site-wide sign-in gate and lock watcher need a real sign-in; they are not what is tested here.
  await context.route(/\/(game-gate|student-lock)\.js/, r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await context.addInitScript(({ me, mixups }) => {
    const w = window as any, store: any = w.__store = { [me]: { mixups }, 'b3Games/students/test_student/profile': { name: 'Test Student', active: true } };
    const fb = w.firebase, base = fb.database;
    const copy = (v: any) => v == null ? null : JSON.parse(JSON.stringify(v));   // like the real database: never the same object
    const read = (p: string) => { if (p in store) return store[p]; const k = Object.keys(store).find(k => p.startsWith(k + '/')); return k ? p.slice(k.length + 1).split('/').reduce((v: any, x) => v?.[x], store[k]) ?? null : null; };
    const db = () => { const d = base(), ref = d.ref; return { ...d, ref: (p: string) => { const r = ref(p); const v = () => copy(read(p));
      const own = p.startsWith(me + '/mixups/');
      return { ...r, once: async () => ({ val: v, exists: () => v() != null }), transaction: async (fn: Function) => { if (own) store[me].mixups[p.split('/').pop()!] = fn(v()); return {}; } }; } }; };
    fb.database = Object.assign(db, base);
    w.B3SiteSettings = Object.assign(w.B3SiteSettings || {}, { onAuthStateChanged: (cb: Function) => setTimeout(() => cb(null, false), 0), getActingStudent: () => null });
  }, { me: ME, mixups });
  const page = await context.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(BASE + '/rashi-letters/student.html?class=et', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#modeGate')).toBeVisible({ timeout: 20000 });
  return page;
}
const saved = (page: Page) => page.evaluate(me => (window as any).__store[me].mixups, ME);
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const target = async (page: Page, area: string) => (await page.locator(area + ' .sim-big').textContent())!.trim();

test('no box without mix-ups; two mistakes on the same pair, either way round, bring it up', async ({ context }) => {
  const page = await openBoy(context, {});
  await expect(page.locator('#mixBox')).toBeHidden();
  await page.evaluate(() => (window as any).eval("recordMixup('ה','ח'); showModeGate()"));
  await expect(page.locator('#mixBox')).toBeHidden();   // one slip does not count
  await page.evaluate(() => (window as any).eval("recordMixup('ח','ה'); showModeGate()"));
  await expect(page.locator('#mixBox .mix-pair')).toHaveCount(1);
  await expect(page.locator('#mixBox')).toContainText('2 times');
  expect((await saved(page))['הח'].open).toBe(2);
});

test('a real wrong tap saves the pair he tapped', async ({ context }) => {
  const page = await openBoy(context, {});
  await page.evaluate(() => (window as any).eval("openSimilar(); startSimMatch()"));
  const t = await target(page, '#simArea');
  const wrong = page.locator('#simArea .choice-btn').filter({ hasNotText: t }).first();
  const picked = (await wrong.textContent())!;
  await wrong.click();
  expect(Object.keys(await saved(page))).toEqual([[t, picked].sort().join('')]);
});

test('top 3 pairs only; the round has only those letters as questions, fixes pairs, and nothing overlaps', async ({ context }) => {
  const page = await openBoy(context, { 'םס': pair(5), 'דר': pair(4), 'הח': pair(3), 'גנ': pair(2), 'אצ': pair(1) });
  await expect(page.locator('#mixBox .mix-pair')).toHaveCount(3);
  await expect(page.locator('#mixBox .mix-pair .r').first()).toHaveText('םס');
  await shot(page, '1-boy-menu-box');
  expect(await overlapsAtEverySize(page)).toEqual([]);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.locator('#mixGo').click();
  await page.waitForTimeout(700);   // the card fades in
  await shot(page, '2-boy-practice-question');
  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight - innerHeight), 'practice fits one screen').toBeLessThanOrEqual(1);
  expect(await overlapsAtEverySize(page)).toEqual([]);
  await page.setViewportSize({ width: 1366, height: 768 });
  for (let round = 0; round < 2; round++) {
    for (let i = 1; i <= 8; i++) {
      await expect(page.locator('#mixArea .sim-status')).toContainText('Question ' + i + ' of 8');
      const t = await target(page, '#mixArea');
      expect('םסדרהח').toContain(t);
      await page.locator('#mixArea .choice-btn').getByText(t, { exact: true }).click();
    }
    await expect(page.locator('#mixArea')).toContainText('You got 8 of 8!');
    await shot(page, '3-boy-round-' + (round + 1) + '-done');
    if (!round) await page.getByRole('button', { name: 'Practice again' }).click();
  }
  const s = await saved(page);
  for (const k of ['םס', 'דר', 'הח']) { expect(s[k].open, k).toBe(0); expect(s[k].clearedAt).toBeGreaterThan(0); }
  await page.getByRole('button', { name: 'Back to menu' }).click();
  await expect(page.locator('#mixBox .mix-pair')).toHaveCount(1);   // only the 4th pair is left
});

test('a wrong answer in the round counts, shows the right letter and waits for Next', async ({ context }) => {
  const page = await openBoy(context, { 'םס': pair(2) });
  await page.locator('#mixGo').click();
  const t = await target(page, '#mixArea'), other = t === 'ס' ? 'ם' : 'ס';
  await page.locator('#mixArea .choice-btn').getByText(other, { exact: true }).click();
  await expect(page.locator('#mixArea .choice-btn.correct')).toHaveText(t);
  await shot(page, '4-boy-wrong-answer');
  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight - innerHeight), 'fits with Next showing').toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Next →' }).click();
  await expect(page.locator('#mixArea .sim-status')).toContainText('Question 2 of 8');
  expect((await saved(page))['םס'].open).toBe(3);
  await page.locator('#mixMenuBtn').click();
  await expect(page.locator('#mixScreen')).toBeHidden();
  await expect(page.locator('#mixBox')).toContainText('3 times');
});

test('Record Reading after passing the look-alike match opens the readings', async ({ context }) => {
  const page = await openBoy(context, {});
  await page.evaluate(() => (window as any).eval("openSimilar(); simMatch={order:Array(8).fill('ה'),round:8,correct:8}; renderSimMatch()"));
  await page.locator('#simArea').getByRole('button', { name: /Record Reading/ }).click();
  await expect(page.locator('#recordHub')).toBeVisible();
  await expect(page.locator('#similarScreen')).toBeHidden();
});
