import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, watchPage, signInStudent, signInAdult, FORBIDDEN_HOSTS } from './staging-common';

// #347 (29 Dec 2026 classroom report): after the teacher's whole-assignment Mark done, the single Workbook part still said
// "Not done yet" with its own Mark done. On the REAL staging homework server (no mocks), with the run's own fictional class:
//  - one-part workbook homework, pages 1-7; boy 1 sends 5 pages. Before Mark done there is one Mark done only. After it: one
//    clear Done, no Parts area, the 5 sent and 2 missing pages still shown, nothing ticked for him; his page says Done.
//    Undo Mark done brings back exactly where he was (5 of 7, part not done).
//  - two-part homework; boy 2 did one part. After Mark done both parts stay, without buttons, showing what he really did.
//    Undo brings each part's own button back.
// Both homeworks are deleted permanently at the end, also when the test fails.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="homework-accepted-parts.spec.ts" -f students=5
const SITE = String(process.env.FTT_HWACCEPT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_HWACCEPT_PREVIEW must be a fun-torah-tools-staging address.');
// The homework page and server only work on the main staging address, so the test runs there and serves this branch's
// files from its own preview (latest main + this branch), as homework-posuk-autotick.spec.ts does.
const HW_SITE = 'https://fun-torah-tools-staging.web.app';
const BOYS_FILE = process.env.FTT_HWACCEPT_BOYS || '';
const SHOTS = process.env.FTT_HWACCEPT_SHOTS || path.join('staging-results', 'hwaccept-shots');
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF' && /^teacher\.alef@/.test(a.email));
const boys: { classId: string; boys: { id: string; name: string; passcode: string }[] } | null =
  BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')) : null;
const BOOK = 'B3 Chayei Sarah Workbook 1';

test.skip(!SITE || !teacherAccount || !boys || boys.boys.length < 2, 'NOT VERIFIED: needs FTT_HWACCEPT_PREVIEW, fresh boys (students=5) and the fictional teacher');
test.setTimeout(540000);

const LIVE_SERVERS = FORBIDDEN_HOSTS.filter(h => /firebaseio|cloudfunctions|firebaseapp|firebasestorage/.test(h));
const namesLiveServer = (text: string) => { const t = text.toLowerCase(); return LIVE_SERVERS.some(h => t.includes(h)); };
async function serveBranch(page: Page) {
  await page.route(u => u.origin === HW_SITE, async r => {
    if (r.request().method() !== 'GET') return r.continue();
    const u = new URL(r.request().url());
    const resp = await r.fetch({ url: SITE + u.pathname + u.search }).catch(() => null);
    if (!resp || !resp.ok()) return r.continue();
    const type = resp.headers()['content-type'] || '';
    const body = await resp.body();
    if (!u.pathname.startsWith('/staging/') && /text|javascript|json/.test(type) && namesLiveServer(body.toString('utf8'))) throw new Error(u.pathname + ' on the branch preview still names a live server; refusing to serve it.');
    return r.fulfill({ status: 200, headers: { 'content-type': type, 'cache-control': 'no-store' }, body });
  });
}
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
async function photo(page: Page, label: string) {
  const b64 = await page.evaluate(l => { const c = document.createElement('canvas'); c.width = 600; c.height = 800; const x = c.getContext('2d')!;
    x.fillStyle = '#fff'; x.fillRect(0, 0, 600, 800); x.fillStyle = '#1a2744'; x.font = 'bold 60px sans-serif'; x.fillText(l, 40, 110);
    x.font = '28px sans-serif'; for (let i = 0; i < 10; i++) x.fillText('Line ' + (i + 1) + ': fictional answer', 40, 200 + i * 55);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1]; }, label);
  return { name: label.replace(/\s/g, '-') + '.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') };
}

