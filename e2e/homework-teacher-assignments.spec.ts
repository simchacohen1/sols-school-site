import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { overlapsAtEverySize } from './helpers/overlap-detector';

// Homework teacher page, one Assignments view (Dec 2026):
//  - the waiting count, the "Waiting for your check" strip and the boys' coloured names all come from the same data,
//    and opening Assignments fetches fresh data (a tab left open all day used to show "0 waiting" while boys'
//    work was waiting);
//  - every assignment shows its boys' names coloured by status without opening it;
//  - the teacher can tap any boy and Mark done with a short note;
//  - it fits one screen at 1366x768 and nothing overlaps.
// Local and synthetic: the page's own files are served from disk, Firebase and the Homework server are mocked with
// fictional boys. No network, no real classes.
const ROOT = path.join(__dirname, '..');
const HOST = 'https://fun-torah-tools-staging.web.app';
const DAY = 86400000;
const STUB = /teacher-page-guard\.js|b3-loading\.js|domain-redirect\.js|guest-mode\.js|owner-teacher-view\.js|back-nav\.js/;

type Rec = Record<string, any>;
function boys(n: number) { const o: Rec = {}; for (let i = 0; i < n; i++) o['b' + i] = { name: 'Fictional Boy ' + String.fromCharCode(65 + i) }; return o; }
function rec(name: string, status: string, extra: Rec = {}) {
  return { name, status, late: false, answer: '', progress: 0, submittedAt: null, feedback: '', stars: null, itemsDone: {}, completedAt: null,
    updatedAt: null, messages: [], files: [], teacherDone: null, ...extra };
}
function world() {
  const now = Date.now(), students = boys(12);
  const ids = Object.keys(students);
  const mk = (id: string, title: string, autoDone: boolean, statuses: string[], extra: Rec = {}) => ({
    id, type: 'other', label: 'homework', title, details: '', subject: '', assignedAt: now - DAY, dueAt: now + DAY, targetAmount: null, targetUnit: '',
    publicationState: 'published', createdAt: now - DAY, publishedAt: now - DAY, items: autoDone ? [{ id: 'i-' + id, type: 'other', details: {}, note: 'Workbook' }] : [],
    autoDone, instructionVoice: false, ownedByMe: true, counts: {}, ...extra,
    students: Object.fromEntries(ids.map((sid, i) => [sid, rec(students[sid].name, statuses[i % statuses.length],
      statuses[i % statuses.length] === 'submitted' ? { submittedAt: now - 3600000 + i, answer: 'I did it' } : {})])),
  });
  const assignments = [
    // Simple (automatic Done) homework: two boys handed in work that waits for a check.
    mk('w1', 'Workbook page 12', true, ['submitted', 'submitted', 'approved', 'in_progress', 'assigned', 'assigned']),
    // Older hand-in homework: one boy is waiting.
    mk('w2', 'Write two lines', false, ['approved', 'submitted', 'assigned', 'in_progress']),
    // A draft never counts: boys cannot see it.
    mk('w3', 'Next week', false, ['submitted'], { publicationState: 'draft' }),
  ];
  // w2: only one boy submitted (b1); make the rest not.
  ids.forEach((sid, i) => { if (i !== 1 && assignments[1].students[sid].status === 'submitted') assignments[1].students[sid] = rec(students[sid].name, 'assigned'); });
  // w1 is a simple assignment (nothing to hand in): b3 sent a photo of his workbook and is not done yet. That is waiting too.
  assignments[0].students.b3.files = [{ id: 'f1', name: 'Workbook.jpg', type: 'image/jpeg', size: 1000, createdAt: now - 7200000 }];
  return { students, assignments };
}

async function openPage(page: Page, serve: (action: string) => Rec, calls: Rec[]) {
  await page.addInitScript(() => {
    const user = { uid: 'fictional-teacher', email: 'teacher@fictional.test', getIdToken: async () => 'fixture', getIdTokenResult: async () => ({ claims: {} }) };
    const authI = { currentUser: user, onAuthStateChanged(cb: (u: unknown) => void) { setTimeout(() => cb(user), 0); return () => undefined; }, signOut: async () => undefined };
    const authF: any = () => authI; authF.GoogleAuthProvider = function () {};
    const apps: unknown[] = [];
    (window as any).firebase = { apps, initializeApp(o: unknown) { apps.push(o); }, auth: authF, database() { return { ref: () => ({ once: async () => ({ val: () => null }) }) }; } };
  });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.pathname.endsWith('/homeworkPortal')) {
      const b = route.request().postDataJSON(); calls.push(b);
      const w = serve(b.action);
      let r: Rec = { ok: true };
      if (b.action === 'authorizedClasses') r = { ok: true, classes: [{ id: 'TEST-HW', name: 'Fictional Class' }] };
      else if (b.action === 'teacherList') r = { ok: true, students: w.students, assignments: w.assignments, messages: {}, features: { instructionVoice: true, simpleAssignments: true, files: true } };
      else if (b.action === 'markComplete') {
        const s = w.assignments.find((a: Rec) => a.id === b.assignmentId).students[b.studentId];
        Object.assign(s, { status: 'approved', completedAt: Date.now(), teacherDone: { at: Date.now(), note: b.note || '' } });
      } else if (b.action === 'dmUnread') r = { ok: true, unread: 0 };
      else if (b.action === 'dmInbox') r = { ok: true, contacts: [], unread: 0 };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r) });
    }
    if (u.origin === HOST) {
      const p = decodeURIComponent(u.pathname);
      if (STUB.test(p)) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      if (p.endsWith('/firebase-config.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.B3_FIREBASE_CONFIG={projectId:"fun-torah-tools-staging"};' });
      if (p.endsWith('/class-confirm-gate.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'window.B3ClassGate={choose:async o=>o.ids[0]};' });
      const f = path.join(ROOT, p);
      if (fs.existsSync(f) && fs.statSync(f).isFile()) return route.fulfill({ status: 200, path: f });
      return route.fulfill({ status: 404, body: '' });
    }
    return route.abort();
  });
  await page.goto(HOST + '/assignment-center/teacher.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#app')).toBeVisible();
}
const fitsOneScreen = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1);

