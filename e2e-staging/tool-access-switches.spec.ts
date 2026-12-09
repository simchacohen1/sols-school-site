import { test, expect, type Page, type Frame } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Owner Admin > Tool access (By teacher / By tool) on a staging preview, with a fictional account and the session's OWN temporary class.
//   FTT_TOOLACCESS_PREVIEW = the preview address, FTT_TOOLACCESS_CLASS = the temporary class id (TEST-...),
//   FTT_STAGING_CREDENTIALS_FILE = the ignored credentials file.
// Only the owner's own temporary teacher record is switched; "Give to all" is narrowed by the teacher search first,
// so no shared fixture class is ever touched.
const SITE = String(process.env.FTT_TOOLACCESS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TOOLACCESS_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_TOOLACCESS_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const SHOTS = process.env.FTT_TOOLACCESS_SHOTS || path.join('staging-results', 'tool-access-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
// Its OWN teacher (not the owner's invite), so it cannot clash with other specs running at the same time.
const INVITE = 'b3Games/workspaces/b3-2026/teacherInvites/toolaccess_' + CLASS.toLowerCase().replace(/[^a-z0-9]/g, '_') + '_test';
const NAME = 'Tool Access Test Teacher';
const CLASS_B = CLASS + '-B';   // a second temporary class, made and removed by this spec, so the owner has two classes that can differ
const CLASSES = 'b3Games/workspaces/b3-2026/classes/';
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

test.skip(!SITE || !CLASS || !owner, 'Needs FTT_TOOLACCESS_PREVIEW, FTT_TOOLACCESS_CLASS and the staging credentials file.');
test.describe.configure({ mode: 'serial' });

let page: Page;
const grantsB = () => page.evaluate(async path => (await (window as any).firebase.database().ref(path + '/toolGrants').once('value')).val(), CLASSES + CLASS_B);
const grants = () => page.evaluate(async cls => (await (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + cls + '/toolGrants').once('value')).val(), CLASS);
const admin = (): Frame => page.frames().find(f => /owner-admin\.html/.test(f.url()))!;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  page = await context.newPage();
  await signInAdult(page, owner!, SITE);
  await page.evaluate(async ({ invite, cls, base }) => {
    await (window as any).firebase.database().ref(invite).set({ email: 'toolaccess@funtorahtools-staging.test', name: 'Tool Access Test Teacher', role: 'teacher', active: true, classIds: { [cls]: true, [cls + '-B']: true } });
    await (window as any).firebase.database().ref(base + cls + '-B').set({ name: 'Temp Test B', active: true, toolGrants: {} });
    await (window as any).firebase.database().ref(base + cls + '/toolGrants').remove();   // start from no tools (own temporary class)
  }, { invite: INVITE, cls: CLASS, base: CLASSES });
  await page.goto(SITE + '/teacher-home.html?adminPanel=tool-access', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => !!admin(), { timeout: 45000 }).toBe(true);
  await expect(admin().locator('#taTeacherList .ta-item').first()).toBeVisible({ timeout: 45000 });
});
test.afterAll(async () => {
  try { await page.evaluate(async ({ invite, classB }) => { await (window as any).firebase.database().ref(invite).remove(); await (window as any).firebase.database().ref(classB).remove(); }, { invite: INVITE, classB: CLASSES + CLASS_B }); } catch (_) {}
  await page.context().close();
});

test('By teacher: list, grouped switches, one screen at 1366x768', async () => {
  const f = admin();
  await f.locator('#toolAccessSearch').fill(NAME);
  await expect(f.locator('#taTeacherList .ta-item')).toHaveCount(1);
  await expect(f.locator('#taTeacherDetail h3')).toHaveText(NAME);
  expect(await f.locator('#taTeacherDetail .ta-group h4').allTextContents()).toEqual(['Learning tools', 'Games', 'Class tools']);
  await f.locator('#toolAccessSearch').clear();
  await shot(page, 'by-teacher-list-and-switches-alphabetical');
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight }));
  expect(m.sw).toBeLessThanOrEqual(m.cw);
  expect(m.sh).toBeLessThanOrEqual(m.ch);
  // Inside the panel: the card ends inside the window and nothing sticks out sideways. (The staging-only banner above every page
  // makes the panel's own document a little taller than the window on staging, which live does not have, so the card is measured.)
  const inner = await f.evaluate(() => { const c = document.getElementById('toolAccessCard')!.getBoundingClientRect(); return { bottom: c.bottom, right: c.right, ih: innerHeight, iw: innerWidth, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }; });
  expect(inner.bottom).toBeLessThanOrEqual(inner.ih);
  expect(inner.right).toBeLessThanOrEqual(inner.iw);
  expect(inner.sw).toBeLessThanOrEqual(inner.cw);
});

test('a switch saves at once to the temporary class, shows Saved with Undo, and Undo puts it back', async () => {
  const f = admin();
  await f.locator('#toolAccessSearch').fill(NAME);
  const sw = f.getByRole('switch', { name: 'Gematria for ' + NAME });
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await sw.click();
  await expect(f.locator('#toolAccessUndoBar')).toContainText('Saved');
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  expect((await grants())?.gematria).toBe(true);
  await shot(page, 'switch-on-saved-with-undo');
  await f.getByRole('button', { name: 'Undo' }).click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  expect((await grants())?.gematria ?? null).toBeNull();
  await shot(page, 'undo-put-it-back');
});

