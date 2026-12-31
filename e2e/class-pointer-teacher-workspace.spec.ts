import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { tilesWindow } from '../e2e-staging/tiles-window';

// Real Classroom Pointer teacher page with synthetic, local-only services:
// no Firebase, no real students, no network. A stand-in PeerJS object opens the
// classroom immediately so the teacher workspace can be exercised in CI.
const ROOT = path.resolve(__dirname, '..');
const BASE = 'https://pointer-ui.test';
const SHARE_API = 'https://us-central1-b3-games.cloudfunctions.net/classPointerShareAuth';
const STUDENT_API = 'https://us-central1-b3-games.cloudfunctions.net/funTorahStudentAuth';
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };
// Classroom Pointer is used in Chrome/Edge; the native resize corner and screen capture are Chromium behaviour.
test.skip(({ browserName }) => browserName !== 'chromium', 'Classroom Pointer teacher workspace runs in Chrome/Edge');

const shot = async (page: Page, name: string) => { if (process.env.POINTER_SHOTS) await page.screenshot({ path: path.join(process.env.POINTER_SHOTS, name + '.png') }); };
const STUB_EMPTY = ['site-settings.js', 'dashboard-session.js', 'firebase-config.js', 'guest-mode.js'];

async function wire(context: BrowserContext, opts: { student?: any; session?: any; realSession?: boolean } = {}) {
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === BASE) {
      const p = decodeURIComponent(url.pathname);
      if (p.includes('/vendor/firebase/')) return route.fulfill({ contentType: 'text/javascript', body: '' });
      if (p === '/activity-test.html') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><main>Synthetic activity</main><script defer src="/class-pointer-prototype/activity-share.js"></script></body></html>' });
      if (STUB_EMPTY.some(n => p.endsWith('/' + n)) && !(opts.realSession && p.endsWith('/dashboard-session.js'))) return route.fulfill({ contentType: 'text/javascript', body: '' });
      const file = path.join(ROOT, p);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ contentType: MIME[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
    }
    if (url.hostname === 'www.gstatic.com') return route.fulfill({ contentType: 'text/javascript', body: '' });
    if (url.href.startsWith(SHARE_API) || url.href.startsWith(STUDENT_API)) return route.fallback();
    return route.abort();
  });
  await context.addInitScript(({ student, session, realSession }) => {
    // Stand-in PeerJS: opens at once, never contacts a signaling server.
    class FakePeer {
      id: string; handlers: Record<string, Function[]> = {}; open = false; destroyed = false; disconnected = false;
      constructor(id?: string) { this.id = typeof id === 'string' ? id : 'class-pointer-' + crypto.randomUUID(); setTimeout(() => { this.open = true; this.emit('open', this.id); }, 20); }
      on(e: string, f: Function) { (this.handlers[e] ||= []).push(f); return this; }
      once(e: string, f: Function) { const w = (...a: any[]) => { this.off(e, w); f(...a); }; return this.on(e, w); }
      off(e: string, f: Function) { this.handlers[e] = (this.handlers[e] || []).filter(x => x !== f); return this; }
      emit(e: string, ...a: any[]) { (this.handlers[e] || []).slice().forEach(f => f(...a)); }
      destroy() { this.destroyed = true; this.emit('close'); }
      disconnect() {} reconnect() {}
      connect() { return null; } call() { return null; }
    }
    Object.defineProperty(window, 'Peer', { configurable: true, get: () => FakePeer, set: () => {} });
    const noop = () => {};
    const ref = (p: string): any => ({
      child: (c: string) => ref(p + '/' + c), set: async () => {}, update: async () => {}, remove: async () => {}, off: noop,
      once: async () => ({ val: () => (/\/classes\/pointer_test$/.test(p) ? { name: 'Pointer Test', active: true, toolGrants: { 'class-pointer': true }, members: {} }
        // Class Pointer is open for the boys here, so the "Class Pointer is closed, open it?" dialog (class-pointer-open-check.js) stays away.
        : /\/classes\/pointer_test\/itemAccess$/.test(p) ? { defaultOn: { 'class-pointer': true } } : null) }), onDisconnect: () => ({ remove: async () => {}, set: async () => {}, cancel: async () => {} }),
      on: (_e: string, cb: Function) => { if (session && p.includes('/classPointerSessions')) { (window as any).__sessionCallback = cb; setTimeout(() => cb({ val: () => ({ [session.roomId]: session }) }), 0); } },
    });
    // One shared sign-in per browser profile, like Firebase: tests can switch it to simulate another tab signing in.
    const authListeners: Function[] = [];
    const auth = { currentUser: { uid: 'synthetic-teacher', getIdToken: async () => 'synthetic-teacher' } as any, onAuthStateChanged: (cb: Function) => { authListeners.push(cb); cb(auth.currentUser); return noop; } };
    (window as any).__switchAccount = (uid: string | null) => { auth.currentUser = uid ? { uid, getIdToken: async () => uid } : null; authListeners.forEach(cb => cb(auth.currentUser)); };
    (window as any).__writes = [];
    const writeLog = (op: string, p: string, v?: any) => (window as any).__writes.push({ op, p, v, uid: auth.currentUser?.uid || null });
    (window as any).firebase = { apps: [{}], initializeApp: noop, auth: () => auth, database: Object.assign(() => ({ ref: (p: string) => { const r = ref(p); return { ...r, child: (c: string) => (window as any).firebase.database().ref(p + '/' + c), set: async (v: any) => writeLog('set', p, v), update: async (v: any) => writeLog('update', p, v), remove: async () => writeLog('remove', p) }; } }), { ServerValue: { TIMESTAMP: 0 } }), storage: () => ({ ref }) };
    (window as any).B3_FIREBASE_CONFIG = {}; (window as any).B3_APP_CONTEXT = { workspaceId: 'b3-2026' };
    (window as any).B3SiteSettings = { onAuthStateChanged: realSession ? (cb: Function) => setTimeout(() => cb({ uid: 'synthetic-teacher' }, true, { authorized: true, role: 'teacher', classIds: ['pointer_test'] }), 0)
      // Other tests stub the dashboard session, so nothing else listens; only the page's teacher guard (teacher-page-guard.js) is answered, as a real teacher.
      : (cb: Function) => { if (String(new Error().stack).includes('teacher-page-guard')) setTimeout(() => cb({ uid: 'synthetic-teacher' }, true, { authorized: true, role: 'teacher', classIds: ['pointer_test'] }), 0); },
      signInWithGoogle: async () => { (window as any).__switchAccount('synthetic-teacher'); } };
    (window as any).FunTorahStudentClass = { resolve: async () => ({ workspaceId: 'b3-2026', classId: 'pointer_test' }) };
    if (!student && !realSession) {
      (window as any).ClassPointerDashboard = {
        ready: Promise.resolve({}),
        students: async () => [{ id: 'pt1', name: 'Pointer Test Student One' }, { id: 'pt2', name: 'Pointer Test Student Two' }],
        updateActivityPermissions: async () => {}, publish: async () => {}, requestScreenSharing: async () => {},
        requestStudentDestination: async () => {}, setStudentScreenSharing: async () => {}, end: async () => {},
      };
    } else if (student) {
      sessionStorage.setItem('b3Games_studentId', student.id); sessionStorage.setItem('b3Games_classPin', student.pin);
      (window as any).__displayMediaCalls = 0;
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { configurable: true, value: async () => {
        (window as any).__displayMediaCalls++;
        const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180; canvas.getContext('2d')!.fillRect(0, 0, 320, 180);
        const stream = canvas.captureStream(5); const track = stream.getVideoTracks()[0];
        const settings = track.getSettings.bind(track); (track as any).getSettings = () => ({ ...settings(), displaySurface: 'monitor' });
        return stream;
      } });
    }
  }, { student: opts.student || null, session: opts.session || null, realSession: !!opts.realSession });
}

async function openTeacher(page: Page) {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(BASE + '/class-pointer-prototype/classroom.html?dashboard=teacher&class=pointer_test');
  await expect.poll(() => page.evaluate(() => (document.getElementById('joinLink') as HTMLInputElement | null)?.value || ''), { timeout: 20000 }).toContain('room=');
  return errors;
}
async function enterFullScreen(page: Page) {
  await page.evaluate(() => (document.getElementById('fullScreenLesson') as HTMLButtonElement).click());
  await expect(page.locator('#stage')).toHaveClass(/lesson-fullscreen/);
}

// Commit 58095c86 ("Compact Students panel") replaced the large resizable drawer with a compact
// 300px popover (resize:none). It must still float over the lesson and be draggable by its heading.
test('full-screen Students panel is a compact popover that can be dragged by its heading', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context);
  const page = await context.newPage(); const errors = await openTeacher(page);
  await enterFullScreen(page);
  // The old dock is gone (#770): the yellow Students button on the drawing toolbar opens the panel in full screen.
  await page.locator('#fttAnnotate [data-action="students"]').click();
  const drawer = page.locator('#stage .cp-permissions-sidebar.cp-drawer-overlay.cp-overlay-open');
  await expect(drawer).toBeVisible();
  const before = (await drawer.boundingBox())!;
  expect(Math.round(before.width)).toBe(300);
  expect(before.height).toBeGreaterThanOrEqual(150);
  expect(await drawer.evaluate((el: HTMLElement) => getComputedStyle(el).resize)).toBe('none');

  const head = drawer.locator('.cp-drawer-head');
  const h = (await head.boundingBox())!;
  await page.mouse.move(h.x + 30, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x - 100, h.y + 90, { steps: 8 });
  await page.mouse.up();
  const moved = (await drawer.boundingBox())!;
  await shot(page, 'drawer-moved');
  expect(moved.x).toBeLessThan(before.x - 80);
  expect(moved.y).toBeGreaterThan(before.y + 50);

  expect(Math.round(moved.width)).toBe(Math.round(before.width));
  // Inline sizes (the drawer's own layout code) must still win over the compact stylesheet.
  await drawer.evaluate((el: HTMLElement) => { el.style.width = '420px'; el.style.height = '300px'; });
  expect(Math.round((await drawer.boundingBox())!.width)).toBe(420);

  // Permission rows still work inside the moved panel and leaving full screen restores the normal layout.
  await expect(drawer.getByText('Pointer Test Student One').first()).toBeVisible();
  await page.locator('#fttAnnotate [data-action="fullscreen"]').click();
  await expect(page.locator('#stage')).not.toHaveClass(/lesson-fullscreen/);
  const restored = await page.locator('.cp-permissions-sidebar').evaluate((el: HTMLElement) => ['left', 'top', 'width', 'height'].map(k => el.style.getPropertyValue(k)).join(''));
  expect(restored).toBe('');
  expect(errors).toEqual([]);
  await context.close();
});

