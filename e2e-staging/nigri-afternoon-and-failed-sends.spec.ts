import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Marks to Nigri from the afternoon classes, Lamdan drafts that follow the ratings, and the list of sends that did not go through.
// Runs on a staging PREVIEW with the fictional teacher and the fictional owner. The staging package has no roster and no sync service, so the
// page gets a FICTIONAL roster and class ("B3 ET · Afternoon" with made-up boys), and the sync service is an in-browser stand-in that refuses,
// half-saves or accepts on demand. NOTHING can reach Nigri: the staging address of the service is staging-disabled.invalid.
// The failed-send records are real writes to the staging database under the real rules; the owner removes them at the end.
const SITE = String(process.env.FTT_NIGRIPM_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_NIGRIPM_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_NIGRIPM_SHOTS || path.join('staging-results', 'nigri-afternoon');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !teacherAccount || !ownerAccount, 'NOT VERIFIED: needs FTT_NIGRIPM_PREVIEW and the fictional staging credentials');
test.describe.configure({ mode: 'serial' });
test.setTimeout(4 * 60 * 1000);
const STARTED = Date.now() - 1000;
const MARK = 'Parshas Test ' + Date.now().toString(36);
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

const BOYS = [['s1', 'Ploni Testone', 'Testone Ploni'], ['s2', 'Almoni Testtwo', 'Testtwo Almoni'], ['s3', 'Moshe Testthree', 'Testthree Moshe']];
const PM = [['b3_et_afternoon', 'B3 ET'], ['b3_wt_afternoon', 'B3 WT']];
const rosterFile = 'window.WEEKLY_NIGRI_ROSTER = ' + JSON.stringify({
  rosters: { et: ['s1'], wt: ['s2'], b3_et_afternoon: ['s1', 's2', 's3'], b3_wt_afternoon: ['s1', 's2'] }, names: Object.fromEntries(BOYS.map(b => [b[0], b[2]])),
  attendanceReady: ['s1', 's2'],   // s3 is in the afternoon only and has no confirmed Nigri number: Attendance marks him and never sends him
  classSections: { et: 'B3 ET', wt: 'B3 WT', b3_et_afternoon: 'B3 ET', b3_wt_afternoon: 'B3 WT' },
  classTitles: { et: 'B3 ET', wt: 'B3 WT', b3_et_afternoon: 'B3 ET Afternoon', b3_wt_afternoon: 'B3 WT Afternoon' }, splitClasses: {}
}) + ';';
const ratings: Record<string, any> = {};                       // the Student Rewards ratings the stand-in answers with; the test adds to them
type Answer = { status: number; data: any };
let answer: Answer | (() => Answer) = { status: 200, data: {} };
const sent: any[] = [];
const rewardsRoot = () => ({
  classes: Object.fromEntries(PM.map(([id, s]) => ['b3_' + id, { id: 'b3_' + id, name: s + ' · Afternoon', b3ClassId: id, active: true }])),
  students: Object.fromEntries(BOYS.map(b => [b[0], { id: b[0], name: b[1], active: true }])),
  enrollments: { b3_b3_et_afternoon: { s1: true, s2: true, s3: true }, b3_b3_wt_afternoon: { s1: true, s2: true } },
  categories: { c1: { id: 'c1', name: 'Learning', active: true, sortOrder: 1 }, c2: { id: 'c2', name: 'Participation', active: true, sortOrder: 2 } },
  dailyRatings: ratings
});
const nyDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
const rate = (sid: string, rating: string) => { const day = (ratings[sid] ||= {}); (day['b3_b3_et_afternoon'] ||= {})[RATED] = { learning: { category: 'Learning', rating }, participation: { category: 'Participation', rating } }; };
// A day of the week on screen (its Sunday), so the test is the same on every weekday.
const RATED = (() => { const t = new Date(nyDay() + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - t.getUTCDay()); return t.toISOString().slice(0, 10); })();

