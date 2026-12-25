import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
import { openUpload } from './class-activities-ui';

// The natural male voice (owner 23 Dec 2026) in Shorashim and in Class Activities: a real clip from the staging server plays to its
// end, a second press needs no server, another boy gets the saved clip, the backup is a natural man's voice, and never the robotic one.
// Needs the staging functions spokenWord and classActivityServe of this branch. Fictional accounts and the run's own temporary class only.
const SITE = String(process.env.FTT_VOICE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_VOICE_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_VOICE_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<BRANCH>), never a shared one.');
const LABEL = 'Temp Test ' + CLASS.slice(5), TITLE = 'Voice sample activity', FIXTURE = path.join(__dirname, 'fixtures', 'class-activity-voice.html');
const SHOTS = process.env.FTT_VOICE_SHOTS || path.join('staging-results', 'natural-voice-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const boys = (credentials?.studentAccounts || []).filter(s => s.classId === 'TEST-ALEF').slice(0, 2);
const owner = credentials?.adultAccounts.find(a => a.role === 'owner'), teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || boys.length < 2 || !owner || !teacherAccount, 'NOT VERIFIED: set FTT_VOICE_PREVIEW, FTT_VOICE_CLASS and the fictional staging credentials');
test.describe.configure({ mode: 'serial' });
test.setTimeout(4 * 60 * 1000);

