import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { BASE } from './helpers/synthetic-site';
import { principal } from './helpers/principal-school';
import { findOverlaps } from './helpers/overlap-detector';

// A principal in Posuk Practice goes from class to class with the class button (issue 347): the tab, the period and the pesukim stay, a boy of the
// class before does not. Made-up school (helpers/principal-school.ts). Recordings are not played here; that needs staging.
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough');
const SHOTS = process.env.FTT_SHOTS || '';
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const ready = (page: Page) => expect(page.locator('html')).not.toHaveClass(/b3-loading/, { timeout: 9000 });   // the loading cover is gone: this is what he really sees
const open = async (context: BrowserContext, query: string, type: 'principal' | 'teacher' = 'principal') => {
  await principal(context, type); const page = await context.newPage(); await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(BASE + '/record_pesukim/teacher.html?' + query, { waitUntil: 'domcontentloaded' }); await ready(page); return page;
};
const pick = async (page: Page, id: string) => {
  await page.locator('#fttTeacherClassBtn').click(); await page.locator(`#fttTeacherClassMenu [data-pick-class=${id}]`).click();
  await page.waitForURL(new RegExp('class=' + id + '(&|$)')); await expect(page.locator('#fttTeacherClassBtn')).toBeVisible({ timeout: 9000 }); await ready(page);
};

test('the tab, the period and the pesukim stay in the next class; the boy does not', async ({ context }) => {
  const page = await open(context, 'class=k0');
  await expect(page.locator('#crTbody tr').first()).toBeVisible({ timeout: 9000 }); await expect(page.locator('#overviewTabBtn')).toHaveClass(/active/);   // the Class Report, not Marking
  await shot(page, 'p1-class-report');
  await page.selectOption('#crPeriod', 'month'); await pick(page, 'k3');
  await expect(page.locator('#crPeriod')).toHaveValue('month', { timeout: 9000 }); await expect(page.locator('#fttTeacherClassBtn')).toContainText('B4 ET 2');
  await page.locator('#whoTabBtn').click(); await page.locator('[data-perek]').selectOption('45'); await expect(page.locator('.wdi-grid table .wdi-done').first()).toBeVisible();
  await shot(page, 'p2-who-did-it');
  await pick(page, 'k5'); await expect(page.locator('#whoTabBtn')).toHaveClass(/active/, { timeout: 9000 }); await expect(page.locator('[data-perek]')).toHaveValue('45');
  await page.locator('.wdi-t [data-boyname]').first().click(); await page.locator('.wdi-foot [data-open]').click(); await expect(page.locator('#studentTabBtn')).toBeVisible();
  await pick(page, 'k7'); await expect(page.locator('#whoTabBtn')).toHaveClass(/active/, { timeout: 9000 }); await expect(page.locator('#studentTabBtn')).toBeHidden();
});

test('a link to a boy opens him, and the next class starts without him', async ({ context }) => {
  const page = await open(context, 'class=k0&student=s0_1');
  await expect(page.locator('#gradeTabBtn')).toHaveClass(/active/, { timeout: 9000 });   // his recordings, nobody else's
  await expect(page.locator('#mainContent')).toContainText('Berel Pretend', { timeout: 9000 }); await expect(page.locator('#gradeBoyName')).toHaveText('Berel Pretend · B3 ET'); await expect(page.locator('#mainContent')).toContainText('Perek 45 · Posuk 1'); await expect(page.locator('#mainContent')).not.toContainText('Avi Example · ');
  await page.waitForTimeout(400); await shot(page, 'p3-boy');
  await pick(page, 'k1'); expect(page.url()).not.toContain('student='); await expect(page.locator('#crTbody tr').first()).toBeVisible({ timeout: 9000 });
});

