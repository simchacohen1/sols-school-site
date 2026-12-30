import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, stagingFunctionAvailable } from './staging-common';

// Principal watch-only view (Live classes): a fictional principal watches the boys' sols.tools pages in a lesson a fictional teacher is running.
// Covers the teacher's tag, the boys' note, live pictures, one boy large, and who is refused (other school, a teacher, access taken away).
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="principal-watch.spec.ts" -f students=2
// Needs the staging function classPointerWatchAuth. The workflow makes (and deletes) both temporary classes and sets the FTT_WATCH_* variables.
const SITE = String(process.env.FTT_WATCH_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WATCH_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_WATCH_CLASS || ''), OTHER = String(process.env.FTT_WATCH_CLASS2 || '');
for (const c of [CLASS, OTHER]) if (c && (!/^TEST-[A-Z0-9-]+$/.test(c) || ['TEST-ALEF', 'TEST-BEIS'].includes(c))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_WATCH_SHOTS || path.join('staging-results', 'watch-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const TOKEN = process.env.FTT_STAGING_ID_TOKEN || '';   // the fictional staging owner, for setting up the fictional principal
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com', W = 'b3Games/workspaces/b3-2026';
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find(a => a.email.startsWith('teacher.alef@'));
const principal = credentials?.adultAccounts.find(a => a.role === 'principal');
const boys = (credentials?.studentAccounts || []).filter(b => b.classId === 'TEST-ALEF').slice(0, 2);
test.skip(!SITE || !CLASS || !OTHER || !TOKEN || !teacher || !principal || boys.length < 2, 'NOT VERIFIED: run it with the workflow "Staging browser tests".');
test.setTimeout(900000);
test.use({ actionTimeout: 60000 });

async function db(method: 'GET' | 'PUT' | 'DELETE', at: string, value?: unknown) {
  const r = await fetch(`${DB}/${at}.json?auth=${encodeURIComponent(TOKEN)}`, { method, ...(value === undefined ? {} : { body: JSON.stringify(value) }) });
  if (!r.ok) throw new Error(`${method} ${at}: HTTP ${r.status}`);
  return r.json();
}
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
const undo: (() => Promise<unknown>)[] = [];
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  for (const u of undo.reverse()) await u().catch(e => console.log('CLEANUP PROBLEM', String(e)));
});
// Put a value for the test and put the old one back afterwards.
async function put(at: string, value: unknown) {
  const before = await db('GET', at);
  undo.push(() => before === null ? db('DELETE', at) : db('PUT', at, before));
  await db('PUT', at, value);
}
// What the mirrored page inside a tile says.
const mirrored = (p: Page) => p.evaluate(() => Array.from(document.querySelectorAll('#grid iframe')).map(f => { try { return (f as HTMLIFrameElement).contentDocument?.body?.innerText || ''; } catch { return ''; } }).join('|'));
const mark = (p: Page, text: string) => p.evaluate(text => { const d = document.createElement('div'); d.className = 'watchMark'; d.textContent = text; d.style.cssText = 'position:fixed;left:25%;top:35%;font:800 48px sans-serif;background:#fde68a;padding:12px;z-index:5'; document.body.append(d); }, text);
const ask = (p: Page, body: unknown) => p.evaluate(async body => { try { return { ok: true, data: await (window as any).ClassPointerWatchAuth.post(body) }; } catch (e: any) { return { ok: false, status: e.status, message: e.message }; } }, body);