test('full screen: the drawing toolbar is the only toolbar and its Switch presentation menu opens clear choices', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context);
  const page = await context.newPage(); const errors = await openTeacher(page);
  await enterFullScreen(page);
  // The old dock and its left rail are gone (#770).
  await expect(page.locator('.teacher-dock, #studentDock, #fullscreenTeacherToolbar')).toHaveCount(0);
  await expect(page.locator('#teacherDock')).toBeHidden();
  const bar = page.locator('#fttAnnotate .fa-bar');
  await expect(bar).toBeVisible();
  // The toolbar has its own strip: the lesson starts to the right of it.
  const barBox = (await bar.boundingBox())!;
  await expect.poll(async () => (await page.locator('#stage').boundingBox())!.x).toBeGreaterThanOrEqual(barBox.x + barBox.width);
  // In full screen the top bar is hidden, so the class buttons (Slides) are on the bottom bar.
  const moreButton = page.locator('#fttAnnotate [data-action="slides"]');
  await moreButton.click();
  const menu = page.locator('#fttAnnotate .fa-fly.fa-tiles');
  await expect(menu).toBeVisible();
  await shot(page, 'lesson-menu');
  const rows = menu.locator('button');
  expect(await rows.count()).toBeGreaterThanOrEqual(5);
  for (const row of await rows.all()) expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(38);
  await menu.getByRole('button', { name: 'Whiteboard', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).ClassPointerPdf.isOpen())).toBe(true);
  // Live in full screen: the toolbar shows the red Stop, and the pen draws with the lesson's own tool.
  // Nothing from the page behind lies on top of the full-screen lesson: where the tabs and the red Stop sit on the page, the lesson is in front.
  expect(await page.evaluate(() => ['.cp-workspace-tabs', '#cpStopBtn'].map(sel => {
    const r = document.querySelector(sel)!.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return r.width > 0 && !!top && !!top.closest('#stage') && !top.closest('.cp-tabs-row');
  }))).toEqual([true, true]);
  // A new whiteboard opens on the pointer/select tool (whiteboard round 1), so nothing is drawn by accident.
  await expect(bar.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => (document.getElementById('teacherTool') as HTMLSelectElement).value)).toBe('select');
  await moreButton.click();
  await page.locator('#fttAnnotate .fa-fly').getByRole('button', { name: /Close whiteboard/ }).click();
  await expect.poll(() => page.evaluate(() => (window as any).ClassPointerPdf.isOpen())).toBe(false);
  expect(errors).toEqual([]);
  await context.close();
});

async function inkCount(page: Page) { return page.locator('#pdfInk path').count(); }
async function boardPixel(page: Page, fx: number, fy: number) {
  return page.evaluate(async ({ fx, fy }) => {
    const frame = document.querySelector('#pdfContent iframe.lesson-webpage') as HTMLIFrameElement;
    const img = frame.contentDocument!.querySelector('img') as HTMLImageElement;
    if (!img.complete) await new Promise(r => { img.onload = r; });
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const x = c.getContext('2d')!; x.drawImage(img, 0, 0);
    return [...x.getImageData(Math.floor(fx * c.width), Math.floor(fy * c.height), 1, 1).data].slice(0, 3);
  }, { fx, fy });
}
// The drawing toolbar opens in its own strip on the left shortly after a lesson starts (#770): the lesson moves
// right and gets a little narrower, and the whiteboard opens on Select (the tests then pick the pen to draw). Positions
// measured before that are stale, so wait until the strip is there, the pen is chosen and the lesson has stopped moving.
async function whiteboardSettled(page: Page) {
  await expect(page.locator('body')).toHaveClass(/cp-tool-gutter/);
  await expect.poll(() => page.evaluate(() => (document.getElementById('teacherTool') as HTMLSelectElement).value)).toBe('select');
  await page.locator('#fttAnnotate .fa-bar').getByRole('button', { name: 'Pen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (document.getElementById('teacherTool') as HTMLSelectElement).value)).toBe('pen');
  const bar = (await page.locator('#fttAnnotate .fa-bar').boundingBox())!;
  let last = '';
  await expect.poll(async () => {
    const box = (await page.locator('#pdfContent').boundingBox())!, now = JSON.stringify(box), still = now === last && box.x >= bar.x + bar.width;
    last = now; return still;
  }, { intervals: [200] }).toBe(true);
}
async function pasteRedPicture(page: Page) {
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 400; c.height = 200;
    const x = c.getContext('2d')!; x.fillStyle = '#e11d48'; x.fillRect(0, 0, 400, 200);
    const blob: Blob = await new Promise(r => c.toBlob(b => r(b!), 'image/png'));
    const data = new DataTransfer(); data.items.add(new File([blob], 'screenshot.png', { type: 'image/png' }));
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
}
async function pasteWords(page: Page, text: string) {
  await page.evaluate((value) => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: async () => [{ types: ['text/plain'], getType: async () => new Blob([value], { type: 'text/plain' }) }] } });
  }, text);
  await page.locator('#fttAnnotate [data-action="insert"]').click();
  await page.locator('#fttAnnotate .fa-fly').getByRole('button', { name: /Paste/ }).click();
}
// The teacher's own controls on this page: the "Shapes ▾" menu in the tool bar above the lesson.
// Works with the Shapes menu on the teacher tool bar, and with the single drawing toolbar (#821) once that is merged.
const NEW_TOOLBAR_SHAPE: Record<string, string> = { line: 'Line', 'pen-arrow': 'Arrow', rectangle: 'Rectangle', ellipse: 'Circle', triangle: 'Triangle' };
async function choosePenShape(page: Page, label: string, tool: string) {
  const menu = page.locator('#teacherDock').getByRole('button', { name: 'Shapes ▾' });
  if (await menu.count()) {
    await menu.click();
    await page.locator('#tbPenShapes').getByRole('button', { name: label, exact: true }).click();
    await expect(page.locator('#tbPenShapes')).toBeHidden();
  } else if (tool === 'text') {
    await page.locator('#fttAnnotate button[data-tool="text"]').click();
  } else {
    await page.locator('#fttAnnotate button[data-tool="shape"]').click();
    await page.locator(`#fttAnnotate .fa-fly button[title="${NEW_TOOLBAR_SHAPE[tool]}"]`).click();
  }
  await expect(page.locator('#teacherTool')).toHaveValue(tool);
}
// The lesson can move sideways a moment after a whiteboard opens (the drawing toolbar takes its place), so measure it once it is still.
async function settledContentBox(page: Page) {
  let last = '';
  await expect.poll(async () => { const now = JSON.stringify(await page.locator('#pdfContent').boundingBox()), still = now === last; last = now; return still; }, { intervals: [250] }).toBe(true);
  return (await page.locator('#pdfContent').boundingBox())!;
}

test('teacher pastes editable text onto the shared whiteboard and can edit it', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context);
  const page = await context.newPage(); const errors = await openTeacher(page);
  await page.evaluate(() => (document.getElementById('openWhiteboard') as HTMLButtonElement).click());
  await expect(page.locator('#pdfContent iframe.lesson-webpage')).toHaveCount(1);
  await pasteWords(page, 'Read this lesson');
  const mark = page.locator('#pdfInk text[data-text-mark]').filter({ hasText: 'Read this lesson' });
  await expect(mark).toBeVisible();
  await page.locator('#fttAnnotate button[data-tool="text"]').click();
  await page.locator('#fttAnnotate .fa-fly').getByRole('button', { name: /Edit latest text/ }).click();
  await page.locator('#pdfTextEditInput').fill('Updated lesson note');
  await page.locator('#pdfTextEditInput').press('Control+Enter');
  await expect(page.locator('#pdfInk text[data-text-mark]')).toHaveCount(1);
  await expect(page.locator('#pdfInk text[data-text-mark]')).toHaveText('Updated lesson note');
  expect(await page.evaluate(() => (window as any).ClassPointerBridge.highlights().some((s: any) => s.tool === 'text' && s.text === 'Updated lesson note'))).toBe(true);
  expect(errors).toEqual([]);
  await context.close();
});

test('New Slides starts a new blank whiteboard right from the board, and asks first when the old one could not be saved', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context);
  const page = await context.newPage(); const errors = await openTeacher(page);
  const dialogs: string[] = [];
  page.on('dialog', async d => { dialogs.push(d.message()); await d.dismiss(); });
  await page.evaluate(() => (document.getElementById('openWhiteboard') as HTMLButtonElement).click());
  await expect(page.locator('#pdfContent iframe.lesson-webpage')).toHaveCount(1);
  const slidesTile = () => page.locator('#fttAnnotate .fa-fly').getByRole('button', { name: /New slides/ });
  const newSlides = { first: () => ({ click: async () => { await page.locator('[data-top="slides"]').click(); await slidesTile().click(); } }) };
  // An untouched board: New slides is in the Slides panel.
  await page.locator('[data-top="slides"]').click();
  await expect(slidesTile()).toBeVisible();
  await page.locator('[data-top="slides"]').click();
  const first = await page.evaluate(() => (window as any).ClassPointerPdf.boardId());
  expect(first).toBeTruthy();
  await pasteWords(page, 'First lesson');
  await expect(page.locator('#pdfInk text[data-text-mark]').filter({ hasText: 'First lesson' })).toBeVisible();
  // There is work on the board and saving to My files is not available on this synthetic page: the teacher is asked, and
  // saying no keeps the board exactly as it is.
  await newSlides.first().click();
  await expect.poll(() => dialogs.length).toBe(1);
  expect(dialogs[0]).toMatch(/could not be saved to My files.*lost/);
  expect(await page.evaluate(() => (window as any).ClassPointerPdf.boardId())).toBe(first);
  await expect(page.locator('#pdfInk text[data-text-mark]').filter({ hasText: 'First lesson' })).toBeVisible();
  // Saying yes starts a new, blank whiteboard for the class.
  page.removeAllListeners('dialog');
  page.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await newSlides.first().click();
  await expect.poll(() => page.evaluate(() => (window as any).ClassPointerPdf.boardId()), { timeout: 15000 }).not.toBe(first);
  await expect(page.locator('#pdfInk text[data-text-mark]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).ClassPointerBridge.highlights().length)).toBe(0);
  expect(errors).toEqual([]);
  await context.close();
});

test('teacher whiteboard draws solid pen shapes and adds/edits Hebrew multiline text', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context);
  const page = await context.newPage(); const errors = await openTeacher(page);
  await page.evaluate(() => (document.getElementById('openWhiteboard') as HTMLButtonElement).click());
  await expect(page.locator('#pdfContent iframe.lesson-webpage')).toHaveCount(1);
  // A newly opened whiteboard opens the drawing toolbar on Select by itself within half a second, and a shape
  // chosen before that is put back. Wait for the toolbar, as a teacher would see it, before choosing a shape.
  await expect(page.locator('#fttAnnotate .fa-tool[aria-pressed="true"]')).toBeVisible();
  await expect(page.locator('#fttAnnotate .fa-tool[aria-pressed="true"]')).toContainText('Select');
  await expect(page.locator('#teacherTool')).toHaveValue('select');
  const content = await settledContentBox(page);
  const shapes: Array<[string, string, string]> = [['line', 'line', '━ Straight line'], ['pen-arrow', 'g', '➜ Pen arrow'], ['rectangle', 'rect', '▭ Rectangle'], ['ellipse', 'ellipse', '◯ Circle / oval'], ['triangle', 'polygon', '△ Triangle']];
  for (let i = 0; i < shapes.length; i++) {
    const [name, tag, label] = shapes[i];
    await choosePenShape(page, label, name);
    const x = content.x + 80 + i * 110, y = content.y + 100;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 65, y + 45, { steps: 4 }); await page.mouse.up();
    const mark = page.locator(`#pdfInk [data-stroke-tool="${name}"]`);
    await expect(mark).toHaveCount(1);
    expect(await mark.evaluate((el: SVGElement) => el.tagName.toLowerCase())).toBe(tag);
    if (name === 'pen-arrow') await expect(mark.locator(':scope > line, :scope > path')).toHaveCount(2);
    expect(await page.evaluate((expected) => (window as any).ClassPointerBridge.highlights().some((s: any) => s.tool === expected), name)).toBe(true);
  }
  // The picture "Copy board" makes shows the shapes too.
  const copied = await page.evaluate(async () => {
    const blob = await (window as any).ClassPointerPdf.exportPng(), bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d')!; ctx.drawImage(bitmap, 0, 0); bitmap.close();
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data; let nonWhite = 0;
    for (let i = 0; i < rgba.length; i += 4) if (rgba[i] < 240 || rgba[i + 1] < 240 || rgba[i + 2] < 240) nonWhite++;
    return { width: canvas.width, height: canvas.height, nonWhite };
  });
  expect(copied.nonWhite, JSON.stringify(copied)).toBeGreaterThan(100);

  await choosePenShape(page, 'T Text box', 'text');
  await page.mouse.click(content.x + content.width * 0.68, content.y + content.height * 0.55);
  // The words are typed in a text box on the board itself; there is no popup.
  await expect(page.locator('#pdfTextEditDialog')).toHaveCount(0);
  await expect(page.locator('#pdfContent div.board-text-inline')).toBeVisible();
  await page.locator('#pdfTextEditInput').fill('שלום עולם\nשורה שניה');
  await page.locator('#pdfTextEditInput').press('Control+Enter');
  const textMarks = page.locator('#pdfInk text[data-text-mark]');
  await expect(textMarks).toHaveCount(2);
  await expect(textMarks.nth(0)).toHaveText('שלום עולם');
  await expect(textMarks.nth(0)).toHaveAttribute('direction', 'rtl');
  await expect(textMarks.nth(1)).toHaveText('שורה שניה');

  await page.locator('#fttAnnotate button[data-tool="text"]').click();
  await page.locator('#fttAnnotate .fa-fly').getByRole('button', { name: /Edit latest text/ }).click();
  await page.locator('#pdfTextEditInput').fill('תיקון ראשון\nתיקון שני');
  await page.locator('#pdfTextEditInput').press('Control+Enter');
  // The two lines are one block: editing replaces both, not only the last line.
  await expect(page.locator('#pdfInk text[data-text-mark]')).toHaveCount(2);
  await expect(page.locator('#pdfInk text[data-text-mark]').nth(0)).toHaveText('תיקון ראשון');
  await expect(page.locator('#pdfInk text[data-text-mark]').nth(1)).toHaveText('תיקון שני');
  expect(errors).toEqual([]);
  await context.close();
});