test('a class without Posuk Practice says so, and the next class opens where he was', async ({ context }) => {
  const page = await open(context, 'class=k0'); await expect(page.locator('#crTbody tr').first()).toBeVisible({ timeout: 9000 });
  await page.locator('#rosterTabBtn').click(); await pick(page, 'k6');
  await expect(page.locator('#posukNotHere')).toContainText('Posuk Practice is not turned on for B5 WT', { timeout: 9000 }); await expect(page.locator('.tab-bar')).toBeHidden(); await shot(page, 'p4-not-turned-on');
  await pick(page, 'k8'); await expect(page.locator('#rosterTabBtn')).toHaveClass(/active/, { timeout: 9000 });
});

test('a class he does not supervise is refused, and nothing is read or written', async ({ context }) => {
  const page = await open(context, 'class=other'); await page.waitForTimeout(1500);
  await expect(page.locator('#dashboard')).toBeHidden(); await expect(page.locator('body')).not.toContainText('Hidden Boy');
  expect(await page.evaluate(() => (window as any).__reads.filter((p: string) => /classes\/other$|submissions\/x1/.test(p)))).toEqual([]);
  expect(await page.evaluate(() => (window as any).__writes)).toEqual([]);
});

test('a teacher is not changed: opens on Marking when recordings wait', async ({ context }) => {
  const page = await open(context, 'class=k0', 'teacher'); await expect(page.locator('#gradeTabBtn')).toHaveClass(/active/, { timeout: 9000 });
  expect(await page.evaluate(() => sessionStorage.getItem('posukPractice_principalView'))).toBeNull();
});

// Reset Progress and Remove Student: a principal has exactly what he has today, apart from the report, with the same question first.
const boyPage = async (page: Page, name: string) => {
  await page.locator('#overviewTabBtn').click(); await page.locator('#crTbody tr', { hasText: name }).first().click();
  await page.locator('#crViewProgress').click(); await expect(page.locator('#mainContent .student-head h2')).toContainText(name, { timeout: 9000 });
};
const writes = (page: Page) => page.evaluate(() => (window as any).__writes.filter((w: string) => /attempts|students|allowedStudents/i.test(w)).sort());
const press = async (page: Page, button: string, yes: boolean) => {
  const asked: string[] = []; const answer = (d: any) => { asked.push(d.type() + ': ' + d.message()); return d.type() === 'confirm' && !yes ? d.dismiss() : d.accept(); };
  page.on('dialog', answer); await page.locator(button).click(); await page.waitForTimeout(400); page.off('dialog', answer); return asked;
};
test('reset and remove are apart from the report, still ask first, and do exactly what they do for a teacher', async ({ browser }) => {
  const did: any = {};
  for (const type of ['principal', 'teacher'] as const) {
    const context = await browser.newContext(); const page = await open(context, 'class=k0', type); did[type] = [];
    for (const name of ['Avi Example', 'Berel Pretend']) {   // with and without recordings
      await boyPage(page, name); const box = page.locator('details.admin-more');
      if (type === 'principal') {
        await expect(page.locator('.student-head #resetStudentBtn, .student-head #removeStudentBtn')).toHaveCount(0); await expect(page.locator('#removeStudentBtn')).toBeHidden();
        await box.locator('summary').click(); await expect(box.locator('#resetStudentBtn')).toBeVisible(); await expect(box.locator('#removeStudentBtn')).toBeVisible();
        if (name === 'Avi Example') await expect(page.locator('#studentGridWrap .tile-num').first()).toBeVisible({ timeout: 9000 });
        const gap = await page.evaluate(sel => document.querySelector('details.admin-more')!.getBoundingClientRect().top - document.querySelector(sel)!.getBoundingClientRect().bottom, name === 'Avi Example' ? '#studentGridWrap' : '#mainContent .empty-msg');
        expect(gap, 'space between the report and the admin box').toBeGreaterThanOrEqual(20);
        for (const [width, height] of [[1366, 768], [1280, 720], [1024, 768]]) { await page.setViewportSize({ width, height }); await box.scrollIntoViewIfNeeded(); expect(await findOverlaps(page), `${name} ${width}`).toEqual([]); }
        await page.setViewportSize({ width: 1366, height: 768 }); await box.scrollIntoViewIfNeeded(); await shot(page, name === 'Avi Example' ? 'p5-admin-apart' : 'p6-admin-apart-no-recordings');
      } else if (await box.count()) await box.locator('summary').click();
      const before = await writes(page); did[type].push(await press(page, '#resetStudentBtn', false), await press(page, '#removeStudentBtn', false));
      expect(await writes(page), 'Cancel changes nothing').toEqual(before);
    }
    did[type].push(await press(page, '#removeStudentBtn', true), await writes(page)); await context.close();
  }
  expect(did.principal).toEqual(did.teacher);
  expect(did.principal[0][0]).toContain('confirm: Reset all progress for Avi Example?'); expect(did.principal[1][0]).toContain('confirm: Remove Avi Example completely?');
  expect(did.principal.at(-1)).toHaveLength(3);
});

