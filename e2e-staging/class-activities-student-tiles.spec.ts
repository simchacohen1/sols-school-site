import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Student Screens shows a boy's Class Activity (sandboxed frame) and his My files page on his tile, and My files with MANY saved
// files has no overlaps at any window size.
//   FTT_TILES_PREVIEW = the preview address (its staging function classActivityServe must be this branch's)
//   FTT_TILES_CLASS   = your own temporary class (TEST-...) holding the fictional boy test_student_alef and teacher.alef
//   FTT_STAGING_CREDENTIALS_FILE / FTT_STAGING_CREDENTIALS_JSON = the fictional accounts
// The GitHub "Staging browser tests" workflow sets all of these. Both tests share one boy, so they run one after the other.
const SITE = String(process.env.FTT_TILES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TILES_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_TILES_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH or run>), never a shared one.');
const SHOTS = process.env.FTT_TILES_SHOTS || path.join('staging-results', 'activity-tiles-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boy = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
const teacherAccount = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const FIXTURE = path.join(__dirname, 'fixtures', 'class-activity-sample.html');
test.skip(!SITE || !CLASS || !boy || !teacherAccount, 'NOT VERIFIED: needs FTT_TILES_PREVIEW, FTT_TILES_CLASS and the fictional staging accounts.');
test.setTimeout(600000);
test.use({ actionTimeout: 60000 });
test.describe.configure({ mode: 'serial' });

const CLASS_LABEL = 'Temp Test ' + CLASS.slice(5);
const FILES = 45;
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
let t: Page, s: Page;

test.beforeAll(async ({ browser }) => {
  const mk = async (w: number, h: number) => { const ctx = await browser.newContext({ viewport: { width: w, height: h } }); contexts.push(ctx); const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  t = await mk(1366, 768); s = await mk(1280, 720);
});
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

// Text inside the teacher's replay of the boy's tile, including the nested activity frame.
const tileText = () => t.evaluate(() => {
  const read = (doc: Document | null | undefined, depth = 0): string => {
    if (!doc || depth > 4) return '';
    let out = doc.body?.innerText || '';
    doc.querySelectorAll('iframe').forEach(f => { try { out += ' ' + read((f as HTMLIFrameElement).contentDocument, depth + 1); } catch { /* not readable */ } });
    return out;
  };
  return Array.from(document.querySelectorAll('.board-tile .board-mirror iframe')).map(f => { try { return read((f as HTMLIFrameElement).contentDocument); } catch { return ''; } }).join(' | ');
});

test('teacher sees the boy\'s Class Activity, and then his My files page, on his Student Screens tile', async () => {
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacherAccount.email, password: teacherAccount.password });
  const call = (body: Record<string, unknown>) => t.evaluate(async b => {
    const token = await (window as any).firebase.auth().currentUser.getIdToken();
    const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  }, body);
  // Class Activities must be open for this class (Class Access), as a teacher would do it.
  await t.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  const open = t.locator('[data-cp-big="open"]');
  await expect(open).toBeVisible({ timeout: 60000 });
  await open.click();
  await expect(t.locator('.cp-status')).toContainText('OPEN', { timeout: 30000 });
  const html = fs.readFileSync(FIXTURE, 'utf8').replace('Sample activity is running', 'TILE-ACTIVITY-MARK is running')
    // A small canvas game that stands still, like a game waiting for the boy: its picture must stay on the tile.
    .replace(/<body([^>]*)>/, `<body$1><canvas id="game" width="300" height="80"></canvas><script>{const x=document.getElementById('game').getContext('2d');x.fillStyle='#1d4ed8';x.fillRect(0,0,300,80);x.fillStyle='#fbbf24';for(let i=0;i<5;i++)x.fillRect(10+i*58,14,48,18)}</script>`);
  const up = await call({ action: 'upload', name: 'Tile test activity', classIds: [CLASS], html });
  expect(up.status, JSON.stringify(up.data)).toBe(200);
  const activityId = up.data.id || up.data.activity?.id;
  expect(activityId).toMatch(/^ad_/);
  try {
    await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
    await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

    await s.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(s.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
    await s.locator('#studentNameInput').fill(boy!.name);
    await s.locator('#classPinInput').fill(boy!.passcode);
    await s.locator('#studentSignInBtn').click();
    const pick = s.getByRole('button', { name: CLASS_LABEL, exact: true });
    await pick.or(s.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 60000 });
    if (await pick.isVisible()) await pick.click();
    await expect(s.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    await s.goto(SITE + '/class-activities/index.html', { waitUntil: 'domcontentloaded' });
    await s.locator('#cards .card', { hasText: 'Tile test activity' }).click({ timeout: 60000 });
    const frame = s.frameLocator('iframe');
    await expect(frame.locator('#title')).toHaveText('TILE-ACTIVITY-MARK is running', { timeout: 45000 });
    await expect.poll(async () => (await t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0)), { timeout: 120000 }).toBeGreaterThanOrEqual(1);
    await shot(s, 'boy-in-class-activity');

    // Teacher: Student Screens. The boy's tile must show the activity itself, not an empty frame.
    await t.getByRole('button', { name: /^Student Screens/ }).click();
    await expect.poll(() => t.locator('.board-tile').count(), { timeout: 60000 }).toBe(1);
    await expect.poll(() => t.evaluate(() => document.querySelectorAll('.board-tile .board-mirror .replayer-wrapper').length), { timeout: 120000 }).toBe(1);
    await expect.poll(tileText, { timeout: 60000, message: 'the tile shows the activity\'s own words' }).toContain('TILE-ACTIVITY-MARK is running');
    await t.waitForTimeout(2000);
    await shot(t, 'teacher-tile-shows-class-activity');

    // Live: the boy clicks inside the activity and the tile follows.
    await frame.locator('#count').click(); await frame.locator('#count').click(); await frame.locator('#count').click();
    await expect.poll(tileText, { timeout: 30000 }).toContain('Clicks: 3');
    await shot(t, 'teacher-tile-follows-clicks-in-activity');

    // White tiles (24 Dec 2026): every 45 seconds the boy's page sends a fresh picture of itself. The activity and its game must stay on the tile.
    const whole = () => t.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('.board-tile .board-mirror .lm-root')).some(root => {
      if (root.style.visibility !== 'visible') return false;
      return Array.from(root.querySelector('iframe')?.contentDocument?.querySelectorAll('iframe') || []).some(f => {
        const doc = (f as HTMLIFrameElement).contentDocument, c = doc?.querySelector('canvas'), box = c?.getBoundingClientRect();
        return /TILE-ACTIVITY-MARK/.test(doc?.body?.textContent || '') && !!c!.style.backgroundImage && Math.round(box!.width) === 300 && Math.round(box!.height) === 80;
      });
    }));
    await expect.poll(whole, { timeout: 30000, message: 'the tile shows the game in the activity' }).toBe(true);
    let looks = 0, white = 0; const until = Date.now() + 100000;
    while (Date.now() < until) {
      if (looks % 8 === 0) await s.mouse.move(300 + (looks % 5) * 40, 400);   // the boy is there: his page changes a little
      looks++; if (!(await whole())) white++;
      await t.waitForTimeout(250);
    }
    console.log(`Class Activity tile over 100 seconds: ${white} of ${looks} looks were white`);
    await shot(t, 'teacher-tile-still-shows-the-game-after-100-seconds');
    expect(white, 'looks at a white tile').toBeLessThanOrEqual(2);

    // Large view too.
    await t.locator('.board-tile').first().click();
    await expect.poll(() => t.evaluate(() => !!document.querySelector('.board-mirror-large .replayer-wrapper')), { timeout: 60000 }).toBe(true);
    await t.waitForTimeout(3000);
    await shot(t, 'teacher-large-view-of-class-activity');
    await t.getByRole('button', { name: /Back to gallery/ }).click();

    // The sandbox is still locked.
    expect(await s.locator('iframe').getAttribute('sandbox')).not.toMatch(/allow-same-origin|allow-top-navigation|allow-popups/);
    for (const k of ['fetch', 'cookie', 'storage', 'parent', 'top', 'popup', 'outsideScript']) await expect(frame.locator('#p-' + k)).toHaveText(k + ': blocked');
    await shot(s, 'boy-activity-still-sandboxed');

    // The boy goes on to My files: his tile follows.
    await s.goto(SITE + '/class-pointer-prototype/my-files.html', { waitUntil: 'domcontentloaded' });
    await expect(s.locator('header h1')).toContainText('My files', { timeout: 45000 });
    await expect.poll(tileText, { timeout: 90000, message: 'the tile moves to My files' }).toContain('My files');
    await t.waitForTimeout(2000);
    await shot(t, 'teacher-tile-shows-my-files');
    await shot(s, 'boy-my-files');
  } finally {
    await call({ action: 'delete', id: activityId }).catch(() => undefined);
  }
});