const contexts: BrowserContext[] = [];
async function newPage(browser: Browser, schoolOn = false) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  await ctx.route('**/weekly-nigri-roster.js*', r => r.fulfill({ contentType: 'application/javascript', body: rosterFile }));
  await ctx.route('**/studentRewardsTeacher', async r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    const action = (r.request().postDataJSON() || {}).action;
    return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(action === 'load' ? { root: rewardsRoot() } : { matches: {}, ok: true }) });
  });
  await ctx.route(/staging-disabled\.invalid/, async r => {
    const req = r.request(), p = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (/^\/(sync-marks|sync-points)$/.test(p)) { sent.push({ path: p, body: req.postDataJSON() }); const a = typeof answer === 'function' ? answer() : answer; return r.fulfill({ status: a.status, headers: cors, contentType: 'application/json', body: JSON.stringify(a.data) }); }
    return r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ saved: true, ok: true, hint: 'te…' }) });
  });
  // Sending is switched off on staging; it is on here only because the service above is a stand-in.
  await ctx.addInitScript(() => {
    const on = { storage: false, posukScoring: false, nigriSync: true };
    Object.defineProperty(window, 'B3_STAGING_FEATURES', { configurable: true, get: () => on, set: () => {} });
  });
  // The fictional school has "Syncs to Nigri" off; for the teacher's page only, his school check answers "on". The owner's check is the real one.
  if (schoolOn) await ctx.addInitScript(() => {
    let scope: any;
    Object.defineProperty(window, 'B3SchoolScope', { configurable: true, get: () => scope, set: v => { scope = { ...v, checkNigri: async () => ({ allowed: true, reason: 'ok', schoolId: 'test', schoolName: 'Test School' }) }; } });
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', d => { console.log('DIALOG:', d.message().slice(0, 200)); d.accept().catch(() => undefined); });
  page.on('pageerror', e => console.log('PAGE-JS-ERROR', String(e).slice(0, 300)));
  return page;
}
let teacher: Page, teacherUid = '';
const mark = (name: string) => teacher.locator('#rows tr', { hasText: name }).locator('input[data-f="mark"]');
const openLamdan = async (cls: string) => {
  await teacher.goto(SITE + '/sync-to-nigri/chossid-lamdan.html', { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#classSel option')).toHaveCount(2, { timeout: 60000 });
  await teacher.locator('#classSel').selectOption('b3_' + cls);
  await expect(teacher.locator('#rows input[data-f="mark"]').first()).toBeVisible({ timeout: 30000 });
};

test.beforeAll(async ({ browser }) => {
  teacher = await newPage(browser, true);
  await signInAdult(teacher, teacherAccount!, SITE);
  teacherUid = await teacher.evaluate(() => (window as any).firebase.auth().currentUser.uid);
});
test.afterAll(async ({ browser }) => {
  // Remove only what this run wrote (the owner's cleanup goes through a staging admin token when there is one; records are test-only either way).
  const token = process.env.ACCESS_TOKEN;
  if (token && teacherUid) {
    const base = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com/b3Quiz/nigriFailedSends/' + teacherUid;
    const all: any = await fetch(base + '.json', { headers: { Authorization: 'Bearer ' + token } }).then(r => r.json()).catch(() => null);
    for (const [k, v] of Object.entries(all || {}) as any) if (v.at >= STARTED) await fetch(base + '/' + k + '.json', { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } });
  }
  for (const c of contexts) await c.close().catch(() => undefined);
});

test('Lamdan: a draft made early in the week follows new ratings and keeps the teacher\'s own marks', async () => {
  await openLamdan('b3_et_afternoon');
  await expect(teacher.locator('#draftTitle')).toContainText('B3 ET Afternoon');
  for (const b of BOYS) await expect(mark(b[2])).toHaveValue('95');
  await shot(teacher, '01-lamdan-afternoon-draft-made-early-everyone-95');
  await mark(BOYS[1][2]).fill('91');
  await expect(teacher.locator('#saveState')).not.toHaveText('Saving…', { timeout: 15000 });
  rate('s1', 'Excellent'); rate('s2', 'Excellent'); rate('s3', 'Fair');
  await openLamdan('b3_et_afternoon');
  await expect(mark(BOYS[0][2])).toHaveValue('100'); await expect(mark(BOYS[2][2])).toHaveValue('86');
  await expect(mark(BOYS[1][2])).toHaveValue('91');
  await expect(teacher.locator('#freshNote')).toContainText('Updated from new ratings');
  await shot(teacher, '02-lamdan-draft-updated-from-new-ratings-own-mark-91-kept');
});

test('Lamdan: new ratings while the page is open are shown before anything is sent; then it goes to Nigri\'s B3 ET; a refusal is kept', async () => {
  await teacher.locator('#name').fill(MARK);
  rate('s3', 'Good'); sent.length = 0;
  await teacher.locator('#sendBtn').click();
  await expect(teacher.locator('#sendStatus')).toContainText('Nothing was sent yet', { timeout: 30000 });
  await expect(mark(BOYS[2][2])).toHaveValue('95'); expect(sent.length).toBe(0);
  answer = { status: 500, data: { status: 'error', detail: 'Test refusal: the topic never appeared in the dropdown.' } };
  await teacher.locator('#sendBtn').click();
  await expect(teacher.locator('#sendStatus')).toContainText('Not saved: Test refusal', { timeout: 60000 });
  expect(sent.length).toBe(1); expect(sent[0].body.class_section).toBe('B3 ET');
  expect(sent[0].body.students.map((s: any) => [s.name, s.mark])).toEqual([[BOYS[0][2], 100], [BOYS[1][2], 91], [BOYS[2][2], 95]]);
  await teacher.locator('#sendBtn').scrollIntoViewIfNeeded();
  await shot(teacher, '03-lamdan-send-refused-reason-shown');
});

test('Lamdan: B3 WT Afternoon goes to Nigri\'s B3 WT, and a half-saved mark is kept', async () => {
  await openLamdan('b3_wt_afternoon');
  await teacher.locator('#name').fill(MARK); sent.length = 0;
  answer = { status: 200, data: { status: 'success', test_id: 'TEST-1', results: ['Mark created (testID=1)', BOYS[1][2] + ': FAILED - No known childID (test)'] } };
  await teacher.locator('#sendBtn').click();
  await expect(teacher.locator('#sendStatus')).toContainText('but check', { timeout: 60000 });
  expect(sent.length).toBe(1); expect(sent[0].body.class_section).toBe('B3 WT');
  await expect(teacher.locator('#sendBtn')).toBeDisabled();
});

test('Attendance: both afternoon classes go to Nigri\'s B3 ET / B3 WT with the afternoon list of boys', async () => {
  await teacher.goto(SITE + '/sync-to-nigri/index.html', { waitUntil: 'domcontentloaded' });
  await teacher.locator('#attendanceChoice').click({ timeout: 60000 });
  sent.length = 0; answer = { status: 401, data: { error: 'unauthorized' } };
  for (const [cls, section] of PM) {
    await teacher.locator('#classSelect').selectOption('b3_' + cls);
    await expect(teacher.locator('#studentList .student-row')).toHaveCount(cls === 'b3_et_afternoon' ? 3 : 2, { timeout: 30000 });
    await teacher.locator('#selectAllSyncBtn').click();
    await teacher.locator('#syncBtn').click();
    await expect(teacher.locator('#status')).toContainText('unauthorized', { timeout: 60000 });
    expect(sent.at(-1).path).toBe('/sync-points'); expect(sent.at(-1).body.class_section).toBe(section);
  }
  expect(sent[0].body.students.map((s: any) => s.name)).toEqual([BOYS[0][2], BOYS[1][2]]);
  expect(JSON.stringify(sent)).not.toContain(BOYS[2][2]);
  await teacher.locator('#classSelect').selectOption('b3_' + PM[0][0]);
  await expect(teacher.locator('#studentList .student-row').filter({ has: teacher.locator('.no-nigri-number') })).toHaveCount(1);
  await expect(teacher.locator('#studentList .student-row').filter({ hasText: BOYS[2][2] })).toContainText('not sent to Nigri');
  await teacher.locator('#status').scrollIntoViewIfNeeded();
  await shot(teacher, '04-attendance-afternoon-class');
});

test('the failed sends are saved under the real database rules as codes and counts, and listed for the teacher in plain words', async () => {
  await teacher.goto(SITE + '/sync-to-nigri/index.html', { waitUntil: 'domcontentloaded' });
  const btn = teacher.locator('#nigriFailedBtn'); await expect(btn).toContainText('did not go through', { timeout: 60000 });
  await btn.click();
  const rows = teacher.locator('.nigri-failed-row');
  const refused = rows.filter({ hasText: 'Not saved · Marks · B3 ET' }).first(), half = rows.filter({ hasText: 'Saved partly · Marks · B3 WT' }).first();
  await expect(refused).toContainText('3 boys'); await expect(refused).toContainText('Nigri could not find the topic.');
  await expect(half).toContainText('1 not saved'); await expect(half).toContainText('Some boys were not saved. Open the mark in Nigri');
  await expect(rows.filter({ hasText: 'Attendance' }).first()).toBeVisible();
  // Nobody's name and nothing Nigri wrote is on the page, in the database or in this browser.
  const LEAK = new RegExp([...BOYS.flatMap(b => [b[1], b[2]]), MARK, 'Test refusal', 'childID', 'FAILED'].join('|'));
  const saved = await teacher.evaluate(([uid, from]) => (window as any).firebase.database().ref('b3Quiz/nigriFailedSends/' + uid).once('value').then((s: any) => Object.values(s.val() || {}).filter((x: any) => x.at >= from)), [teacherUid, STARTED] as const) as any[];
  expect(saved.length).toBe(4);
  expect(JSON.stringify(saved)).not.toMatch(LEAK); expect(await teacher.locator('#nigriFailedList').innerText()).not.toMatch(LEAK);
  expect(await teacher.evaluate(() => localStorage.getItem('nigriFailedSends-v1') || '')).not.toMatch(LEAK);
  for (const x of saved) for (const k of Object.keys(x)) expect(['at', 'action', 'result', 'reason', 'boys', 'failed', 'status', 'section', 'date', 'testId']).toContain(k);
  // The real rules refuse a name or an extra field even when a page tries.
  const tries = await teacher.evaluate(uid => { const ref = (window as any).firebase.database().ref('b3Quiz/nigriFailedSends/' + uid), ok = { at: Date.now(), action: 'marks', result: 'refused', reason: 'other', boys: 1, status: 500 };
    return Promise.all([{ reason: 'Testone Ploni: FAILED' }, { name: 'Testone Ploni' }, { section: 'Testone Ploni' }, { failed: 2 }].map(x => ref.push({ ...ok, ...x }).then(() => 'saved', () => 'refused'))); }, teacherUid);
  expect(tries).toEqual(['refused', 'refused', 'refused', 'refused']);
  expect(await overlapsAtEverySize(teacher)).toEqual([]);
  // Saved centrally, not only in this browser.
  await expect(refused).not.toContainText('this browser only'); await expect(half).not.toContainText('this browser only');
  await shot(teacher, '05-sync-to-nigri-list-of-failed-sends');
});

test('the owner sees every teacher\'s failed sends, with the name; another teacher\'s list is closed to a teacher', async ({ browser }) => {
  const denied = await teacher.evaluate(() => (window as any).firebase.database().ref('b3Quiz/nigriFailedSends').once('value').then(() => 'open', () => 'closed'));
  expect(denied).toBe('closed');
  const owner = await newPage(browser);
  await signInAdult(owner, ownerAccount!, SITE);
  await owner.goto(SITE + '/sync-to-nigri/index.html', { waitUntil: 'domcontentloaded' });
  await owner.locator('#nigriFailedBtn').click({ timeout: 60000 });
  const ownerRows = owner.locator('.nigri-failed-row');
  await expect(ownerRows.filter({ hasText: 'Not saved · Marks · B3 ET' }).first()).toBeVisible(); await expect(ownerRows.filter({ hasText: 'Saved partly · Marks · B3 WT' }).first()).toBeVisible();
  const who = await owner.evaluate(uid => (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/teachers/' + uid).once('value').then((s: any) => { const t = s.val() || {}; return t.displayName || t.name || t.email || ''; }), teacherUid);
  expect(who).not.toBe(''); await expect(ownerRows.first()).toContainText(who);
  await shot(owner, '06-owner-sees-all-teachers-failed-sends');
});

// ---------- marks from a CSV file ----------
const csvFile = (text: string) => ({ name: 'marks.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
test('CSV: the blank file has every class and boy; uploaded marks fill the draft after the names are checked; missing boys are empty; only Sync sends', async ({ browser }) => {
  teacher = await newPage(browser, true);                         // a browser with no drafts yet
  await signInAdult(teacher, teacherAccount!, SITE);
  await openLamdan('b3_et_afternoon'); sent.length = 0;
  const [download] = await Promise.all([teacher.waitForEvent('download'), teacher.locator('#csvBlankBtn').click()]);
  const blank = fs.readFileSync(await download.path(), 'utf8');
  expect(blank.replace('\uFEFF', '').trim().split('\r\n')).toEqual(['class,boy name,mark,comment', ...BOYS.map(b => 'B3 ET Afternoon,' + b[2] + ',,'), ...BOYS.slice(0, 2).map(b => 'B3 WT Afternoon,' + b[2] + ',,')]);
  await shot(teacher, '07-csv-buttons-on-the-page');

  // The owner's own way of writing it: first name first, a comment with commas, one misspelled name, one boy (Moshe) missing.
  await teacher.locator('#csvFile').setInputFiles(csvFile('B3 ET Afternoon, Ploni Testone, 97, Great job!\nB3 ET Afternoon, Almony Testtwo, 92, Nice work, keep going\nB3 WT Afternoon, Ploni Testone, 88, Good week\nB9 XX, Nobody, 50, x\n'));
  await expect(teacher.locator('#csvAsk')).toContainText('1 line needs your choice');
  await expect(teacher.locator('#csvTabs button')).toHaveText([/B3 ET Afternoon.*1 to choose/, /B3 WT Afternoon.*1 mark/]);
  await expect(teacher.locator('#csvRows tr')).toHaveCount(2); await expect(teacher.locator('#csvFillBtn')).toBeDisabled();
  await expect(teacher.locator('[data-csv-empty="b3_b3_et_afternoon"]')).toHaveText('No mark in the CSV, will stay empty: ' + BOYS[2][2] + '.');
  await expect(teacher.locator('#csvRows tr.ask select')).toHaveValue(''); await expect(teacher.locator('#csvRows tr.ask option').first()).toContainText('maybe ' + BOYS[1][2]);
  await expect(teacher.locator('#csvRejected')).toContainText('not a class you teach'); await expect(teacher.locator('#csvRejected')).toContainText('B9 XX (Nobody)');
  await expect(mark(BOYS[0][2])).toHaveValue('100');              // still the mark from his ratings: nothing changed yet
  await shot(teacher, '08-csv-preview-name-not-matched-pick-the-boy');
  expect(await overlapsAtEverySize(teacher)).toEqual([]);
  await teacher.locator('#csvRows tr.ask select').selectOption(BOYS[1][2]);
  await expect(teacher.locator('#csvFillBtn')).toBeEnabled();
  await teacher.locator('#csvCard').scrollIntoViewIfNeeded(); await shot(teacher, '09-csv-preview-boy-picked-ready-to-fill');
  await teacher.locator('#csvTabs button').nth(1).click(); await expect(teacher.locator('#csvRows tr')).toHaveCount(1); await expect(teacher.locator('#csvRows')).toContainText('88');
  await shot(teacher, '09b-csv-preview-second-class');
  await teacher.locator('#csvFillBtn').click();
  await expect(teacher.locator('#csvDone')).toContainText('2 marks filled in', { timeout: 30000 });
  await expect(mark(BOYS[0][2])).toHaveValue('97'); await expect(mark(BOYS[1][2])).toHaveValue('92'); await expect(mark(BOYS[2][2])).toHaveValue('');
  await expect(teacher.locator('#rows tr', { hasText: BOYS[1][2] }).locator('textarea')).toHaveValue('Nice work, keep going');
  await expect(teacher.locator('#sendBtn')).toHaveText('Sync to Nigri: B3 ET Afternoon + B3 WT Afternoon');
  await shot(teacher, '10-csv-draft-filled-missing-boy-empty');
  expect(sent.length).toBe(0);

  // Still empty after the page is opened again (ratings do not fill it), and the other class got its own marks.
  await openLamdan('b3_et_afternoon'); await expect(mark(BOYS[2][2])).toHaveValue('');
  await teacher.locator('#classSel').selectOption('b3_b3_wt_afternoon');
  await expect(teacher.locator('#draftTitle')).toContainText('B3 WT Afternoon', { timeout: 30000 });
  await expect(mark(BOYS[0][2])).toHaveValue('88'); await expect(mark(BOYS[1][2])).toHaveValue('');
  expect(sent.length).toBe(0);
});

test('CSV: one press of Sync makes a separate mark for each class, without the boys who have no mark; a refused class can be sent again alone; a week already sent is not changed by a new CSV', async () => {
  await openLamdan('b3_et_afternoon');
  await teacher.locator('#name').fill(MARK); sent.length = 0;
  await expect(teacher.locator('#batchNote')).toContainText('separate Nigri mark for each class');
  // The first class is saved, the second is refused.
  answer = () => sent.length === 1 ? { status: 200, data: { status: 'success', test_id: 'TEST-2', results: [] } } : { status: 500, data: { status: 'error', detail: 'Test refusal two' } };
  let asked = ''; teacher.once('dialog', d => { asked = d.message(); });
  await teacher.locator('#sendBtn').click();
  await expect(teacher.locator('#sendStatus')).toContainText('B3 ET Afternoon: Saved to Nigri (mark #TEST-2) · B3 WT Afternoon: Not saved: Test refusal two', { timeout: 60000 });
  await teacher.locator('#sendBtn').scrollIntoViewIfNeeded(); await shot(teacher, '11-csv-one-sync-two-marks-second-refused');
  expect(asked).toContain('Make 2 separate marks'); expect(asked).toContain('LEFT OUT, no mark: ' + BOYS[2][2]);
  expect(sent.map(x => x.body.class_section)).toEqual(['B3 ET', 'B3 WT']);
  expect(sent[1].body.students.map((s: any) => [s.name, s.mark, s.comment])).toEqual([[BOYS[0][2], 88, 'Good week']]);
  expect(sent[0].body.students.map((s: any) => [s.name, s.mark, s.comment])).toEqual([[BOYS[0][2], 97, 'Great job!'], [BOYS[1][2], 92, 'Nice work, keep going']]);
  // Again, for the refused class only: the class already saved is not sent twice.
  await teacher.locator('#classSel').selectOption('b3_b3_wt_afternoon'); await expect(teacher.locator('#draftTitle')).toContainText('B3 WT Afternoon', { timeout: 30000 });
  await expect(mark(BOYS[0][2])).toHaveValue('88'); await expect(teacher.locator('#sendBtn')).toHaveText('Sync to Nigri');
  sent.length = 0; answer = { status: 200, data: { status: 'success', test_id: 'TEST-3', results: [] } };
  await teacher.locator('#sendBtn').click(); await expect(teacher.locator('#sendStatus')).toContainText('Saved to Nigri (mark #TEST-3)', { timeout: 60000 });
  expect(sent.map(x => x.body.class_section)).toEqual(['B3 WT']);
  await openLamdan('b3_et_afternoon'); await expect(teacher.locator('#sendBtn')).toHaveText('Sent ✓');
  await teacher.locator('#csvFile').setInputFiles(csvFile('class,boy name,mark,comment\nB3 ET Afternoon,Ploni Testone,10,x\n'));
  await expect(teacher.locator('#csvNotes')).toContainText('already sent'); await expect(teacher.locator('#csvFillBtn')).toBeDisabled();
  await teacher.locator('#csvCancelBtn').click(); await expect(teacher.locator('#csvCard')).toBeHidden(); await expect(mark(BOYS[0][2])).toHaveValue('97');
});
