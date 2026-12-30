import { test, expect, type Browser, type Frame, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { credentials, teacher, teacherPage, openPosuk, wholePosuk, shooter, LAUNCH, VIEW } from './posuk-smaller-common';
import { readClassRecord, signInAdult } from './staging-common';
import { branchBuild } from './branch-build';

// The principal pages with the real staging rules and functions (issue 347): (1) a class he does not supervise is refused, its boy and his
// recording too; (2) after a change of class nothing of the class before is left; (3) he can play a made-up recording of his own class;
// (4) the teacher page and the admin questions are as before. Two made-up boys are added the way a teacher does it: one in a class of this
// principal, one in a class that is not his. Staging only. Everything it adds is taken away at the end, also when it fails.
const SITE = (process.env.FTT_PSWITCH_SITE || '').replace(/\/$/, '');
const CLASS = process.env.FTT_PSWITCH_CLASS || '', CLASS2 = process.env.FTT_PSWITCH_CLASS2 || '';
const TOKEN = String(process.env.ACCESS_TOKEN || '');
const shot = shooter(process.env.FTT_PSWITCH_SHOTS || '');
const principal = credentials?.adultAccounts.find(a => a.role === 'principal'), other = credentials?.adultAccounts.find(a => /^teacher\.beis@/.test(a.email));
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com', FN = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/', WS = 'b3Games/workspaces/b3-2026';
test.skip(!SITE || !/^TEST-[A-Z0-9-]+$/.test(CLASS) || !CLASS2 || !principal || !other || !TOKEN, 'NOT VERIFIED: the run\'s own classes, the fictional credentials and a staging token are required');
test.use({ launchOptions: LAUNCH });
test.setTimeout(10 * 60 * 1000);

const rest = (p: string, method = 'GET', body?: unknown) => fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(TOKEN)}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const read = async (p: string) => { const r = await rest(p); if (!r.ok) throw new Error('staging read failed ' + r.status); return r.json(); };
const patch = async (v: Record<string, unknown>) => { const r = await rest('', 'PATCH', v); if (!r.ok) throw new Error('staging write failed ' + r.status); };
const classTool = (...args: string[]) => execFileSync(process.execPath, ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8', env: { ...process.env, ACCESS_TOKEN: TOKEN, FTT_STAGING_ID_TOKEN: '' } }).trim();
const uidOf = (page: Page) => page.evaluate(() => (window as any).firebase.auth().currentUser.uid as string);
const call = (page: Page, fn: string, body: unknown) => page.evaluate(async ({ url, body }) => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); return { status: r.status, studentId: j.studentId as string | undefined, link: !!j.url };
}, { url: FN + fn, body });
const mayRead = (page: Page, p: string) => page.evaluate(async p => { try { await (window as any).firebase.database().ref(p).once('value'); return 'read'; } catch { return 'refused'; } }, p);
// Everything the page and the pages inside it show.
const seen = async (page: Page) => (await Promise.all(page.frames().map((f: Frame) => f.locator('body').innerText().catch(() => '')))).join('\n');