let n = 0;
const shot = async (p: Page, name: string) => { n += 1; await p.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
// Notes every real clip that plays to its end (with its length) and everything the browser's own voice is asked to say.
async function newPage(browser: Browser, voices: string[] = []) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx);
  await ctx.addInitScript((names: string[]) => {
    const w = window as any; w.__clips = []; w.__browser = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: any) {
      if (!this.__noted) { this.__noted = true; this.addEventListener('ended', () => { if (String(this.src).startsWith('data:audio/mpeg')) w.__clips.push(this.duration); }); }
      return play.call(this);
    };
    try {
      window.speechSynthesis.getVoices = () => names.map(name => ({ name, lang: 'en-US' })) as any;
      const U = window.SpeechSynthesisUtterance;
      w.SpeechSynthesisUtterance = function (t: string) { const u: any = new U(t); Object.defineProperty(u, 'voice', { writable: true, value: null }); return u; };
      if (window.top === window) window.speechSynthesis.speak = (u: any) => { w.__browser.push(u.voice ? u.voice.name : 'DEFAULT'); setTimeout(() => u.onend && u.onend(), 50); };
    } catch (_) { /* no speech in this browser */ }
  }, voices);
  const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p;
}
async function signInBoy(p: Page, boy: { name: string; passcode: string }) {
  await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
  const pick = p.getByRole('button', { name: LABEL });
  await pick.or(p.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
// Shorashim's own 🔊 button with a word from the word list (the same button and handler the page uses everywhere).
async function openShorashim(p: Page) {
  await p.goto(SITE + '/shorashim/revamp/index.html', { waitUntil: 'domcontentloaded' });
  await expect(p.locator('#v-home').or(p.locator('#v-pintro')).locator('visible=true')).toBeVisible({ timeout: 45000 });
}
async function press(p: Page, word: string) {
  await p.evaluate(w => {
    let b = document.getElementById('voiceTest') as HTMLButtonElement | null;
    if (!b) { b = document.createElement('button'); b.id = 'voiceTest'; b.className = 'say big'; b.textContent = '🔊'; document.querySelector('header.top')!.appendChild(b); }
    b.dataset.say = w;
  }, word);
  await p.locator('#voiceTest').click();
}
const clips = (p: Page) => p.evaluate(() => (window as any).__clips as number[]), spokenByBrowser = (p: Page) => p.evaluate(() => (window as any).__browser as string[]);
const posts = (p: Page) => { const list: number[] = []; p.on('response', r => { if (/\/spokenWord$/.test(r.url()) && r.request().method() === 'POST') list.push(r.status()); }); return list; };

let boy1: Page, boy2: Page, teacher: Page, activityId = '';
const call = (p: Page, body: Record<string, unknown>) => p.evaluate(async b => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return r.json().catch(() => ({}));
}, body);

test.beforeAll(async ({ browser }) => {
  test.setTimeout(4 * 60 * 1000);
  const o = await newPage(browser); await signInAdult(o, owner!, SITE);
  await o.evaluate(c => (window as any).firebase.database().ref('b3Games/workspaces/b3-2026/classes/' + c + '/toolGrants/class-activities').set(true), CLASS);
  // The first boy already knows ten words, so his home screen has Shorashim's own 🔊 buttons (the class and all of this is deleted after the run).
  const ids: string[] = JSON.parse(await (await o.request.get(SITE + '/shorashim/revamp/bank.json')).text()).levels[0].ids.slice(0, 10);
  const word = { s: 'learning', right: { heb_to_meaning: 2 }, wrong: {}, rightDays: ['2026-12-01'], recheck: 0, due: '2026-12-08', gap: 1, recent: [], first: '2026-12-01', last: '2026-12-08', lastAct: 'match', m: 0, src: 'new' };
  await o.evaluate(async ([c, list, w]: any) => {
    const base = (window as any).firebase.database().ref(`shorashimPath/b3-2026/${c}/students/test_student_alef`);
    await base.child('words').update(Object.fromEntries(list.map((id: string) => [id, w])));
    await base.child('profile').update({ start: 1, startBy: 'test', placedAt: 1, level: 1, openLevels: [1], completed: [] });
  }, [CLASS, ids, word]);
  boy1 = await newPage(browser); boy2 = await newPage(browser); teacher = await newPage(browser);
  await signInBoy(boy1, boys[0]); await signInBoy(boy2, boys[1]); await signInAdult(teacher, teacherAccount!, SITE);
});
test.afterAll(async () => {
  try { if (activityId) await call(teacher, { action: 'delete', id: activityId }); } catch { /* already gone */ }
  for (const c of contexts) await c.close();
});

test('Shorashim: 🔊 plays a real clip to its end; again and after a reload it needs no server; the next boy hears it too', async () => {
  const seen = posts(boy1); await openShorashim(boy1);
  await press(boy1, 'Land'); await expect.poll(() => clips(boy1), { timeout: 20000 }).toHaveLength(1);
  expect((await clips(boy1))[0], 'a word lasts about a second').toBeGreaterThan(0.3); expect(seen).toEqual([200]);
  await press(boy1, 'Land'); await expect.poll(() => clips(boy1)).toHaveLength(2); expect(seen, 'the second press used the saved word').toEqual([200]);
  // Some test browsers throw away everything a page saves when it reloads. Then the word is simply fetched again (the server has it saved).
  await boy1.evaluate(async () => { try { await (await caches.open('probe')).put(location.origin + '/_probe', new Response('x')); } catch { /* no saving here */ } });
  await openShorashim(boy1);
  const keeps = await boy1.evaluate(async () => { try { return !!(await (await caches.open('probe')).match(location.origin + '/_probe')); } catch { return false; } });
  const ourCopy = await boy1.evaluate(async () => { try { return (await (await caches.open('sols-voice-v1')).keys()).length; } catch { return -1; } });
  console.log('browser keeps saved data after a reload: ' + keeps + '; our saved words: ' + ourCopy);
  await press(boy1, 'Land'); await expect.poll(() => clips(boy1), { timeout: 20000 }).toHaveLength(1);
  expect(seen, 'also after a reload').toEqual(keeps ? [200] : [200, 200]);
  expect(await spokenByBrowser(boy1), 'the browser voice was never used').toEqual([]);
  await openShorashim(boy2);
  const reply = boy2.waitForResponse(r => /\/spokenWord$/.test(r.url()) && r.request().method() === 'POST'); await press(boy2, 'Land');
  expect((await (await reply).json()).made, 'made once, for every boy').toBe(false); await expect.poll(() => clips(boy2), { timeout: 20000 }).toHaveLength(1);
  await shot(boy1, 'shorashim-with-the-natural-voice');
});

test("Shorashim: the page's own 🔊 buttons speak, one after another", async () => {
  await openShorashim(boy1);
  const own = boy1.locator('#tiles .tile .say'); await expect(own.first()).toBeVisible({ timeout: 20000 });
  for (let i = 0; i < 3; i++) { await own.nth(i).click(); await expect.poll(async () => (await clips(boy1)).length, { message: 'word ' + (i + 1), timeout: 20000 }).toBe(i + 1); }
  expect(await spokenByBrowser(boy1)).toEqual([]);
  await shot(boy1, 'shorashim-own-speaker-buttons');
});

// A short film for the owner: the page, and every clip with the moment it began (put together with ffmpeg afterwards; a browser film has no sound).
test('Shorashim: film of five words, with their sound', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'one film is enough');
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, recordVideo: { dir: SHOTS, size: { width: 1366, height: 768 } } }); contexts.push(ctx);
  await ctx.addInitScript(() => {
    const w = window as any, play = HTMLMediaElement.prototype.play; w.__film = [];
    HTMLMediaElement.prototype.play = function (this: any) { const src = String(this.src); return play.call(this).then(() => { if (src.startsWith('data:audio/mpeg')) w.__film.push({ at: Date.now(), src }); }); };
  });
  const p = await ctx.newPage(), began = Date.now(); await signInBoy(p, boys[0]); await openShorashim(p);
  const own = p.locator('#tiles .tile .say'); await expect(own.first()).toBeVisible({ timeout: 20000 }); await p.waitForTimeout(1500);
  const opened = Date.now() - 1200;
  for (let i = 0; i < 5; i++) { await own.nth(i).click(); await expect.poll(() => p.evaluate(() => (window as any).__film.length), { timeout: 20000 }).toBe(i + 1); await p.waitForTimeout(2000); }
  const film = await p.evaluate(() => (window as any).__film as { at: number; src: string }[]), ended = Date.now(), video = p.video()!;
  await p.close(); await video.saveAs(path.join(SHOTS, 'film.webm'));
  fs.writeFileSync(path.join(SHOTS, 'film.json'), JSON.stringify({ from: opened - began, length: ended - opened, clips: film.map(f => ({ at: f.at - opened, mp3: f.src.split(',')[1] })) }));
});