test(`My files with ${FILES} saved files: nothing overlaps at any window size`, async () => {
  await s.goto(SITE + '/class-pointer-prototype/my-files.html', { waitUntil: 'domcontentloaded' });
  await expect(s.locator('header h1')).toContainText('My files', { timeout: 45000 });
  await s.waitForFunction(() => !!(window as any).FTTSavedWork?.store?.saveBoard, null, { timeout: 45000 });
  try {
    const saved = await s.evaluate(async ({ n }) => {
      const store = (window as any).FTTSavedWork.store;
      let ok = 0;
      for (let i = 0; i < n; i++) {
        const name = i % 5 === 0 ? 'ZZ-tiles-test A very long whiteboard name about the parsha of the week number ' + i + ' with many extra words' : 'ZZ-tiles-test Whiteboard ' + i;
        try { await store.saveBoard({ id: undefined, name, data: { pages: [{ strokes: [] }] }, subject: i % 3 ? 'Chumash' : 'Gemara' }); ok++; } catch (e) { /* counted below */ }
      }
      return ok;
    }, { n: FILES });
    expect(saved, 'the boy saved most of the files').toBeGreaterThanOrEqual(FILES - 3);
    await s.reload({ waitUntil: 'domcontentloaded' });
    await expect.poll(() => s.getByText(/ZZ-tiles-test/).count(), { timeout: 60000 }).toBeGreaterThan(20);
    // The lesson note, as it appears while a teacher is looking.
    await s.evaluate(() => (window as any).ClassPointerLiveMirrorStudent?.ask?.('light', () => undefined));
    await s.waitForTimeout(1500);
    const problems = await overlapsAtEverySize(s);
    await shot(s, 'my-files-many-saved-files');
    expect(problems, 'Things overlap on My files:\n  ' + problems.join('\n  ')).toEqual([]);
  } finally {
    // Leave the shared fictional boy's My files as it was.
    await s.evaluate(async () => {
      const store = (window as any).FTTSavedWork.store;
      const files = await store.list().catch(() => []);
      for (const f of files) if (String(f.name || '').startsWith('ZZ-tiles-test')) await store.remove(f).catch(() => undefined);
    }).catch(() => undefined);
  }
});
