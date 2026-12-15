import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// School usage report, the PRINCIPAL's view: the owner's lesson shows the owner's name. The page used to guess from the class lists and
// credited the owner's lessons to another teacher of the same classes.
// Staging preview only, fictional accounts, the run's OWN temporary class. The fictional owner adds an "other teacher" who has exactly this
// class and whom the principal supervises, then opens Owner Admin, which saves the sign-in ids (staffSignIns) on the principal's invitation.
// The principal's own records are put back at the end.
const SITE = String(process.env.FTT_PNAMES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PNAMES_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_PNAMES_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_PNAMES_SHOTS || path.join('staging-results', 'school-usage-report-principal-names');
fs.mkdirSync(SHOTS, { recursive: true });
const creds = loadCredentials();
const owner = creds?.adultAccounts.find(a => a.role === 'owner'), principal = creds?.adultAccounts.find(a => a.role === 'principal');
const WS = 'b3Games/workspaces/b3-2026';
const OTHER = 'spec_other_' + CLASS.toLowerCase().replace(/[^a-z0-9]+/g, '_');
test.skip(!SITE || !CLASS || !owner || !principal, 'NOT VERIFIED: set FTT_PNAMES_PREVIEW, FTT_PNAMES_CLASS and the fictional credentials');
test.setTimeout(8 * 60 * 1000);
const read = (p: Page, at: string) => p.evaluate(async a => (await (window as any).firebase.database().ref(a).once('value')).val(), at);
const write = (p: Page, at: string, v: unknown) => p.evaluate(async ([a, val]) => { await (window as any).firebase.database().ref(a as string).set(val); }, [at, v] as const);

test('the principal sees the owner named on the owner\'s lesson, not another teacher', async ({ browser }) => {
  const octx = await browser.newContext({ viewport: { width: 1366, height: 768 } }), pctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const op = await octx.newPage(), pp = await pctx.newPage();
  const notes: string[] = [];
  op.on('console', m => { if (/warn|error/.test(m.type())) notes.push(m.text().slice(0, 300)); });
  op.on('dialog', d => d.accept().catch(() => undefined));
  let restore: (() => Promise<void>) | null = null;
  try {
    await signInAdult(op, owner!, SITE); await signInAdult(pp, principal!, SITE);
    const ownerUid = await op.evaluate(() => (window as any).firebase.auth().currentUser.uid), pUid = await pp.evaluate(() => (window as any).firebase.auth().currentUser.uid);
    const record: any = await read(op, `${WS}/teachers/${pUid}`), invites: any = await read(op, WS + '/teacherInvites');
    const pid = (record && record.inviteId && invites[record.inviteId] && record.inviteId) || Object.keys(invites).find(id => String(invites[id]?.email || '').toLowerCase() === principal!.email.toLowerCase())!;
    expect(pid, 'the fictional principal has an invitation').toBeTruthy();
    const before = invites[pid];
    restore = async () => {
      await op.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
      await op.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 60000 });
      await write(op, `${WS}/teacherInvites/${pid}`, before); await write(op, `${WS}/teachers/${pUid}`, record);
      await write(op, `${WS}/classes/${CLASS}/teacherIds/${pUid}`, null); await write(op, `${WS}/teacherInvites/${OTHER}`, null);
    };
    await write(op, `${WS}/teacherInvites/${OTHER}`, { name: 'Test Other Teacher', email: OTHER + '@funtorahtools-staging.test', active: true, role: 'teacher', schoolId: before.schoolId || 'test_school', classIds: { [CLASS]: true } });
    // The staging fixture marks only the principal's teacher record as a principal; on the live site the invitation is marked too.
    await write(op, `${WS}/teacherInvites/${pid}`, { ...before, accountType: 'principal', claimedUid: pUid, supervisedTeacherIds: { [OTHER]: true } });
    await write(op, `${WS}/classes/${CLASS}/teacherIds/${ownerUid}`, true);
    await op.evaluate(async ([c, by]) => { const fb = (window as any).firebase; await fb.database().ref('b3UsageLog/b3-2026/' + c).push({ tool: 'class-pointer', by, at: fb.database.ServerValue.TIMESTAMP, s: 'spec_owner' }); }, [CLASS, ownerUid]);

    // Owner Admin saves the ids when it opens.
    await op.goto(`${SITE}/owner-admin.html`, { waitUntil: 'domcontentloaded' });
    await op.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 60000 });
    await expect.poll(async () => Object.values((await read(op, `${WS}/teacherInvites/${pid}/staffSignIns`)) || {}), { message: 'Owner Admin saved the ids', timeout: 90000, intervals: [1500] }).toContain(ownerUid);
    console.log('Owner Admin notes: ' + notes.join(' | '));
    const after: any = await read(op, `${WS}/teacherInvites/${pid}`);
    for (const v of Object.values(after.staffSignIns)) expect(typeof v, 'ids only').toBe('string');

    await pp.goto(`${SITE}/school-usage-report/index.html?showTestClasses=1`, { waitUntil: 'domcontentloaded' });
    await expect(pp.locator('#app')).toBeVisible({ timeout: 90000 });
    await expect(pp.locator('#status')).toContainText(/\d+ classes, \d+ students/, { timeout: 180000 });
    const card = pp.locator(`#kpGrid .ccard[data-class="${CLASS}"]`), ownerName = await pp.evaluate(() => (window as any).B3SchoolScope.OWNER_NAME);
    await expect(card).toContainText('1 lesson this week');
    await expect(card.locator('.tm')).toHaveCount(1);
    await expect(card.locator('.tm')).toContainText(ownerName);
    await expect(card.locator('.nr')).toHaveCount(0);
    await expect(pp.locator('#kpSide .trow', { hasText: ownerName })).toHaveCount(1);
    await expect(pp.locator('#kpSide .trow', { hasText: 'Test Other Teacher' })).toHaveCount(0);
    await card.scrollIntoViewIfNeeded();
    await pp.screenshot({ path: path.join(SHOTS, '1-principal-sees-owner-name.png') });
  } finally {
    if (restore) await restore();
    await octx.close(); await pctx.close();
  }
});