for (const [name, voices, expected] of [
  ['Edge: the server is down, so the natural man in the browser speaks', ['Microsoft David - English (United States)', 'Microsoft Jenny Online (Natural) - English (United States)', 'Microsoft Guy Online (Natural) - English (United States)'], 'Microsoft Guy Online (Natural) - English (United States)'],
  ['Chrome: the server is down, so Google UK English Male speaks', ['Microsoft David - English (United States)', 'Google US English', 'Google UK English Male'], 'Google UK English Male'],
  ['Only robotic voices: the button shows 🔇 and nothing robotic speaks', ['Microsoft David - English (United States)', 'Microsoft Zira - English (United States)'], ''],
] as [string, string[], string][]) test('Backup. ' + name, async ({ browser, browserName }) => {
  test.skip(browserName === 'webkit', 'NOT VERIFIED: this test browser has no speech feature at all (real Safari has)');
  const p = await newPage(browser, voices); await signInBoy(p, boys[0]);
  await p.route(/\/spokenWord$/, r => r.fulfill({ status: 503, body: '{}' })); await openShorashim(p); await press(p, 'Mountain');
  if (expected) await expect.poll(() => spokenByBrowser(p), { timeout: 15000 }).toEqual([expected]);
  else { await expect(p.locator('#voiceTest')).toHaveText('🔇', { timeout: 15000 }); expect(await spokenByBrowser(p)).toEqual([]); await shot(p, 'no-natural-voice-shows-muted'); await expect(p.locator('#voiceTest')).toHaveText('🔊'); }
  expect(await clips(p)).toEqual([]);
});

test('Class Activities: an uploaded game that reads aloud gets the same voice, unchanged, in its locked box', async ({ browserName }) => {
  test.skip(browserName === 'webkit', 'NOT VERIFIED: this test browser has no speech feature at all (real Safari has)');
  await teacher.goto(SITE + '/class-activities/teacher.html?class=' + CLASS, { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 });
  await openUpload(teacher); await teacher.locator('#title').fill(TITLE); await teacher.locator('#file').setInputFiles(FIXTURE);
  await teacher.locator('#classes label', { hasText: LABEL }).locator('input').check(); await teacher.locator('#upload').click();
  await expect(teacher.locator('#uploadErr')).toContainText('Uploaded', { timeout: 45000 });
  activityId = (await teacher.locator('#list .row', { hasText: TITLE }).getAttribute('data-id')) || ''; expect(activityId).toMatch(/^ad_/);
  for (const [who, p, query] of [['boy', boy1, ''], ['teacher', teacher, '&class=' + CLASS]] as [string, Page, string][]) {
    for (let i = 0; i < 4; i++) {
      await p.goto(SITE + '/class-activities/view.html?id=' + activityId + query, { waitUntil: 'domcontentloaded' });
      if (await p.locator('iframe').first().waitFor({ timeout: 15000 }).then(() => true, () => false)) break; await p.waitForTimeout(3000);
    }
    expect(await p.locator('main iframe').getAttribute('sandbox')).not.toMatch(/allow-same-origin|allow-top-navigation|allow-popups/);
    const game = p.frameLocator('main iframe'), log = game.locator('#log li');
    await game.locator('#hear').click(); await expect(log).toHaveText(['started Water', 'finished Water'], { timeout: 20000 });
    await game.locator('#two').click(); await expect(log).toHaveText(['started Water', 'finished Water', 'started Land', 'finished Land', 'started Tree', 'finished Tree'], { timeout: 30000 });
    expect(await clips(p), who + ' heard three real clips, played by the page around the game').toHaveLength(3); expect(await spokenByBrowser(p)).toEqual([]);
    await shot(p, 'class-activity-natural-voice-' + who);
  }
});
