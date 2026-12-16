import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// 15 Dec 2026, B5 ET Morning: boys were held in an Interactive whose file the teacher had deleted. A teacher, the same teacher on
// "another computer", and 2 fresh boys:
//   1. the file is deleted from My files, in the lesson and then on another computer: every boy's copy closes, and stays closed;
//   2. Stop all on Teacher Home, on the other computer: the lesson ends, the boys are free, also after a refresh;
//   3. the teacher starts another class: the old activity is not sent again.
// Run on GitHub (Staging browser tests, students=5): FTT_STOPALL_PREVIEW / _BOYS / _CLASS / _SHOTS are filled in by the run.
const SITE = String(process.env.FTT_STOPALL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_STOPALL_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_STOPALL_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_STOPALL_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_STOPALL_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_STOPALL_SHOTS || path.join('staging-results', 'stop-all-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const teacher = loadCredentials()?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !teacher?.uid || boys.length < 2 || !CLASS, 'Needs the preview, the staging credentials and 2 fresh boys in a temporary class.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(600000);
test.use({ actionTimeout: 60000 });

const STAMP = 'Stop all ' + Date.now().toString(36);
const HTML = `<!doctype html><html><head><title>${STAMP}</title></head><body><h1 id="plain">Stop all test</h1><input></body></html>`;
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
let t: Page, home: Page, a: Page, b: Page;

async function signInTeacher(p: Page) {
  await p.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await p.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
}
async function signInBoy(p: Page, boy: { name: string; passcode: string }) {
  await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
  await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
  await expect(p.locator('#studentBar:not(.hidden)')).toBeVisible({ timeout: 60000 });
}
async function openOwnCopies() {
  const chooser = t.waitForEvent('filechooser');
  await t.locator('[data-source="openInteractive"]').click();
  await (await chooser).setFiles({ name: STAMP + '.html', mimeType: 'text/html', buffer: Buffer.from(HTML) });
  await t.locator('#cpiaChoose [data-mode="own"]').click();
  await expect(t.locator('#cpInteractive')).toBeVisible({ timeout: 30000 });
  for (const p of [a, b]) await expect(p.frameLocator('#cpIaOwnFrame').locator('#plain')).toBeVisible({ timeout: 120000 });
}
const free = async (within = 20000) => { for (const p of [a, b]) await expect(p.locator('#cpIaView')).toHaveCount(0, { timeout: within }); };
const joined = () => expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 300000 }).toBeGreaterThanOrEqual(2);

test.afterAll(async () => {
  try {
    if (t) await t.evaluate(async () => {
      const fb = (window as any).firebase, found = await fb.storage().ref((window as any).FTTSavedWorkCore.teacherPrefix(fb.auth().currentUser.uid)).listAll();
      for (const ref of found.items) { if (!ref.name.endsWith('.json')) continue; const m = await ref.getMetadata(); if (String(m.customMetadata?.displayName || '').startsWith('Stop all ')) await ref.delete(); }
    }).catch(() => undefined);
  } finally { for (const c of contexts) await c.close().catch(() => undefined); }
});

test('1. deleting the file from My files closes it on every boy, for good', async ({ browser }) => {
  const mk = async () => { const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx); const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  t = await mk(); home = await mk(); a = await mk(); b = await mk();
  await signInTeacher(t);
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 180000 }).toBe(true);
  await signInBoy(a, boys[0]); await signInBoy(b, boys[1]);
  await joined();
  await openOwnCopies();
  await shot(a, 'boy-in-the-activity-before-the-file-is-deleted');
  const file = await t.evaluate(() => (window as any).ClassPointerInteractive.state().file);
  expect(file).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  // What My files in the lesson does when he presses Delete.
  await t.evaluate(id => (window as any).FTTSavedWork.store.remove({ id, ext: 'json', kind: 'interactive' }), file);
  await free();
  await expect(t.locator('#cpInteractive')).toBeHidden();
  await shot(a, 'boy-free-after-the-file-was-deleted');
  await a.reload({ waitUntil: 'domcontentloaded' });
  await joined(); await a.waitForTimeout(8000);
  await free(1000);
});