test('per-class switches: one class can have a tool the other does not, and the page says so', async () => {
  const f = admin();
  await f.locator('#toolAccessSearch').fill(NAME);
  await expect(f.locator('.ta-diff')).toContainText('All his classes have the same tools');
  const chip = f.getByRole('switch', { name: 'Yiddish in Temp Test B for ' + NAME });
  await chip.click();
  await expect(f.locator('#toolAccessUndoBar')).toContainText('Temp Test B');
  expect((await grantsB())?.yiddish).toBe(true);
  expect((await grants())?.yiddish ?? null).toBeNull();
  const main = f.getByRole('switch', { name: 'Yiddish for ' + NAME, exact: true });
  await expect(main).toHaveAttribute('aria-checked', 'mixed');
  await expect(f.locator('.ta-diff')).toContainText('His classes differ in 1 tool: Yiddish');
  await shot(page, 'classes-differ-one-class-has-yiddish');
  await main.click();
  expect((await grants())?.yiddish).toBe(true);
  await expect(main).toHaveAttribute('aria-checked', 'true');
  await main.click();
  expect((await grants())?.yiddish ?? false).toBe(false);
  expect((await grantsB())?.yiddish ?? false).toBe(false);
  await shot(page, 'main-switch-off-for-all-classes');
});

test('Bulk: tick teachers and tools, confirm "Give 3 tools to 1 teacher?", Turn on, Saved with Undo, then Turn off', async () => {
  const f = admin();
  await f.getByRole('tab', { name: 'Bulk' }).click();
  await shot(page, 'bulk-tab-teachers-and-tools-lists');
  await f.getByRole('searchbox', { name: 'Search teachers to change' }).fill(NAME);
  await expect(f.locator('#taBulkTeachers .ta-check')).toHaveCount(1);
  await f.getByRole('button', { name: 'Select all' }).first().click();   // only the one listed teacher (my own test teacher)
  for (const [search, tool] of [['gemat', 'Gematria'], ['halac', 'Halacha'], ['yidd', 'Yiddish']]) {
    await f.getByRole('searchbox', { name: 'Search tools to change' }).fill(search);
    await f.getByRole('checkbox', { name: tool }).check();
  }
  await f.getByRole('searchbox', { name: 'Search tools to change' }).clear();
  await expect(f.locator('#taBulkSummary')).toHaveText('3 tools for 1 teacher');
  await shot(page, 'bulk-three-tools-one-teacher-ticked');
  let asked = '';
  page.once('dialog', d => { asked = d.message(); void d.accept(); });
  await f.getByRole('button', { name: 'Turn on' }).click();
  await expect(f.locator('#toolAccessUndoBar')).toContainText('Saved');
  expect(asked).toContain('Give 3 tools to 1 teacher?');
  for (const g of [await grants(), await grantsB()]) { expect(g?.gematria).toBe(true); expect(g?.halacha).toBe(true); expect(g?.yiddish).toBe(true); }
  await shot(page, 'bulk-turned-on-saved-with-undo');
  await f.getByRole('button', { name: 'Undo' }).click();
  await expect(f.locator('#toolAccessUndoBar')).toContainText('Undone');
  expect((await grants())?.gematria ?? null).toBeNull();
  page.once('dialog', d => { void d.accept(); });
  await f.getByRole('button', { name: 'Turn on' }).click();   // give again so there is something to turn off
  await expect(f.locator('#toolAccessUndoBar')).toContainText('Saved');
  page.once('dialog', d => { expect(d.message()).toContain('Remove 3 tools from 1 teacher?'); void d.accept(); });
  await f.getByRole('button', { name: 'Turn off' }).click();
  await expect(f.locator('#toolAccessUndoBar')).toContainText('Saved');
  for (const g of [await grants(), await grantsB()]) { expect(g?.gematria ?? false).toBe(false); expect(g?.halacha ?? false).toBe(false); expect(g?.yiddish ?? false).toBe(false); }
  await shot(page, 'bulk-turned-off');
});

test('By tool: every teacher alphabetical; Give to all asks first, then saves (narrowed to the test teacher)', async () => {
  const f = admin();
  await f.getByRole('tab', { name: 'By tool' }).click();
  await f.locator('[data-pick-tool="halacha"]').click();
  await expect(f.locator('#taToolHead h3')).toHaveText('Halacha');
  const names = await f.locator('#taToolTeachers .ta-sw .nm').evaluateAll(els => els.map(e => e.firstChild!.textContent!));
  expect(names.length).toBeGreaterThan(0);
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  await shot(page, 'by-tool-every-teacher-alphabetical');
  await f.locator('#taToolTeacherSearch').fill(NAME);
  await expect(f.locator('#taToolTeachers .ta-sw')).toHaveCount(1);
  let asked = '';
  page.once('dialog', d => { asked = d.message(); void d.accept(); });
  await f.getByRole('button', { name: 'Give to all' }).click();
  await expect(f.locator('#toolAccessUndoBar')).toContainText('Saved');
  expect(asked).toContain('Give Halacha to ' + NAME + '?');
  await expect.poll(async () => (await grants())?.halacha).toBe(true);
  await shot(page, 'give-to-all-confirmed-and-saved');
  page.once('dialog', d => { void d.accept(); });
  await f.getByRole('button', { name: 'Remove from all' }).click();
  await expect(f.getByRole('switch', { name: 'Halacha for ' + NAME })).toHaveAttribute('aria-checked', 'false');
  await expect.poll(async () => (await grants())?.halacha ?? false).toBe(false);
  await shot(page, 'remove-from-all-confirmed');
});