test('some words in one text box can have their own color, bold and size, in English and Hebrew', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context);
  const page = await context.newPage(); const errors = await openTeacher(page);
  await page.evaluate(() => (document.getElementById('openWhiteboard') as HTMLButtonElement).click());
  await expect(page.locator('#pdfContent iframe.lesson-webpage')).toHaveCount(1);
  await expect(page.locator('#fttAnnotate .fa-tool[aria-pressed="true"]')).toContainText('Select');
  const content = await settledContentBox(page);
  await choosePenShape(page, 'T Text box', 'text');
  await page.mouse.click(content.x + content.width * 0.2, content.y + content.height * 0.3);
  const box = page.locator('#pdfTextEditInput');
  await expect(box).toBeVisible();
  await box.pressSequentially('hello big world');
  // Pick the word "big" with the keyboard, then color it blue and make it bold (the pen is red, so red would be no change).
  await page.keyboard.press('Home');
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
  await page.getByRole('button', { name: 'Blue words' }).click();
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await box.press('Control+Enter');
  const marks = page.locator('#pdfInk text[data-text-mark]');
  await expect(marks).toHaveCount(1);
  await expect(marks.first()).toHaveText('hello big world');
  const red = marks.first().locator('tspan[fill="#1d4ed8"]');
  await expect(red).toHaveCount(1);
  await expect(marks.first().locator('tspan')).toHaveCount(3);
  await expect(red).toHaveText('big');
  await expect(red).toHaveAttribute('font-weight', '700');
  // The words around it keep the box's own look.
  await expect(marks.first().locator('tspan').first()).not.toHaveAttribute('fill', /.+/);

  // Hebrew: one box, the whole line green, still read from the right.
  await choosePenShape(page, 'T Text box', 'text');
  await page.mouse.click(content.x + content.width * 0.6, content.y + content.height * 0.6);
  await expect(box).toBeVisible();
  await box.pressSequentially('שלום עולם');
  await page.keyboard.press('Control+A');
  await page.getByRole('button', { name: 'Green words' }).click();
  await box.press('Control+Enter');
  await expect(marks).toHaveCount(2);
  const hebrew = marks.nth(1);
  await expect(hebrew).toHaveText('שלום עולם');
  await expect(hebrew).toHaveAttribute('direction', 'rtl');
  await expect(hebrew.locator('tspan[fill="#2e7d32"]')).toHaveCount(1);
  expect(errors).toEqual([]);
  await context.close();
});

test('a student view draws the styled pieces of a text mark, Hebrew from the right edge', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context);
  const page = await context.newPage(); const errors = await openTeacher(page);
  // The same call the student's page makes for a teacher text mark that has styled pieces.
  const drawn = await page.evaluate(() => {
    const C = (window as any).ClassPointerCore, NS = 'http://www.w3.org/2000/svg';
    const svg = (name: string, attrs: Record<string, any>) => { const node = document.createElementNS(NS, name); for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v)); return node; };
    const stroke = C.cleanStroke({ tool: 'text', color: '#1f2937', size: 0.016, points: [{ x: 0.9, y: 0.2 }, { x: 0.3, y: 0.24 }], text: 'שלום עולם יפה', runs: [{ t: 'שלום ' }, { t: 'עולם', c: '#c62828', b: true, s: 1.5 }, { t: ' יפה' }] });
    const root = svg('svg', { viewBox: '0 0 1000 1000', width: 1000, height: 1000 }); document.body.appendChild(root);
    const text = C.richSvgText(svg, stroke, { x: 0, y: 0, px: 0.016 * 1000 * 2.4, fill: stroke.color, attrs: { transform: 'translate(900 200)', direction: 'rtl' } });
    root.appendChild(text);
    const spans = [...text.querySelectorAll('tspan')], box = (text as any).getBBox();
    return { rich: C.richLine(stroke), spans: spans.map(s => ({ t: s.textContent, fill: s.getAttribute('fill'), weight: s.getAttribute('font-weight'), size: s.getAttribute('font-size') })), width: box.width, height: box.height, direction: text.getAttribute('direction') };
  });
  expect(drawn.rich).toBe(true);
  expect(drawn.direction).toBe('rtl');
  expect(drawn.spans.map(s => s.t).join('')).toBe('שלום עולם יפה');
  const piece = drawn.spans.find(s => s.t === 'עולם')!;
  expect(piece.fill).toBe('#c62828'); expect(piece.weight).toBe('700'); expect(Number(piece.size)).toBeGreaterThan(38.4);
  expect(drawn.width).toBeGreaterThan(50); expect(drawn.height).toBeGreaterThan(20);
  expect(errors).toEqual([]);
  await context.close();
});

test('teacher pastes a screenshot onto the shared whiteboard, moves, resizes and annotates it', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context);
  const page = await context.newPage(); const errors = await openTeacher(page);
  page.on('dialog', d => d.accept().catch(() => undefined));
  await page.evaluate(() => (document.getElementById('openWhiteboard') as HTMLButtonElement).click());
  await expect.poll(() => page.evaluate(() => (window as any).ClassPointerPdf.isOpen())).toBe(true);
  await expect(page.locator('#pdfContent iframe.lesson-webpage')).toHaveCount(1);
  expect(Math.min(...await boardPixel(page, 0.5, 0.5))).toBeGreaterThan(245);
  await whiteboardSettled(page);

  // An existing pen mark must survive adding pictures.
  const content = (await page.locator('#pdfContent').boundingBox())!;
  await page.mouse.move(content.x + 40, content.y + 40); await page.mouse.down();
  await page.mouse.move(content.x + 160, content.y + 60, { steps: 6 }); await page.mouse.up();
  await expect.poll(() => inkCount(page)).toBeGreaterThan(0);
  const marks = await inkCount(page);

  // A pasted picture is a mark on the board (it can be moved, resized, layered and copied like any other), and it is picked.
  await page.locator('#fttAnnotate .fa-bar').getByRole('button', { name: 'Select', exact: true }).click();
  await pasteRedPicture(page);
  const picture = page.locator('#pdfInk image');
  await expect(picture).toHaveCount(1);
  await expect(page.locator('#pdfInk [data-handle="se"]')).toBeVisible();
  expect(await page.evaluate(() => (window as any).ClassPointerPdf.boardPictureCount())).toBe(1);
  const p0 = (await picture.boundingBox())!;

  // Move.
  await page.mouse.move(p0.x + p0.width / 2, p0.y + p0.height / 2); await page.mouse.down();
  await page.mouse.move(p0.x + p0.width / 2 - 150, p0.y + p0.height / 2 + 40, { steps: 8 }); await page.mouse.up();
  const p1 = (await picture.boundingBox())!;
  expect(p1.x).toBeLessThan(p0.x - 120);
  // Resize from the bottom-right corner; the picture keeps its shape.
  const se = (await page.locator('#pdfInk [data-handle="se"]').boundingBox())!;
  await page.mouse.move(se.x + se.width / 2, se.y + se.height / 2); await page.mouse.down();
  await page.mouse.move(se.x + se.width / 2 + 100, se.y + se.height / 2 + 100, { steps: 8 }); await page.mouse.up();
  const p2 = (await picture.boundingBox())!;
  await shot(page, 'paste-editing');
  expect(p2.width).toBeGreaterThan(p1.width + 60);
  expect(Math.abs(p2.width / p2.height - p1.width / p1.height)).toBeLessThan(0.05);
  expect(await inkCount(page)).toBe(marks);

  // The picture is in the board's own picture (what Copy board and Send give), where the teacher put it.
  const pixel = await page.evaluate(async ({ fx, fy }) => {
    const blob = await (window as any).ClassPointerPdf.exportPng(), bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d')!; ctx.drawImage(bitmap, 0, 0); bitmap.close();
    return [...ctx.getImageData(Math.floor(fx * canvas.width), Math.floor(fy * canvas.height), 1, 1).data].slice(0, 3);
  }, { fx: (p2.x + p2.width / 2 - content.x) / content.width, fy: (p2.y + p2.height / 2 - content.y) / content.height });
  expect(pixel[0]).toBeGreaterThan(180); expect(pixel[1]).toBeLessThan(90); expect(pixel[2]).toBeLessThan(120);

  // Annotate on top of the picture with the pen.
  await page.locator('#fttAnnotate .fa-bar').getByRole('button', { name: 'Pen', exact: true }).click();
  await page.mouse.move(p2.x + 10, p2.y + 10); await page.mouse.down();
  await page.mouse.move(p2.x + p2.width - 10, p2.y + p2.height - 10, { steps: 6 }); await page.mouse.up();
  await expect.poll(() => inkCount(page)).toBeGreaterThan(marks);
  await shot(page, 'paste-annotated');
  expect(await page.evaluate(() => (window as any).ClassPointerPdf.boardPictureCount())).toBe(1);

  // Closing the whiteboard discards its pictures.
  await page.locator('#cpStopBtn').click();
  await expect.poll(() => page.evaluate(() => (window as any).ClassPointerPdf.boardPictureCount())).toBe(0);
  expect(errors).toEqual([]);
  await context.close();
});

test('pasting outside the whiteboard does not add pictures', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context);
  const page = await context.newPage(); const errors = await openTeacher(page);
  await pasteRedPicture(page);
  await expect(page.locator('#pdfInk image')).toHaveCount(0);
  expect(errors).toEqual([]);
  await context.close();
});