test('1b. deleting the file on another computer closes it too', async () => {
  await openOwnCopies();
  const file = await t.evaluate(() => (window as any).ClassPointerInteractive.state().file);
  await signInTeacher(home);
  await home.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  const token = await home.evaluate(() => (window as any).firebase.auth().currentUser?.getIdToken() || new Promise(r => { const off = (window as any).firebase.auth().onAuthStateChanged((u: any) => { if (u) { off(); r(u.getIdToken()); } }); }));
  const where = await t.evaluate(id => { const C = (window as any).FTTSavedWorkCore, fb = (window as any).firebase, ref = fb.storage().ref(C.teacherPrefix(fb.auth().currentUser.uid) + C.objectName(id, 'json')); return { bucket: ref.bucket, path: ref.fullPath }; }, file);
  const gone = await fetch(`https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(where.bucket)}/o/${encodeURIComponent(where.path)}`, { method: 'DELETE', headers: { Authorization: 'Firebase ' + token } });
  expect(gone.status).toBeLessThan(300);
  await free(60000);
  await expect(t.locator('#cpInteractive')).toBeHidden();
});

test('2. Stop all on Teacher Home, on another computer, ends the lesson and frees the boys', async () => {
  await openOwnCopies();
  await signInTeacher(home);
  await home.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(home.locator('#thShell:not(.hidden)')).toBeVisible({ timeout: 60000 });
  // "Which class?" is asked once on a new computer; he answers it.
  const gate = home.locator('#b3ClassGate');
  await gate.waitFor({ state: 'visible', timeout: 20000 }).catch(() => undefined);
  if (await gate.isVisible()) {
    await gate.locator('select').selectOption(CLASS);
    await gate.getByRole('button', { name: /Open this class/ }).click();
    await expect(gate).toBeHidden({ timeout: 30000 });
  } else await home.locator('#homeClassPick').selectOption(CLASS);
  const stop = home.locator('#thStopAll');
  await expect(stop).toBeVisible({ timeout: 30000 });
  // It fits: the whole button is on screen and covers no other button of the top bar.
  const hits = await home.evaluate(() => {
    const me = document.getElementById('thStopAll')!, r = me.getBoundingClientRect();
    const others = Array.from(document.querySelectorAll('.th-top a, .th-top button, .th-top select')).filter(e => e !== me && (e as HTMLElement).offsetWidth > 0);
    const over = others.filter(e => { const x = e.getBoundingClientRect(); return x.left < r.right - 1 && r.left < x.right - 1 && x.top < r.bottom - 1 && r.top < x.bottom - 1; }).map(e => e.id || e.textContent);
    return { over, inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0, scroll: document.documentElement.scrollWidth - innerWidth };
  });
  expect(hits).toEqual({ over: [], inside: true, scroll: 0 });
  await shot(home, 'teacher-home-Stop-all-button');
  await stop.click();
  await free();
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 30000 }).not.toBe(true);
  await shot(t, 'lesson-page-ended-from-the-other-computer');
  await shot(b, 'boy-free-after-Stop-all');
  await b.reload({ waitUntil: 'domcontentloaded' });
  await b.waitForTimeout(10000);
  await free(1000);
});

test('3. the next lesson does not bring the old activity back', async () => {
  // The lesson page says the class was stopped, and offers the way back.
  const notice = t.locator('#cpTakenOverNotice');
  await expect(notice).toContainText('This class was stopped');
  await notice.getByRole('button', { name: 'Start the class again' }).click();
  await expect(notice).toBeHidden({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 180000 }).toBe(true);
  await joined(); await t.waitForTimeout(10000);
  await free(1000);
  expect(await t.evaluate(() => (window as any).ClassPointerInteractive.active())).toBe(false);
  await shot(t, 'lesson-started-again-without-the-old-activity');
});
