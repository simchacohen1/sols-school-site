import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// 1) Owner "view as teacher": every tool Teacher Home links to opens (no "Invalid teacher preview link"), incl. Multiplayer.
// 2) A regular teacher turns single arcade games on/off for his own class, and the choice sticks.
// Uses the session's OWN temporary fictional class and the fictional staging accounts only.
//   FTT_TPM_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app  FTT_STAGING_CREDENTIALS_FILE=<ignored credentials file>
const SITE = String(process.env.FTT_TPM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TPM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_TPM_SHOTS || path.join('staging-results', 'teacher-preview-multiplayer-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
type Adult = { role: string; email: string; password: string; uid?: string; classId?: string };
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as Adult | undefined;
const owner = credentials?.adultAccounts.find(a => a.role === 'owner') as Adult | undefined;
test.skip(!SITE || !teacher?.uid || !owner, 'Needs FTT_TPM_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(420000);

let CLS = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
const contexts: BrowserContext[] = [];
test.beforeAll(() => { CLS = helper('create', '--name', 'tpm', '--student', 'test_student_alef', '--teacher', teacher!.uid!).split(/\s+/).pop()!; });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLS) { try { helper('delete', CLS); } catch { console.error('Could not delete the temporary class ' + CLS); } }
});

async function signedIn(browser: Browser, who: Adult) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: who.email, password: who.password });
  return { ctx, page };
}

test('owner view-as: every tool Teacher Home links to opens, Multiplayer shows the read-only summary', async ({ browser }) => {
  const { ctx, page: first } = await signedIn(browser, owner!);
  await first.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await first.waitForFunction(() => !!(window as any).B3TeacherPreview && !!(window as any).firebase?.auth().currentUser, null, { timeout: 60000 });
  // Give the temporary class the Multiplayer grant (as Class Access does) and read the teacher as the owner's list names them.
  const entry = await first.evaluate(async cls => {
    const w = window as any, api = w.B3SiteSettings, ws = api.workspaceId || 'b3-2026';
    await w.firebase.database().ref('b3Games/workspaces/' + ws + '/classes/' + cls + '/toolGrants/multiplayer-center').set(true);
    const access = await new Promise<any>(res => api.onAuthStateChanged((_u: any, _ok: any, a: any) => { if (a?.authorized) res(a); }));
    const list = await w.B3TeacherPreview.list(w.firebase.database(), ws, access, w.firebase.auth().currentUser.uid);
    return list.find((t: any) => t.classIds.includes(cls)) || null;
  }, CLS);
  expect(entry, 'the temporary class is on a teacher the owner can view').toBeTruthy();
  const open = async (tool: string) => {
    const page = await ctx.newPage();
    await page.goto(`${SITE}/teacher-preview-tool.html?previewTeacher=${encodeURIComponent(entry.id)}&previewType=${entry.type}&class=${CLS}&tool=${tool}`, { waitUntil: 'domcontentloaded' });
    return page;
  };
  // Multiplayer: the page that said "Invalid teacher preview link."
  const mp = await open('multiplayer-center');
  await expect(mp.locator('#status')).toContainText('Multiplayer arcade (read-only)', { timeout: 60000 });
  await expect(mp.locator('#status')).not.toContainText('Invalid teacher preview link');
  await expect(mp.locator('#status')).toContainText('turned on for this class');
  await shot(mp, 'view-as-multiplayer-summary');
  // Every tool id Teacher Home can link to is accepted (the grant check may still say "not enabled", but never "Invalid").
  const ids = await first.evaluate(() => { const R = (window as any).B3HomeToolRegistry; const out: string[] = []; R.groups.forEach((g: any) => g.tiles.forEach((t: any) => out.push(t.id))); return [...new Set(out)]; });
  for (const id of ids) {
    const page = await open(id);
    await page.waitForTimeout(2500);
    await expect(page.locator('#status'), id + ' must not be an invalid preview link').not.toContainText('Invalid teacher preview link');
    await page.close();
  }
  await first.close();
});

// Retired: the per-game on/off box was replaced by the 'What can the boys use?' panel (see arcade-everything-closed.spec.ts).
test.skip('regular teacher: turns single arcade games on or off for the class, and it sticks', async ({ browser }) => {
  const { ctx, page: first } = await signedIn(browser, teacher!);
  await first.goto(`${SITE}/multiplayer/index.html?class=${CLS}`, { waitUntil: 'domcontentloaded' });
  const panel = first.locator('#gameSwitchesSettings');
  await expect(panel).toBeVisible({ timeout: 90000 });
  await expect(first.locator('#gameLockBtn')).toBeVisible();
  const box = panel.locator('input[data-game="tic-tac-toe"]');
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect(panel.locator('#gameSwitchesStatus')).toContainText('1 game(s) are off', { timeout: 30000 });
  await shot(first, 'teacher-switches-one-game-off');
  await first.reload({ waitUntil: 'domcontentloaded' });
  await expect(panel.locator('input[data-game="tic-tac-toe"]')).not.toBeChecked({ timeout: 90000 });
  await panel.locator('#switchAllOn').click();
  await expect(panel.locator('#gameSwitchesStatus')).toContainText('All games are on', { timeout: 30000 });
  await ctx.close();
});