// ---- Student starts sharing once the teacher has enabled screen sharing (no separate request) ----
// The teacher asked this boy to share (Student Screens > Ask to share): only then does he see the button. The page loads its sharing
// script a moment after it opens, so the ask is repeated (like the teacher's page repeats it) until the page has taken it.
async function askToShare(page: Page) {
  await expect.poll(async () => {
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('classpointer:share-ask', { detail: { on: true } })));
    return page.locator('#fttActivityScreenShare').isVisible();
  }, { timeout: 15000 }).toBe(true);
}
async function studentActivity(browser: any, issue: (body: any) => { status: number; body: any }) {
  const room = 'class-pointer-' + '1234abcd-1234-4abc-8abc-1234567890ab';
  const session = { roomId: room, createdAt: Date.now(), teacherUid: 'synthetic-teacher', studentScreenSharing: true };
  const context = await browser.newContext(); const calls: string[] = [];
  await wire(context, { student: { id: 'pointer_test_student_1', pin: 'synthetic' }, session });
  await context.route(STUDENT_API, route => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true }) }));
  await context.route(SHARE_API, route => {
    const body = JSON.parse(route.request().postData() || '{}'); calls.push(body.action);
    const result = body.action === 'issue' ? issue(body) : { status: 403, body: { ok: false, error: 'There is no active student activity request.' } };
    return route.fulfill({ status: result.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(result.body) });
  });
  const page = await context.newPage();
  // This stand-in school server refuses his lesson join, and a refusal clears any ask. In real life the ask comes only after he joined, so the
  // refusal must be over before the test asks him.
  const refused = page.waitForResponse(r => r.url().startsWith(SHARE_API) && /joinIssue/.test(r.request().postData() || ''));
  await page.goto(BASE + '/activity-test.html');
  await (await refused).finished(); await page.waitForTimeout(100);
  // The teacher asked this boy to share (Student Screens > Ask to share): only then does he see the button.
  await askToShare(page);
  return { context, page, calls };
}

test('a permitted student can start sharing himself once the teacher enables screen sharing', async ({ browser }) => {
  const s = await studentActivity(browser, () => ({ status: 200, body: { ok: true, token: 'synthetic-token' } }));
  const share = s.page.locator('#fttActivityScreenShare button', { hasText: 'Share My Screen' });
  await expect(share).toBeVisible({ timeout: 15000 });
  await expect(s.page.getByRole('dialog', { name: 'Teacher screen sharing request' })).toBeHidden();
  // His own permission is checked first; the sharing service now in use answers "no request" and the
  // button still appears (the service refuses a turned-off student when he shares).
  expect(s.calls).toContain('permissions');
  // The click opens one dedicated sharing tab; that tab asks for the screen and holds the share,
  // so changing pages in the activity tab can never end it.
  const [tab] = await Promise.all([s.page.waitForEvent('popup'), share.click()]);
  // The tab opens blank and is then sent to the sharing page, so wait for that page rather than the blank one.
  await tab.waitForURL(/student-share-window\.html/, { timeout: 15000 });
  await tab.waitForLoadState();
  expect(new URL(tab.url()).pathname).toBe('/class-pointer-prototype/student-share-window.html');
  await expect.poll(() => tab.evaluate(() => (window as any).__displayMediaCalls), { timeout: 15000 }).toBe(1);
  await expect.poll(() => s.calls.includes('issue'), { timeout: 15000 }).toBe(true);
  expect(await s.page.evaluate(() => (window as any).__displayMediaCalls)).toBe(0);
  await s.context.close();
});

test('a student the teacher turned off is refused by the sharing service and the button disappears', async ({ browser }) => {
  const s = await studentActivity(browser, () => ({ status: 403, body: { ok: false, error: 'Your teacher has turned off your screen sharing.' } }));
  const share = s.page.locator('#fttActivityScreenShare button', { hasText: 'Share My Screen' });
  await expect(share).toBeVisible({ timeout: 15000 });
  const [tab] = await Promise.all([s.page.waitForEvent('popup'), share.click()]);
  await tab.waitForLoadState();
  // The sharing tab asks the service, which refuses him: its button disappears and it says why.
  await expect(tab.locator('#fttActivityScreenShare [role="status"]')).toHaveText(/turned off your screen sharing/, { timeout: 15000 });
  await expect(tab.locator('#fttActivityScreenShare button', { hasText: 'Share My Screen' })).toBeHidden();
  await s.context.close();
});

// ---------- Live-testing fixes ----------
async function fakeScreenCall(page: Page, token: string) {
  return page.evaluate(async (token) => {
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = token[0] === 'a' ? '#16a34a' : '#dc2626'; ctx.fillRect(0, 0, 640, 360);
    const stream = canvas.captureStream(5); const listeners: Record<string, Function> = {};
    const call: any = { metadata: { kind: 'activity-screen', token }, closed: false, on: (e: string, f: Function) => { listeners[e] = f; },
      answer() { setTimeout(() => listeners.stream?.(stream), 10); }, close() { if (this.closed) return; this.closed = true; listeners.close?.(); } };
    (window as any).__calls = [...((window as any).__calls || []), call];
    await (window as any).ClassPointerActivityShares.incomingCall(call);
    return (window as any).__calls.length - 1;
  }, token);
}
test('one student sharing from two tabs gets one tile; a tile enlarges and returns to the gallery without disconnecting', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context);
  // Server verification: the token decides the student (a… = Avi, b… = Benny).
  await context.route(SHARE_API, route => {
    const body = JSON.parse(route.request().postData() || '{}');
    const avi = String(body.token)[0] === 'a';
    return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, studentId: avi ? 'pt1' : 'pt2', studentName: avi ? 'Pointer Test Student One' : 'Pointer Test Student Two' }) });
  });
  const page = await context.newPage(); const errors = await openTeacher(page);
  const first = await fakeScreenCall(page, 'a'.repeat(64)), second = await fakeScreenCall(page, 'a'.repeat(63) + 'b');
  await fakeScreenCall(page, 'b'.repeat(64));
  const tiles = page.locator('#activityScreenTray .cp-activity-screen');
  await expect(tiles).toHaveCount(2);
  await expect(tiles.nth(0).locator('strong')).toHaveText('Pointer Test Student One · Live screen');
  await expect(tiles.nth(1).locator('strong')).toHaveText('Pointer Test Student Two · Live screen');
  // His second tab stops sharing: his tile stays, showing the tab that is still sharing.
  await page.evaluate((i) => (window as any).__calls[i].close(), second);
  await expect(tiles).toHaveCount(2);
  await expect.poll(() => tiles.nth(0).locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(640);
  expect(await page.evaluate((i) => (window as any).__calls[i].closed, first)).toBe(false);
  // Click the screen: it fills most of the lesson area, keeping its shape.
  await tiles.nth(0).locator('video').click();
  const stage = (await page.locator('#stage').boundingBox())!, big = (await tiles.nth(0).locator('video').boundingBox())!;
  expect(big.width * big.height).toBeGreaterThan(stage.width * stage.height * 0.6);
  expect(await tiles.nth(0).locator('video').evaluate((v: HTMLVideoElement) => getComputedStyle(v).objectFit)).toBe('contain');
  await expect(tiles.nth(1)).toBeHidden();
  await shot(page, 'screen-enlarged');
  await page.getByRole('button', { name: '◀ Back to gallery' }).click();
  await expect(tiles.nth(1)).toBeVisible();
  expect((await tiles.nth(0).locator('video').boundingBox())!.width).toBeLessThan(big.width / 2);
  // Nothing was disconnected by enlarging or going back.
  expect(await page.evaluate(() => (window as any).__calls.filter((c: any) => c.closed).length)).toBe(1);
  expect(errors).toEqual([]);
  await context.close();
});

// Live report 3 Dec: the button that shows the whiteboard to students was only visible in full screen. At every window size a teacher
// really uses (1366, 1024 and 800 wide), the way to show/stop the whiteboard must be on screen: the top-bar button AND the lesson bar's
// Show to students button must lie inside the window, not on top of each other, and work.
for (const [width, height] of [[1366, 768], [1024, 700], [800, 600]] as const) {
  test(`the Show to students button is on screen and clear of everything else at ${width}x${height}`, async ({ browser }) => {
    const context = await browser.newContext(); await wire(context, { realSession: true });
    const page = await context.newPage(); const errors = await openTeacher(page);
    await page.setViewportSize({ width, height });
    await page.evaluate(() => (document.getElementById('openWhiteboard') as HTMLButtonElement).click());
    const top = page.locator('#cpBoardShare');
    const bar = page.locator('[data-action="quick-stop"]');
    await expect(top).toBeVisible();
    await expect(bar).toBeVisible();
    const inside = async (loc: typeof top) => { const b = (await loc.boundingBox())!; return b.x >= -0.5 && b.y >= -0.5 && b.x + b.width <= width + 0.5 && b.y + b.height <= height + 0.5; };
    expect(await inside(top), 'top-bar share button is inside the window').toBe(true);
    expect(await inside(bar), 'lesson-bar Show to students button is inside the window').toBe(true);
    const a = (await top.boundingBox())!, b = (await bar.boundingBox())!;
    expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, 'the two buttons do not overlap').toBe(true);
    // Both really work: the top-bar button shows the board to the class, and the lesson bar then offers Stop sharing.
    await expect(top).toContainText('Private');
    await top.click();
    await expect(top).toContainText('Live');
    await expect(bar).toContainText('Stop sharing');
    await shot(page, `board-share-visible-${width}`);
    expect(errors).toEqual([]);
    await context.close();
  });
}

test('a changed teacher sign-in is detected, nothing is written under the wrong account, and signing in again resumes', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context, { realSession: true });
  const page = await context.newPage(); const errors = await openTeacher(page);
  await expect.poll(() => page.evaluate(() => (window as any).__writes.some((w: any) => w.op === 'set' && /classPointerSessions/.test(w.p)))).toBe(true);
  await page.evaluate(()=> (document.getElementById('openWhiteboard') as HTMLButtonElement).click());
  // A new whiteboard is private; the class sees it (and the live picture exists) only after Show to students.
  await expect.poll(()=>page.evaluate(()=>!!(window as any).ClassPointerPdf.presentationStream())).toBe(false);
  await page.locator('[data-action="quick-stop"]').click();
  await expect.poll(()=>page.evaluate(()=>!!(window as any).ClassPointerPdf.presentationStream()?.active)).toBe(true);
  await page.evaluate(()=>{(window as any).__logoutStream=(window as any).ClassPointerPdf.presentationStream()});
  // Another tab of the same browser signs in a student: this tab's shared sign-in changes.
  await page.evaluate(() => (window as any).__switchAccount('student-pt1'));
  const banner = page.locator('#cpTeacherSignInBanner');
  await expect(banner).toBeVisible();
  expect(await page.evaluate(()=>(window as any).__logoutStream.getVideoTracks()[0].readyState)).toBe('ended');
  await expect(page.locator('#shareScreen')).toBeDisabled();
  await expect(banner).toContainText('Sign in again as the teacher');
  const before = await page.evaluate(() => (window as any).__writes.length);
  const result = await page.evaluate(() => (window as any).ClassPointerDashboard.setStudentScreenSharing(true).then(() => 'written', (e: Error) => e.message));
  expect(result).toContain('Sign in again as the teacher');
  expect(await page.evaluate(() => (window as any).__writes.length)).toBe(before);
  expect(await page.evaluate(() => (window as any).__writes.filter((w: any) => w.uid !== 'synthetic-teacher').length)).toBe(0);
  await shot(page, 'teacher-signin-banner');
  // Sign in again as the same teacher: the banner goes away and changes work again.
  await banner.getByRole('button', { name: 'Sign in again as teacher' }).click();
  await expect(banner).toBeHidden();
  expect(await page.evaluate(() => (window as any).ClassPointerDashboard.setStudentScreenSharing(true).then(() => 'written', (e: Error) => e.message))).toBe('written');
  expect(errors).toEqual([]);
  await context.close();
});

