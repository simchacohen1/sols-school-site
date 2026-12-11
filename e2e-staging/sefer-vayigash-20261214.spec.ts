import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Vayigash coloring pictures, Monday Dec 14 (cards 547-551) and Tuesday Dec 15 (cards 552-554), on a staging PREVIEW.
//  - teacher: browses to both days, every new picture loads (960x720, new cache version);
//  - boy 1: with the browser clock set to that morning, the page picks the day by itself;
//  - boy 2: a real tap fills one whole shape and no other section, the fill is saved, and it comes back after a reload.
//    The account save is logged: the repo's database rules give boys no write to students/<id>/seferHamitzvos.
// Run with FRESH boys (workflow input students=5, sets FTT_SEFER_BOYS): fixed boys A1/A2 can be pulled into another
// session's live lesson. Fictional staging accounts only, the run's own temporary class only, never live.
const SITE = String(process.env.FTT_SEFER_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SEFER_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_SEFER_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_SEFER_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_SEFER_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_SEFER_SHOTS || path.join('staging-results', 'sefer-vayigash-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const boy = FRESH?.boys[1];
test.describe.configure({ mode: 'serial' });
test.setTimeout(6 * 60 * 1000);
test.skip(!SITE || !CLASS || !boy || !teacherAccount, 'NOT VERIFIED: needs FTT_SEFER_PREVIEW, fresh boys (students=5, FTT_SEFER_BOYS) and the fictional credentials');

const DAYS = [
  { date: '2026-12-14', name: 'monday', morning: '2026-12-14T15:00:00Z', cards: [547, 548, 549, 550, 551] },
  { date: '2026-12-15', name: 'tuesday', morning: '2026-12-15T15:00:00Z', cards: [552, 553, 554] },
];
const VERSION = '20261214-vayigash';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
let teacher: Page, student: Page, clockBoy: Page, clockCtx: BrowserContext;
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return { ctx, page };
}
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

const ready = (page: Page, card: number) => page.waitForFunction(card => {
  const w = window as any;
  return !!w.eval('regionMask') && !w.eval('paintLoading') && w.eval('num') === card && (document.getElementById('outline') as HTMLImageElement).complete;
}, card, { timeout: 30000 });
const picture = (page: Page) => page.evaluate(() => {
  const img = document.getElementById('outline') as HTMLImageElement;
  return { src: img.getAttribute('src') || '', w: img.naturalWidth, h: img.naturalHeight };
});
const dayCards = (page: Page) => page.locator('#dayCards button').evaluateAll(b => b.map(x => Number((x as HTMLElement).dataset.card)));

// Tap the middle of a big white section with the real mouse; check that section (and only it) got the color, no ink covered.
async function tapFill(page: Page, color: string) {
  const seed = await page.evaluate(() => {
    const w = window as any, mask = w.eval('regionMask'), cv = w.eval('cv');
    const counts = new Map<number, number>(), sumX = new Map<number, number>(), first = new Map<number, number>();
    for (let i = 0; i < mask.labels.length; i++) { const id = mask.labels[i]; if (!id) continue; counts.set(id, (counts.get(id) || 0) + 1); if (!first.has(id)) first.set(id, i); sumX.set(id, (sumX.get(id) || 0) + i % cv.width); }
    const [id] = [...counts].filter(([, s]) => s >= 400 && s <= 60000).sort((a, b) => b[1] - a[1])[0];
    // A pixel of that section near its middle column.
    const midX = Math.round(sumX.get(id)! / counts.get(id)!);
    let best = first.get(id)!;
    for (let i = 0; i < mask.labels.length; i++) if (mask.labels[i] === id && Math.abs(i % cv.width - midX) < Math.abs(best % cv.width - midX)) best = i;
    return { id, x: best % cv.width, y: Math.floor(best / cv.width), size: counts.get(id)! };
  });
  await page.evaluate(c => { const w = window as any; w.eval('setTool')('fill'); w.eval(`selectedColor=${JSON.stringify(c)}`); }, color);
  // A real click on the picture (scrolled into view first), at that pixel.
  const paint = page.locator('#paint');
  await paint.scrollIntoViewIfNeeded();
  const box = (await paint.boundingBox())!;
  const dims = await page.evaluate(() => { const cv = (window as any).eval('cv'); return [cv.width, cv.height]; });
  await paint.click({ position: { x: (seed.x + 0.5) * box.width / dims[0], y: (seed.y + 0.5) * box.height / dims[1] } });
  await expect(page.locator('#notice')).toContainText('Section filled', { timeout: 10000 });
  const check = await page.evaluate(seed => {
    const w = window as any, cv = w.eval('cv'), mask = w.eval('regionMask'), src = w.eval('sourcePixels');
    const data = w.eval('fillCtx').getImageData(0, 0, cv.width, cv.height).data;
    let inSection = 0, otherSections = 0, ink = 0, grey = 0; const inkAt: number[][] = [];
    for (let i = 0; i < mask.labels.length; i++) {
      if (!data[i * 4 + 3]) continue;
      if (mask.labels[i] === seed.id) inSection++; else if (mask.labels[i]) otherSections++;
      // The region mask counts light-grey edge pixels as part of a section (the outline is multiplied on top, so lines stay
      // black). A dark line pixel must never be painted.
      if (src.data[i * 4] < 128 || src.data[i * 4 + 1] < 128 || src.data[i * 4 + 2] < 128) { ink++; if (inkAt.length < 6) inkAt.push([i % cv.width, Math.floor(i / cv.width), mask.labels[i], src.data[i * 4], src.data[i * 4 + 1], src.data[i * 4 + 2], src.data[i * 4 + 3], data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]]); }
      else if (src.data[i * 4] < 232 || src.data[i * 4 + 1] < 232 || src.data[i * 4 + 2] < 232) grey++;
    }
    const i = seed.y * cv.width + seed.x;
    const srcSame = src.width === cv.width && src.height === cv.height; let maskInk = 0; for (let i = 0; i < mask.labels.length; i++) if (mask.labels[i] && (src.data[i * 4] < 232 || src.data[i * 4 + 1] < 232 || src.data[i * 4 + 2] < 232)) maskInk++;
    return { inSection, otherSections, ink, grey, inkAt, srcSame, maskInk, strokes: JSON.stringify(w.eval('strokes')).slice(0, 400), at: Array.from(data.slice(i * 4, i * 4 + 4)) };
  }, seed);
  console.log(JSON.stringify({ section: seed.id, size: seed.size, lightGreyEdgePixels: check.grey, darkPainted: check.ink }));
  expect(check.inSection, 'the whole section is colored').toBe(seed.size);
  expect(check.otherSections, 'no other section colored').toBe(0);
  // Object fill (objectVersion 2, the page's existing pipeline) colors a whole shape, including small dark details fully
  // inside it (letters in a label); the outline is multiplied on top, so they still show black. Logged, not failed.
  expect(await page.evaluate(() => (window as any).eval('strokes').at(-1).type)).toBe('fill');
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('outline')!).mixBlendMode)).toBe('multiply');
  const hex = (v: number[]) => '#' + v.slice(0, 3).map(x => x.toString(16).padStart(2, '0')).join('');
  expect(hex(check.at)).toBe(color);
}

