import { test, expect, type BrowserContext, type FrameLocator, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Class Pointer Interactive, "Each boy gets his own copy", with a teacher and 2 fresh boys:
//   the teacher chooses the mode; every boy runs his own copy and answers at the same time; answers are saved (server only);
//   Follow me: the teacher's page leads, boys are locked to it but can answer, "N / M following"; a boy who refreshes lands on
//   the teacher's page with his answers back; a boy cannot read another boy's answers, the list, or the database; Follow me off
//   frees them; 📋 Answers shows both boys; a tool without pages still opens, with "This tool doesn't support Follow me".
// Run on GitHub (Staging browser tests, students=5): FTT_IAOWN_PREVIEW / _BOYS / _CLASS / _SHOTS are filled in by the run.
const SITE = String(process.env.FTT_IAOWN_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_IAOWN_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_IAOWN_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_IAOWN_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_IAOWN_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_IAOWN_SHOTS || path.join('staging-results', 'interactive-own-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const FN = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/teacherLabs';
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 2) : [];
test.skip(!SITE || !teacher?.uid || boys.length < 2 || !CLASS, 'Needs the preview, the staging credentials and 2 fresh boys in a temporary class.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(600000);
test.use({ actionTimeout: 60000 });

const STAMP = 'IA own ' + Date.now().toString(36);
const SAMPLE = fs.readFileSync(path.join(__dirname, '..', 'labs', 'samples', 'follow-me-sample.html'), 'utf8').replace(/<title>[^<]*<\/title>/i, '<title>' + STAMP + '</title>');
const PLAIN = `<!doctype html><html><head><title>${STAMP} plain</title></head><body><h1 id="plain">One page, no SolsLab.page</h1><input id="x"></body></html>`;
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
let t: Page, a: Page, b: Page;

const teacherTool = (): FrameLocator => t.frameLocator('#cpInteractive iframe');
const boyTool = (p: Page): FrameLocator => p.frameLocator('#cpIaOwnFrame');
const banner = (p: Page) => p.locator('#cpIaView .cpia-banner');
async function expectBoyOn(p: Page, page: number, locked: boolean) {
  await expect(boyTool(p).locator('#pageNum')).toHaveText(`Page ${page} of 4`, { timeout: 45000 });
  if (locked) {
    await expect(boyTool(p).locator('#next')).toBeDisabled({ timeout: 20000 });
    await expect(boyTool(p).locator('#back')).toBeDisabled();
    await expect(banner(p)).toContainText('Following your teacher');
  } else {
    // Free: the tool's "Your teacher is leading" note is gone and Back works (page 1 has no Back, page 4 no Next).
    await expect(boyTool(p).locator('#lockNote')).toBeHidden({ timeout: 20000 });
    await expect(boyTool(p).locator(page === 1 ? '#next' : '#back')).toBeEnabled();
    await expect(banner(p)).toContainText('Your own copy');
  }
}
// The teacher's lesson page fits at 1366x768 and nothing in the Interactive bar overlaps.
async function expectFits(p: Page) {
  const r = await p.evaluate(() => {
    const se = document.scrollingElement as HTMLElement;
    const els = Array.from(document.querySelectorAll('.cpia-bar > *')).filter(e => (e as HTMLElement).offsetWidth > 0);
    const hits: string[] = [];
    for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
      const x = els[i].getBoundingClientRect(), y = els[j].getBoundingClientRect();
      if (x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1) hits.push((els[i].textContent || '') + ' / ' + (els[j].textContent || ''));
    }
    return { scroll: se.scrollHeight - innerHeight, hits };
  });
  expect(r.scroll, 'no page scrolling').toBeLessThanOrEqual(2);
  expect(r.hits, 'nothing in the bar overlaps').toEqual([]);
}
// A boy's own call to the server (his own sign-in).
const asBoy = (p: Page, body: Record<string, unknown>) => p.evaluate(async ([url, payload]) => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch(url as string, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(payload) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, [FN, body] as const);

async function openActivity(html: string, name: string) {
  const chooser = t.waitForEvent('filechooser');
  await t.locator('[data-source="openInteractive"]').click();
  await (await chooser).setFiles({ name: name + '.html', mimeType: 'text/html', buffer: Buffer.from(html) });
  const dialog = t.locator('#cpiaChoose');
  await expect(dialog).toBeVisible({ timeout: 20000 });
  return dialog;
}
async function signInBoy(p: Page, boy: { name: string; passcode: string }) {
  await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  const bar = p.locator('#studentBar:not(.hidden)');
  await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
  await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
  await expect(bar).toBeVisible({ timeout: 60000 });
}

test.afterAll(async () => {
  try {
    if (t) await t.evaluate(async (stamp) => {
      const fb = (window as any).firebase, uid = fb.auth().currentUser.uid, prefix = (window as any).FTTSavedWorkCore.teacherPrefix(uid);
      const found = await fb.storage().ref(prefix).listAll();
      for (const ref of found.items) { if (!ref.name.endsWith('.json')) continue; const m = await ref.getMetadata(); if (m.customMetadata?.kind === 'interactive' && String(m.customMetadata?.displayName || '').startsWith(stamp)) await ref.delete(); }
    }, 'IA own ').catch(() => undefined);
    if (process.env.ACCESS_TOKEN && CLASS) await fetch(`${DB}/interactiveWork/b3-2026/${CLASS}.json`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + process.env.ACCESS_TOKEN } });
  } finally { for (const c of contexts) await c.close().catch(() => undefined); }
});

test('1. the teacher starts a lesson, two boys join, and he chooses "Each boy gets his own copy"', async ({ browser }) => {
  const mk = async () => { const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx); const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  t = await mk(); a = await mk(); b = await mk();
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 180000 }).toBe(true); // a lesson that just ended (another test, same teacher) can hold the connection a while
  // The class may have Class Pointer closed for the boys: the "open it?" dialog (class-pointer-open-check.js) asks; open it.
  { const open = t.locator('#cpOpenCheckOpen'); if (await open.isVisible({ timeout: 8000 }).catch(() => false)) await open.click(); }
  await signInBoy(a, boys[0]); await signInBoy(b, boys[1]);
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 300000 }).toBeGreaterThanOrEqual(2);

  // 📘 How to make an Interactive: on the start screen, under the choices; the start card still needs no scrolling.
  const guideBtn = t.locator('#cpIaGuideBtn');
  await expect(guideBtn).toBeVisible();
  expect(await t.evaluate(() => { const c = document.getElementById('cpSourcePicker')!; return c.scrollHeight - c.clientHeight; }), 'the start card needs no scrolling').toBeLessThanOrEqual(2);
  expect(await t.evaluate(() => document.scrollingElement!.scrollHeight - innerHeight), 'no page scrolling').toBeLessThanOrEqual(2);
  await t.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: SITE });
  await guideBtn.click();
  const guide = t.locator('#cpiaGuide');
  await expect(guide).toBeVisible();
  await expect(guide.locator('h2')).toHaveText('📘 How to make an Interactive');
  const note = guide.locator('#cpiaGuidePrompt');
  for (const must of ['if (window.SolsLab)', 'SolsLab.page(n, total)', 'SolsLab.onGoToPage', 'SolsLab.onLock', 'SolsLab.save(key, value)', 'SolsLab.load(key)']) await expect(note).toContainText(must);
  // The whole guide is on screen; only the note box scrolls inside itself if it must.
  const box = await guide.locator('.cpia-guide-card').boundingBox();
  expect(box && box.y >= 0 && box.y + box.height <= 768 && box.x >= 0 && box.x + box.width <= 1366, 'the guide fits on screen').toBe(true);
  await guide.getByRole('button', { name: 'Copy this text' }).click();
  await expect(guide.locator('.cpia-copied')).toHaveText('Copied');
  expect(await t.evaluate(() => navigator.clipboard.readText())).toContain('SolsLab.onLock');
  await shot(t, 'teacher-How-to-make-an-Interactive-guide-copied');
  await guide.getByRole('button', { name: 'Close' }).click();
  await expect(guide).toHaveCount(0);

  const dialog = await openActivity(SAMPLE, STAMP);
  // The guide is also in the mode choice, and opens on top of it.
  await dialog.getByRole('button', { name: '📘 How to make an Interactive' }).click();
  await expect(t.locator('#cpiaGuide')).toBeVisible();
  await t.keyboard.press('Escape');
  await expect(t.locator('#cpiaGuide')).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-mode="watch"]')).toContainText('Everyone watches my copy');
  await expect(dialog.locator('[data-mode="own"]')).toContainText('Each boy gets his own copy');
  await shot(t, 'teacher-chooses-how-boys-get-the-activity');
  await dialog.locator('[data-mode="own"]').click();
  await expect(dialog).toHaveCount(0);
  await expect(t.locator('#cpInteractive')).toBeVisible({ timeout: 30000 });
  await expect(t.locator('.cpia-bar')).toContainText('Own copies');
  await expect(teacherTool().locator('#pageNum')).toHaveText('Page 1 of 4', { timeout: 30000 });
  expect(await t.locator('#cpInteractive iframe').getAttribute('sandbox')).toBe('allow-scripts');
  // Since 14 Dec 2026 the names show in this mode too (who sees it), but there is no control to give or take back.
  await expect(t.locator('.cpia-names')).toHaveAttribute('aria-label', 'Who sees it');
  await expect(t.locator('.cpia-names button')).toHaveCount(2);
  await expect(t.locator('.cpia-bar').getByRole('button', { name: /Take back/ })).toBeHidden();
  await expect(t.locator('#cpiaFollow')).toHaveText('Follow me: Off');
  await expect(t.locator('#cpiaAnswersBtn')).toBeEnabled();
  expect(await t.evaluate(() => (window as any).ClassPointerInteractive.state().file)).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
});