test('the Share button disappears for a student as soon as the teacher turns him off', async ({ browser }) => {
  const room = 'class-pointer-' + '1234abcd-1234-4abc-8abc-1234567890ab';
  let denied = false;
  const session = { roomId: room, createdAt: Date.now(), teacherUid: 'synthetic-teacher', studentScreenSharing: true, permissionRevision: 1 };
  const context = await browser.newContext();
  await wire(context, { student: { id: 'pt1', pin: 'synthetic' }, session });
  await context.route(STUDENT_API, route => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true }) }));
  await context.route(SHARE_API, route => {
    const body = JSON.parse(route.request().postData() || '{}');
    // Updated sharing service: answers a student's own permission once sharing is enabled.
    const result = body.action === 'permissions' ? { ok: true, screenSharingDenied: denied } : { ok: false, error: 'not in this test' };
    return route.fulfill({ status: result.ok ? 200 : 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(result) });
  });
  const page = await context.newPage();
  const refused = page.waitForResponse(r => r.url().startsWith(SHARE_API) && /joinIssue/.test(r.request().postData() || ''));   // see studentActivity
  await page.goto(BASE + '/activity-test.html');
  await (await refused).finished(); await page.waitForTimeout(100);
  await askToShare(page);
  const share = page.locator('#fttActivityScreenShare button', { hasText: 'Share My Screen' });
  await expect(share).toBeVisible({ timeout: 15000 });
  denied = true;
  await page.evaluate((s) => (window as any).__sessionCallback({ val: () => ({ [s.roomId]: { ...s, permissionRevision: 2 } }) }), session);
  await expect(share).toBeHidden();
  expect(await page.evaluate(() => (window as any).__displayMediaCalls)).toBe(0);
  await context.close();
});

test('My Screen whiteboard supplies live frames with published pictures and pen while switching modes preserves board work', async ({ browser }) => {
  const context=await browser.newContext();await wire(context);const page=await context.newPage();const errors=await openTeacher(page);
  await page.evaluate(()=> (document.getElementById('openWhiteboard') as HTMLButtonElement).click());
  // A new whiteboard is private; the class sees it (and the live picture exists) only after Show to students.
  await expect.poll(()=>page.evaluate(()=>!!(window as any).ClassPointerPdf.presentationStream())).toBe(false);
  await page.locator('[data-action="quick-stop"]').click();
  await expect.poll(()=>page.evaluate(()=>!!(window as any).ClassPointerPdf.presentationStream()?.active)).toBe(true);
  await page.evaluate(async()=>{const video=document.createElement('video');video.id='testPresentation';video.muted=true;video.srcObject=(window as any).ClassPointerPdf.presentationStream();document.body.append(video);await video.play()});
  await expect.poll(()=>page.locator('#testPresentation').evaluate((v:HTMLVideoElement)=>v.videoWidth)).toBeGreaterThan(0);
  await pasteRedPicture(page);
  // Sample every pixel from the actual video, rather than only inspecting source canvas state.
  await expect.poll(()=>page.locator('#testPresentation').evaluate((v:HTMLVideoElement)=>{const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const ctx=c.getContext('2d')!;ctx.drawImage(v,0,0);const pixels=ctx.getImageData(0,0,c.width,c.height).data;let red=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]>180&&pixels[i+1]<90&&pixels[i+2]<120)red++;return red})).toBeGreaterThan(100);
  await whiteboardSettled(page);
  const box=(await page.locator('#pdfContent').boundingBox())!;await page.mouse.move(box.x+40,box.y+40);await page.mouse.down();await page.mouse.move(box.x+180,box.y+70,{steps:8});await page.mouse.up();await expect.poll(()=>inkCount(page)).toBeGreaterThan(0);const marks=await inkCount(page);
  await expect(page.locator('#studentBoards')).toBeEnabled();
  await page.getByRole('button',{name:'Student Screens',exact:true}).click();
  // Opening Student screens stops the presentation; back on My screen one button brings back the same board.
  await expect(page.locator('#cpStopBtn')).toBeHidden();
  await page.getByRole('button',{name:'My Whiteboard',exact:true}).click();
  await page.getByRole('button',{name:/Resume presenting/}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).ClassPointerPdf.isOpen())).toBe(true);
  await expect.poll(()=>inkCount(page)).toBe(marks);expect(await page.evaluate(()=>(window as any).ClassPointerPdf.boardPictureCount())).toBe(1);
  await page.evaluate(()=>{(window as any).__testBoardStream=(window as any).ClassPointerPdf.presentationStream();(window as any).ClassPointerPdf.close(true)});
  expect(await page.evaluate(()=>(window as any).__testBoardStream.getVideoTracks()[0].readyState)).toBe('ended');expect(errors).toEqual([]);await context.close();
});

test('Follow Teacher launch opens the shared whiteboard automatically without capture or another window', async ({browser})=>{
  const context=await browser.newContext();await wire(context);
  await context.addInitScript(()=>{
    (window as any).__captureCalls=0;
    navigator.mediaDevices.getDisplayMedia=async()=>{(window as any).__captureCalls++;throw Error('Capture requires a teacher click')};
  });
  const page=await context.newPage();const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(BASE+'/class-pointer-prototype/classroom.html?dashboard=teacher&class=pointer_test&followTeacherWhiteboard=1');
  await expect(page.locator('#pdfView')).toBeVisible({timeout:20000});
  await expect(page.locator('#cpStopBtn')).toBeVisible();
  expect(await page.evaluate(()=>(window as any).__captureCalls)).toBe(0);
  expect(context.pages()).toHaveLength(1);expect(errors).toEqual([]);
  await context.close();
});

test('embedded Follow Teacher workspace keeps the parent-selected class authoritative',async({browser})=>{
  const context=await browser.newContext();await wire(context,{realSession:true});
  await context.route(BASE+'/follow-frame-test.html',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8"><iframe id="followFrame" title="Teacher workspace" allow="display-capture" style="width:100%;height:900px" src="/class-pointer-prototype/classroom.html?dashboard=teacher&class=pointer_test&followTeacherWhiteboard=1"></iframe>'}));
  const page=await context.newPage();await page.goto(BASE+'/follow-frame-test.html');
  const frame=page.frameLocator('#followFrame');
  await expect(frame.locator('#pointerClassChoice')).toBeDisabled();
  await expect(frame.locator('#pointerClassChoice')).toHaveValue('pointer_test');
  await expect(frame.locator('#pdfView')).toBeVisible({timeout:20000});
  expect(context.pages()).toHaveLength(1);await context.close();
});

test('Stop sharing stays on the Live bar on every tab and ends the share from one click or Chrome\'s own bar', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context);
  await context.addInitScript(() => {
    (window as any).__tracks = [];
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { configurable: true, value: async () => {
      const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180; canvas.getContext('2d')!.fillRect(0, 0, 320, 180);
      const stream = canvas.captureStream(5); const track = stream.getVideoTracks()[0];
      const settings = track.getSettings.bind(track); (track as any).getSettings = () => ({ ...settings(), displaySurface: 'monitor' });
      (window as any).__tracks.push(track);
      return stream;
    } });
  });
  const page = await context.newPage(); const errors = await openTeacher(page);
  const stop = page.locator('#cpStopBtn');
  const stopScreen = page.locator('#stopScreen');
  const share = async () => { await page.evaluate(() => (document.getElementById('shareScreen') as HTMLButtonElement).click()); await expect(stopScreen).toBeEnabled(); };
  const tab = (name: string) => page.getByRole('button', { name, exact: true }).click();

  await share();
  await expect(stop).toBeVisible(); await expect(stop).toContainText('Stop sharing my screen');
  expect(await stop.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(220, 38, 38)');
  await shot(page, 'stop-my-screen');
  for (const name of ['Student Screens', 'Student Whiteboards']) {
    // The student tabs ignore clicks until the class is open (the launch button is enabled).
    await expect(page.locator('#studentBoards')).toBeEnabled();
    await tab(name);
    await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-selected', 'true');
    // Opening a student tab stops the teacher's screen share, so students can share and their tiles are live.
    await expect(stopScreen).toBeDisabled(); await expect(stop).toBeHidden();
    await shot(page, 'stop-' + name.replace(/\s/g, '-'));
    await tab('My Whiteboard');
    await expect(page.getByRole('button', { name: /Resume presenting: Shared screen/ })).toBeVisible();
    await page.getByRole('button', { name: /Resume presenting/ }).click();   // the browser asks again which screen to share
    await expect(stopScreen).toBeEnabled(); await expect(stop).toBeVisible();
  }

  // One click on Stop ends the share.
  await stop.click();
  await expect(stopScreen).toBeDisabled(); await expect(stop).toBeHidden();
  await expect(page.locator('#placeholder')).not.toHaveAttribute('hidden'); await expect(page.locator('#cpSourcePicker')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__tracks.every((t: MediaStreamTrack) => t.readyState === 'ended'))).toBe(true);

  // Chrome's own "Stop sharing" bar fires 'ended' on the captured track.
  await share(); await expect(stop).toBeVisible();
  await page.evaluate(() => (window as any).__tracks.at(-1).dispatchEvent(new Event('ended')));
  await expect(stopScreen).toBeDisabled(); await expect(stop).toBeHidden();
  await expect(page.locator('#placeholder')).not.toHaveAttribute('hidden'); await expect(page.locator('#cpSourcePicker')).toBeVisible();
  expect(errors).toEqual([]);
  await context.close();
});

// ---------- Two-way sharing: the teacher points and draws on a student's shared screen ----------
async function addPresenceStudent(page: Page, studentId: string, name: string) {
  await page.evaluate(({ studentId, name }) => {
    (window as any).__sent = (window as any).__sent || [];
    const connection = { open: true, peer: 'synthetic-presence-' + studentId, send: (m: any) => (window as any).__sent.push({ to: studentId, ...JSON.parse(JSON.stringify(m)) }), close() {} };
    (window as any).ClassPointerBridge.presence().set('presence:' + studentId, { id: 'presence:' + studentId, presence: true, admitted: true, studentId, name, activity: 'Shorashim', connection, connectedAt: Date.now() });
  }, { studentId, name });
}
const sentOf = (page: Page, type: string) => page.evaluate(t => ((window as any).__sent || []).filter((m: any) => m.type === t), type);
const shareAs = (studentId: string, studentName: string) => (route: any) => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, studentId, studentName }) });

