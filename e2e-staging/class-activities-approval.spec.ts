import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { openUpload } from './class-activities-ui';
import { branchBuild } from './branch-build';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Class Activities, Teacher approval (issue #1630) on a staging preview, with the real sign-ins, database and rules. Fictional people only.
//   two boys of this run's own temporary class, its teacher, a teacher and a boy of another class.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="class-activities-approval.spec.ts" -f students=3
// Needs the staging classActivities function from this branch. Two real classes with one activity: e2e/class-activities-approval.spec.ts.
const SITE = String(process.env.FTT_ACTAPPROVAL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_ACTAPPROVAL_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_ACTAPPROVAL_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_ACTAPPROVAL_SHOTS || path.join('staging-results', 'class-activities-approval-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const [a1, a2, other] = ['Test Student A1', 'Test Student A2', 'Test Student B1'].map(n => credentials?.studentAccounts.find(s => s.name === n));
const adult = (cls: string) => credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === cls);
const contexts: BrowserContext[] = [], TITLE = 'Teacher approval sample';
let n = 0, id = '', teacher: Page, stranger: Page, boy1: Page, boy2: Page, outsider: Page, boy1Id = '';
const shot = async (page: Page, name: string) => { n += 1; await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
async function newPage(browser: Browser) { const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c); const p = await c.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; }
async function signIn(page: Page, s: { name: string; passcode: string }, label: string) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(s.name, { timeout: 30000 }); await page.locator('#classPinInput').fill(s.passcode); await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: label });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async b => {
  const auth = (window as any).firebase.auth(); await auth.authStateReady?.();
  for (let i = 0; !auth.currentUser && i < 100; i++) await new Promise(r => setTimeout(r, 100));
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await auth.currentUser.getIdToken() }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, body);
const inside = (p: Page) => p.frameLocator('iframe[sandbox]');
const open = async (p: Page, counts: string) => { await p.goto(`${SITE}/class-activities/view.html?id=${id}`, { waitUntil: 'domcontentloaded' }); await expect(inside(p).locator('#counts')).toHaveText(counts, { timeout: 60000 }); };
const send = async (p: Page, text: string) => { await inside(p).locator('#text').fill(text); await inside(p).locator('#send').click(); await expect(inside(p).locator('li', { hasText: text })).toBeVisible({ timeout: 30000 }); };
const list = async (p: Page) => { await p.goto(`${SITE}/class-activities/approvals.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' }); await expect(p.locator('#app')).toBeVisible({ timeout: 60000 }); };
const reach = (p: Page, write: boolean) => p.evaluate(async ([at, w]) => { const r = (window as any).firebase.database().ref(at); try { if (w) await r.set('approved'); else await r.once('value'); return 'allowed'; } catch { return 'refused'; } }, [`classActivityApprovals/b3-2026/${CLASS}/${id}/students/${boy1Id}` + (write ? '/x/status' : ''), write] as const);

test.describe.configure({ mode: 'serial' });
test.setTimeout(4 * 60 * 1000);
test.skip(!SITE || !CLASS || !a1 || !a2 || !other || !adult('TEST-ALEF') || !adult('TEST-BEIS'), 'NOT VERIFIED: run on GitHub with students=3');

test.beforeAll(async ({ browser: plain }) => {
  const browser = await branchBuild(plain, SITE); // no free preview place: this branch's own pages on the main staging address
  [teacher, stranger, boy1, boy2, outsider] = await Promise.all([1, 2, 3, 4, 5].map(() => newPage(browser)));
  await signInAdult(teacher, adult('TEST-ALEF')!, SITE); await signInAdult(stranger, adult('TEST-BEIS')!, SITE);
  await Promise.all([signIn(boy1, a1!, 'Temp Test ' + CLASS.slice(5)), signIn(boy2, a2!, 'Temp Test ' + CLASS.slice(5)), signIn(outsider, other!, 'Test Class Beis')]);
  boy1Id = await boy1.evaluate(async () => (await (window as any).firebase.auth().currentUser.getIdTokenResult()).claims.b3StudentId);
});
test.afterAll(async () => { try { if (id) await call(teacher, { action: 'delete', id }); } finally { for (const c of contexts) await c.close(); } });

test('1. the teacher uploads it, a boy sends two acts, and they are there after a refresh', async () => {
  await teacher.goto(`${SITE}/class-activities/teacher.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 }); await openUpload(teacher);
  await teacher.locator('#title').fill(TITLE); await teacher.locator('#file').setInputFiles(path.join(__dirname, 'fixtures', 'class-activity-approval.html')); await teacher.locator('#upload').click();
  await expect(teacher.locator('#uploadErr')).toContainText('Uploaded', { timeout: 45000 });
  id = (await call(teacher, { action: 'mine' })).data.activities.find((a: any) => a.name === TITLE && a.classIds.includes(CLASS)).id;
  await open(boy1, '0 approved, 0 waiting, 0 sent back');
  await send(boy1, 'I helped my brother clean up'); await send(boy1, 'I shared my snack');
  await open(boy1, '0 approved, 2 waiting, 0 sent back'); await shot(boy1, 'boy-two-waiting');
  await open(boy2, '0 approved, 0 waiting, 0 sent back');
});
test('2. the teacher approves one and sends one back; the boy sees both answers', async () => {
  await list(teacher); await expect(teacher.locator('.item')).toHaveCount(2); await shot(teacher, 'teacher-waiting');
  // The site's Report a bug button has its own strip: never on the list.
  const bug = teacher.locator('#b3-report-bug-root'); await expect(bug).toBeVisible();
  const at = (await bug.boundingBox())!, box = (await teacher.locator('#list').boundingBox())!;
  expect(at.y >= box.y + box.height || at.x + at.width <= box.x || at.x >= box.x + box.width || at.y + at.height <= box.y).toBe(true);
  await teacher.locator('.item', { hasText: 'clean up' }).getByRole('button', { name: '✓ Approve' }).click();
  await expect(teacher.locator('[data-tab=approved]')).toHaveText('Approved (1)', { timeout: 30000 });
  await open(boy1, '1 approved, 1 waiting, 0 sent back'); await shot(boy1, 'boy-one-approved');
  await teacher.getByRole('button', { name: 'Send back' }).click(); await teacher.locator('.back input').fill('With whom?'); await teacher.locator('.back').getByRole('button', { name: 'Send back' }).click();
  await expect(teacher.locator('[data-tab=sent_back]')).toHaveText('Sent back (1)', { timeout: 30000 });
  await open(boy1, '1 approved, 0 waiting, 1 sent back'); await expect(inside(boy1).locator('li[data-status=sent_back]')).toContainText('With whom?'); await shot(boy1, 'boy-sent-back');
  await inside(boy1).getByRole('button', { name: 'Fix' }).click(); await send(boy1, 'I shared my snack with Ben'); await open(boy1, '1 approved, 1 waiting, 0 sent back');
});
test('3. another class and a boy cannot read or approve, and no browser reaches the records', async () => {
  const e = (await call(boy1, { action: 'approvalState', id })).data.entries.find((x: any) => x.status === 'pending');
  const body = { action: 'approvalDecide', classId: CLASS, id, studentId: boy1Id, entryId: e.id, rev: e.rev, decision: 'approve' };
  for (const p of [stranger, boy1, boy2, outsider]) { expect((await call(p, body)).status).toBe(403); expect((await call(p, { action: 'approvals', classId: CLASS })).status).toBe(403); }
  const no = await call(outsider, { action: 'approvalSubmit', id, entry: { id: 'x', date: e.date, category: '', text: 'x' } }); expect([no.status, no.data.reason]).toEqual([404, 'not_available']);
  for (const p of [boy1, boy2, teacher, stranger]) { expect(await reach(p, false)).toBe('refused'); expect(await reach(p, true)).toBe('refused'); }
  expect((await call(boy1, { action: 'approvalState', id })).data.counts).toEqual({ pending: 1, approved: 1, sentBack: 0 });
});
test('4. the same click twice is one approval; the page fits and nothing overlaps', async () => {
  const e = (await call(boy1, { action: 'approvalState', id })).data.entries.find((x: any) => x.status === 'pending'), body = { action: 'approvalDecide', classId: CLASS, id, studentId: boy1Id, entryId: e.id, rev: e.rev, decision: 'approve' };
  const both = await Promise.all([call(teacher, body), call(teacher, body)]);
  expect(both.map(r => r.status)).toEqual([200, 200]); expect(both.filter(r => r.data.changed)).toHaveLength(1);
  await list(teacher); await teacher.locator('[data-tab=approved]').click(); await expect(teacher.locator('.item')).toHaveCount(2); await shot(teacher, 'teacher-approved');
  expect(await overlapsAtEverySize(teacher)).toEqual([]);
});
