'use strict';
// The teacher's Select permission, in real browsers: a teacher and two students, real PeerJS/WebRTC, real classroom.js.
// Everything else is synthetic and local: a local PeerJS signaling server, an in-memory database behind the
// real backend handler, a stub Firebase object, made-up students/teacher. Nothing touches Firebase or the internet.
// Needs the `peer` package: set PEER_MODULE to the folder of an installed `peer` (not a repo dependency).
//   PEER_MODULE=C:/path/to/node_modules/peer npx playwright test e2e/pointer-join-ticket-two-browser.spec.cjs --project=chromium
// PEER_CLOUD=1 instead uses the real public PeerJS signaling service (0.peerjs.com), as the live site does.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.resolve(__dirname, '..');
const BASE = 'https://pointer.test';
const API = 'https://us-central1-b3-games.cloudfunctions.net/classPointerShareAuth';
const STUDENT_API = 'https://us-central1-b3-games.cloudfunctions.net/funTorahStudentAuth';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const PORT = 9319;
const STUB_EMPTY = ['site-settings.js', 'dashboard-session.js', 'firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-database-compat.js', 'firebase-storage-compat.js'];

test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,BlockInsecurePrivateNetworkRequests'] } });
test.describe.configure({ mode: 'serial' });
test.setTimeout(150000);

let peerServer, backend;

// ---- the real backend handler on an in-memory database (same approach as the unit tests) ----
function makeBackend() {
  const source = fs.readFileSync(path.join(ROOT, 'backend/functions/class-pointer-share-auth.js'), 'utf8');
  const rows = new Map();
  const members = { avi: 'Avi Synthetic', benny: 'Benny Synthetic' };
  rows.set('b3Games/workspaces/b3-2026/classes/et', { name: 'ET', active: true, members: { avi: { active: true }, benny: { active: true } } });
  rows.set('b3Games/workspaces/b3-2026/classes/wt', { name: 'WT', active: true, members: { wes: { active: true } } });
  rows.set('b3Games/workspaces/b3-2026/teachers/teacher-et', { active: true, classIds: { et: true } });
  for (const [id, name] of Object.entries({ ...members, wes: 'Wes Synthetic' })) rows.set('b3Games/students/' + id + '/profile', { name, active: true });
  for (const id of ['avi', 'benny']) rows.set('b3Games/workspaces/b3-2026/classes/et/members/' + id, { active: true });
  rows.set('b3Games/workspaces/b3-2026/classes/wt/members/wes', { active: true });
  const passcodes = { avi: '1111', benny: '2222', wes: '3333' };
  const ref = p => ({
    once: async () => ({ val: () => { const v = rows.get(p); return v === undefined ? null : JSON.parse(JSON.stringify(v)); } }),
    set: async v => { if (v === null) rows.delete(p); else rows.set(p, JSON.parse(JSON.stringify(v))); },
    transaction: async cb => { const before = rows.get(p) ?? null, after = cb(before === null ? null : JSON.parse(JSON.stringify(before))); if (after === undefined) return { committed: false, snapshot: { val: () => before } }; rows.set(p, after); return { committed: true, snapshot: { val: () => after } }; }
  });
  let handler;
  vm.runInNewContext(source, { module: { exports: {} }, exports: {}, Buffer, Date, console, require: name => {
    if (name === 'firebase-functions/v2/https') return { onRequest: (_o, fn) => { handler = fn; return fn; } };
    if (name === 'firebase-admin') return { apps: [{}], database: () => ({ ref }), auth: () => ({ verifyIdToken: async t => ({ uid: t }) }) };
    if (name === 'node:crypto') return require('node:crypto');
    if (name === './student-locks-core.cjs') return { featureLockedForClass: () => false };
    if (name === './student-passcodes.cjs') return { readPasscode: async (_g, id) => ({ passcode: passcodes[id] || '' }), key: s => typeof s === 'string' && /^[a-z0-9_-]+$/i.test(s), equal: (a, b) => a === b };
    throw Error(name);
  } });
  const post = (body, authorization, ip = '10.0.0.1') => new Promise(async resolve => {
    const result = { status: 200, body: null };
    await handler({ method: 'POST', body, ip, headers: authorization ? { authorization } : {} }, { set() { return this; }, status(c) { result.status = c; return this; }, json(v) { result.body = v; resolve(result); return this; } });
    resolve(result);
  });
  const log = [];
  return { rows, post, log, publishSession(room, classId = 'et', teacherUid = 'teacher-et') { rows.set('b3Games/workspaces/b3-2026/classes/' + classId + '/classPointerSessions/' + room, { roomId: room, createdAt: Date.now(), teacherUid }); }, publishActivityRequest(room, shareRequestAt = Date.now(), classId = 'et', teacherUid = 'teacher-et') { const session = { roomId: room, createdAt: Date.now(), teacherUid, studentScreenSharing: true, shareRequest: { at: shareRequestAt } }; rows.set('b3Games/workspaces/b3-2026/classes/' + classId + '/classPointerSessions/' + room, session); return session; } };
}

