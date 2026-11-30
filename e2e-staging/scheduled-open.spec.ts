import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// A single tool (Chayus Meter) opens by itself on a weekly window, while the class is locked, and a teacher can still
// close or open it by hand. Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only.
// Set FTT_SCHED_PREVIEW to the preview address and FTT_STAGING_CREDENTIALS_FILE to the ignored credentials file.
const SITE = String(process.env.FTT_SCHED_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SCHED_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SCHED_SHOTS || path.join('staging-results', 'scheduled-open-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const students = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const CLASS = 'TEST-ALEF';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

// New York clock, the way the school's rules read it.
function nyNow() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  const get = (t: string) => parts.find(p => p.type === t)?.value || '';
  return { day: get('weekday').slice(0, 3).toLowerCase(), minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')) };
}
const hhmm = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

async function signInStudent(page: Page, student: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student.name);
  await page.locator('#classPinInput').fill(student.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Test Class Alef' });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

const contexts: BrowserContext[] = [];
let student: Page, other: Page, teacher: Page;
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('dialog', dialog => dialog.accept().catch(() => undefined));
  return page;
}
const cover = (page: Page) => page.locator('#b3StudentLockCover');
const meterLocked = async (page: Page) => expect(cover(page)).toBeVisible({ timeout: 45000 });
const meterOpen = async (page: Page) => {
  await expect(page.locator('h1')).toContainText('My Chayus Meter');
  try { await expect(cover(page)).toBeHidden({ timeout: 45000 }); } catch (error) {
    const info = await page.evaluate(() => ({ state: (window as any).B3StudentLock?.state('chayus-meter'), cache: sessionStorage.getItem('b3StudentLockCache'), now: new Date().toString() }));
    console.log('DIAG', JSON.stringify(info));
    throw error;
  }
};

async function teacherPanel() {
  await teacher.goto(`${SITE}/admin.html?tab=access&embed=1&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('[data-cp-big="locked"]')).toBeVisible({ timeout: 60000 });
  await expect(teacher.locator('#cpOpenSchedules')).toBeVisible({ timeout: 30000 });
}
async function bigSwitch(which: 'open' | 'locked') {
  await teacher.locator(`[data-cp-big="${which}"]`).click();
  await expect(teacher.locator('.cp-status')).toContainText(which === 'open' ? 'OPEN' : 'LOCKED', { timeout: 30000 });
  await expect(teacher.locator('#cpMsg')).toContainText('✓', { timeout: 30000 });
}
async function setWindow(startMin: number, endMin: number) {
  const day = nyNow().day;
  const root = teacher.locator('#cpOpenSchedules');
  if (await root.locator('[data-os-edit="chayus-meter"]').count()) await root.locator('[data-os-edit="chayus-meter"]').click();
  else { await root.locator('[data-os-add]').click(); await root.locator('[data-os-field="tool"]').selectOption('chayus-meter'); }
  for (const box of await root.locator('[data-os-day]').all()) await box.setChecked((await box.getAttribute('data-os-day')) === day);
  await root.locator('[data-os-field="start"]').fill(hhmm(startMin));
  await root.locator('[data-os-field="end"]').fill(hhmm(endMin));
  await root.locator('[data-os-field="start"]').dispatchEvent('change');
  await root.locator('[data-os-field="end"]').dispatchEvent('change');
  await shot(teacher, `teacher-schedule-editor-window-saved`);
  await root.locator('[data-os-save]').click();
  await expect(teacher.locator('#cpMsg')).toContainText('will open by itself', { timeout: 30000 });
  await expect(teacher.locator('#cpOpenSchedules [data-os-tool="chayus-meter"]')).toBeVisible({ timeout: 30000 });
}

test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60 * 1000);
test.skip(!SITE || students.length < 2 || !teacherAccount, 'NOT VERIFIED: set FTT_SCHED_PREVIEW and the fictional staging credentials to run this');

// Start every run from a clean class: no open window for the meter, nothing locked.
async function startClean() {
  const root = teacher.locator('#cpOpenSchedules');
  const edit = root.locator('[data-os-edit="chayus-meter"]');
  if (await edit.count()) {
    await edit.click();
    await root.locator('[data-os-off]').click();
    await expect(teacher.locator('#cpMsg')).toContainText('no longer opens', { timeout: 30000 });
  }
  await bigSwitch('open');
}

test.beforeAll(async ({ browser }) => {
  student = await newPage(browser); other = await newPage(browser); teacher = await newPage(browser);
  await signInStudent(student, students[0]); await signInStudent(other, students[1]);
  await signInAdult(teacher, teacherAccount!, SITE);
  await teacherPanel();
  await startClean();
});
test.afterAll(async () => {
  try { await teacherPanel(); await bigSwitch('open'); } catch (_) { /* best effort: leave the fictional class open */ }
  for (const c of contexts) await c.close();
});

test('closed class: Chayus Meter is locked for both students', async () => {
  const now = nyNow();
  test.skip(now.minutes < 10 || now.minutes > 1380, 'too close to midnight New York time for a window around now');
  await bigSwitch('locked');
  await student.goto(`${SITE}/chayus-meter/index.html`, { waitUntil: 'domcontentloaded' });
  await other.goto(`${SITE}/chayus-meter/index.html`, { waitUntil: 'domcontentloaded' });
  await meterLocked(student); await meterLocked(other);
  await shot(student, 'student1-chayus-locked-before-window');
  await shot(other, 'student2-chayus-locked-before-window');
});

test('inside the window the meter opens by itself, other tools stay locked, then a teacher closes and reopens it by hand', async () => {
  const now = nyNow();
  await setWindow(now.minutes - 5, now.minutes + 25);
  // The students' pages are already open and locked: they open within seconds, with nobody touching them.
  await meterOpen(student); await meterOpen(other);
  await shot(student, 'student1-chayus-open-by-schedule'); await shot(other, 'student2-chayus-open-by-schedule');
  // Another tool is not opened by it.
  const third = await newPage(student.context().browser()!);
  await signInStudent(third, students[0]);
  await third.goto(`${SITE}/gematria/index.html`, { waitUntil: 'domcontentloaded' });
  await meterLocked(third);
  await shot(third, 'student-gematria-still-locked');
  // The teacher closes it by hand inside the window.
  await bigSwitch('locked');
  await meterLocked(student); await meterLocked(other);
  await shot(student, 'student1-chayus-closed-by-teacher-inside-window');
  // And opens it by hand again.
  await bigSwitch('open');
  await meterOpen(student); await meterOpen(other);
  await shot(student, 'student1-chayus-reopened-by-teacher');
});

test('outside the window the meter follows the normal lock again, and the schedule can be turned off', async () => {
  const now = nyNow();
  await bigSwitch('locked');
  // A window later today (or earlier today near the end of the day), not covering now.
  const [s, e] = now.minutes + 120 < 1430 ? [now.minutes + 60, now.minutes + 90] : [now.minutes - 90, now.minutes - 60];
  await setWindow(s, e);
  await meterLocked(student); await meterLocked(other);
  await shot(student, 'student1-chayus-locked-outside-window');
  await shot(teacher, 'teacher-schedule-list');
  // Turning the schedule off keeps it locked, and shows as off.
  const root = teacher.locator('#cpOpenSchedules');
  await root.locator('[data-os-edit="chayus-meter"]').click();
  await root.locator('[data-os-off]').click();
  await expect(teacher.locator('#cpMsg')).toContainText('no longer opens', { timeout: 30000 });
  await expect(root.locator('[data-os-tool="chayus-meter"]')).toContainText('Off');
  await meterLocked(student);
  await shot(teacher, 'teacher-schedule-turned-off');
});
