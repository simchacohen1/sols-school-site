import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

// Teachers open pesukim / Rashi for recordings right on the items: a lock/unlock button on each one and "Open up to here".
// Boys never see them. Local and synthetic (no Firebase, no network): the shared module runs on a small page with a fake server.
// Run after school only (see AGENTS.md): node scripts/pw-lock.cjs run <session> -- npx playwright test e2e/open-for-sending-controls.spec.ts --workers=2
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough');

const ROOT = path.resolve(__dirname, '..');
const COUNT = 8;

async function load(page: Page, mode: 'teacher' | 'student', style: 'compact' | 'wide' = 'compact', delayMs = 0) {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.setContent('<html><body><div id="host"></div><div id="grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(60px,1fr));gap:8px"></div></body></html>');
  await page.addScriptTag({ path: path.join(ROOT, 'shared/submission-open-core.js') });
  await page.addScriptTag({ path: path.join(ROOT, 'shared/open-for-sending-ui.js') });
  await page.evaluate(({ mode, style, count, delayMs }) => {
    const w = window as any;
    w.serverRules = [] as string[]; w.calls = [] as any[];
    const grid = document.getElementById('grid')!;
    for (let i = 1; i <= count; i++) { const b = document.createElement('button'); b.textContent = String(i); b.dataset.n = String(i); grid.appendChild(b); }
    const call = async (action: string, f: any) => {
      w.calls.push({ action, ...f });
      if (delayMs) await new Promise(r => setTimeout(r, delayMs));
      if (action === 'submissionOpenRead') return { all: false, rules: w.serverRules.map((r: string) => ({ rule: r })), students: {} };
      if (f.op === 'open' && !w.serverRules.includes(f.rule)) w.serverRules.push(f.rule);
      if (f.op === 'close') w.serverRules = w.serverRules.filter((r: string) => r !== f.rule);
      return { ok: true };
    };
    const items = () => Array.from(grid.children).filter(e => (e as HTMLElement).dataset.n).map(e => ({ el: e as HTMLElement, rule: 'p:Vayeira_18_' + (e as HTMLElement).dataset.n + '-' + (e as HTMLElement).dataset.n }));
    const base: any = { getItems: items, observe: [grid], scopeLabel: () => 'this perek', panelHost: document.getElementById('host'), controlStyle: style };
    w.ofs = mode === 'teacher'
      ? w.B3OpenForSending.create({ ...base, mode: 'teacher', classId: 'test-class', className: 'TEST-CLASS', call, students: async () => [] })
      : w.B3OpenForSending.create({ ...base, mode: 'student' });
    if (mode === 'student') w.ofs.setStatus({ all: false, rules: [{ rule: 'p:Vayeira_18_2-2' }] });
  }, { mode, style, count: COUNT, delayMs });
}
const lock = (page: Page, n: number) => page.locator(`#grid button[data-n="${n}"] [data-ofs-act="toggle"]`);
const upTo = (page: Page, n: number) => page.locator(`#grid button[data-n="${n}"] [data-ofs-act="upto"]`);
const state = (page: Page, n: number) => page.locator(`#grid button[data-n="${n}"]`).getAttribute('data-ofs');

test('teacher: one tap on a posuk lock opens it, another closes it, for the class', async ({ page }) => {
  await load(page, 'teacher');
  await expect(lock(page, 3)).toBeVisible();
  await expect.poll(() => state(page, 3)).toBe('locked');
  await lock(page, 3).click();
  await expect.poll(() => state(page, 3)).toBe('open');
  expect(await page.evaluate(() => (window as any).serverRules)).toEqual(['p:Vayeira_18_3-3']);
  await lock(page, 3).click();
  await expect.poll(() => state(page, 3)).toBe('locked');
  expect(await page.evaluate(() => (window as any).serverRules)).toEqual([]);
  const sent = await page.evaluate(() => (window as any).calls.filter((c: any) => c.action === 'submissionOpenChange'));
  sent.forEach((c: any) => expect(c.studentId, 'class-wide, not one boy').toBeUndefined());
});

test('teacher: Open up to here opens every posuk up to the tapped one and no later ones', async ({ page }) => {
  await load(page, 'teacher');
  await upTo(page, 4).click();
  for (const n of [1, 2, 3, 4]) await expect.poll(() => state(page, n)).toBe('open');
  for (const n of [5, 6, 7, 8]) expect(await state(page, n)).toBe('locked');
  expect(await page.evaluate(() => (window as any).serverRules)).toEqual(['p:Vayeira_18_1-4']);
});

test('teacher: the controls are keyboard buttons and never trigger the posuk itself', async ({ page }) => {
  await load(page, 'teacher');
  await page.evaluate(() => { (window as any).hostClicks = 0; document.getElementById('grid')!.addEventListener('click', () => { (window as any).hostClicks++; }); });
  await lock(page, 2).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => state(page, 2)).toBe('open');
  expect(await page.evaluate(() => (window as any).hostClicks), 'the page must not treat it as choosing the posuk').toBe(0);
  await expect(lock(page, 2)).toHaveAttribute('role', 'button');
});

test('teacher: Rashi-style wide controls carry words and no two controls overlap at 1366x768', async ({ page }) => {
  await load(page, 'teacher', 'wide');
  await expect(upTo(page, 2)).toContainText('Open up to here');
  const boxes = await page.locator('#grid [data-ofs-ctl] > span').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3], `controls ${i} and ${j} overlap`).toBe(false);
  }
});

test('boys never see the buttons, only which ones are open', async ({ page }) => {
  await load(page, 'student');
  await expect(page.locator('[data-ofs-ctl]')).toHaveCount(0);
  await expect(page.locator('[data-ofs-act]')).toHaveCount(0);
  expect(await state(page, 2)).toBe('open');
  expect(await state(page, 3)).toBe('locked');
});

test('teacher: a tap made while the last change is still saving is not lost (lock, then Open up to here at once)', async ({ page }) => {
  await load(page, 'teacher', 'compact', 400);
  await lock(page, 2).click();
  await upTo(page, 4).click();   // straight away, while the first save is still running
  for (const n of [1, 2, 3, 4]) await expect.poll(() => state(page, n), { timeout: 15000 }).toBe('open');
  expect(await state(page, 5)).toBe('locked');
});