test('2. each boy gets his own copy in the same locked frame and moves freely', async () => {
  for (const p of [a, b]) {
    await expect(p.locator('#cpIaView')).toBeVisible({ timeout: 90000 });
    expect(await p.locator('#cpIaOwnFrame').getAttribute('sandbox')).toBe('allow-scripts');
    await expectBoyOn(p, 1, false);
  }
  await boyTool(a).locator('#next').click();
  await expectBoyOn(a, 2, false);
  await expectBoyOn(b, 1, false);
  await expect(t.locator('#cpiaCount')).toHaveText('2 boys have their copy open', { timeout: 30000 });
  await expectFits(t);
  await shot(t, 'teacher-own-copies-2-boys-have-their-copy-open');
  await shot(a, 'boy-A-his-own-copy-moved-to-page-2');
});

test('3. Follow me on: both boys jump to the teacher\'s page, locked, "2 / 2 following"; both answer at the same time', async () => {
  await teacherTool().locator('#next').click(); await teacherTool().locator('#next').click();
  await expect(teacherTool().locator('#pageNum')).toHaveText('Page 3 of 4');
  await t.locator('#cpiaFollow').click();
  await expect(t.locator('#cpiaFollow')).toHaveText('Follow me: On');
  for (const p of [a, b]) await expectBoyOn(p, 3, true);
  await expect(t.locator('#cpiaCount')).toHaveText('2 / 2 following', { timeout: 45000 });
  await expectFits(t);
  await shot(t, 'teacher-Follow-me-on-2-of-2-following');
  await shot(b, 'boy-B-locked-on-page-3-Following-your-teacher');
  // Both answer at the same time on their own copies; both are saved.
  await Promise.all([boyTool(a).locator('#answer-3').fill('Avraham ' + STAMP), boyTool(b).locator('#answer-3').fill('Yitzchak ' + STAMP)]);
  for (const p of [a, b]) await expect(boyTool(p).locator('#saved')).toHaveText('Saved', { timeout: 30000 });
  await shot(a, 'boy-A-answered-while-locked-Saved');
});

