import { test, expect } from '@playwright/test';
import { HOMEWORK_SITE, watchPage, expectStagingIsolation } from './staging-common';

// A read-only browser fixture for teacher UI coverage when the staging Google
// teacher account is unavailable. Firebase auth and homework responses are
// mocked in this browser context; no staging student data is read or changed.
const fixtureTeacher = {
  uid: 'fictional-ui-teacher',
  email: 'teacher.ui@fictional-staging.test',
  getIdToken: async () => 'fixture-only-not-a-firebase-token',
};

const fixtureStudents = {
  maya: { name: 'Maya Levin', status: 'assigned', late: true, answer: '', feedback: '' },
  noam: { name: 'Noam Cohen', status: 'in_progress', late: true, answer: 'I practiced twice.', feedback: '' },
  aviva: { name: 'Aviva Gold', status: 'submitted', late: false, answer: 'I practiced five minutes.', feedback: '',
    messages: [{ id: 'fixture-note', role: 'student', text: 'Did I write this correctly?', voice: false, createdAt: Date.now() }] },
  eli: { name: 'Eli Weiss', status: 'approved', late: false, answer: 'I finished the practice.', feedback: 'Great work!' },
};

const fixtureAssignments = [{
  id: 'fixture-homework-1',
  type: 'shorashim',
  title: 'Fictional Shorashim practice',
  details: 'Practice the assigned roots for five minutes.',
  assignedAt: Date.now() - 86400000 * 4,
  dueAt: Date.now() - 86400000,
  publicationState: 'published',
  counts: { assigned: 1, in_progress: 1, submitted: 1, approved: 1, returned: 0, missing: 2 },
  students: fixtureStudents,
}];

test('main staging landing links teachers to Homework @homework-ui', async ({ page }, testInfo) => {
  const watch = await watchPage(page);
  await page.goto(HOMEWORK_SITE + '/', { waitUntil: 'domcontentloaded' });
  const link = page.locator('#homeworkCenterCard');
  await expect(link).toHaveAttribute('href', 'assignment-center/teacher.html');
  await expect(link).toContainText('Homework & Assignments');
  // Reveal the sign-in-only section for this synthetic visual snapshot; no auth
  // state or Firebase data is changed by this fixture.
  await page.locator('#teacherToolsSection').evaluate(section => section.classList.remove('hidden'));
  await expect(link).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('homework-main-teacher-entry.png'), fullPage: true });
  expect(watch.productionRequests).toEqual([]);
});

test('fictional teacher sees distinct workload states and simple screens @homework-ui', async ({ page }, testInfo) => {
  const watch = await watchPage(page);
  await page.route('https://www.gstatic.com/firebasejs/**', route => route.abort()); await page.route('**/vendor/firebase/**', route => route.abort()); // pages load our own copy first now
  await page.addInitScript(() => {
    const user = {
      uid: 'fictional-ui-teacher',
      email: 'teacher.ui@fictional-staging.test',
      getIdToken: async () => 'fixture-only-not-a-firebase-token',
    };
    const authInstance = {
      currentUser: user,
      onAuthStateChanged(callback: (value: typeof user) => void) {
        setTimeout(() => callback(user), 0);
        return () => undefined;
      },
      signOut: async () => undefined,
      signInWithPopup: async () => undefined,
    };
    const authFactory: any = () => authInstance;
    authFactory.GoogleAuthProvider = function GoogleAuthProvider() {};
    const apps: any[] = [];
    const dbRef = () => ({
      once: async () => ({ val: () => null, exists: () => false }),
      set: async () => { throw new Error('The read-only Homework UI fixture blocks database writes.'); },
      update: async () => { throw new Error('The read-only Homework UI fixture blocks database writes.'); },
    });
    (window as any).firebase = {
      apps,
      initializeApp(options: any) { apps.push({ options }); },
      auth: authFactory,
      database() { return { ref: dbRef }; },
    };
  });
  await page.route('**/homeworkPortal', async route => {
    const request = route.request().postDataJSON();
    const result = request.action === 'authorizedClasses'
      ? { ok: true, classes: [{ id: 'TEST-ALEF', name: 'Fictional Test Class Alef' }] }
      : request.action === 'create'
        ? { ok: true, id: 'fixture-created-homework' }
      : { ok: true, students: fixtureStudents, assignments: fixtureAssignments };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(result) });
  });

  await page.goto(HOMEWORK_SITE + '/assignment-center/teacher.html?class=TEST-ALEF', { waitUntil: 'domcontentloaded' });
  await expectStagingIsolation(page);
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#cls')).toHaveValue('TEST-ALEF');
  await page.screenshot({ path: testInfo.outputPath('homework-teacher-home.png'), fullPage: true });

  await expect(page.getByRole('button', { name: /Create Assignment/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Check Assignments/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Reports/ })).toBeVisible();

  await page.getByRole('button', { name: /Preview Student View/ }).click();
  await expect(page.locator('#screenPreview')).toContainText('Fictional sample');
  await expect(page.locator('#fakeStudent button')).toHaveCount(2);
  await expect(page.locator('#fakeStudent button').first()).toBeDisabled();
  await expect(page.locator('#fakeStudent button').nth(1)).toBeDisabled();
  await page.locator('#screenPreview .backHome').click();

  await page.getByRole('button', { name: /Create Assignment/ }).click();
  await page.locator('#title').fill('Fictional guided assignment');
  await expect(page.locator('#createStep1')).toBeVisible();
  await expect(page.getByRole('button', { name: /Next: Choose students/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('homework-teacher-create.png'), fullPage: true });
  await page.getByRole('button', { name: /Next: Choose students/ }).click();
  await expect(page.locator('#createStep2')).toBeVisible();
  await page.getByRole('button', { name: /Next: Review before sharing/ }).click();
  await expect(page.locator('#createStep3')).toBeVisible();
  await expect(page.locator('#createPreview')).toContainText('Fictional guided assignment');
  await expect(page.getByRole('button', { name: /Save Draft/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Publish to Students/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('homework-teacher-review.png'), fullPage: true });
  await page.locator('#screenCreate > .screen-head .backHome').click();

  await page.getByRole('button', { name: /Check Assignments/ }).click();
  await expect(page.locator('#reviewList')).toContainText('Aviva Gold');
  await expect(page.locator('#reviewList')).toContainText('I practiced five minutes.');
  await expect(page.locator('#reviewList')).toContainText('Did I write this correctly?');
  await expect(page.locator('#reviewList')).toContainText('Record voice note');
  await expect(page.getByRole('button', { name: 'Approve work by Aviva Gold' })).toBeVisible();
  await page.locator('#screenCheck .backHome').click();

  await page.getByRole('button', { name: /^Reports/ }).click();
  await expect(page.locator('#reportSummary')).toHaveText('1 assignment · 1 student waiting for your check');
  const row = page.locator('#list .report-row').filter({ hasText: 'Fictional Shorashim practice' });
  await expect(row).toContainText('Homework');
  await expect(row).toContainText('2 of 4 students handed in');
  await expect(row).not.toContainText('Great work!');
  await page.screenshot({ path: testInfo.outputPath('homework-teacher-reports.png'), fullPage: true });
  await row.click();
  const detail = page.locator('#oneAssignment');
  await expect(detail).toContainText('1 approved · 1 waiting for your check · 2 students not done and past the due date');
  const rowFor = (name: string) => detail.locator('tbody tr').filter({ hasText: name });
  await expect(rowFor('Maya Levin')).toContainText('Not started');
  await expect(rowFor('Maya Levin')).toContainText('Past due');
  await expect(rowFor('Noam Cohen')).toContainText('Working on it');
  await expect(rowFor('Aviva Gold')).toContainText('Waiting for your check');
  await expect(rowFor('Eli Weiss')).toContainText('Done ✓');
  await expect(rowFor('Eli Weiss')).toContainText('Great work!');
  await page.screenshot({ path: testInfo.outputPath('homework-teacher-assignment-report.png'), fullPage: true });
  await rowFor('Eli Weiss').getByRole('button', { name: 'Eli Weiss', exact: true }).click();
  await expect(page.locator('#oneStudent')).toContainText('Done (approved): 1 of 1 assignment');

  expect(watch.productionRequests).toEqual([]);
  expect(watch.pageErrors).toEqual([]);
});

