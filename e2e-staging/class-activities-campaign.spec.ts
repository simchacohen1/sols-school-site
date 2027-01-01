import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { branchBuild } from './branch-build';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const lib = require('../scripts/staging-mivtza-lib.cjs');

// The mivtza on staging (issue #1683): real sign-ins, real functions, real database and rules, 23 made-up sections of their own school.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="class-activities-campaign.spec.ts"
// Needs staging classActivities + classActivityServe from this branch. It makes its own sections (the mivtza refuses test classes, so not the run's
// TEST- class) and removes them afterwards, also when a test fails. One run at a time: there can only be one mivtza. Only the public sample file
// is used on GitHub. The private file is checked from the owner's computer: scripts/staging-mivtza-check.cjs, and this test with MIVTZA_FILE=<path>.
const SITE = String(process.env.FTT_MIVTZA_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_MIVTZA_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_MIVTZA_SHOTS || path.join('staging-results', 'mivtza-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials(), token = process.env.ACCESS_TOKEN || '', FILE = (!process.env.CI && process.env.MIVTZA_FILE) || path.join(__dirname, 'fixtures', 'class-activity-approval.html'), html = fs.readFileSync(FILE, 'utf8');
// The 770 Acts file has buttons and totals; the sample has a text box and one line of counts.
const ACTS = html.includes('id="mivtza-acts"'), DID = ACTS ? 'Helped a neighbor' : 'I set the table';
const contexts: BrowserContext[] = [], run = 'g' + Date.now().toString(36);
let s: any, x: any, seeded = false, n = 0, camp: Page, rebbi: Page, boy: Page, coord: Page;
const shot = async (page: Page, name: string) => { n += 1; await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const newPage = async (browser: Browser) => { const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c); const p = await c.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };
// The site's Report a bug button keeps its own strip under the box. It moves a moment after the window changes size.
const bugFree = (page: Page) => expect.poll(async () => { const b = (await page.locator('#b3-report-bug-root').boundingBox())!, x = (await page.locator('#box').boundingBox())!; return b.y >= x.y + x.height || b.x >= x.x + x.width || b.x + b.width <= x.x; }, { timeout: 10000 }).toBe(true);
const fits = async (page: Page) => { expect(await overlapsAtEverySize(page)).toEqual([]); await page.setViewportSize({ width: 1366, height: 768 }); expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true); };
const goto = (page: Page, p: string) => page.goto(SITE + '/class-activities/' + p, { waitUntil: 'domcontentloaded' });
const inside = () => boy.frameLocator('iframe[sandbox]');
const shows = async (approved: number, waiting: number) => {
  if (!ACTS) return expect(inside().locator('#counts')).toHaveText(`${approved} approved, ${waiting} waiting, 0 sent back`, { timeout: 60000 });
  await expect(inside().locator('#mineNum')).toHaveText(String(approved), { timeout: 60000 }); await expect(inside().locator('#waiting')).toHaveText((waiting ? waiting + ' act is waiting for your rebbi. ' : '') + 'An act counts when your rebbi approves it.', { timeout: 60000 });
};
const counts = async (approved: number, waiting = 0) => { await goto(boy, 'view.html?id=' + x.id); await shows(approved, waiting); };
const send = async () => {
  if (!ACTS) { await inside().locator('#text').fill(DID); await inside().locator('#send').click(); return; }
  await inside().getByRole('button', { name: DID, exact: true }).click(); await expect(inside().locator('#ask')).toBeHidden();
  await expect(inside().locator('#msg')).toContainText('Marked!', { timeout: 60000 }); await inside().getByRole('button', { name: 'Undo ' + DID }).click(); await expect(inside().locator('#msg')).toHaveText('Removed.', { timeout: 60000 });
  await inside().getByRole('button', { name: DID, exact: true }).click();
};

test.describe.configure({ mode: 'serial' });
test.setTimeout(4 * 60 * 1000);
test.use({ actionTimeout: 60000 }); // a covered button fails within a minute, with its reason
test.skip(!SITE || !credentials || !token, 'NOT VERIFIED: run on GitHub (Staging browser tests)');

test.beforeAll(async ({ browser: plain }) => {
  s = await lib.connect({ credentials, token }); await s.ready();
  x = { ...s, html, ids: lib.idsOf(run) }; seeded = true; // from here on the cleanup runs
  x = { ...x, ...await lib.seed({ ...s, run, html }) }; await s.boys(x.ids);
  const browser = await branchBuild(plain, SITE); [camp, rebbi, boy, coord] = [await newPage(browser), await newPage(browser), await newPage(browser), await newPage(browser)];
  const adult = (p: string) => credentials!.adultAccounts.find(a => a.email.startsWith(p + '@'))!, a2 = credentials!.studentAccounts.find(a => a.name === 'Test Student A2')!;
  await signInAdult(camp, adult('teacher.beis'), SITE); await signInAdult(rebbi, adult('teacher.alef'), SITE); await signInAdult(coord, adult('principal'), SITE);
  await boy.goto(SITE + '/', { waitUntil: 'domcontentloaded' }); await boy.locator('#studentNameInput').fill(a2.name, { timeout: 30000 }); await boy.locator('#classPinInput').fill(a2.passcode); await boy.locator('#studentSignInBtn').click();
  await boy.getByRole('button', { name: lib.NAMES[lib.SECOND], exact: true }).click({ timeout: 45000 }); await expect(boy.locator('#studentBar')).toBeVisible({ timeout: 45000 });
});
test.afterAll(async () => {
  test.setTimeout(6 * 60 * 1000);
  for (const c of contexts) await c.close().catch(() => undefined); // first, so no open page writes anything after the cleanup
  if (seeded) console.log('Clean:', JSON.stringify(await lib.clean({ ...s, run, before: x.before })));
});

test('1. everything that must be refused before the upload is refused, and browsers cannot reach the records', async () => {
  await lib.before(x);
  for (const who of ['camp', 'rebbi', 'a1']) for (const p of ['campaign', 'campaignActivity', 'campaignHistory', 'campaignReader']) expect([401, 403]).toContain(await s.direct(who, 'teacherAddons/' + p));
  await goto(rebbi, 'campaign-report.html'); await expect(rebbi.locator('#msg')).toContainText('not available', { timeout: 45000 });
});
test('2. one press uploads the approved file to all 23 sections', async () => {
  await goto(camp, 'teacher.html'); await camp.getByRole('button', { name: 'Mivtza: all classes' }).click({ timeout: 60000 });
  const go = camp.getByRole('button', { name: 'Upload for all 23 classes' }); await expect(go).toBeVisible({ timeout: 60000 }); await expect(camp.locator('#box')).toContainText('off in 1 of them'); await fits(camp); await shot(camp, 'before-upload');
  await camp.getByLabel('Title').fill('Kind acts'); await camp.getByLabel('The approved file').setInputFiles({ name: 'other.html', mimeType: 'text/html', buffer: Buffer.from(html + ' ') }); await go.click(); await expect(camp.locator('#status')).toContainText('not the approved mivtza file', { timeout: 60000 });
  await camp.getByLabel('The approved file').setInputFiles(FILE); await go.click(); await expect(camp.locator('.tile')).toHaveCount(23, { timeout: 90000 }); await shot(camp, 'uploaded-23-sections');
  x.id = (await s.db.get('teacherAddons/campaignActivity')).id;
});
test('3. opening, locks, approval, privacy, class history and the numbers', async () => { expect(await lib.after(x)).toEqual({ approved: 3, pending: 0, sentBack: 1 }); });
test('4. a boy sends an act, his rebbi approves it, and only then the report counts it', async () => {
  await counts(1);
  await send(); await shows(1, 1); await shot(boy, 'boy-sent-waiting');
  await goto(camp, 'campaign-report.html'); await expect(camp.locator('#totals')).toContainText('3approved acts', { timeout: 60000 }); await expect(camp.locator('#totals')).toContainText('1waiting');
  await goto(rebbi, 'approvals.html?class=' + x.ids[lib.SECOND]); const row = rebbi.locator('.item', { hasText: DID }); await expect(row).toBeVisible({ timeout: 60000 }); await shot(rebbi, 'rebbi-waiting');
  await row.getByRole('button', { name: '✓ Approve' }).click(); await expect(rebbi.locator('[data-tab=approved]')).toContainText('(', { timeout: 60000 }); await expect(row).toHaveCount(0, { timeout: 60000 });
  await counts(2); await shot(boy, 'boy-approved');
  await camp.getByRole('button', { name: 'Refresh' }).click(); await expect(camp.locator('#totals')).toContainText('4approved acts', { timeout: 60000 }); await expect(camp.locator(`[data-class=${x.ids[lib.OFF]}]`)).toContainText('Class Activities is off');
  await bugFree(camp); await fits(camp); await bugFree(camp); await shot(camp, 'report-all-classes'); await camp.locator(`[data-class=${x.ids[lib.SECOND]}]`).click(); await expect(camp.locator('.item', { hasText: DID })).toBeVisible({ timeout: 60000 }); await bugFree(camp); await shot(camp, 'report-one-class'); await fits(camp); await bugFree(camp);
});
test('5. locking the class closes the open activity, and opening it brings it back with its act', async () => {
  await counts(2); const lock = (open: boolean) => s.db.patch(lib.openWrites(x.ids[lib.SECOND], open, Date.now(), false));
  await lock(false); await expect(boy.locator('iframe')).toHaveCount(0, { timeout: 90000 }); await shot(boy, 'class-locked');
  await lock(true); await boy.waitForTimeout(3000); await counts(2);
});
// Issue #1705. The fictional principal is the coordinator: no report before, all of it while added, none after. Google's own window is not used on staging.
test('6. one coordinator reads the report and the file, can change nothing, and is out when removed', async () => {
  await lib.coordinator(x);
  await goto(coord, 'mivtza-report.html'); await expect(coord.locator('#msg')).toContainText('cannot see this report', { timeout: 60000 }); await fits(coord); await shot(coord, 'coordinator-not-added');
  await goto(camp, 'campaign-report.html'); await camp.getByRole('button', { name: 'Who can see this' }).click({ timeout: 60000 }); await camp.getByLabel('Coordinator’s email').fill(s.mails.principal); await fits(camp); await camp.getByRole('button', { name: 'Let them see it' }).click();
  await expect(camp.locator('#box')).toContainText('can see this report.', { timeout: 60000 }); await bugFree(camp); await shot(camp, 'owner-added-coordinator');
  await coord.reload(); await expect(coord.locator('.tile')).toHaveCount(23, { timeout: 60000 }); await expect(coord.locator('#totals')).toContainText('4approved acts'); await fits(coord); await shot(coord, 'coordinator-report');
  await expect(coord.getByRole('button', { name: /Who can see|Upload|Approve$/ })).toHaveCount(0);
  const [file] = await Promise.all([coord.waitForEvent('download'), coord.getByRole('button', { name: 'Download for a spreadsheet' }).click()]); expect(fs.readFileSync(await file.path(), 'utf8')).toContain('Test Student A2');
  await coord.locator(`[data-class=${x.ids[lib.SECOND]}]`).click(); await expect(coord.locator('.item', { hasText: DID }).first()).toBeVisible({ timeout: 60000 }); await fits(coord); await shot(coord, 'coordinator-one-class');
  await camp.getByRole('button', { name: 'Remove' }).click(); await expect(camp.locator('#status')).toContainText('Removed', { timeout: 60000 });
  await coord.reload(); await expect(coord.locator('#msg')).toContainText('cannot see this report', { timeout: 60000 }); await expect(coord.locator('.tile')).toHaveCount(0);
  await goto(camp, 'campaign-report.html'); await expect(camp.locator('.tile')).toHaveCount(23, { timeout: 60000 });
});