test('teacher points and draws on an enlarged student screen; only that student receives the marks', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context);
  await context.route(SHARE_API, shareAs('pt1', 'Pointer Test Student One'));
  const page = await context.newPage(); const errors = await openTeacher(page);
  await addPresenceStudent(page, 'pt1', 'Pointer Test Student One');
  await addPresenceStudent(page, 'pt2', 'Pointer Test Student Two');
  await fakeScreenCall(page, 'a'.repeat(64));
  const tile = page.locator('#activityScreenTray .cp-activity-screen').first();
  // Small tiles have no drawing tools; the shared drawing toolbar opens by itself once the screen is enlarged.
  const tools = page.locator('#fttAnnotate .fa-bar');
  await expect(tools).toBeHidden();
  await tile.locator('video').click();
  await expect(tools).toBeVisible();
  // The same tools as the main whiteboard, with no Hand (there is no page to use here): it starts on Pointer.
  await expect(tools.getByRole('button', { name: 'Hand', exact: true })).toHaveCount(0);
  await expect(tools.getByRole('button', { name: 'Pointer', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // Point: the student gets the moving pointer.
  await tools.getByRole('button', { name: 'Pointer', exact: true }).click();
  const ink = tile.locator('canvas.cp-screen-ink'); const box = (await ink.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.5);
  await expect.poll(async () => (await sentOf(page, 'board-screen-live')).some((m: any) => m.point && Math.abs(m.point.x - 0.25) < 0.02)).toBe(true);
  // Pen: a finished line goes to Student One, never to Student Two.
  await tools.getByRole('button', { name: 'Pen', exact: true }).click();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3); await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.4, { steps: 8 }); await page.mouse.up();
  await expect.poll(async () => (await sentOf(page, 'board-screen-marks')).at(-1)?.strokes?.length).toBe(1);
  const stroke = (await sentOf(page, 'board-screen-marks')).at(-1).strokes[0];
  expect(stroke.tool).toBe('pen'); expect(stroke.points.length).toBeGreaterThan(2);
  expect(await page.evaluate(() => (window as any).__sent.every((m: any) => m.to === 'pt1'))).toBe(true);
  await shot(page, 'teacher-draws-on-student-screen');
  await tools.getByRole('button', { name: /Undo my last change/ }).click();
  await expect.poll(async () => (await sentOf(page, 'board-screen-marks')).at(-1)?.strokes?.length).toBe(0);
  // Drawing on the student's screen never placed the teacher's own lesson pointer.
  expect(await page.locator('#pointerLayer [data-person="teacher"]').count()).toBe(0);
  await page.getByRole('button', { name: '◀ Back to gallery' }).click();
  await expect(tools).toBeHidden();
  // When the student stops sharing, his screen is told to clear the marks.
  const before = (await sentOf(page, 'board-screen-marks')).length;
  await page.evaluate(() => (window as any).__calls[0].close());
  // A dropped connection keeps its tile while the student's computer calls again; his own page reporting the stop removes it.
  await expect(page.locator('#activityScreenTray .cp-activity-screen')).toHaveCount(1);
  await page.evaluate(() => (window as any).ClassPointerActivityShares.studentStopped('pt1'));
  await expect(page.locator('#activityScreenTray .cp-activity-screen')).toHaveCount(0);
  expect(errors).toEqual([]);
  expect((await sentOf(page, 'board-screen-marks')).length).toBeGreaterThanOrEqual(before);
  await context.close();
});

test('the Student screens gallery offers the same Point and Pen tools on a screen opened large', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context);
  await context.route(SHARE_API, shareAs('pt1', 'Pointer Test Student One'));
  const page = await context.newPage(); const errors = await openTeacher(page);
  await addPresenceStudent(page, 'pt1', 'Pointer Test Student One');
  await fakeScreenCall(page, 'a'.repeat(64));
  await expect(page.locator('#studentBoards')).toBeEnabled();
  await page.getByRole('button', { name: 'Student Screens' }).click();
  const grid = page.locator('#boardsView .board-tile');
  await expect(grid).toHaveCount(1);
  await grid.first().click();
  const tools = page.locator('#fttAnnotate .fa-bar');
  await expect(tools).toBeVisible();
  await tools.getByRole('button', { name: 'Pen', exact: true }).click();
  const ink = page.locator('#boardsView .board-screen-large canvas.cp-screen-ink'); const box = (await ink.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2); await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6, { steps: 6 }); await page.mouse.up();
  await expect.poll(async () => (await sentOf(page, 'board-screen-marks')).at(-1)?.strokes?.length).toBe(1);
  await shot(page, 'gallery-draws-on-student-screen');
  await tools.getByRole('button', { name: /Erase all my marks here/ }).click();
  await expect.poll(async () => (await sentOf(page, 'board-screen-marks')).at(-1)?.strokes?.length).toBe(0);
  expect(errors).toEqual([]);
  await context.close();
});

test('a student sees the teacher’s pointer and drawing on top of his activity, and it clears when told', async ({ browser }) => {
  const s = await studentActivity(browser, () => ({ status: 200, body: { ok: true, token: 'synthetic-token' } }));
  await expect.poll(() => s.page.evaluate(() => typeof (window as any).ClassPointerBoards?.fromTeacher), { timeout: 15000 }).toBe('function');
  // This harness has no teacher to connect to: wait until that attempt has ended (which resets the class connection).
  await expect.poll(() => s.calls.includes('joinIssue'), { timeout: 15000 }).toBe(true); await s.page.waitForTimeout(300);
  const line = { id: 't1-a', tool: 'pen', color: '#ef4444', size: 0.004, points: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }] };
  await s.page.evaluate(line => {
    const B = (window as any).ClassPointerBoards;
    // Anything malformed is ignored.
    B.fromTeacher({ type: 'board-screen-marks', strokes: [{ id: 'evil', tool: 'pen', color: 'red', size: 9, points: [{ x: 5, y: 5 }] }] });
    B.fromTeacher({ type: 'board-screen-marks', strokes: [line] });
    B.fromTeacher({ type: 'board-screen-live', point: { x: 0.5, y: 0.3 }, draft: null });
  }, line);
  const layer = s.page.locator('.cp-my-screen-ink');
  await expect(layer).toBeVisible();
  await expect(layer.locator('[role="status"]')).toHaveText(/Your teacher is showing you something/);
  // The red line is painted across the middle of the screen, and the layer never blocks the activity.
  const red = await s.page.evaluate(() => {
    const c = document.querySelector('.cp-my-screen-ink canvas') as HTMLCanvasElement; const ctx = c.getContext('2d')!;
    const sx = c.width / innerWidth, sy = c.height / innerHeight, border = Math.max(0, (outerWidth - innerWidth) / 2);
    const ox = (screenX || 0) + border, oy = (screenY || 0) + Math.max(0, outerHeight - innerHeight - border);
    const px = ctx.getImageData(Math.round((0.5 * screen.width - ox) * sx), Math.round((0.5 * screen.height - oy) * sy), 1, 1).data;
    return [px[0], px[1], px[2], px[3]];
  });
  expect(red[0]).toBeGreaterThan(200); expect(red[3]).toBeGreaterThan(200);
  expect(await layer.evaluate(el => getComputedStyle(el).pointerEvents)).toBe('none');
  await shot(s.page, 'student-sees-teacher-marks');
  await s.page.evaluate(() => (window as any).ClassPointerBoards.clearScreenMarks());
  await expect(layer).toBeHidden();
  await s.context.close();
});

test('a first-time teacher can open a short guide from the top bar', async ({ browser }) => {
  const context = await browser.newContext(); await wire(context);
  const page = await context.newPage(); const errors = await openTeacher(page);
  await page.locator('#cpTopMenuBtn').click();
  await page.getByRole('menuitem', { name: 'Help' }).click();
  const guide = page.getByRole('dialog', { name: 'How Class Pointer works' });
  await expect(guide).toBeVisible();
  await expect(guide.locator('.cp-guide-steps li')).toHaveCount(5);
  await expect(guide).toContainText('Point or draw on a student’s screen');
  await shot(page, 'first-time-guide');
  await guide.getByRole('button', { name: 'Got it' }).click();
  await expect(guide).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('classPointerGuideSeen'))).toBe('1');
  expect(errors).toEqual([]);
  await context.close();
});

// ---- Hebrew Tiles: Show nekudos and Show trop, both on at first. The trop has the color of the words, or its own ----
const TROP_TEXT: string[] = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/bereishis-24-1-3-trop.json'), 'utf8')).he;
const TROP_MARK = /[\u0591-\u05af]/, TROP_BLUE = '#1d4ed8';
// The pictures go into the test report, for looking at.
const keep = async (page: Page, name: string) => { await test.info().attach(name, { body: await page.screenshot(), contentType: 'image/png' }); };
async function wireTrop(context: BrowserContext) {
  await wire(context);
  await context.route('**/trop-test-page', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>' }));
  await context.route(/sefaria\.org\/api\/texts\//, route => route.fulfill({ json: { he: TROP_TEXT }, headers: { 'access-control-allow-origin': '*' } }));
}
// Dots of the blue trop, and dark dots (letters and nekudos), on a canvas.
const tropInk = (node: Element) => {
  const c = node as HTMLCanvasElement; if (!c.width || !c.height) return { blue: 0, dark: 0 };
  const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; let blue = 0, dark = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i] < 70 && d[i + 2] > 190 && d[i + 1] > 55 && d[i + 1] < 115) blue++; else if (d[i] < 60 && d[i + 1] < 70 && d[i + 2] < 85) dark++; }
  return { blue, dark };
};
const tropStyle = (page: Page) => page.getByRole('group', { name: 'Style', exact: true });
const tropColor = (page: Page, name: string) => tropStyle(page).getByRole('group', { name: 'Trop color' }).getByRole('button', { name, exact: true });

for (const zoom of [1, 1.25, 2]) test(`trop: all 41 words of 24:1-3 keep every letter and nekuda in place (zoom ${zoom})`, async ({ browser }) => {
  test.setTimeout(90000);
  const context = await browser.newContext({ deviceScaleFactor: zoom }); await wireTrop(context);
  const page = await context.newPage(); await page.goto(BASE + '/class-pointer-prototype/trop-test-page');
  for (const f of ['chazara-cycle/pesukim-text.js', 'class-pointer-prototype/annotation-toolbar.js', 'class-pointer-prototype/board-tiles-core.js']) await page.addScriptTag({ url: BASE + '/' + f });
  const got = await page.evaluate(async ({ raw, zoom }) => {
    const w = window as any, X = w.ChazaraPesukimText, T = w.ClassPointerTiles;
    if (!await T.loadTrop({ trop: true }) || !await T.loadTrop({ trop: true, tropColor: '#1d4ed8' })) return null;
    const words = raw.flatMap((h: string, i: number) => T.sourceWords(X.cleanPasukTrop(h, 'Bereishis', 24, i + 1))) as string[];
    const c = document.createElement('canvas'); c.width = 900; c.height = 260; const x = c.getContext('2d', { willReadFrequently: true })!;
    const draw = (family: string, word: string, px: number) => { x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 260); x.fillStyle = '#000'; x.direction = 'rtl'; x.textAlign = 'right'; x.font = `400 ${px}px ${family}`; x.fillText(word, 850, 150); return { d: x.getImageData(0, 0, 900, 260).data, wide: x.measureText(word).width }; };
    const bad: string[] = []; let colored = 0;
    for (const px of [20 * zoom, 34 * zoom, 72]) for (const word of words) {
      const off = draw('"FTT Trop"', X.dropTrop(word), px), same = draw('"FTT Trop"', word, px), blue = draw('"FTT Trop Blue"', word, px);
      let tinted = 0, moved = 0, lost = 0, added = 0;
      for (let i = 0; i < off.d.length; i += 4) {
        // Where there is no blue trop, the picture is the one without trop.
        if (blue.d[i + 2] - blue.d[i] > 25) tinted++; else if (Math.abs(blue.d[i] - off.d[i]) > 60) moved++;
        if (same.d[i] - off.d[i] > 60) lost++; if (off.d[i] - same.d[i] > 60) added++;
      }
      if (Math.abs(off.wide - same.wide) > .01 || Math.abs(off.wide - blue.wide) > .01) bad.push(`width ${word} ${px}`);
      if (moved || lost) bad.push(`moved ${moved}/${lost} ${word} ${px}`);
      const sung = /[\u0591-\u05af\u05bd]/.test(word); if (sung !== (tinted > 0) || sung !== (added > 0)) bad.push(`trop ${tinted}/${added} ${word} ${px}`);
      if (tinted) colored++;
    }
    return { words: words.length, bad, colored };
  }, { raw: TROP_TEXT, zoom });
  expect(got, 'the fonts load').toBeTruthy(); expect(got!.words).toBe(41); expect(got!.bad).toEqual([]); expect(got!.colored).toBeGreaterThan(80);
  await context.close();
});

