import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult, SITE, watchPage } from './staging-common';

// WRITE-action probes for the hardened Realtime Database rules (PR #1133).
// Each actor signs in the real way (boys with name + passcode, teachers and owner with email) on a staging preview, then runs the
// exact database writes the tool pages make, from inside that signed-in page, with the page's own Firebase session. Every probe
// writes one small key named h1133probe and removes it again. Staging only, fictional accounts only.
//
// Run (needs the staging database to be on the hardened rules, see security/HARDENED-RULES-SWITCH.md):
//   FTT_RULES_CLASS=TEST-<YOUR-OWN-TEMP-CLASS> FTT_STAGING_SITE=<your claude-<branch> preview> FTT_STAGING_CREDENTIALS_FILE=<file> \
//   node scripts/pw-lock.cjs run <name> -- npx playwright test -c playwright.staging.config.ts e2e-staging/hardened-rules-write-actions.spec.ts
// The temp class holds the fictional boys Test Student A1 + A2 and the ALEF fictional teacher
// (node scripts/staging-test-class.mjs create --name <slug> --student test_student_alef --student test_student_alef2 --teacher <uid>).

const CLASS = process.env.FTT_RULES_CLASS || '';
const OTHER_CLASS = 'TEST-BEIS';           // a class none of the actors below belongs to (negative checks)
const W = 'b3Games/workspaces/b3-2026';
const MC = 'multiplayerCenter/workspaces/b3-2026';
const A1 = 'test_student_alef', A2 = 'test_student_alef2', B1 = 'kriah_fixture_student_et';   // fictional boys
const creds = loadCredentials();
const ENABLED = !!creds && /^TEST-[A-Z0-9-]+$/.test(CLASS) && !['TEST-ALEF', 'TEST-BEIS'].includes(CLASS);
const OUT = process.env.FTT_SWEEP_OUT || 'staging-results';

type Probe = { tool: string; what: string; op: 'set' | 'remove' | 'read' | 'update' | 'query'; path: string; value?: any; expect: 'allow' | 'deny' };
type Result = Probe & { actor: string; got: 'allow' | 'deny' | 'error'; ok: boolean; note?: string };
const results: Result[] = [];
const KEY = 'h1133probe';

// Runs the probes inside a signed-in page; each one cleans up after itself.
async function run(page: Page, actor: string, probes: Probe[]) {
  const out = await page.evaluate(async (list: Probe[]) => {
    const db = (window as any).firebase.database();
    const rows: { got: string; note?: string }[] = [];
    for (const p of list) {
      try {
        const r = db.ref(p.path);
        if (p.op === 'read') await r.once('value');
        else if (p.op === 'query') await r.orderByChild('studentId').equalTo(p.value).once('value');
        else if (p.op === 'set') await r.set(p.value ?? { at: Date.now() });
        else if (p.op === 'update') await r.update(p.value ?? { at: Date.now() });
        else if (p.op === 'remove') await r.remove();
        rows.push({ got: 'allow' });
      } catch (e: any) {
        rows.push({ got: /permission/i.test(String(e && (e.code || e.message))) ? 'deny' : 'error', note: String(e && (e.code || e.message)).slice(0, 120) });
      }
    }
    return rows;
  }, probes);
  probes.forEach((p, i) => {
    const row = out[i];
    results.push({ ...p, actor, got: row.got as any, ok: row.got === p.expect, note: row.note });
  });
}
const cleanup = async (page: Page, paths: string[]) => page.evaluate(async (list: string[]) => {
  const db = (window as any).firebase.database();
  for (const p of list) { try { await db.ref(p).remove(); } catch (_) { /* not ours to remove: fine */ } }
}, paths);

async function studentPage(context: BrowserContext, name: string, passcode: string): Promise<Page> {
  const page = await context.newPage();
  await watchPage(page);
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(name);
  await page.locator('#classPinInput').fill(passcode);
  await page.locator('#studentSignInBtn').click();
  const mine = page.getByRole('button', { name: `Temp Test ${CLASS.slice(5)}`, exact: true });
  const bar = page.locator('#studentBar:not(.hidden)');
  await mine.or(bar).first().waitFor({ timeout: 45000 }).catch(() => undefined);
  if (await mine.isVisible().catch(() => false)) await mine.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  await page.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
  return page;
}
async function adultPage(context: BrowserContext, adult: { email: string; password: string }): Promise<Page> {
  const page = await context.newPage();
  await watchPage(page);
  await signInAdult(page, adult);
  await page.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
  return page;
}

