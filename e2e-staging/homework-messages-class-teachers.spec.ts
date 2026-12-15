import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, watchPage, signInStudent, signInAdult } from './staging-common';
import { openItem, stagingDb } from './fresh-boys';

// B3 ET, 15 Dec 2026: boys saw no teacher in Messages, because both teachers had only the owner's assignment (the owner
// is an admin, the other teacher had never signed in) and no teacher record. On the REAL staging homework server:
// a fresh fictional boy sees every teacher of his class, writes to the owner-teacher, gets an answer, and sees a teacher
// who never signed in by name, with no message box.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="homework-messages-class-teachers.spec.ts"
//     -f students=5 -f preview_url=https://fun-torah-tools-staging--homework-406-preview-<hash>.web.app
const SITE = String(process.env.FTT_DMTEACH_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_DMTEACH_PREVIEW must be a fun-torah-tools-staging address.');
const BOYS_FILE = process.env.FTT_DMTEACH_BOYS || '';
const SHOTS = process.env.FTT_DMTEACH_SHOTS || path.join('staging-results', 'dmteach-shots');
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
const boys: { classId: string; boys: { id: string; name: string; passcode: string }[] } | null =
  BOYS_FILE && fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')) : null;

test.skip(!SITE || !owner || !boys || !boys.boys.length || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: needs FTT_DMTEACH_PREVIEW, fresh boys (students=5), the staging token and the fictional owner');
test.setTimeout(240000);

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
// Test data goes in with the runner's staging-only token: the fictional owner is not a teacher of this class yet.
const seed = (updates: Record<string, unknown>) => stagingDb('PATCH', '', updates);

test('a boy sees every teacher of his class in Messages and can write to them', async ({ browser }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const classId = boys!.classId, boy = boys!.boys[0], run = Date.now();
  const invites = 'b3Games/workspaces/b3-2026/teacherInvites/';
  const ownInvite = invites + 'dmteach_own_' + run, newInvite = invites + 'dmteach_new_' + run;
  const t = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  const s = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  const tw = await watchPage(t), sw = await watchPage(s);
  let seeded = false;
  try {
    await signInAdult(t, owner!, SITE);
    seeded = true;
    await seed({
      [ownInvite]: { active: true, role: 'teacher', name: 'Rabbi Owner Test', email: owner!.email, classIds: { [classId]: true } },
      [newInvite]: { active: true, role: 'teacher', name: 'Rabbi Not Yet Test', email: 'dmteach.' + run + '@example.org', classIds: { [classId]: true } },
    });
    await openItem(classId, 'homework');

    // ---- the boy sees both teachers ----
    await signInStudent(s, { name: boy.name, passcode: boy.passcode, classId }, SITE);
    await s.goto(SITE + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' });
    await s.getByRole('tab', { name: /Messages/ }).click({ timeout: 45000 });
    const list = s.locator('#dmMessages'), mine = list.locator('.dm-contact', { hasText: 'Rabbi Owner Test' }), notYet = list.locator('.dm-contact', { hasText: 'Rabbi Not Yet Test' });
    await expect(mine).toHaveCount(1, { timeout: 45000 });
    await expect(mine).toContainText('Teacher');
    await expect(notYet).toContainText('Has not signed in yet');
    await expect(list).not.toContainText('@');
    await shot(s, '01-boy-sees-his-teachers');

    // A teacher who never signed in: named, but no message box.
    await notYet.click();
    const why = list.locator('.dm-thread').getByText('This teacher has not signed in yet.');
    await expect(why).toBeInViewport();
    await s.waitForTimeout(3000);   // it stays: no Loading…, no "Say hello" without a message box
    await expect(why).toBeInViewport();
    await expect(list).not.toContainText(/Loading|Say hello/);
    await expect(list.getByRole('textbox')).toBeHidden();
    await shot(s, '02-boy-teacher-not-signed-in-yet');
    await list.getByRole('button', { name: 'Back to contacts' }).click();

    // ---- the boy writes; the teacher gets it and answers ----
    const hello = 'Hello Rabbi ' + run, answer = 'Hello back ' + run;
    await mine.click();
    await list.getByRole('textbox', { name: 'Type a message' }).fill(hello);
    await list.getByRole('button', { name: 'Send message' }).click();
    await expect(list.locator('.dm-thread')).toContainText(hello, { timeout: 30000 });
    await shot(s, '03-boy-wrote-to-his-teacher');

    await t.goto(SITE + '/assignment-center/teacher.html?class=' + classId, { waitUntil: 'domcontentloaded' });
    await expect(t.locator('#app')).toBeVisible({ timeout: 45000 });
    await t.locator('#openMessages').click();
    const chat = t.locator('#dmMessages .dm-contact', { hasText: hello });
    await expect(chat).toContainText(boy.name, { timeout: 45000 });
    await shot(t, '04-teacher-sees-the-message');
    await chat.click();
    await t.locator('#dmMessages').getByRole('textbox', { name: 'Type a message' }).fill(answer);
    await t.locator('#dmMessages').getByRole('button', { name: 'Send message' }).click();
    await expect(t.locator('#dmMessages .dm-thread')).toContainText(answer, { timeout: 30000 });
    await shot(t, '05-teacher-answered');

    // ---- the boy gets the answer; the teacher is still listed once ----
    await s.reload({ waitUntil: 'domcontentloaded' });
    await s.getByRole('tab', { name: /Messages/ }).click({ timeout: 45000 });
    await expect(mine).toHaveCount(1, { timeout: 45000 });
    await expect(mine).toContainText(answer);
    await mine.click();
    await expect(list.locator('.dm-thread')).toContainText(answer, { timeout: 30000 });
    await shot(s, '06-boy-got-the-answer');
    expect([...tw.productionRequests, ...sw.productionRequests]).toEqual([]);
    expect([...tw.pageErrors, ...sw.pageErrors]).toEqual([]);
  } finally {
    if (seeded) await seed({ [ownInvite]: null, [newInvite]: null });
  }
});