test('4. the teacher moves and both boys move with him; a boy who refreshes lands on his page with his answers back', async () => {
  await teacherTool().locator('#next').click();
  await expect(teacherTool().locator('#pageNum')).toHaveText('Page 4 of 4');
  for (const p of [a, b]) await expectBoyOn(p, 4, true);
  await b.reload({ waitUntil: 'domcontentloaded' });
  await expect(b.locator('#cpIaView')).toBeVisible({ timeout: 120000 });
  await expectBoyOn(b, 4, true);
  // His saved answer came back from the server.
  const back = await asBoy(b, { action: 'iaLoad', teacher: teacher.uid, file: await t.evaluate(() => (window as any).ClassPointerInteractive.state().file), key: 'answers' });
  expect(back.status).toBe(200);
  expect(JSON.parse(back.data.value)['3']).toBe('Yitzchak ' + STAMP);
  await expect(t.locator('#cpiaCount')).toHaveText('2 / 2 following', { timeout: 60000 });
  await shot(b, 'boy-B-after-refresh-back-on-the-teachers-page-4');
});

test('5. a boy reads only his own answers: never another boy\'s, never the list, never the database', async () => {
  const file = await t.evaluate(() => (window as any).ClassPointerInteractive.state().file);
  const mine = await asBoy(a, { action: 'iaLoad', teacher: teacher.uid, file, key: 'answers' });
  expect(JSON.parse(mine.data.value)['3']).toBe('Avraham ' + STAMP);
  expect(JSON.stringify(mine.data)).not.toContain('Yitzchak');
  expect((await asBoy(a, { action: 'iaWork', file })).status).toBe(403);
  // He cannot save as if the activity belonged to another teacher.
  expect((await asBoy(a, { action: 'iaSave', teacher: 'someone-else', file, key: 'answers', value: '{}' })).status).toBe(403);
  const direct = await a.evaluate(async ([cls, uid, f]) => {
    try { await (window as any).firebase.database().ref(`interactiveWork/b3-2026/${cls}/${uid}/${f}`).once('value'); return 'ALLOWED'; } catch (e: any) { return String(e?.code || e?.message || 'denied'); }
  }, [CLASS, teacher.uid, file] as const);
  expect(direct).not.toBe('ALLOWED');
  // A boy cannot move the class: Follow me from a boy's connection is not accepted by anyone.
  await a.evaluate(() => (window as any).ClassPointerBridge.sendTeacher({ type: 'ia-follow', id: (window as any).ClassPointerInteractiveView.id(), on: false, page: 1, total: 4 }));
  await t.waitForTimeout(2000);
  await expectBoyOn(b, 4, true);
  await expect(t.locator('#cpiaFollow')).toHaveText('Follow me: On');
});

