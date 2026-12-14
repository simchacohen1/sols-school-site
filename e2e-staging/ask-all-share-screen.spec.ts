import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Student Screens (owner, 2026-12-14): the big green "Send everyone to share screen" row is gone. In its place a small,
// plain "Ask all to share screen" button sits in the Students toolbar right after Choose students, with a tooltip that
// says what it does. Pressing it asks EVERY boy to share his whole screen (same ask as one tile's "Ask to share").
//   FTT_ASKALL_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<ignored staging/test-credentials.local.json>   (teacher account only)
// Boys: on GitHub Actions run with students=5 (FTT_ASKALL_BOYS); locally: node scripts/staging-test-boys.mjs create 2 --prefix askall.
const SITE = String(process.env.FTT_ASKALL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ASKALL_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_ASKALL_SHOTS || path.join('staging-results', 'ask-all-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const BOYS_FILE = path.join('staging-results', 'askall-boys.local.json');
const CI_BOYS = process.env.FTT_ASKALL_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_ASKALL_BOYS, 'utf8')) : null;
const boys: { id: string; name: string; passcode: string }[] = CI_BOYS ? CI_BOYS.boys : fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')).boys : [];
test.skip(!SITE || !teacher?.uid || boys.length < 2, 'NOT VERIFIED: needs FTT_ASKALL_PREVIEW, the staging credentials file and 2 fictional boys.');
test.setTimeout(600000);
test.use({ actionTimeout: 60000 });

let CLASS = CI_BOYS?.classId || '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use the temporary class only.');
const OWN_CLASS = !CI_BOYS;
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { if (!OWN_CLASS) return; CLASS = helper('create', '--name', 'ask-all', '--teacher', teacher.uid, ...boys.slice(0, 2).flatMap(b => ['--student', b.id])).split(/\s+/).pop()!; });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS && OWN_CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

const shareBtnShown = (p: Page) => p.evaluate(() => { const h = document.getElementById('fttActivityScreenShare'); return !!h && getComputedStyle(h).display !== 'none' && h.getBoundingClientRect().width > 0; });
const TIP = 'Each boy gets a request to share his whole screen, so you can see apps and websites outside sols.tools. Without it you only see his sols.tools page.';

