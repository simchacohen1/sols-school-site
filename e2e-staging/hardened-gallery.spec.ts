import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, signInStudent, SITE, watchPage } from './staging-common';

// Class Gallery under the hardened rules (PR #1133), with the workflow's own temporary class (FTT_GALLERY_CLASS).
// The browser writes directly: a boy's post (pending, his own id), the teacher's approve / pin / remove, a boy's star
// (classGalleryStars/<class>/<post>/<boyId>). The browser READS the posts through the server (classGalleryRead).
//   boy A1 adds a pending post -> his classmate A2 does not see it yet -> teacher approves it -> A2 sees it in the real gallery page
//   and stars it -> a boy cannot star as someone else, cannot approve his own post -> a boy of another class is refused ->
//   teacher pins, then removes the post.
// Runs on the current staging rules too (the "denied" checks apply only when the staging rules are the hardened ones).
const CLASS = process.env.FTT_GALLERY_CLASS || '';
const W = 'b3Games/workspaces/b3-2026';
const creds = loadCredentials();
const ENABLED = !!creds && /^TEST-[A-Z0-9-]+$/.test(CLASS) && !['TEST-ALEF', 'TEST-BEIS'].includes(CLASS);
const OUT = process.env.FTT_SHOT_DIR || path.join('staging-results', 'hardened-gallery');
const FN = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net';
const A1 = 'test_student_alef', A2 = 'test_student_alef2';

async function studentPage(context: BrowserContext, name: string, passcode: string): Promise<Page> {
  const page = await context.newPage();
  await watchPage(page);
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(name);
  await page.locator('#classPinInput').fill(passcode);
  await page.locator('#studentSignInBtn').click();
  const mine = page.getByRole('button', { name: `Temp Test ${CLASS.slice(5)}`, exact: true });
  const bar = page.locator('#studentBar:not(.hidden)');
  await mine.or(bar).first().waitFor({ timeout: 45000 }).catch(() => undefined);
  if (await mine.isVisible().catch(() => false)) await mine.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await page.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
  return page;
}
async function adultPage(context: BrowserContext, adult: { email: string; password: string }): Promise<Page> {
  const page = await context.newPage();
  await watchPage(page);
  await signInAdult(page, adult);
  await page.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
  return page;
}
type Op = 'get' | 'set' | 'update' | 'remove';
const dbOp = (page: Page, op: Op, p: string, value?: any) => page.evaluate(async ({ op, p, value }) => {
  const r = (window as any).firebase.database().ref(p);
  try {
    if (op === 'get') { const s = await r.once('value'); return { ok: true, val: s.val() }; }
    if (op === 'set') await r.set(value); else if (op === 'update') await r.update(value); else await r.remove();
    return { ok: true };
  } catch (e: any) { return { ok: false, err: String(e && (e.code || e.message)) }; }
}, { op, p, value });
const readGallery = (page: Page, classId: string) => page.evaluate(async ({ url }) => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}, { url: `${FN}/classGalleryRead?classId=${encodeURIComponent(classId)}` });