test('the heading says Principal, with the grade and the class; a teacher sees his own page', async ({ browser }) => {
  const mine = await browser.newContext(), page = await open(mine, 'class=k0');
  await expect(page.locator('.pp-top h1')).toHaveText('Posuk Practice — Principal'); await expect(page.locator('#ppWhere')).toHaveText('Grade 3 · B3 ET');
  await pick(page, 'k3'); await expect(page.locator('#ppWhere')).toHaveText('Grade 4 · B4 ET 2', { timeout: 9000 });
  await pick(page, 'k6'); await expect(page.locator('#posukNotHere')).toBeVisible({ timeout: 9000 }); await expect(page.locator('#ppWhere')).toHaveText('Grade 5 · B5 WT'); await mine.close();
  const his = await browser.newContext(), tp = await open(his, 'class=k0', 'teacher');
  await expect(tp.locator('.pp-top h1')).toHaveText('Posuk Practice — Teacher'); await expect(tp.locator('#ppWhere')).toBeHidden(); await expect(tp.locator('#ppWhere')).toHaveText('');
  await boyPage(tp, 'Avi Example'); await expect(tp.locator('.student-head h2')).toHaveText('Avi Example'); await expect(tp.locator('.pp-boy-scroll')).toHaveCount(0);   // his page is built as before await his.close();
});

test('his name and class stay in sight while his long report scrolls', async ({ context }) => {
  const page = await open(context, 'class=k0'); await boyPage(page, 'Avi Example'); const head = page.locator('.student-head');
  for (const [width, height] of [[1366, 768], [1280, 720], [1024, 768]]) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(200);
    const scrolled = await page.locator('.pp-boy-scroll').evaluate(e => { e.scrollTop = e.scrollHeight; return e.scrollTop; }); expect(scrolled, 'long enough to scroll').toBeGreaterThan(50); await page.waitForTimeout(100);
    const [box, top] = [await page.locator('#mainContent').boundingBox(), await head.boundingBox()];
    expect(top!.y - box!.y, `${width}: his name is at the top`).toBeGreaterThanOrEqual(0); expect(top!.y - box!.y).toBeLessThanOrEqual(20);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight), 'the page does not scroll').toBeLessThanOrEqual(1); await expect(head).toContainText('Avi Example'); await expect(head).toContainText('Grade 3 · B3 ET');
    expect(await head.locator('h2').evaluate(e => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + 5, r.top + 8)); }), 'nothing is drawn over his name').toBe(true);
    expect(await findOverlaps(page), String(width)).toEqual([]);
    if (width !== 1280) await shot(page, `p7-name-stays-${width}`);
  }
});

test('nothing overlaps at every window size', async ({ context }) => {
  const page = await open(context, 'class=k0'); await expect(page.locator('#crTbody tr').first()).toBeVisible({ timeout: 9000 }); const bad: string[] = [];
  for (const tab of ['overviewTabBtn', 'whoTabBtn']) for (const [width, height] of [[1366, 768], [1280, 720], [1024, 768]]) {
    await page.setViewportSize({ width, height }); await page.locator('#' + tab).click(); await page.waitForTimeout(500);
    (await findOverlaps(page)).forEach(o => bad.push(`${tab} ${width}: ${JSON.stringify(o)}`));
    if (await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight) > 1) bad.push(`${tab} ${width}: the page scrolls`);
  }
  expect(bad).toEqual([]);
});
