import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Student Screens: (1) a boy's Share My Screen button is hidden until the teacher presses "Ask to share" on HIS tile;
// (2) a boy with two sols.tools tabs has ONE tile that follows the tab he is looking at and says "2 tabs open".
//   FTT_ASKSHARE_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<ignored staging/test-credentials.local.json>   (teacher account only)
// Needs 2 fictional boys: node scripts/staging-test-boys.mjs create 2 --prefix askshare   (and delete --prefix askshare after).
const SITE = String(process.env.FTT_ASKSHARE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ASKSHARE_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_ASKSHARE_SHOTS || path.join('staging-results', 'ask-share-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const BOYS_FILE = path.join('staging-results', 'askshare-boys.local.json');
// On GitHub Actions the run makes the boys and their temporary class (FTT_ASKSHARE_BOYS); locally they come from staging-test-boys.mjs.
const CI_BOYS = process.env.FTT_ASKSHARE_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_ASKSHARE_BOYS, 'utf8')) : null;
const boys: { id: string; name: string; passcode: string }[] = CI_BOYS ? CI_BOYS.boys : fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')).boys : [];
test.skip(!SITE || !teacher?.uid || boys.length < 2, 'Needs FTT_ASKSHARE_PREVIEW, the staging credentials file and 2 fictional boys.');
test.setTimeout(600000);
test.use({ actionTimeout: 60000 });

let CLASS = CI_BOYS?.classId || '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use the temporary class only.');
const OWN_CLASS = !CI_BOYS;
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { if (!OWN_CLASS) return; CLASS = helper('create', '--name', 'ask-share', '--teacher', teacher.uid, ...boys.slice(0, 2).flatMap(b => ['--student', b.id])).split(/\s+/).pop()!; });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS && OWN_CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

const shareBtnShown = (p: Page) => p.evaluate(() => { const h = document.getElementById('fttActivityScreenShare'); return !!h && getComputedStyle(h).display !== 'none' && h.getBoundingClientRect().width > 0; });
// What a real tab switch does on the boy's page: the tab he leaves is hidden and unfocused, the tab he opens is visible and focused.
const looking = (p: Page, yes: boolean) => p.evaluate(yes => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (yes ? 'visible' : 'hidden') });
  document.hasFocus = () => yes;
  document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event(yes ? 'focus' : 'blur'));
}, yes);