type Boy = { id: string; name: string; passcode: string };
const boys: Boy[] = []; let notHis = '', undo: Record<string, unknown> | null = null;
test.afterAll(async () => {
  if (undo) await patch(undo);
  if (notHis) classTool('delete', notHis);
  for (const { id } of boys) {
    if (!/^student_[0-9a-f]{32}$/.test(id)) continue;   // only the boys this run added
    for (const p of [`b3Games/students/${id}`, `b3Private/passcodes/${id}`, `${WS}/classes/${CLASS}/members/${id}`, `${WS}/students/${id}`,
      ...['submissions', 'attempts', 'reviews', 'excusals', 'allowedStudents'].map(k => `posukPractice/${k}/${id}`)]) await rest(p, 'DELETE');
  }
});
async function addBoy(page: Page, cls: string, label: string): Promise<Boy> {
  const name = label + ' ' + Math.random().toString(36).slice(2, 7), passcode = 'p' + Math.random().toString(36).slice(2, 10);
  const made = await call(page, 'funTorahManageStudents', { action: 'create', classId: cls, name, passcode }), members = await read(`${WS}/classes/${cls}/members`) || {};
  const id = made.studentId || Object.keys(members).find(k => members[k].name === name) || '';
  expect(id, 'the boy was added: ' + made.status).toMatch(/^student_[0-9a-f]{32}$/);
  const boy = { id, name, passcode }; boys.push(boy); return boy;
}
async function sendOne(browser: Browser, boy: Boy): Promise<string> {
  const ctx = await browser.newContext({ viewport: VIEW, permissions: ['microphone'] }), page = await ctx.newPage();
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#studentNameInput').fill(boy.name); await page.locator('#classPinInput').fill(boy.passcode); await page.locator('#studentSignInBtn').click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await openPosuk(page, SITE, 23, 3); await wholePosuk(page);
  await page.locator('#combinedRecordBtn').click(); await expect(page.locator('#combinedRecordBtn')).toHaveText('⏹️', { timeout: 15000 });
  await page.waitForTimeout(3500); await page.locator('#combinedRecordBtn').click();
  await expect(page.locator('#combinedStatus')).toContainText(/Recorded and saved/, { timeout: 40000 });
  page.once('dialog', d => d.accept()); await page.locator('#combinedSubmitBtn').click();
  await expect(page.locator('#combinedStateBox')).toContainText(/sent this to your teacher/i, { timeout: 60000 }); await ctx.close();
  const saved = Object.values(await read(`posukPractice/submissions/${boy.id}`) as Record<string, any>); expect(saved).toHaveLength(1);
  return String(saved[0].audioStoragePath);
}
// The same as teacherPage() does for Test Teacher Alef: Bereishis 23 is open to practice and to send, in this temporary class only.
async function openPesukim(page: Page, cls: string) {
  expect(await page.evaluate(async cls => {
    try { const w = window as any; await w.B3SiteSettings.manageClassAccessAction(cls, 'submissionOpenChange', { op: 'open', rule: 'p:ChayeiSarah_23' });
      await w.firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + cls + '/posukPracticeLimit').set({ startSefer: 'Bereishis', startPerek: 23, startPosuk: 1, endSefer: 'Bereishis', endPerek: 23, endPosuk: 20 }); return true;
    } catch (e) { return String(e); } }, cls)).toBe(true);
}
const playing = (page: Page, root: string) => page.waitForFunction(q => [...document.querySelectorAll(q + ' audio')].some(a => !(a as HTMLAudioElement).paused && (a as HTMLAudioElement).currentTime > 0.2), root, { timeout: 30000 }).then(() => true, () => false);

