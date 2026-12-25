import { test, expect, type Page } from '@playwright/test';
import http from 'node:http';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { ref, set } from 'firebase/database';
import { PROJECT, WORKSPACE, CLASS_ID, DB_PORT, fictionalOwnerRules, serveSyntheticSite, closeSyntheticSite, configureBrowser } from './helpers/synthetic-firebase';

// Everything starts closed: the student pages that used to skip the shared gate (Chayus Meter, Davening, Homework, Chavrusa of the
// Day, Word Bank, the Yiddish story pages, Class Pointer windows) show "Closed right now" to a boy until his teacher
// opens them, then open live, then close live again. Demo emulators only, fictional students.
test.skip(!process.env.FIREBASE_AUTH_EMULATOR_HOST, 'Run with the demo Firebase Auth/Database/Functions emulators.');
test.setTimeout(180_000);

const ARI = 'ari_example';
const ACCESS = `multiplayerCenter/workspaces/${WORKSPACE}/classes/${CLASS_ID}/itemAccess`;
// page -> the arcade item that opens it
const PAGES: Array<[string, string]> = [
  ['chayus-meter/index.html', 'chayus-meter'],
  ['davening_student_app_et/index.html', 'davening'],
  ['davening_student_app_wt/index.html', 'davening'],
  ['chavrusa/index.html', 'chavrusa'],
  ['assignment-center/student.html', 'homework'],
  ['word-bank/index.html', 'word-bank'],
  ['my-island/index.html', 'my-island'],
  ['sols-shoroshim/index.html', 'sols-shoroshim'],
  ['yiddish/story.html', 'yiddish'],
  ['class-pointer-prototype/my-files.html', 'class-pointer']
];
let env: Awaited<ReturnType<typeof initializeTestEnvironment>>;
let server: http.Server;
let origin: string;
async function writeFixture(path: string, value: unknown) { await env.withSecurityRulesDisabled(async c => set(ref(c.database(), path), value)); }

test.beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, database: { host: '127.0.0.1', port: DB_PORT, rules: fictionalOwnerRules() } });
  await env.clearDatabase();
  const now = Date.now();
  await writeFixture(`b3Games/students/${ARI}`, {
    profile: { id: ARI, name: 'Ari Example', active: true, classId: CLASS_ID },
    memberships: { [`${WORKSPACE}_${CLASS_ID}`]: { workspaceId: WORKSPACE, classId: CLASS_ID, active: true } }
  });
  await writeFixture(`b3Private/passcodes/${ARI}`, { passcode: 'pilot-8101', chosenPinVersion: 1, updatedAt: now });
  // The class has NO tool grant for the new pages: they have no class tool switch, only the teacher's open/closed counts.
  await writeFixture(`b3Games/workspaces/${WORKSPACE}/classes/${CLASS_ID}`, { name: 'Pilot Room Alpha', active: true, toolGrants: { 'multiplayer-center': true }, members: { [ARI]: { name: 'Ari Example', active: true } } });
  ({ server, origin } = await serveSyntheticSite());
});
test.afterAll(async () => { await env?.cleanup(); await closeSyntheticSite(server); });

const closed = (page: Page) => page.locator('#b3-gate-overlay');

test('a boy sees every remaining tool closed by default, and the teacher opening it opens it live', async ({ browser }) => {
  const errors: string[] = [], failed: string[] = [];
  const context = await browser.newContext();
  const page = await context.newPage();
  await configureBrowser(page, errors, failed);
  await page.goto(`${origin}/index.html`);
  await page.locator('#studentNameInput').fill('Ari Example');
  await page.locator('#classPinInput').fill('pilot-8101');
  await page.locator('#studentSignInBtn').click();
  await expect(page.locator('#studentNameLabel')).toHaveText('Ari Example', { timeout: 20000 });

  // 1. Nothing is open: every page shows the closed screen.
  for (const [path] of PAGES) {
    await page.goto(`${origin}/${path}`);
    await expect(closed(page), `${path} must start closed`).toBeVisible({ timeout: 20000 });
    await expect(closed(page)).toContainText(/closed right now/i);
  }

  // 2. The teacher opens Chavrusa of the Day only: that page opens, the others stay closed.
  await writeFixture(`${ACCESS}/openUntil/chavrusa`, Date.now() + 3600_000);
  await page.goto(`${origin}/chavrusa/index.html`);
  await expect(closed(page)).toHaveCount(0, { timeout: 20000 });
  await page.goto(`${origin}/chayus-meter/index.html`);
  await expect(closed(page)).toBeVisible({ timeout: 20000 });

  // 3. Open live, then closed live again, with the page left open.
  await page.goto(`${origin}/word-bank/index.html`);
  await expect(closed(page)).toBeVisible({ timeout: 20000 });
  await writeFixture(`${ACCESS}/openUntil/word-bank`, Date.now() + 3600_000);
  await expect(closed(page)).toHaveCount(0, { timeout: 30000 });
  await writeFixture(`${ACCESS}/openUntil/word-bank`, null);
  await expect(closed(page)).toBeVisible({ timeout: 30000 });

  // 4. Work Timer is teacher-only: a boy always sees "This is a teacher tool", even when the class record says it is open.
  await writeFixture(`${ACCESS}/openUntil/work-timer`, Date.now() + 3600_000);
  for (const path of ['work-timer/index.html', 'work_timer_v4/index.html']) {
    await page.goto(`${origin}/${path}`);
    await expect(closed(page), `${path} stays closed for a boy`).toBeVisible({ timeout: 20000 });
    await expect(closed(page)).toContainText('This is a teacher tool');
  }
  await page.waitForTimeout(3000);
  await expect(closed(page)).toContainText('This is a teacher tool');
  await writeFixture(`${ACCESS}/openUntil/work-timer`, null);

  // 5. A forged homework link does not open anything: this boy has no such homework.
  await page.goto(`${origin}/chazara/index.html?hw=forged&hwItem=forged`);
  await expect(closed(page)).toBeVisible({ timeout: 20000 });
  // Only the gate's own errors count here: these tool pages also load their own teacher-roster and Firebase code, which the synthetic site does not fully serve.
  expect(errors.filter(e => /game-gate|arcade-open-policy|student-lock/.test(e))).toEqual([]);
});
