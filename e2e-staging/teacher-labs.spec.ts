import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Teacher Labs, end to end on a staging preview, fictional accounts and the run's OWN temporary class only:
//   owner makes the TEST-ALEF teacher a builder -> he uploads a tool (several files) on his upload page -> it is closed for the boys
//   -> he opens it in 🔒 -> two boys of his class see the tile and use it (saves through the helper, each boy only his own)
//   -> he sees both boys' work in the tool -> a boy of another class sees nothing and cannot open it -> the tool cannot reach
//   the database, cookies, storage or the page around it -> he replaces it, then deletes it. The owner can remove any lab tool;
//   another builder teacher cannot touch his.
// FTT_LABS_PREVIEW = the preview address, FTT_LABS_CLASS = the temporary class (TEST-...), credentials from the usual secret/file.
// Run it with FRESH boys (workflow input students=5, which sets FTT_LABS_BOYS): boys who are only in this run's class. The fixed
// boys A1/A2 are also in every other session's temporary class, and a boy in several classes is moved by the home page into the
// class that has a live lesson; another session's live Class Pointer lesson then pulled A1 out of this run's class (and its
// class was deleted a moment later: "You are not in this class"). Fresh boys cannot be pulled away.
const SITE = String(process.env.FTT_LABS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LABS_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_LABS_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_LABS_BOYS, 'utf8')) as { classId: string; className: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_LABS_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const FN = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/teacherLabs';
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const LAB = 'ci-alef';
const SHOTS = process.env.FTT_LABS_SHOTS || path.join('staging-results', 'teacher-labs-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const FIX = path.join(__dirname, 'fixtures', 'lab-tool');
const credentials = loadCredentials();
// The boys of this run's class: fresh ones (only in this class, so no other class's lesson can take them), else the fixed A1/A2.
const alef = FRESH ? FRESH.boys.slice(0, 2) : (credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || []);
// A fresh boy is in one class only, so he gets no class picker at sign-in.
const BOY_LABEL: string | null = FRESH ? null : CLASS_LABEL;
const beis = credentials?.studentAccounts.find(s => s.classId === 'TEST-BEIS');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const otherTeacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-BEIS');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

const contexts: BrowserContext[] = [];
async function newPage(browser: Browser, width = 1366, height = 768) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signInStudent(page: Page, s: { name: string; passcode: string }, label: string | null) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(s.name);
  await page.locator('#classPinInput').fill(s.passcode);
  await page.locator('#studentSignInBtn').click();
  if (label) {
    const pick = page.getByRole('button', { name: label });
    await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
    if (await pick.isVisible()) await pick.click();
  }
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
// The server call the pages make, from inside a signed-in page.
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async ([url, b]) => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch(url as string, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, [FN, body] as const);

let boy1: Page, boy2: Page, other: Page, teacher: Page, owner: Page, otherTeacher: Page;
let teacherUid = '', otherTeacherUid = '';
let toolId = '';
let item = '';

test.describe.configure({ mode: 'serial' });
test.setTimeout(4 * 60 * 1000);
test.skip(!!process.env.CI && !FRESH, 'NOT VERIFIED: on GitHub run this spec with students=5 (fresh boys), see the note at the top');
test.skip(!SITE || !CLASS || alef.length < 2 || !beis || !teacherAccount || !ownerAccount || !otherTeacherAccount, 'NOT VERIFIED: set FTT_LABS_PREVIEW, FTT_LABS_CLASS and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser); owner = await newPage(browser); otherTeacher = await newPage(browser);
  boy1 = await newPage(browser); boy2 = await newPage(browser); other = await newPage(browser, 1100, 800);
  await signInAdult(teacher, teacherAccount!, SITE);
  await signInAdult(owner, ownerAccount!, SITE);
  await signInAdult(otherTeacher, otherTeacherAccount!, SITE);
  otherTeacherUid = await otherTeacher.evaluate(() => (window as any).firebase.auth().currentUser.uid);
  teacherUid = await teacher.evaluate(() => (window as any).firebase.auth().currentUser.uid);
  // Start clean: tools an earlier (failed) run left behind.
  const before = await call(teacher, { action: 'mine' });
  for (const t of before.data.tools || []) await call(teacher, { action: 'delete', id: t.id });
});
test.afterAll(async () => {
  try {
    if (teacher) { const mine = await call(teacher, { action: 'mine' }); for (const t of mine.data.tools || []) await call(teacher, { action: 'delete', id: t.id }); }
    if (owner && teacherUid) await call(owner, { action: 'setBuilder', uid: teacherUid, on: false });
    if (owner && otherTeacherUid) await call(owner, { action: 'setBuilder', uid: otherTeacherUid, on: false });
    // The boys' saved lab work in this temporary class (only an admin token may clear it).
    if (process.env.ACCESS_TOKEN && CLASS) await fetch(`${DB}/labWork/b3-2026/${CLASS}.json`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + process.env.ACCESS_TOKEN } });
  } finally { for (const c of contexts) await c.close(); }
});

