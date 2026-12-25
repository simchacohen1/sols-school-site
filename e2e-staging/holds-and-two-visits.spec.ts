import { test, expect, type Page } from '@playwright/test';
import { credentials, teacherPage, studentPage, openPosuk, wholePosuk, recordPart, shooter, LAUNCH } from './posuk-smaller-common';

// 24 Dec 2026: three things that had only been checked in code. (1) A new version of the page waits while a boy records. (2) The
// "Your teacher's lesson is on" card waits while he records. (3) Parts saved in two separate visits come back together, in one draft.
// Fictional boy and teacher, the run's own temporary class.
const SITE = (process.env.FTT_HOLDS_SITE || '').replace(/\/$/, '');
const CLASS = process.env.FTT_HOLDS_CLASS || '';
const shot = shooter(process.env.FTT_HOLDS_SHOTS || '');
test.skip(!SITE || !CLASS || !credentials, 'NOT VERIFIED: FTT_HOLDS_SITE, FTT_HOLDS_CLASS and credentials are required');
test.use({ launchOptions: LAUNCH });
test.setTimeout(420000);

const mic = (p: Page, i: number) => p.locator(`.split-row[data-part="${i}"] .seal-btn`);
const tag = (p: Page, i: number) => p.locator(`.split-row[data-part="${i}"] .status-tag`);
async function startPart(p: Page, i: number) { await mic(p, i).click(); await expect(mic(p, i)).toHaveText('⏹️', { timeout: 15000 }); }
async function stopPart(p: Page, i: number) { await mic(p, i).click(); await expect(tag(p, i)).toContainText(/and saved/, { timeout: 40000 }); }

test('a new version of the page waits until he has finished recording; then it loads and his part is back', async ({ browser }) => {
  await teacherPage(browser, SITE, CLASS);
  const page = await studentPage(browser, SITE, CLASS);
  await openPosuk(page, SITE, 23, 1);
  await wholePosuk(page);
  await page.locator('#smallOnBtn').click();
  await startPart(page, 0);
  await page.evaluate(() => { (window as any).__samePage = true; });
  // The server now has a newer page. fresh-page.js is the site's own new-version check, run here on a page that is really recording.
  await page.route(/student\.html\?fresh=/, async route => {
    const r = await route.fetch(); const html = await r.text();
    await route.fulfill({ response: r, body: html.replace(/(src="[^":]+\?v=)[^"]+"/, '$1newer-version-test"') });
  });
  await page.addScriptTag({ url: SITE + '/fresh-page.js' });
  await expect(page.locator('#freshPageBanner')).toBeVisible({ timeout: 30000 });
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => (window as any).__samePage === true)).toBe(true);
  await expect(mic(page, 0)).toHaveText('⏹️');
  await shot(page, '1-new-version-waits-while-he-records');
  await Promise.all([page.waitForEvent('load', { timeout: 90000 }), stopPart(page, 0)]);
  expect(await page.evaluate(() => (window as any).__samePage)).toBeUndefined();
  await expect(tag(page, 0)).toContainText(/saved/i, { timeout: 60000 });
  await shot(page, '2-new-version-loaded-his-part-is-back');
  await wholePosuk(page);
});

test('the lesson card never opens over a boy who is recording; it opens after he finished', async ({ browser }) => {
  const t = await teacherPage(browser, SITE, CLASS);
  const page = await studentPage(browser, SITE, CLASS);
  // His page cannot connect to the lesson, so he should be offered the card.
  await page.addInitScript(() => { (window as any).RTCPeerConnection = function () { throw new Error('blocked for the test'); }; });
  await openPosuk(page, SITE, 23, 2);
  await wholePosuk(page);
  await page.locator('#smallOnBtn').click();
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await startPart(page, 0);
  const card = page.locator('#fttJoinCard');
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 120000 }).toBe(true);
  await page.waitForTimeout(35000);
  await expect(mic(page, 0)).toHaveText('⏹️');
  await expect(card).toHaveCount(0);
  await shot(page, '3-lesson-is-on-no-card-while-he-records');
  await stopPart(page, 0);
  await expect(card).toBeVisible({ timeout: 90000 });
  await shot(page, '4-card-opens-after-he-finished');
  await card.getByRole('button', { name: 'Close and stay on this page' }).click();
  await expect(tag(page, 0)).toContainText(/saved/i);
  await wholePosuk(page);
});

test('parts saved in two visits come back together, in one draft; nothing is deleted', async ({ browser }) => {
  await teacherPage(browser, SITE, CLASS);
  const page = await studentPage(browser, SITE, CLASS);
  await openPosuk(page, SITE, 23, 1);
  await wholePosuk(page);
  // Every draft of this posuk now, to tell this run's own drafts apart from older ones.
  const drafts = () => page.evaluate(async () => {
    const w = window as any, s = sessionStorage.getItem('b3Games_studentId'), all = (await w.firebase.database().ref('posukPractice/attempts/' + s).once('value')).val() || {};
    return Object.entries(all).flatMap(([key, list]: any) => Object.entries(list || {}).filter(([, a]: any) => a && a.partAudio).map(([id, a]: any) => ({ key, id, parts: Object.keys(a.partAudio).filter(k => a.partAudio[k]).map(Number), discarded: !!a.combinedDiscarded, joinedInto: a.joinedInto || '' })));
  });
  const old = new Set((await drafts()).map(d => d.id));
  const mine = async () => (await drafts()).filter(d => !old.has(d.id));
  await page.locator('#smallOnBtn').click();
  await recordPart(page, 0);

  // Second visit: the internet is so slow that the list of saved parts does not arrive, and he starts a new list.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('holdPartsTest') !== '1') return;
    const w = window as any, gate = new Promise<void>(r => { w.__partsArrive = r; });
    const hold = () => {
      const d = w.firebase?.database?.Reference?.prototype;
      if (!d) { setTimeout(hold, 5); return; }
      const once = d.once;
      d.once = function (...a: any[]) { const list = /posukPractice\/attempts\/[^/]+\/[^/]+$/.test(String(this)); return (list ? gate : Promise.resolve()).then(() => once.apply(this, a)); };
    };
    hold();
  });
  await page.evaluate(() => sessionStorage.setItem('holdPartsTest', '1'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#smallOnBtn')).toBeVisible({ timeout: 60000 });
  await page.locator('#smallOnBtn').click();
  await recordPart(page, 1);
  await expect(page.locator('.split-row.recorded')).toHaveCount(1);
  await page.evaluate(() => { sessionStorage.removeItem('holdPartsTest'); (window as any).__partsArrive(); });
  await expect(tag(page, 0)).toContainText(/saved/i, { timeout: 60000 });
  await expect(page.locator('.split-row.recorded')).toHaveCount(2);
  await shot(page, '5-parts-of-both-visits-together');
  await expect.poll(async () => (await mine()).filter(d => !d.discarded).map(d => d.parts.join()), { timeout: 30000 }).toEqual(['1,2']);
  const after = await mine(), open = after.find(d => !d.discarded)!;
  expect(after.filter(d => d.discarded).map(d => [d.parts.join(), d.joinedInto])).toEqual([['1', open.id]]);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(tag(page, 0)).toContainText(/saved/i, { timeout: 60000 });
  await expect(tag(page, 1)).toContainText(/saved/i);
  await shot(page, '6-after-another-refresh-both-parts-are-still-there');
  await wholePosuk(page);
});
