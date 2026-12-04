import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Class Pointer follows the shared class, Class Access page layout and banner, and "View as teacher" Posuk Practice.
// Runs on a staging preview of the branch with the session's OWN temporary fictional classes and fictional staging accounts.
//   FTT_CCA_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_CCA_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CCA_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_CCA_SHOTS || path.join('staging-results', 'class-choice-access-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
type Adult = { role: string; email: string; password: string; uid?: string; classId?: string };
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as Adult | undefined;
const owner = credentials?.adultAccounts.find(a => a.role === 'owner') as Adult | undefined;
test.skip(!SITE || !teacher?.uid || !owner, 'Needs FTT_CCA_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(420000);

let CLS_A = '', CLS_B = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
const make = (name: string) => helper('create', '--name', name, '--student', 'test_student_alef', '--teacher', teacher!.uid!).split(/\s+/).pop()!;
const contexts: BrowserContext[] = [];
test.beforeAll(() => { CLS_A = make('cca-a'); CLS_B = make('cca-b'); });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  for (const id of [CLS_A, CLS_B]) if (id) { try { helper('delete', id); } catch { console.error('Could not delete the temporary class ' + id); } }
});

const NAME = (id: string) => 'Temp Test ' + id.slice(5);

async function signedIn(browser: Browser, who: Adult, viewport = { width: 1300, height: 850 }) {
  const ctx = await browser.newContext({ viewport });
  contexts.push(ctx);
  const first = await ctx.newPage();
  first.on('dialog', d => d.accept().catch(() => undefined));
  await first.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await first.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await first.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: who.email, password: who.password });
  return { ctx, first };
}
async function open(ctx: BrowserContext, url: string) {
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  await page.goto(SITE + url, { waitUntil: 'domcontentloaded' });
  return page;
}

test('view as a teacher: Posuk Practice opens that teacher\'s page, read-only', async ({ browser }) => {
  const { ctx, first } = await signedIn(browser, owner!);
  await first.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await first.waitForFunction(() => !!(window as any).B3TeacherPreview && !!(window as any).firebase?.auth().currentUser, null, { timeout: 60000 });
  // The teacher exactly as the owner's "View as teacher" list names them (an invite or a teacher record).
  const entry = await first.evaluate(async cls => {
    const w = window as any; const api = w.B3SiteSettings;
    const access = await new Promise<any>(res => api.onAuthStateChanged((_u: any, _ok: any, a: any) => { if (a?.authorized) res(a); }));
    const list = await w.B3TeacherPreview.list(w.firebase.database(), api.workspaceId || 'b3-2026', access, w.firebase.auth().currentUser.uid);
    return list.find((t: any) => t.classIds.includes(cls)) || null;
  }, CLS_A);
  expect(entry, 'the temporary class is on a teacher the owner can view').toBeTruthy();
  // The owner already has a shared class (another one than the class being viewed), as in real life.
  await first.evaluate(cls => { const u = (window as any).firebase.auth().currentUser.uid; localStorage.setItem('b3TeacherClass:' + u, cls); localStorage.setItem('b3TeacherClass:*', cls); localStorage.setItem('b3TeacherClassLast:' + u, cls); localStorage.setItem('b3TeacherClassLast:*', cls); }, CLS_B);
  const home = await ctx.newPage();
  await home.goto(`${SITE}/teacher-home.html?previewTeacher=${encodeURIComponent(entry.id)}&previewType=${entry.type}&class=${CLS_A}`, { waitUntil: 'domcontentloaded' });
  await home.waitForTimeout(12000);
  await shot(home, 'view-as-home');
  home.on('console', m => { if (m.text().startsWith('PREVIEW-LINK')) console.log(m.text()); });
  await home.locator(`a[href*="class=${CLS_A}"][href*="tool=posuk-practice-scroll"]`).first().click();
  await home.waitForTimeout(20000);
  await shot(home, 'view-as-after-click');
  const page = await ctx.newPage();
  const links: string[] = [];
  await page.addInitScript(() => window.addEventListener('message', e => { if (e.data?.type === 'b3-teacher-preview-link') console.log('PREVIEW-LINK ' + e.data.href); }));
  page.on('console', m => { if (m.text().startsWith('PREVIEW-LINK')) links.push(m.text()); });
  await page.goto(`${SITE}/teacher-preview-tool.html?previewTeacher=${encodeURIComponent(entry.id)}&previewType=${entry.type}&class=${CLS_A}&tool=posuk-practice-scroll`, { waitUntil: 'domcontentloaded' });
  const viewer = page.locator('#viewer');
  await expect(viewer).toBeVisible({ timeout: 60000 });
  await page.waitForTimeout(6000);   // a page that wrongly sends itself away does it within seconds
  await expect(page.locator('#status')).toBeHidden();
  await expect(page.locator('#status')).not.toContainText('outside the selected tool');
  expect(links, 'the Posuk Practice teacher page never sends the preview to another page by itself').toEqual([]);
  const frame = page.frameLocator('#viewer');
  await expect(frame.locator('body')).toContainText(/Posuk|Chumash|Grade|Record/i, { timeout: 30000 });
  await shot(page, 'view-as-posuk-practice-opens');
  await first.close();
});

