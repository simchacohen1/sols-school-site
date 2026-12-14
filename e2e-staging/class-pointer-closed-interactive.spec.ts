import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Class Pointer CLOSED for the class ("What can the boys use?" shows "All closed"), the way B3 ET was on 2026-12-14 when the
// boys saw nothing of the teacher's Interactive. The run's temporary class opens every tool, so this spec first closes Class
// Pointer for it (as the teacher, the same write the 🔒 panel makes), then: the teacher starts a lesson, two boys sign in (one
// stays on his home page, one opens the Class Pointer student page), and the teacher opens an Interactive.
// It records, for each boy, whether he joined the lesson and what is on his screen, with screenshots.
//   FTT_IACL_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app   (GitHub Actions sets this and FTT_IACL_CLASS)
const SITE = String(process.env.FTT_IACL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_IACL_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_IACL_SHOTS || path.join('staging-results', 'closed-interactive-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const CLASS = String(process.env.FTT_IACL_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use the temporary class only.');
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = (credentials?.studentAccounts || []).filter((s: any) => s.classId === 'TEST-ALEF' && /^Test Student A[12]$/.test(s.name))
  .sort((x: any, y: any) => x.name.localeCompare(y.name)).map((s: any) => ({ name: s.name as string, passcode: s.passcode as string }));
test.skip(!SITE || !CLASS || !teacher || boys.length < 2, 'Needs FTT_IACL_PREVIEW, FTT_IACL_CLASS (temporary class) and the staging credentials.');
test.setTimeout(600000);
test.use({ actionTimeout: 60000, viewport: { width: 1366, height: 768 } });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

const STAMP = 'Closed CP test ' + Date.now().toString(36);
const ACTIVITY = `<!doctype html><html><head><title>${STAMP}</title></head><body style="font:28px system-ui;margin:30px">
<h1>Workbook page 1: which letter is Beis?</h1><button>Alef</button><button>Beis</button></body></html>`;

// What is on the boy's screen: is the Interactive there and visible, what sits on top in the middle, which full-screen covers exist.
const boyScreen = (p: Page) => p.evaluate(() => {
  const v = document.getElementById('cpIaView') as HTMLElement | null;
  const cs = v ? getComputedStyle(v) : null;
  const mid = document.elementFromPoint(innerWidth / 2, innerHeight / 2) as HTMLElement | null;
  const covers = Array.from(document.querySelectorAll('body *, html > *')).filter(e => {
    const s = getComputedStyle(e as Element); if (s.position !== 'fixed' || s.display === 'none' || s.visibility === 'hidden') return false;
    const r = (e as HTMLElement).getBoundingClientRect(); return r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9;
  }).map(e => '#' + ((e as HTMLElement).id || (e as HTMLElement).className || e.tagName) + ' z=' + getComputedStyle(e as Element).zIndex);
  const lockCss = Array.from(document.querySelectorAll('style')).map(s => s.id).filter(id => /Lock|lock/.test(id));
  return {
    url: location.pathname, view: !!v, viewShown: !!cs && cs.display !== 'none' && cs.visibility !== 'hidden',
    banner: (v?.querySelector('.cpia-banner') as HTMLElement | null)?.textContent || '',
    onTop: mid ? (mid.id ? '#' + mid.id : mid.tagName + '.' + (mid.className || '')).slice(0, 80) : '',
    onTopInsideView: !!(v && mid && v.contains(mid)), covers, lockCss,
    connection: (document.getElementById('fttConnectionSign')?.textContent || '').slice(0, 120),
    gate: (document.querySelector('#gameGateOverlay, .game-gate-overlay, #b3StudentLockCover') as HTMLElement | null)?.innerText?.slice(0, 120) || '',
  };
});

test('Class Pointer closed for the class: does a boy see the teacher\'s Interactive?', async ({ browser }) => {
  const mk = async () => { const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c); return c.newPage(); };
  const t = await mk();
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });

  // 1. Close Class Pointer for the class (the 🔒 panel's write: no "open by default", no timed opening).
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser && !!(window as any).firebase.database, null, { timeout: 60000 });
  const closed = await t.evaluate(async (cls) => {
    const db = (window as any).firebase.database(), base = 'multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess';
    await db.ref(base).update({ 'defaultOn/class-pointer': null, 'openUntil/class-pointer': null });
    const access = (await db.ref(base).once('value')).val() || {};
    const P = (window as any).B3ArcadeOpen;
    return { open: P ? P.evaluate({ itemAccess: access }, 'class-pointer', Date.now()).open : 'no policy', defaultOn: !!(access.defaultOn || {})['class-pointer'] };
  }, CLASS);
  console.log('Class Pointer for the class after closing:', JSON.stringify(closed));
  expect(closed.open, 'Class Pointer is closed for the class').toBe(false);
  await t.reload({ waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 180000 }).toBe(true);
  // The lesson is running and Class Pointer is closed: the teacher is asked to open it (class-pointer-open-check.js). Keep it closed here.
  const ask = t.locator('#cpOpenCheck');
  await expect(ask).toBeVisible({ timeout: 30000 });
  await expect(ask).toContainText('Class Pointer is closed for the boys');
  await expect(ask).toContainText('your lesson');
  await shot(t, 'teacher-asked-Class-Pointer-closed-open-it');
  await ask.locator('#cpOpenCheckKeep').click();
  await expect(ask).toHaveCount(0);
  await shot(t, 'teacher-lesson-started-Class-Pointer-kept-closed');

  // 2. Two boys: A stays on his home page, B opens the Class Pointer student page.
  const signIn = async (p: Page, boy: { name: string; passcode: string }) => {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    const bar = p.locator('#studentBar:not(.hidden)');
    if (!(await bar.isVisible().catch(() => false))) {
      await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
      await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
      const pick = p.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
      await pick.or(bar).first().waitFor({ timeout: 60000 });
      if (await pick.isVisible()) await pick.click();
    }
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  };
  const a = await mk(), b = await mk();
  await signIn(a, boys[0]); await signIn(b, boys[1]);
  await b.goto(SITE + '/class-pointer-prototype/student-view.html', { waitUntil: 'domcontentloaded' });
  const joined = async () => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0);
  await expect.poll(joined, { timeout: 240000 }).toBeGreaterThanOrEqual(1).catch(() => undefined);
  await t.waitForTimeout(20000);
  console.log('Boys joined the lesson (teacher side):', await joined());
  await shot(a, 'boyA-home-before-Interactive'); await shot(b, 'boyB-class-pointer-page-before-Interactive');

  // 3. The teacher opens an Interactive ("Everyone watches my copy").
  const chooser = t.waitForEvent('filechooser');
  await t.locator('[data-source="openInteractive"]').click();
  await (await chooser).setFiles({ name: STAMP + '.html', mimeType: 'text/html', buffer: Buffer.from(ACTIVITY) });
  const d = t.locator('#cpiaChoose'); await expect(d).toBeVisible({ timeout: 30000 });
  await shot(t, 'teacher-choose-mode');
  await d.locator('[data-mode="watch"]').click();
  await expect(t.locator('#cpInteractive')).toBeVisible({ timeout: 30000 });
  // Opening an Interactive asks again; this time he opens Class Pointer (the 🔒 panel's Open, until the end of today).
  await expect(ask).toBeVisible({ timeout: 30000 });
  await expect(ask).toContainText('your Interactive');
  await shot(t, 'teacher-Interactive-asks-to-open-Class-Pointer');
  await ask.locator('#cpOpenCheckOpen').click();
  await expect(ask).toHaveCount(0, { timeout: 30000 });
  const reopened = await t.evaluate(async (cls) => {
    const db = (window as any).firebase.database(), access = (await db.ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess').once('value')).val() || {};
    return (window as any).B3ArcadeOpen.evaluate({ itemAccess: access }, 'class-pointer', Date.now()).open;
  }, CLASS);
  expect(reopened, 'Class Pointer is open for the class after "Open Class Pointer for today"').toBe(true);
  // Nothing overlaps on the teacher's page once the dialog is gone.
  expect(await t.locator('#cpOpenCheck').count()).toBe(0);
  await t.waitForTimeout(25000);
  await shot(t, 'teacher-Interactive-open');
  const teacherBar = await t.locator('.cpia-bar').innerText().catch(() => '');
  console.log('Teacher bar:', teacherBar.replace(/\s+/g, ' '));

  // 4. What each boy has on his screen.
  const sa = await boyScreen(a), sb = await boyScreen(b);
  console.log('Boy A (home page):', JSON.stringify(sa));
  console.log('Boy B (Class Pointer page):', JSON.stringify(sb));
  await shot(a, 'boyA-home-after-Interactive'); await shot(b, 'boyB-class-pointer-page-after-Interactive');
  fs.writeFileSync(path.join(SHOTS, 'findings.json'), JSON.stringify({ closed, joined: await joined(), teacherBar, boyA: sa, boyB: sb }, null, 2));

  // The rule this spec guards (it fails today if a closed Class Pointer hides the teacher's Interactive from the boys):
  expect.soft(sa.viewShown && sa.onTopInsideView, 'boy A sees the Interactive').toBe(true);
  expect.soft(sb.viewShown && sb.onTopInsideView, 'boy B sees the Interactive').toBe(true);
});
