import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, watchPage, signInStudent, signInAdult } from './staging-common';

// Homework "Send back", end to end on the REAL staging homework server (no mocks). The fictional TEST-ALEF teacher gives a
// fresh fictional boy a workbook homework. He sends a photo; the teacher sends it back with a note; he sees "Sent back by
// your teacher" with the note, adds a photo and hands it in again; it waits for the teacher again, who still sees the first
// hand-in with his note, and marks it done. The homework is deleted permanently at the end, also when the test fails.
// Run with fresh boys (students=5) on the homework preview channel, which talks to the staging homework server:
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="homework-send-back.spec.ts"
//     -f students=5 -f preview_url=https://fun-torah-tools-staging--homework-406-preview-<hash>.web.app
const SITE = String(process.env.FTT_HWBACK_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_HWBACK_PREVIEW must be a fun-torah-tools-staging address.');
const BOYS_FILE = process.env.FTT_HWBACK_BOYS || '';
const SHOTS = process.env.FTT_HWBACK_SHOTS || path.join('staging-results', 'hwback-shots');
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF' && /^teacher\.alef@/.test(a.email));
const boys: { classId: string; boys: { id: string; name: string; passcode: string }[] } | null =
  BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')) : null;

test.skip(!SITE || !teacherAccount || !boys || boys.boys.length < 5, 'NOT VERIFIED: needs FTT_HWBACK_PREVIEW, fresh boys (students=5) and the fictional teacher');
test.setTimeout(300000);

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1);
async function photo(page: Page, label: string): Promise<Buffer> {
  return Buffer.from(await page.evaluate(l => { const c = document.createElement('canvas'); c.width = 900; c.height = 1100; const x = c.getContext('2d')!;
    x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 1100); x.fillStyle = '#1a2744'; x.font = 'bold 60px sans-serif'; x.fillText(l, 60, 120);
    x.font = '34px sans-serif'; for (let i = 0; i < 12; i++) x.fillText('Line ' + (i + 1) + ': fictional workbook answer', 60, 220 + i * 70);
    return c.toDataURL('image/jpeg', 0.9).split(',')[1]; }, label), 'base64');
}

