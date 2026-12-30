import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { BASE } from './helpers/synthetic-site';
import { setUp } from './helpers/shorashim-local';
import { problems } from './helpers/shorashim-layout';

// Shorashim Print cards for one perek (owner 2026-12-30, issue 1608), as a made-up teacher on an in-memory database: chosen pesukim, words of earlier perakim skipped,
// the exact count, the printed order front and back, words put back by hand, and nothing saved. A boy does not get these choices.
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough for this layout sweep');
const SHOTS = process.env.FTT_SHORASHIM_SHOTS || path.join('staging-results', 'shorashim-print-perek-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const NEW = ['Ruled', 'Thigh', 'Wanted', 'Camel', 'River', 'Happened/encountered', 'Stretched out/turned away', 'Pitcher', 'Unmarried girl'];
async function openAsTeacher(page: Page, context: any) {
  await setUp(page, context, 'intro', { pics: true });
  await page.route('**/teacher-account.js*', r => r.fulfill({ contentType: 'text/javascript', body: 'window.B3TeacherAccountReady=Promise.resolve({user:{uid:"t1"},authorized:true,access:{role:"teacher",classIds:["tc"]}});' }));
  await page.addInitScript(() => { ['studentId', 'studentName', 'studentClass'].forEach(k => sessionStorage.removeItem('b3Games_' + k)); (window as any).B3SiteSettings.getActingStudent = () => null; (window as any).__prints = 0; window.print = () => { (window as any).__prints++; }; });
  await page.goto(BASE + '/shorashim/revamp/index.html?class=tc&open=cards', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#v-print')).toBeVisible({ timeout: 20_000 });
}
for (const size of [{ width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1093, height: 614 }, { width: 1093, height: 498 }]) {   // 498: a small laptop with the class bar of the real page on top
  test(`a teacher prints only the new words of chosen pesukim, ${size.width}x${size.height}`, async ({ context, page }) => {
    test.setTimeout(60_000); page.setDefaultTimeout(10_000); const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)));
    await page.setViewportSize(size); await openAsTeacher(page, context);
    const look = async (name: string) => { await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, `${name}-${size.width}x${size.height}.png`) }); const bad = await problems(page); expect.soft(bad, name + ': ' + bad.slice(0, 8).join(' | ')).toEqual([]); };
    const count = page.locator('#prCount'), memory = () => page.evaluate(() => JSON.stringify((window as any).__mem)), before = await memory();
    await expect(page.locator('#prPerek')).toBeHidden();
    await page.locator('#prWhat').selectOption('p24'); await expect(page.locator('#prPesukim')).toContainText('all 67'); await expect(page.locator('#prSkip')).toContainText('none');
    await page.locator('#prAll').click(); await expect(count).toHaveText('170 cards, 22 sheets of paper'); await expect(page.locator('#prSumText')).toHaveText('170 existing vocabulary cards'); expect(await page.locator('#prList').evaluate(l => l.clientHeight), 'room for the words, long list').toBeGreaterThan(55); await look('0-full-list');
    // pesukim 1 to 20
    await page.locator('#prPesukim').click(); await expect(page.locator('#prChips .prchip')).toHaveCount(67); await page.locator('#prA').selectOption('1'); await page.locator('#prB').selectOption('20'); await page.locator('#prAB').click();
    await expect(page.locator('#prChips .prchip.on')).toHaveCount(20); await expect(count).toHaveText('100 cards, 13 sheets of paper'); await expect(page.locator('#prPesukim')).toContainText('א׳–כ׳'); await look('1-pesukim');
    // without the words of perakim 18 to 23
    await page.locator('#prSkip').click(); await expect(page.locator('#prChips .prchip')).toHaveCount(23); await page.locator('#prA').selectOption('18'); await page.locator('#prB').selectOption('23'); await page.locator('#prAB').click();
    await expect(page.locator('#prSkip')).toContainText('י״ח–כ״ג'); await expect(count).toHaveText('9 cards, 2 sheets of paper'); await expect(page.locator('#prRootsOn')).toBeChecked(); await look('2-skip');
    // the two ways: other words of the same root left out (9), or only the same cards (11)
    await page.locator('#prRootsOn').uncheck(); await expect(count).toHaveText('11 cards, 2 sheets of paper'); await expect(page.locator('#prSumText')).toHaveText('11 existing vocabulary cards, 89 left out (only the same cards; roots not compared)'); await look('2b-same-cards-only'); await page.locator('#prRootsOn').check(); await expect(count).toHaveText('9 cards, 2 sheets of paper');
    await page.locator('#prDone').click(); await expect(page.locator('#prSumText')).toHaveText('9 existing vocabulary cards, 91 left out'); await expect(page.locator('#prList .prword.on')).toHaveCount(9);
    await expect(page.locator('#prList .prword').first().locator('.prroot')).toHaveText('Root מ־ש־ל'); expect(await page.locator('#prList').evaluate(l => l.clientHeight), 'room for the words').toBeGreaterThan(size.height > 600 ? 120 : 90); await expect(page.locator('#prList .prword').nth(3).locator('.prroot')).toHaveText('No root listed'); await look('3-selected');
    await page.locator('#prList').evaluate(l => { l.scrollTop = l.scrollHeight; }); await look('3b-selected-end'); await page.locator('#prList').evaluate(l => { l.scrollTop = 0; });
    // the pages: front in order, each English behind its own Hebrew
    const page1 = await page.locator('#prSheets .psheet').evaluateAll(l => l.map(s => [...s.querySelectorAll('.pc')].map(c => (c as HTMLElement).dataset.id || '')));
    expect(page1).toHaveLength(4); for (const s of [0, 2]) for (let r = 0; r < 8; r += 2) expect([page1[s + 1][r + 1], page1[s + 1][r]]).toEqual([page1[s][r], page1[s][r + 1]]);
    await page.locator('#prGo').click(); await expect.poll(() => page.evaluate(() => (window as any).__prints)).toBe(1);
    const back = await page.locator('#printArea .side-back .pen').allTextContents(); expect(back.slice().sort()).toEqual(NEW.slice().sort());
    const front = await page.locator('#printArea .side-front .pc[data-id]').evaluateAll(l => l.map(c => (c as HTMLElement).dataset.id)), byId = Object.fromEntries(await page.locator('#printArea .side-back .pc[data-id]').evaluateAll(l => l.map(c => [(c as HTMLElement).dataset.id, c.textContent]))); expect(front.map(id => byId[id!])).toEqual(NEW);
    expect(await page.locator('#printArea .side-front .ppic').count(), 'the approved pictures').toBeGreaterThan(0);
    // the words left out for their root: why, and one tap puts one back or takes it off again
    const same = page.locator('#prList .prword'); await expect(page.locator('#prSame')).toHaveText('2 from old roots'); await page.locator('#prSame').click(); await expect(same).toHaveCount(2);
    await expect(same.nth(1)).toContainText('Appearance'); await expect(same.nth(1).locator('.prroot')).toHaveText('Root ר־א־ה'); await expect(same.nth(1).locator('.prnote')).toContainText('Same root as רָאָה (Saw), in Perek י״ח–כ״ב');
    await same.nth(1).click(); await expect(count).toHaveText('10 cards, 2 sheets of paper'); await look('7-same-root'); 
    // a short list and a window that grows: the Report a bug button must not stay behind on the empty end of the list (staging run 52716064835)
    await page.setViewportSize({ width: 1280, height: 720 }); await page.waitForTimeout(600); await page.setViewportSize({ width: 1366, height: 768 }); await page.waitForTimeout(600); expect(await problems(page), 'after the window grew').toEqual([]); await page.setViewportSize(size); await page.waitForTimeout(400);
    await same.nth(1).click(); await expect(count).toHaveText('9 cards, 2 sheets of paper'); await page.locator('#prSame').click();
    // words of these pesukim without a card: only shown
    await expect(page.locator('#prNoCard')).toHaveText('6 without a card'); await page.locator('#prNoCard').click(); await expect(page.locator('#prList .nocard')).toHaveCount(6); await expect(page.locator('#prAll')).toBeDisabled(); await expect(count).toHaveText('9 cards, 2 sheets of paper'); await look('6-no-card'); await page.locator('#prNoCard').click();
    // he puts one left out word back, and takes a new one off
    await page.locator('#prLeft').click(); await expect(page.locator('#prList .prword').first().locator('.prnote')).toContainText('In Perek'); await page.locator('#prList .prword').first().click(); await expect(count).toHaveText('10 cards, 2 sheets of paper'); await look('4-left-out');
    await page.locator('#prLeft').click(); await page.locator('#prList .prword').first().click(); await expect(count).toHaveText('9 cards, 2 sheets of paper');
    // single pesukim and single perakim
    await page.locator('#prPesukim').click(); await page.locator('#prChips [data-n="20"]').click(); await expect(page.locator('#prPesukim')).toContainText('א׳–י״ט'); await page.locator('#prChips [data-n="22"]').click(); await expect(page.locator('#prPesukim')).toContainText('א׳–י״ט, כ״ב');
    await page.locator('#prChipNone').click(); await expect(count).toHaveText('0 cards'); await expect(page.locator('#prGo')).toBeDisabled(); await page.locator('#prChipAll').click(); await expect(count).toHaveText('27 cards, 4 sheets of paper');
    await page.locator('#prSkip').click(); await page.locator('#prChips [data-n="20"]').click(); await expect(page.locator('#prSkip')).toContainText('י״ח–י״ט, כ״א–כ״ג'); await page.locator('#prChipNone').click(); await page.locator('#prDone').click(); await expect(count).toHaveText('170 cards, 22 sheets of paper');
    // another perek: skipping works, its pesukim are not offered yet
    await page.locator('#prWhat').selectOption('p23'); await expect(page.locator('#prPesukim')).toBeDisabled(); await expect(page.locator('#prSkip')).toBeEnabled(); await look('5-other-perek');
    await page.locator('#prSkip').click(); await expect(page.locator('#prRoots')).toBeHidden(); await page.locator('#prChips [data-n="22"]').click(); await page.locator('#prDone').click(); await expect(page.locator('#prSumText')).toContainText('only the same cards; roots not compared');
    expect(await memory(), 'printing saves nothing').toBe(before); expect(errors).toEqual([]);
  });
}
test('a boy does not get these choices', async ({ context, page }) => {
  await page.setViewportSize({ width: 1366, height: 768 }); await setUp(page, context, 'intro', { pics: true }); await page.goto(BASE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#printBtn').click({ timeout: 20_000 }); await expect(page.locator('#v-print')).toBeVisible(); await expect(page.locator('#prPerek')).toBeHidden(); await expect(page.locator('#prPanel')).toBeHidden(); await expect(page.locator('#prSum')).toBeHidden();
});