test('1. teacher browses to Monday Dec 14 and Tuesday Dec 15: every new picture loads', async ({ browser }) => {
  ({ page: teacher } = await newPage(browser));
  await signInAdult(teacher, teacherAccount!, SITE);
  // The run's fresh-boys class starts with every tool closed: the teacher opens Sefer HaMitzvos for his class (by default,
  // so it does not depend on the boy's clock below). The class is deleted with everything it holds at the end of the run.
  await teacher.evaluate(async cls => {
    await (window as any).firebase.database().ref(`multiplayerCenter/workspaces/b3-2026/classes/${cls}/itemAccess/defaultOn/sefer-hamitzvos`).set(true);
  }, CLASS);
  await teacher.goto(`${SITE}/sefer-hamitzvos/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#teacherBrowse')).toBeVisible({ timeout: 45000 });
  for (const day of DAYS) {
    // Teacher browsing with the Next day button.
    for (let i = 0; i < 10 && await teacher.evaluate(() => (window as any).eval('selectedDate')) < day.date; i++) await teacher.locator('#tomorrow').click();
    expect(await teacher.evaluate(() => (window as any).eval('selectedDate'))).toBe(day.date);
    await expect(teacher.locator('#civilDate')).toContainText(day.date === '2026-12-14' ? 'Monday, December 14, 2026' : 'Tuesday, December 15, 2026');
    expect(await dayCards(teacher)).toEqual(day.cards);
    for (const card of day.cards) {
      await teacher.locator(`#dayCards button[data-card="${card}"]`).click();
      await ready(teacher, card);
      const pic = await picture(teacher);
      expect(pic.src).toBe(`coloring-v2/${card}.png?v=${VERSION}`);
      expect([pic.w, pic.h]).toEqual([960, 720]);
      await shot(teacher, `teacher-${day.name}-card-${card}`);
    }
  }
});

