import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// One real-browser run per grade (B2 through B8). Each grade gets a Morning + Afternoon pair of temporary fictional classes that share
// the same fictional boy, like the real classes do. The class's own teacher opens Class Pointer, shows a whiteboard to students and
// sends a poll; the boy must join, see the whiteboard AND the poll, answer, and show up on the teacher's screen with his answer.
// Everything is deleted afterwards. Runs in temporary classes on a fun-torah-tools-staging preview only.
//   FTT_GRADES_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
//   FTT_GRADES=2,3,4,5,6,7,8   (optional)
const SITE = String(process.env.FTT_GRADES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_GRADES_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_GRADES_SHOTS || path.join('staging-results', 'every-grade-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const GRADES = String(process.env.FTT_GRADES || '2,3,4,5,6,7,8').split(',').map(s => s.trim()).filter(Boolean);
const credentials = loadCredentials();
type Adult = { role: string; email: string; password: string; uid?: string; classId?: string };
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as Adult | undefined;
const student = credentials?.studentAccounts.find(a => a.classId === 'TEST-ALEF' && a.name === 'Test Student A1');
test.skip(!SITE || !teacher?.uid || !student, 'Needs FTT_GRADES_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(300000);

const made: string[] = [];
const contexts: BrowserContext[] = [];
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
const make = (name: string) => { const id = helper('create', '--name', name, '--student', 'test_student_alef', '--teacher', teacher!.uid!).split(/\s+/).pop()!; made.push(id); return id; };
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  for (const id of made) { try { helper('delete', id); } catch { console.error('Could not delete the temporary class ' + id); } }
});

const lessonShown = (page: Page) => page.evaluate(() => {
  const overlay = document.getElementById('fttTeacherLessonOverlay');
  return !!overlay && getComputedStyle(overlay).display !== 'none' && overlay.getBoundingClientRect().width > 0;
});

for (const g of GRADES) {
  test(`B${g}: teacher shares a whiteboard and sends a poll; the boy connects, sees both and shows up on the teacher's screen`, async ({ browser }) => {
    n = Number(g) * 10;
    const am = make(`b${g}-am`);
    make(`b${g}-pm`);   // the same boy also belongs to the afternoon class, like the real two-class boys
    const mk = async (w: number, h: number) => { const ctx = await browser.newContext({ viewport: { width: w, height: h } }); contexts.push(ctx); const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
    const t = await mk(1400, 900);
    await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
    await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
    await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher!.email, password: teacher!.password });
    await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${am}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
    await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

    const s = await mk(1100, 850);
    await s.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
    await s.locator('#studentNameInput').fill(student!.name);
    await s.locator('#classPinInput').fill(student!.passcode);
    await s.locator('#studentSignInBtn').click();
    const pick = s.getByRole('button', { name: 'Temp Test ' + am.slice(5), exact: true });
    await pick.or(s.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible()) await pick.click();
    await expect(s.locator('#studentBar')).toBeVisible({ timeout: 45000 });

    // He shows up on the teacher's screen.
    await expect(t.getByText(/^[1-9]\d* of \d+ joined/)).toBeVisible({ timeout: 150000 });
    await shot(t, `b${g}-teacher-sees-boy-joined`);

    // Whiteboard: opened privately, then shown to students; the boy must see it.
    await t.locator('[data-source="openWhiteboard"]').click();
    await expect(t.locator('[data-action="quick-stop"]')).toContainText('Show to students', { timeout: 30000 });
    await t.locator('[data-action="quick-stop"]').click();
    await expect(t.locator('[data-action="quick-stop"]')).toContainText('Stop sharing');
    await expect.poll(() => lessonShown(s), { timeout: 90000 }).toBe(true);
    await shot(s, `b${g}-boy-sees-the-whiteboard`);

    // Poll: the boy must see it, answer, and his answer must appear on the teacher's screen.
    await t.getByRole('button', { name: /Poll/ }).click();
    await t.getByRole('button', { name: 'Send', exact: true }).click();
    const yes = s.getByRole('button', { name: '👍 Yes', exact: true });
    await expect(yes).toBeVisible({ timeout: 60000 });
    await shot(s, `b${g}-boy-sees-the-poll`);
    await yes.click();
    await expect(s.getByText('✅ You picked: 👍 Yes', { exact: true })).toBeVisible({ timeout: 30000 });
    await expect(t.locator('dialog.cp-poll .cp-poll-roster li', { hasText: student!.name })).toContainText('Yes', { timeout: 30000 });
    await shot(t, `b${g}-teacher-sees-the-boys-answer`);
  });
}
