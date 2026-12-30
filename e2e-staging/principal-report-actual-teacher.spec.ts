import { test, expect, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Principal reports: (1) an action counts for the one teacher who did it, not for every teacher of the class, and one with no known teacher
// counts once for the class; (2) Class Pointer opened / with boys / no boys / not known, with minutes only from the times that have a length.
// Staging preview only, fictional accounts, the run's OWN temporary class. It only ADDS two made-up teachers and this class to the fictional
// principal, and takes exactly those away at the end, also when it fails.
const SITE = String(process.env.FTT_PACTUAL_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_PACTUAL_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_PACTUAL_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_PACTUAL_SHOTS || path.join('staging-results', 'principal-report-actual-teacher');
fs.mkdirSync(SHOTS, { recursive: true });
const creds = loadCredentials();
const owner = creds?.adultAccounts.find(a => a.role === 'owner'), principal = creds?.adultAccounts.find(a => a.role === 'principal');
test.skip(!SITE || !CLASS || !owner || !principal, 'NOT VERIFIED: set FTT_PACTUAL_PREVIEW, FTT_PACTUAL_CLASS and the fictional credentials');
test.setTimeout(8 * 60 * 1000);

const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com', WS = 'b3Games/workspaces/b3-2026';
const token = () => process.env.ACCESS_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
async function patch(values: Record<string, unknown>) {
  const r = await fetch(`${DB}/.json?access_token=${encodeURIComponent(token())}`, { method: 'PATCH', body: JSON.stringify(values) });
  if (!r.ok) throw new Error('staging write failed ' + r.status);
}
async function read(p: string): Promise<any> { const r = await fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(token())}`); if (!r.ok) throw new Error('staging read failed ' + r.status); return r.json(); }
const slug = CLASS.toLowerCase().replace(/[^a-z0-9]+/g, '_'), ONE = 'spec_one_' + slug, TWO = 'spec_two_' + slug, U1 = 'uid_one_' + slug, U2 = 'uid_two_' + slug;
const THREE = 'spec_three_' + slug, U3 = 'uid_three_' + slug;
const shot = (p: Page, n: string) => p.screenshot({ path: path.join(SHOTS, n) });
const noPageScroll = async (p: Page, what: string) => expect(await p.evaluate(() => document.documentElement.scrollHeight - innerHeight), what + ' fits the screen').toBeLessThanOrEqual(2);
// The class is picked in the page header (one picker for the whole principal site).
const pickClass = async (p: Page, id: string) => { await p.locator('#pfPickBtn').click(); await p.locator(`#pfPickMenu [data-pick-class="${id}"]`).click(); };
const dash = async (p: Page) => { await expect(p.locator('#principalDashboard .pd-sentence')).not.toContainText('Loading', { timeout: 90000 }); await expect(p.locator('#pdGrid')).toBeVisible({ timeout: 90000 }); };
// Makes ONE read fail in this browser only (the address in sessionStorage.specFail), as when the database refuses it. Nothing on staging changes.
const canFail = (p: Page) => p.addInitScript(() => {
  let v: any;
  Object.defineProperty(window, 'B3PrincipalDashboard', { configurable: true, get: () => v, set: x => { v = { ...x, mount: (o: any) => x.mount({ ...o, db: { ref: (at: string) => at === sessionStorage.getItem('specFail') ? { once: () => Promise.reject(new Error('refused by the spec')) } : o.db.ref(at) } }) }; } });
});
// Refresh keeps the class he is on (issue 347), so the whole school is opened by its own address.
const wholeSchool = (p: Page) => p.goto(`${SITE}/teacher-home.html?pv=reports`, { waitUntil: 'domcontentloaded' });
const failRead = (p: Page, at: string) => p.evaluate(x => { if (x) sessionStorage.setItem('specFail', x); else sessionStorage.removeItem('specFail'); }, at);
const activityRow = (p: Page, name: string) => p.locator('[data-card="activity"] .pd-row', { hasText: name });

test('one teacher is credited, unknown stays unknown, and opened is apart from boys joined', async ({ browser }) => {
  const errors: string[] = [], pctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, timezoneId: 'America/New_York' });
  const pp = await pctx.newPage(); pp.on('pageerror', e => errors.push(String(e)));
  let undo: Record<string, unknown> | null = null;
  await canFail(pp);
  try {
    await signInAdult(pp, principal!, SITE);
    const who = await pp.evaluate(() => { const u = (window as any).firebase.auth().currentUser; return { uid: u.uid as string, email: String(u.email) }; });
    await pp.goto(`${SITE}/teacher-home.html?pv=reports`, { waitUntil: 'domcontentloaded' });
    await dash(pp);
    const key = await pp.evaluate(e => (window as any).B3SchoolScope.inviteKey(e), who.email);
    const record = (await read(`${WS}/teachers/${who.uid}`)) || {}, pid = record.inviteId || key, cls = (await read(`${WS}/classes/${CLASS}`)) || {};
    const className = String(cls.name || CLASS);
    // A second made-up class of this run where nothing was ever logged: a real, known empty one. Removed at the end with the rest.
    const empty = CLASS + '-EMPTY', emptyName = 'Spec Empty Class', emptyLog = `b3UsageLog/b3-2026/${empty}`;
    const M = 60000, t = Date.now(), log = `b3UsageLog/b3-2026/${CLASS}/`, P = `${WS}/teachers/${who.uid}`, ev = (by: string, at: number, s: string) => ({ tool: 'class-pointer', by, at, s });
    const teacher = (name: string) => ({ name, classIds: { [CLASS]: true } });
    const add: Record<string, unknown> = {
      [`${P}/classIds/${CLASS}`]: true, [`${P}/supervisedTeachers/${ONE}`]: teacher('Spec Rabbi One'), [`${P}/supervisedTeachers/${TWO}`]: teacher('Spec Rabbi Two'),
      [`${WS}/classes/${empty}`]: { name: emptyName, active: true, ...(cls.schoolId ? { schoolId: cls.schoolId } : {}), teacherIds: { [who.uid]: true, [U3]: true }, members: { ['spec_boy_' + slug]: { name: 'Spec Boy', active: true } } }, [`${P}/classIds/${empty}`]: true,
      [`${P}/supervisedTeachers/${THREE}`]: { name: 'Spec Rabbi Three', classIds: { [empty]: true } }, [`${WS}/teacherInvites/${pid}/staffSignIns/${THREE}`]: U3,
      [`${WS}/teacherInvites/${pid}/staffSignIns/${ONE}`]: U1, [`${WS}/teacherInvites/${pid}/staffSignIns/${TWO}`]: U2,
      [`${WS}/classes/${CLASS}/teacherIds/${who.uid}`]: true, [`${WS}/classes/${CLASS}/teacherIds/${U1}`]: true, [`${WS}/classes/${CLASS}/teacherIds/${U2}`]: true,
      [log + 'a1']: ev(U1, t - 40 * M, 'spec1'), [log + 'a2']: { tool: 'class-pointer-end', by: U1, at: t - 10 * M, st: t - 40 * M, s: 'spec1', n: 8, f: 'wb' },
      [log + 'b1']: ev(U1, t - 9 * M, 'spec2'), [log + 'b2']: { tool: 'class-pointer-end', by: U1, at: t - 8 * M, st: t - 9 * M, s: 'spec2', n: 0, f: '' },
      [log + 'c1']: ev('spec_nobody', t - 5 * M, 'spec3'), [log + 'd1']: { tool: 'class-activities', by: U1, at: t - 4 * M },
      [`b3Quiz/classes/${CLASS}/launches/spec_quiz`]: { classId: CLASS, createdAt: t - 3 * M, startedAt: t - 3 * M, started: false, hiddenFromList: true, quizSnapshot: { title: 'Spec quiz', questions: [] } }
    };
    undo = Object.fromEntries(Object.keys(add).map(k => [k, null]));
    await patch(add);

    // ---- Principal Dashboard
    await pp.reload({ waitUntil: 'domcontentloaded' });
    await dash(pp);
    await expect(activityRow(pp, 'Spec Rabbi One').locator('.pd-val')).toHaveText('3');   // opened twice + 1 Class Activities
    await expect(activityRow(pp, 'Spec Rabbi Two').locator('.pd-val')).toHaveText('0');   // same class, did nothing himself
    await expect(pp.locator('[data-card="notStarted"] li', { hasText: 'Spec Rabbi Two' })).toContainText('not sure: 2 with no teacher recorded');
    await expect(pp.locator('[data-card="notStarted"] li', { hasText: 'Spec Rabbi One' })).toHaveCount(0);
    // Read, and nothing there: a real zero.
    await expect(pp.locator('#pdSentence')).toContainText('This week: 1 of 3 teachers used sols.tools');
    await expect(activityRow(pp, 'Spec Rabbi Three').locator('.pd-val')).toHaveText('0');
    await expect(pp.locator('[data-card="notStarted"] li', { hasText: 'Spec Rabbi Three' })).toContainText(/none recorded since /);
    await expect(pp.locator('[data-card="notStarted"] li', { hasText: 'Spec Rabbi Three' })).not.toContainText(/not known|not sure/);
    await expect(pp.locator('[data-card="notStarted"] h3')).toHaveText('No named activity');
    await expect(pp.locator('#pdGrid')).not.toContainText(/not started|did not|not used/i);
    await expect(pp.locator('#pdGrid')).not.toContainText(/\blessons?\b/i);   // the "Live classes" button above does mean a running lesson
    await noPageScroll(pp, 'dashboard'); await shot(pp, '1-dashboard-only-the-real-teacher-is-credited.png');

    await pickClass(pp, CLASS);
    const used = (tool: string) => pp.locator('#pdView .pd-table').first().locator('tbody tr', { hasText: tool }).locator('td');
    await expect(used('Class Pointer').nth(1)).toHaveText('Spec Rabbi One (2), Teacher not recorded (1)');
    await expect(used('Class Pointer').nth(2)).toHaveText('3');
    await expect(used('Quiz Center').nth(1)).toHaveText('Teacher not recorded (1)');
    await expect(used('Quiz Center').nth(2)).toHaveText('1');
    await shot(pp, '2-class-each-action-once-and-by-whom.png');
    await pp.locator('[data-act="fulltable"]').click();
    const mine = pp.locator('#pdView tbody tr', { hasText: className });
    await expect(mine.filter({ hasText: 'Spec Rabbi One' }).locator('td').nth(3)).toHaveText('2');
    await expect(mine.filter({ hasText: 'Spec Rabbi Two' }).locator('td').nth(3)).toHaveText('0');
    await expect(mine.filter({ hasText: 'Teacher not recorded' }).locator('td').nth(3)).toHaveText('1');
    await shot(pp, '3-full-table-adds-up.png');
    await pp.locator('#pdBack').click();
    await expect(pp, 'Back keeps the class').toHaveURL(new RegExp('pc=' + CLASS));

    // ---- The same class, but its usage log cannot be read: not known, and the others keep their numbers.
    await failRead(pp, emptyLog); await wholeSchool(pp); await dash(pp);
    const partial = async (p: Page) => {
      await expect(p.locator('#pdSentence')).toContainText('This week: at least 1 of 3 teachers used sols.tools, 1 not known (last week not known).');
      await expect(p.locator('#principalDashboard .pd-status')).toContainText(`Could not be read: Class Pointer, Class Activities and games (${emptyName})`);
      await expect(activityRow(p, 'Spec Rabbi One').locator('.pd-val')).toHaveText('3');
      await expect(activityRow(p, 'Spec Rabbi Two').locator('.pd-val')).toHaveText('0');
      await expect(activityRow(p, 'Spec Rabbi Three').locator('.pd-val')).toHaveText('—');
      await expect(p.locator('[data-card="notStarted"] li', { hasText: 'Spec Rabbi Three' })).toContainText(`not known: ${emptyName} could not be read`);
    };
    await partial(pp);
    for (const [w, h] of [[1366, 768], [1280, 720], [1024, 768]]) {
      await pp.setViewportSize({ width: w, height: h }); await noPageScroll(pp, `one class unread ${w}`);
      expect(await pp.locator('#principalDashboard .pd-row > .nm, #principalDashboard .pd-row > .pd-val').evaluateAll(a => a.filter((e, i) => i % 2 && e.getBoundingClientRect().left < a[i - 1].getBoundingClientRect().right - 1).length), `names and numbers apart at ${w}`).toBe(0);
      await shot(pp, `8-one-class-could-not-be-read-${w}.png`);
    }
    await pp.setViewportSize({ width: 1366, height: 768 });
    // Class and dates stay through the drill-down and Back.
    await pp.locator('[data-act="period"][data-id="last30"]').click();
    await pickClass(pp, empty);
    await expect(used('Class Pointer').nth(2)).toHaveText('Not known'); await expect(used('Quiz Center').nth(2)).toHaveText('0');
    await shot(pp, '9-unread-class-is-not-known.png');
    await pp.locator('[data-act="fulltable"]').click();
    await expect(pp.locator('#pdView')).toContainText('Full table · the last 30 days');
    await expect(pp.locator('#pdView tbody tr', { hasText: 'Spec Rabbi Three' }).locator('td').nth(3)).toHaveText('Not known');
    await pp.locator('#pdBack').click();
    await expect(pp).toHaveURL(new RegExp('pc=' + empty));
    await expect(pp.locator('[data-act="period"][data-id="last30"]')).toHaveAttribute('aria-pressed', 'true');
    await failRead(pp, '');

    // ---- One sign-in saved for two teachers: neither is credited, the class keeps its count, and the page says so.
    const signInTwo = `${WS}/teacherInvites/${pid}/staffSignIns/${TWO}`;
    await patch({ [signInTwo]: U1 });
    await wholeSchool(pp); await dash(pp);
    await expect(pp.locator('#principalDashboard .pd-status')).toContainText('One sign-in is linked to Spec Rabbi One and Spec Rabbi Two');
    for (const n of ['One', 'Two']) await expect(activityRow(pp, 'Spec Rabbi ' + n).locator('.pd-val')).toHaveText('0');
    await shot(pp, '10-one-sign-in-two-teachers.png');
    await pickClass(pp, CLASS);
    await expect(used('Class Pointer').nth(1)).toHaveText('Teacher not recorded (3)');
    await patch({ [signInTwo]: U2 });

    // ---- School usage report, Class Pointer
    await pp.goto(`${SITE}/school-usage-report/index.html?showTestClasses=1`, { waitUntil: 'domcontentloaded' });
    await expect(pp.locator('#status')).toContainText(/\d+ classes, \d+ students/, { timeout: 180000 });
    await pp.locator('#nav [data-page="teaching"]').click();
    const row = pp.locator('#table-teaching tbody tr', { has: pp.locator(`.rowbtn[data-arg='"${CLASS}"']`) }), cell = row.locator('td');
    await expect(cell.nth(2)).toHaveText('331 min (2 of 3 timed)');          // 3 opened, 31 minutes from 2 of them
    await expect(cell.nth(3)).toHaveText('11 no boys · 1 not known');        // 1 with boys
    await expect(row.locator('.clip').last()).toHaveAttribute('title', 'Spec Rabbi One (2), Not recorded (1)');
    for (const [w, h] of [[1366, 768], [1280, 720], [1024, 768]]) {
      await pp.setViewportSize({ width: w, height: h });
      await noPageScroll(pp, `Class Pointer ${w}`);
      expect(await pp.locator('#table-teaching').evaluate(e => e.scrollWidth - e.clientWidth), `table fits at ${w}`).toBeLessThanOrEqual(1);
      expect(await pp.locator('#panel .stathint').evaluateAll(a => a.filter(e => e.scrollWidth - e.clientWidth > 1).map(e => e.textContent)), `nothing cut off at ${w}`).toEqual([]);
      await shot(pp, `4-class-pointer-${w}.png`);
    }
    await pp.setViewportSize({ width: 1366, height: 768 });
    await row.click();
    await expect(pp.locator('#drawer')).toContainText('did boys join?');
    await shot(pp, '5-class-panel.png');
    await pp.keyboard.press('Escape');

    // Teachers with nothing in their name: said as "no named use", with what has no teacher recorded.
    await pp.locator('#panel .seg button', { hasText: 'No named use' }).click();
    await expect(pp.locator('#panel .seg')).not.toContainText('Did not');
    await expect(pp.locator('#noNamedNote')).toContainText(/Not sure: \d+ times? had no teacher recorded, so one of these may have opened it/);
    for (const n of ['Two', 'Three']) await expect(pp.locator('#teacherList')).toContainText('Spec Rabbi ' + n);
    await expect(pp.locator('#teacherList')).not.toContainText('Spec Rabbi One');
    for (const [w, h] of [[1366, 768], [1280, 720], [1024, 768]]) {
      await pp.setViewportSize({ width: w, height: h }); await noPageScroll(pp, `no named use ${w}`);
      expect(await pp.locator('#panel .seg button, #noNamedNote').evaluateAll(a => a.filter(e => e.scrollWidth - e.clientWidth > 1 || e.getBoundingClientRect().right > innerWidth).length), `labels whole at ${w}`).toBe(0);
      await shot(pp, `12-no-named-use-${w}.png`);
    }
    await pp.setViewportSize({ width: 1366, height: 768 });
    await pp.locator('#panel .seg button', { hasText: 'Used it' }).click();

    // From the teacher to his own times, then by whether boys joined.
    await pp.locator('#teacherList .rowbtn', { hasText: 'Spec Rabbi One' }).click();
    const times = pp.locator('#table-lessons tbody tr');
    await expect(times).toHaveCount(2);
    await expect(times.filter({ hasText: 'Not recorded' })).toHaveCount(0);
    await noPageScroll(pp, 'his own times'); await shot(pp, '6a-activity-log-one-teacher.png');
    await pp.locator('#set-activityTeacher').selectOption('all');
    await pp.locator('#set-activityClass').selectOption(CLASS);
    await expect(times).toHaveCount(3);
    await noPageScroll(pp, 'activity log'); await shot(pp, '6-activity-log-every-time.png');
    for (const [kind, words] of [['withBoys', '30 min'], ['noBoys', '1 min'], ['notKnown', 'Not known']]) {
      await pp.locator('#set-activityKind').selectOption(kind);
      await expect(times).toHaveCount(1); await expect(times).toContainText(words);
    }

    // ---- The owner viewing as the principal sees the same names.
    const octx = await browser.newContext({ viewport: { width: 1366, height: 768 }, timezoneId: 'America/New_York' }), op = await octx.newPage(); op.on('pageerror', e => errors.push(String(e)));
    await canFail(op);
    await signInAdult(op, owner!, SITE);
    await op.goto(`${SITE}/teacher-home.html`, { waitUntil: 'domcontentloaded' });
    await op.waitForFunction(() => !!(window as any).B3TeacherPreview && !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 60000 });
    const href = await op.evaluate(async email => {
      const w = window as any, list = await w.B3TeacherPreview.list(w.firebase.database(), 'b3-2026', { authorized: true, role: 'admin' }, w.firebase.auth().currentUser.uid);
      const x = list.filter((y: any) => String(y.email).toLowerCase() === email.toLowerCase()).find((y: any) => y.accountType === 'principal');
      return x ? 'teacher-home.html?previewTeacher=' + encodeURIComponent(x.id) + '&previewType=' + x.type + '&pv=reports' : '';
    }, principal!.email);
    expect(href).not.toBe('');
    await op.goto(`${SITE}/${href}`, { waitUntil: 'domcontentloaded' });
    await dash(op);
    await expect(activityRow(op, 'Spec Rabbi One').locator('.pd-val')).toHaveText('3');
    await expect(activityRow(op, 'Spec Rabbi Two').locator('.pd-val')).toHaveText('0');
    await shot(op, '7-owner-view-as-principal-same-numbers.png');
    // Only that principal's classes, and the same "not known".
    const options = async (p: Page) => { await p.locator('#pfPickBtn').click(); const ids = await p.locator('#pfPickMenu [data-pick-class]').evaluateAll(a => a.map(o => (o as HTMLElement).dataset.pickClass || '').filter(id => id !== 'all').sort()); await p.keyboard.press('Escape'); return ids; };
    expect(await options(op)).toEqual(Object.keys((await read(`${P}/classIds`)) || {}).filter(id => id !== '*').sort());
    await failRead(op, emptyLog); await op.reload({ waitUntil: 'domcontentloaded' }); await dash(op); await partial(op);
    await shot(op, '11-owner-view-as-one-class-could-not-be-read.png'); await failRead(op, '');
    await op.goto(`${SITE}/school-usage-report/index.html${href.slice(href.indexOf('?'))}&showTestClasses=1`, { waitUntil: 'domcontentloaded' });
    await expect(op.locator('#status')).toContainText(/\d+ classes, \d+ students/, { timeout: 180000 });
    await op.locator('#nav [data-page="teaching"]').click();
    await expect(op.locator('#table-teaching tbody tr', { has: op.locator(`.rowbtn[data-arg='"${CLASS}"']`) }).locator('.clip').last()).toHaveAttribute('title', 'Spec Rabbi One (2), Not recorded (1)');
    await octx.close();
    expect(errors, 'page errors').toEqual([]);
  } catch (e) {
    await shot(pp, 'FAILED-before-cleanup.png').catch(() => {});   // the cleanup below takes the classes away, so a later picture shows the page loading again
    throw e;
  } finally {
    if (undo) await patch(undo);
    await pctx.close();
  }
});