test.beforeAll(async () => {
  test.skip(!process.env.PEER_MODULE && !process.env.PEER_CLOUD, 'set PEER_MODULE (local signaling) or PEER_CLOUD=1 (public PeerJS) to run the real-browser test');
  if (!process.env.PEER_CLOUD && !process.env.PEER_EXTERNAL) { const { PeerServer } = require(process.env.PEER_MODULE); peerServer = PeerServer({ port: PORT, path: '/', allow_discovery: false }); }
  backend = makeBackend();
});
test.afterAll(async () => { try { peerServer && peerServer.close && peerServer.close(); } catch { /* done */ } });

async function wire(context, { token, student, extra, session, realFirebase = false } = {}) {
  await context.route(BASE + '/**', route => {
    const url = new URL(route.request().url()); let p = decodeURIComponent(url.pathname);
    if (p === '/blank.html') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><script src="/class-pointer-prototype/vendor/peerjs-1.5.5.min.js"></script>' });
    if (p === '/firebase-app-compat.js' || p === '/firebase-database-compat.js') {
      const name = p.slice(1), sdk = process.env.FIREBASE_SDK_DIR;
      if (!sdk) return route.fulfill({ status: 500, body: 'FIREBASE_SDK_DIR is required' });
      return route.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(path.join(sdk, name), 'utf8') });
    }
    if (p === '/activity-test.html') {
      const firebaseTags = realFirebase ? '<script src="/firebase-app-compat.js"></script><script src="/firebase-database-compat.js"></script><script>firebase.initializeApp({projectId:"demo-pointer-test",databaseURL:"http://127.0.0.1:9009?ns=demo-pointer-test"});firebase.database().useEmulator("127.0.0.1",9009)</script>' : '';
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta charset="utf-8"></head><body><main id="stage"></main>' + firebaseTags + '<script src="/class-pointer-prototype/vendor/peerjs-1.5.5.min.js"></script><script defer src="/class-pointer-prototype/activity-share.js"></script></body></html>' });
    }
    const file = process.env.OLD_CLASSROOM && p.endsWith('/class-pointer-prototype/classroom.js') ? process.env.OLD_CLASSROOM : path.join(ROOT, p); // negative control: the page as it was before the fix
    if (STUB_EMPTY.some(n => p.endsWith('/' + n)) || p.endsWith('/firebase-config.js') || p.includes('/vendor/firebase/')) return route.fulfill({ contentType: 'text/javascript', body: '' });
    if ((!file.startsWith(ROOT) && file !== process.env.OLD_CLASSROOM) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ contentType: MIME[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
  });
  await context.route('https://www.gstatic.com/**', route => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await context.route(STUDENT_API, async route => {
    const body = JSON.parse(route.request().postData() || '{}');
    const ok = body.action === 'verify' && student && body.studentId === student.id && body.pin === student.pin;
    route.fulfill({ status: ok ? 200 : 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok }) });
  });
  await context.route(API, async route => {
    const req = route.request(), body = JSON.parse(req.postData() || '{}');
    const res = await backend.post(body, req.headers()['authorization'], 'ip-' + (token || 'student'));
    backend.log.push({ action: body.action, status: res.status });
    route.fulfill({ status: res.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(res.body) });
  });
  await context.addInitScript(({ port, token, student, extra, session, realFirebase }) => {
    // local signaling server instead of the public PeerJS cloud
    // (port 0 = PEER_CLOUD: keep the real public PeerJS service, exactly as the live site uses it)
    if (port) { let RealPeer; Object.defineProperty(window, 'Peer', { configurable: true, get() { return RealPeer && function (id, opts) { return new RealPeer(id, { host: 'localhost', port, secure: false, ...(opts || {}) }); }; }, set(v) { RealPeer = v; } }); }
    const noop = () => {};
    const ref = path => ({ set: async () => {}, update: async () => {}, remove: async () => {}, on: (_event, callback) => { if (session && path.includes('/classPointerSessions')) { window.__activitySessionCallback = callback; setTimeout(() => callback({ val: () => ({ [session.roomId]: session }) }), 0); } }, off: noop, once: async () => ({ val: () => null }), onDisconnect: () => ({ remove: noop, set: noop }) });
    if (!realFirebase) window.firebase = { apps: [{}], initializeApp: noop, auth: () => ({ currentUser: token ? { uid: token, getIdToken: async () => token } : null, onAuthStateChanged: cb => cb(token ? { uid: token } : null) }), database: () => ({ ref }), storage: () => ({ ref }) };
    window.B3_FIREBASE_CONFIG = {}; window.B3SiteSettings = { onAuthStateChanged(cb) { if (String(new Error().stack).includes('teacher-page-guard')) setTimeout(() => cb({ uid: 'synthetic-teacher' }, true, { authorized: true, role: 'teacher', classIds: [] }), 0); } };
    window.FunTorahStudentClass = { resolve: async () => ({ workspaceId: 'b3-2026', classId: student?.classId || 'et' }) };
    if (student) { sessionStorage.setItem('b3Games_studentId', student.id); sessionStorage.setItem('b3Games_classPin', student.pin); sessionStorage.setItem('b3Games_studentClass', student.classId); sessionStorage.setItem('b3Games_studentName', student.name); }
    if (extra === 'canvas') { // synthetic "screen" for this browser only
      window.__captureStreams = [];
      if (navigator.mediaDevices) Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { configurable: true, value: async () => {
        const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180; const c = canvas.getContext('2d'); c.fillStyle = '#1d4ed8'; c.fillRect(0, 0, 320, 180);
        const stream = canvas.captureStream(5); setInterval(() => { c.fillStyle = '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'); c.fillRect(0, 0, 320, 180); }, 200);
        window.__captureStreams.push(stream); return stream;
      } });
    }
  }, { port: process.env.PEER_CLOUD ? 0 : PORT, token, student, extra, session, realFirebase });
}

