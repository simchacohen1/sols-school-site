import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// New Chazara: "Live now" mic roster on the teacher's class report (owner, 27 Dec 2026; staging only).
// A fictional full class (12 boys made for this run). While boys review, the teacher sees, live:
//   voice heard (fake mic reading aloud) · quiet (mic on, silent) · mic off or paused · no signal (connection gone) ·
//   not reviewing. Also checked:
//   - boys see the notice that the teacher can see whether the mic hears them;
//   - each entry holds only s / v / at (no sound, no samples), under b3Games/workspaces/b3-2026/chazaraLive/<class>/<boy>;
//   - a slow connection still arrives; a dropped connection shows "no signal", then the server removes it;
//   - two tabs: closing one does not hide the boy while the other still runs;
//   - Finish and leaving the page remove him at once;
//   - class-scoped (owner approved for staging, 27 Dec 2026): a teacher of another class, another boy, and a teacher of
//     the SAME boy's other class cannot read it; the boy cannot write under a class he is not signed in to, nor fake the
//     time or add fields;
//   - no points or progress written by it (the boy's cycle record is unchanged by the roster).
// Run on GitHub Actions with students=12 (the runner makes 12 fictional boys and a temporary class, and deletes them after).
const SITE = String(process.env.FTT_CHAZARA_ROSTER_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CHAZARA_ROSTER_PREVIEW must be a fun-torah-tools-staging address.');
const BOYS_FILE = process.env.FTT_CHAZARA_ROSTER_BOYS || '';
const CI_BOYS = BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')) : null;
const boys: { id: string; name: string; passcode: string }[] = CI_BOYS ? CI_BOYS.boys : [];
const CLASS: string = CI_BOYS ? CI_BOYS.classId : '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use the run\'s own temporary class, never a shared one.');
const SHOTS = process.env.FTT_CHAZARA_ROSTER_SHOTS || path.join('staging-results', 'chazara-roster-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const otherTeacher = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-BEIS');
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const TOKEN = process.env.ACCESS_TOKEN || '';
const LIVE = (sid: string, cls = CLASS) => 'b3Games/workspaces/b3-2026/chazaraLive/' + cls + '/' + sid;
// The boy's own live folder (his class from his sign-in), read back with the run's staging token: boys cannot read it.
async function readLive(sid: string, cls = CLASS) {
  const r = await fetch(`${DB}/${LIVE(sid, cls)}.json`, { headers: { Authorization: 'Bearer ' + TOKEN } });
  if (!r.ok) throw new Error('could not read the live folder: ' + r.status);
  return r.json();
}
const sidOf = (page: Page) => page.evaluate(async () => (await (window as any).firebase.auth().currentUser.getIdTokenResult()).claims.b3StudentId as string);
const tryRead = (page: Page, p: string) => page.evaluate(async p => { try { await (window as any).firebase.database().ref(p).once('value'); return 'read'; } catch (e: any) { return String(e.code || e.message); } }, p);
const tryWrite = (page: Page, p: string, v: unknown, server = true) => page.evaluate(async ({ p, v, server }) => {
  const fb = (window as any).firebase; const val: any = v && typeof v === 'object' ? { ...(v as any) } : v;
  if (server && val && typeof val === 'object') val.at = fb.database.ServerValue.TIMESTAMP;
  try { await fb.database().ref(p).set(val); return 'written'; } catch (e: any) { return String(e.code || e.message); }
}, { p, v, server });

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
async function newContext(browser: Browser, mic: boolean, size = { width: 1366, height: 768 }) {
  const ctx = await browser.newContext({ viewport: size, permissions: mic ? ['microphone'] : [] });
  contexts.push(ctx);
  if (mic) {
    // Fake mic: a voice-like tone with small gaps (reading aloud); window.__silentBoy = true makes it silent.
    await ctx.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const ac = new AudioContext(); await ac.resume();
        const osc = ac.createOscillator(); const gain = ac.createGain(); const dest = ac.createMediaStreamDestination();
        osc.type = 'sawtooth'; osc.frequency.value = 180; gain.gain.value = 0; osc.connect(gain); gain.connect(dest); osc.start();
        let tick = 0; setInterval(() => { gain.gain.value = (window as any).__silentBoy || (tick++ % 5 === 4) ? 0 : 0.25; osc.frequency.value = 150 + (tick % 7) * 12; }, 100);
        return dest.stream;
      };
    });
  }
  return ctx;
}
async function signInBoy(page: Page, b: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
  await page.locator('#studentNameInput').fill(b.name);
  await page.locator('#classPinInput').fill(b.passcode);
  await page.locator('#studentSignInBtn').click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 60000 });
}
// His own cycle (five pesukim), written with his own sign-in, so he can start.
async function seedCycle(page: Page) {
  await page.evaluate(async () => {
    const fb = (window as any).firebase;
    const sid = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
    const t = Date.now(), items: Record<string, unknown> = {};
    for (let p = 1; p <= 5; p++) items['Bereishis_1_' + p] = { sefer: 'Bereishis', perek: 1, pasuk: p, addedAt: t };
    await fb.database().ref('posukPractice/chazara/students/' + sid + '/cycle').set({ items, next: 'Bereishis_1_1', round: 1, started: true, updatedAt: t });
  });
}
const readOwn = (page: Page, sub: string) => page.evaluate(async sub => {
  const fb = (window as any).firebase;
  const sid = (await fb.auth().currentUser.getIdTokenResult()).claims.b3StudentId;
  return (await fb.database().ref('posukPractice/chazara/students/' + sid + '/' + sub).once('value')).val();
}, sub);
async function openChazara(page: Page) {
  await page.goto(SITE + '/chazara-cycle/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Closed right now'), 'Chazara is closed for this class').toHaveCount(0, { timeout: 5000 }).catch(() => undefined);
  await expect(page.locator('#startBtn')).toBeVisible({ timeout: 45000 });
}
async function startSession(page: Page, { silent = false } = {}) {
  await page.evaluate(s => { (window as any).__silentBoy = s; }, silent);
  await page.locator('#micBtn').click();
  await expect(page.locator('#micTitle')).toHaveText('Mic is on ✓', { timeout: 20000 });
  await page.locator('#minuteButtons .chip', { hasText: /^10 minutes/ }).click();
  await page.locator('#startBtn').click();
  await expect(page.locator('#live')).toBeVisible({ timeout: 20000 });
}
const chip = (t: Page, b: { id: string }) => t.locator(`#rosterChips .chip[data-boy="${b.id}"]`);
const count = (t: Page, k: string) => t.locator(`#rosterCounts [data-count="${k}"]`);