(ENABLED ? test : test.skip)('Class Gallery: boy posts, teacher approves, classmate sees and stars, other class refused, teacher pins and removes', async ({ browser }) => {
  test.setTimeout(10 * 60 * 1000);
  fs.mkdirSync(OUT, { recursive: true });
  const shot = (page: Page, name: string) => page.screenshot({ path: path.join(OUT, `gallery-${name}.png`) }).catch(() => undefined);
  const teacher = creds!.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF')!;
  const a1 = creds!.studentAccounts.find(s => s.name === 'Test Student A1')!;
  const a2 = creds!.studentAccounts.find(s => s.name === 'Test Student A2')!;
  const a3 = creds!.studentAccounts.find(s => s.name === 'Test Student A3')!;   // shared TEST-ALEF boy, NOT in the temp class
  const POSTS = `${W}/classes/${CLASS}/resources/gallery/posts`;
  const STARS = `classGalleryStars/${CLASS}`;
  const ID = 'h1133gallery' + Date.now();
  const TITLE = 'H1133 gallery proof';
  const post = (status: string, studentId = A1) => ({ studentId, workspaceId: 'b3-2026', classId: CLASS, studentName: 'Test Student A1', className: CLASS, title: TITLE, category: 'Other', subject: 'Other', galleryRoom: 'hallway', description: '', link: '', image: null, audioUrl: null, videoUrl: null, audioStoragePath: null, videoStoragePath: null, status, createdAt: new Date().toISOString() });
  const ctxs: BrowserContext[] = [];
  const ctx = async () => { const c = await browser.newContext({ viewport: { width: 1280, height: 860 } }); ctxs.push(c); return c; };
  let t: Page | undefined;
  try {
    t = await adultPage(await ctx(), teacher);
    const boy = await studentPage(await ctx(), a1.name, a1.passcode);
    const hardened = (await fetch('https://fun-torah-tools-staging-default-rtdb.firebaseio.com/questionSets.json?shallow=true')).status !== 200;   // open to everyone under the current rules only
    test.info().annotations.push({ type: 'staging-rules', description: hardened ? 'hardened rules on staging' : 'current staging rules (denials not asserted)' });

    // boy adds his post (pending, his own id, his own class): the write the gallery page makes
    expect((await dbOp(boy, 'set', `${POSTS}/${ID}`, post('pending'))).ok, 'boy adds his pending post').toBe(true);
    if (hardened) {
      expect((await dbOp(boy, 'set', `${POSTS}/${ID}x`, post('approved'))).ok, 'boy cannot post as already approved').toBe(false);
      expect((await dbOp(boy, 'set', `${POSTS}/${ID}y`, post('pending', A2))).ok, 'boy cannot post in a classmate\'s name').toBe(false);
      expect((await dbOp(boy, 'update', `${POSTS}/${ID}`, { status: 'approved' })).ok, 'boy cannot approve his own post').toBe(false);
    }
    const mine = await readGallery(boy, CLASS);
    expect(mine.status, JSON.stringify(mine.json).slice(0, 200)).toBe(200);
    expect(JSON.stringify(mine.json), 'the author sees his pending post').toContain(TITLE);

    // classmate A2: not yet visible
    const mate = await studentPage(await ctx(), a2.name, a2.passcode);
    const before = await readGallery(mate, CLASS);
    expect(before.status).toBe(200);
    expect(JSON.stringify(before.json), 'a pending post is not shown to classmates').not.toContain(TITLE);

    // teacher sees it directly and approves, then pins it
    expect((await dbOp(t, 'get', `${POSTS}/${ID}`) as any).val?.title, 'teacher reads the pending post').toBe(TITLE);
    await shot(t, '1-teacher-sees-pending-post');
    expect((await dbOp(t, 'update', `${POSTS}/${ID}`, { status: 'approved' })).ok, 'teacher approves').toBe(true);

    // classmate now sees it in the real gallery page and stars it
    await mate.goto(`${SITE}/class-gallery/index.html?class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(mate.getByText(TITLE).first()).toBeVisible({ timeout: 90000 });
    await shot(mate, '2-classmate-sees-approved-post');
    expect((await dbOp(mate, 'set', `${STARS}/${ID}/${A2}`, true)).ok, 'classmate stars the post as himself').toBe(true);
    if (hardened) {
      expect((await dbOp(mate, 'set', `${STARS}/${ID}/${A1}`, true)).ok, 'a boy cannot star as someone else').toBe(false);
      expect((await dbOp(mate, 'update', `${POSTS}/${ID}`, { pinned: true })).ok, 'a boy cannot pin').toBe(false);
    }
    expect(Object.keys(((await dbOp(t, 'get', `${STARS}/${ID}`)) as any).val || {})).toContain(A2);
    expect((await dbOp(t, 'update', `${POSTS}/${ID}`, { pinned: true })).ok, 'teacher pins').toBe(true);

    // a boy of another class
    const other = await (await ctx()).newPage();
    await signInStudent(other, { name: a3.name, passcode: a3.passcode, classId: 'TEST-ALEF' });
    await other.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
    const oth = await readGallery(other, CLASS);
    expect(oth.status, 'a boy of another class cannot read this class gallery').toBe(403);
    if (hardened) {
      expect((await dbOp(other, 'set', `${STARS}/${ID}/test_student_alef3`, true)).ok, 'a boy of another class cannot star here').toBe(false);
      expect((await dbOp(other, 'set', `${POSTS}/${ID}z`, post('pending', 'test_student_alef3'))).ok, 'a boy of another class cannot post here').toBe(false);
    }

    // teacher removes the post and its stars
    expect((await dbOp(t, 'remove', `${POSTS}/${ID}`)).ok, 'teacher removes the post').toBe(true);
    expect((await dbOp(t, 'remove', `${STARS}/${ID}`)).ok, 'teacher removes the stars').toBe(true);
    await shot(t, '3-teacher-removed-post');
  } finally {
    if (t) { for (const p of [`${POSTS}/${ID}`, `${POSTS}/${ID}x`, `${POSTS}/${ID}y`, `${POSTS}/${ID}z`, `${STARS}/${ID}`]) await dbOp(t, 'remove', p); }
    for (const c of ctxs) await c.close().catch(() => undefined);
  }
});