test('a principal watches his own school\'s lesson, watch only, and everybody else is refused', async ({ browser }) => {
  expect(await stagingFunctionAvailable('classPointerWatchAuth'), 'classPointerWatchAuth is deployed on staging').toBe(true);
  const mk = async () => { const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx); const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const errors: string[] = [];

  // ---- set up: the fictional principal gets both temporary classes; the second one belongs to another school ----
  const pr = await mk(); pr.on('pageerror', e => errors.push(String(e)));
  await signInAdult(pr, principal!, SITE);
  const uid = await pr.evaluate(() => (window as any).firebase.auth().currentUser.uid);
  const record = await db('GET', `${W}/teachers/${uid}`);
  expect(record?.accountType, 'the fictional principal has a principal record').toBe('principal');
  // A real principal's record gets its invitation link when he signs in with Google (teacher-claim-core.cjs). The fictional one signs in with a
  // password, so he never got it: give him the same link for this run (put back afterwards).
  const inviteId = record.inviteId || 'principal_funtorahtools_staging_test';
  const invite = await db('GET', `${W}/teacherInvites/${inviteId}`);
  expect(invite?.email, 'the invitation is the fictional principal\'s').toBe(principal!.email);
  expect(invite?.schoolId, 'and it has a school').toBeTruthy();
  await put(`${W}/teachers/${uid}/inviteId`, inviteId);
  await put(`${W}/teacherInvites/${inviteId}/claimedUid`, uid);
  await put(`${W}/teacherInvites/${inviteId}/accountType`, 'principal');
  for (const id of [CLASS, OTHER]) {
    await put(`${W}/teachers/${uid}/classIds/${id}`, true);
    await put(`${W}/teacherInvites/${inviteId}/classIds/${id}`, true);
    await put(`${W}/classes/${id}/toolGrants/class-pointer`, true);
  }
  await put(`${W}/classes/${CLASS}/schoolId`, invite.schoolId);
  await put(`${W}/classes/${OTHER}/schoolId`, 'other_test_school');

  // ---- no lesson yet ----
  await pr.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(pr.locator('a#phWatch')).toBeVisible({ timeout: 60000 });
  await expect(pr.getByText('Loading your school').first()).toBeHidden({ timeout: 60000 });
  await shot(pr, 'principal-home-has-Live-classes');
  await pr.goto(SITE + '/principal-watch/index.html', { waitUntil: 'domcontentloaded' });
  if (test.info().retry === 0) {   // on a retry the first try's lesson may still count as running
    await expect(pr.locator('#classes .quiet')).toContainText(/no lesson|has a lesson/, { timeout: 60000 });
    await expect(pr.locator(`.cls[data-cls="${CLASS}"]`)).toHaveCount(0);
  }

  // ---- the teacher starts a lesson and two boys come in ----
  const t = await mk();
  await signInAdult(t, teacher!, SITE);
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 90000 }).toBe(true);
  const [A, B] = [await mk(), await mk()];
  for (const [p, boy] of [[A, boys[0]], [B, boys[1]]] as const) {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    const bar = p.locator('#studentBar:not(.hidden)');
    await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
    await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
    // The first boy is in both temporary classes: take the one with the lesson, never the "-2" one.
    const pick = p.getByRole('button', { name: new RegExp('Temp Test ' + CLASS.slice(5) + '(?!-2)') }).first();
    await pick.or(bar).first().waitFor({ timeout: 60000 });
    if (await pick.isVisible().catch(() => false)) await pick.click();
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  }
  const size = () => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0);
  await expect.poll(size, { timeout: 180000, message: 'both boys connect to the lesson' }).toBeGreaterThanOrEqual(2);
  await expect(t.locator('#cpWatchTag')).toHaveCount(0);

  // ---- the principal's page shows the class by itself; the other school's class is not there ----
  const button = pr.locator(`.cls[data-cls="${CLASS}"]`);
  await expect(button).toBeVisible({ timeout: 60000 });
  await expect(pr.locator(`.cls[data-cls="${OTHER}"]`)).toHaveCount(0);
  await button.click();
  await expect(pr.locator('.tile')).toHaveCount(2, { timeout: 90000 });

  // ---- the teacher's tag and the boys' note; he is not counted as a student ----
  await expect(t.locator('#cpWatchTag')).toHaveText(/Principal is viewing/, { timeout: 30000 });
  for (const p of [A, B]) await expect(p.locator('#cpMirrorNote')).toHaveText('Your teacher or principal may view your SOLS Tools screen.', { timeout: 60000 });
  // A boy whose page reloads has two connections for a moment, so count boys, not connections.
  const inLesson = await t.evaluate(() => Array.from((window as any).ClassPointerBridge.presence().values()).map((p: any) => ({ boy: p.studentId, peer: String(p.connection?.peer || '') })));
  expect(new Set(inLesson.map(x => x.boy)).size, 'two boys, and the principal is not one of them').toBe(2);
  expect(inLesson.filter(x => x.peer.startsWith('class-pointer-watch-'))).toEqual([]);
  await expect(t.locator('.cp-joined')).toContainText('2 of 2');
  await mark(A, 'WATCH-MARK-A-4417'); await mark(B, 'WATCH-MARK-B-9062');
  await expect.poll(() => mirrored(pr), { timeout: 90000 }).toMatch(/WATCH-MARK-A-4417/);
  await expect.poll(() => mirrored(pr), { timeout: 90000 }).toMatch(/WATCH-MARK-B-9062/);
  await expect(pr.locator('.tile .wait:visible'), 'both pictures are on show').toHaveCount(0, { timeout: 30000 });
  await expect(pr.locator('#fttTeacherQuickBar'), 'no teacher controls on the watch page').toHaveCount(0);
  await shot(pr, 'principal-sees-both-boys-live');
  await shot(t, 'teacher-sees-Principal-is-viewing');
  await shot(A, 'boy-sees-the-note');

  // ---- nothing overlaps and nothing scrolls, at three window sizes ----
  for (const s of [{ width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1024, height: 768 }]) {
    await t.setViewportSize(s); await pr.setViewportSize(s); await A.setViewportSize(s); await t.waitForTimeout(800);
    const hit = await t.evaluate(() => {
      const tag = document.getElementById('cpWatchTag')!, r = tag.getBoundingClientRect(), bad: string[] = [];
      if (r.left < 0 || r.right > innerWidth || r.top < 0 || !r.width) bad.push('outside the window');
      document.querySelectorAll('body *').forEach(e => {
        if (e === tag || e.contains(tag) || tag.contains(e) || !(e instanceof HTMLElement) || !e.matches('button,a,input,select,h1,.cp-joined')) return;
        const o = e.getBoundingClientRect(); if (!o.width || !o.height || getComputedStyle(e).visibility === 'hidden' || !e.checkVisibility()) return;
        if (Math.min(r.right, o.right) - Math.max(r.left, o.left) > 1 && Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top) > 1) bad.push(e.tagName + ' ' + (e.id || e.textContent || '').slice(0, 30));
      });
      // Every button of the top bar is still whole and inside the window.
      const bar = document.querySelector('.cp-topbar')!, edge = bar.getBoundingClientRect().right;
      bar.querySelectorAll('button').forEach(b => { const o = b.getBoundingClientRect(); if (o.width && b.checkVisibility() && o.right > edge + 1) bad.push('cut off: ' + (b.textContent || '').trim().slice(0, 30)); });
      return bad;
    });
    expect(hit, `the tag at ${s.width}x${s.height}`).toEqual([]);
    expect(await pr.evaluate(() => { const d = document.documentElement, g = document.getElementById('grid')!; return d.scrollHeight <= innerHeight && d.scrollWidth <= innerWidth && g.scrollHeight <= g.clientHeight + 1; }), `the watch page fits ${s.width}x${s.height}`).toBe(true);
    const note = await A.locator('#cpMirrorNote').boundingBox();
    expect(note!.x >= 0 && note!.x + note!.width <= s.width && note!.height < 26, `the boys' note is one line at ${s.width}`).toBe(true);
    if (s.width === 1366) await shot(t, 'teacher-tag-all-buttons-fit');
    if (s.width === 1024) { await shot(t, 'teacher-tag-small-window'); await shot(pr, 'principal-small-window'); }
  }
  for (const p of [t, pr, A]) await p.setViewportSize({ width: 1366, height: 768 });

  // ---- one boy large and back ----
  await pr.locator('.tile').first().click();
  await expect(pr.locator('.tile:visible')).toHaveCount(1);
  await expect(pr.locator('#back')).toBeVisible();
  await expect.poll(() => mirrored(pr), { timeout: 60000 }).toMatch(/WATCH-MARK-A-4417/);
  await shot(pr, 'principal-one-boy-large');
  await pr.locator('#back').click();
  await expect(pr.locator('.tile:visible')).toHaveCount(2);

  // ---- the teacher's own Live Screens still work while he is being watched ----
  await t.getByRole('button', { name: /^Student Screens/ }).click();
  await expect.poll(() => t.locator('.board-tile').count(), { timeout: 60000 }).toBe(2);
  await expect.poll(() => t.evaluate(() => Array.from(document.querySelectorAll('.board-tile iframe')).map(f => { try { return (f as HTMLIFrameElement).contentDocument?.body?.innerText || ''; } catch { return ''; } }).join('|')), { timeout: 90000 }).toMatch(/WATCH-MARK-A-4417[\s\S]*WATCH-MARK-B-9062|WATCH-MARK-B-9062[\s\S]*WATCH-MARK-A-4417/);
  await t.waitForTimeout(1000);
  await shot(t, 'teacher-own-Student-Screens-still-work');

  // ---- refused: another school's class, the teacher himself, a made-up pass ----
  const room = await t.evaluate(() => new URL((document.getElementById('joinLink') as HTMLInputElement).value).searchParams.get('room'));
  const peerId = 'class-pointer-watch-0000test';
  const other = await ask(pr, { action: 'issue', classId: OTHER, room, peerId });
  expect(other, JSON.stringify(other)).toMatchObject({ ok: false, status: 403 });
  expect((await ask(pr, { action: 'list' }) as any).data.classes.map((c: any) => c.id)).not.toContain(OTHER);
  expect(await ask(t, { action: 'issue', classId: CLASS, room, peerId }), 'a regular teacher gets no pass').toMatchObject({ ok: false, status: 403 });
  expect(await ask(t, { action: 'verify', classId: CLASS, room, peerId, token: 'a'.repeat(96) })).toMatchObject({ ok: false, status: 403 });
  const tp = await t.context().newPage();
  await tp.goto(SITE + '/principal-watch/index.html', { waitUntil: 'domcontentloaded' });
  await expect(tp.locator('#status')).toContainText('This page is for principals', { timeout: 60000 });
  await expect(tp.locator('.cls')).toHaveCount(0);
  await shot(tp, 'a-teacher-is-refused'); await tp.close();

  // ---- he leaves: the tag goes. He comes back: it returns. ----
  await button.click();
  await expect(t.locator('#cpWatchTag')).toHaveCount(0, { timeout: 30000 });
  await shot(t, 'teacher-tag-gone-when-he-leaves');
  await button.click();
  await expect(t.locator('#cpWatchTag')).toHaveCount(1, { timeout: 60000 });
  await expect.poll(() => mirrored(pr), { timeout: 90000, message: 'a full picture again after coming back' }).toMatch(/WATCH-MARK-A-4417/);

  // ---- the class moves to another school while he watches: he is put out within about a minute ----
  await db('PUT', `${W}/classes/${CLASS}/schoolId`, 'other_test_school');   // put() above already put the old value on the undo list
  await expect(pr.locator('#status')).toContainText('You can no longer watch this class', { timeout: 100000 });
  await expect(pr.locator('.tile')).toHaveCount(0);
  await expect(button, 'and the class leaves his list').toHaveCount(0);
  await expect(t.locator('#cpWatchTag')).toHaveCount(0);
  await shot(pr, 'access-taken-away-while-watching');
  expect(errors, errors.join('\n')).toEqual([]);
});
