'use strict';
// Browser test for the Chayus Meter panel on the real ET and WT pages.
// A generated tone stands in for the microphone. No account or server is used: the signed-out tests have no
// student, so nothing is sent; the level tests replace the points link with a recorder.
const { test, expect } = require('@playwright/test');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml' };
let server, origin;

// The generated-tone microphone below only works in Chromium (Firefox and WebKit refuse an AudioContext
// started without a click). Real school computers are checked by hand on the staging preview.
test.skip(({ browserName }) => browserName !== 'chromium', 'generated-tone microphone needs Chromium');
// The quiet-versus-shout test runs about 40 seconds of real time on purpose.
test.setTimeout(120000);

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    // These pages now sit behind the closed-by-default access gate, which needs a signed-in boy. This test is about the meter panel, not access
    // (access has its own tests), so the page is served without the gate script.
    if (new URL(req.url, 'http://x').pathname.endsWith('/game-gate.js')) { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(''); }
    const file = path.normalize(path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + server.address().port;
});
test.afterAll(() => server && server.close());

// Replace getUserMedia with a tone we control. Records every call and every track stop.
async function fakeMic(page, mode) {
  await page.addInitScript(mode => {
    window.__mic = { calls: 0, stopped: 0, level: 0.1 };
    navigator.mediaDevices.getUserMedia = async () => {
      window.__mic.calls++;
      if (mode === 'denied') throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
      if (mode === 'none') throw Object.assign(new Error('none'), { name: 'NotFoundError' });
      const ctx = new AudioContext(); await ctx.resume();
      const osc = ctx.createOscillator(); const gain = ctx.createGain(); const dest = ctx.createMediaStreamDestination();
      // Speech-like: the loudness rises and falls like words, driven by an oscillator on the AUDIO clock (so it also varies
      // when the page's fake clock is stepped). A perfectly steady tone is correctly not counted as speech.
      const burst = ctx.createGain(); burst.gain.value = 0.8;
      const lfo = ctx.createOscillator(); const lfoDepth = ctx.createGain();
      lfo.type = 'square'; lfo.frequency.value = 2.3; lfoDepth.gain.value = 0.2;
      lfo.connect(lfoDepth); lfoDepth.connect(burst.gain); lfo.start();
      osc.frequency.value = 220; gain.gain.value = 0.1; osc.connect(gain); gain.connect(burst); burst.connect(dest); osc.start();
      window.__mic.level = 0.1;
      setInterval(() => { gain.gain.value = window.__mic.level; }, 100);
      const stream = dest.stream;
      stream.getTracks().forEach(track => { const stop = track.stop.bind(track); track.stop = () => { window.__mic.stopped++; stop(); }; });
      return stream;
    };
    window.__netCalls = [];
    for (const name of ['fetch']) {
      const real = window[name].bind(window);
      window[name] = (...args) => { window.__netCalls.push(String(args[0])); return real(...args); };
    }
  }, mode);
}

// Replaces the points link with a recorder that behaves like the server (levels at 1, 3, 5, ... counted minutes).
async function fakePoints(page) {
  await page.addInitScript(() => {
    const minutes = [1, 3, 5, 7, 10, 14, 18, 22, 26, 30];
    window.__reports = [];
    let total = 0;
    window.ChayusPoints = {
      status: async () => ({ ok: true, countedSeconds: total, level: 0, points: 0 }),
      report: async seconds => {
        window.__reports.push(seconds);
        total = Math.max(total, seconds);
        const level = minutes.filter(m => total >= m * 60).length;
        return { ok: true, countedSeconds: total, level, points: level };
      }
    };
  });
}