test('1. a teacher who is not a builder has no upload page', async () => {
  await call(owner, { action: 'setBuilder', uid: teacherUid, on: false });
  await teacher.goto(SITE + '/labs/manage.html', { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#msg')).toBeVisible({ timeout: 45000 });
  await expect(teacher.locator('#app')).toBeHidden();
  const r = await call(teacher, { action: 'upload', name: 'x', classIds: [CLASS], html: '<!DOCTYPE html><p>x</p>' });
  expect(r.status).toBe(403);
  await shot(teacher, 'not-a-builder-no-upload');
});

test('2. the owner makes him a builder in Owner Admin; only the owner may', async () => {
  const refused = await call(teacher, { action: 'setBuilder', uid: teacherUid, on: true, lab: LAB });
  expect(refused.status).toBe(403);
  const r = await call(owner, { action: 'setBuilder', uid: teacherUid, on: true, lab: LAB });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  await owner.goto(SITE + '/owner-admin.html', { waitUntil: 'domcontentloaded' });
  // Owner Admin may show inside the teacher frame: work in whichever frame holds the Owner Admin page.
  let admin = owner.mainFrame();
  await expect.poll(() => { const f = owner.frames().find(x => /owner-admin\.html/.test(x.url()) && x !== owner.mainFrame()); if (f) admin = f; return admin.locator('#schools button.linkbtn').count(); }, { timeout: 60000 }).toBeGreaterThan(0);
  // Teachers are listed inside their school: open the school the fictional teachers belong to.
  await admin.locator('#schools button.linkbtn', { hasText: /^Test School$/ }).click();
  await admin.getByText('Teachers', { exact: true }).filter({ visible: true }).first().click();
  await expect(admin.locator('#teachers [data-lab-slot]').first()).toBeVisible({ timeout: 60000 });
  const badge = admin.locator('[data-lab-slot]', { hasText: 'labs/' + LAB }).first();
  await expect(badge).toBeVisible({ timeout: 60000 });
  await badge.scrollIntoViewIfNeeded();
  await shot(owner, 'owner-admin-teacher-is-builder');
});

test('3. the builder uploads a tool made of several files on his upload page', async () => {
  await teacher.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#thMyLab')).toBeVisible({ timeout: 60000 });
  await shot(teacher, 'teacher-home-my-lab-button');
  await teacher.goto(SITE + '/labs/manage.html', { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 });
  await expect(teacher.locator('#labName')).toContainText(LAB);
  await teacher.locator('#name').fill('Counting practice');
  await teacher.locator('#icon').fill('🔢');
  await teacher.locator('#files').setInputFiles(['index.html', 'app.js', 'style.css'].map(f => path.join(FIX, f)));
  await expect(teacher.locator('#fileNote')).toContainText('3 files joined into one page');
  await teacher.locator('#classes label', { hasText: CLASS_LABEL }).locator('input').check();
  await shot(teacher, 'upload-form-filled');
  await teacher.locator('#save').click();
  await expect(teacher.locator('#status')).toContainText('Uploaded', { timeout: 45000 });
  const row = teacher.locator('#tools .tool', { hasText: 'Counting practice' });
  await expect(row).toBeVisible();
  toolId = (await row.getAttribute('data-tool')) || '';
  expect(toolId).toMatch(/^lb_[a-z0-9]{16}$/);
  item = 'lab-' + toolId.slice(3);
  // The name and class line use the card's full width (owner review 2026-12-11: it was squeezed into a narrow column).
  const widths = await row.evaluate(el => ({ card: el.getBoundingClientRect().width, text: (el.querySelector(':scope > .grow') as HTMLElement).getBoundingClientRect().width }));
  expect(widths.text).toBeGreaterThan(widths.card * 0.75);
  await shot(teacher, 'upload-done-tool-listed');
});

test('4. a builder can only upload for his own classes, and cannot touch another teacher\'s tool', async () => {
  const r = await call(teacher, { action: 'upload', name: 'Bad', classIds: ['TEST-BEIS'], html: '<!DOCTYPE html><p>x</p>' });
  expect(r.status).toBeGreaterThanOrEqual(400);
  // Another builder teacher (TEST-BEIS) cannot replace, change or delete this tool. The owner CAN remove any lab tool (intended):
  // shown on a second, throwaway tool so the main one stays for the next steps.
  expect((await call(owner, { action: 'setBuilder', uid: otherTeacherUid, on: true, lab: 'ci-beis' })).status).toBe(200);
  const rep = await call(otherTeacher, { action: 'upload', id: toolId, name: 'Hijack', classIds: ['TEST-BEIS'], html: '<!DOCTYPE html><p>x</p>' });
  expect(rep.status).toBeGreaterThanOrEqual(400);
  const upd = await call(otherTeacher, { action: 'update', id: toolId, name: 'Hijack' });
  expect(upd.status).toBeGreaterThanOrEqual(400);
  const del = await call(otherTeacher, { action: 'delete', id: toolId });
  expect(del.status).toBeGreaterThanOrEqual(400);
  const still = await call(teacher, { action: 'mine' });
  expect((still.data.tools || []).find((t: any) => t.id === toolId)?.name).toBe('Counting practice');
  await call(owner, { action: 'setBuilder', uid: otherTeacherUid, on: false });
  const spare = await call(teacher, { action: 'upload', name: 'Spare tool', classIds: [CLASS], html: '<!DOCTYPE html><p>spare</p>' });
  expect(spare.status, JSON.stringify(spare.data)).toBe(200);
  const ownerDel = await call(owner, { action: 'delete', id: spare.data.id });
  expect(ownerDel.status, JSON.stringify(ownerDel.data)).toBe(200);
  const after = await call(teacher, { action: 'mine' });
  expect((after.data.tools || []).map((t: any) => t.id)).not.toContain(spare.data.id);
  expect((after.data.tools || []).map((t: any) => t.id)).toContain(toolId);
});

test('5. the boys see it on their home page, closed until he opens it', async () => {
  await signInStudent(boy1, alef[0], BOY_LABEL);
  await signInStudent(boy2, alef[1], BOY_LABEL);
  const tile = boy1.locator(`#labToolsGroup [data-lab-tool="${toolId}"]`);
  await expect(tile).toBeVisible({ timeout: 60000 });
  await expect(tile).toHaveClass(/activity-closed/);
  await tile.scrollIntoViewIfNeeded();
  await shot(boy1, 'boy-home-lab-tile-closed');
  const r = await call(boy1, { action: 'open', id: toolId });
  expect(r.status).toBeGreaterThanOrEqual(400);
});

test('6. he opens it in 🔒 What can the boys use?', async () => {
  await teacher.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await teacher.locator('#whatBoysBtn').click();
  const dialog = teacher.locator('#itemChooser');
  const card = dialog.locator(`[data-item="${item}"]`);
  await expect(card).toBeVisible({ timeout: 45000 });
  await card.scrollIntoViewIfNeeded();
  await shot(teacher, 'lock-panel-lab-tools-section-closed');
  // The top bar's "N open" / "All closed" counts lab tools too (owner review 2026-12-11).
  const status = teacher.locator('#fttBoysStatus, #fttHomeBoysStatus').first();
  await expect(status).toHaveAttribute('data-open', /^\d+$/, { timeout: 30000 });
  const before = Number(await status.getAttribute('data-open'));
  await dialog.locator(`[data-switch="${item}"]`).click();
  await expect(status).toHaveAttribute('data-open', String(before + 1), { timeout: 30000 });
  await expect(status).toHaveText(`${before + 1} open`);
  let last: unknown = null;
  await expect.poll(async () => { const r = await call(boy1, { action: 'forClass' }); last = r; return r.data.tools?.find((t: any) => t.id === toolId)?.open; }, { timeout: 45000, message: 'the boy\'s tool list should show it open; last answer: ' + JSON.stringify(() => last) }).toBe(true).catch(async e => { const claims = await boy1.evaluate(async () => { const u = (window as any).firebase.auth().currentUser; const a = await u.getIdTokenResult(); const b = await u.getIdTokenResult(true); return { cached: a.claims.b3ClassId, fresh: b.claims.b3ClassId, shown: (document.querySelector('#studentBar') as HTMLElement | null)?.innerText.slice(0, 80) }; });
    throw new Error(String(e.message) + '\nLast server answer for the boy: ' + JSON.stringify(last) + '\nBoy class on his sign-in: ' + JSON.stringify(claims) + ' (run class ' + CLASS + ')'); });
  await shot(teacher, 'lock-panel-lab-tool-opened');
  await dialog.locator('#chooserCloseBtn').click();
});

test('7. two boys use the tool; each saves and gets back only his own work', async () => {
  for (const [boy, clicks, label] of [[boy1, 2, 'boy1'], [boy2, 1, 'boy2']] as [Page, number, string][]) {
    await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    const tile = boy.locator(`#labToolsGroup [data-lab-tool="${toolId}"]`);
    await expect(tile).toBeVisible({ timeout: 60000 });
    await expect(tile).not.toHaveClass(/activity-closed/);
    if (label === 'boy1') { await tile.scrollIntoViewIfNeeded(); await shot(boy, 'boy-home-lab-tile-open'); }
    await tile.click();
    const frameEl = boy.locator('iframe[sandbox]');
    await expect(frameEl).toBeVisible({ timeout: 45000 });
    const sandbox = (await frameEl.getAttribute('sandbox')) || '';
    expect(sandbox).toContain('allow-scripts');
    expect(sandbox).not.toMatch(/allow-same-origin|allow-top-navigation|allow-popups/);
    expect(await frameEl.getAttribute('src')).toMatch(/^https:\/\/fun-torah-tools-staging-apps\.web\.app\/a\/lb_[a-z0-9]{16}\/\?t=/);
    const frame = boy.frameLocator('iframe[sandbox]');
    await expect(frame.locator('#who')).toHaveAttribute('data-role', 'student', { timeout: 30000 });
    await expect(frame.locator('#count')).toHaveAttribute('data-ready', '1', { timeout: 30000 });
    await expect(frame.locator('#count')).toHaveText('Count: 0');
    // Saves are limited to one every 2 seconds per boy per tool, so the test waits between them.
    for (let i = 0; i < clicks; i++) { await frame.locator('#inc').click(); await expect(frame.locator('#saved')).toHaveText('Saved', { timeout: 20000 }); await boy.waitForTimeout(2200); }
    if (label === 'boy1') {
      // Two saves within 2 seconds: the second is paused (answered false, the tool keeps running) and the page says so gently.
      await frame.locator('#inc').click(); await expect(frame.locator('#saved')).toHaveText('Saved', { timeout: 20000 });
      await frame.locator('#inc').click(); await expect(frame.locator('#saved')).toHaveText('Paused', { timeout: 20000 });
      await expect(boy.locator('#paused')).toHaveText('Saving paused, try again soon');
      await expect(boy.locator('#paused')).toBeVisible();
      await expect(frame.locator('#count')).toHaveText('Count: 4');
      await shot(boy, 'boy-saving-paused-gently');
      await expect(boy.locator('#paused')).toBeHidden({ timeout: 8000 });
      await boy.waitForTimeout(2200);
      for (const k of ['database', 'storage', 'cookie', 'top']) await expect(frame.locator('#p-' + k)).toHaveText(k + ': blocked', { timeout: 20000 });
      await shot(boy, 'boy-using-tool-saved-sandbox-blocked');
    }
  }
  // Reopen: boy 1 gets his own 3 back (the paused 4th was not saved), not boy 2's 1.
  await boy1.reload({ waitUntil: 'domcontentloaded' });
  const frame = boy1.frameLocator('iframe[sandbox]');
  await expect(frame.locator('#count')).toHaveAttribute('data-ready', '1', { timeout: 45000 });
  await expect(frame.locator('#count')).toHaveText('Count: 3');
  await shot(boy1, 'boy-reopened-own-work-back');
});

test('8. a boy cannot reach another boy\'s work or the lab records directly', async () => {
  await boy1.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(boy1.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  const result = await boy1.evaluate(async ([cls, tool]) => {
    const db = (window as any).firebase.database();
    const tok = await (window as any).firebase.auth().currentUser.getIdTokenResult();
    const me = tok.claims.b3StudentId;
    const tryIt = (p: Promise<unknown>) => p.then(() => 'ALLOWED', () => 'refused');
    return {
      classRead: await tryIt(db.ref(`labWork/b3-2026/${cls}/${tool}`).once('value')),
      otherBoyWrite: await tryIt(db.ref(`labWork/b3-2026/${cls}/${tool}/someone-else/count`).set({ v: '9', at: Date.now() })),
      labRecords: await tryIt(db.ref('teacherLabs/byClass').once('value')),
      fakeTool: await tryIt(db.ref(`labWork/b3-2026/${cls}/lb_zzzzzzzzzzzzzzzz/${me}/count`).set({ v: '1', at: Date.now() })),
      ownRead: await tryIt(db.ref(`labWork/b3-2026/${cls}/${tool}/${me}`).once('value')),
      // Saves go only through the server (which applies the limits): not even his own record is writable directly.
      ownWrite: await tryIt(db.ref(`labWork/b3-2026/${cls}/${tool}/${me}/count`).set({ v: '99', at: Date.now() })),
    };
  }, [CLASS, toolId]);
  expect(result).toEqual({ classRead: 'refused', otherBoyWrite: 'refused', labRecords: 'refused', fakeTool: 'refused', ownRead: 'ALLOWED', ownWrite: 'refused' });
  // The server's own limits, asked directly (not through the page): over 100 KB, and two saves within 2 seconds.
  const big = await call(boy1, { action: 'save', id: toolId, key: 'probe', value: JSON.stringify('x'.repeat(100 * 1024)) });
  expect(big.data).toMatchObject({ saved: false, paused: true, reason: 'size', message: 'Saving paused, try again soon' });
  await boy1.waitForTimeout(2200);
  const first = await call(boy1, { action: 'save', id: toolId, key: 'probe', value: '1' });
  const second = await call(boy1, { action: 'save', id: toolId, key: 'probe', value: '2' });
  expect(first.data.saved).toBe(true);
  expect(second.data).toMatchObject({ saved: false, paused: true, reason: 'often' });
});

test('9. the teacher sees both boys\' work in his tool', async () => {
  await teacher.goto(`${SITE}/labs/view.html?id=${toolId}&lab=${LAB}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const frame = teacher.frameLocator('iframe[sandbox]');
  await expect(frame.locator('#who')).toHaveAttribute('data-role', 'teacher', { timeout: 45000 });
  await expect(frame.locator('#work')).toHaveAttribute('data-ready', '1', { timeout: 30000 });
  const text = (await frame.locator('#work').textContent()) || '';
  expect(text).not.toContain('error');
  // boy 1 saved 3 (his paused 4th was not kept), boy 2 saved 1
  expect(text).toMatch(/=3/);
  expect(text).toMatch(/=1/);
  expect(text).not.toMatch(/=4/);
  await expect(frame.locator('#roster')).toContainText('Classes:');
  await shot(teacher, 'teacher-sees-both-boys-work');
});

test('10. a boy in another class does not see the tool and cannot open it', async () => {
  await signInStudent(other, beis!, null);
  await other.waitForTimeout(3000);
  await expect(other.locator(`[data-lab-tool="${toolId}"]`)).toHaveCount(0);
  const list = await call(other, { action: 'forClass' });
  expect((list.data.tools || []).map((t: any) => t.id)).not.toContain(toolId);
  const open = await call(other, { action: 'open', id: toolId });
  expect(open.status).toBeGreaterThanOrEqual(400);
  await shot(other, 'other-class-boy-no-lab-tile');
});

test('11. the lab page at /labs/<name> lists his tool', async () => {
  await boy1.goto(SITE + '/labs/' + LAB, { waitUntil: 'domcontentloaded' });
  await expect(boy1).toHaveURL(new RegExp('/labs/\\?lab=' + LAB));
  await expect(boy1.locator(`#cards [data-tool="${toolId}"]`)).toBeVisible({ timeout: 45000 });
  await shot(boy1, 'lab-page-short-link');
});

test('12. he replaces the tool; the boys get the new version', async () => {
  await teacher.goto(SITE + '/labs/manage.html', { waitUntil: 'domcontentloaded' });
  const row = teacher.locator(`#tools .tool[data-tool="${toolId}"]`);
  await expect(row).toBeVisible({ timeout: 45000 });
  // My lab shows that this tool hit a save limit today, and why.
  await expect(row.locator('.limit')).toContainText('Saving was paused');
  await expect(row.locator('.limit')).toContainText('more than once every 2 seconds');
  await expect(row.locator('.limit')).toContainText('over 100 KB');
  await shot(teacher, 'my-lab-tool-hit-save-limit-today');
  await row.getByRole('button', { name: 'Change or replace' }).click();
  const html = fs.readFileSync(path.join(FIX, 'index.html'), 'utf8').replace('<h1 id="title">Counting practice</h1>', '<h1 id="title">Counting practice v2</h1>');
  await teacher.locator('#files').setInputFiles([
    { name: 'index.html', mimeType: 'text/html', buffer: Buffer.from(html) },
    { name: 'app.js', mimeType: 'text/javascript', buffer: fs.readFileSync(path.join(FIX, 'app.js')) },
    { name: 'style.css', mimeType: 'text/css', buffer: fs.readFileSync(path.join(FIX, 'style.css')) },
  ]);
  await teacher.locator('#save').click();
  await expect(teacher.locator('#status')).toContainText('Replaced', { timeout: 45000 });
  await expect(row).toContainText('version 2');
  await shot(teacher, 'tool-replaced-version-2');
  await boy2.goto(`${SITE}/labs/view.html?id=${toolId}&lab=${LAB}`, { waitUntil: 'domcontentloaded' });
  await expect(boy2.frameLocator('iframe[sandbox]').locator('#title')).toHaveText('Counting practice v2', { timeout: 45000 });
});

test('13. he deletes the tool; it is gone for the boys', async () => {
  await teacher.goto(SITE + '/labs/manage.html', { waitUntil: 'domcontentloaded' });
  const row = teacher.locator(`#tools .tool[data-tool="${toolId}"]`);
  await expect(row).toBeVisible({ timeout: 45000 });
  await row.getByRole('button', { name: 'Delete' }).click();
  await expect(teacher.locator('#status')).toContainText('Deleted', { timeout: 30000 });
  await expect(row).toHaveCount(0);
  await shot(teacher, 'tool-deleted');
  await boy1.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(boy1.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await boy1.waitForTimeout(3000);
  await expect(boy1.locator(`[data-lab-tool="${toolId}"]`)).toHaveCount(0);
  const open = await call(boy1, { action: 'open', id: toolId });
  expect(open.status).toBeGreaterThanOrEqual(400);
});
