import { test, expect, type Page } from '@playwright/test';
import { credentials, teacherPage, studentPage, openPosuk, wholePosuk, recordPart, shooter, LAUNCH } from './posuk-smaller-common';
import { branchBuild } from './branch-build';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Issue 1641: the teacher's example has a bar with the time, and a speed. Fictional boy, teacher and recordings (plain tones), the run's own class.
const SITE = (process.env.FTT_EXAMPLE_SITE || '').replace(/\/$/, '');
const CLASS = process.env.FTT_EXAMPLE_CLASS || '';
const shot = shooter(process.env.FTT_EXAMPLE_SHOTS || '');
test.skip(!SITE || !CLASS || !credentials, 'NOT VERIFIED: FTT_EXAMPLE_SITE, FTT_EXAMPLE_CLASS and credentials are required');
test.use({ launchOptions: LAUNCH });
test.setTimeout(420000);

const at = (page: Page, n = 0) => page.evaluate(n => { const l = (window as any).__audios.filter((a: any) => !a.muted && a.isConnected === false && a.src); const a = l[l.length - 1 - n]; return { t: a.currentTime, paused: a.paused, rate: a.playbackRate, pitch: a.preservesPitch }; }, n);
const playing = (page: Page) => page.evaluate(() => (window as any).__audios.filter((a: any) => !a.muted && !a.paused).length);
const work = (page: Page) => page.evaluate(async () => {
  const w = window as any, id = w.eval('studentId'), out: any = {};
  for (const k of ['attempts', 'submissions', 'reviews']) {
    const v = (await w.firebase.database().ref('posukPractice/' + k + '/' + id).once('value')).val() || {};
    out[k] = k === 'submissions' ? Object.values(v).filter((s: any) => /^ChayeiSarah_23_1[45]/.test(s.selectionKey)) : Object.fromEntries(Object.entries(v).filter(([n]) => /^ChayeiSarah_23_1[45]/.test(n)));
  }
  return JSON.stringify(out);
});

