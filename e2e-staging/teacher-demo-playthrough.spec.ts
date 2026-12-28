import { test, expect, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { reviewCardsDone } from '../e2e/helpers/shorashim-review-cards';
import { loadCredentials, signInAdult } from './staging-common';

// A teacher really PLAYS the tools (owner, 22 Dec 2026: "nothing a teacher plays counts"). Every write the page sends is recorded:
// the live database connection (frames p = set, m = update, o/om = on disconnect) and every request to a server function. Nothing may
// be saved under a boy, in the quiz results, points, progress or attempts. Then the same with a boy's old sign-in left in the tab.
// Run on its own (own temporary class): gh workflow run staging-browser-tests.yml ... -f specs="teacher-demo-playthrough.spec.ts"
const SITE = String(process.env.FTT_TDPLAY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TDPLAY_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = process.env.FTT_TDPLAY_CLASS || '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const TOKEN = process.env.ACCESS_TOKEN || '', DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
const SHOTS = process.env.FTT_TDPLAY_SHOTS || path.join('staging-results', 'teacher-demo-play-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const creds = loadCredentials();
const teacherAccount = creds?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
test.skip(!SITE || !CLASS || !TOKEN || !teacherAccount, 'NOT VERIFIED: needs the workflow (preview, own class, fictional staging accounts)');
test.beforeEach(({ browser }) => reviewCardsDone(browser));
test.describe.configure({ mode: 'parallel', retries: 0 });

// A made-up boy of this run only (the shared test boys are changed by other runs at the same time): he must still have nothing at the end.
const BOY = 'tdplay_boy_' + CLASS.toLowerCase().replace(/[^a-z0-9]+/g, '_'), QROOT = `b3Quiz/classes/${CLASS}`;
async function db(method: 'GET' | 'PUT' | 'DELETE', at: string, body?: unknown) {
  const r = await fetch(`${DB}/${at}.json`, { method, headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${at}: ${r.status}`);
  return r.json();
}
// What a boy owns, in every place a tool saves to.
const BOY_PLACES = [`b3Games/students/${BOY}`, `posukPractice/students/${BOY}`, `posukPractice/attempts/${BOY}`, `posukPractice/mishnayos/students/${BOY}`, `posukPractice/chazara/students/${BOY}`,
  `rashiLetters/progress/${BOY}`, `b3Quiz/practiceAttempts/${BOY}`, `shorashimPath/b3-2026/${CLASS}/students/${BOY}`, `studentRewards/chazaraLive/${BOY}`, `b3Private/multiplayerGames/gamePointsDaily/${BOY}`];
const nothing = Object.fromEntries(BOY_PLACES.map(p => [p, null]));
const boyRecords = async () => Object.fromEntries(await Promise.all(BOY_PLACES.map(async p => [p, await db('GET', p)])));

type Log = { writes: string[]; posts: string[] };
function record(page: Page): Log {
  const log: Log = { writes: [], posts: [] };
  page.on('websocket', ws => {
    if (!/firebaseio\.com|firebasedatabase\.app/.test(ws.url())) return;
    let left = 0, buf = '';
    ws.on('framesent', f => {
      const s = String(f.payload);
      if (!left && /^\d+$/.test(s)) { left = Number(s); buf = ''; return; }   // a long message comes as a count, then pieces
      if (left) { buf += s; if (--left) return; } else buf = s;
      let m: any; try { m = JSON.parse(buf); } catch { return; }
      const d = m?.t === 'd' ? m.d : null;
      if (d && ['p', 'm', 'o', 'om'].includes(d.a)) log.writes.push(`${d.a} ${d.b?.p}${d.a.endsWith('m') ? ' {' + Object.keys(d.b?.d || {}).join(',') + '}' : ''}`);
    });
  });
  page.on('request', r => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method())) return;
    const u = r.url().split('?')[0];
    if (/identitytoolkit|securetoken|firebaseinstallations|\.lp$/.test(u) || u.startsWith(SITE)) return;
    let action = ''; try { const b = r.postDataJSON(); action = String(b?.action || b?.data?.action || ''); } catch { /* not JSON */ }
    log.posts.push(`${r.method()} ${u.replace(/^https:\/\//, '')} ${action}`.trim());
  });
  return log;
}
// Writes that are not anyone's work: who is online, and the teacher's own page-open count and own notebook.
const HARMLESS = [/^\S+ \/?\.info\//];
const report: Record<string, unknown> = {};
test.afterAll(() => { fs.writeFileSync(path.join(SHOTS, `writes-${process.pid}.json`), JSON.stringify(report, null, 1)); console.log('WRITES ' + JSON.stringify(report)); });

async function teacherPage(browser: Browser) {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 }, timezoneId: 'America/New_York', permissions: ['microphone'] })).newPage();
  page.on('dialog', d => { d.accept().catch(() => undefined); });
  // A fake microphone: a voice-like tone with a short gap every half second (as in chazara-cycle.spec.ts).
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext(); await ctx.resume();
      const osc = ctx.createOscillator(), gain = ctx.createGain(), dest = ctx.createMediaStreamDestination();
      osc.type = 'sawtooth'; osc.frequency.value = 180; gain.gain.value = 0; osc.connect(gain); gain.connect(dest); osc.start();
      let tick = 0; setInterval(() => { gain.gain.value = tick++ % 5 === 4 ? 0 : 0.25; osc.frequency.value = 150 + (tick % 7) * 12; }, 100);
      return dest.stream;
    };
  });
  await signInAdult(page, teacherAccount!, SITE);
  return page;
}
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
async function open(page: Page, at: string) {
  await page.goto(`${SITE}/${at}${at.includes('?') ? '&' : '?'}class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#b3TeacherDemoTag'), at + ': teacher is in').toBeVisible({ timeout: 45000 });
  await page.waitForTimeout(2500);
}
// Presses the page's own buttons and fills its boxes, as someone trying everything would. Never the teacher bar, links, or buttons
// that are a teacher's own tools (locks, sharing, opening things for the class).
async function pressAround(page: Page, times: number) {
  let done = 0;
  for (let i = 0; i < times; i++) {
    const what = await page.evaluate(n => {
      const skip = /not you|sign ?in|sign ?out|switch|everyone|up to here|sound|log ?out|share|report a bug|report|lock|unlock|open for|print|delete|teacher|home|back|menu|class|🔓|🔒|⬅|←/i;
      const list = [...document.querySelectorAll('button,[role="button"],input[type="checkbox"],input[type="radio"],textarea,input[type="text"]')].filter((e: any) => {
        const r = e.getBoundingClientRect(), t = (e.innerText || e.getAttribute('aria-label') || e.title || e.id || '').trim();
        return r.width > 4 && r.height > 4 && !e.disabled && getComputedStyle(e).visibility !== 'hidden' && !skip.test(t) && !e.closest('#fttTeacherQuickBar,#b3TeacherDemoRow,a,[id^="ftt"],[data-b3-staging-guard],.b3-staging-notice') && !/bug/i.test(e.id + e.className);
      }) as HTMLElement[];
      if (!list.length) return '';
      const e: any = list[(n * 7 + 3) % list.length], t = (e.innerText || e.getAttribute('aria-label') || e.id || e.tagName).trim().slice(0, 30);
      if (e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && e.type === 'text')) { e.value = 'demo'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); } else e.click();
      return t || '?';
    }, i).catch(() => '');
    if (what) done++;
    await page.waitForTimeout(450);
  }
  return done;
}
function check(name: string, log: Log, extra: Record<string, unknown> = {}) {
  const writes = [...new Set(log.writes)].filter(w => !HARMLESS.some(h => h.test(w))), posts = [...new Set(log.posts)];
  posts.splice(0, posts.length, ...posts.filter(x => !/oneLockStatus$/.test(x)));   // only asks which locks are on
  report[name] = { writes, posts, ...extra };
  return { writes, posts };
}
// Opening a practice game with others makes a room; a room is nobody's record.
const bad = (w: string[]) => w.filter(x => !/^\S+ \/multiplayerCenter\/workspaces\/[^/]+\/classes\/[^/]+\/(games\/[^/]+\/)?rooms\//.test(x) || x.includes(BOY)).filter(x => /student|attempt|progress|response|completion|reward|points|practice|chazara|rashi|usageLog|gameTime|quiz/i.test(x.split(' ')[1] || '') || x.includes(BOY));

test('Quiz Center: a teacher answers the class quiz to the end; the class has no answer and no finished quiz from it', async ({ browser }) => {
  test.setTimeout(4 * 60 * 1000);
  const questions = [0, 1, 2].map(i => ({ q: 'Question ' + (i + 1) + '?', choices: ['Right', 'Wrong'], correctIndex: 0, skillType: 'general' }));
  await db('PUT', `${QROOT}/launches/tdplay1`, { quizId: 'tdplayq', quizSnapshot: { title: 'Demo quiz', skillType: 'mixed', questions }, classId: CLASS, expectedStudents: { [BOY]: true }, createdAt: Date.now(), startedAt: Date.now(), started: true, deliveryType: 'link', mode: 'paced' });
  await db('PUT', `${QROOT}/settings/activeLaunchByClass/${CLASS}`, 'tdplay1');
  const page = await teacherPage(browser), log = record(page);
  await open(page, 'weekly-quiz/index.html');
  await expect(page.locator('#quizCard')).toBeVisible({ timeout: 45000 });
  let answered = 0;
  for (let i = 0; i < 3; i++) {
    await page.locator('#choices .wq-choice:enabled').first().click({ timeout: 15000 });
    await page.locator('#submitBtn').click({ timeout: 15000 });
    await expect(page.locator('#questionNav button').nth(i), 'question ' + (i + 1) + ' is marked as answered on his screen').toHaveClass(/answered|right|wrong/, { timeout: 15000 });
    answered++;
    await shot(page, 'quiz-' + (i + 1));
    if (i < 2) await page.locator('#questionNav button').nth(i + 1).click({ timeout: 15000 });
  }
  const { writes, posts } = check('Quiz Center', log, { answered });
  expect(answered).toBe(3);
  expect(await db('GET', `${QROOT}/responses`), 'no answers in the class').toBeNull();
  expect(await db('GET', `${QROOT}/completions`), 'nobody finished').toBeNull();
  expect(await boyRecords()).toEqual(nothing);
  expect(bad(writes)).toEqual([]);
  expect(posts.filter(p => /answer|complete|finish/i.test(p))).toEqual([]);
});

test('Chazara: a teacher reviews for over a minute and saves; no cycle, time or points are saved', async ({ browser }) => {
  test.setTimeout(5 * 60 * 1000);
  const page = await teacherPage(browser), log = record(page);
  await open(page, 'chazara-cycle/index.html');
  await expect(page.locator('#start')).toBeVisible({ timeout: 45000 });
  await page.locator('#micBtn').click();
  await expect(page.locator('#startBtn')).toBeEnabled({ timeout: 20000 });
  await page.locator('#startBtn').click();
  await expect(page.locator('#finishBtn')).toBeVisible({ timeout: 20000 });
  for (let i = 0; i < 7; i++) { await page.waitForTimeout(10000); if (await page.locator('#nextPasuk').isEnabled()) await page.locator('#nextPasuk').click(); }
  await shot(page, 'chazara-1-reviewing');
  await page.locator('#finishBtn').click();
  const yes = page.locator('#confirmYes');
  if (await yes.isVisible().catch(() => false)) await yes.click();
  await expect(page.locator('#sumNote')).toContainText('no points are saved', { timeout: 20000 });
  await shot(page, 'chazara-2-summary');
  await page.locator('#afterDone').click();   // nothing to tick any more (owner, 27 Dec 2026): Next already saved, in preview only on the page
  await page.waitForTimeout(3000);
  const { writes, posts } = check('Chazara', log);
  expect(await boyRecords()).toEqual(nothing);
  expect(bad(writes)).toEqual([]); expect(posts).toEqual([]);
});

test('Posuk Practice: a teacher records a posuk (and sends it when he may); it stays in his own tab', async ({ browser }) => {
  test.setTimeout(5 * 60 * 1000);
  const page = await teacherPage(browser), log = record(page);
  await open(page, 'record_pesukim/student.html?sefer=Bereishis&perek=1&posuk=1');
  const mic = page.locator('#combinedRecordBtn');
  await expect(mic).toBeVisible({ timeout: 60000 });
  await mic.click(); await expect(mic).toHaveClass(/recording/, { timeout: 15000 });
  await page.waitForTimeout(6000);
  await shot(page, 'posuk-1-recording');
  await mic.click();
  await expect(page.locator('#combinedStatus')).toContainText('Recorded', { timeout: 20000 });
  const send = page.locator('#combinedSubmitBtn');   // offered only when this posuk is open for sending
  const sent = await send.isVisible(); if (sent) { await send.click(); await page.waitForTimeout(5000); }
  await shot(page, 'posuk-2-sent');
  const pressed = await pressAround(page, 15);
  const { writes } = check('Posuk Practice', log, { pressed, sent, status: await page.locator('#combinedStatus').innerText({ timeout: 2000 }).catch(() => '') });
  expect(await boyRecords()).toEqual(nothing);
  expect(await db('GET', 'posukPractice/attempts/teacher_preview')).toBeNull();
  expect(await db('GET', 'posukPractice/students/teacher_preview')).toBeNull();
  expect(bad(writes)).toEqual([]);
});

test('Rashi: a teacher answers a run of questions; no progress is saved', async ({ browser }) => {
  test.setTimeout(5 * 60 * 1000);
  const page = await teacherPage(browser), log = record(page);
  await open(page, 'rashi-letters/student.html');
  await page.locator('#continueBtn').click({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await shot(page, 'rashi-1-question');
  const pressed = await pressAround(page, 70);
  await shot(page, 'rashi-2-later');
  const { writes, posts } = check('Rashi', log, { pressed });
  expect(pressed).toBeGreaterThan(30);
  expect(await boyRecords()).toEqual(nothing);
  expect(bad(writes)).toEqual([]); expect(posts.filter(p => /rashi|AutoAward/i.test(p))).toEqual([]);
});

const OTHERS = ['gematria/index.html', 'record-mishnayos/student.html', 'weekly-quiz/practice.html', 'my-island/index.html', 'daily-checklist/index.html', 'halacha/index.html', 'sefer-hamitzvos/index.html',
  'word-bank/index.html', 'chayus-meter/index.html', 'mishnayos/student.html', 'student-rewards/student.html'];   // Yiddish lessons do not run on staging, so they cannot be played here
async function color(page: Page) {
  const box = await page.locator('#paint').boundingBox(); if (!box) throw new Error('no picture to color');
  await page.mouse.move(box.x + box.width * 0.3, box.y + 60); await page.mouse.down();
  for (let i = 1; i < 12; i++) await page.mouse.move(box.x + box.width * (0.3 + i * 0.03), box.y + 60 + i * 8);
  await page.mouse.up(); await page.waitForTimeout(1500);
}
async function playAll(page: Page, log: Log, label: string, tools: string[], times: number) {
  const problems: string[] = [];
  for (const at of tools) {
    log.writes.length = 0; log.posts.length = 0;
    const name = at.split('/')[0];
    try {
      await open(page, at);
      if (name === 'sefer-hamitzvos') await color(page);
      const pressed = await pressAround(page, times);
      await page.waitForTimeout(1200);
      await shot(page, label + '-' + name);
      const { writes, posts } = check(label + ' ' + at, log, { pressed });
      const kept = await page.evaluate(id => Object.keys(localStorage).filter(k => k.includes(id)), BOY);
      if (kept.length) problems.push(`${at}: kept on this computer under the boy: ${kept.join(' | ')}`);
      if (name === 'rashi-letters' && !await page.getByText('Teacher preview - no student progress is saved').isVisible()) problems.push(`${at}: the teacher is not in the demo`);
      if (await page.locator('#b3LockCheckNotice').isVisible()) problems.push(`${at}: talks to the teacher about "your teacher's locks"`);
      if (name === 'chayus-meter' && await page.getByText('Please sign in again').isVisible()) problems.push(`${at}: asks the teacher to sign in again`);
      const b = bad(writes); if (b.length) problems.push(`${at}: saved ${b.join(' | ')}`);
      const p = posts.filter(x => /AutoAward(?! chayus-status)|submit(?!ionOpenRead)|saveAttempt|complete/i.test(x)); if (p.length) problems.push(`${at}: sent ${p.join(' | ')}`);
      if (!pressed && name !== 'sefer-hamitzvos') problems.push(`${at}: nothing could be pressed (NOT VERIFIED)`);
    } catch (e) { await shot(page, 'FAILED-' + label + '-' + name); problems.push(`${at}: ${String((e as Error).message).split('\n')[0]}`); }
  }
  return problems;
}
for (const half of [0, 1]) test(`the other tools: a teacher presses everything; nothing is saved (${half + 1}/2)`, async ({ browser }) => {
  test.setTimeout(12 * 60 * 1000);
  const page = await teacherPage(browser), log = record(page);
  const problems = await playAll(page, log, 'teacher', OTHERS.filter((_, i) => i % 2 === half), 25);
  expect(await boyRecords(), 'the boy has exactly what he had').toEqual(nothing);
  expect(problems, problems.join('\n')).toEqual([]);
});

test("a boy's old sign-in is still in the tab: a teacher's play is not saved to that boy", async ({ browser }) => {
  test.setTimeout(12 * 60 * 1000);
  const page = await teacherPage(browser), log = record(page);
  await page.addInitScript(([id, cls]) => {
    if (window.self !== window.top) return;
    for (const [k, v] of Object.entries({ b3Games_studentId: id, posukPractice_studentId: id, b3Games_studentName: 'Test Student A1', posukPractice_studentName: 'Test Student A1', b3Games_studentClass: cls })) sessionStorage.setItem(k, v);
  }, [BOY, CLASS]);
  const problems = await playAll(page, log, 'leftover', ['sefer-hamitzvos/index.html', 'halacha/index.html', 'gematria/index.html', 'daily-checklist/index.html', 'rashi-letters/student.html', 'word-bank/index.html', 'chayus-meter/index.html', 'chazara-cycle/index.html', 'record_pesukim/student.html', 'record-mishnayos/student.html', 'student-rewards/student.html'], 15);
  expect(await boyRecords(), 'the boy has exactly what he had').toEqual(nothing);
  expect(problems, problems.join('\n')).toEqual([]);
});