test('6. 📋 Answers shows both boys\' answers to the teacher', async () => {
  await t.locator('#cpiaAnswersBtn').click();
  const panel = t.locator('#cpiaAnswers');
  await expect(panel).toBeVisible();
  for (const [boy, word] of [[boys[0], 'Avraham'], [boys[1], 'Yitzchak']] as const) {
    await expect(panel.locator('h3', { hasText: boy.name })).toBeVisible({ timeout: 30000 });
    await expect(panel).toContainText(word + ' ' + STAMP);
  }
  await expectFits(t);
  await shot(t, 'teacher-Answers-panel-both-boys');
  await t.locator('#cpiaAnswers [aria-label="Close Answers"]').click();
  await expect(panel).toBeHidden();
});

test('7. Follow me off frees the boys; Stop closes every copy', async () => {
  await t.locator('#cpiaFollow').click();
  await expect(t.locator('#cpiaFollow')).toHaveText('Follow me: Off');
  for (const p of [a, b]) await expectBoyOn(p, 4, false);
  await boyTool(a).locator('#back').click();
  await expectBoyOn(a, 3, false);
  await shot(a, 'boy-A-free-again-after-Follow-me-off');
  await t.locator('.cpia-stop').click();
  await expect(t.locator('#cpInteractive')).toBeHidden();
  for (const p of [a, b]) await expect(p.locator('#cpIaView')).toHaveCount(0, { timeout: 30000 });
});

test('8. a tool without pages still opens on every boy, and the teacher sees it does not support Follow me', async () => {
  const dialog = await openActivity(PLAIN, STAMP + ' plain');
  await dialog.locator('[data-mode="own"]').click();
  await expect(teacherTool().locator('#plain')).toBeVisible({ timeout: 30000 });
  for (const p of [a, b]) await expect(boyTool(p).locator('#plain')).toBeVisible({ timeout: 90000 });
  await expect(t.locator('#cpiaCount')).toHaveText('This tool doesn’t support Follow me', { timeout: 20000 });
  await expect(t.locator('#cpiaFollow')).toBeDisabled();
  await expectFits(t);
  await shot(t, 'teacher-plain-tool-does-not-support-Follow-me');
  await t.locator('.cpia-stop').click();
  await expect(t.locator('#cpInteractive')).toBeHidden();
});