let owner: Page, teacher: Page;
const pages: Page[] = [];
test.describe.configure({ mode: 'serial', retries: 0 });
test.setTimeout(10 * 60 * 1000);
test.skip(!SITE || boys.length < 12 || !ownerAccount || !teacherAccount || !TOKEN, 'NOT VERIFIED: run on GitHub Actions with students=12 (FTT_CHAZARA_ROSTER_PREVIEW, FTT_CHAZARA_ROSTER_BOYS).');

test.beforeAll(async ({ browser }) => {
  const oc = await newContext(browser, false); owner = await oc.newPage();
  await signInAdult(owner, ownerAccount!, SITE);
  // Open Chazara for the class (the run's 12-boy class starts with everything closed except Class Pointer), like a teacher
  // pressing Open in "What can the boys use?", plus the Chazara grant. Written with the run's short-lived staging token
  // (the same way other staging tests seed their own temporary class).
  for (const at of ['b3Games/workspaces/b3-2026/classes/' + CLASS + '/toolGrants/chazara', 'multiplayerCenter/workspaces/b3-2026/classes/' + CLASS + '/itemAccess/defaultOn/chazara']) {
    const r = await fetch(`${DB}/${at}.json`, { method: 'PUT', headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: 'true' });
    if (!r.ok) throw new Error(`could not open Chazara for the test class (${at}): ${r.status}`);
  }
});
test.afterAll(async () => {
  const soon = (x: Promise<unknown>) => Promise.race([x, new Promise(r => setTimeout(r, 5000))]);
  for (const p of pages) await soon(p.evaluate(() => (window as any).firebase?.database().ref('posukPractice/chazara/students/' + sessionStorage.getItem('b3Games_studentId') + '/cycle').remove()).catch(() => undefined));
  for (const c of contexts) await c.close().catch(() => undefined);
  // Anything left in this class's live folder (normally empty: every tab removes its own entry).
  if (CLASS && TOKEN) await soon(fetch(`${DB}/b3Games/workspaces/b3-2026/chazaraLive/${CLASS}.json`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + TOKEN } })).catch(() => undefined);
});

