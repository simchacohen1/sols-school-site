import { test, expect, type BrowserContext, type CDPSession, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { loadCredentials } from './staging-common';

// A workbook-sized Interactive over a SLOW internet connection (B3 ET, 15 Dec 2026: 9 boys connected, 0 saw it, all "no answer").
// The whole workbook used to be one message: nothing else (keep-alive, heartbeat answers) could reach a boy until it was through. After
// 16 seconds his page closed the activity, after 20 it dropped the lesson connection, and then the workbook was sent again, for ever.
// The teacher's sending is held to SPEED bytes a second for each boy. The boys sit on different pages: Home, Davening, Class Pointer.
// Run on GitHub (Staging browser tests, students=5): the FTT_IASLOW_* variables are filled in by the run.
const SITE = String(process.env.FTT_IASLOW_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_IASLOW_PREVIEW must be a fun-torah-tools-staging address.');
const FRESH = process.env.FTT_IASLOW_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_IASLOW_BOYS, 'utf8')) as { classId: string; boys: { name: string; passcode: string }[] } : null;
const CLASS = String(FRESH?.classId || process.env.FTT_IASLOW_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const SHOTS = process.env.FTT_IASLOW_SHOTS || path.join('staging-results', 'slow-share-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const boys = FRESH ? FRESH.boys.slice(0, 3) : [];
test.skip(!SITE || !teacher || boys.length < 3 || !CLASS, 'Needs the preview, the staging credentials and fresh boys in a temporary class (students=5).');
test.setTimeout(1200000);
test.use({ actionTimeout: 60000, viewport: { width: 1366, height: 768 } });

const SPEED = 90 * 1024;
const WHERE = ['/', '/davening_student_app_et/index.html', '/class-pointer-prototype/student-view.html'];
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

const STAMP = 'Slow workbook ' + Date.now().toString(36);
const PICTURES = Array.from({ length: 6 }, (_, i) => `<img alt="page ${i + 1}" style="display:block;width:300px;height:30px;background:#ddd" src="data:image/png;base64,${randomBytes(Math.floor(4 * 1024 * 1024 * 0.74 / 6)).toString('base64')}">`).join('');
const ACTIVITY = `<!doctype html><html><head><title>${STAMP}</title></head><body style="font:28px system-ui;margin:30px">
<h1>Workbook page 1: which letter is Beis?</h1><button>Alef</button><button>Beis</button>${PICTURES}</body></html>`;

// Holds every data channel on the teacher's page to `speed` bytes a second, in order, like a slow upload.
const slowUpload = (speed: number) => {
  const proto = RTCDataChannel.prototype as any, realSend = proto.send, realAmount = Object.getOwnPropertyDescriptor(proto, 'bufferedAmount')!;
  const queues = new Map<any, { list: any[]; bytes: number; credit: number }>();
  const size = (d: any) => typeof d === 'string' ? d.length : d.byteLength ?? d.size ?? 0;
  proto.send = function (d: any) {
    let q = queues.get(this); if (!q) { q = { list: [], bytes: 0, credit: 0 }; queues.set(this, q); }
    q.list.push(d); q.bytes += size(d);
  };
  Object.defineProperty(proto, 'bufferedAmount', { configurable: true, get() { return realAmount.get!.call(this) + (queues.get(this)?.bytes || 0); } });
  let last = performance.now();
  setInterval(() => {
    const now = performance.now(), rate = (window as any).__slow || speed, add = (now - last) / 1000 * rate; last = now;
    for (const [channel, q] of queues) {
      if (channel.readyState !== 'open') { if (channel.readyState !== 'connecting') queues.delete(channel); continue; }
      q.credit = Math.min(q.credit + add, speed);
      while (q.list.length && q.credit > 0) { const d = q.list.shift(), s = size(d); q.credit -= s; q.bytes -= s; try { realSend.call(channel, d); } catch { /* closed */ } }
    }
  }, 20);
};
const seen = (p: Page) => p.evaluate(() => String((window as any).ClassPointerInteractiveView?.seen?.() || '')).catch(() => '');

test('a 4 MB workbook on a slow connection reaches every boy, whatever page he is on', async ({ browser }) => {
  const mk = async () => { const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c); const p = await c.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
  const t = await mk();
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.addInitScript(slowUpload, SPEED);
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 180000 }).toBe(true);

  // The shared test teacher's My files holds 200 files; this test takes its own away again (also when it starts, after a failed try).
  const tidy = () => t.evaluate(async name => { const s = (window as any).FTTSavedWork.store; for (const f of await s.list()) if (f.name.startsWith(name)) await s.remove(f); }, 'Slow workbook ');
  await tidy();

  const pages: Page[] = [];
  for (let i = 0; i < 3; i++) {
    const p = await mk();
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
    await p.locator('#studentNameInput').fill(boys[i].name); await p.locator('#classPinInput').fill(boys[i].passcode); await p.locator('#studentSignInBtn').click();
    await expect(p.locator('#studentBar:not(.hidden)')).toBeVisible({ timeout: 60000 });
    if (WHERE[i] !== '/') await p.goto(SITE + WHERE[i], { waitUntil: 'domcontentloaded' });
    pages.push(p);
  }
  const joined = () => t.evaluate(() => new Set(Array.from((window as any).ClassPointerBridge.presence().values()).map((m: any) => m.studentId)).size);
  await expect.poll(joined, { timeout: 300000 }).toBeGreaterThanOrEqual(3);

  await shot(pages[1], 'davening-boy-before-sharing');

  // The same slow internet for both ways: the teacher uploads UP in all, each boy downloads at most SPEED.
  // block: the boys cannot reach the file storage (a school filter), so they must get the activity in pieces over the lesson.
  const UP = 270 * 1024, boyNet: CDPSession[] = [], files: { boy: number; cached: boolean }[] = [];
  const net = (c: CDPSession, down: number, up: number) => c.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: down, uploadThroughput: up });
  // The live file storage lets pages of sols.tools download (bucket CORS); the staging one lets the main staging address, not a preview
  // address. So the test's browsers add that one permission header to the storage's answers. The files, the speed and the browser's own
  // cache are real.
  const allow = async (c: CDPSession) => {
    c.on('Fetch.requestPaused', e => {
      const headers = (e.responseHeaders || []).filter(h => h.name.toLowerCase() !== 'access-control-allow-origin');
      void c.send('Fetch.continueResponse', e.responseStatusCode ? { requestId: e.requestId, responseCode: e.responseStatusCode, responseHeaders: [...headers, { name: 'Access-Control-Allow-Origin', value: SITE }] } : { requestId: e.requestId }).catch(() => undefined);
    });
    await c.send('Fetch.enable', { patterns: [{ urlPattern: 'https://firebasestorage.googleapis.com/*alt=media*', requestStage: 'Response' }] });
  };
  const teacherNet = await t.context().newCDPSession(t); await teacherNet.send('Network.enable'); await allow(teacherNet); await net(teacherNet, -1, UP);
  for (let i = 0; i < 3; i++) {
    const c = await pages[i].context().newCDPSession(pages[i]); await c.send('Network.enable'); await allow(c); boyNet.push(c);
    c.on('Network.responseReceived', e => { if (e.response.url.includes('pointerWhiteboards')) files.push({ boy: i, cached: !!e.response.fromDiskCache }); });
  }
  const block = (on: boolean) => Promise.all(boyNet.map(c => c.send('Network.setBlockedURLs', { urls: on ? ['*pointerWhiteboards*'] : [] })));
  const until = async (limit: number, from: number) => { let s: string[] = []; while (Date.now() - from < limit) { s = await Promise.all(pages.map(seen)); if (s.every(x => x === 'shown')) return Math.round((Date.now() - from) / 1000); await t.waitForTimeout(500); } return -1; };
  const choose = async (mode: string) => {
    const chooser = t.waitForEvent('filechooser');
    await t.locator('#openInteractive').evaluate((e: HTMLElement) => e.click());
    await (await chooser).setFiles({ name: STAMP + '.html', mimeType: 'text/html', buffer: Buffer.from(ACTIVITY) });
    await t.locator(`#cpiaChoose [data-mode="${mode}"]`).click(); return Date.now();
  };
  const close = async () => { await t.locator('.cpia-bar .cpia-stop').click(); await expect(t.locator('#cpInteractive')).toBeHidden({ timeout: 30000 }); await t.waitForTimeout(3000); };
  const times: Record<string, number> = {};
  const note = async (k: string, v: number) => { times[k] = v; console.log('TIME', k, v, JSON.stringify(await t.evaluate(() => (window as any).ClassPointerInteractive.state().copy)), JSON.stringify(files), await t.evaluate(() => document.querySelector('#status, #teacherStatus')?.textContent || '')); };
  // Pieces, with nine boys sharing the teacher's upload: each gets a ninth of it.
  await block(true); await t.evaluate(v => { (window as any).__slow = v; }, UP / 9);
  await note('piecesNineBoys', await until(300000, await choose('watch'))); await close();
  // The file: first time (it has to go up first), both modes.
  await block(false); await Promise.all(boyNet.map(c => net(c, SPEED, -1)));
  files.length = 0;
  const at = await choose('watch'); await t.waitForTimeout(6000); await shot(t, 'file-teacher-getting-ready');
  await note('fileFirstTimeWatch', await until(300000, at));
  expect(new Set(files.map(f => f.boy)).size, 'every boy downloaded the file').toBe(3);
  await expect(t.locator('#cpiaSee')).toHaveText('✓ 3/3 see it', { timeout: 15000 });
  for (const p of pages) expect(await p.evaluate(() => Array.from((document.querySelector('#cpIaView iframe') as HTMLIFrameElement).contentDocument!.querySelectorAll('img')).filter(i => (i.getAttribute('src') || '').length > 500000).length), 'all six pictures are back in his copy').toBe(6);
  await shot(pages[1], 'file-davening-boy-watching'); await close();
  await note('fileFirstTimeOwn', await until(300000, await choose('own')));
  const id = await t.evaluate(() => (window as any).ClassPointerInteractive.state().file); expect(id).toBeTruthy(); await close();
  // Already in My files from before (so with no compressed copy), and no boy has it yet: nothing may go up, they only download.
  let ups = 0; teacherNet.on('Network.requestWillBeSent', e => { if (e.request.url.includes('firebasestorage') && /^(POST|PUT|PATCH)$/.test(e.request.method)) ups += 1; });
  await net(teacherNet, -1, -1);
  const old = await t.evaluate(async ([name, html]) => {
    const w = window as any, id = w.FTTSavedWorkCore.newId(), uid = w.firebase.auth().currentUser.uid;
    await w.firebase.storage().ref(w.FTTSavedWorkCore.teacherPrefix(uid) + id + '.json').put(new Blob([w.ClassPointerInteractiveCore.savedFile(name, html)], { type: 'application/json' }), { contentType: 'application/json', customMetadata: { displayName: name, kind: 'interactive', savedAt: String(Date.now()) } });
    return id;
  }, [STAMP + ' saved before', ACTIVITY + '<!-- saved before -->']);
  await net(teacherNet, -1, UP); ups = 0; files.length = 0;
  await t.evaluate(([f, name]) => { void (window as any).ClassPointerInteractive.openSaved({ id: f, name, kind: 'interactive' }); }, [old, STAMP]);
  await expect(t.locator('#cpiaChoose [data-mode="watch"]')).toBeVisible({ timeout: 90000 }); await t.locator('#cpiaChoose [data-mode="watch"]').click();
  await note('alreadyInMyFilesFirstShare', await until(300000, Date.now()));
  expect.soft(ups, 'nothing was uploaded').toBe(0); expect.soft(new Set(files.map(f => f.boy)).size, 'every boy downloaded it from My files').toBe(3);
  await close();
  // The next lesson: the boys' pages are opened afresh and the same activity is opened from My files.
  await Promise.all(boyNet.map(c => net(c, -1, -1)));
  for (const p of pages) await p.reload({ waitUntil: 'domcontentloaded' });
  await t.waitForTimeout(5000);
  await expect.poll(() => t.evaluate(() => new Set(Array.from((window as any).ClassPointerBridge.presence().values()).filter((m: any) => m.connection?.open).map((m: any) => m.studentId)).size), { timeout: 180000 }).toBeGreaterThanOrEqual(3);
  await t.waitForTimeout(25000);
  await Promise.all(boyNet.map(c => net(c, SPEED, -1))); files.length = 0;
  for (const mode of ['watch', 'own']) {
    await t.evaluate(([f, name]) => { void (window as any).ClassPointerInteractive.openSaved({ id: f, name, kind: 'interactive' }); }, [id, STAMP]);
    const pick = t.locator(`#cpiaChoose [data-mode="${mode}"]`); await expect(pick).toBeVisible({ timeout: 90000 }); await pick.click();
    await note(mode === 'own' ? 'fileNextLessonOwn' : 'fileNextLessonWatch', await until(300000, Date.now())); await close();
  }
  const listed = await t.evaluate(() => (window as any).FTTSavedWork.store.list().then((l: any[]) => l.map(f => f.id)));
  expect(listed.some((x: string) => x.startsWith('ftt-copy-')), 'the copy is not a file in My files').toBe(false);
  console.log('TIMES', JSON.stringify(times), 'FILES', JSON.stringify(files));
  fs.writeFileSync(path.join(SHOTS, 'times.json'), JSON.stringify({ times, files }, null, 2));
  for (const [k, v] of Object.entries(times)) expect.soft(v, k + ': all three boys see it').toBeGreaterThan(0);
  expect.soft(times.fileNextLessonWatch, 'kept from last time, so nearly at once').toBeLessThan(15);
  expect.soft(files.length, 'the next lesson downloads nothing').toBe(0);
  // From here on the boys cannot reach the file storage: everything below must still work, in pieces.
  await Promise.all(boyNet.map(c => net(c, -1, -1))); await net(teacherNet, -1, -1); await block(true);
  await t.evaluate(v => { (window as any).__slow = v; }, SPEED);

  const results: Record<string, unknown> = {};
  for (const mode of ['watch', 'own'] as const) {
    const chooser = t.waitForEvent('filechooser');
    await t.locator('#openInteractive').evaluate((e: HTMLElement) => e.click());
    await (await chooser).setFiles({ name: STAMP + '.html', mimeType: 'text/html', buffer: Buffer.from(ACTIVITY + `<!-- changed for ${mode}: no boy has this one yet -->`) });
    const d = t.locator('#cpiaChoose'); await expect(d).toBeVisible({ timeout: 30000 });
    await d.locator(`[data-mode="${mode}"]`).click();
    await expect(t.locator('#cpInteractive')).toBeVisible({ timeout: 60000 });
    const started = Date.now(), track: unknown[] = [];
    let all = false, shots = 0;
    while (!all && Date.now() - started < 150000) {
      const s = await Promise.all(pages.map(seen));
      const bar = await t.evaluate(() => ((document.getElementById('cpiaSee')?.textContent || '') + ' | ' + (document.getElementById('cpiaSeeText')?.textContent || '')));
      track.push([Math.round((Date.now() - started) / 1000), ...s, bar]);
      all = s.every(x => x === 'shown');
      if (!shots && Date.now() - started > 18000) { shots = 1; await shot(t, mode + '-teacher-at-18s'); await shot(pages[1], mode + '-davening-boy-at-18s'); }
      if (!all) await t.waitForTimeout(4000);
    }
    expect.soft(await t.evaluate(() => (window as any).ClassPointerInteractive.state().copy.inPieces), mode + ': the download is blocked, so all three got it in pieces').toBe(3);
    results[mode] = { all, seconds: Math.round((Date.now() - started) / 1000), track };
    console.log(mode + ':', JSON.stringify(results[mode]));
    if (all) await expect(t.locator('#cpiaSee')).toHaveText('✓ 3/3 see it', { timeout: 15000 });
    await shot(t, mode + '-teacher-end');
    for (let i = 0; i < 3; i++) await shot(pages[i], mode + '-boy-' + ['home', 'davening', 'class-pointer'][i] + '-end');
    expect.soft(all, mode + ': all three boys see the workbook').toBe(true);
    await t.locator('.cpia-bar .cpia-stop').click();
    await expect(t.locator('#cpInteractive')).toBeHidden({ timeout: 30000 });
    await t.waitForTimeout(all ? 3000 : 45000);
  }
  fs.writeFileSync(path.join(SHOTS, 'findings.json'), JSON.stringify(results, null, 2));

  // ---- A small activity for the rest ----
  const small = t.waitForEvent('filechooser');
  await t.locator('#openInteractive').evaluate((e: HTMLElement) => e.click());
  await (await small).setFiles({ name: 'Slow workbook small quiz.html', mimeType: 'text/html', buffer: Buffer.from('<!doctype html><html><body style="font:40px system-ui"><h1>Small quiz</h1><button>Beis</button></body></html>') });
  await t.locator('#cpiaChoose [data-mode="watch"]').click();
  await expect(t.locator('#cpiaSee')).toHaveText('✓ 3/3 see it', { timeout: 90000 });

  // "on another page" instead of "no answer": the Davening boy's page is connected but never answers.
  const davening = pages[1];
  await davening.evaluate(() => { const v = (window as any).ClassPointerInteractiveView; v.reset(); v.fromTeacher = () => true; });
  await expect(t.locator('#cpiaSee')).toHaveText('⚠ 2/3 see it', { timeout: 60000 });
  await expect(t.locator('#cpiaSeeNote')).toBeVisible({ timeout: 30000 });
  await expect(t.locator('#cpiaSeeText')).toHaveText('Not seeing it: ' + boys[1].name + ' (on another page: Davening ET)', { timeout: 30000 });
  await shot(t, 'teacher-on-another-page');

  // "Tap to join": the Davening page cannot connect at all (no WebRTC there), the Class Pointer page can.
  await davening.addInitScript(() => { if (/davening/.test(location.pathname)) (window as any).RTCPeerConnection = function () { throw new Error('blocked for the test'); }; });
  await davening.reload({ waitUntil: 'domcontentloaded' });
  const card = davening.locator('#fttJoinCard');
  await expect(card).toBeVisible({ timeout: 120000 });
  await expect(card).toContainText(/Your teacher (is sharing|’s lesson is on)|Your teacher’s lesson is on/);
  await shot(davening, 'davening-boy-tap-to-join');
  await card.getByRole('button', { name: 'Close and stay on this page' }).click();
  await shot(davening, 'davening-boy-closed-the-card');
  await davening.waitForTimeout(30000);
  await expect(card, 'closed stays closed for this lesson').toHaveCount(0);
  await davening.reload({ waitUntil: 'domcontentloaded' });
  await expect(card).toBeVisible({ timeout: 120000 });
  await davening.locator('#fttJoinGo').click();
  await davening.waitForURL(/student-view\.html/, { timeout: 60000 });
  await expect.poll(() => seen(davening), { timeout: 120000 }).toBe('shown');
  await expect(t.locator('#cpiaSee')).toHaveText('✓ 3/3 see it', { timeout: 60000 });
  await shot(davening, 'davening-boy-after-tapping-join'); await shot(t, 'teacher-3-of-3-after-join');
  for (const p of [pages[0], pages[2]]) await expect(p.locator('#fttJoinCard'), 'a connected boy never gets the card').toHaveCount(0);
  await t.locator('.cpia-bar .cpia-stop').click();
  await expect(t.locator('#cpInteractive')).toBeHidden({ timeout: 30000 });

  // Show to class reaches a boy who is on the Class Pointer page (it used to be left out).
  await t.evaluate(name => { const w = window as any; const m = Array.from(w.ClassPointerBridge.presence().values()).find((x: any) => x.name === name); if (!w.ClassPointerPresent.start(m)) throw new Error('could not show him'); }, boys[0].name);
  for (const p of [pages[1], pages[2]]) await expect(p.locator('#fttPresentOverlay')).toContainText(boys[0].name + ' is showing the class', { timeout: 60000 });
  await pages[2].waitForTimeout(6000);
  await shot(pages[2], 'class-pointer-boy-show-to-class');
  await t.evaluate(() => (window as any).ClassPointerPresent.stop());
  await expect(pages[2].locator('#fttPresentOverlay')).toHaveCount(0, { timeout: 30000 });
  await tidy();
});
