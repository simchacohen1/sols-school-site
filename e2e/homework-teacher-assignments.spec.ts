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
// Our own Firebase copy (loaded first since 21 Dec 2026) is stubbed too, so the fake Firebase below stays in charge.
const STUB = /teacher-page-guard\.js|b3-loading\.js|domain-redirect\.js|guest-mode\.js|owner-teacher-view\.js|back-nav\.js|\/vendor\/firebase\//;

const SHOTS = process.env.FTT_HWWAIT_SHOTS;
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
      else if (b.action === 'teacherList') r = { ok: true, students: w.students, assignments: w.assignments, messages: {}, features: { instructionVoice: true, simpleAssignments: true, files: true, sendBack: true } };
      else if (b.action === 'markComplete') {
        const s = w.assignments.find((a: Rec) => a.id === b.assignmentId).students[b.studentId];
        Object.assign(s, { status: 'approved', completedAt: Date.now(), teacherDone: { at: Date.now(), note: b.note || '' } });
      } else if (b.action === 'return') {
        // As the real server does it: the hand-in is kept, with the note that went with it.
        const s = w.assignments.find((a: Rec) => a.id === b.assignmentId).students[b.studentId];
        Object.assign(s, { status: 'returned', feedback: b.feedback || '', handIns: [...(s.handIns || []),
          { at: Date.now() - 60000, answer: s.answer, fileIds: s.files.map((f: Rec) => f.id), voiceIds: [], returnedAt: Date.now(), note: b.feedback || '', noteVoiceId: null }] });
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
  await expect(chips.nth(0)).toHaveText('Fictional Boy D'); // the photo was sent first
  await expect(chips.nth(0)).toHaveAttribute('title', /Workbook page 12 · sent .* · 1 file/);
  // Grouped by assignment: each assignment's name shows once, with its count.
  await expect(page.locator('#waitingStrip .waiting-group-title')).toHaveText(['Workbook page 125', 'Write two lines1']);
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

test('Send back: quick picks and a note, the orange state with its legend and counts, and the history after he hands in again', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const w = world(), calls: Rec[] = [];
  await openPage(page, () => w, calls);
  await page.locator('#openAssignments').click();
  await expect(page.locator('#sidePanel .legend')).toContainText('Sent back, he has to fix it');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'send-back-0-legend.png') });
  const card = page.locator('#list [data-assignment-id="w1"]'), tile = card.locator('.track-tile[data-boy="b3"]'), panel = page.locator('#boyPanel');
  await tile.click();
  await panel.getByRole('button', { name: 'Send back to Fictional Boy D' }).click();
  const send = panel.getByRole('button', { name: 'Send back to Fictional Boy D with this note' });
  // Mark done stays in sight next to it.
  await expect(panel.getByRole('button', { name: 'Mark done for Fictional Boy D' })).toBeInViewport();
  // A note is needed.
  await send.click();
  await expect(panel).toContainText('Pick or write a short note');
  expect(calls.filter(c => c.action === 'return')).toEqual([]);
  await panel.getByRole('button', { name: 'Missing pages' }).click();
  await panel.getByRole('button', { name: 'Incomplete' }).click();
  await panel.getByLabel('Note for Fictional Boy D').fill('Page 13 too, please.');
  expect(await fitsOneScreen(page)).toBe(true);
  expect(await overlapsAtEverySize(page)).toEqual([]);
  await page.setViewportSize({ width: 1366, height: 768 });
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'send-back-1-form.png') });
  await send.click();
  await expect(tile).toHaveClass(/k-returned/);
  expect(calls.filter(c => c.action === 'return')).toEqual([{ classId: 'TEST-HW', action: 'return', assignmentId: 'w1', studentId: 'b3', feedback: 'Missing pages, Incomplete. Page 13 too, please.' }]);
  await expect(page.locator('#waitBadge')).toHaveText('5 waiting');
  await expect(card.locator('.t-returned')).toHaveText('↩ 1');
  await expect(page.locator('#waitingStrip')).not.toContainText('Fictional Boy D');
  // Opening him shows what he handed in and the note.
  await tile.click();
  await expect(panel.locator('.hand-in')).toHaveCount(1);
  await expect(panel.locator('.hand-in-note')).toContainText('Missing pages, Incomplete. Page 13 too, please.');
  await expect(panel.locator('.hand-in [data-file-id="f1"]')).toBeVisible();
  expect(await fitsOneScreen(page)).toBe(true);
  expect(await overlapsAtEverySize(page)).toEqual([]);
  await page.setViewportSize({ width: 1366, height: 768 });
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'send-back-2-orange.png') });
  // He sends a new photo and hands it in again: waiting again, with only the new photo as this hand-in.
  const s = w.assignments[0].students.b3;
  Object.assign(s, { status: 'submitted', submittedAt: Date.now(), answer: 'Here is page 13' });
  s.files.push({ id: 'f2', name: 'Page 13.jpg', type: 'image/jpeg', size: 1000, createdAt: Date.now() });
  await page.locator('#screenAssignments .backHome').click();
  await page.locator('#openAssignments').click(); // opening it fetches fresh data
  await expect(tile).toHaveClass(/k-handed/);
  await expect(tile).toContainText('📎 1');
  await tile.click();
  await expect(panel).toContainText('2nd hand-in. You sent it back before.');
  await expect(panel.locator('.home-files [data-file-id="f2"]')).toHaveCount(1);
  await expect(panel.locator('.hand-in')).toHaveCount(1);
  expect(await fitsOneScreen(page)).toBe(true);
  expect(await overlapsAtEverySize(page)).toEqual([]);
  await page.setViewportSize({ width: 1366, height: 768 });
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'send-back-3-second-hand-in.png') });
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