async function startTeacher(browser) {
  const context = await browser.newContext();
  await wire(context, { token: 'teacher-et', extra: 'canvas' });
  const page = await context.newPage();
  page.on('pageerror', e => console.log('teacher pageerror:', e.message)); page.on('console', m => { if (['error','warning'].includes(m.type())) console.log('teacher console:', m.text().slice(0, 400)); });
  await page.goto(BASE + '/class-pointer-prototype/classroom.html?dashboard=teacher&class=et');
  await expect.poll(() => page.evaluate(() => (document.getElementById('joinLink') || {}).value || ''), { timeout: 20000 }).toContain('room=');
  const room = new URL(await page.inputValue('#joinLink')).searchParams.get('room');
  backend.publishSession(room);
  return { context, page, room };
}
async function joinStudent(browser, room, student, handoffClass) {
  const context = await browser.newContext();
  await wire(context, { student });
  const page = await context.newPage();
  page.on('pageerror', e => console.log('student pageerror:', e.message)); 
  await page.addInitScript(({ room, student, handoffClass }) => sessionStorage.setItem('classPointerDashboardJoin', JSON.stringify({ room, name: student.name, studentId: student.id, classId: handoffClass || student.classId, at: Date.now() })), { room, student, handoffClass });
  await page.goto(BASE + '/class-pointer-prototype/classroom.html?dashboard=student&room=' + encodeURIComponent(room));
  return { context, page };
}
const roster = page => page.evaluate(() => document.getElementById('roster').textContent);
const AVI = { id: 'avi', name: 'x', pin: '1111', classId: 'et' };
const BENNY = { id: 'benny', name: 'y', pin: '2222', classId: 'et' };

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';