test('accepted homework: one clear Done, no redundant part Mark done, real pages kept, Undo restores', async ({ browser }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const classId = boys!.classId, boy1 = boys!.boys[0], boy2 = boys!.boys[1];
  const tCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), sCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const t = await tCtx.newPage(), s = await sCtx.newPage();
  const tw = await watchPage(t), sw = await watchPage(s);
  await serveBranch(t); await serveBranch(s);
  const ids: string[] = [];
  const api = (body: any) => t.evaluate(async b => (window as any).HomeworkCommon.call(b, await (window as any).firebase.auth().currentUser.getIdToken()), { classId, ...body });
  const openTeacher = async () => {
    for (let tries = 0; tries < 3; tries++) {
      await t.goto(HW_SITE + '/assignment-center/teacher.html?class=' + classId, { waitUntil: 'domcontentloaded' });
      if (await t.locator('#app').waitFor({ state: 'visible', timeout: 30000 }).then(() => true, () => false)) break;
    }
    await expect(t.locator('#app')).toBeVisible({ timeout: 15000 }); await expect(t.locator('#homeClass')).not.toBeEmpty({ timeout: 30000 }); };
  const tile = (aid: string, sid: string) => t.locator('[data-assignment-id="' + aid + '"] .track-tile[data-boy="' + sid + '"]'), panel = t.locator('#boyPanel');
  const openPanel = async (aid: string, sid: string) => { await openTeacher(); await t.locator('#openAssignments').click(); await tile(aid, sid).click(); await expect(panel).toBeVisible({ timeout: 30000 }); };
  const partButtons = () => panel.locator('.track-item button');
  const record = async (aid: string, sid: string) => (await api({ action: 'teacherList' })).assignments.find((a: any) => a.id === aid).students[sid];
  const create = async (title: string, items: any[]) => {
    const made = await api({ action: 'create', type: items[0].type, title, details: '', items });
    const aid = made.id; ids.push(aid);
    await api({ action: 'publish', assignmentId: aid });
    return aid;
  };
  try {
    await signInAdult(t, teacherAccount!, HW_SITE);
    await t.getByText('Teacher Home').first().waitFor({ timeout: 30000 }).catch(() => undefined);
    await openTeacher();
    const one = await create('Fictional one-part workbook', [{ type: 'workbook', details: { workbook: BOOK, pages: [1, 2, 3, 4, 5, 6, 7] } }]);
    const two = await create('Fictional two-part homework', [{ type: 'workbook', details: { workbook: BOOK, pages: [8, 9] } }, { type: 'other', details: { text: 'Read the story' } }]);
    await t.evaluate(async ({ cls, until }) => { await (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/openUntil/homework').set(until); },
      { cls: classId, until: Date.now() + 60 * 60 * 1000 });

    // ---- boy 1 sends 5 of the 7 pages ----
    await signInStudent(s, { name: boy1.name, passcode: boy1.passcode, classId }, HW_SITE);
    const card = (aid: string) => s.locator('[data-assignment-card="' + aid + '"]');
    const openBoy = async (aid: string, finished = false) => { await s.goto(HW_SITE + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' });
      if (finished) await s.locator('#tab-finished').click({ timeout: 45000 }); // done homework sits under Finished
      await expect(card(aid)).toBeVisible({ timeout: 45000 }); const d = card(aid); if ((await d.getAttribute('open')) === null) await d.locator('summary').first().click(); };
    await openBoy(one);
    const box = card(one).locator('[data-workbook-box]');
    await expect(box.locator('[data-page]')).toHaveCount(7);
    await box.locator('[data-page="1"] [data-page-input]').setInputFiles(await Promise.all([1, 2, 3, 4, 5].map(n => photo(s, 'Page ' + n))));
    await expect(box.locator('.is-ready')).toHaveCount(5, { timeout: 30000 });
    await box.getByRole('button', { name: 'Send 5 pages to my teacher' }).click();
    await expect(box).toContainText('5 of 7 pages sent', { timeout: 60000 });
    await shot(s, '01-boy-sent-5-of-7');

    // ---- teacher, before Mark done: only the whole-assignment Mark done ----
    await openPanel(one, boy1.id);
    const view = panel.locator('[data-workbook-view]');
    await expect(view.locator('.is-sent img')).toHaveCount(5, { timeout: 30000 });
    await expect(view.locator('.is-missing')).toHaveCount(2);
    await expect(panel.getByRole('button', { name: /^Mark done for/ })).toHaveCount(1);
    await expect(partButtons()).toHaveCount(0);
    await expect(panel.locator('.track-item')).toContainText('Not done yet');
    await shot(t, '02-teacher-before-mark-done-one-button');

    // ---- Mark done: one clear Done, real pages kept, nothing ticked ----
    await panel.getByRole('button', { name: /^Mark done for/ }).click();
    await expect(tile(one, boy1.id)).toHaveClass(/k-done/, { timeout: 30000 });
    await tile(one, boy1.id).click();
    await expect(panel.getByRole('button', { name: 'Undo Mark done' })).toBeVisible({ timeout: 30000 });
    await expect(panel).toContainText('You marked this done');
    await expect(panel).not.toContainText('Not done yet');
    await expect(panel.locator('h3', { hasText: 'Parts' })).toHaveCount(0);
    await expect(partButtons()).toHaveCount(0);
    await expect(view.locator('.is-sent img')).toHaveCount(5, { timeout: 30000 });
    await expect(view.locator('.is-missing')).toHaveCount(2);
    await shot(t, '03-teacher-after-mark-done-one-clear-status');
    let rec = await record(one, boy1.id);
    expect(rec.status).toBe('approved');
    expect(Object.keys(rec.itemsDone || {})).toEqual([]);

    // ---- the boy sees Done ----
    await openBoy(one, true);
    await expect(card(one).locator('.hwi-count')).toHaveText('✅ Done — your teacher accepted the whole assignment.', { timeout: 30000 });
    await expect(card(one)).not.toContainText('Done: 0 of 1');
    await shot(s, '04-boy-sees-done');

    // ---- Undo Mark done: back to where he was ----
    await openPanel(one, boy1.id);
    await panel.getByRole('button', { name: 'Undo Mark done' }).click();
    await expect(panel.getByRole('button', { name: /^Mark done for/ })).toBeVisible({ timeout: 30000 });
    await expect(panel.locator('.track-item')).toContainText('Not done yet');
    await expect(partButtons()).toHaveCount(0);
    await expect(view.locator('.is-sent img')).toHaveCount(5, { timeout: 30000 });
    await expect(view.locator('.is-missing')).toHaveCount(2);
    await expect(tile(one, boy1.id)).not.toHaveClass(/k-done/);
    await shot(t, '05-teacher-after-undo-real-status');
    rec = await record(one, boy1.id);
    expect(rec.status).not.toBe('approved');
    expect(Object.keys(rec.itemsDone || {})).toEqual([]);

    // ---- two-part homework: boy 2 did one part ----
    const def = (await api({ action: 'teacherList' })).assignments.find((a: any) => a.id === two);
    const otherId = def.items.find((i: any) => i.type === 'other').id;
    await openPanel(two, boy2.id);
    await expect(partButtons()).toHaveCount(2);
    // The teacher ticks the second part on its own (its own Mark done button, the last of the two).
    await partButtons().nth(1).click();
    await expect(panel.locator('.track-item.done')).toHaveCount(1, { timeout: 30000 });
    await panel.getByRole('button', { name: /^Mark done for/ }).click();
    await expect(tile(two, boy2.id)).toHaveClass(/k-done/, { timeout: 30000 });
    await tile(two, boy2.id).click();
    await expect(panel.locator('h3', { hasText: 'Parts' })).toHaveCount(1, { timeout: 30000 });
    await expect(panel.locator('.track-item')).toHaveCount(2);
    await expect(partButtons()).toHaveCount(0);
    await expect(panel.locator('.track-item').nth(1)).toContainText('Done');
    await expect(panel.locator('.track-item').nth(0)).toContainText('covered by the whole assignment');
    await expect(panel).not.toContainText('Not done yet');
    await shot(t, '06-teacher-two-parts-accepted');
    rec = await record(two, boy2.id);
    expect(Object.keys(rec.itemsDone || {})).toEqual([otherId]);
    await panel.getByRole('button', { name: 'Undo Mark done' }).click();
    await expect(partButtons()).toHaveCount(2, { timeout: 30000 });
    await expect(panel.locator('.track-item').nth(0)).toContainText('Not done yet');
    await shot(t, '07-teacher-two-parts-after-undo');
    expect(tw.productionRequests).toEqual([]); expect(sw.productionRequests).toEqual([]);
  } finally {
    for (const aid of ids) await api({ action: 'deletePermanently', assignmentId: aid, confirm: true }).catch(() => {});
    await tCtx.close(); await sCtx.close();
  }
});