test('teacher opens the class report: Live now shows the full class, nobody reviewing yet', async ({ browser }) => {
  const tc = await newContext(browser, false); teacher = await tc.newPage();
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacher.goto(SITE + '/chazara-cycle/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  const sel = teacher.getByLabel('Choose a class');
  await sel.or(teacher.locator('#classTabs button')).first().waitFor({ timeout: 45000 });
  if (await sel.isVisible()) { await sel.selectOption(CLASS, { timeout: 15000 }); await teacher.getByRole('button', { name: 'Open this class' }).click(); }
  await expect(teacher.locator('#roster')).toBeVisible({ timeout: 60000 });
  await expect(count(teacher, 'none')).toContainText('12 not reviewing', { timeout: 30000 });
  await expect(teacher.locator('#rosterChips')).toContainText('Nobody is reviewing right now.');
  await shot(teacher, 'teacher-live-now-nobody-reviewing-1366x768');
});

test('12 boys: 5 reading aloud, 2 silent, 1 paused, 4 not reviewing; the teacher sees each state and the counts', async ({ browser }) => {
  // Boys 0–7 review; 8–11 only sign in.
  for (let i = 0; i < 12; i++) {
    const ctx = await newContext(browser, i < 8);
    const p = await ctx.newPage(); pages.push(p);
    await signInBoy(p, boys[i]);
    if (i < 8) { await seedCycle(p); await openChazara(p); }
  }
  await expect(pages[0].locator('#micSub')).toBeVisible();
  for (let i = 0; i < 8; i++) await startSession(pages[i], { silent: i === 5 || i === 6 });
  await expect(pages[0].locator('#liveSeen')).toHaveText('🎤 Your teacher can see whether the mic hears you right now. No sound is sent.');
  await expect(pages[0].locator('#liveSeen')).toBeVisible();
  await shot(pages[0], 'boy-live-session-notice-teacher-can-see-mic-1366x768');
  await pages[7].locator('#pauseBtn').click();
  await expect(count(teacher, 'heard')).toContainText('5 voice heard', { timeout: 30000 });
  await expect(count(teacher, 'quiet')).toContainText('2 quiet', { timeout: 30000 });
  await expect(count(teacher, 'paused')).toContainText('1 mic off or paused', { timeout: 30000 });
  await expect(count(teacher, 'none')).toContainText('4 not reviewing');
  for (let i = 0; i < 5; i++) await expect(chip(teacher, boys[i])).toHaveAttribute('data-state', 'heard');
  await expect(chip(teacher, boys[5])).toHaveAttribute('data-state', 'quiet');
  await expect(chip(teacher, boys[7])).toHaveAttribute('data-state', 'paused');
  await expect(chip(teacher, boys[9])).toHaveCount(0);   // not reviewing: hidden until "Show everyone"
  await shot(teacher, 'teacher-live-now-full-class-1366x768');
  await teacher.locator('#rosterAll').click();
  await expect(chip(teacher, boys[9])).toHaveAttribute('data-state', 'none');
  await shot(teacher, 'teacher-live-now-show-everyone-1366x768');
  await teacher.setViewportSize({ width: 1920, height: 1080 });
  await shot(teacher, 'teacher-live-now-show-everyone-1920x1080');
  await teacher.setViewportSize({ width: 1366, height: 768 });
  await teacher.locator('#rosterAll').click();
  // Stays steady: a reading boy does not flicker to quiet across 10 s of normal reading with small gaps.
  const seen = new Set<string>();
  for (let k = 0; k < 20; k++) { seen.add(String(await chip(teacher, boys[0]).getAttribute('data-state'))); await teacher.waitForTimeout(500); }
  expect([...seen], 'no flicker while reading').toEqual(['heard']);
});

test('what is written and who may read it: only s / v / at under this class; other boys and other classes\' teachers refused', async ({ browser }) => {
  const sid0 = await sidOf(pages[0]);
  const entries = Object.values((await readLive(sid0)) || {}) as any[];
  expect(entries.length).toBe(1);
  expect(Object.keys(entries[0]).sort()).toEqual(['at', 's', 'v']);
  expect(entries[0]).toMatchObject({ s: 'on', v: true });
  test.info().annotations.push({ type: 'entry', description: LIVE('<boy>') + '/<tab> = ' + JSON.stringify(entries[0]) });
  // Nothing is written in the old place any more.
  expect(await readOwn(pages[0], 'live'), 'no status in his own Chazara record').toBeNull();
  // This class's teacher reads the class folder (the page does this).
  expect(await tryRead(teacher, LIVE(sid0))).toBe('read');
  expect(await tryRead(teacher, 'b3Games/workspaces/b3-2026/chazaraLive/' + CLASS)).toBe('read');
  // Another boy of the class, even his own folder: boys never read it.
  expect(await tryRead(pages[1], LIVE(sid0))).toMatch(/permission/i);
  expect(await tryRead(pages[1], 'b3Games/workspaces/b3-2026/chazaraLive/' + CLASS)).toMatch(/permission/i);
  // A teacher of another class.
  if (otherTeacher) {
    const oc = await newContext(browser, false); const o = await oc.newPage();
    await signInAdult(o, otherTeacher, SITE);
    const e2 = await tryRead(o, 'b3Games/workspaces/b3-2026/chazaraLive/' + CLASS);
    expect(e2).toMatch(/permission/i);
    expect(await tryRead(o, LIVE(sid0))).toMatch(/permission/i);
    // and no teacher writes it
    expect(await tryWrite(o, LIVE(sid0) + '/tteacher1234', { s: 'on', v: true })).toMatch(/permission/i);
    test.info().annotations.push({ type: 'other class teacher', description: e2 });
  }
  expect(await tryWrite(teacher, LIVE(sid0) + '/tteacher1234', { s: 'on', v: true })).toMatch(/permission/i);
  // The boy himself: not under another class, not another boy's folder, no fake time, no extra fields, no sound.
  const p0 = pages[0], sid1 = await sidOf(pages[1]);
  expect(await tryWrite(p0, LIVE(sid0, 'TEST-SOME-OTHER-CLASS') + '/tprobe12345', { s: 'on', v: true }), 'wrong class').toMatch(/permission/i);
  expect(await tryWrite(p0, LIVE(sid1) + '/tprobe12345', { s: 'on', v: true }), 'another boy').toMatch(/permission/i);
  expect(await tryWrite(p0, LIVE(sid0) + '/tprobe12345', { s: 'on', v: true, at: 1234 }, false), 'fake time').toMatch(/permission/i);
  expect(await tryWrite(p0, LIVE(sid0) + '/tprobe12345', { s: 'on', v: true, c: CLASS }), 'extra field').toMatch(/permission/i);
  expect(await tryWrite(p0, LIVE(sid0) + '/tprobe12345', { s: 'on', v: true, audio: 'x' }), 'no audio').toMatch(/permission/i);
  expect(await tryWrite(p0, LIVE(sid0) + '/BAD', { s: 'on', v: true }), 'tab id').toMatch(/permission/i);
  test.info().annotations.push({ type: 'boy writes refused', description: 'wrong class, another boy, fake time, extra field, audio field, bad tab id: all PERMISSION_DENIED' });
});

test('a boy in two classes: a teacher of his OTHER class cannot read his status here, and his other class\'s status never shows here', async ({ browser }) => {
  // Boy 6 (quiet here) is also put in a temporary second class of this run (<class>-B), taught by another staging teacher.
  // Made with the run's token and removed at the end (like staging-test-class.mjs --teacher). Never the shared classes.
  test.skip(!otherTeacher, 'NOT VERIFIED: no second staging teacher account in the credentials.');
  const sid = await sidOf(pages[5]);
  const OTHER = CLASS + '-B';
  const W = 'b3Games/workspaces/b3-2026';
  const rest = async (at: string, body: unknown) => { const r = await fetch(`${DB}/${at}.json`, { method: body === null ? 'DELETE' : 'PUT', headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: body === null ? undefined : JSON.stringify(body) }); if (!r.ok) throw new Error(at + ': ' + r.status); };
  const getRest = async (at: string) => (await fetch(`${DB}/${at}.json`, { headers: { Authorization: 'Bearer ' + TOKEN } })).json();
  const oc = await newContext(browser, false); const o = await oc.newPage();
  await signInAdult(o, otherTeacher!, SITE);
  const otherUid: string = await o.evaluate(() => (window as any).firebase.auth().currentUser.uid);
  const classIdAt = `${W}/teachers/${otherUid}/classIds/${OTHER}`, indexAt = `${W}/teacherStudentIndex/${otherUid}/${sid}`;
  const hadIndex = await getRest(indexAt);
  try {
    await rest(`${W}/classes/${OTHER}`, { name: 'Temp second class ' + OTHER, active: true, members: { [sid]: { active: true, name: boys[5].name } }, teacherIds: { [otherUid]: true } });
    await rest(classIdAt, true);
    await rest(indexAt, true);   // he is now this teacher's student too (under the old rule this alone let her read his status)
    // He also reviews in the other class (another tab signed in there): that entry, made with the token.
    await rest(LIVE(sid, OTHER) + '/totherclass1', { s: 'on', v: true, at: Date.now() });
    // The other class's teacher reads her own class's folder...
    expect(await tryRead(o, LIVE(sid, OTHER)), 'teacher of the other class, her own class').toBe('read');
    // ...but not his status in THIS class.
    const e = await tryRead(o, LIVE(sid));
    expect(e, 'teacher of his other class, this class').toMatch(/permission/i);
    expect(await tryRead(o, `${W}/chazaraLive/${CLASS}`)).toMatch(/permission/i);
    // This class's teacher cannot read his status in the other class.
    expect(await tryRead(teacher, LIVE(sid, OTHER))).toMatch(/permission/i);
    // The roster here still shows only this class: quiet, not the other class's "voice heard".
    await teacher.waitForTimeout(4000);
    await expect(chip(teacher, boys[5]), 'the other class\'s "voice heard" is not shown here').toHaveAttribute('data-state', 'quiet');
    test.info().annotations.push({ type: 'two classes', description: 'teacher of his other class: reads her class, this class ' + e + '; this class\'s teacher reading the other class: denied; roster shows only this class' });
  } finally {
    await rest(`${W}/chazaraLive/${OTHER}`, null).catch(() => undefined);
    await rest(`${W}/classes/${OTHER}`, null).catch(() => undefined);
    await rest(classIdAt, null).catch(() => undefined);
    await rest(indexAt, hadIndex ?? null).catch(() => undefined);
  }
});

test('two tabs: closing one does not hide him while the other still runs', async () => {
  const b = pages[1];
  // A boy's sign-in lives in his tab: a second tab opened from his page (like a link opened in a new tab) carries it over.
  const [tab2] = await Promise.all([b.context().waitForEvent('page'), b.evaluate(u => { window.open(u, '_blank'); }, SITE + '/chazara-cycle/index.html')]);
  await expect(tab2.locator('#startBtn')).toBeVisible({ timeout: 45000 });
  await startSession(tab2);
  const sidB = await sidOf(b);
  await expect.poll(async () => Object.keys((await readLive(sidB)) || {}).length, { timeout: 20000 }).toBe(2);
  await tab2.close();
  await expect.poll(async () => Object.keys((await readLive(sidB)) || {}).length, { timeout: 20000 }).toBe(1);
  await teacher.waitForTimeout(3000);
  await expect(chip(teacher, boys[1])).toHaveAttribute('data-state', 'heard');
});

test('slow connection still arrives; a page that stops answering shows "no signal"; a dropped connection is removed; both come back', async () => {
  const p = pages[2];
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 1500, downloadThroughput: 40 * 1024, uploadThroughput: 20 * 1024 });
  await p.evaluate(() => { (window as any).__silentBoy = true; });
  await expect(chip(teacher, boys[2])).toHaveAttribute('data-state', 'quiet', { timeout: 30000 });
  await p.evaluate(() => { (window as any).__silentBoy = false; });
  await expect(chip(teacher, boys[2])).toHaveAttribute('data-state', 'heard', { timeout: 30000 });
  test.info().annotations.push({ type: 'slow', description: '1.5 s latency, 20 KB/s up: quiet and heard both reached the teacher' });
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  // A page that stops answering (frozen tab, sleeping laptop): its connection stays open but nothing new arrives,
  // so after 20 s the teacher sees "no signal"; when it wakes up he is back.
  // (Paused in the debugger: none of his page's code runs, while the browser keeps the connection open.)
  await cdp.send('Debugger.enable');
  await cdp.send('Debugger.pause');
  let t0 = Date.now();
  await expect(chip(teacher, boys[2])).toHaveAttribute('data-state', 'stale', { timeout: 45000 });
  await shot(teacher, 'teacher-live-now-page-stopped-answering-no-signal-1366x768');
  test.info().annotations.push({ type: 'stopped answering', description: `no signal after ${Math.round((Date.now() - t0) / 1000)} s` });
  await cdp.send('Debugger.resume');
  await expect(chip(teacher, boys[2])).toHaveAttribute('data-state', 'heard', { timeout: 45000 });
  // A dropped connection: the server removes his entry (onDisconnect), so he is no longer shown as reviewing.
  await p.evaluate(() => (window as any).firebase.database().goOffline());
  t0 = Date.now();
  await expect(chip(teacher, boys[2])).toHaveCount(0, { timeout: 45000 });
  test.info().annotations.push({ type: 'dropped', description: `removed by the server ${Math.round((Date.now() - t0) / 1000)} s after the connection dropped` });
  await p.evaluate(() => (window as any).firebase.database().goOnline());
  await expect(chip(teacher, boys[2])).toHaveAttribute('data-state', 'heard', { timeout: 45000 });
  test.info().annotations.push({ type: 'reconnect', description: 'back online: shown as voice heard again' });
});

test('Finish and leaving the page remove him at once; the roster never wrote points or progress', async () => {
  const before = await readOwn(pages[3], 'cycle');
  await pages[3].locator('#finishBtn').click();
  await expect(pages[3].locator('#after')).toBeVisible({ timeout: 30000 });
  await expect(chip(teacher, boys[3])).toHaveCount(0, { timeout: 10000 });
  expect(await readLive(await sidOf(pages[3]))).toBeNull();
  const after = await readOwn(pages[3], 'cycle');
  expect(after.items, 'his cycle pesukim unchanged by the roster').toEqual(before.items);
  await pages[4].goto(SITE + '/', { waitUntil: 'domcontentloaded' });   // leaves the page mid-session
  await expect(chip(teacher, boys[4])).toHaveCount(0, { timeout: 10000 });
  await expect(count(teacher, 'none')).toContainText('6 not reviewing', { timeout: 10000 });
  await shot(teacher, 'teacher-live-now-after-finish-and-leave-1366x768');
});