async function setup(browser, { zones } = {}) {
  const t = await startTeacher(browser);
  const a = await joinStudent(browser, t.room, AVI), b = await joinStudent(browser, t.room, BENNY);
  await expect.poll(() => roster(t.page), { timeout: 30000 }).toMatch(/Avi Synthetic — admitted[\s\S]*Benny Synthetic — admitted|Benny Synthetic — admitted[\s\S]*Avi Synthetic — admitted/);
  // The teacher gives Avi Select and Benny Draw only (the Everyone buttons and the per-student level do the same).
  await t.page.evaluate(() => { window.ClassPointerRoster.setLevelForName('Avi Synthetic', 'select'); window.ClassPointerRoster.setLevelForName('Benny Synthetic', 'pen'); });
  await expect(t.page.locator('#openWhiteboard')).toBeEnabled({ timeout: 10000 });
  await t.page.evaluate(() => document.getElementById('openWhiteboard').click());
  await expect.poll(() => t.page.evaluate(() => window.ClassPointerPdf.zones.available()), { timeout: 15000 }).toBe(true);
  if (zones) await t.page.evaluate(list => window.ClassPointerPdf.zones.set(list, false), zones);
  await t.page.evaluate(img => {
    const B = window.ClassPointerBridge;
    B.submitStroke({ tool: 'picture', color: '#1f2937', size: .016, points: [{ x: .1, y: .2 }, { x: .25, y: .4 }], image: img });
    B.submitStroke({ tool: 'text', color: '#c62828', size: .04, points: [{ x: .35, y: .3 }, { x: .5, y: .36 }], text: 'Hello' });
    B.submitStroke({ tool: 'rectangle', color: '#2e7d32', size: .008, points: [{ x: .6, y: .6 }, { x: .85, y: .85 }] });
  }, PNG);
  await expect.poll(() => t.page.evaluate(() => window.ClassPointerBridge.highlights().length), { timeout: 10000 }).toBe(3);
  for (const s of [a, b]) { await s.page.setViewportSize({ width: 1280, height: 1500 }); await s.page.evaluate(() => document.getElementById('pdfContent').scrollIntoView({ block: 'start' })); }
  const marks = () => t.page.evaluate(() => window.ClassPointerBridge.highlights().map(s => ({ tool: s.tool, owner: s.owner, text: s.text, x1: +s.points[0].x.toFixed(3), y1: +s.points[0].y.toFixed(3), x2: +s.points[1].x.toFixed(3), y2: +s.points[1].y.toFixed(3) })));
  const drag = async (s, fx, fy, tx, ty) => {
    const box = await s.page.locator('#pdfContent').boundingBox();
    await s.page.mouse.move(box.x + box.width * fx, box.y + box.height * fy); await s.page.mouse.down();
    await s.page.mouse.move(box.x + box.width * tx, box.y + box.height * ty, { steps: 6 }); await s.page.mouse.up(); await s.page.waitForTimeout(700);
  };
  const pickSelect = async s => {
    await expect.poll(() => s.page.evaluate(() => { const o = [...document.getElementById('studentTool').options].find(x => x.value === 'select'); return !!o && !o.disabled; }), { timeout: 15000 }).toBe(true);
    await s.page.getByRole('button', { name: 'Select', exact: true }).first().click();
  };
  return { t, a, b, marks, drag, pickSelect };
}

