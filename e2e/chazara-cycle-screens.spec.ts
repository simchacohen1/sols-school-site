import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { wire, BASE } from './helpers/synthetic-site';
import { findOverlaps } from './helpers/overlap-detector';

// New Chazara (chazara-cycle/): walks every screen in teacher preview (sample cycle "2 of 8", nothing saved), with a
// fake speaking microphone and sample Hebrew, at a laptop (1366x768) and a Chromebook (1366x657) size. Fails if
// anything overlaps, and if a screen needs page scrolling at 1366x768. Synthetic and local: no Firebase, no network.
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough');
const SHOTS = process.env.FTT_CHAZARA_CYCLE_SHOTS || path.join('test-results', 'chazara-cycle-shots');
fs.mkdirSync(SHOTS, { recursive: true });

const SAMPLE = [
  'בְּרֵאשִׁית בָּרָא אֱלֹהִים אֵת הַשָּׁמַיִם וְאֵת הָאָרֶץ׃',
  'וְהָאָרֶץ הָיְתָה תֹהוּ וָבֹהוּ וְחֹשֶׁךְ עַל־פְּנֵי תְהוֹם וְרוּחַ אֱלֹהִים מְרַחֶפֶת עַל־פְּנֵי הַמָּיִם׃',
  'וַיֹּאמֶר אֱלֹהִים יְהִי אוֹר וַיְהִי־אוֹר׃',
  'וַיַּרְא אֱלֹהִים אֶת־הָאוֹר כִּי־טוֹב וַיַּבְדֵּל אֱלֹהִים בֵּין הָאוֹר וּבֵין הַחֹשֶׁךְ׃',
  'וַיִּקְרָא אֱלֹהִים לָאוֹר יוֹם וְלַחֹשֶׁךְ קָרָא לָיְלָה וַיְהִי־עֶרֶב וַיְהִי־בֹקֶר יוֹם אֶחָד׃',
  'וַיֹּאמֶר אֱלֹהִים יְהִי רָקִיעַ בְּתוֹךְ הַמָּיִם וִיהִי מַבְדִּיל בֵּין מַיִם לָמָיִם׃',
  'וַיַּעַשׂ אֱלֹהִים אֶת־הָרָקִיעַ וַיַּבְדֵּל בֵּין הַמַּיִם אֲשֶׁר מִתַּחַת לָרָקִיעַ וּבֵין הַמַּיִם אֲשֶׁר מֵעַל לָרָקִיעַ וַיְהִי־כֵן׃',
  'וַיִּקְרָא אֱלֹהִים לָרָקִיעַ שָׁמָיִם וַיְהִי־עֶרֶב וַיְהִי־בֹקֶר יוֹם שֵׁנִי׃',
  'וַיֹּאמֶר אֱלֹהִים יִקָּווּ הַמַּיִם מִתַּחַת הַשָּׁמַיִם אֶל־מָקוֹם אֶחָד וְתֵרָאֶה הַיַּבָּשָׁה וַיְהִי־כֵן׃',
  'וַיִּקְרָא אֱלֹהִים לַיַּבָּשָׁה אֶרֶץ וּלְמִקְוֵה הַמַּיִם קָרָא יַמִּים וַיַּרְא אֱלֹהִים כִּי־טוֹב׃'
];

async function setup(page: Page) {
  const context = page.context();
  await wire(context, 'teacher');
  // Sefaria: sample text (the synthetic site blocks the network).
  await context.route('https://www.sefaria.org/**', route => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ he: SAMPLE }) }));
  // A microphone that "speaks": a voice-band tone that pulses like words.
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext(); await ctx.resume();
      const osc = ctx.createOscillator(); const gain = ctx.createGain(); const dest = ctx.createMediaStreamDestination();
      osc.type = 'sawtooth'; osc.frequency.value = 180; gain.gain.value = 0; osc.connect(gain); gain.connect(dest); osc.start();
      let tick = 0; setInterval(() => { gain.gain.value = (tick++ % 6 === 5) ? 0 : 0.2; osc.frequency.value = 160 + (tick % 4) * 25; }, 120);
      return dest.stream;
    };
  });
}
async function check(page: Page, name: string, { noScroll = true } = {}) {
  for (const size of [{ w: 1366, h: 768 }, { w: 1366, h: 657 }]) {
    await page.setViewportSize({ width: size.w, height: size.h });
    await page.waitForTimeout(300);
    const problems = (await findOverlaps(page)).map(o => `${o.a} ON ${o.b} at ${o.where}`);
    expect(problems, `${name} at ${size.w}x${size.h}`).toEqual([]);
    if (size.h === 768) {
      await page.screenshot({ path: path.join(SHOTS, name + '.png') });
      if (noScroll) {
        const scroll = await page.evaluate(() => (document.scrollingElement || document.documentElement).scrollHeight - innerHeight);
        expect(scroll, `${name} needs page scrolling at 1366x768`).toBeLessThanOrEqual(2);
      }
    }
  }
}

