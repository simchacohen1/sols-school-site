import { test, expect, type Browser, type BrowserContext, type Page, type FrameLocator } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Teacher Labs "Follow me", end to end on a staging preview, fictional accounts and the run's OWN temporary class only:
//   the TEST-ALEF teacher uploads the sample tool built in pages (labs/samples/follow-me-sample.html) and opens it in 🔒 ->
//   two fresh boys open it and move freely -> he turns Follow me on: both boys jump to his page, their Next/Back are disabled,
//   they can still answer, and he sees "2 / 2 following" -> he moves, they move -> a boy who refreshes lands on his page ->
//   a boy cannot change the Follow me state or read who is on which page -> he turns it off and they move freely again ->
//   a tool that does not report pages shows "This tool doesn't support Follow me". No page scrolling at 1366x768, nothing overlaps.
// Needs the labFollow database rules (HIGH RISK PR) on the staging database.
// Run on GitHub with students=5 (fresh boys only in this run's class; the first two are used), which sets FTT_LABSFOLLOW_BOYS.
const SITE = String(process.env.FTT_LABSFOLLOW_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LABSFOLLOW_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_LABSFOLLOW_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_LABSFOLLOW_BOYS, 'utf8')) as { classId: string; className: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_LABSFOLLOW_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const FN = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/teacherLabs';
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const LAB = 'ci-follow';
const SHOTS = process.env.FTT_LABSFOLLOW_SHOTS || path.join('staging-results', 'labs-follow-me-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const SAMPLE = path.join(__dirname, '..', 'labs', 'samples', 'follow-me-sample.html');
const credentials = loadCredentials();
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

const contexts: BrowserContext[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signInStudent(page: Page, s: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(s.name);
  await page.locator('#classPinInput').fill(s.passcode);
  await page.locator('#studentSignInBtn').click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async ([url, b]) => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch(url as string, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, [FN, body] as const);
const tool = (page: Page): FrameLocator => page.frameLocator('iframe[sandbox]');
async function expectOnPage(page: Page, p: number, locked: boolean) {
  const f = tool(page);
  await expect(page.locator('#follow'), 'boys never see the Follow me switch').toBeHidden();
  await expect(f.locator('#pageNum')).toHaveText(`Page ${p} of 4`, { timeout: 30000 });
  if (locked) {
    await expect(f.locator('#next')).toBeDisabled({ timeout: 15000 });
    await expect(f.locator('#back')).toBeDisabled();
    await expect(f.locator('#lockNote')).toBeVisible();
    await expect(page.locator('#locked')).toBeVisible();
  } else {
    await expect(f.locator('#lockNote')).toBeHidden({ timeout: 15000 });
    await expect(page.locator('#locked')).toBeHidden();
  }
}
// The page fits 1366x768 without scrolling, and nothing in the top bar sits on anything else.
async function expectFitsAndNoOverlap(page: Page) {
  const r = await page.evaluate(() => {
    const se = document.scrollingElement as HTMLElement;
    const boxes = Array.from(document.querySelectorAll('.bar > *, .bar .follow > *')).filter(el => (el as HTMLElement).offsetParent !== null && !(el as HTMLElement).classList.contains('follow'))
      .map(el => ({ id: el.id || el.className, r: el.getBoundingClientRect() }));
    const hits: string[] = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i].r, b = boxes[j].r;
      if (a.width && b.width && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hits.push(boxes[i].id + ' / ' + boxes[j].id);
    }
    return { scroll: se.scrollHeight - window.innerHeight, wide: se.scrollWidth - window.innerWidth, hits };
  });
  expect(r.scroll, 'no page scrolling').toBeLessThanOrEqual(0);
  expect(r.wide, 'no sideways scrolling').toBeLessThanOrEqual(0);
  expect(r.hits, 'nothing overlaps in the top bar').toEqual([]);
}

let teacher: Page, owner: Page, boy1: Page, boy2: Page;
let teacherUid = '', toolId = '', plainId = '';

test.describe.configure({ mode: 'serial' });
test.setTimeout(4 * 60 * 1000);
test.skip(!SITE || !CLASS || boys.length < 2 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: run on GitHub with students=5 (fresh boys), or set FTT_LABSFOLLOW_PREVIEW, FTT_LABSFOLLOW_BOYS and the fictional staging credentials');

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser); owner = await newPage(browser);
  boy1 = await newPage(browser); boy2 = await newPage(browser);
  await signInAdult(teacher, teacherAccount!, SITE);
  await signInAdult(owner, ownerAccount!, SITE);
  teacherUid = await teacher.evaluate(() => (window as any).firebase.auth().currentUser.uid);
  const before = await call(teacher, { action: 'mine' });
  for (const t of before.data.tools || []) await call(teacher, { action: 'delete', id: t.id });
});
test.afterAll(async () => {
  try {
    if (teacher) { const mine = await call(teacher, { action: 'mine' }); for (const t of mine.data.tools || []) await call(teacher, { action: 'delete', id: t.id }); }
    if (owner && teacherUid) await call(owner, { action: 'setBuilder', uid: teacherUid, on: false });
    if (process.env.ACCESS_TOKEN && CLASS) {
      for (const p of ['labWork', 'labFollow']) await fetch(`${DB}/${p}/b3-2026/${CLASS}.json`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + process.env.ACCESS_TOKEN } });
    }
  } finally { for (const c of contexts) await c.close(); }
});

