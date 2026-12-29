import { test, expect, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Activity History: work saved once for a boy who is in two classes is listed and counted once; different tries stay apart; the class and date
// filters still work; a teacher sees only their own class and is never told the name of another; work that could not be read is not known, not zero.
// Staging preview only, fictional accounts, made-up boys, the run's OWN temporary class plus a second one made here. Everything added is removed at
// the end, also when it fails.
const SITE = String(process.env.FTT_AHONE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_AHONE_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_AHONE_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_AHONE_SHOTS || path.join('staging-results', 'activity-history-one-record');
fs.mkdirSync(SHOTS, { recursive: true });
const creds = loadCredentials();
const owner = creds?.adultAccounts.find(a => a.role === 'owner'), teacher = creds?.adultAccounts.find(a => a.role === 'teacher');
test.skip(!SITE || !CLASS || !owner || !teacher, 'NOT VERIFIED: set FTT_AHONE_PREVIEW, FTT_AHONE_CLASS and the fictional credentials');
test.setTimeout(6 * 60 * 1000);

const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com', WS = 'b3Games/workspaces/b3-2026';
const token = () => process.env.ACCESS_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
async function patch(values: Record<string, unknown>) {
  const r = await fetch(`${DB}/.json?access_token=${encodeURIComponent(token())}`, { method: 'PATCH', body: JSON.stringify(values) });
  if (!r.ok) throw new Error('staging write failed ' + r.status);
}
async function read(p: string): Promise<any> { const r = await fetch(`${DB}/${p}.json?access_token=${encodeURIComponent(token())}`); if (!r.ok) throw new Error('staging read failed ' + r.status); return r.json(); }

const slug = CLASS.toLowerCase().replace(/[^a-z0-9]+/g, '_'), TWOCLASS = 'spec_two_' + slug, ONECLASS = 'spec_one_' + slug, SECOND = CLASS + '-SECOND', SECOND_NAME = 'Spec Second Class';
const attempts = (sid: string) => `posukPractice/attempts/${sid}`;
const shot = (p: Page, n: string) => p.screenshot({ path: path.join(SHOTS, n) });
const cell = (p: Page, sid: string, tool: string) => p.locator(`td.cell[data-student="${sid}"][data-tool="${tool}"]`);
const total = (p: Page, sid: string) => p.locator(`#gridBody tr:has(td.name[data-student="${sid}"]) td`).last();
const listed = (p: Page) => p.locator('#rows tr.row');
const open = async (p: Page, q = '') => { await p.goto(`${SITE}/activity-history/index.html${q}`, { waitUntil: 'domcontentloaded' }); await expect(p.locator('#gridBody tr').first()).toBeVisible({ timeout: 120000 }); };
// Makes reads of ONE address fail in this browser only (sessionStorage.specFail), as when the database refuses it. Nothing on staging changes.
const canFail = (p: Page) => p.addInitScript(() => {
  let v: any;
  Object.defineProperty(window, 'ActivityHistoryCore', { configurable: true, get: () => v, set: x => {
    v = x; const proto = (window as any).firebase.database.Reference.prototype, once = proto.once;
    // A whole class that breaks while loading: sessionStorage.specClassFail = its id.
    const rows = v.chazaraRows; v.chazaraRows = (who: any, ev: any) => { if (sessionStorage.getItem('specClassFail') === who.classId) throw new Error('class refused by the spec'); return rows(who, ev); };
    proto.once = function (...a: any[]) { const at = sessionStorage.getItem('specFail'); return at && String(this).endsWith('/' + at) ? Promise.reject(new Error('refused by the spec')) : once.apply(this, a); };
  } });
});

test('a boy in two classes: each saved record once, filters and access kept, unread is not zero', async ({ browser }) => {
  const errors: string[] = [], size = { viewport: { width: 1366, height: 768 }, timezoneId: 'America/New_York' };
  const octx = await browser.newContext(size), tctx = await browser.newContext(size), p = await octx.newPage(), tp = await tctx.newPage();
  for (const x of [p, tp]) { x.on('pageerror', e => errors.push(String(e))); x.setDefaultTimeout(45000); }
  await canFail(p); await canFail(tp);
  let undo: Record<string, unknown> | null = null;
  try {
    await signInAdult(tp, teacher!, SITE);
    const uid = await tp.evaluate(() => (window as any).firebase.auth().currentUser.uid as string);
    const cls = (await read(`${WS}/classes/${CLASS}`)) || {}, className = String(cls.name || CLASS), t = Date.now(), MIN = 60000, OLD = t - 40 * 86400000;
    const day = new Date(t - 5 * MIN).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const try_ = (at: number) => ({ timestamp: at, hebrewScore: 90 });
    const chz = (posuk: number, saved?: string) => ({ reviewApplied: true, perek: 97, posuk, createdAt: t - 5 * MIN, ...(saved ? { workspaceClassId: saved } : {}) });
    // Two classes with their own quizzes that happen to have the same id, and no class saved in them: two different quizzes.
    const quiz = (id: string, title: string) => ({ [`b3Quiz/classes/${id}/launches/same-local-id`]: { startedAt: t - 6 * MIN, endedAt: t - 4 * MIN, quizSnapshot: { title, questions: [{ q: 'Question', choices: ['a', 'b'], correctIndex: 0 }] } },
      [`b3Quiz/classes/${id}/responses/same-local-id/${TWOCLASS}`]: { 0: { choiceIndex: 0, correct: true, submittedAt: t - 5 * MIN } } });
    const add: Record<string, unknown> = {
      ...quiz(CLASS, 'Spec Quiz First'), ...quiz(SECOND, 'Spec Quiz Second'),
      [`${WS}/classes/${CLASS}/members/${TWOCLASS}`]: { name: 'Spec Boy Two Classes', active: true }, [`${WS}/classes/${CLASS}/members/${ONECLASS}`]: { name: 'Spec Boy One Class', active: true },
      [`${WS}/classes/${SECOND}`]: { name: SECOND_NAME, active: true, ...(cls.schoolId ? { schoolId: cls.schoolId } : {}), ...(cls.toolGrants ? { toolGrants: cls.toolGrants } : {}), members: { [TWOCLASS]: { name: 'Spec Boy Two Classes', active: true } } },
      // Two tries of the same posuk at the very same time, and an older one: three different tries.
      [attempts(TWOCLASS)]: { '97_1': { tryA: try_(t - 5 * MIN), tryB: try_(t - 5 * MIN) }, '97_2': { tryA: try_(OLD) } },
      [attempts(ONECLASS)]: { '97_1': { tryA: try_(t - 5 * MIN) } },
      [`posukPractice/chazara/events/${TWOCLASS}`]: { e1: chz(1, SECOND), e2: chz(2) },
      [`rashiLetters/progress/${TWOCLASS}`]: { name: 'Spec Boy Two Classes', lastActive: t - 5 * MIN, currentUnitIndex: 0 },
      [`studentRewards/chayusDaily/${TWOCLASS}/${day}`]: { countedSeconds: 600, awardedLevel: 2 },
      [`${WS}/teachers/${uid}/classIds/${CLASS}`]: true, [`${WS}/classes/${CLASS}/teacherIds/${uid}`]: true,
      [`${WS}/teacherStudentIndex/${uid}/${TWOCLASS}`]: true, [`${WS}/teacherStudentIndex/${uid}/${ONECLASS}`]: true
    };
    undo = Object.fromEntries(Object.keys(add).map(k => [k, null]));
    await patch(add);

    // ---- Owner, every class: each saved record once.
    await signInAdult(p, owner!, SITE);
    await open(p);
    await p.locator('#fClass').selectOption('');
    await expect(cell(p, TWOCLASS, 'posuk')).toHaveText('2');   // this week: the two tries made at the same moment stay two
    await expect(cell(p, TWOCLASS, 'chazara')).toHaveText('2');
    await expect(cell(p, TWOCLASS, 'rashi')).toHaveText('1');
    await expect(cell(p, TWOCLASS, 'chayus')).toHaveText('1');
    await expect(cell(p, TWOCLASS, 'quiz')).toHaveText('2');
    await expect(total(p, TWOCLASS)).toHaveText('8');
    await expect(cell(p, ONECLASS, 'posuk')).toHaveText('1');
    await total(p, TWOCLASS).scrollIntoViewIfNeeded(); await shot(p, '1-owner-all-classes-each-record-once.png');
    await cell(p, TWOCLASS, 'chayus').hover();
    await expect(p.locator('#cellPop')).toContainText('+2 points');
    await expect(p.locator('#cellPop li')).toHaveCount(1);
    await p.mouse.move(5, 5);

    // The list: the class is named only when it was saved with the work.
    await cell(p, TWOCLASS, 'chazara').click();
    await expect(listed(p)).toHaveCount(2);
    await expect(listed(p).filter({ hasText: 'Perek 97:1' }).locator('td').nth(1)).toHaveText(SECOND_NAME);
    await expect(listed(p).filter({ hasText: 'Perek 97:2' }).locator('td').nth(1)).toContainText('Class not recorded');
    await expect(listed(p).filter({ hasText: 'Perek 97:2' }).locator('td').nth(1)).toContainText('Boy is in: ');
    await listed(p).filter({ hasText: 'Perek 97:2' }).click();
    await expect(p.locator('tr.detail')).toContainText('No class was saved with this');
    await shot(p, '2-class-named-only-when-saved.png');

    await p.locator('#crumbs button[data-go="all"]').click();
    await cell(p, TWOCLASS, 'quiz').click();
    await expect(listed(p)).toHaveCount(2);
    await expect(listed(p).filter({ hasText: 'Spec Quiz First' }).locator('td').nth(1)).toHaveText(className);
    await expect(listed(p).filter({ hasText: 'Spec Quiz Second' }).locator('td').nth(1)).toHaveText(SECOND_NAME);
    await shot(p, '2b-same-quiz-id-two-classes.png');

    // ---- Filters: either class still lists his work once, and the dates still narrow it.
    await p.locator('#crumbs button[data-go="all"]').click();
    // The owner's list has only the classes they teach until "All school classes" is chosen.
    const all = p.locator('#fClass option', { hasText: 'All school classes' });
    if (await all.count()) await p.locator('#fClass').selectOption({ label: 'All school classes' });
    for (const id of [CLASS, SECOND]) {
      await p.locator('#fClass').selectOption(id);
      await expect(cell(p, TWOCLASS, 'posuk')).toHaveText('2');
      await expect(cell(p, TWOCLASS, 'chazara')).toHaveText('2');
      await expect(cell(p, TWOCLASS, 'quiz')).toHaveText('1');
      await expect(cell(p, ONECLASS, 'posuk')).toHaveCount(id === CLASS ? 1 : 0);
    }
    await shot(p, '3-one-class-chosen.png');
    await p.locator('#periods button[data-p="all"]').click();
    await expect(cell(p, TWOCLASS, 'posuk')).toHaveText('3');
    await p.locator('#periods button[data-p="week"]').click();
    await expect(cell(p, TWOCLASS, 'posuk')).toHaveText('2');

    // ---- One boy's Posuk Practice cannot be read: not known, and the other boy and tools keep their numbers.
    await p.evaluate(x => sessionStorage.setItem('specFail', x), attempts(TWOCLASS));
    await open(p, `?class=${CLASS}`);
    await expect(cell(p, TWOCLASS, 'posuk')).toHaveText('?');
    await expect(total(p, TWOCLASS)).toHaveText('5+');
    await expect(cell(p, ONECLASS, 'posuk')).toHaveText('1');
    await expect(cell(p, TWOCLASS, 'chazara')).toHaveText('2');
    await expect(p.locator('#cards [data-tool="posuk"] .tc')).toContainText('1+');
    await expect(p.locator('#status')).toContainText('Posuk Practice');
    await expect(p.locator('#status')).toContainText('This is not known, not zero');
    for (const [w, h] of [[1366, 768], [1280, 720], [1024, 768]]) {
      await p.setViewportSize({ width: w, height: h });
      await expect(p.locator('header .sub')).toBeVisible();
      expect(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), `no side scroll at ${w}`).toBeLessThanOrEqual(1);
      await shot(p, `4-not-read-is-not-zero-${w}.png`);
    }
    await p.evaluate(() => sessionStorage.removeItem('specFail'));

    // ---- A whole class breaks: its boys stay, all of it not known, and the other class keeps its numbers.
    await p.setViewportSize(size.viewport);
    await p.evaluate(x => sessionStorage.setItem('specClassFail', x), CLASS);
    await open(p, `?class=${CLASS}`);
    for (const tool of ['posuk', 'chazara', 'rashi', 'chayus', 'quiz']) await expect(cell(p, ONECLASS, tool)).toHaveText('?');
    await expect(total(p, ONECLASS)).toHaveText('?');
    await expect(p.locator('#cards [data-tool="posuk"] .tc')).toHaveText('Not known');
    await expect(p.locator('#status')).toContainText(className + ' could not be loaded');
    await shot(p, '4b-whole-class-not-read.png');
    if (await all.count()) await p.locator('#fClass').selectOption({ label: 'All school classes' });
    await p.locator('#fClass').selectOption(SECOND);
    await expect(cell(p, TWOCLASS, 'posuk')).toHaveText('2');
    await expect(cell(p, TWOCLASS, 'quiz')).toHaveText('1');
    await p.evaluate(() => sessionStorage.removeItem('specClassFail'));

    // ---- A teacher of the first class only: his work once, and nothing about the other class.
    await open(tp, `?class=${CLASS}`);
    await expect(tp.locator(`#fClass option[value="${SECOND}"]`)).toHaveCount(0);
    await expect(cell(tp, TWOCLASS, 'posuk')).toHaveText('2');
    await cell(tp, TWOCLASS, 'chazara').click();
    await expect(listed(tp)).toHaveCount(2);
    await expect(listed(tp).filter({ hasText: 'Perek 97:1' }).locator('td').nth(1)).toContainText('Class not known');
    await expect(listed(tp).filter({ hasText: 'Perek 97:2' }).locator('td').nth(1)).toContainText('Class not recorded');
    await expect(listed(tp).filter({ hasText: 'Perek 97:2' }).locator('td').nth(1)).toContainText('Boy is in: ' + className);
    await listed(tp).filter({ hasText: 'Perek 97:1' }).click();
    await expect(tp.locator('tr.detail')).toBeVisible();
    expect(await tp.locator('body').innerText()).not.toContain(SECOND_NAME);
    await shot(tp, '5-teacher-sees-own-class-only.png');

    // ---- The teacher's class itself cannot be read: said in words, never "no classes" or a page of zeros.
    await tp.evaluate(x => sessionStorage.setItem('specFail', x), `${WS}/classes/${CLASS}`);
    await tp.goto(`${SITE}/activity-history/index.html`, { waitUntil: 'domcontentloaded' });
    await expect(tp.locator('body')).toContainText(/could not be read, so those boys are not listed here|Your classes could not be read right now/, { timeout: 120000 });
    await shot(tp, '6-teacher-class-could-not-be-read.png');
    expect(errors, 'no page errors').toEqual([]);
  } finally {
    if (undo) await patch(undo);
    await octx.close(); await tctx.close();
  }
});
