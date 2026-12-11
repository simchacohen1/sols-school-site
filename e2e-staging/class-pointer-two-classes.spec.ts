import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// The B5 case of 2 Dec: the boys belong to TWO classes (B5 Morning and B5 Afternoon). A leftover lead lesson in the other class
// (teacher page gone, or frozen) must not keep a boy away from the live lesson of the class that is teaching now.
// Runs in the session's OWN two temporary classes (scripts/staging-test-class.mjs), fictional accounts only.
//   FTT_TWOCLASS_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_TWOCLASS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TWOCLASS_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_TWOCLASS_SHOTS || path.join('staging-results', 'two-class-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
type Adult = { role: string; email: string; password: string; uid?: string; classId?: string };
const owner = credentials?.adultAccounts.find(a => a.role === 'owner') as Adult | undefined;
const teacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as Adult | undefined;
const studentAccount = credentials?.studentAccounts.find(a => a.classId === 'TEST-ALEF' && a.name === 'Test Student A1');
test.skip(!SITE || !owner?.uid || !teacher?.uid || !studentAccount, 'Needs FTT_TWOCLASS_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(300000);

let MORNING = '', AFTERNOON = '';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
const make = (name: string) => helper('create', '--name', name, '--student', 'test_student_alef', '--teacher', teacher!.uid!).split(/\s+/).pop()!;
// In CI the workflow's own temporary class (FTT_TWOCLASS_CLASS) is the morning class; only the second class is made here
// (with the staging owner's ID token the workflow passes, no gcloud) and only that one is deleted here.
const CI_CLASS = process.env.FTT_TWOCLASS_CLASS || '';
test.beforeAll(() => { MORNING = CI_CLASS || make('twoclass-am'); AFTERNOON = make('twoclass-pm'); });
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  for (const id of [CI_CLASS ? '' : MORNING, AFTERNOON]) if (id) { try { helper('delete', id); } catch { console.error('Could not delete the temporary class ' + id); } }
});

const BASE = 'b3Games/workspaces/b3-2026/classes';
const room = (c: string) => 'class-pointer-' + c.repeat(8) + '-1234-1234-1234-123456789abc';
async function ownerPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth && !!(window as any).firebase?.database, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: owner!.email, password: owner!.password });
  return page;
}
const wipe = (page: Page, cls: string) => page.evaluate(async ({ base, cls }) => { await (window as any).firebase.database().ref(`${base}/${cls}/classPointerSessions`).remove(); }, { base: BASE, cls });
// A lead lesson of the OTHER class whose teacher page no longer exists (nobody is registered under that room id).
const plantLead = (page: Page, cls: string, key: string, stamp: 'none' | 'frozen') => page.evaluate(async ({ base, cls, key, stamp, uid }) => {
  const fb = (window as any).firebase;
  const row: Record<string, unknown> = { roomId: key, teacherUid: uid, leadTeacher: true, createdAt: fb.database.ServerValue.TIMESTAMP, studentScreenSharing: false };
  if (stamp === 'frozen') { row.lastSeenAt = Date.now() - 600000; row.tabId = 'gone'; }
  await fb.database().ref(`${base}/${cls}/classPointerSessions/${key}`).set(row);
}, { base: BASE, cls, key, stamp, uid: teacher!.uid });