test('Select permission, no zones: Avi moves, resizes and edits the teacher\'s picture, shape and words; Benny (Draw only) cannot', async ({ browser }) => {
  const { t, a, b, marks, drag, pickSelect } = await setup(browser);
  // Benny (Draw only) picks the teacher's picture and drags it: nothing moves.
  await pickSelect(b);
  await drag(b, .17, .3, .17, .6);
  await b.page.waitForTimeout(1200);
  expect((await marks())[0].y1).toBeCloseTo(.2, 2);
  await b.page.screenshot({ path: test.info().outputPath('benny-cannot-move.png') });
  // Avi moves the picture.
  await pickSelect(a);
  await drag(a, .17, .3, .17, .5);
  await expect.poll(async () => (await marks())[0].y1, { timeout: 10000 }).toBeCloseTo(.4, 1);
  expect((await marks())[0].owner).toBe('teacher');
  // ... resizes it with a corner.
  const before = (await marks())[0];
  await drag(a, before.x2, before.y2, before.x2 + .08, before.y2 + .1);
  await expect.poll(async () => { const m = (await marks())[0]; return m.x2 - m.x1; }, { timeout: 10000 }).toBeGreaterThan(before.x2 - before.x1 + .03);
  await a.page.screenshot({ path: test.info().outputPath('avi-moved-and-resized-picture.png') });
  // ... moves the shape and the words.
  await drag(a, .7, .7, .5, .55);
  await expect.poll(async () => (await marks())[2].x1, { timeout: 10000 }).toBeLessThan(.5);
  await drag(a, .37, .32, .37, .15);
  await expect.poll(async () => (await marks())[1].y1, { timeout: 10000 }).toBeLessThan(.25);
  // ... and changes what the words say: a second click on picked words opens them for typing.
  const words = (await marks()).find(m => m.tool === 'text');
  const box = await a.page.locator('#pdfContent').boundingBox();
  const at = [box.x + box.width * (words.x1 + .02), box.y + box.height * (words.y1 + .01)];
  await a.page.mouse.click(at[0], at[1]); await a.page.waitForTimeout(300);
  await a.page.mouse.click(at[0], at[1]); await a.page.waitForTimeout(500);
  await expect(a.page.locator('.board-text-inline')).toBeVisible({ timeout: 5000 });
  await a.page.keyboard.press('Control+A'); await a.page.keyboard.type('Changed by Avi');
  await a.page.screenshot({ path: test.info().outputPath('avi-editing-words.png') });
  await a.page.keyboard.press('Control+Enter');
  await expect.poll(async () => (await marks()).filter(m => m.tool === 'text').map(m => m.text).join(' '), { timeout: 10000 }).toContain('Changed by Avi');
  expect((await marks()).find(m => m.tool === 'text').owner).toBe('teacher');
  await t.page.screenshot({ path: test.info().outputPath('teacher-sees-avis-changes.png') });
  for (const s of [a, b]) await s.context.close();
  await t.context.close();
});

test('Select permission with zones: Avi can only change pieces inside his own box; Benny\'s box is not his', async ({ browser }) => {
  const { t, a, marks, drag, pickSelect } = await setup(browser, { zones: [
    { id: 'z1', x: .05, y: .1, w: .5, h: .5, owners: [{ k: 'avi', n: 'Avi Synthetic' }] },
    { id: 'z2', x: .55, y: .55, w: .4, h: .4, owners: [{ k: 'benny', n: 'Benny Synthetic' }] }] });
  await expect.poll(() => a.page.locator('.board-zone-box.mine').count(), { timeout: 20000 }).toBe(1);
  await pickSelect(a);
  await drag(a, .17, .3, .17, .45);                                // the picture is inside Avi's box
  await expect.poll(async () => (await marks())[0].y1, { timeout: 10000 }).toBeGreaterThan(.3);
  await drag(a, .17, .42, .17, .85);                               // dragged out of his box: it stops at the edge
  await a.page.waitForTimeout(800);
  expect((await marks())[0].y2).toBeLessThanOrEqual(.6 + .001);
  await drag(a, .7, .7, .4, .4);                                   // the shape is in Benny's box: it stays
  await a.page.waitForTimeout(1200);
  expect((await marks())[2].x1).toBeCloseTo(.6, 2);
  await a.page.screenshot({ path: test.info().outputPath('avi-zone-select.png') });
  await a.context.close(); await t.context.close();
});