test('1. the teacher uploads the sample tool built in pages and opens it for his class', async () => {
  const r = await call(owner, { action: 'setBuilder', uid: teacherUid, on: true, lab: LAB });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  await teacher.goto(SITE + '/labs/manage.html', { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 });
  await teacher.locator('#name').fill('Follow me sample');
  await teacher.locator('#icon').fill('📖');
  await teacher.locator('#files').setInputFiles([SAMPLE]);
  await teacher.locator('#classes label', { hasText: CLASS_LABEL }).locator('input').check();
  await teacher.locator('#save').click();
  await expect(teacher.locator('#status')).toContainText('Uploaded', { timeout: 45000 });
  const row = teacher.locator('#tools .tool', { hasText: 'Follow me sample' });
  toolId = (await row.getAttribute('data-tool')) || '';
  expect(toolId).toMatch(/^lb_[a-z0-9]{16}$/);
  // Open it for the boys in 🔒 What can the boys use?
  await teacher.goto(`${SITE}/multiplayer/index.html?classId=${CLASS}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await teacher.locator('#whatBoysBtn').click();
  const dialog = teacher.locator('#itemChooser');
  const item = 'lab-' + toolId.slice(3);
  await expect(dialog.locator(`[data-item="${item}"]`)).toBeVisible({ timeout: 45000 });
  await dialog.locator(`[data-switch="${item}"]`).click();
  await signInStudent(boy1, boys[0]);
  await signInStudent(boy2, boys[1]);
  await expect.poll(async () => (await call(boy1, { action: 'forClass' })).data.tools?.find((t: any) => t.id === toolId)?.open, { timeout: 45000 }).toBe(true);
  await dialog.locator('#chooserCloseBtn').click();
});

test('2. the teacher sees the Follow me switch; the boys open the tool and move freely', async () => {
  await teacher.goto(`${SITE}/labs/view.html?id=${toolId}&lab=${LAB}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(tool(teacher).locator('#pageNum')).toHaveText('Page 1 of 4', { timeout: 45000 });
  await expect(teacher.locator('#followBtn')).toBeEnabled({ timeout: 15000 });
  await expect(teacher.locator('#followBtn')).toHaveText('Follow me: Off');
  for (const boy of [boy1, boy2]) {
    await boy.goto(`${SITE}/labs/view.html?id=${toolId}&lab=${LAB}`, { waitUntil: 'domcontentloaded' });
    await expectOnPage(boy, 1, false);
  }
  await tool(boy1).locator('#next').click();
  await expectOnPage(boy1, 2, false);
  await expect(teacher.locator('#followCount')).toHaveText('2 boys have it open', { timeout: 45000 });
  await expectFitsAndNoOverlap(teacher);
  await shot(teacher, 'teacher-follow-me-switch-off');
  await shot(boy1, 'boy-moves-freely-before-follow');
});

test('3. Follow me on: every boy jumps to the teacher page and is locked there; he sees 2 / 2 following', async () => {
  await tool(teacher).locator('#next').click();
  await tool(teacher).locator('#next').click();
  await expect(tool(teacher).locator('#pageNum')).toHaveText('Page 3 of 4');
  await teacher.locator('#followBtn').click();
  await expect(teacher.locator('#followBtn')).toHaveText('Follow me: On');
  await expectOnPage(boy1, 3, true);
  await expectOnPage(boy2, 3, true);
  await expect(teacher.locator('#followCount')).toHaveText('2 / 2 following', { timeout: 45000 });
  await expectFitsAndNoOverlap(teacher);
  await expectFitsAndNoOverlap(boy1);
  await shot(teacher, 'teacher-follow-me-on-2-of-2-following');
  await shot(boy2, 'boy-jumped-to-teacher-page-locked');
});

test('4. while locked a boy still answers on the page, and it is saved', async () => {
  const input = tool(boy1).locator('#answer-3');
  await input.fill('Light');
  await expect(tool(boy1).locator('#saved')).toHaveText('Saved', { timeout: 20000 });
  await expect(tool(boy1).locator('#pageNum')).toHaveText('Page 3 of 4');
  await shot(boy1, 'boy-answers-while-locked-saved');
});

test('5. the teacher moves and all the boys move with him', async () => {
  await tool(teacher).locator('#next').click();
  await expectOnPage(boy1, 4, true);
  await expectOnPage(boy2, 4, true);
  await tool(teacher).locator('#back').click();
  await expectOnPage(boy1, 3, true);
  await expectOnPage(boy2, 3, true);
  await expect(teacher.locator('#followCount')).toHaveText('2 / 2 following', { timeout: 45000 });
});

test('6. a boy who refreshes lands on the teacher page, with his answer still there', async () => {
  await boy1.reload({ waitUntil: 'domcontentloaded' });
  await expectOnPage(boy1, 3, true);
  await expect(tool(boy1).locator('#answer-3')).toHaveValue('Light', { timeout: 20000 });
  await shot(boy1, 'boy-refreshed-lands-on-teacher-page');
});

test('7. a boy can only read Follow me: he cannot change it or see who is on which page', async () => {
  const result = await boy1.evaluate(async ([cls, t]) => {
    const db = (window as any).firebase.database();
    const tok = await (window as any).firebase.auth().currentUser.getIdTokenResult();
    const me = tok.claims.b3StudentId;
    const tryIt = (p: Promise<unknown>) => p.then(() => 'ALLOWED', () => 'refused');
    const base = `labFollow/b3-2026/${cls}/${t}`;
    return {
      stateRead: await tryIt(db.ref(base + '/state').once('value')),
      stateOff: await tryIt(db.ref(base + '/state').set({ on: false, page: 1, total: 4, at: (window as any).firebase.database.ServerValue.TIMESTAMP })),
      stateDelete: await tryIt(db.ref(base + '/state').remove()),
      seenList: await tryIt(db.ref(base + '/seen').once('value')),
      otherBoy: await tryIt(db.ref(base + '/seen/someone-else').set({ page: 1, at: (window as any).firebase.database.ServerValue.TIMESTAMP })),
      ownSeen: await tryIt(db.ref(base + '/seen/' + me).set({ page: 3, at: (window as any).firebase.database.ServerValue.TIMESTAMP }))
    };
  }, [CLASS, toolId]);
  expect(result).toEqual({ stateRead: 'ALLOWED', stateOff: 'refused', stateDelete: 'refused', seenList: 'refused', otherBoy: 'refused', ownSeen: 'ALLOWED' });
  await expectOnPage(boy2, 3, true);
});

test('8. Follow me off: the boys move freely again', async () => {
  await teacher.locator('#followBtn').click();
  await expect(teacher.locator('#followBtn')).toHaveText('Follow me: Off');
  await expectOnPage(boy1, 3, false);
  await expectOnPage(boy2, 3, false);
  await expect(tool(boy1).locator('#back')).toBeEnabled();
  await tool(boy1).locator('#back').click();
  await expectOnPage(boy1, 2, false);
  await expect(tool(boy2).locator('#pageNum')).toHaveText('Page 3 of 4');
  await shot(boy1, 'boy-free-again-after-follow-off');
});

test('9. a tool that does not report pages says it does not support Follow me', async () => {
  const r = await call(teacher, { action: 'upload', name: 'Plain tool', classIds: [CLASS], html: '<!DOCTYPE html><html><body><p id="plain">No pages here</p></body></html>' });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  plainId = r.data.id;
  await teacher.goto(`${SITE}/labs/view.html?id=${plainId}&lab=${LAB}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(tool(teacher).locator('#plain')).toBeVisible({ timeout: 45000 });
  await expect(teacher.locator('#followCount')).toHaveText('This tool doesn’t support Follow me', { timeout: 20000 });
  await expect(teacher.locator('#followBtn')).toBeDisabled();
  await expectFitsAndNoOverlap(teacher);
  await shot(teacher, 'teacher-tool-does-not-support-follow-me');
});