test('fictional student can read teacher feedback and send a private message @homework-ui', async ({ page }, testInfo) => {
  const watch = await watchPage(page);
  await page.addInitScript(() => {
    sessionStorage.setItem('b3Games_studentId', 'fictional-ui-student');
    sessionStorage.setItem('b3Games_studentName', 'Maya Levin');
    sessionStorage.setItem('b3Games_classPin', 'fixture-pin');
    sessionStorage.setItem('b3Games_studentClass', 'TEST-ALEF');
  });
  let sentText = '';
  const assignment = {
    id: 'fixture-homework-1', type: 'shorashim', title: 'Fictional Shorashim practice',
    details: 'Practice the assigned roots for five minutes.', status: 'in_progress', late: false,
    messages: [{ id: 'fixture-teacher-note', role: 'teacher', text: 'Try reading that line again.', voice: false, createdAt: Date.now() },
      { id: 'fixture-teacher-voice', role: 'teacher', text: '', voice: true, createdAt: Date.now() }],
  };
  await page.route('**/homeworkPortal', async route => {
    const request = route.request().postDataJSON();
    if (request.action === 'comment') sentText = request.text || '';
    const result = request.action === 'studentList'
      ? { ok: true, name: 'Maya Levin', assignments: [assignment], openCount: 1 }
      : request.action === 'voiceRead' ? { ok: true, voiceDataURL: 'data:audio/webm;base64,GkXfo0AgQoaBAUL3gQFC8oEA' }
      : { ok: true, message: { id: 'fixture-student-note', role: 'student', text: request.text || '', voice: false, createdAt: Date.now() } };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(result) });
  });
  await page.goto(HOMEWORK_SITE + '/assignment-center/student.html', { waitUntil: 'domcontentloaded' });
  await expectStagingIsolation(page);
  await expect(page.getByRole('tab', { name: /To Do/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Handed In/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Finished/ })).toBeVisible();
  const messages = page.getByRole('button', { name: /Read messages/ });
  await expect(messages).toBeVisible();
  await expect(page.locator('.conversation-content')).toBeHidden();
  await messages.click();
  await expect(page.locator('.conversation-content')).toBeVisible();
  await expect(page.locator('.conversation-content')).toContainText('Try reading that line again.');
  await expect(page.getByRole('button', { name: '▶ Play voice note' })).toBeVisible();
  await page.getByRole('tab', { name: /To Do/ }).click();
  await page.locator('.home-conversation textarea').fill('Thank you. I will try again!');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect.poll(() => sentText).toBe('Thank you. I will try again!');
  await page.screenshot({ path: testInfo.outputPath('homework-student-messages.png'), fullPage: true });
  expect(watch.productionRequests).toEqual([]);
  expect(watch.pageErrors).toEqual([]);
});