test('principal: his classes only, nothing left after a switch, a recording plays, teacher and admin actions as before', async ({ browser: plain }) => {
  const browser = await branchBuild(plain, SITE), errors: string[] = [];
  // ---- made-up boys and recordings
  const tp = await teacherPage(browser, SITE, CLASS); tp.on('pageerror', e => errors.push('teacher: ' + e));
  const op = await (await browser.newContext({ viewport: VIEW })).newPage(); await signInAdult(op, other!, SITE);
  notHis = classTool('create', '--name', CLASS.slice(5) + '-NOT', '--teacher', await uidOf(op)).split(/\s+/).pop()!;
  await op.goto(`${SITE}/record_pesukim/teacher.html?class=${notHis}`, { waitUntil: 'domcontentloaded' }); await expect(op.locator('#gradeTabBtn')).toBeVisible({ timeout: 60000 }); await openPesukim(op, notHis);
  const mine = await addBoy(tp, CLASS, 'Test Switch Boy'), hidden = await addBoy(op, notHis, 'Test Hidden Boy');
  const minePath = await sendOne(browser, mine), hiddenPath = await sendOne(browser, hidden);
  expect((await call(op, 'privateMediaUrl', { path: hiddenPath })).status, 'the hidden recording really is there').toBe(200);

  // ---- the principal gets this run's two classes, not the third
  const pp = await (await browser.newContext({ viewport: VIEW, timezoneId: 'America/New_York' })).newPage(); pp.on('pageerror', e => errors.push('principal: ' + e));
  await signInAdult(pp, principal!, SITE); const uid = await uidOf(pp), P = `${WS}/teachers/${uid}`, index = `${WS}/teacherStudentIndex/${uid}`;
  const roster = Object.keys({ ...await read(`${WS}/classes/${CLASS}/members`), ...await read(`${WS}/classes/${CLASS2}/members`) });
  const add: Record<string, unknown> = { [`${P}/classIds/${CLASS}`]: true, [`${P}/classIds/${CLASS2}`]: true, [`${P}/supervisedTeachers/spec_switch_${CLASS.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`]: { name: 'Spec Switch Teacher', classIds: { [CLASS]: true, [CLASS2]: true } } };
  const before = await read(index) || {};
  for (const id of roster) if (before[id] !== true) add[`${index}/${id}`] = true;   // what the server does for a class of his; already there = not touched
  undo = Object.fromEntries(Object.keys(add).map(k => [k, null])); await patch(add);

  // ---- 1. his classes only
  const name1 = String((await read(`${WS}/classes/${CLASS}/name`))), name2 = String((await read(`${WS}/classes/${CLASS2}/name`))), nameNot = String((await read(`${WS}/classes/${notHis}/name`)));
  await pp.goto(`${SITE}/teacher-home.html`, { waitUntil: 'domcontentloaded' });
  await expect(pp.locator('.pf h1')).toHaveText('Principal Home', { timeout: 60000 });
  await expect(pp.locator(`[data-class="${CLASS}"]`)).toBeVisible({ timeout: 60000 }); await expect(pp.locator(`[data-class="${CLASS2}"]`)).toBeAttached();
  await expect(pp.locator(`[data-class="${notHis}"]`)).toHaveCount(0); expect(await seen(pp)).not.toContain(nameNot);
  await pp.fill('#pfBoyQ', 'Test Hidden'); await expect(pp.locator('#pfBoys')).toContainText('No boy in your classes', { timeout: 30000 });
  await pp.fill('#pfBoyQ', mine.name); await expect(pp.locator('#pfBoys .pf-boy')).toHaveCount(1); await shot(pp, 'pswitch-1-home-finds-only-his-boys');
  await pp.locator('[data-quick=homework]').click(); await expect(pp.locator('#pfLead')).toHaveText('Homework: choose a class or find a student'); await shot(pp, 'pswitch-2-report-shortcut');
  await pp.goto(`${SITE}/teacher-home.html?pc=${notHis}`, { waitUntil: 'domcontentloaded' }); await expect(pp.locator('[role=alert]')).toContainText('not one of your classes', { timeout: 60000 }); await shot(pp, 'pswitch-3-other-class-refused');
  // the server itself, not only the page
  expect(await readClassRecord(pp, CLASS)).toMatchObject({ allowed: true, exists: true }); expect(await readClassRecord(pp, notHis)).toMatchObject({ allowed: false });
  expect(await mayRead(pp, `posukPractice/submissions/${mine.id}`)).toBe('read');
  for (const p of [`posukPractice/submissions/${hidden.id}`, `posukPractice/attempts/${hidden.id}`, `${WS}/classes`]) expect(await mayRead(pp, p), p).toBe('refused');
  expect(await call(pp, 'privateMediaUrl', { path: hiddenPath }), 'a recording of the other class').toMatchObject({ status: 403, link: false });
  await pp.goto(`${SITE}/record_pesukim/teacher.html?class=${notHis}`, { waitUntil: 'domcontentloaded' }); await pp.waitForTimeout(6000);
  await expect(pp.locator('#dashboard')).toBeHidden(); expect(await seen(pp)).not.toContain(hidden.name);

  // ---- 3. his recording plays (Principal Home, "His recordings")
  await pp.goto(`${SITE}/record_pesukim/teacher.html?class=${CLASS}&student=${mine.id}`, { waitUntil: 'domcontentloaded' });
  await expect(pp.locator('.pp-top h1')).toHaveText('Posuk Practice — Principal', { timeout: 60000 }); await expect(pp.locator('#ppWhere')).toContainText(name1);
  await expect(pp.locator('#gradeBoyName')).toHaveText(`${mine.name} · ${name1}`, { timeout: 60000 }); const row = pp.locator('#gradeBoyList .gb-row').filter({ hasText: /Posuk 3(?!\d)/ }); await expect(row).toHaveCount(1); await row.click();
  await pp.locator('#gradeBoyOne .grade-card .gm-play').click(); expect(await playing(pp, '#gradeBoyOne'), 'the recording plays for the principal').toBe(true); await shot(pp, 'pswitch-4-recording-plays');
  await expect(pp.locator('#gradeBoyStart')).toContainText('Start marking (1)');   // the same action as before
  // ---- 4. the admin questions: Cancel changes nothing
  await pp.locator('#overviewTabBtn').click(); await pp.locator('#crTbody tr', { hasText: mine.name }).first().click(); await pp.locator('#crViewProgress').click();
  await expect(pp.locator('.student-head h2')).toContainText(mine.name, { timeout: 60000 }); await expect(pp.locator('#removeStudentBtn')).toBeHidden(); await pp.locator('.admin-more summary').click();
  const asked: string[] = []; pp.on('dialog', d => { asked.push(d.message()); return d.dismiss(); });
  await pp.locator('#resetStudentBtn').click(); await pp.locator('#removeStudentBtn').click(); await pp.waitForTimeout(1500); await shot(pp, 'pswitch-5-admin-apart');
  expect(asked).toEqual([expect.stringContaining(`Reset all progress for ${mine.name}?`), expect.stringContaining(`Remove ${mine.name} completely?`)]);
  expect(Object.keys(await read(`posukPractice/submissions/${mine.id}`))).toHaveLength(1); expect(await read(`${WS}/classes/${CLASS}/members/${mine.id}`)).toBeTruthy();

  // ---- 2. the next class: nothing of him is left
  const pick = async (id: string) => { await pp.locator('#fttTeacherClassBtn').click(); await expect(pp.locator(`#fttTeacherClassMenu [data-pick-class="${notHis}"]`)).toHaveCount(0); await pp.locator(`#fttTeacherClassMenu [data-pick-class="${id}"]`).click(); await pp.waitForURL(new RegExp('class=' + id + '(&|$)'), { timeout: 60000 }); };
  await pick(CLASS2); await expect(pp.locator('#ppWhere')).toContainText(name2, { timeout: 60000 }); await expect(pp.locator('#crTbody tr').first()).toBeVisible({ timeout: 60000 });
  await expect(pp.locator('#studentTabBtn')).toBeHidden(); expect(pp.url()).not.toContain(mine.id);
  for (const tab of ['overviewTabBtn', 'whoTabBtn', 'gradeTabBtn', 'rosterTabBtn']) { await pp.locator('#' + tab).click(); await expect(pp.locator('#mainContent .loading')).toHaveCount(0, { timeout: 60000 }); await pp.waitForTimeout(1500); expect(await seen(pp), tab + ' in the next class').not.toContain(mine.name); }
  await shot(pp, 'pswitch-6-next-class');
  await pp.goto(`${SITE}/class-reports/index.html?class=${CLASS}&tool=posuk&boy=all`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => seen(pp), { timeout: 90000 }).toContain(mine.name); await pp.evaluate(() => { (window as any).__same = true; });
  await pick(CLASS2); await expect(pp.locator('#now')).toContainText('Posuk Practice', { timeout: 60000 }); await expect.poll(() => seen(pp), { timeout: 90000 }).not.toContain(mine.name); await pp.waitForTimeout(6000);
  expect(await seen(pp), 'still nothing of the class before').not.toContain(mine.name); expect(await pp.evaluate(() => (window as any).__same), 'without loading the page again').toBe(true); await shot(pp, 'pswitch-7-class-reports-next-class');

  // ---- 4. his teacher: the same page and the same actions, a grade is saved
  await tp.goto(`${SITE}/record_pesukim/teacher.html?class=${CLASS}&student=${mine.id}`, { waitUntil: 'domcontentloaded' });
  await expect(tp.locator('.student-head h2')).toHaveText(mine.name, { timeout: 60000 }); await expect(tp.locator('.pp-top h1')).toHaveText('Posuk Practice — Teacher');
  await expect(tp.locator('#ppWhere')).toBeHidden(); await expect(tp.locator('.pp-boy-scroll')).toHaveCount(0); await expect(tp.locator('#mainContent > details.admin-more').locator('#resetStudentBtn, #removeStudentBtn')).toHaveCount(2);   // a boy with a recording: in the box under his report, as before
  await shot(tp, 'pswitch-8-teacher-as-before');
  await tp.locator('#gradeTabBtn').click(); await tp.locator(`#whoRecordedStrip [data-wr-sid="${mine.id}"]`).click({ timeout: 60000 }); await expect(tp.locator('#gradeBoyName')).toHaveText(mine.name, { timeout: 60000 });
  await tp.locator('#gradeBoyList .gb-row').first().click(); const card = tp.locator('#gradeBoyOne .grade-card'); await card.locator('.gm-play').click(); expect(await playing(tp, '#gradeBoyOne'), 'plays for his teacher').toBe(true);
  await card.locator('[data-pts="7"]').click(); await expect(card.locator('[data-field="msg"]')).toContainText(/Saved 7\/10/, { timeout: 30000 });
  expect((await call(tp, 'privateMediaUrl', { path: minePath })).status).toBe(200);
  expect(errors, 'page errors').toEqual([]);
});