test('new Chazara: Start, My pesukim, Choose, Live, Which pesukim, back to Start', async ({ page }) => {
  test.setTimeout(180_000);
  await setup(page);
  await page.goto(BASE + '/chazara-cycle/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#start')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#startPlace')).toHaveText('My cycle · 2 of 8');
  // Where he will begin, big and in Hebrew, with a way to change it.
  await expect(page.locator('#startAtRef')).toHaveText('פרק א׳ פסוק ג׳');
  await expect(page.locator('#changeStart')).toBeVisible();
  await expect(page.locator('#startBtn')).toBeDisabled();
  await check(page, '01-start-mic-off');

  // The whole mic bar is the button: clicking its words (not the small button) opens the mic prompt.
  const micBar = await page.locator('#micBox').boundingBox();
  expect(micBar!.height, 'the mic bar is big').toBeGreaterThanOrEqual(80);
  expect(micBar!.width, 'the mic bar is wide').toBeGreaterThanOrEqual(800);
  await expect(page.locator('#micBox')).toHaveAttribute('role', 'button');
  await page.locator('#micTitle').click();
  await expect(page.locator('#micTitle')).toHaveText('Mic is on ✓');
  await expect(page.locator('#micBox')).not.toHaveAttribute('role', 'button');
  await page.locator('#minuteButtons .chip', { hasText: '5 minutes' }).click();
  await expect(page.locator('#minuteButtons .chip.on')).toHaveText('5 minutes');
  await expect(page.locator('#startBtn')).toBeEnabled();
  await check(page, '02-start-ready');

  // My pesukim: sefer + perek, full Hebrew, "In my cycle" for the 8 sample pesukim, "I know this" for the rest.
  await page.locator('#myPesukimBtn').click();
  await expect(page.locator('#pesukimList .prow')).toHaveCount(10);
  await expect(page.locator('#pesukimList .prow').first().locator('.hebrew')).toHaveText(SAMPLE[0]);
  // Pickers in Hebrew; each pasuk's number in Hebrew letters on the right, just before the pasuk.
  await expect(page.locator('#seferPick option:checked')).toHaveText('בראשית');
  await expect(page.locator('#perekPick option:checked')).toHaveText('א׳');
  const pickers = await page.evaluate(() => ({ sefer: document.getElementById('seferPick')!.getBoundingClientRect().left, perek: document.getElementById('perekPick')!.getBoundingClientRect().left }));
  expect(pickers.sefer, 'ספר on the right, פרק on the left').toBeGreaterThan(pickers.perek);
  await expect(page.locator('#pesukimList .prow').nth(2).locator('.pnum b')).toHaveText('ג׳');
  const sides = await page.locator('#pesukimList .prow').first().evaluate(row => ({ num: row.querySelector('.pnum')!.getBoundingClientRect().left, text: row.querySelector('.hebrew')!.getBoundingClientRect().right }));
  expect(sides.num, 'number sits on the right of the pasuk').toBeGreaterThanOrEqual(sides.text - 1);
  await expect(page.locator('#pesukimList .know.in')).toHaveCount(8);
  await page.locator('#pesukimList .prow').nth(9).locator('.know').click();
  await expect(page.locator('#cycleCount')).toHaveText('📘 9 pesukim in my cycle');
  await check(page, '03-my-pesukim');
  // Taking one out asks first.
  await page.locator('#pesukimList .prow').nth(9).locator('.know').click();
  await expect(page.locator('#confirm')).toBeVisible();
  await page.locator('#confirmYes').click();
  await expect(page.locator('#cycleCount')).toHaveText('📘 8 pesukim in my cycle');
  await page.locator('#pesukimDone').click();

  // Choose a pasuk for extra practice: his place stays.
  await page.locator('#extraBtn').click();
  await expect(page.locator('#chooseList .pbox')).toHaveCount(8);
  // His place is marked in the grid.
  await expect(page.locator('#chooseList .pbox.here .pbox-num')).toHaveText('ג׳');
  await expect(page.locator('#chooseList .pbox.here .pbox-tag')).toHaveText('You are here');
  await check(page, '04-choose-pasuk');
  await page.locator('#chooseList .pbox').nth(5).click();
  await expect(page.locator('#startAtRef')).toHaveText('פרק א׳ פסוק ו׳');
  await expect(page.locator('#startAtNote')).toContainText('extra practice');
  await expect(page.locator('#startPlace')).toHaveText('My cycle · 2 of 8');
  await page.locator('#extraClear').click();
  await expect(page.locator('#startAtRef')).toHaveText('פרק א׳ פסוק ג׳');

  // Change where he starts: his place moves to the pasuk he taps.
  await page.locator('#changeStart').click();
  await expect(page.locator('#chooseTitle')).toHaveText('Where do you want to start?');
  await check(page, '04b-change-start');
  await expect(page.locator('#b3HomeRow')).toBeHidden(); await expect(page.locator('.who a[data-b3-home], .who a[href="../index.html"]')).toHaveCount(0);   // the shared Back and Home pair is the only way back
  await page.locator('#chooseList .pbox').nth(1).click();
  await expect(page.locator('#startAtRef')).toHaveText('פרק א׳ פסוק ב׳');
  await expect(page.locator('#startPlace')).toHaveText('My cycle · 1 of 8');
  await page.locator('#changeStart').click();
  await page.locator('#chooseList .pbox').nth(2).click();
  await expect(page.locator('#startAtRef')).toHaveText('פרק א׳ פסוק ג׳');

  // Live: timer, next pasuk large, sound detected, points.
  await page.locator('#minuteButtons .chip', { hasText: '2 minutes' }).click();
  await page.locator('#startBtn').click();
  await expect(page.locator('#live')).toBeVisible();
  await expect(page.locator('#liveRef')).toContainText('פרק א׳ פסוק ג׳');
  await expect(page.getByText('Short pauses are okay')).toHaveCount(0);
  await expect(page.locator('#liveHebrew')).toHaveText(SAMPLE[2]);
  // One steady sound bar that moves with his voice; its words never change.
  await expect(page.locator('#listenText')).toHaveCount(0);
  await expect(page.locator('#listen')).toHaveAttribute('data-heard', '1', { timeout: 15_000 });
  await expect.poll(async () => parseFloat(await page.locator('#listenLevel').evaluate(e => (e as HTMLElement).style.width)) || 0).toBeGreaterThan(0);
  const words: string[] = [];
  for (let i = 0; i < 8; i++) { words.push((await page.locator('#listen').innerText()).trim()); await page.waitForTimeout(250); }
  expect(new Set(words).size, 'the sound bar words stay the same: ' + words.join(' | ')).toBe(1);
  // The timer is small and calm: much smaller than the pasuk.
  const timerSize = parseFloat(await page.locator('#timer').evaluate(e => getComputedStyle(e).fontSize));
  const pasukSize = parseFloat(await page.locator('#liveHebrew').evaluate(e => getComputedStyle(e).fontSize));
  expect(timerSize, 'timer font').toBeLessThanOrEqual(22);
  expect(timerSize * 1.4, 'timer much smaller than the pasuk').toBeLessThan(pasukSize);
  await check(page, '05-live');
  // Round and round (owner, 25 Dec 2026): Previous on his first pasuk goes to the last one, Next goes on past the end.
  await expect(page.locator('#prevPasuk')).toBeEnabled();
  await page.locator('#prevPasuk').click();
  await expect(page.locator('#liveRef')).toContainText('פרק א׳ פסוק ב׳');
  await page.locator('#nextPasuk').click();
  await expect(page.locator('#liveRef')).toContainText('פרק א׳ פסוק ג׳');
  await page.locator('#nextPasuk').click();
  await expect(page.locator('#liveRef')).toContainText('פרק א׳ פסוק ד׳');
  // Many pesukim: his whole cycle in order from his place, in one box; the timer keeps going.
  await page.locator('#viewMany').click();
  await expect(page.locator('#liveHebrew')).toBeHidden();
  await expect(page.locator('#liveMany .mrow')).toHaveCount(8);
  await expect(page.locator('#liveMany .mref').first()).toContainText('פרק א׳ פסוק ג׳');
  await expect(page.locator('#liveMany .mref').last()).toContainText('פרק א׳ פסוק ב׳');
  const tMany = await page.locator('#timer').textContent();
  await expect(page.locator('#timer')).not.toHaveText(tMany || '', { timeout: 4000 });
  await check(page, '05b-live-many-pesukim');
  await page.locator('#viewOne').click();
  await expect(page.locator('#liveRef')).toContainText('פרק א׳ פסוק ד׳');
  await page.locator('#pauseBtn').click();
  await expect(page.locator('#listen')).toHaveAttribute('data-state', 'paused');
  expect((await page.locator('#listen').innerText()).trim(), 'paused: same words').toBe(words[0]);
  const t1 = await page.locator('#timer').textContent();
  await page.waitForTimeout(1500);
  await expect(page.locator('#timer')).toHaveText(t1 || '');
  await page.locator('#pauseBtn').click();
  await page.locator('#finishBtn').click();

  // Which pesukim did you review?
  await expect(page.locator('#after')).toBeVisible();
  await expect(page.locator('#sumSoundText')).toHaveText('Sound detected');
  // First and last pasuk (owner, 25 Dec 2026): prefilled with where he started and the pasuk on screen; no tick per pasuk.
  const box = (i: number) => page.locator('#reviewList .pbox').nth(i);
  await expect(page.locator('#reviewList .perek-tab.on')).toHaveText(/פרק א׳/);
  await expect(page.locator('#reviewList .pbox')).toHaveCount(8);
  await expect(page.locator('#reviewList .pbox .pbox-num')).toHaveText(['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ז׳', 'ח׳']);
  await expect(box(0).locator('.pbox-words')).toHaveText('בְּרֵאשִׁית בָּרָא אֱלֹהִים…');
  await expect(page.locator('#rangeFirstRef')).toHaveText('פרק א׳ פסוק ג׳');
  await expect(page.locator('#rangeLastRef')).toHaveText('פרק א׳ פסוק ד׳');
  await expect(page.locator('#saveReviewed')).toHaveText('Save 2 pesukim ›');
  await expect(box(2)).toHaveClass(/first/); await expect(box(3)).toHaveClass(/last/);
  // All pesukim: the whole round, each pasuk once.
  await page.locator('#rangeAll').click();
  await expect(page.locator('#saveReviewed')).toHaveText('Save 8 pesukim ›');
  await expect(page.locator('#reviewList .pbox.inrange')).toHaveCount(8);
  // One pasuk: a tap sets first and last to it.
  await box(6).click();
  await expect(page.locator('#saveReviewed')).toHaveText('Save 1 pasuk ›');
  await expect(box(6)).toHaveClass(/first/);
  // Wrapping: from ז׳ round the end to ב׳ is 4 pesukim.
  await page.locator('#rangeLast').click(); await box(1).click();
  await expect(page.locator('#saveReviewed')).toHaveText('Save 4 pesukim ›');
  await expect(page.locator('#reviewList .pbox.inrange')).toHaveCount(2);
  // Back to ג׳ to ד׳.
  await page.locator('#rangeFirst').click(); await box(2).click(); await box(3).click();
  await expect(page.locator('#saveReviewed')).toHaveText('Save 2 pesukim ›');
  await expect(page.locator('#reviewList .perek-tab.on')).toContainText('2 ✓');
  // The note under Save is clear of the button and its 4 px lower edge.
  expect(await page.evaluate(() => { const b = document.getElementById('saveReviewed')!.getBoundingClientRect(), n = document.querySelector('.save-row + .muted')!.getBoundingClientRect(); return n.top - b.bottom; }), 'gap under Save').toBeGreaterThanOrEqual(6);
  await check(page, '06-which-pesukim');
  await page.locator('#saveReviewed').click();
  await expect(page.locator('#start')).toBeVisible();
  // Pasuk 3 and 4 moved him on.
  await expect(page.locator('#startPlace')).toHaveText('My cycle · 4 of 8');
  await expect(page.locator('#startAtRef')).toHaveText('פרק א׳ פסוק ה׳');
  await expect(page.locator('#notice')).toContainText('moved forward 2 pesukim');
  await expect(page.locator('#reviewStats')).toHaveText('📖 Pesukim reviewed: 2 this week · 2 all-time');
  // "Pesukim reviewed" stays inside its own column, left of the divider (it used to run through it).
  expect(await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('reviewStats')!); return document.querySelector('.cycle-text')!.getBoundingClientRect().right - r.getBoundingClientRect().right; }), 'review totals end before the divider').toBeGreaterThanOrEqual(4);
  await check(page, '07-start-after-save');
});
