import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { BASE } from './helpers/synthetic-site';
import { principal } from './helpers/principal-school';
import { findOverlaps } from './helpers/overlap-detector';

// Principal Home and the principal's one class picker (issue 347), with a made-up school: no network, no Firebase, no real class or boy.
// The principal supervises 12 classes in 6 grades. A 13th class ("Not Mine") exists and must never be read or shown.
// The real rules (an actual principal account refused by the server) are for staging, e2e-staging/.
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough');
const SHOTS = process.env.FTT_SHOTS || '';
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

const open = async (context: BrowserContext, url: string, type: 'principal' | 'teacher' = 'principal') => { if (!context.pages().length) await principal(context, type); const page = await context.newPage(); await page.setViewportSize({ width: 1366, height: 768 }); await page.goto(BASE + url, { waitUntil: 'domcontentloaded' }); return page; };
const notMine = async (page: Page) => { expect(await page.evaluate(() => (window as any).__reads.filter((p: string) => /classes\/?$|\/other/.test(p)))).toEqual([]); await expect(page.locator('body')).not.toContainText('Not Mine'); };

test('find a class and a student, open reports, and only his own classes', async ({ context }) => {
  const page = await open(context, '/teacher-home.html');
  await expect(page.locator('.pf-class')).toHaveCount(12, { timeout: 9000 });
  await expect(page.locator('.pf-grade > b')).toHaveText(['Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8']);
  await expect(page.locator('#pfPickBtn')).toContainText('All my classes');
  await expect(page.locator('.pf h1')).toHaveText('Principal Home'); await expect(page.locator('#pfLead')).toHaveText('Choose a class or find a student');
  await shot(page, '1-home');
  await page.fill('#pfBoyQ', 'mendel tw');
  await expect(page.locator('#pfBoys .pf-boy')).toHaveCount(2); await expect(page.locator('#pfBoys')).toContainText('Another boy has the same name');
  await shot(page, '2-find-student');
  await page.fill('#pfBoyQ', 'hidden'); await expect(page.locator('#pfBoys')).toContainText('No boy in your classes');
  await page.fill('#pfClassQ', 'grade 4'); await expect(page.locator('.pf-class')).toHaveCount(3);
  await page.locator('.pf-class').first().click();
  await expect(page.locator('.pf-head h2')).toHaveText('B4 ET 1'); await expect(page).toHaveURL(/pc=k2/);
  await expect(page.locator('.pf-link', { hasText: 'Who recorded what' })).toHaveAttribute('href', 'class-reports/index.html?class=k2&tool=posuk&boy=all');
  await shot(page, '3-class');
  await page.locator('.pf-roster .pf-boy').first().click();
  await expect(page.locator('h3')).toContainText(['His reports in B4 ET 1']); await expect(page.locator('.pf-link', { hasText: 'His recordings' })).toHaveAttribute('href', /class=k2&student=s2_/);
  await shot(page, '4-student');
  await page.reload(); await expect(page.locator('.pf-crumbs')).toContainText('B4 ET 1', { timeout: 9000 });
  await page.goBack(); await expect(page.locator('.pf-roster')).toBeVisible({ timeout: 9000 });
  await page.locator('#pfPickBtn').click(); await expect(page.locator('#pfPickMenu .pcp-g')).toHaveCount(6); await shot(page, '5-class-picker');
  await page.locator('#pfPickMenu [data-pick-class=k6]').click();
  await expect(page.locator('.pf-note')).toContainText('Posuk Practice is not turned on for B5 WT');
  await page.goto(BASE + '/teacher-home.html?pc=other', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[role=alert]')).toContainText('not one of your classes', { timeout: 9000 });
  await notMine(page);
  expect(await page.evaluate(() => (window as any).__writes)).toEqual([]);
});

test('report shortcuts: the same list opens one report for one of his classes, never all of them', async ({ context }) => {
  const page = await open(context, '/teacher-home.html'); await expect(page.locator('.pf-quick button')).toHaveText([/Posuk Practice/, /Chazara/, /Shorashim/, /Homework/], { timeout: 9000 });
  await page.locator('[data-quick=chazara]').click(); await expect(page.locator('#pfLead')).toHaveText('Chazara: choose a class or find a student'); await expect(page).toHaveURL(/pq=chazara/);
  await expect(page.locator('.pf-class')).toHaveCount(12); await expect(page.locator('a.pf-class')).toHaveCount(10);   // one list, not a second one
  await expect(page.locator('.pf-class.off')).toHaveText([/B5 WT.*Chazara is not turned on/, /B8 ET.*Chazara is not turned on/]);
  await expect(page.locator('a.pf-class').first()).toHaveAttribute('href', 'class-reports/index.html?class=k0&tool=chazara&boy=all');
  await shot(page, '10-report-shortcut');
  await page.fill('#pfBoyQ', 'mendel tw'); await expect(page.locator('#pfBoys a.pf-boy')).toHaveCount(2); await expect(page.locator('#pfBoys a.pf-boy').first()).toHaveAttribute('href', 'class-reports/index.html?class=k0&tool=chazara&boy=twin0');
  await page.reload(); await expect(page.locator('[data-quick=chazara]')).toHaveAttribute('aria-pressed', 'true', { timeout: 9000 }); await expect(page.locator('.pf-class')).toHaveCount(12);
  const reads = await page.evaluate(() => (window as any).__reads.length);
  await page.locator('[data-quick=homework]').click(); await expect(page.locator('a.pf-class')).toHaveCount(9); await page.goBack(); await expect(page.locator('a.pf-class')).toHaveCount(10);
  await page.locator('[data-quick=chazara]').click(); await expect(page.locator('#pfLead')).toHaveText('Choose a class or find a student'); await expect(page.locator('button.pf-class')).toHaveCount(12);   // pressed again: off
  expect(await page.evaluate(n => (window as any).__reads.slice(n).filter((p: string) => /\/classes\/|students|posukPractice|chazara|shorashim|assignment|homework/i.test(p)), reads), 'a shortcut reads no class and no boy').toEqual([]);
  await page.locator('[data-quick=homework]').click(); await page.locator('#pfPickBtn').click(); await page.locator('#pfPickMenu [data-pick-class=k3]').click();   // the header picker opens it too
  await expect(page).toHaveURL(/class-reports\/index\.html\?class=k3/); await expect(page.locator('#tools button[aria-current=true]')).toContainText('Assignments', { timeout: 9000 });
  await notMine(page);
});

test('School reports: the tool stays through class, boy and Back; the header picker keeps it too', async ({ context }) => {
  const page = await open(context, '/teacher-home.html?pv=reports');
  await expect(page.locator('#pdFTool')).toBeVisible({ timeout: 9000 }); await expect(page.locator('#pdGrid')).toBeVisible({ timeout: 9000 });
  await expect(page.locator('#pdFClass')).toHaveCount(0); await shot(page, '6-school-reports');
  await page.selectOption('#pdFTool', 'shorashim'); await expect(page.locator('#pfDash')).toContainText('choose a class');
  await page.locator('#pfDash [data-act=class]').first().click(); await expect(page.locator('#pfPickBtn')).toContainText('B3 ET');
  await page.locator('#pfDash [data-act=boy]').first().click(); await expect(page.locator('#pfDash')).toContainText('Showing Shorashim only'); await expect(page.locator('#pdFTool')).toHaveValue('shorashim');
  await shot(page, '7-tool-kept-on-boy');
  await page.locator('#pfPickBtn').click(); await page.locator('#pfPickMenu [data-pick-class=k5]').click();
  await expect(page.locator('#pdFTool')).toHaveValue('shorashim'); await expect(page.locator('#pfDash')).toContainText('B5 ET'); await expect(page.locator('#pfDash')).not.toContainText('Showing Shorashim only');
  await notMine(page);
});

test('School reports: Refresh keeps the chosen class, and All my classes brings the whole school back', async ({ context }) => {
  const page = await open(context, '/teacher-home.html?pv=reports');
  await expect(page.locator('#pdGrid')).toBeVisible({ timeout: 9000 });
  await page.locator('#pfPickBtn').click(); await page.locator('#pfPickMenu [data-pick-class=k5]').click(); await expect(page).toHaveURL(/pc=k5/);
  const his = async () => { await expect(page.locator('#pfPickBtn')).toContainText('B5 ET', { timeout: 9000 }); await expect(page.locator('#pdView')).toContainText('B5 ET', { timeout: 9000 }); await expect(page.locator('#pdGrid')).toHaveCount(0); };
  await his(); await page.reload(); await his(); await expect(page.locator('#principalDashboard')).not.toContainText('Loading');
  await page.locator('#pfPickBtn').click(); await page.locator('#pfPickMenu [data-pick-class=all]').click();
  await expect(page.locator('#pdGrid')).toBeVisible(); await expect(page).not.toHaveURL(/pc=/); await page.reload(); await expect(page.locator('#pdGrid')).toBeVisible({ timeout: 9000 });
  await notMine(page);
});

test('Class Reports: the class button switches in place and keeps the tool and the dates', async ({ context }) => {
  const page = await open(context, '/class-reports/index.html?class=k0&tool=shorashim&boy=all');
  const btn = page.locator('#fttTeacherClassBtn'); await expect(btn).toBeVisible({ timeout: 9000 }); await expect(page.locator('#fClass')).toBeHidden();
  await expect(page.locator('#now')).toContainText('Shorashim');
  await page.evaluate(() => { (window as any).__same = true; });
  const pick = async (id: string) => { await btn.click(); await expect(page.locator('#fttTeacherClassMenu .pcp-g')).toHaveCount(6); await page.locator(`#fttTeacherClassMenu [data-pick-class=${id}]`).click(); await expect(page).toHaveURL(new RegExp('class=' + id)); };
  const posuk = page.locator('#tools button', { hasText: 'Posuk Practice' }); await posuk.click();
  await page.locator('#fTime button[data-t=lastweek]').click();
  await btn.click(); expect(await page.locator('#fttTeacherClassMenu .pcp-b[aria-checked=true]').evaluate(e => getComputedStyle(e).backgroundColor)).toBe('rgb(30, 58, 138)'); await shot(page, '8-class-reports-picker'); await page.keyboard.press('Escape');
  await pick('k6'); await expect(page.locator('#toolOff')).toContainText('Posuk Practice is not turned on for B5 WT'); await shot(page, '9-not-turned-on');
  await pick('k3'); await expect(page.locator('#toolOff')).toHaveCount(0); await expect(page.locator('#now')).toContainText('Posuk Practice');
  await expect(page.locator('#fTime button[data-t=lastweek]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => (window as any).__same), 'the page was not loaded again').toBe(true);
  await notMine(page);
});

test('a teacher is not changed: his plain class list, no Principal Home', async ({ context }) => {
  const page = await open(context, '/class-reports/index.html?class=k0', 'teacher');
  await expect(page.locator('#fttTeacherClassBtn')).toBeVisible({ timeout: 9000 }); await expect(page.locator('#fClass')).toBeVisible();
  await page.locator('#fttTeacherClassBtn').click(); await expect(page.locator('#fttTeacherClassMenu button').first()).toBeVisible(); await expect(page.locator('.pcp')).toHaveCount(0);
  await page.goto(BASE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#homeClassPick')).toBeVisible({ timeout: 9000 }); await expect(page.locator('.pf')).toHaveCount(0);
});

test('nothing overlaps and the page does not scroll, at every window size', async ({ context }) => {
  const bad: string[] = [];
  for (const url of ['/teacher-home.html', '/teacher-home.html?pq=chazara', '/teacher-home.html?pc=k2', '/teacher-home.html?pc=k2&ps=s2_0', '/teacher-home.html?pv=reports']) {
    const page = await open(context, url); await expect(page.locator('.pf-class,.pf-roster,.pf-links,#pdGrid').first()).toBeVisible({ timeout: 9000 });
    for (const [width, height] of [[1366, 768], [1280, 720], [1024, 768]]) {
      await page.setViewportSize({ width, height }); await page.waitForTimeout(250);
      (await findOverlaps(page)).forEach(o => bad.push(`${url} ${width}: ${JSON.stringify(o)}`));
      const s = await page.evaluate(() => { const d = document.documentElement, a = document.querySelector('.th-principal')!; return [d.scrollHeight - d.clientHeight, d.scrollWidth - d.clientWidth, a.scrollHeight - a.clientHeight]; });
      if (s[0] > 1 || s[1] > 1 || (!url.includes('reports') && s[2] > 1)) bad.push(`${url} ${width}: scrolls ${s}`);
      if (width === 1024) await shot(page, 'w1024' + url.replace(/\W+/g, '-'));
    }
    await page.close();
  }
  expect(bad).toEqual([]);
});