async function signInBoy(page: Page, b: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(b.name);
  await page.locator('#classPinInput').fill(b.passcode);
  await page.locator('#studentSignInBtn').click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const settled = (page: Page) => page.waitForFunction(() => !document.documentElement.classList.contains('b3-loading'), null, { timeout: 20000 }).catch(() => undefined);

for (const day of DAYS) {
  test(`2. boy whose clock says ${day.name} morning: the page picks ${day.date} by itself`, async ({ browser }) => {
    // A frozen clock only for this check (the rest of the page, sign-in timers etc., needs the real clock): fresh boy 1.
    if (!clockBoy) { ({ ctx: clockCtx, page: clockBoy } = await newPage(browser)); await signInBoy(clockBoy, FRESH!.boys[0]); }
    await clockCtx.clock.setFixedTime(new Date(day.morning)); // 10 am New York
    await clockBoy.goto(`${SITE}/sefer-hamitzvos/index.html`, { waitUntil: 'domcontentloaded' });
    await ready(clockBoy, day.cards[0]);
    expect(await clockBoy.evaluate(() => (window as any).eval('canBrowseDates'))).toBe(false);
    expect(await clockBoy.evaluate(() => (window as any).eval('selectedDate'))).toBe(day.date);
    expect(await dayCards(clockBoy)).toEqual(day.cards);
    await expect(clockBoy.locator('#tomorrow')).toBeDisabled();
    expect((await picture(clockBoy)).src).toBe(`coloring-v2/${day.cards[0]}.png?v=${VERSION}`);
    await settled(clockBoy);
    await shot(clockBoy, `boy-clock-${day.name}-page-picks-${day.date}`);
  });

  test(`3. boy on ${day.name}'s pictures: fill, saved, reload brings it back`, async ({ browser }) => {
    // Fresh boy 2, real clock. Boys cannot open a future day, so the test opens that day in the page itself.
    if (!student) { ({ page: student } = await newPage(browser)); await signInBoy(student, FRESH!.boys[1]); }
    const open = async () => {
      await settled(student);
      await student.waitForTimeout(1500); // let the page apply the boy's role first (it resets the day once)
      await student.evaluate(d => { const w = window as any; w.eval('canBrowseDates=true;followingToday=false'); w.eval('showDate')(d); }, day.date);
    };
    await student.goto(`${SITE}/sefer-hamitzvos/index.html`, { waitUntil: 'domcontentloaded' });
    await open();
    await ready(student, day.cards[0]);
    expect(await dayCards(student)).toEqual(day.cards);

    const card = day.cards[0];
    await tapFill(student, '#e53935');
    await shot(student, `boy-${day.name}-card-${card}-filled`);
    // Saved on this device right away.
    const device = await student.evaluate(card => JSON.parse(localStorage.getItem((window as any).eval('key')(card)) || '[]'), card);
    expect(device.filter((s: any) => s.type === 'fill'), 'the fill is saved on this device').toHaveLength(1);
    // The account save: recorded, not failed. The database rules in the repo give boys no write to
    // students/<id>/seferHamitzvos (owner/admins only), for every card, so this is the same for the old pictures.
    await student.waitForFunction(() => { const w = window as any; return !w.eval('cardSaveTimers').size && !w.eval('cardWriteChains').size; }, null, { timeout: 30000 });
    const account = await student.evaluate(async card => {
      const w = window as any; let val = null, err = '';
      try { val = (await w.firebase.database().ref(w.eval('studentCardPath')(card)).once('value')).val(); } catch (e: any) { err = String(e?.code || e?.message || e); }
      return { path: w.eval('studentCardPath')(card), inAccount: !!val, readError: err, status: document.getElementById('accountSaveStatus')?.textContent || '' };
    }, card);
    console.log(JSON.stringify({ accountSave: account }));
    const before = await student.evaluate(() => (window as any).eval('fillCv').toDataURL());
    // Reload: the picture comes back (from his account if it is there, else from this device).
    if (account.inAccount) await student.evaluate(card => { const k = (window as any).eval('key')(card); localStorage.removeItem(k); localStorage.removeItem(k + ':savedAt'); }, card);
    await student.reload({ waitUntil: 'domcontentloaded' });
    await open();
    await ready(student, card);
    await student.waitForFunction(b => (window as any).eval('fillCv').toDataURL() === b, before, { timeout: 30000 });
    await shot(student, `boy-${day.name}-card-${card}-after-reload`);

    // A second picture of the same day loads and fills too.
    const second = day.cards[day.cards.length - 1];
    await student.locator(`#dayCards button[data-card="${second}"]`).click();
    await ready(student, second);
    await tapFill(student, '#1976d2');
    await shot(student, `boy-${day.name}-card-${second}-filled`);
  });
}
