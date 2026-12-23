import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// School usage report: a lesson started by the owner shows the owner's name (it said "teacher not recorded"), and so does a lesson by a
// teacher who is not assigned to the class now. A sign-in nobody knows still says "teacher not recorded" (never guessed).
// Staging preview only, fictional accounts, the run's OWN temporary class. Everything is written by the signed-in fictional owner:
// a "Me" invitation for this class (removed at the end) and a real Class Pointer lesson opened by the owner.
//   FTT_WHO_PREVIEW=<preview url> FTT_WHO_CLASS=<class id> FTT_STAGING_CREDENTIALS_FILE=<fictional creds>
const SITE = String(process.env.FTT_WHO_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_WHO_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_WHO_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_WHO_SHOTS || path.join('staging-results', 'school-usage-report-who-taught');
fs.mkdirSync(SHOTS, { recursive: true });
const creds = loadCredentials();
const owner = creds?.adultAccounts.find(a => a.role === 'owner');
const WS = 'b3Games/workspaces/b3-2026';
const ME = 'spec_me_' + CLASS.toLowerCase().replace(/[^a-z0-9]+/g, '_');
test.skip(!SITE || !CLASS || !owner, 'NOT VERIFIED: set FTT_WHO_PREVIEW, FTT_WHO_CLASS and the fictional credentials');
test.setTimeout(8 * 60 * 1000);

const plain = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const read = (p: Page, at: string) => p.evaluate(async a => (await (window as any).firebase.database().ref(a).once('value')).val(), at);
const write = (p: Page, at: string, v: unknown) => p.evaluate(async ([a, val]) => { await (window as any).firebase.database().ref(a as string).set(val); }, [at, v] as const);
const logLesson = (p: Page, by: string, s: string) => p.evaluate(async ([c, b, id]) => {
  const fb = (window as any).firebase; await fb.database().ref('b3UsageLog/b3-2026/' + c).push({ tool: 'class-pointer', by: b, at: fb.database.ServerValue.TIMESTAMP, s: id });
}, [CLASS, by, s]);

test('lessons started by the owner and by a cover teacher show who taught them', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage(), errors: string[] = [];
  page.on('dialog', d => d.accept().catch(() => undefined));
  try {
    await signInAdult(page, owner!, SITE);
    const uid = await page.evaluate(() => (window as any).firebase.auth().currentUser.uid);
    const invites: any = (await read(page, WS + '/teacherInvites')) || {};
    // A teacher with a linked sign-in who is NOT assigned to this class now.
    const cover = Object.keys(invites).find(id => invites[id] && invites[id].claimedUid && invites[id].claimedUid !== uid && invites[id].active !== false && invites[id].accountType !== 'principal' && invites[id].name && !(invites[id].classIds || {})[CLASS]);
    expect(cover, 'staging has a fictional teacher with a linked sign-in').toBeTruthy();
    await write(page, `${WS}/teacherInvites/${ME}`, { name: 'Me', email: owner!.email, active: true, schoolId: 'test_school', classIds: { [CLASS]: true } });

    // A real lesson, opened by the owner.
    await page.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
    const events = async () => Object.values((await read(page, 'b3UsageLog/b3-2026/' + CLASS)) || {}) as any[];
    await expect.poll(async () => (await events()).filter(e => e.tool === 'class-pointer' && e.by === uid).length, { timeout: 90000, intervals: [1000] }).toBe(1);
    await page.screenshot({ path: path.join(SHOTS, '1-owner-starts-a-lesson.png') });
    await logLesson(page, invites[cover!].claimedUid, 'spec_cover');

    page.on('pageerror', e => errors.push(String(e)));
    const openReport = async () => {
      await page.goto(`${SITE}/school-usage-report/index.html?showTestClasses=1`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#app')).toBeVisible({ timeout: 90000 });
      await page.locator('#fSchool').selectOption('test_school');
      await expect(page.locator('#status')).toContainText(/\d+ classes, \d+ students/, { timeout: 180000 });
      await page.locator('#nav [data-page="teaching"]').click();
      return page.locator('#table-teaching tbody tr', { has: page.locator(`.rowbtn[data-arg='"${CLASS}"']`) });
    };
    let card = await openReport();
    const ownerName = await page.evaluate(() => (window as any).B3SchoolScope.teacherDisplayName('', 'Me'));
    const cover1 = invites[cover!].name, taught = (r: any) => r.locator('.clip').last();
    await expect(taught(card)).toHaveAttribute('title', new RegExp(plain(ownerName) + ' \\(1\\)'));
    await expect(taught(card)).toHaveAttribute('title', new RegExp(plain(cover1) + ' \\(1\\)'));
    await expect(taught(card)).not.toHaveAttribute('title', /Not recorded/);
    await expect(page.locator('#teacherList .leaderrow', { hasText: ownerName })).toHaveCount(1);
    await page.screenshot({ path: path.join(SHOTS, '2-report-names-owner-and-cover.png') });
    await page.locator('#nav [data-page="activity"]').click();
    await page.locator('#set-activityClass').selectOption(CLASS);
    await expect(page.locator('#table-lessons tbody tr')).toHaveCount(2);
    await expect(page.locator('#table-lessons tbody tr', { hasText: ownerName })).toHaveCount(1);
    await expect(page.locator('#table-lessons tbody tr', { hasText: cover1 })).toHaveCount(1);
    await page.screenshot({ path: path.join(SHOTS, '3-class-lessons-name-each-teacher.png') });

    await logLesson(page, 'spec_unknown_teacher', 'spec_unknown');
    card = await openReport();
    await expect(taught(card)).toHaveAttribute('title', /Not recorded \(1\)/);
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await write(page, `${WS}/teacherInvites/${ME}`, null).catch(e => console.log('cleanup of the spec invitation failed: ' + e));
    await ctx.close();
  }
});
