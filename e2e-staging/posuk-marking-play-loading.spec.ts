import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { credentials, teacherPage, openPosuk, wholePosuk, recordPart, partTexts, shooter, LAUNCH, VIEW } from './posuk-smaller-common';
import { signInAdult } from './staging-common';
import { branchBuild } from './branch-build';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Teacher report, 28 Dec 2026: Marking > pick a boy > Play stayed on "Loading…". It happened for boys a teacher ADDED (their class is on
// the class list, never on their profile). A fictional boy is added the way a teacher does it, sends one whole posuk and one in parts, and
// his teacher plays them: per boy, in parts, Start marking, and again after a grade (an older recording). Another class's teacher is still refused.
const SITE = (process.env.FTT_PLAYLOAD_SITE || '').replace(/\/$/, '');
const CLASS = process.env.FTT_PLAYLOAD_CLASS || '';
const TOKEN = String(process.env.ACCESS_TOKEN || '');
const shot = shooter(process.env.FTT_PLAYLOAD_SHOTS || '');
const FN = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/';
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
test.skip(!SITE || !/^TEST-[A-Z0-9-]+$/.test(CLASS) || !credentials || !TOKEN, 'NOT VERIFIED: FTT_PLAYLOAD_SITE, FTT_PLAYLOAD_CLASS, credentials and a staging token are required');
test.use({ launchOptions: LAUNCH });
test.setTimeout(420000);

const rest = (p: string, method = 'GET', body?: unknown) => fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(TOKEN)}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const classTool = (...args: string[]) => execFileSync(process.execPath, ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8', env: { ...process.env, ACCESS_TOKEN: TOKEN, FTT_STAGING_ID_TOKEN: '' } }).trim();
const call = (page: Page, fn: string, body: unknown) => page.evaluate(async ({ url, body }) => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); return { status: r.status, studentId: j.studentId as string | undefined, link: !!j.url, error: j.error as string | undefined };
}, { url: FN + fn, body });

let boyId = '', second = '';
test.afterAll(async () => {
  if (second) classTool('delete', second);
  if (!/^student_[0-9a-f]{32}$/.test(boyId)) return;   // only the boy this run added
  for (const p of [`b3Games/students/${boyId}`, `b3Private/passcodes/${boyId}`, `b3Games/workspaces/b3-2026/classes/${CLASS}/members/${boyId}`, `b3Games/workspaces/b3-2026/students/${boyId}`,
    ...['submissions', 'attempts', 'reviews', 'excusals', 'allowedStudents'].map(k => `posukPractice/${k}/${boyId}`)]) await rest(p, 'DELETE');
});