test('Share My Screen is hidden until asked; one tile per boy follows his focused tab', async ({ browser }) => {
  const mkCtx = async () => { const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx); return ctx; };
  const newPage = async (ctx: BrowserContext) => { const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };

  const tctx = await mkCtx(); const t = await newPage(tctx);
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
  const ctxA = await mkCtx(), ctxB = await mkCtx();
  const a1 = await newPage(ctxA), b = await newPage(ctxB);
  await signIn(a1, boys[0]); await signIn(b, boys[1]);
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 180000 }).toBeGreaterThanOrEqual(2);

  // The teacher opens Student Screens. Nobody asked anybody: no boy has a Share My Screen button.
  await t.getByRole('button', { name: /^Student Screens/ }).click();
  await expect.poll(() => t.locator('.board-tile').count(), { timeout: 60000 }).toBe(2);
  await expect.poll(() => t.evaluate(() => document.querySelectorAll('.board-tile .board-mirror .replayer-wrapper').length), { timeout: 90000 }).toBe(2);
  await t.waitForTimeout(6000);
  expect(await shareBtnShown(a1), 'boy A has no Share My Screen button before he is asked').toBe(false);
  expect(await shareBtnShown(b), 'boy B has no Share My Screen button before he is asked').toBe(false);
  await shot(t, 'teacher-student-screens-tiles-with-ask-buttons');
  await shot(a1, 'boy-A-no-share-button-by-default');

  // Ask one boy only (the first tile's button), then see which boy it was.
  expect(await t.locator('.board-ask:visible').count(), 'every tile has an Ask to share button').toBe(2);
  const askBtn = t.locator('.board-ask:visible').first();
  const askedName = (await askBtn.evaluate(el => (el.closest('.board-tile')!.querySelector('.board-name') as HTMLElement).textContent || '')).toLowerCase();
  const askedIsA = askedName.includes(boys[0].name.toLowerCase());
  await askBtn.click();
  await expect(askBtn).toHaveText(/Stop asking/);
  const asked = askedIsA ? a1 : b, other = askedIsA ? b : a1;
  await expect.poll(() => shareBtnShown(asked), { timeout: 20000 }).toBe(true);
  expect(await shareBtnShown(other), 'the other boy still has no button').toBe(false);
  await shot(t, 'teacher-asked-one-boy-button-says-Stop-asking');
  await shot(asked, 'asked-boy-sees-Share-My-Screen');
  await shot(other, 'other-boy-still-no-button');

  // A clear prompt, not just a small corner button: "Your teacher asked you to share your screen" with a Share button, within seconds.
  const dialog = (p: Page) => p.locator('#fttAskShareDialog:visible');
  await expect(dialog(asked), 'the asked boy sees a clear prompt').toContainText('Your teacher asked you to share your screen', { timeout: 20000 });
  await expect(dialog(asked).getByRole('button', { name: /Share my screen/i }), 'the prompt has a Share button').toBeVisible();
  expect(await dialog(other).count(), 'the other boy is not prompted').toBe(0);
  await shot(asked, 'asked-boy-sees-clear-prompt-with-Share-button');
  // He reloads the page (a reconnect): the teacher's page repeats the ask, so the prompt comes back by itself.
  await asked.reload();
  await expect(dialog(asked), 'after a reload the prompt comes back').toContainText('Your teacher asked you to share your screen', { timeout: 40000 });
  await shot(asked, 'after-reload-prompt-is-back');
  // "Not now" closes it; the small corner button stays.
  await dialog(asked).getByRole('button', { name: /Not now/i }).click();
  await expect(dialog(asked)).toHaveCount(0);
  expect(await shareBtnShown(asked), 'the corner Share button is still there after Not now').toBe(true);

  // Stop asking: the button goes away again.
  await askBtn.click();
  await expect(askBtn).toHaveText(/Ask to share/);
  await expect.poll(() => shareBtnShown(asked), { timeout: 40000 }).toBe(false);
  await shot(asked, 'after-Stop-asking-button-hidden-again');
  expect(await dialog(asked).count(), 'the prompt is gone after Stop asking').toBe(0);

  // Two tabs: boy A opens a second sols.tools tab on a different page.
  const a2 = await newPage(ctxA);
  await signIn(a2, boys[0]);
  await a2.goto(SITE + '/class-gallery/index.html', { waitUntil: 'domcontentloaded' });
  const mark = (p: Page, text: string, color: string) => p.evaluate(({ text, color }) => { const d = document.createElement('div'); d.id = 'tabMark'; d.textContent = text; d.style.cssText = 'position:fixed;left:30%;top:40%;font:700 40px sans-serif;background:' + color + ';padding:10px;z-index:5'; document.body.appendChild(d); }, { text, color });
  await mark(a2, 'TAB-TWO-GALLERY', '#c8f7c5');
  await mark(a1, 'TAB-ONE-HOME', '#ffeb3b');
  // A canvas game on tab 1 (drawn before the teacher's tile starts): its picture must reach the tile, not a black box.
  await a1.evaluate(() => { const c = document.createElement('canvas'); c.id = 'gameCanvas'; c.width = 300; c.height = 200; c.style.cssText = 'position:fixed;right:20px;top:120px;width:300px;height:200px;z-index:4'; document.body.appendChild(c); const x = c.getContext('2d'); let n = 0; setInterval(() => { n++; x.fillStyle = n % 2 ? '#d32f2f' : '#1976d2'; x.fillRect(0, 0, 300, 200); x.fillStyle = '#fff'; x.fillRect(20 + (n % 10) * 20, 80, 40, 12); }, 200); });
  const marks = () => t.evaluate(() => Array.from(document.querySelectorAll('.board-tile .board-mirror iframe')).map(f => { try { return (f as HTMLIFrameElement).contentDocument?.body.innerText || ''; } catch { return ''; } }).join('|'));
  const tabsLabel = () => t.locator('.board-tile .board-name').allTextContents();

  // He looks at tab 1 (home): the tile shows tab 1.
  await looking(a2, false); await looking(a1, true); await a1.bringToFront();
  await expect.poll(() => tabsLabel().then(l => l.some(x => /2 tabs open/.test(x))), { timeout: 40000 }).toBe(true);
  expect(await t.locator('.board-tile').count(), 'still one tile per boy').toBe(2);
  await t.waitForTimeout(8000);
  console.log('DIAG', JSON.stringify(await t.evaluate(() => Array.from((window as any).ClassPointerBridge.presence().values()).map((p: any) => ({ id: p.id, sid: p.studentId, act: p.activity, look: p.lookAt, lvl: p.mirrorLevel, open: p.connection?.open }))), null, 0), JSON.stringify(await t.evaluate(() => (window as any).ClassPointerLiveMirror?.stats?.())));
  console.log('A1', await a1.evaluate(() => [document.visibilityState, document.hasFocus(), JSON.stringify((window as any).ClassPointerLiveMirrorStudent?.state?.())].join(' ')), 'A2', await a2.evaluate(() => [document.visibilityState, document.hasFocus(), JSON.stringify((window as any).ClassPointerLiveMirrorStudent?.state?.())].join(' ')));
  await expect.poll(marks, { timeout: 40000 }).toMatch(/TAB-ONE-HOME/);
  expect(await marks()).not.toMatch(/TAB-TWO-GALLERY/);
  await expect.poll(() => t.evaluate(() => Array.from(document.querySelectorAll('.board-tile .board-mirror iframe')).some(f => { try { return Array.from((f as HTMLIFrameElement).contentDocument!.querySelectorAll('canvas')).some(c => /data:image/.test((c as HTMLElement).style.backgroundImage)); } catch { return false; } })), { timeout: 40000, message: 'the canvas game shows on his tile' }).toBe(true);
  await shot(t, 'two-tabs-tile-shows-tab-he-is-looking-at-TAB-ONE');

  // He switches to tab 2 (gallery): the same tile switches to tab 2.
  await looking(a1, false); await looking(a2, true); await a2.bringToFront();
  await expect.poll(marks, { timeout: 40000 }).toMatch(/TAB-TWO-GALLERY/);
  expect(await marks()).not.toMatch(/TAB-ONE-HOME/);
  expect(await t.locator('.board-tile').count(), 'still one tile per boy after the switch').toBe(2);
  expect((await tabsLabel()).some(x => /2 tabs open/.test(x))).toBe(true);
  await shot(t, 'he-switched-tabs-tile-now-shows-TAB-TWO');
  // 2026-12-09 regressions: no second "Reconnecting" tile for the tab he left, the picture is not blank, and the tile buttons never overlap.
  await t.waitForTimeout(4000);
  expect(await t.locator('.board-tile').count(), 'no extra tile for the tab he left').toBe(2);
  expect(await t.locator('.board-tile .board-held-tag:visible').count(), 'no "Reconnecting" tile').toBe(0);
  expect(await marks(), 'his tile is not blank').toMatch(/TAB-TWO-GALLERY/);
  const overlaps = await t.evaluate(() => Array.from(document.querySelectorAll('.board-tile')).map(tile => {
    const boxes = ['.board-ask', '.board-extra', '.board-block', '.board-stop-x'].map(sel => tile.querySelector(sel) as HTMLElement | null).filter(el => el && !el.hidden && el.getClientRects().length).map(el => el!.getBoundingClientRect());
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const x = boxes[i], y = boxes[j];
      if (x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom) return true;
    }
    return false;
  }));
  expect(overlaps.some(Boolean), 'Ask to share and the other tile buttons do not overlap').toBe(false);

  // Closing tab 2 drops the note and keeps one tile each.
  await a2.close();
  await expect.poll(() => tabsLabel().then(l => l.some(x => /tabs open/.test(x))), { timeout: 40000 }).toBe(false);
  expect(await t.locator('.board-tile').count()).toBe(2);
  await shot(t, 'tab-closed-note-gone-still-one-tile-each');
});