test('Ask all to share screen: small button next to Choose students, clear tooltips, asks every boy and stops again', async ({ browser }) => {
  const mkCtx = async () => { const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx); return ctx; };
  const newPage = async (ctx: BrowserContext) => { const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };

  const t = await newPage(await mkCtx());
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

  const signIn = async (p: Page, boy: { name: string; passcode: string }) => {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    const bar = p.locator('#studentBar:not(.hidden)');
    if (!(await bar.isVisible().catch(() => false))) {
      await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
      await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
      const pick = p.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
      await pick.or(bar).first().waitFor({ timeout: 60000 });
      if (await pick.isVisible()) await pick.click();
    }
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  };
  const a = await newPage(await mkCtx()), b = await newPage(await mkCtx());
  await signIn(a, boys[0]); await signIn(b, boys[1]);
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 180000 }).toBeGreaterThanOrEqual(2);

  await t.getByRole('button', { name: /^Student Screens/ }).click();
  await expect.poll(() => t.locator('.board-tile').count(), { timeout: 60000 }).toBe(2);

  // The button: small and plain, in the Students toolbar, right after Choose students. The old green row is gone.
  const all = t.locator('#askAllShareScreen');
  await expect(all).toBeVisible({ timeout: 30000 });
  await expect(all).toHaveText('Ask all to share screen');
  await expect(all).toHaveAttribute('title', TIP);
  await expect(t.locator('#boardsView .send-share-row')).toHaveCount(0);
  await expect(t.getByText('Send everyone to share screen', { exact: false }).filter({ visible: true }), 'no visible Send everyone button (the old hidden #sendEveryoneShare control is not shown to teachers)').toHaveCount(0);
  const look = await all.evaluate(btn => {
    const prev = btn.previousElementSibling as HTMLElement, cs = getComputedStyle(btn), pcs = getComputedStyle(prev);
    const r = btn.getBoundingClientRect(), bar = btn.closest('.boards-bar') as HTMLElement;
    // Nothing in the toolbar overlaps another item.
    const kids = Array.from(bar.children).filter(k => (k as HTMLElement).offsetParent).map(k => k.getBoundingClientRect());
    let overlaps = 0;
    for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) { const p = kids[i], q = kids[j]; if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) overlaps++; }
    return { prev: prev.textContent || '', inStudentsBar: bar.classList.contains('boards-students-bar'), height: r.height, prevHeight: prev.getBoundingClientRect().height,
      weight: Number(cs.fontWeight), prevWeight: Number(pcs.fontWeight), size: cs.fontSize, prevSize: pcs.fontSize, bg: cs.backgroundColor, prevBg: pcs.backgroundColor, overlaps };
  });
  expect(look.prev, 'right after Choose students').toContain('Choose students');
  expect(look.inStudentsBar).toBe(true);
  expect(look.weight, 'same weight as Choose students (no extra bold)').toBe(look.prevWeight);
  expect(look.size, 'same size as Choose students').toBe(look.prevSize);
  expect(look.bg, 'same plain colour as Choose students').toBe(look.prevBg);
  expect(Math.abs(look.height - look.prevHeight), 'same height as Choose students').toBeLessThanOrEqual(2);
  expect(look.overlaps, 'nothing in the Students toolbar overlaps').toBe(0);
  await all.hover();
  await shot(t, 'teacher-toolbar-ask-all-next-to-choose-students');

  // Each boy's tile: Ask to share has the matching tooltip.
  const tileAsks = t.locator('.board-ask:visible');
  expect(await tileAsks.count()).toBe(2);
  for (const title of await tileAsks.evaluateAll(els => els.map(e => e.getAttribute('title') || '')))
    expect(title).toMatch(/^Ask .+ to share his whole screen, so you can see apps and websites outside sols\.tools\. Without it you only see his sols\.tools page\.$/);

  await t.waitForTimeout(5000);
  expect(await shareBtnShown(a), 'no ask yet: boy A has no Share My Screen button').toBe(false);
  expect(await shareBtnShown(b), 'no ask yet: boy B has no Share My Screen button').toBe(false);

  // Ask all: both boys are asked, both tiles say Stop asking.
  await all.click();
  await expect(all).toHaveText('✖ Stop asking all');
  await expect(tileAsks.first()).toHaveText(/Stop asking/);
  await expect(tileAsks.nth(1)).toHaveText(/Stop asking/);
  await expect.poll(() => shareBtnShown(a), { timeout: 30000 }).toBe(true);
  await expect.poll(() => shareBtnShown(b), { timeout: 30000 }).toBe(true);
  await expect(a.locator('#fttAskShareDialog:visible')).toContainText('Your teacher asked you to share your screen', { timeout: 20000 });
  await expect(b.locator('#fttAskShareDialog:visible')).toContainText('Your teacher asked you to share your screen', { timeout: 20000 });
  await shot(t, 'teacher-after-ask-all-both-tiles-stop-asking');
  await shot(a, 'boy-A-asked-to-share');
  await shot(b, 'boy-B-asked-to-share');

  // Stop asking all: both asks end.
  await all.click();
  await expect(all).toHaveText('Ask all to share screen');
  await expect(tileAsks.first()).toHaveText(/Ask to share/);
  await expect.poll(() => shareBtnShown(a), { timeout: 40000 }).toBe(false);
  await expect.poll(() => shareBtnShown(b), { timeout: 40000 }).toBe(false);
  await shot(t, 'teacher-after-stop-asking-all');
  await shot(a, 'boy-A-no-longer-asked');
});