test('Marking plays the recordings of a boy his teacher added, and says so when one cannot open', async ({ browser: plain }) => {
  const browser = await branchBuild(plain, SITE);
  const tp = await teacherPage(browser, SITE, CLASS);
  const name = 'Test Added Boy ' + Math.random().toString(36).slice(2, 7), passcode = 'p' + Math.random().toString(36).slice(2, 10);
  const made = await call(tp, 'funTorahManageStudents', { action: 'create', classId: CLASS, name, passcode });
  const members = await (await rest(`b3Games/workspaces/b3-2026/classes/${CLASS}/members`)).json();
  boyId = made.studentId || Object.keys(members).find(id => members[id].name === name) || '';
  expect(boyId, 'the teacher added him: ' + made.status + ' ' + (made.error || '')).toMatch(/^student_[0-9a-f]{32}$/);
  const profile = await (await rest(`b3Games/students/${boyId}/profile`)).json();
  expect(profile.classId, 'an added boy has no class on his profile').toBeUndefined();

  const boy = await (await browser.newContext({ viewport: VIEW, permissions: ['microphone'] })).newPage();
  await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await boy.locator('#studentNameInput').fill(name); await boy.locator('#classPinInput').fill(passcode); await boy.locator('#studentSignInBtn').click();
  await expect(boy.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  // one whole posuk
  await openPosuk(boy, SITE, 23, 3); await wholePosuk(boy);
  await boy.locator('#combinedRecordBtn').click(); await expect(boy.locator('#combinedRecordBtn')).toHaveText('⏹️', { timeout: 15000 });
  await boy.waitForTimeout(3500); await boy.locator('#combinedRecordBtn').click();
  await expect(boy.locator('#combinedStatus')).toContainText(/Recorded and saved/, { timeout: 40000 });
  const send = async () => { boy.once('dialog', d => d.accept()); await boy.locator('#combinedSubmitBtn').click(); await expect(boy.locator('#combinedStateBox')).toContainText(/sent this to your teacher/i, { timeout: 60000 }); };
  await send();
  // one in parts
  await openPosuk(boy, SITE, 23, 1); await wholePosuk(boy); await boy.locator('#smallOnBtn').click();
  const n = (await partTexts(boy)).length; expect(n).toBeGreaterThan(1);
  for (let i = 0; i < n; i++) await recordPart(boy, i);
  await send(); await boy.context().close();

  const sub = await (await rest(`posukPractice/submissions/${boyId}`)).json();
  const paths = Object.values(sub as Record<string, any>).flatMap(s => s.partAudio?.length ? s.partAudio.map((p: any) => p.path) : [s.audioStoragePath]);
  expect(paths.length).toBe(n + 1);
  const answers: number[] = [];
  tp.on('response', r => { if (/privateMediaUrl/.test(r.url()) && r.request().method() === 'POST') answers.push(r.status()); });

  // ---- per boy
  const openBoy = async () => {
    await tp.reload({ waitUntil: 'domcontentloaded' }); await tp.locator('#gradeTabBtn').click();
    await tp.locator(`#whoRecordedStrip [data-wr-sid="${boyId}"]`).click({ timeout: 60000 });
    await expect(tp.locator('#gradeBoyList .gb-row')).toHaveCount(2, { timeout: 30000 });
  };
  const card = tp.locator('#gradeBoyOne .grade-card'), msg = tp.locator('#gradeBoyOne [data-soundmsg]');
  const openRow = async (posuk: number) => { await tp.locator('#gradeBoyList .gb-row').filter({ hasText: new RegExp(`Posuk ${posuk}(?!\\d)`) }).click(); await expect(card).toContainText(new RegExp(`Posuk ${posuk}(?!\\d)`)); };
  const sounding = (root: string) => tp.waitForFunction(q => [...document.querySelectorAll(q + ' audio')].some(a => !(a as HTMLAudioElement).paused && (a as HTMLAudioElement).currentTime > 0.2), root, { timeout: 25000 });
  const played = async (root: string, what: string) => {
    const ok = await sounding(root).then(() => true, () => false);
    if (!ok) { await shot(tp, 'playload-FAILED-' + what.replace(/\W+/g, '-')); console.log('PLAYER', what, JSON.stringify({ clock: await tp.locator(root + ' [data-clock]').first().innerText(), message: await tp.locator(root + ' [data-soundtext]').first().innerText().catch(() => '(no message on this page)'), answers })); }
    expect(ok, what + ' plays').toBe(true);
  };
  await openBoy();
  await openRow(3); await card.locator('.gm-play').click(); await played('#gradeBoyOne', 'one whole posuk');
  await expect(msg).toBeHidden(); await shot(tp, 'playload-1-one-boy-plays');
  await openRow(1); await card.locator('.gm-play').click(); await played('#gradeBoyOne', 'a posuk in parts');
  await expect(card.locator('[data-partlabel]')).toHaveText(`Part 2 of ${n}`, { timeout: 25000 }); await shot(tp, 'playload-2-in-parts-goes-on-to-part-2');
  expect(answers.length).toBeGreaterThan(0); expect(answers.every(s => s === 200), 'every link was given: ' + answers).toBe(true);

  // ---- Start marking
  await tp.reload({ waitUntil: 'domcontentloaded' }); await tp.locator('#gradeTabBtn').click();
  await tp.getByRole('button', { name: /^▶ Start marking \(\d+\)/ }).first().click({ timeout: 60000 });
  await played('#gradeMarking', 'Start marking'); await shot(tp, 'playload-3-start-marking-plays');
  await tp.locator('[data-mback]').click();

  // ---- after a grade it is an older recording: still plays
  await openBoy(); await openRow(3); await card.locator('[data-pts="7"]').click();
  await expect(card.locator('[data-field="msg"]')).toContainText(/Saved 7\/10/, { timeout: 30000 });
  await openBoy(); await openRow(3); await card.locator('.gm-play').click(); await played('#gradeBoyOne', 'an older, graded recording');

  // ---- a recording that cannot open says so, and Try again works. Nothing overlaps while the message shows.
  let refuse = true;
  await tp.route(/privateMediaUrl/, r => (refuse && r.request().method() === 'POST' ? r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"error":"Recording not found."}' }) : r.fallback()));
  await openBoy(); await openRow(3); await card.locator('.gm-play').click();
  await expect(msg).toBeVisible({ timeout: 15000 }); await expect(msg).toContainText('Recording not found.');
  await expect(card.locator('[data-clock]')).not.toHaveText('Loading…'); await shot(tp, 'playload-4-cannot-open-says-so');
  const problems = await overlapsAtEverySize(tp); expect(problems, problems.join('\n')).toEqual([]);
  await tp.setViewportSize(VIEW);
  refuse = false; await msg.getByRole('button', { name: 'Try again' }).click(); await played('#gradeBoyOne', 'Try again'); await expect(msg).toBeHidden();

  // ---- still refused: a teacher who does not teach his class
  const other = credentials!.adultAccounts.find(a => /^teacher\.beis@/.test(a.email));
  if (!other) throw new Error('the second fictional teacher is missing');
  const op = await (await browser.newContext({ viewport: VIEW })).newPage(); await signInAdult(op, other, SITE);
  const no = await call(op, 'privateMediaUrl', { path: paths[0] }); expect({ status: no.status, link: no.link }).toEqual({ status: 403, link: false });

  // ---- the same boy in a second class, taught by that other teacher: each recording stays with the class it was sent from
  const links = async (p: string) => [(await call(tp, 'privateMediaUrl', { path: p })).status, (await call(op, 'privateMediaUrl', { path: p })).status];   // [his teacher, the other teacher]
  const [wholeId, whole] = Object.entries(sub as Record<string, any>).find(([, s]) => !s.partAudio?.length)!, inParts = paths.find(p => /_part1_/.test(p))!;
  expect(whole.classId, 'the server saved the class he was signed in to').toBe(CLASS);
  const otherUid = await op.evaluate(() => (window as any).firebase.auth().currentUser.uid);
  second = classTool('create', '--name', CLASS.slice(5) + '-B', '--student', boyId, '--teacher', otherUid).split(/\s+/).pop()!;
  expect(await links(whole.audioStoragePath), 'sent from the first class').toEqual([200, 403]);
  expect(await links(inParts), 'in parts, sent from the first class').toEqual([200, 403]);
  await openBoy(); await openRow(3); await card.locator('.gm-play').click(); await played('#gradeBoyOne', 'a boy in two classes'); await shot(tp, 'playload-5-boy-in-two-classes');
  const saveClass = async (v: string | null) => { expect((await rest(`posukPractice/submissions/${boyId}/${wholeId}/classId`, 'PUT', v)).ok).toBe(true); };
  await saveClass(second); expect(await links(whole.audioStoragePath), 'sent from the second class').toEqual([403, 200]);
  await saveClass(null); expect(await links(whole.audioStoragePath), 'no class saved and he is in two').toEqual([403, 403]);
  await rest(`b3Games/students/${boyId}/profile/classId`, 'PUT', CLASS); expect(await links(whole.audioStoragePath), 'an old recording, class on his profile').toEqual([200, 403]);
  await rest(`b3Games/students/${boyId}/profile/classId`, 'DELETE'); classTool('delete', second); second = '';
  expect(await links(whole.audioStoragePath), 'an old recording, one class').toEqual([200, 403]);
});
