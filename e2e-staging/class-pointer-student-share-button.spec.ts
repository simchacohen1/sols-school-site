import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Live report 3 Dec ~3:15 pm: boys did not see the "Share My Screen" button at all. In the session's OWN temporary class, with the class's
// own teacher: the teacher turns on Student Screens, and the boy (home page and another page, three window sizes) must see the button,
// inside his window and not covered; while the teacher shows a whiteboard it stays visible but greyed with the reason, and it is usable again when he stops.
//   FTT_SHAREBTN_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_SHAREBTN_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHAREBTN_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHAREBTN_SHOTS || path.join('staging-results', 'share-button-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
type Adult = { role: string; email: string; password: string; uid?: string; classId?: string };
// The class's own teacher by default; FTT_SHAREBTN_TEACHER=owner runs it as the owner/administrator (his lesson is not the lead rank), like the live B3 WT lesson.
const classTeacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as Adult | undefined;
const teacher = (process.env.FTT_SHAREBTN_TEACHER === 'owner' ? credentials?.adultAccounts.find(a => a.role === 'owner') : classTeacher) as Adult | undefined;
const boy = credentials?.studentAccounts.find(a => a.classId === 'TEST-ALEF' && a.name === 'Test Student A1');
test.skip(!SITE || !teacher?.uid || !boy, 'Needs FTT_SHAREBTN_PREVIEW and the fictional staging credentials file.');
test.setTimeout(420000);

let CLASS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { CLASS = helper('create', '--name', 'share-btn', '--student', 'test_student_alef', '--teacher', classTeacher!.uid!).split(/\s+/).pop()!; });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

// The share button as the boy sees it: found by its words, its box, and whether anything covers its middle.
const shareState = (page: Page) => page.evaluate(() => {
  const all = Array.from(document.querySelectorAll('button')).filter(b => /Share My Screen/i.test(b.textContent || ''));
  const out = all.map(b => {
    const r = b.getBoundingClientRect(), cs = getComputedStyle(b);
    let chain = '', hidden = false; for (let e: HTMLElement | null = b as HTMLElement; e; e = e.parentElement) { const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden') { hidden = true; chain = (e.id || e.tagName) + ':' + c.display; break; } }
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, top = document.elementFromPoint(cx, cy);
    return { disabled: (b as HTMLButtonElement).disabled, text: (b.textContent || '').trim(), w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom, vw: window.innerWidth, vh: window.innerHeight, hidden, chain, covered: !!top && top !== b && !b.contains(top), coveredBy: top ? ((top as HTMLElement).id || top.tagName) : '' };
  });
  return out;
});

test('the Share My Screen button reaches the boy when the teacher allows sharing, at every window size, and comes back after a whiteboard', async ({ browser }) => {
  const mk = async (w: number, h: number) => { const ctx = await browser.newContext({ viewport: { width: w, height: h } }); contexts.push(ctx); const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const t = await mk(1400, 900);
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher!.email, password: teacher!.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

  const s = await mk(1366, 768);
  await s.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(s.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await s.locator('#studentNameInput').fill(boy!.name);
  await s.locator('#classPinInput').fill(boy!.passcode);
  await s.locator('#studentSignInBtn').click();
  const pick = s.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
  await pick.or(s.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(s.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await expect(t.getByText(/^[1-9]\d* of \d+ joined/)).toBeVisible({ timeout: 150000 });

  // The teacher allows student screen sharing.
  await t.getByRole('button', { name: /^Student Screens/ }).click();
  let states: any[] = [];
  const found = async () => { states = await shareState(s); return states.some(x => !x.hidden && x.w > 0); };
  try { await expect.poll(found, { timeout: 60000 }).toBe(true); }
  catch (e) { console.log('SHARE BUTTON STATES (never visible):', JSON.stringify(states), 'LINKSTATUS', JSON.stringify(await s.evaluate(() => (window as any).ClassPointerLinkStatus || null)), 'CONN', JSON.stringify(await s.evaluate(() => (window as any).ClassPointerConn?.state?.() || null))); await shot(s, 'button-never-appeared'); throw e; }
  console.log('SHARE BUTTON', JSON.stringify(states));
  await shot(s, 'boy-sees-share-button-1366');

  for (const [w, h] of [[1366, 768], [1024, 700], [800, 600]] as const) {
    await s.setViewportSize({ width: w, height: h }); await s.waitForTimeout(500);
    const st = (await shareState(s)).find(x => !x.hidden && x.w > 0);
    console.log('SIZE', w, h, JSON.stringify(st));
    expect(st, `the button exists at ${w}x${h}`).toBeTruthy();
    expect(st!.left >= -1 && st!.top >= -1 && st!.right <= w + 1 && st!.bottom <= h + 1, `inside the window at ${w}x${h}`).toBe(true);
    expect(st!.covered, `nothing covers it at ${w}x${h} (covered by ${st!.coveredBy})`).toBe(false);
    await shot(s, `boy-share-button-${w}`);
  }

  // The teacher shows a whiteboard: the button is meant to go away (the teacher's lesson comes first) and to return when he stops.
  await t.getByRole('button', { name: /^My Whiteboard/ }).click();
  await t.locator('[data-source="openWhiteboard"]').click();
  await t.locator('[data-action="quick-stop"]').click();
  await expect(t.locator('[data-action="quick-stop"]')).toContainText('Stop sharing');
  // The teacher's lesson comes first: the button stays on the screen but cannot be used, and says why.
  await expect.poll(async () => (await shareState(s)).some(x => !x.hidden && x.w > 0 && x.disabled), { timeout: 60000 }).toBe(true);
  await expect(s.getByText('Your teacher is showing the lesson right now')).toBeVisible();
  await shot(s, 'whiteboard-shown-button-greyed-with-reason');
  await t.locator('[data-action="quick-stop"]').click();
  await expect.poll(async () => (await shareState(s)).some(x => !x.hidden && x.w > 0 && !x.disabled), { timeout: 60000 }).toBe(true);
  await shot(s, 'whiteboard-stopped-button-usable-again');
});