// Class Pointer: with no live lesson running it opens on the shared class, never on the class it used last.
test('Class Pointer opens on the shared class (not its last class) when no lesson is live', async ({ browser }) => {
  const { ctx, first } = await signedIn(browser, teacher!);
  const tag = (p: Page) => p.locator('#fttTeacherClassBtn .ftt-class-name');
  const switchTo = async (p: Page, id: string) => { await tag(p).click(); await p.locator('#fttTeacherClassMenu button', { hasText: NAME(id) }).click(); };
  const classOf = (p: Page) => new URL(p.url()).searchParams.get('class');
  const other = await open(ctx, `/weekly-quiz/teacher.html?class=${CLS_B}`);
  await expect(tag(other)).toHaveText(NAME(CLS_B), { timeout: 45000 });
  const home = await open(ctx, '/teacher-home.html');
  await expect(tag(home)).toHaveText(NAME(CLS_B), { timeout: 45000 });

  // Class Pointer used on B (its lesson opens by itself), then closed.
  const pointer1 = await open(ctx, `/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLS_B}`);
  await expect(pointer1.locator('#pointerClassChoice option:checked')).toHaveText(NAME(CLS_B), { timeout: 60000 });
  await pointer1.waitForTimeout(5000);
  await pointer1.close();   // the teacher closes the Class Pointer tab

  // Home is switched to A. Reopening Class Pointer from the home page (its Class Pointer button, then the tool tile) lands on A.
  await switchTo(other, CLS_A);
  await expect(tag(other)).toHaveText(NAME(CLS_A), { timeout: 45000 });
  await expect(tag(home)).toHaveText(NAME(CLS_A), { timeout: 45000 });
  const popupP = ctx.waitForEvent('page', { timeout: 30000 });
  await home.locator('button[aria-label="Open Class Pointer for the selected class"]:visible').first().click();
  const viaButton = await popupP;
  await viaButton.waitForURL(/class-pointer-prototype\//, { timeout: 60000 });
  await expect(viaButton.locator('#pointerClassChoice option:checked')).toHaveText(NAME(CLS_A), { timeout: 60000 });
  expect(classOf(viaButton)).toBe(CLS_A);
  await shot(viaButton, 'class-pointer-reopened-on-shared-class-A');
  await viaButton.evaluate(() => (document.getElementById('endClass') as HTMLButtonElement)?.click());
  await viaButton.close();

  const viaTile = await open(ctx, '/class-pointer-prototype/dashboard.html?teacher=1');
  await viaTile.waitForTimeout(15000);
  await viaTile.waitForURL(/classroom\.html/, { timeout: 60000 });
  expect(classOf(viaTile), 'the Teacher Tools tile opens Class Pointer on the shared class').toBe(CLS_A);
  await viaTile.evaluate(() => (document.getElementById('endClass') as HTMLButtonElement)?.click());
  await first.close();
});

// Class Access (owner sidebar panel): full width, and the banner and the tool list agree.
test('Class Access panel fills the page and its banner agrees with the tool list', async ({ browser }) => {
  const { ctx, first } = await signedIn(browser, owner!);
  const page = await open(ctx, '/admin.html?tab=access&panel=1');
  await expect(page.locator('.cp-status')).toBeVisible({ timeout: 60000 });
  const box = await page.locator('.cp-status').first().evaluate(el => { const r = el.closest('.cp-wrap')!.getBoundingClientRect(); return { x: r.x, width: r.width }; });
  const vw = page.viewportSize()!.width;
  expect(box!.width, 'the panel uses the width of the page, not a narrow strip').toBeGreaterThan(Math.min(640, vw - 80));
  expect(box!.x + box!.width / 2, 'and sits in the middle').toBeGreaterThan(vw / 2 - 150);
  await shot(page, 'class-access-full-width');
  const locked = await page.locator('.cp-status.locked').count();
  if (locked) {
    const stars = await page.locator('.cp-star.on').count();
    const openRows = await page.locator('.cp-toggle.open').count();
    expect(openRows, 'locked class: only ⭐ games may show Open').toBeLessThanOrEqual(stars);
  } else {
    expect(await page.locator('.cp-toggle', { hasText: 'Locked' }).count(), 'open class: no tool says Locked').toBe(0);
  }
  await first.close();
});