for (const cls of ['et', 'wt']) {
  test.describe(`${cls.toUpperCase()} page`, () => {
    test('levels: counted time moves the level, a celebration shows, and only numbers are reported', async ({ page }) => {
      await page.clock.install();
      await fakePoints(page);
      await fakeMic(page, 'ok');
      await page.goto(`${origin}/davening_student_app_${cls}/index.html`);
      await expect(page.locator('#chayusLevelName')).toHaveText('Level 0 · Getting started');
      // The celebration hides itself after a few seconds (on the page's clock), so record it when it appears.
      await page.evaluate(() => {
        window.__celebrations = [];
        new MutationObserver(() => { const box = document.getElementById('chayusCelebrate'); if (!box.hidden) window.__celebrations.push(box.innerText.replace(/\s+/g, ' ')); })
          .observe(document.getElementById('chayusCelebrate'), { attributes: true, childList: true });
      });
      await page.getByRole('button', { name: /Turn on My Chayus Meter/ }).click();
      await expect(page.locator('#chayusStatus')).toContainText('Microphone on');
      // Step the fake clock with short real pauses so the audio-clock "words" move between steps.
      const step = async seconds => { for (let i = 0; i < seconds; i++) { await page.clock.runFor(1000); await page.waitForTimeout(70); } };
      await step(20);
      await expect(page.locator('#chayusLevelNext')).toContainText('until Level 1 · Spark');
      await step(75); // a flat 1 second per second of voice (loudness no longer counts double), so allow extra time
      await expect(page.locator('#chayusLevelName')).toHaveText('Level 1 · Spark');
      expect((await page.evaluate(() => window.__celebrations)).join(' | ')).toContain('Level 1: Spark');
      await expect(page.locator('#chayusPoints')).toHaveText('1 / 10 points today');
      const reports = await page.evaluate(() => window.__reports);
      expect(reports.length).toBeGreaterThan(0);
      expect(reports.every(value => typeof value === 'number' && Number.isFinite(value))).toBe(true);
      expect(Math.max(...reports)).toBeGreaterThanOrEqual(60);
      // Pausing hands over the latest total, and turning the microphone off keeps the level on screen.
      await page.getByRole('button', { name: /Pause/ }).click();
      await page.getByRole('button', { name: 'Turn microphone off' }).click();
      await expect(page.locator('#chayusLevelName')).toHaveText('Level 1 · Spark');
      expect(await page.locator('.chayus-panel').innerText()).not.toMatch(/d+s*%/);
    });

    test('REGRESSION: a loud voice earns real time only, never double', async ({ page }) => {
      await page.clock.install();
      await fakePoints(page);
      await fakeMic(page, 'ok');
      await page.goto(`${origin}/davening_student_app_${cls}/index.html`);
      // Taken just before the meter starts, on the page's own (installed) clock.
      const startedAt = await page.evaluate(() => performance.now());
      await page.getByRole('button', { name: /Turn on My Chayus Meter/ }).click();
      await expect(page.locator('#chayusStatus')).toContainText('Microphone on');
      await page.evaluate(() => { window.__mic.level = 0.6; }); // a strong voice: used to count 2x
      for (let i = 0; i < 63; i++) { await page.clock.runFor(1000); await page.waitForTimeout(70); }
      await page.getByRole('button', { name: /Pause/ }).click(); // hands over the running total
      // How long the meter really ran. page.clock.install() does not freeze the clock: it keeps running in real time and
      // each runFor adds on top, so this is 63 s plus the real time the loop took (more on a slow or busy machine).
      // The old fixed limit (62) failed on slower machines without any double counting.
      const ranFor = (await page.evaluate(() => performance.now()) - startedAt) / 1000;
      const reports = await page.evaluate(() => window.__reports);
      expect(reports.length).toBeGreaterThan(0);
      const counted = Math.max(...reports);
      test.info().annotations.push({ type: 'meter', description: `counted ${counted} s of ${ranFor.toFixed(1)} s` });
      expect(ranFor).toBeGreaterThanOrEqual(63);
      // A strong voice earns at most the time that really passed, minus the 3 s room-sound start-up (a 2x count would give
      // about twice the time)...
      expect(counted).toBeLessThanOrEqual(ranFor - 2);
      // ...and it is still counted, give or take a few breaths.
      expect(counted).toBeGreaterThanOrEqual(ranFor - 10);
      await expect(page.locator('#chayusLevelName')).not.toHaveText(/Level [2-9]/);
    });

    test('nothing starts by itself; permission is asked only on a click', async ({ page }) => {
      await fakeMic(page, 'ok');
      await page.goto(`${origin}/davening_student_app_${cls}/index.html`);
      await expect(page.locator('.chayus-panel')).toBeVisible();
      expect(await page.evaluate(() => window.__mic.calls)).toBe(0);
      await expect(page.locator('#chayusStatus')).toContainText('microphone is off');
      await page.getByRole('button', { name: /Turn on My Chayus Meter/ }).click();
      await expect(page.locator('#chayusStatus')).toContainText('Microphone on');
      expect(await page.evaluate(() => window.__mic.calls)).toBe(1);
    });

    test('a quiet voice and a shout draw the same meter; only a gentle reminder for shouting', async ({ page }) => {
      await fakeMic(page, 'ok');
      await page.goto(`${origin}/davening_student_app_${cls}/index.html`);
      await page.getByRole('button', { name: /Turn on My Chayus Meter/ }).click();
      await expect(page.locator('#chayusLive')).toHaveText('I hear you davening!', { timeout: 8000 });
      await page.waitForTimeout(22000); // let the meter settle at a comfortable voice
      const quiet = Number(await page.locator('#chayusCircle').evaluate(el => getComputedStyle(el).getPropertyValue('--chayus-flame')));
      await page.evaluate(() => { window.__mic.level = 0.9; });
      await page.waitForTimeout(8000);
      const loud = Number(await page.locator('#chayusCircle').evaluate(el => getComputedStyle(el).getPropertyValue('--chayus-flame')));
      expect(Math.abs(loud - quiet)).toBeLessThan(0.05);
      await expect(page.locator('#chayusLive')).toHaveText('A comfortable voice is perfect. No need to be loud.');
      expect(await page.locator('.chayus-panel').innerText()).not.toMatch(/\d+\s*%/);
    });

    test('pause, resume and off release the microphone; nothing leaves the computer', async ({ page }) => {
      await fakeMic(page, 'ok');
      await page.goto(`${origin}/davening_student_app_${cls}/index.html`);
      await page.getByRole('button', { name: /Turn on My Chayus Meter/ }).click();
      await expect(page.locator('#chayusStatus')).toContainText('Microphone on');
      await page.waitForTimeout(5000); // past the short room-sound calibration, so some time is measured
      await page.getByRole('button', { name: /Pause/ }).click();
      await expect(page.locator('#chayusStatus')).toContainText('Paused');
      expect(await page.evaluate(() => window.__mic.stopped)).toBeGreaterThan(0);
      await page.getByRole('button', { name: /Resume/ }).click();
      await expect(page.locator('#chayusStatus')).toContainText('picked up where it left off');
      await page.getByRole('button', { name: 'Turn microphone off' }).click();
      await expect(page.locator('#chayusStatus')).toContainText('no audio was saved or sent');
      await expect(page.getByRole('button', { name: /Turn on My Chayus Meter/ })).toBeVisible();
      expect(await page.evaluate(() => window.__netCalls.filter(u => /chayus|davening|cloudfunctions|firebase/i.test(u) && !/[?&]fresh=/.test(u)) /* the page's own uncached update check (fresh-page.js) is not student data */)).toEqual([]);
    });

    for (const mode of ['denied', 'none']) {
      test(`${mode} microphone: meter stays off and davening still works`, async ({ page }) => {
        await fakeMic(page, mode);
        await page.goto(`${origin}/davening_student_app_${cls}/index.html`);
        await page.getByRole('button', { name: /Turn on My Chayus Meter/ }).click();
        await expect(page.locator('#chayusStatus')).toContainText('You can daven normally');
        await expect(page.getByRole('button', { name: /Turn on My Chayus Meter/ })).toBeVisible();
        await expect(page.locator('#playBtn, .controls .big').first()).toBeVisible();
      });
    }

    test('encouragement appears about every two and a half minutes of davening', async ({ page }) => {
      await page.clock.install();
      await fakeMic(page, 'ok');
      await page.goto(`${origin}/davening_student_app_${cls}/index.html`);
      await page.getByRole('button', { name: /Turn on My Chayus Meter/ }).click();
      await expect(page.locator('#chayusStatus')).toContainText('Microphone on');
      const initial = await page.locator('#chayusFeedback').innerText();
      await page.clock.runFor(140000);
      expect(await page.locator('#chayusFeedback').innerText()).toBe(initial);
      await page.clock.runFor(20000);
      await expect(page.locator('#chayusFeedback')).not.toHaveText(initial);
      await expect(page.locator('#chayusFeedback')).toHaveText(/Keep|Wonderful/);
    });
  });
}

test.describe('Student Chayus page (opened from Learning Island)', () => {
  test('shows only the meter: no player, no audio, mic off until a click, then pause and off work', async ({ page }) => {
    await fakeMic(page, 'ok');
    await page.goto(`${origin}/chayus-meter/index.html`);
    await expect(page.locator('.chayus-panel')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: /My Chayus Meter/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Back to Learning Island/ })).toHaveAttribute('href', '../index.html');
    expect(await page.locator('audio, video, #playBtn, .controls').count()).toBe(0);
    expect(await page.evaluate(() => window.__mic.calls)).toBe(0);
    await page.getByRole('button', { name: /Turn on My Chayus Meter/ }).click();
    await expect(page.locator('#chayusStatus')).toContainText('Microphone on');
    await page.getByRole('button', { name: /Pause/ }).click();
    await expect(page.locator('#chayusStatus')).toContainText('Paused');
    await page.getByRole('button', { name: 'Turn microphone off' }).click();
    await expect(page.locator('#chayusStatus')).toContainText('no audio was saved or sent');
    expect(await page.evaluate(() => window.__netCalls.filter(u => /chayus|davening|cloudfunctions/i.test(u) && !/[?&]fresh=/.test(u)))).toEqual([]);
  });
});