// The waiting box shows every waiting boy at once as small name tags, grouped by assignment, and never scrolls.
// 7 waiting (like B3 ET: one simple assignment, photos) and 20 waiting (two assignments) fit as tags; very many
// (60 across 6 assignments) shrink to one button per assignment with its count, and the open group's boys show as tags.
const NAMES = ['Yaakov Fictional', 'Moshe Testman', 'Dovid Sample', 'Shmuel Example', 'Yosef Placeholder', 'Avraham Mockley', 'Chaim Demoson',
  'Levi Fixture', 'Mendel Stubbs', 'Eliyahu Pretend', 'Binyomin Madeup', 'Yehuda Testerly', 'Nosson Trial', 'Shlomo Dummy', 'Zalman Imaginary',
  'Gedalia Fakeman', 'Aharon Notreal', 'Pinchas Sampleton', 'Tzvi Mockwell', 'Baruch Testwood', 'Meir Exampleberg', 'Yitzchak Fable',
  'Reuven Pseudo', 'Ephraim Inventa', 'Naftali Storyman'];
function waitingWorld(groups: number[], classSize: number) {
  const now = Date.now(), students: Rec = {};
  for (let i = 0; i < classSize; i++) students['b' + i] = { name: NAMES[i % NAMES.length] + (i >= NAMES.length ? ' ' + (i + 1) : '') };
  const ids = Object.keys(students);
  const titles = ['Chumash workbook page 14', 'Mishna review sheet', 'Parsha questions', 'Navi chapter 3 summary', 'Dikduk practice', 'Rashi on pasuk 5'];
  const assignments = groups.map((n, gi) => ({
    id: 'g' + gi, type: 'other', label: 'homework', title: titles[gi], details: '', subject: '', assignedAt: now - DAY * (gi + 1), dueAt: now + DAY,
    targetAmount: null, targetUnit: '', publicationState: 'published', createdAt: now - DAY * (gi + 1), publishedAt: now - DAY * (gi + 1),
    items: [{ id: 'i' + gi, type: 'other', details: {}, note: 'Workbook' }], autoDone: true, instructionVoice: false, ownedByMe: true, counts: {},
    students: Object.fromEntries(ids.map((sid, i) => [sid, i < n
      ? rec(students[sid].name, 'in_progress', { files: [{ id: 'f' + gi + i, name: 'Page.jpg', type: 'image/jpeg', size: 1000, createdAt: now - 3600000 * (gi + 1) + i * 1000 }] })
      : rec(students[sid].name, i % 3 ? 'assigned' : 'approved')])),
  }));
  return { students, assignments };
}
async function waitingBoxIsWhole(page: Page) {
  return page.evaluate(() => {
    const strip = document.getElementById('waitingStrip')!, r = strip.getBoundingClientRect();
    const clipped = [...strip.querySelectorAll('.waiting-chip, .waiting-group-title')].filter(e => { const b = e.getBoundingClientRect(); return b.top < r.top - 1 || b.bottom > r.bottom + 1 || b.right > r.right + 1; }).length;
    return { scrolls: strip.scrollHeight > strip.clientHeight + 1, clipped };
  });
}
for (const [label, groups, size, tags] of [['7 waiting', [7], 12, 7], ['20 waiting', [12, 8], 25, 20]] as const) {
  test(`${label}: every waiting boy is a name tag, grouped by assignment, no scrolling at 1366x768`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    const w = waitingWorld([...groups], size);
    await openPage(page, () => w, []);
    await page.locator('#openAssignments').click();
    await expect(page.locator('#waitBadge')).toHaveText(tags + ' waiting');
    await expect(page.locator('#waitingStrip .waiting-chip')).toHaveCount(tags);
    await expect(page.locator('#waitingStrip')).not.toHaveClass(/compact/);
    // The assignment's name shows once per group, with its count.
    await expect(page.locator('#waitingStrip .waiting-group-title')).toHaveCount(groups.length);
    for (let gi = 0; gi < groups.length; gi++) {
      const g = page.locator(`#waitingStrip [data-group="g${gi}"]`);
      await expect(g.locator('.waiting-group-title .badge')).toHaveText(String(groups[gi]));
      await expect(g.locator('.waiting-chip')).toHaveCount(groups[gi]);
    }
    expect(await waitingBoxIsWhole(page)).toEqual({ scrolls: false, clipped: 0 });
    expect(await fitsOneScreen(page)).toBe(true);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `waiting-${tags}-tags-1366x768.png`) });
    // Clicking a tag opens that boy's work on the right.
    const last = page.locator('#waitingStrip .waiting-chip').last();
    const name = (await last.textContent())!.trim();
    await last.click();
    await expect(page.locator('#boyPanel')).toContainText(name);
    await expect(page.locator('#boyPanel')).toContainText('He sent his work');
    await expect(last).toHaveClass(/open/);
    expect(await waitingBoxIsWhole(page)).toEqual({ scrolls: false, clipped: 0 });
    expect(await fitsOneScreen(page)).toBe(true);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `waiting-${tags}-tag-opens-work.png`) });
    expect(await overlapsAtEverySize(page)).toEqual([]);
  });
}