test('hand in, send back with a note, hand in again, mark done; the teacher sees both hand-ins', async ({ browser }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const classId = boys!.classId, boy = boys!.boys[4];
  const tCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), sCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const t = await tCtx.newPage(), s = await sCtx.newPage();
  // A made-up microphone (a tone), for the teacher's voice note.
  await t.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(); await c.resume();
    const o = c.createOscillator(), g = c.createGain(), d = c.createMediaStreamDestination(); g.gain.value = 0.1; o.connect(g); g.connect(d); o.start(); return d.stream; }; });
  const tw = await watchPage(t), sw = await watchPage(s);
  let id = '';
  const api = (body: any) => t.evaluate(async b => (window as any).HomeworkCommon.call(b, await (window as any).firebase.auth().currentUser.getIdToken()), { classId, ...body });
  const tile = () => t.locator('[data-assignment-id="' + id + '"] .track-tile[data-boy="' + boy.id + '"]'), panel = t.locator('#boyPanel');
  const openTeacher = async () => {
    await t.reload({ waitUntil: 'domcontentloaded' });
    await expect(t.locator('#app')).toBeVisible({ timeout: 45000 });
    await t.locator('#openAssignments').click();
    await expect(tile()).toBeVisible({ timeout: 30000 });
  };
  const card = () => s.locator('[data-assignment-card="' + id + '"]');
  const openBoy = async () => { await s.goto(SITE + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' }); await expect(card()).toBeVisible({ timeout: 45000 }); };
  const sendPhoto = async (name: string) => {
    const box = card().locator('[data-files-box]');
    await box.locator('[data-files-input]').setInputFiles({ name: name + '.jpg', mimeType: 'image/jpeg', buffer: await photo(s, name) });
    await expect(box.locator('[data-files-pending]')).toHaveCount(1, { timeout: 30000 });
    await box.locator('[data-files-send]').click();
    await expect(card().locator('[data-files-box] .conversation-feedback')).toContainText(/sent to your teacher/i, { timeout: 60000 });
  };
  try {
    await signInAdult(t, teacherAccount!, SITE);
    await t.goto(SITE + '/assignment-center/teacher.html?class=' + classId, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#app')).toBeVisible({ timeout: 45000 });
    id = (await api({ action: 'create', title: 'Workbook pages 12 and 13 · ' + Date.now(), details: 'Send a photo of pages 12 and 13.', studentIds: boys!.boys.map(b => b.id),
      items: [{ type: 'other', note: 'Send a photo of pages 12 and 13' }], autoDone: true, publishNow: true })).id;
    await t.evaluate(async ({ cls, until }) => { await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil/homework').set(until); },
      { cls: classId, until: Date.now() + 60 * 60 * 1000 });

    // ---- first hand-in ----
    await signInStudent(s, { name: boy.name, passcode: boy.passcode, classId }, SITE);
    await openBoy();
    await card().locator('summary').first().click();
    await sendPhoto('Workbook page 12');

    // ---- the teacher sends it back ----
    await openTeacher();
    await expect(tile()).toHaveClass(/k-handed/);
    await tile().click();
    await expect(panel.locator('[data-file-id] img')).toBeVisible({ timeout: 30000 });
    await expect(panel.getByRole('button', { name: 'Send back to ' + boy.name })).toBeInViewport({ ratio: 1 });
    await shot(t, '01-teacher-checks-first-hand-in');
    await panel.getByRole('button', { name: 'Send back to ' + boy.name }).click();
    await panel.getByRole('button', { name: 'Missing pages' }).click();
    await panel.getByLabel('Note for ' + boy.name).fill('Page 13 is not here.');
    expect(await fits(t)).toBe(true);
    await shot(t, '02-teacher-send-back-note');
    await panel.getByRole('button', { name: 'Send back to ' + boy.name + ' with this note' }).click();
    await expect(tile()).toHaveClass(/k-returned/, { timeout: 30000 });
    await expect(t.locator('[data-assignment-id="' + id + '"] .t-returned')).toHaveText('↩ 1');
    await tile().click();
    await expect(panel.locator('.hand-in-note')).toContainText('Missing pages. Page 13 is not here.');
    expect(await fits(t)).toBe(true);
    await shot(t, '03-teacher-orange-sent-back');
    await panel.getByRole('button', { name: 'Close details' }).click();
    await expect(t.locator('#sidePanel .legend')).toContainText('Sent back');
    await shot(t, '04-teacher-legend-and-counts');

    // ---- the boy sees it, adds a photo and hands it in again ----
    await openBoy();
    await expect(card()).toContainText('Sent back by your teacher');
    await expect(card().locator('.fold-note')).toContainText('Missing pages. Page 13 is not here.');
    expect(await fits(s)).toBe(true);
    await shot(s, '05-boy-list-sent-back-with-note');
    await card().locator('summary').first().click();
    await expect(card()).toContainText('Your teacher sent this back');
    await expect(card().locator('[data-files-box] [data-file-remove]')).toHaveCount(0); // what was checked stays
    // Everything he needs is on one screen: the note, the photo button and Hand In Again.
    const oneScreen = async () => { await s.waitForTimeout(1000); expect(await fits(s)).toBe(true); // settled, not mid-opening
      for (const x of [card().locator('.note'), card().locator('.fix-work textarea'), card().getByRole('button', { name: 'Hand In Again' })]) await expect(x).toBeInViewport({ ratio: 1 }); };
    await oneScreen();
    await shot(s, '06-boy-opens-it');
    await sendPhoto('Workbook page 13');
    await card().locator('.fix-work textarea').fill('I added page 13.');
    await oneScreen();
    await shot(s, '07-boy-hands-in-again');
    await card().getByRole('button', { name: 'Hand In Again' }).click();
    await expect(s.locator('.flash')).toContainText('is handed in', { timeout: 30000 });
    await shot(s, '08-boy-handed-in');

    // ---- waiting again, with the history; done ----
    await openTeacher();
    await expect(tile()).toHaveClass(/k-handed/);
    await expect(t.locator('#waitingStrip [data-waiting="' + id + '|' + boy.id + '"]')).toBeVisible();
    await tile().click();
    await expect(panel).toContainText('2nd hand-in. You sent it back before.');
    await expect(panel).toContainText('I added page 13.');
    // Photos load when they come into view, and the photo is below the edge of the panel here: scroll to it, as a teacher does.
    await panel.locator('.home-files.teacher [data-file-id]').first().scrollIntoViewIfNeeded();
    await expect(panel.locator('.home-files.teacher [data-file-id] img').first()).toBeVisible({ timeout: 30000 });
    expect(await fits(t)).toBe(true);
    await shot(t, '09-teacher-second-hand-in');
    await panel.locator('.hand-in summary').click();
    await expect(panel.locator('.hand-in')).toContainText('Missing pages. Page 13 is not here.');
    await panel.locator('.hand-in').scrollIntoViewIfNeeded();
    await expect(panel.locator('.hand-in [data-file-id] img')).toHaveCount(1, { timeout: 30000 });
    await panel.locator('.hand-in').evaluate(e => e.scrollIntoView({ block: 'end' }));
    await shot(t, '10-teacher-first-hand-in-and-note');

    // ---- sent back once more, with only a voice note; the boy plays it and hands it in a third time ----
    await panel.getByRole('button', { name: 'Send back to ' + boy.name }).click();
    await panel.getByRole('button', { name: /Voice note/ }).click();
    await t.waitForTimeout(2000);
    await panel.locator('.send-back-row').getByRole('button', { name: /Stop/ }).click();
    await expect(panel.locator('.send-back audio')).toBeVisible({ timeout: 15000 });
    await shot(t, '13-teacher-voice-note');
    await panel.getByRole('button', { name: 'Send back to ' + boy.name + ' with this note' }).click();
    await expect(tile()).toHaveClass(/k-returned/, { timeout: 30000 });
    await openBoy();
    await expect(card().locator('.fold-note')).toContainText('Open to hear what to fix');
    await card().locator('summary').first().click();
    const listen = card().locator('.note .instruction-play');
    await listen.click();
    await expect(listen).toHaveText(/Stop|Listen again/, { timeout: 30000 }); // it really plays
    await oneScreen();
    await shot(s, '14-boy-voice-note');
    await card().locator('.fix-work textarea').fill('I fixed it again.');
    await card().getByRole('button', { name: 'Hand In Again' }).click();
    await expect(s.locator('.flash')).toContainText('is handed in', { timeout: 30000 });
    await openTeacher();
    await tile().click();
    await expect(panel).toContainText('3rd hand-in');
    await expect(panel.locator('.hand-in')).toHaveCount(2);
    await panel.getByRole('button', { name: 'Mark done for ' + boy.name }).click();
    await expect(tile()).toHaveClass(/k-done/, { timeout: 30000 });
    await tile().click();
    await expect(panel.locator('.hand-in')).toHaveCount(2);
    await shot(t, '11-teacher-done-history-kept');
    await s.goto(SITE + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' });
    await s.getByRole('tab', { name: /Finished/ }).click({ timeout: 45000 });
    await expect(card()).toContainText('Finished!');
    await shot(s, '12-boy-finished');

    expect(tw.productionRequests).toEqual([]); expect(sw.productionRequests).toEqual([]);
    expect(tw.pageErrors).toEqual([]); expect(sw.pageErrors).toEqual([]);
  } finally {
    if (id) await api({ action: 'deletePermanently', assignmentId: id, confirm: true }).catch(() => undefined);
    // Homework stays open: another spec may be running in this same temporary class, which is deleted after the run.
    await tCtx.close(); await sCtx.close();
  }
});