(ENABLED ? test : test.skip)('hardened rules: write actions per tool, as boy, teacher, owner and the public', async ({ browser }) => {
  test.setTimeout(30 * 60 * 1000);
  const owner = creds!.adultAccounts.find(a => a.role === 'owner')!;
  const teacher = creds!.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF')!;
  const a1 = creds!.studentAccounts.find(s => s.name === 'Test Student A1')!;
  const a2 = creds!.studentAccounts.find(s => s.name === 'Test Student A2')!;
  fs.mkdirSync(OUT, { recursive: true });
  const shot = (page: Page, name: string) => page.screenshot({ path: path.join(OUT, `hardened-write-${name}.png`) }).catch(() => undefined);

  // The owner's page opens first: it gives the temp class the Class Pointer grant (a normal class setting) that the folder rules ask for.
  const ctxO = await browser.newContext();
  const o = await adultPage(ctxO, owner);
  await shot(o, 'owner-signed-in');
  await o.evaluate(async (c: string) => { await (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + c + '/toolGrants/class-pointer').set(true); }, CLASS);

  // ---------------- boy in the class (A1) ----------------
  const ctxA1 = await browser.newContext();
  const boy = await studentPage(ctxA1, a1.name, a1.passcode);
  await shot(boy, 'boy-signed-in');
  const boyProbes: Probe[] = [
    { tool: 'Arcade', what: 'boy reads his class lock without the multiplayer-center grant', op: 'read', path: `${MC}/classes/${CLASS}/gamesLocked`, expect: 'allow' },
    { tool: 'Arcade', what: 'boy reads his class schedule', op: 'read', path: `${MC}/classes/${CLASS}/schedule`, expect: 'allow' },
    { tool: 'Arcade', what: 'boy cannot read another class lock', op: 'read', path: `${MC}/classes/${OTHER_CLASS}/gamesLocked`, expect: 'deny' },
    { tool: 'Arcade', what: 'boy cannot write the class schedule', op: 'set', path: `${MC}/classes/${CLASS}/schedule`, value: { enabled: true, days: { mon: { a: { start: '09:00', end: '10:00' } } } }, expect: 'deny' },
    // Posuk Practice + Rashi saves
    { tool: 'Posuk Practice', what: 'boy saves his own recording attempt', op: 'set', path: `posukPractice/attempts/${A1}/${KEY}`, expect: 'allow' },
    { tool: 'Posuk Practice', what: 'boy saves his own practice profile', op: 'set', path: `posukPractice/students/${A1}/${KEY}`, expect: 'allow' },
    { tool: 'Posuk Practice', what: 'boy cannot write a classmate\'s attempts', op: 'set', path: `posukPractice/attempts/${A2}/${KEY}`, expect: 'deny' },
    { tool: 'Posuk Practice', what: 'boy reads his own attempts', op: 'read', path: `posukPractice/attempts/${A1}`, expect: 'allow' },
    { tool: 'Posuk Practice', what: 'boy cannot read a classmate\'s attempts', op: 'read', path: `posukPractice/attempts/${A2}`, expect: 'deny' },
    { tool: 'Rashi Letters', what: 'boy saves his own progress', op: 'set', path: `rashiLetters/progress/${A1}/${KEY}`, expect: 'allow' },
    { tool: 'Rashi Letters', what: 'boy cannot write another boy\'s progress', op: 'set', path: `rashiLetters/progress/${A2}/${KEY}`, expect: 'deny' },
    { tool: 'Rashi Letters', what: 'boy cannot close practice for the school', op: 'set', path: `rashiLetters/settings/accessLocked`, value: true, expect: 'deny' },
    // Chazara
    { tool: 'Chazara', what: 'boy saves his own chazara record', op: 'set', path: `posukPractice/chazara/students/${A1}/${KEY}`, expect: 'allow' },
    { tool: 'Chazara', what: 'boy cannot write another boy\'s chazara', op: 'set', path: `posukPractice/chazara/events/${A2}/${KEY}`, expect: 'deny' },
    // Shorashim: live tool (legacy ET/WT-shaped node) and the class node
    { tool: 'Shorashim', what: 'boy saves his own progress (ET/WT-shaped legacy node)', op: 'set', path: `posukPractice/shorashimLearning/students/${A1}/${KEY}`, expect: 'allow' },
    { tool: 'Shorashim', what: 'boy saves his own progress (class node)', op: 'set', path: `posukPractice/shorashimLearning/classes/${CLASS}/students/${A1}/${KEY}`, expect: 'allow' },
    { tool: 'Shorashim', what: 'boy cannot write into another class node', op: 'set', path: `posukPractice/shorashimLearning/classes/${OTHER_CLASS}/students/${B1}/${KEY}`, expect: 'deny' },
    { tool: 'Shorashim', what: 'boy cannot change the class settings', op: 'set', path: `posukPractice/shorashimLearning/classes/${CLASS}/settings/${KEY}`, expect: 'deny' },
    // Davening / Chayus live meter (boy writes only his own entry)
    { tool: 'Davening / Chayus', what: 'boy writes his own live status', op: 'set', path: `${W}/daveningLive/${CLASS}/${A1}`, value: { s: 'on', v: true, st: 0.5, at: { '.sv': 'timestamp' } }, expect: 'allow' },
    { tool: 'Davening / Chayus', what: 'boy cannot write another boy\'s live status', op: 'set', path: `${W}/daveningLive/${CLASS}/${A2}`, value: { s: 'on', v: true, st: 0.5, at: { '.sv': 'timestamp' } }, expect: 'deny' },
    { tool: 'Davening / Chayus', what: 'boy cannot read the teacher\'s live meter', op: 'read', path: `${W}/daveningLive/${CLASS}`, expect: 'deny' },
    // Multiplayer Center lobbies/rooms
    { tool: 'Multiplayer Center', what: 'boy reads his class games area', op: 'read', path: `${MC}/classes/${CLASS}`, expect: 'allow' },
    { tool: 'Multiplayer Center', what: 'boy cannot read another class\'s games area', op: 'read', path: `${MC}/classes/${OTHER_CLASS}`, expect: 'deny' },
    { tool: 'Multiplayer Center', what: 'boy cannot lock the class games', op: 'set', path: `${MC}/classes/${CLASS}/gamesLocked`, value: true, expect: 'deny' },
    // Student Rewards / Prize Store (boys never write the rewards data directly; the server does)
    { tool: 'Student Rewards / Prize Store', what: 'boy cannot write his own balance', op: 'set', path: `studentRewards/students/${A1}/rewardBalance`, value: 9999, expect: 'deny' },
    { tool: 'Student Rewards / Prize Store', what: 'boy cannot add point adjustments', op: 'set', path: `studentRewards/pointAdjustments/${KEY}`, expect: 'deny' },
    // Game Show / Quiz Center: boys do not write class settings
    { tool: 'Quiz Center', what: 'boy cannot write class quiz settings', op: 'set', path: `b3Quiz/classes/${CLASS}/quizzes/${KEY}`, expect: 'deny' },
    { tool: 'Class Pointer', what: 'boy cannot write the teacher\'s saved lesson folders', op: 'set', path: `${W}/classes/${CLASS}/pointerFileFolders/folders/${KEY}`, expect: 'deny' },
    { tool: 'Owner Admin', what: 'boy cannot read the teacher list', op: 'read', path: `${W}/teachers`, expect: 'deny' },
    { tool: 'Owner Admin', what: 'boy cannot read every student', op: 'read', path: `b3Games/students`, expect: 'deny' },
  ];
  await run(boy, 'boy', boyProbes);
  await cleanup(boy, [`posukPractice/attempts/${A1}/${KEY}`, `posukPractice/students/${A1}/${KEY}`, `rashiLetters/progress/${A1}/${KEY}`,
    `posukPractice/chazara/students/${A1}/${KEY}`, `posukPractice/shorashimLearning/students/${A1}/${KEY}`,
    `posukPractice/shorashimLearning/classes/${CLASS}/students/${A1}/${KEY}`, `${W}/daveningLive/${CLASS}/${A1}`]);
  await ctxA1.close();

  // ---------------- the class teacher ----------------
  const ctxT = await browser.newContext();
  const t = await adultPage(ctxT, teacher);
  await shot(t, 'teacher-signed-in');
  const teacherProbes: Probe[] = [
    { tool: 'Chazara', what: 'teacher queries point requests of his own boy', op: 'query', path: 'studentRewards/pointRequests', value: A1, expect: 'allow' },
    { tool: 'Chazara', what: 'teacher cannot query another class boy', op: 'query', path: 'studentRewards/pointRequests', value: B1, expect: 'deny' },
    { tool: 'Chazara', what: 'teacher cannot read the whole point request list', op: 'read', path: 'studentRewards/pointRequests', expect: 'deny' },
    { tool: 'Class schedule', what: 'teacher saves his class schedule', op: 'set', path: `${MC}/classes/${CLASS}/schedule`, value: { enabled: true, days: { mon: { a: { start: '09:00', end: '10:00' } } } }, expect: 'allow' },
    { tool: 'Class schedule', what: 'teacher clears his class schedule', op: 'remove', path: `${MC}/classes/${CLASS}/schedule`, expect: 'allow' },
    { tool: 'Class schedule', what: 'teacher cannot save a bad schedule', op: 'set', path: `${MC}/classes/${CLASS}/schedule`, value: { enabled: true, days: { mon: { a: { start: '99:00', end: '10:00' } } } }, expect: 'deny' },
    { tool: 'Class schedule', what: 'teacher cannot write another class schedule', op: 'set', path: `${MC}/classes/${OTHER_CLASS}/schedule`, value: { enabled: true, days: { mon: { a: { start: '09:00', end: '10:00' } } } }, expect: 'deny' },
    { tool: 'Teacher sign-in', what: 'teacher reads his own teacher record', op: 'read', path: `${W}/teachers/${await t.evaluate(() => (window as any).firebase.auth().currentUser.uid)}`, expect: 'allow' },
    { tool: 'Teacher sign-in', what: 'teacher reads his class', op: 'read', path: `${W}/classes/${CLASS}`, expect: 'allow' },
    { tool: 'Teacher sign-in', what: 'teacher cannot read another class record', op: 'read', path: `${W}/classes/${OTHER_CLASS}`, expect: 'deny' },
    { tool: 'Teacher sign-in', what: 'teacher cannot list every class', op: 'read', path: `${W}/classes`, expect: 'deny' },
    // Posuk Practice / Rashi lock and "Open up to here" controls (#1231): the buttons call server functions; the page itself reads the roster and lock state
    { tool: 'Lock / Open-up-to-here controls', what: 'teacher loads his class roster (members)', op: 'read', path: `${W}/classes/${CLASS}/members`, expect: 'allow' },
    { tool: 'Lock / Open-up-to-here controls', what: 'teacher reads his boy name for the send-to-one-boy list', op: 'read', path: `b3Games/students/${A1}/profile/name`, expect: 'allow' },
    { tool: 'Lock / Open-up-to-here controls', what: 'teacher reads his class lock state', op: 'read', path: `${W}/classes/${CLASS}/submissionOpen`, expect: 'allow' },
    { tool: 'Lock / Open-up-to-here controls', what: 'teacher cannot read another class roster', op: 'read', path: `${W}/classes/${OTHER_CLASS}/members`, expect: 'deny' },
    { tool: 'Posuk Practice', what: 'teacher reads his boy\'s attempts', op: 'read', path: `posukPractice/attempts/${A1}`, expect: 'allow' },
    { tool: 'Posuk Practice', what: 'teacher cannot read another class\'s boy', op: 'read', path: `posukPractice/attempts/${B1}`, expect: 'deny' },
    { tool: 'Posuk Practice', what: 'teacher resets progress (removes attempts) of his own boy', op: 'set', path: `posukPractice/attempts/${A1}/${KEY}`, expect: 'allow' },
    { tool: 'Posuk Practice', what: 'teacher cannot reset another class\'s boy', op: 'set', path: `posukPractice/attempts/${B1}/${KEY}`, expect: 'deny' },
    { tool: 'Posuk Practice', what: 'teacher saves his class\'s practice window', op: 'set', path: `posukPractice/settings/classPracticeLimits/${CLASS}`, value: { startSefer: 'Bereishis', startPerek: 1, startPosuk: 1, endSefer: 'Bereishis', endPerek: 1, endPosuk: 5, updatedAt: { '.sv': 'timestamp' } }, expect: 'allow' },
    { tool: 'Posuk Practice', what: 'teacher cannot save another class\'s practice window', op: 'set', path: `posukPractice/settings/classPracticeLimits/${OTHER_CLASS}`, value: { startSefer: 'Bereishis' }, expect: 'deny' },
    { tool: 'Posuk Practice', what: 'teacher (not ET/WT) cannot change the school-wide default window', op: 'set', path: `posukPractice/settings/practiceLimit`, value: { startSefer: 'Bereishis' }, expect: 'deny' },
    { tool: 'Posuk Practice', what: 'teacher writes the class\'s own limit node', op: 'set', path: `${W}/classes/${CLASS}/posukPracticeLimit`, value: { startSefer: 'Bereishis', startPerek: 1, startPosuk: 1, endSefer: 'Bereishis', endPerek: 1, endPosuk: 3, updatedAt: { '.sv': 'timestamp' } }, expect: 'allow' },
    { tool: 'Rashi Letters', what: 'teacher reads his boy\'s progress', op: 'read', path: `rashiLetters/progress/${A1}`, expect: 'allow' },
    { tool: 'Rashi Letters', what: 'teacher cannot close Rashi practice for the school (owner only)', op: 'set', path: `rashiLetters/settings/accessLocked`, value: true, expect: 'deny' },
    { tool: 'Quiz Center', what: 'teacher writes his class quiz settings', op: 'set', path: `b3Quiz/classes/${CLASS}/quizzes/${KEY}`, expect: 'allow' },
    { tool: 'Quiz Center', what: 'teacher cannot write another class\'s quiz settings', op: 'set', path: `b3Quiz/classes/${OTHER_CLASS}/quizzes/${KEY}`, expect: 'deny' },
    { tool: 'Shorashim', what: 'teacher saves his class switch/settings', op: 'set', path: `posukPractice/shorashimLearning/classes/${CLASS}/settings/${KEY}`, expect: 'allow' },
    { tool: 'Shorashim', what: 'teacher merges a boy\'s cards (class node)', op: 'set', path: `posukPractice/shorashimLearning/classes/${CLASS}/students/${A1}/${KEY}`, expect: 'allow' },
    { tool: 'Shorashim', what: 'teacher reads his boy\'s recordings', op: 'read', path: `posukPractice/shorashimLearning/classes/${CLASS}/recordings/${A1}`, expect: 'allow' },
    { tool: 'Shorashim', what: 'teacher cannot touch another class node', op: 'set', path: `posukPractice/shorashimLearning/classes/${OTHER_CLASS}/settings/${KEY}`, expect: 'deny' },
    { tool: 'Class Pointer', what: 'teacher saves lesson folders for his class', op: 'set', path: `${W}/classes/${CLASS}/pointerFileFolders/folders/${KEY}`, value: { name: 'x', order: 1, createdAt: 1700000000000 }, expect: 'allow' },
    { tool: 'Class Pointer', what: 'teacher cannot save folders for another class', op: 'set', path: `${W}/classes/${OTHER_CLASS}/pointerFileFolders/folders/${KEY}`, value: { name: 'x', order: 1, createdAt: 1700000000000 }, expect: 'deny' },
    { tool: 'Davening / Chayus', what: 'teacher reads the live meter of his class', op: 'read', path: `${W}/daveningLive/${CLASS}`, expect: 'allow' },
    { tool: 'Davening / Chayus', what: 'teacher cannot read another class\'s live meter', op: 'read', path: `${W}/daveningLive/${OTHER_CLASS}`, expect: 'deny' },
    { tool: 'Multiplayer Center', what: 'teacher reads his class games area', op: 'read', path: `${MC}/classes/${CLASS}`, expect: 'allow' },
    { tool: 'Multiplayer Center', what: 'teacher locks and unlocks a game for his class', op: 'set', path: `${MC}/classes/${CLASS}/gamesLocked`, value: false, expect: 'allow' },
    { tool: 'Multiplayer Center', what: 'teacher cannot lock games for another class', op: 'set', path: `${MC}/classes/${OTHER_CLASS}/gamesLocked`, value: true, expect: 'deny' },
    { tool: 'Multiplayer Center', what: 'teacher cannot read another class\'s games', op: 'read', path: `${MC}/classes/${OTHER_CLASS}`, expect: 'deny' },
    { tool: 'Student Rewards / Prize Store', what: 'teacher cannot write rewards data directly (uses the server)', op: 'set', path: `studentRewards/students/${A1}/rewardBalance`, value: 9999, expect: 'deny' },
    { tool: 'Student Rewards / Prize Store', what: 'teacher reads the public reward catalogue', op: 'read', path: `studentRewards/rewards`, expect: 'allow' },
    { tool: 'Class Activities', what: 'teacher has no direct access to boys\' saved activity progress', op: 'read', path: `classActivityProgress/b3-2026/${CLASS}`, expect: 'deny' },
    { tool: 'Owner Admin', what: 'teacher cannot read all students', op: 'read', path: `b3Games/students`, expect: 'deny' },
    { tool: 'Owner Admin', what: 'teacher cannot add admins', op: 'set', path: `b3Games/admins/${KEY}`, value: { active: true }, expect: 'deny' },
    { tool: 'Owner Admin', what: 'teacher cannot write the teacher list', op: 'set', path: `${W}/teachers/${KEY}`, value: { active: true }, expect: 'deny' },
  ];
  await run(t, 'class teacher', teacherProbes);
  await cleanup(t, [`posukPractice/attempts/${A1}/${KEY}`, `posukPractice/settings/classPracticeLimits/${CLASS}`, `${W}/classes/${CLASS}/posukPracticeLimit`,
    `b3Quiz/classes/${CLASS}/quizzes/${KEY}`, `posukPractice/shorashimLearning/classes/${CLASS}/settings/${KEY}`,
    `posukPractice/shorashimLearning/classes/${CLASS}/students/${A1}/${KEY}`, `${W}/classes/${CLASS}/pointerFileFolders/folders/${KEY}`, `${MC}/classes/${CLASS}/gamesLocked`]);
  await ctxT.close();

  // ---------------- the owner ----------------
  const ownerProbes: Probe[] = [
    { tool: 'Owner Admin', what: 'owner lists every student', op: 'read', path: 'b3Games/students', expect: 'allow' },
    { tool: 'Owner Admin', what: 'owner lists every class', op: 'read', path: `${W}/classes`, expect: 'allow' },
    { tool: 'Owner Admin', what: 'owner lists the teachers', op: 'read', path: `${W}/teachers`, expect: 'allow' },
    { tool: 'Owner Admin', what: 'owner edits a student record', op: 'set', path: `b3Games/students/${A1}/profile/${KEY}`, expect: 'allow' },
    { tool: 'Owner Admin', what: 'owner edits a student membership', op: 'set', path: `b3Games/students/${A1}/memberships/${KEY}`, value: { classId: CLASS, active: true }, expect: 'allow' },
    { tool: 'Owner Admin', what: 'owner edits the teacher list', op: 'set', path: `${W}/teachers/${KEY}`, value: { active: false, role: 'teacher' }, expect: 'allow' },
    { tool: 'Owner Admin', what: 'owner writes a teacher invite', op: 'set', path: `${W}/teacherInvites/${KEY}`, value: { email: 'x@example.test' }, expect: 'allow' },
    { tool: 'Owner Admin', what: 'owner edits the site settings', op: 'set', path: `b3Games/siteSettings/${KEY}`, expect: 'allow' },
    { tool: 'Owner Admin', what: 'owner edits a class (name/active/tools)', op: 'set', path: `${W}/classes/${CLASS}/${KEY}`, expect: 'allow' },
    { tool: 'Owner Admin', what: 'owner reads the usage log of a class', op: 'read', path: `b3UsageLog/b3-2026/${CLASS}`, expect: 'allow' },
    { tool: 'Student Rewards / Prize Store', what: 'owner writes a point adjustment', op: 'set', path: `studentRewards/pointAdjustments/${KEY}`, expect: 'allow' },
    { tool: 'Student Rewards / Prize Store', what: 'owner writes the reward meta node', op: 'set', path: `studentRewards/meta/${KEY}`, expect: 'allow' },
    { tool: 'Student Rewards / Prize Store', what: 'owner writes a daily attendance record', op: 'set', path: `studentRewards/dailyAttendance/${A1}/${KEY}`, expect: 'allow' },
    { tool: 'Student Rewards / Prize Store', what: 'owner writes a reward catalogue item', op: 'set', path: `studentRewards/rewards/${KEY}`, expect: 'allow' },
    { tool: 'Student Rewards / Prize Store', what: 'owner writes a point request status', op: 'set', path: `studentRewards/pointRequests/${KEY}`, expect: 'allow' },
    { tool: 'Posuk Practice', what: 'owner reads all submissions and reviews', op: 'read', path: 'posukPractice/submissions', expect: 'allow' },
    { tool: 'Posuk Practice', what: 'owner writes the school-wide default window', op: 'set', path: 'posukPractice/settings/practiceLimit/h1133probe', expect: 'allow' },
    { tool: 'Rashi Letters', what: 'owner toggles close-practice', op: 'set', path: 'rashiLetters/settings/h1133probe', expect: 'allow' },
    { tool: 'Shorashim', what: 'owner edits the legacy catalogue and settings', op: 'set', path: `posukPractice/shorashimLearning/settings/${KEY}`, expect: 'allow' },
    { tool: 'Quiz Center', what: 'owner writes quiz settings for a class', op: 'set', path: `b3Quiz/classes/${CLASS}/quizzes/${KEY}`, expect: 'allow' },
    { tool: 'Class Gallery', what: 'owner moderates a gallery post', op: 'set', path: `classGallery/posts/${KEY}`, expect: 'allow' },
    { tool: 'Owner Admin', what: 'owner makes an admin (only the owner may)', op: 'set', path: `b3Games/admins/${KEY}`, value: { active: false, role: 'admin' }, expect: 'allow' },
    { tool: 'Owner Admin', what: 'nobody writes the teacher-to-boy index from a browser', op: 'set', path: `${W}/teacherStudentIndex/${KEY}`, value: { x: true }, expect: 'deny' },
    { tool: 'Student Rewards / Prize Store', what: 'server-only private auth stays closed', op: 'set', path: `studentRewards/privateAuth/${KEY}`, expect: 'deny' },
  ];
  await run(o, 'owner', ownerProbes);
  await cleanup(o, [`b3Games/students/${A1}/profile/${KEY}`, `b3Games/students/${A1}/memberships/${KEY}`, `${W}/teachers/${KEY}`, `${W}/teacherInvites/${KEY}`,
    `b3Games/siteSettings/${KEY}`, `${W}/classes/${CLASS}/${KEY}`, `studentRewards/pointAdjustments/${KEY}`, `studentRewards/meta/${KEY}`,
    `studentRewards/dailyAttendance/${A1}/${KEY}`, `studentRewards/rewards/${KEY}`, `studentRewards/pointRequests/${KEY}`,
    'posukPractice/settings/practiceLimit/h1133probe', 'rashiLetters/settings/h1133probe', `posukPractice/shorashimLearning/settings/${KEY}`,
    `b3Quiz/classes/${CLASS}/quizzes/${KEY}`, `classGallery/posts/${KEY}`, `b3Games/admins/${KEY}`]);
  await o.evaluate(async (c: string) => { await (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + c + '/toolGrants/class-pointer').remove(); }, CLASS).catch(() => undefined);
  await ctxO.close();

  // ---------------- the public ----------------
  const ctxP = await browser.newContext();
  const pub = await ctxP.newPage();
  await pub.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await pub.waitForFunction(() => !!(window as any).firebase?.database, null, { timeout: 30000 });
  const anonProbes: Probe[] = ['b3Games/students', `b3Games/students/${A1}`, W, `${W}/classes/${CLASS}`, `${W}/teachers`, 'b3Games/teachers', 'b3Games/admins',
    'posukPractice/attempts', `posukPractice/attempts/${A1}`, 'rashiLetters/progress', 'classGallery', 'studentRewards', 'studentRewards/students',
    MC, `${MC}/classes/${CLASS}`, 'b3UsageLog', 'questionSets', 'tentTrailTrivia', 'b3Quiz', 'classActivityProgress', 'shorashimPath']
    .map(p => ({ tool: 'Public', what: `signed-out visitor cannot read /${p}`, op: 'read' as const, path: p, expect: 'deny' as const }));
  anonProbes.push({ tool: 'Public', what: 'signed-out visitor can still read the site settings the sign-in page needs', op: 'read', path: 'b3Games/siteSettings', expect: 'allow' });
  anonProbes.push({ tool: 'Public', what: 'signed-out visitor cannot write', op: 'set', path: `posukPractice/attempts/${A1}/${KEY}`, expect: 'deny' });
  await run(pub, 'signed-out', anonProbes);
  await ctxP.close();

  fs.writeFileSync(path.join(OUT, 'hardened-write-actions.json'), JSON.stringify({ site: SITE, cls: CLASS, results }, null, 1));
  const bad = results.filter(r => !r.ok);
  console.log(`write probes: ${results.length - bad.length}/${results.length} as expected`);
  for (const b of bad) console.log(`UNEXPECTED [${b.actor}] ${b.tool}: ${b.what} -> got ${b.got}, expected ${b.expect} (${b.path}) ${b.note || ''}`);
  expect(bad, bad.map(b => `${b.actor}: ${b.what}`).join('\n')).toEqual([]);
});