async function run(browser: Browser, stamp: 'none' | 'frozen', label: string) {
  const owner1 = await ownerPage(browser);
  await wipe(owner1, MORNING); await wipe(owner1, AFTERNOON);
  await plantLead(owner1, AFTERNOON, room('f'), stamp);
  // The owner (administrator: his lesson is not the lead rank) teaches the morning class.
  await owner1.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${MORNING}`, { waitUntil: 'domcontentloaded' });
  await expect(owner1.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  const sctx = await browser.newContext({ viewport: { width: 1100, height: 850 } });
  contexts.push(sctx);
  const boy = await sctx.newPage();
  boy.on('dialog', d => d.accept().catch(() => undefined));
  await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await boy.locator('#studentNameInput').fill(studentAccount!.name);
  await boy.locator('#classPinInput').fill(studentAccount!.passcode);
  await boy.locator('#studentSignInBtn').click();
  const pick = boy.getByRole('button', { name: 'Temp Test ' + MORNING.slice(5), exact: true });
  await pick.or(boy.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(boy.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  // The teacher sees the boy: he followed the live lesson of the morning class, not the leftover one in the afternoon class.
  await expect(owner1.getByText(/^[1-9]\d* of \d+ joined/)).toBeVisible({ timeout: 150000 });
  await shot(owner1, label + '-teacher-sees-boy-joined');
  await shot(boy, label + '-boy-connected');
  await wipe(owner1, MORNING); await wipe(owner1, AFTERNOON);
}

// The live B5 case: the other class's teacher page is ALIVE (an older lead lesson left open), and the owner opens the morning class
// afterwards. The boys must follow the lesson that was opened last.
test('an older, still-open lead lesson in the other class does not hold the boy away from the lesson opened last', async ({ browser }) => {
  const other = await browser.newContext({ viewport: { width: 1300, height: 800 } });
  contexts.push(other);
  const tPage = await other.newPage();
  tPage.on('dialog', d => d.accept().catch(() => undefined));
  await tPage.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await tPage.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await tPage.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: (teacher as any).email, password: (teacher as any).password });
  const admin = await ownerPage(browser);
  await wipe(admin, MORNING); await wipe(admin, AFTERNOON);
  // The afternoon class's own teacher (lead) opens a real lesson first and leaves it open.
  await tPage.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${AFTERNOON}`, { waitUntil: 'domcontentloaded' });
  await expect(tPage.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(async () => admin.evaluate(async ({ base, cls }) => Object.keys((await (window as any).firebase.database().ref(`${base}/${cls}/classPointerSessions`).once('value')).val() || {}).length, { base: BASE, cls: AFTERNOON }), { timeout: 60000 }).toBe(1);
  await admin.waitForTimeout(3000);
  // Then the owner (administrator) teaches the morning class.
  await admin.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${MORNING}`, { waitUntil: 'domcontentloaded' });
  await expect(admin.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(async () => admin.evaluate(async ({ base, cls }) => Object.keys((await (window as any).firebase.database().ref(`${base}/${cls}/classPointerSessions`).once('value')).val() || {}).length, { base: BASE, cls: MORNING }), { timeout: 60000 }).toBe(1);
  const sctx = await browser.newContext({ viewport: { width: 1100, height: 850 } });
  contexts.push(sctx);
  const boy = await sctx.newPage();
  boy.on('dialog', d => d.accept().catch(() => undefined));
  await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await boy.locator('#studentNameInput').fill(studentAccount!.name);
  await boy.locator('#classPinInput').fill(studentAccount!.passcode);
  await boy.locator('#studentSignInBtn').click();
  const pick = boy.getByRole('button', { name: 'Temp Test ' + AFTERNOON.slice(5), exact: true }).or(boy.getByRole('button', { name: 'Temp Test ' + MORNING.slice(5), exact: true }));
  await pick.or(boy.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.first().isVisible()) await pick.first().click();
  await expect(boy.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await expect(admin.getByText(/^[1-9]\d* of \d+ joined/)).toBeVisible({ timeout: 150000 });   // the owner (opened last) sees the boy
  await shot(admin, 'alive-older-lead-owner-sees-boy-joined');
  await shot(boy, 'alive-older-lead-boy-connected');
  await tPage.close();
  await wipe(admin, MORNING); await wipe(admin, AFTERNOON);
});

test('leftover lead lesson in the other class with no sign of life (old page copy): the boy still reaches the live lesson', async ({ browser }) => {
  await run(browser, 'none', 'stuck-no-stamp');
});
test('leftover lead lesson whose page stopped stamping: the boy goes straight to the live lesson', async ({ browser }) => {
  await run(browser, 'frozen', 'frozen-stamp');
});