test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough for this page');

test('waiting work is counted from the same data as the names, and opening Assignments fetches fresh data', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  // The first load has nothing waiting; by the time the teacher opens Assignments, six boys have work waiting.
  let w = world(), loads = 0;
  const empty = JSON.parse(JSON.stringify(w));
  empty.assignments.forEach((a: Rec) => Object.values(a.students).forEach((s: any) => { if (s.status === 'submitted') s.status = 'in_progress'; s.files = []; }));
  const calls: Rec[] = [];
  await openPage(page, action => (action === 'teacherList' && loads++ < 1 ? empty : loads <= 1 ? empty : w), calls);
  await expect(page.locator('#reviewCount')).toHaveText('0');
  await page.locator('#openAssignments').click();
  await expect(page.locator('#waitBadge')).toHaveText('6 waiting');
  await expect(page.locator('#reviewCount')).toHaveText('6');
  // The strip lists exactly the boys whose work is handed in (drafts never count), oldest first.
  const chips = page.locator('#waitingStrip .waiting-chip');
  await expect(chips).toHaveCount(6);
  await expect(chips.nth(0)).toContainText('Fictional Boy D · Workbook page 12'); // the photo was sent first
  await expect(chips.nth(0)).toContainText('📎 1');
  await expect(page.locator('#waitingStrip')).not.toContainText('Next week');
  // Every handed-in boy is green (with ⏳) on his assignment's grid: same count as the strip.
  await expect(page.locator('#list .track-tile.k-handed')).toHaveCount(6);
  expect(await fitsOneScreen(page)).toBe(true);
});

test('each assignment shows its boys coloured by status; tap a boy to check or Mark done with a note', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const w = world(), calls: Rec[] = [];
  await openPage(page, () => w, calls);
  await page.locator('#openAssignments').click();
  const card = page.locator('#list [data-assignment-id="w1"]');
  await expect(card.locator('.track-tile')).toHaveCount(12);
  await expect(card.locator('.track-tile.k-handed')).toHaveCount(5);   // green, waiting for a check (4 handed in, 1 sent a photo)
  await expect(card.locator('.track-tile.k-done')).toHaveCount(2);     // green, done
  await expect(card.locator('.track-tile.k-started')).toHaveCount(1);  // yellow
  await expect(card.locator('.track-tile.k-not')).toHaveCount(4);      // grey
  // The drafts tab keeps unsent work out of the main list.
  await expect(page.locator('#list [data-assignment-id="w3"]')).toHaveCount(0);

  // A handed-in boy opens his work to check, in the side panel.
  await card.locator('.track-tile[data-boy="b0"]').click();
  await expect(page.locator('#boyPanel')).toContainText('What Fictional Boy A handed in');
  await expect(page.getByRole('button', { name: 'Approve work by Fictional Boy A' })).toBeVisible();
  expect(await fitsOneScreen(page)).toBe(true);

  // A boy who sent a photo on a simple assignment: his photo is shown with Mark done. After it, the next waiting boy opens.
  await card.locator('.track-tile[data-boy="b3"]').click();
  await expect(page.locator('#boyPanel')).toContainText('He sent his work');
  await expect(page.locator('#boyPanel [data-file-id]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Mark done for Fictional Boy D' }).click();
  await expect(card.locator('.track-tile[data-boy="b3"]')).toHaveClass(/k-done/);
  await expect(page.locator('#waitBadge')).toHaveText('5 waiting');
  await expect(page.locator('#boyPanel')).toContainText('What Fictional Boy A handed in');

  // A boy who never handed in online: Mark done with a note. It is sent to the server and he turns green.
  await card.locator('.track-tile[data-boy="b4"]').click();
  await page.locator('#boyPanel input').fill('Gave it in on paper');
  await page.getByRole('button', { name: 'Mark done for Fictional Boy E' }).click();
  await expect(card.locator('.track-tile[data-boy="b4"]')).toHaveClass(/k-done/);
  expect(calls.filter(c => c.action === 'markComplete')).toEqual([
    { classId: 'TEST-HW', action: 'markComplete', assignmentId: 'w1', studentId: 'b3', note: '' },
    { classId: 'TEST-HW', action: 'markComplete', assignmentId: 'w1', studentId: 'b4', note: 'Gave it in on paper' }]);
  await expect(page.locator('#boyPanel')).toContainText('You marked this done');
  await expect(page.locator('#boyPanel')).toContainText('Note: Gave it in on paper');
  await expect(page.locator('#boyPanel').getByRole('button', { name: 'Undo Mark done' })).toBeVisible();
  expect(await fitsOneScreen(page)).toBe(true);
});

test('Assignments fits one screen and nothing overlaps at laptop, small laptop and Chromebook sizes', async ({ page }) => {
  const w = world();
  await openPage(page, () => w, []);
  await page.locator('#openAssignments').click();
  await page.locator('#list [data-assignment-id="w1"] .track-tile[data-boy="b4"]').click();
  for (const [width, height] of [[1366, 768], [1280, 720], [1366, 657], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    expect(await fitsOneScreen(page), `fits ${width}x${height}`).toBe(true);
  }
  expect(await overlapsAtEverySize(page)).toEqual([]);
});