test('very many waiting: one button per assignment with its count, the open group shows its boys, no scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const w = waitingWorld([25, 25, 20, 15, 10, 5], 25);
  await openPage(page, () => w, []);
  await page.locator('#openAssignments').click();
  await expect(page.locator('#waitBadge')).toHaveText('100 waiting');
  await expect(page.locator('#waitingStrip')).toHaveClass(/compact/);
  const titles = page.locator('#waitingStrip button.waiting-group-title');
  await expect(titles).toHaveCount(6);
  await expect(titles.nth(0).locator('.badge')).toHaveText('5'); // oldest work first
  await expect(titles.nth(5).locator('.badge')).toHaveText('25');
  // The oldest group is open first; its boys are tags.
  await expect(page.locator('#waitingStrip .waiting-chip')).toHaveCount(5);
  expect(await waitingBoxIsWhole(page)).toEqual({ scrolls: false, clipped: 0 });
  await titles.nth(5).click();
  await expect(page.locator('#waitingStrip .waiting-chip')).toHaveCount(25);
  expect(await waitingBoxIsWhole(page)).toEqual({ scrolls: false, clipped: 0 });
  await page.locator('#waitingStrip .waiting-chip').nth(3).click();
  await expect(page.locator('#boyPanel')).toContainText('He sent his work');
  expect(await fitsOneScreen(page)).toBe(true);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'waiting-100-grouped-by-assignment.png') });
});