for (const [width, height] of [[1366, 768], [1024, 768]]) test(`trop: Style has Show trop and its color, off shows plain words, and My Whiteboard gets what the preview showed (${width}x${height})`, async ({ browser }) => {
  test.setTimeout(150000);
  const context = await browser.newContext(); await wireTrop(context); const page = await context.newPage();
  const errors = await openTeacher(page); await page.setViewportSize({ width, height });
  const W = tilesWindow(page), style = tropStyle(page), toggle = style.getByRole('button', { name: /Show trop/ }), size = width + '-';
  const start = async (nums: number[]) => { await page.evaluate(() => (window as any).ClassPointerBoards.pickWords()); await W.perek(24); await W.tap(...nums); };
  const above = () => W.side.locator('.boards-src-text').innerText();
  const openStyle = async () => { await W.picker.getByRole('button', { name: /^🎨 Style/ }).click(); await expect(style).toBeVisible(); };
  const use = async () => { await style.getByRole('button', { name: /Use this style/ }).click(); await expect(style).toHaveCount(0); };
  const clean = async (what: string) => expect(await W.clean(), what).toEqual([]);

  // Off (tilesWindow takes the ✓ away): the plain words.
  await start([1]); await W.activity('meaning');
  const plain = await W.words.allInnerTexts(), boxes = await W.boxes.allInnerTexts();
  expect(await above()).not.toMatch(TROP_MARK); expect(plain.join('')).not.toMatch(TROP_MARK);
  await clean('off'); await keep(page, size + '1-trop-off');
  await openStyle();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false'); await expect(style.getByRole('group', { name: 'Trop color' })).toBeHidden();
  // The box names the real font while trop is on, read-only, and the teacher's own choice is back the moment it is off.
  const font = style.getByLabel('Font', { exact: true }), says = () => font.evaluate((s: HTMLSelectElement) => s.selectedOptions[0].textContent);
  await expect(font.locator('option')).toHaveCount(4); await font.selectOption('frank');
  await toggle.click(); await expect(toggle).toHaveAttribute('aria-pressed', 'true'); expect(await says()).toBe('Noto Serif Hebrew (trop)'); await expect(font).toBeDisabled();
  await expect(style.getByRole('status')).toHaveText('Trop uses Noto Serif Hebrew to keep nekudos aligned. Red and green are reserved for answer feedback.');
  await toggle.click(); expect(await says()).toBe('Frank Ruehl'); await expect(font).toBeEnabled(); await expect(font.locator('option')).toHaveCount(4); await expect(style.getByRole('status')).not.toContainText('Trop');
  await font.selectOption('david'); await toggle.click(); await expect(toggle).toHaveAttribute('aria-pressed', 'true'); expect(await says()).toBe('Noto Serif Hebrew (trop)'); await expect(tropColor(page, 'Same as text')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(500); await clean('Style, same color'); await keep(page, size + '2-style-same-as-text');
  await tropColor(page, 'Blue').click(); await expect(tropColor(page, 'Blue')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await style.locator('canvas').last().evaluate(tropInk)).blue).toBeGreaterThan(20);
  await clean('Style, blue'); await keep(page, size + '3-style-blue'); await use();
  // The preview: the same words in the same places, now with trop, and each written once.
  const sung = await W.words.allInnerTexts(), bare = (s: string) => s.normalize('NFD').replace(/[\u0591-\u05af\u05bd\u05c0]/g, '').normalize('NFC');
  expect(sung.join('')).toMatch(TROP_MARK); expect(sung.map(bare)).toEqual(plain.map(bare)); expect(await W.boxes.allInnerTexts()).toEqual(boxes);
  expect(await above()).toMatch(TROP_MARK); await clean('preview'); await keep(page, size + '4-preview-blue');
  await W.tap(1, 2, 3); await W.activity('text'); await clean('Show Text'); await keep(page, size + '5-show-text-preview');
  await W.to('mine'); await W.next.click(); await expect(W.dialog).toBeHidden({ timeout: 30000 });
  await expect.poll(() => page.evaluate(() => (window as any).ClassPointerPdf.isOpen())).toBe(true);
  await page.waitForTimeout(1000); await keep(page, size + '6-my-whiteboard-show-text');
  await start([2]); await W.activity('meaning'); await openStyle();
  if (await toggle.getAttribute('aria-pressed') !== 'true') { await toggle.click(); await tropColor(page, 'Blue').click(); }
  await use(); await W.to('mine'); await W.next.click(); await expect(W.dialog).toBeHidden({ timeout: 30000 });
  await page.waitForTimeout(1000); await keep(page, size + '7-my-whiteboard-tiles');
  // Turned off again: the plain words at once.
  await start([1]); await W.activity('meaning'); await openStyle();
  if (await toggle.getAttribute('aria-pressed') === 'true') await toggle.click();
  expect(await says()).toBe('David (usual)');
  await use(); expect(await above()).not.toMatch(TROP_MARK); expect((await W.words.allInnerTexts()).join('')).not.toMatch(TROP_MARK);
  expect(errors).toEqual([]); await context.close();
});

// Only the whiteboards, joined to each other inside a test.
async function boardsOnly(context: BrowserContext, teacher: boolean) {
  const page = await context.newPage(); await page.goto(BASE + '/class-pointer-prototype/trop-test-page');
  for (const f of ['classroom.css', 'student-boards.css', 'teacher-dashboard.css']) await page.addStyleTag({ url: BASE + '/class-pointer-prototype/' + f });
  await page.evaluate(teacher => {
    document.body.innerHTML = '<div id="tbStudentsMenu"></div><button id="studentBoards">Student boards</button><button id="openWhiteboard">Whiteboard</button><select id="teacherTool"><option value="pen">Pen</option></select><select id="teacherColor"><option value="#1f2937">Black</option></select><div id="stage" style="width:1240px;height:640px;position:relative"></div>';
    const w = window as any, members = new Map(); w.__out = [];
    if (teacher) for (const [id, name] of [['pt1', 'Pointer Test Student One'], ['pt2', 'Pointer Test Student Two']]) members.set(id, { id, studentId: id, name, admitted: true, peerId: id, connection: { id } });
    w.ClassPointerBridge = { isTeacher: teacher, started: () => true, members: () => members, send: (c: any, message: any) => w.__out.push({ id: c.id, message }), sendTeacher: (message: any) => w.__out.push(message), status: () => {}, fail: () => {} };
  }, teacher);
  for (const f of ['classroom-core', 'annotation-toolbar', 'board-clipboard', 'board-pages-core', 'board-tiles-core', ...(teacher ? ['board-source-core', 'board-source-picker', 'board-posuk-core'] : []), 'student-boards']) await page.addScriptTag({ url: BASE + '/class-pointer-prototype/' + f + '.js' });
  return page;
}

test('trop: each boy gets his own copy with it, moves words, and it is the same when his saved board is opened again', async ({ browser }) => {
  test.setTimeout(150000);
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } }); await wireTrop(context);
  const boards = (teacher: boolean) => boardsOnly(context, teacher);
  const teacher = await boards(true), one = await boards(false), two = await boards(false), boys: Record<string, Page> = { pt1: one, pt2: two };
  const deliver = async () => { const items: any[] = await teacher.evaluate(() => (window as any).__out.splice(0)); for (const { id, message } of items) await boys[id]?.evaluate(m => (window as any).ClassPointerBoards.fromTeacher(m), message); return items; };
  await teacher.locator('#studentBoards').click(); await teacher.getByRole('button', { name: '📝 Whiteboards', exact: true }).click(); await deliver();
  const W = tilesWindow(teacher); await teacher.evaluate(() => (window as any).ClassPointerBoards.pickWords()); await W.perek(24); await W.tap(1); await W.activity('meaning');
  await W.picker.getByRole('button', { name: /^🎨 Style/ }).click(); await tropStyle(teacher).getByRole('button', { name: /Show trop/ }).click(); await tropColor(teacher, 'Blue').click(); await tropStyle(teacher).getByRole('button', { name: /Use this style/ }).click();
  await W.to('students'); await W.next.click(); await expect(W.dialog).toBeHidden({ timeout: 30000 });
  const sent = JSON.stringify(await deliver()); expect(sent).toMatch(TROP_MARK); expect(sent, 'no answers go to a boy').not.toContain('"answers"');
  const canvas = (p: Page) => p.locator('#myBoard .boards-focus canvas').first(), blue = async (p: Page) => (await canvas(p).evaluate(tropInk)).blue;
  for (const p of [one, two]) await expect.poll(() => blue(p), { timeout: 15000 }).toBeGreaterThan(20);
  await keep(one, 'boy-1-board'); await keep(teacher, 'teacher-sees-the-boards');
  const read = (p: Page) => p.evaluate(() => (window as any).ClassPointerBoards.exportBoard()) as Promise<any>;
  const partOf = (b: any) => b.pages ? { act: b.pages.find((x: any) => x.act)?.act, tiles: b.pages.find((x: any) => x.act)?.tiles } : { act: b.activity, tiles: b.tiles };
  const { act, tiles } = partOf(await read(one)); expect(act.style).toEqual({ trop: true, tropColor: TROP_BLUE });
  const box = await one.evaluate(a => { const T = (window as any).ClassPointerTiles, b = T.boxLayout(T.cleanActivity(a))[0]; return { x: b.x, y: b.y }; }, act), r = (await canvas(one).boundingBox())!;
  await one.mouse.move(r.x + tiles[0].x * r.width, r.y + tiles[0].y * r.height); await one.mouse.down(); await one.mouse.move(r.x + box.x * r.width, r.y + box.y * r.height, { steps: 8 }); await one.mouse.up();
  await expect.poll(async () => partOf(await read(one)).tiles.filter((x: any) => x.box).length).toBe(1);
  expect(partOf(await read(two)).tiles.filter((x: any) => x.box), 'the other boy has his own copy').toEqual([]);
  await keep(one, 'boy-1-moved-a-word');
  // Saved, and opened on an empty board.
  const saved = await read(one), again = await boards(false);
  await again.evaluate(() => (window as any).ClassPointerBoards.fromTeacher({ type: 'board-mode', on: true, mode: 'boards', blocked: false, strokes: [], text: null }));
  expect(await again.evaluate(data => (window as any).ClassPointerBoards.importBoard(data), JSON.parse(JSON.stringify(saved)))).toBe(true);
  await expect.poll(() => blue(again), { timeout: 15000 }).toBeGreaterThan(20);
  const back = partOf(await read(again)); expect(back.act).toEqual(act); expect(back.tiles.filter((x: any) => x.box).length).toBe(1);
  await keep(again, 'boy-1-board-opened-again'); await context.close();
});