test('seek first, middle and end, pause and resume, speed, another posuk, several pesukim; his own work stays as it was', async ({ browser: real }) => {
  const browser = await branchBuild(real, SITE);   // no free preview place: this branch's own pages, only in this browser
  const t = await teacherPage(browser, SITE, CLASS);
  const lengths = await t.evaluate(async cls => {
    const w = window as any, put = (n: number, audio: string, mime: string) => w.firebase.database().ref('posukPractice/translationAudio/' + cls + '/Bereishis_23_' + n).set({ audio, mime, updatedAt: Date.now() });
    const url = (b: Blob) => new Promise<string>(y => { const r = new FileReader(); r.onload = () => y(String(r.result)); r.readAsDataURL(b); });
    // 23:14: 75 seconds. 23:15: 20 seconds made by the browser's own recorder, which does not say how long it is.
    const rate = 8000, n = rate * 75, v = new DataView(new ArrayBuffer(44 + n)), s = (o: number, x: string) => [...x].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    s(0, 'RIFF'); v.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); s(36, 'data'); v.setUint32(40, n, true);
    for (let i = 0; i < n; i++) v.setUint8(44 + i, 128 + Math.round(20 * Math.sin(i * (0.2 + Math.floor(i / rate) / 200))));
    await put(14, await url(new Blob([v.buffer], { type: 'audio/wav' })), 'audio/wav');
    const ac = new AudioContext(), o = ac.createOscillator(), d = ac.createMediaStreamDestination(); o.connect(d); o.start(); await ac.resume();
    const rec = new MediaRecorder(d.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 32000 }), bits: Blob[] = [];
    rec.ondataavailable = e => bits.push(e.data);
    const done = new Promise(y => { rec.onstop = y; }); rec.start(1000); await new Promise(y => setTimeout(y, 20000)); rec.stop(); await done;
    const made = await url(new Blob(bits, { type: 'audio/webm' })); await put(15, made, 'audio/webm');
    const a = new Audio(made); await new Promise(y => { a.onloadedmetadata = y; }); return a.duration;
  }, CLASS);
  expect(Number.isFinite(lengths), 'the second example really does not say its length').toBe(false);

  const page = await studentPage(browser, SITE, CLASS);
  await page.addInitScript(() => { const Real = window.Audio; (window as any).__audios = []; (window as any).Audio = function (...a: any[]) { const x = new (Real as any)(...a); (window as any).__audios.push(x); return x; }; (window as any).Audio.prototype = Real.prototype; });
  await openPosuk(page, SITE, 23, 14); await wholePosuk(page);
  // One finished part of his own, so we can see that nothing here touches it.
  await page.locator('#smallOnBtn').click(); await recordPart(page, 0);
  const before = await work(page); expect(before).toContain('partAudio');
  const play = page.locator('.teacher-help-btn'), stop = page.locator('.teacher-help-stop'), seek = page.locator('.teacher-help-seek'), time = page.locator('.teacher-help-time'), rate = page.locator('.teacher-help-rate'), mic = page.locator('.split-row[data-part="1"] .seal-btn');
  const locked = /teacher-audio-locked/;
  await play.scrollIntoViewIfNeeded();
  await expect(time).toHaveText('0:00 / 1:15'); await expect(rate).toHaveValue('1');
  await shot(page, '1-the-example-before-playing');

  // While stopped he picks a place and a speed: nothing starts, he can still record.
  const box = (await seek.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await rate.selectOption('0.5'); await page.waitForTimeout(800);
  expect((await at(page)).paused).toBe(true); expect((await at(page)).t).toBeGreaterThan(34); expect((await at(page)).t).toBeLessThan(41);
  await expect(mic).not.toHaveClass(locked);
  // Play goes on from there, half speed, same voice; the record buttons are locked.
  await play.click(); await expect(play).toHaveText(/Pause/); await expect(mic).toHaveClass(locked);
  const p0 = await at(page); await page.waitForTimeout(3000); const p1 = await at(page);
  expect(p0.t).toBeGreaterThan(34); expect(p1.t - p0.t).toBeGreaterThan(0.9); expect(p1.t - p0.t).toBeLessThan(2.2); expect(p1.pitch).toBe(true);
  await shot(page, '2-playing-from-the-middle-at-half-speed');
  // Speed and place while it plays: it goes on playing.
  await rate.selectOption('1.5'); expect((await at(page)).paused).toBe(false); await expect(mic).toHaveClass(locked);
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height / 2); await page.waitForTimeout(300); expect((await at(page)).paused).toBe(false); expect((await at(page)).t).toBeLessThan(25);
  // Pause, move with the keys, resume from exactly there.
  await play.click(); await expect(play).toHaveText(/▶ Play/); await expect(mic).not.toHaveClass(locked);
  const held = (await at(page)).t;
  await seek.focus(); await page.keyboard.press('ArrowRight'); expect((await at(page)).t).toBeCloseTo(held + 5, 0);
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Home'); expect((await at(page)).t).toBe(0);
  await page.keyboard.press('PageUp'); expect((await at(page)).t).toBeCloseTo(15, 0); await page.waitForTimeout(600);
  expect((await at(page)).paused, 'moving never starts it').toBe(true); await expect(time).toHaveText('0:15 / 1:15');
  await shot(page, '3-paused-at-a-chosen-place');
  await play.click(); await page.waitForTimeout(500); expect((await at(page)).t).toBeGreaterThan(14.9);
  // The end: it finishes, the lock opens, and the next time starts from the beginning.
  await seek.focus(); await page.keyboard.press('End');
  await expect(play).toHaveText(/Hear it/, { timeout: 10000 }); await expect(mic).not.toHaveClass(locked); await expect(time).toHaveText('0:00 / 1:15');
  await play.click(); await stop.click(); await expect(stop).toBeHidden(); await expect(time).toHaveText('0:00 / 1:15');
  // His own recording never plays together with it.
  await play.click(); await page.locator('.split-row[data-part="0"] audio').evaluate((a: HTMLAudioElement) => a.play());
  await expect(play).toHaveText(/▶ Play/); expect(await playing(page)).toBe(0);
  await play.click(); expect(await page.locator('.split-row[data-part="0"] audio').evaluate((a: HTMLAudioElement) => a.paused)).toBe(true);

  // Another posuk while it plays: it stops, and the new one shows its own length although the recording does not say it.
  await page.locator('#nextPosukBtn').click();
  await expect(time).toHaveText(/0:00 \/ 0:(19|20|21)/, { timeout: 60000 }); expect(await playing(page)).toBe(0); await expect(play).toHaveText(/Hear it/);
  const b2 = (await seek.boundingBox())!; await seek.scrollIntoViewIfNeeded(); void b2;
  await seek.focus(); await page.keyboard.press('PageUp'); await expect(time).toHaveText(/^0:15/);
  await play.click(); await page.waitForTimeout(1200); const w = await at(page); expect(w.t).toBeGreaterThan(15); expect(w.t).toBeLessThan(20);
  await shot(page, '4-a-recording-made-in-the-browser'); await stop.click();

  // Several pesukim: each has its own, only one plays.
  await page.goto(`${SITE}/record_pesukim/student.html?sefer=Bereishis&perek=23&posuk=14&endPosuk=15`, { waitUntil: 'domcontentloaded' });
  await expect(play).toHaveCount(2, { timeout: 60000 });
  await play.nth(0).click(); await play.nth(1).click(); await expect(play.nth(0)).toHaveText(/Hear it/); await expect(play.nth(1)).toHaveText(/Pause/);
  expect(await playing(page)).toBe(1);
  await rate.nth(0).selectOption('0.75'); await expect(rate.nth(1)).toHaveValue('0.75');
  await shot(page, '5-several-pesukim'); await stop.nth(1).click();
  const hits = await overlapsAtEverySize(page); expect(hits, JSON.stringify(hits)).toEqual([]);
  await page.setViewportSize({ width: 390, height: 800 }); await play.nth(0).scrollIntoViewIfNeeded(); await shot(page, '6-phone-several');
  await openPosuk(page, SITE, 23, 14); await expect(page.locator('.split-row.recorded')).toHaveCount(1, { timeout: 60000 }); await play.scrollIntoViewIfNeeded(); await shot(page, '7-phone-one-posuk');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'nothing sticks out sideways').toBe(true);
  expect(await work(page), 'his saved parts, sent work and grades did not change').toBe(before);
  await page.setViewportSize({ width: 1366, height: 768 }); await wholePosuk(page);
  await t.evaluate(cls => (window as any).firebase.database().ref('posukPractice/translationAudio/' + cls).update({ Bereishis_23_14: null, Bereishis_23_15: null }).catch(() => Promise.all([14, 15].map(n => (window as any).firebase.database().ref('posukPractice/translationAudio/' + cls + '/Bereishis_23_' + n).remove()))), CLASS);
});