const bareTrop = (s: string) => s.normalize('NFD').replace(/[\u0591-\u05af\u05bd\u05c0]/g, '').normalize('NFC'), lettersOnly = (s: string) => s.normalize('NFD').replace(/[\u0591-\u05bd\u05bf-\u05c2\u05c7]/g, '');
const NEKUDA = /[\u05b0-\u05bc\u05c1\u05c2\u05c7]/, WAYS = [[true, true], [true, false], [false, true], [false, false]] as const;
const setMarks = async (W: ReturnType<typeof tilesWindow>, nekudos: boolean, trop: boolean) => { await W.showNekudos.setChecked(nekudos); await W.showTrop.setChecked(trop); };
for (const [width, height, phone] of [[1366, 768, false], [1024, 768, false], [412, 780, true], [360, 612, true], [780, 340, true]] as const) test(`marks: nekudos and trop both show at first, and each has its own checkbox (${width}x${height})`, async ({ browser }) => {
  test.setTimeout(150000);
  const context = await browser.newContext({ viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2.6 } : {}) }); await wireTrop(context); const page = await context.newPage(), size = `marks-${width}-`;
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(BASE + '/class-pointer-prototype/classroom.html?dashboard=teacher&class=pointer_test');
  await expect.poll(() => page.evaluate(() => (document.getElementById('joinLink') as HTMLInputElement | null)?.value || ''), { timeout: 20000 }).toContain('room=');
  const W = tilesWindow(page, { trop: true }), open = () => page.evaluate(() => (window as any).ClassPointerBoards.pickWords()), text = () => W.side.locator('.boards-src-text').innerText();
  // The large button is always there: on the screen, whole, and with nothing on it.
  const nextShows = async (what: string) => expect(await W.next.evaluate(e => { const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && !!hit && e.contains(hit); }), what).toBe(true);
  await open(); await W.perek(24); await nextShows('Next before a pasuk is picked'); await W.tap(1); await nextShows('Next when a pasuk is picked');
  await expect(W.showNekudos).toBeChecked(); await expect(W.showTrop).toBeChecked(); await expect.poll(text).toMatch(TROP_MARK); expect(await text()).toMatch(NEKUDA);
  if (!phone) expect(await W.clean(), 'step 1').toEqual([]); await W.showTrop.scrollIntoViewIfNeeded(); await keep(page, size + '1-both-on');
  await W.activity('meaning'); await nextShows('Next on step 2');
  const first = { words: await W.words.allInnerTexts(), boxes: await W.boxes.allInnerTexts() };
  for (const [nekudos, trop] of WAYS) {
    const what = `nekudos ${nekudos}, trop ${trop}`; await setMarks(W, nekudos, trop); const words = await W.words.allInnerTexts();
    for (const shown of [words.join(' '), await text()]) { expect(TROP_MARK.test(shown), what).toBe(trop); expect(NEKUDA.test(shown), what).toBe(nekudos); }
    // The same words, in the same places, with the same boxes.
    expect(words.map(lettersOnly), what).toEqual(first.words.map(lettersOnly)); expect(await W.boxes.allInnerTexts(), what).toEqual(first.boxes);
    if (nekudos) expect(words.map(bareTrop), what).toEqual(first.words.map(bareTrop));
    if (!phone) expect(await W.clean(), what).toEqual([]); await W.side.evaluate(e => e.scrollIntoView()); await keep(page, size + `2-${nekudos ? 'nekudos' : 'no-nekudos'}-${trop ? 'trop' : 'no-trop'}`);
  }
  // The keyboard stays on the checkbox, and the choice stays for the next pesukim and the next time the window opens.
  await W.showNekudos.focus(); await page.keyboard.press('Space'); await expect(W.showNekudos).toBeChecked(); await expect(W.showNekudos).toBeFocused();
  await W.tap(2, 3); await expect(W.showTrop).not.toBeChecked(); await expect(W.showNekudos).toBeChecked(); expect(await text()).not.toMatch(TROP_MARK);
  await W.dialog.getByRole('button', { name: '✕', exact: true }).click(); await open(); await W.perek(24); await W.tap(1); await expect(W.showTrop).not.toBeChecked();
  await W.showTrop.check(); await expect.poll(text).toMatch(TROP_MARK); await W.activity('text'); await W.to('mine'); await nextShows('the last button');
  await W.next.click(); await expect(W.dialog).toBeHidden({ timeout: 30000 }); await page.waitForTimeout(800); await keep(page, size + '3-my-whiteboard');
  expect(errors).toEqual([]); await context.close();
});

test('marks: when the trop cannot be loaded the words show as always, and a Mishnah has only the nekudos checkbox', async ({ browser }) => {
  test.setTimeout(90000);
  const context = await browser.newContext(); await wireTrop(context); let works = false;
  await context.route(/NotoSerifHebrew/, route => works ? route.fallback() : route.fulfill({ status: 503, body: '' }));
  const page = await context.newPage(), errors = await openTeacher(page), W = tilesWindow(page, { trop: true });
  await page.evaluate(() => (window as any).ClassPointerBoards.pickWords()); await W.perek(24); await W.tap(1);
  await expect(W.side.getByRole('status').getByText('Trop could not be loaded')).toBeVisible({ timeout: 15000 }); await expect(W.showTrop).not.toBeChecked(); await expect(W.showNekudos).toBeChecked();
  const text = W.side.locator('.boards-src-text'); expect(await text.innerText()).not.toMatch(TROP_MARK); await expect(W.next).toBeEnabled(); expect(await W.clean()).toEqual([]);
  await W.activity('meaning'); expect((await W.words.allInnerTexts()).join('')).toMatch(NEKUDA); await keep(page, 'marks-trop-not-loaded');
  await W.dialog.getByRole('button', { name: '1. Pesukim (done)' }).click(); await W.dialog.getByRole('button', { name: 'Mishnah', exact: true }).click();
  await W.picker.locator('.boards-src-grid.masechtos button').first().click(); await W.picker.getByLabel('Perek 1', { exact: true }).click(); await W.picker.getByLabel('Mishnah 1', { exact: true }).click();
  await expect(W.showNekudos).toBeChecked(); await expect(W.showTrop).toHaveCount(0); const before = await text.innerText();
  await W.showNekudos.uncheck(); expect(await text.innerText()).not.toMatch(NEKUDA); expect(lettersOnly(await text.innerText())).toBe(lettersOnly(before)); await keep(page, 'marks-mishnah');
  expect(errors).toEqual([]); await context.close();
});

test('marks: all four ways reach two boys as their own copies with every word whole, and look the same when saved and opened again; an older board does not change', async ({ browser }) => {
  test.setTimeout(240000);
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } }); await wireTrop(context);
  const teacher = await boardsOnly(context, true), one = await boardsOnly(context, false), two = await boardsOnly(context, false), boys: Record<string, Page> = { pt1: one, pt2: two };
  const deliver = async () => { const items: any[] = await teacher.evaluate(() => (window as any).__out.splice(0)); for (const { id, message } of items) await boys[id]?.evaluate(m => (window as any).ClassPointerBoards.fromTeacher(m), message); return items; };
  teacher.on('dialog', d => d.accept());
  await teacher.locator('#studentBoards').click(); await teacher.getByRole('button', { name: '📝 Whiteboards', exact: true }).click(); await deliver();
  const W = tilesWindow(teacher, { trop: true }), canvas = (p: Page) => p.locator('#myBoard .boards-focus canvas').first(), read = (p: Page) => p.evaluate(() => (window as any).ClassPointerBoards.exportBoard()) as Promise<any>;
  const actOf = (b: any) => b.pages ? b.pages.find((x: any) => x.act)?.act : b.activity;
  // What is on the board as a picture, drawn by the board's own code in the browser.
  const picture = (p: Page, act: any) => p.evaluate(async act => { const T = (window as any).ClassPointerTiles, a = T.cleanActivity(act), c = document.createElement('canvas'); c.width = 1200; c.height = 675; await T.loadTrop(a.style); await new Promise<void>(ok => { T.loadFont(ok); setTimeout(ok, 1500); }); T.paint(c.getContext('2d'), 1200, 675, a, T.defaultState(a)); return c.toDataURL(); }, act);
  const seen: string[] = []; let answers = '';
  for (const [nekudos, trop] of WAYS) {
    const what = `${nekudos ? 'nekudos' : 'no-nekudos'}-${trop ? 'trop' : 'no-trop'}`;
    await teacher.evaluate(() => (window as any).ClassPointerBoards.pickWords()); await W.perek(24); await W.tap(1); await setMarks(W, nekudos, trop); if (trop) await expect.poll(() => W.side.locator('.boards-src-text').innerText()).toMatch(TROP_MARK);
    await W.activity('meaning'); await W.to('students'); await W.next.click(); await expect(W.dialog).toBeHidden({ timeout: 30000 });
    expect(JSON.stringify(await deliver()), 'no answers go to a boy').not.toContain('"answers"');
    const act = actOf(await read(one)); expect(actOf(await read(two)), what).toEqual(act);
    expect(act.style || {}, what).toEqual({ ...(trop ? { trop: true } : {}), ...(nekudos ? {} : { nekudos: false }) });
    // The words themselves keep every nekuda, whatever is shown.
    const words = JSON.stringify([act.tiles.map((t: any) => t.text).sort(), act.boxes.map((b: any) => b.label).sort()]); if (answers) expect(words, what).toBe(answers); answers = words; expect(words).toMatch(NEKUDA);
    const pic = await picture(one, act); seen.push(pic); await one.waitForTimeout(400); await keep(one, 'marks-boy-' + what); await keep(two, 'marks-boy-2-' + what);
    const saved = JSON.parse(JSON.stringify(await read(one))), again = await boardsOnly(context, false);
    await again.evaluate(() => (window as any).ClassPointerBoards.fromTeacher({ type: 'board-mode', on: true, mode: 'boards', blocked: false, strokes: [], text: null }));
    expect(await again.evaluate(data => (window as any).ClassPointerBoards.importBoard(data), saved)).toBe(true);
    const back = actOf(await read(again)); expect(back, what).toEqual(act); expect(await picture(again, back)).toBe(pic); await expect(canvas(again)).toBeVisible(); await again.close();
    // The same words with no style at all, as every board from before: nekudos, no trop.
    const { style: _style, ...older } = act; const plain = { ...older, tiles: act.tiles.map(({ trop: _t, ...t }: any) => t), source: act.source.map(({ trop: _t, ...t }: any) => t) };
    expect(await one.evaluate(a => { const T = (window as any).ClassPointerTiles, x = T.cleanActivity(a); return { style: x.style, words: x.tiles.map((t: any) => T.drawnOf(x, t)) }; }, plain)).toEqual({ style: undefined, words: act.tiles.map((t: any) => t.text) });
  }
  expect(new Set(seen).size, 'the four look different').toBe(4); await context.close();
});

// ---- Hebrew Tiles: the owner's pasuk, Bereishis 6:19. Five of its fourteen words were ready; now all of them are ----
for (const [width, height] of [[1366, 768], [412, 780]] as const) test(`Bereishis 6:19: all fourteen words are ready to match (${width}x${height})`, async ({ browser }) => {
  const six = 'וּמִכׇּל־הָחַי מִכׇּל־בָּשָׂר שְׁנַיִם מִכֹּל תָּבִיא אֶל־הַתֵּבָה לְהַחֲיֹת אִתָּךְ זָכָר וּנְקֵבָה יִהְיוּ׃';
  const context = await browser.newContext(); await wire(context);
  await context.route(/sefaria\.org\/api\/texts\//, route => route.fulfill({ json: { he: Array(22).fill(six) }, headers: { 'access-control-allow-origin': '*' } }));
  const page = await context.newPage(), errors = await openTeacher(page); await page.setViewportSize({ width, height });
  const W = tilesWindow(page); await page.evaluate(() => (window as any).ClassPointerBoards.pickWords()); await W.perek(6); await W.tap(19); await W.activity('meaning');
  await expect(W.words).toHaveCount(14); await expect(W.boxes).toHaveCount(14);
  for (const english of ['and from all', 'the living', 'two', 'you will bring', 'to keep alive', 'with you', 'they will be']) await expect(W.boxes.filter({ hasText: english }).first()).toBeVisible();
  await test.info().attach(`six-${width}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  expect(errors).toEqual([]); await context.close();
});
