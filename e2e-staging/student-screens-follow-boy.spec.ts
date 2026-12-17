import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadCredentials } from './staging-common';
import { classAccess, stagingDb } from './fresh-boys';

// Student Screens must follow the boy (owner, 2026-12-16): the tiles kept showing Davening after the boys had moved on, and a boy
// with two tabs could show the wrong one. A fictional boy walks through his pages, then works with two tabs open, and the teacher's
// tile must show the page he is on each time. Checked in the lesson tab and in a second Student Screens tab.
//   FTT_FOLLOW_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
// Boys: on GitHub Actions run with students=5 (FTT_FOLLOW_BOYS).
const SITE = String(process.env.FTT_FOLLOW_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_FOLLOW_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_FOLLOW_SHOTS || path.join('staging-results', 'follow-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const teacher = loadCredentials()?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const made = process.env.FTT_FOLLOW_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_FOLLOW_BOYS, 'utf8')) : null;
const boys: { id: string; name: string; passcode: string }[] = made?.boys || [];
const CLASS = made?.classId || '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use the temporary class only.');
test.skip(!SITE || !teacher?.email || boys.length < 2 || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: needs FTT_FOLLOW_PREVIEW, the staging credentials and the run\'s fictional boys (students=5).');
test.setTimeout(1500000);
test.use({ actionTimeout: 60000 });

const DAVENING = '/davening_student_app_et/index.html';
const TOUR = [DAVENING, '/chazara/index.html', '/shorashim/revamp/index.html', '/record_pesukim/student.html', '/record-mishnayos/student.html', '/rashi-letters/student.html',
  '/yiddish/index.html', '/gematria/index.html', '/halacha/index.html', '/sefer-hamitzvos/index.html', '/chayus-meter/index.html', '/mishnayos/student.html', '/class-gallery/index.html',
  '/class-activities/index.html', '/student-rewards/student.html', '/daily-checklist/index.html', '/weekly-quiz/index.html', '/game-show/player.html', '/multiplayer/index.html', '/'];
const PAGE_WAIT_MS = 25000;   // how long the test waits before it calls a tile stuck
const contexts: BrowserContext[] = [];
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
// Everything is opened for the temporary class, so the boy sees the real pages and not "Closed right now".
test.beforeAll(async () => {
  const policy = createRequire(path.resolve('package.json'))('./arcade-open-policy.js'), open: Record<string, boolean> = {};
  for (const item of policy.ITEMS) if (!item.exempt) open[item.id] = true;
  await stagingDb('PUT', `${classAccess(CLASS)}/defaultOn`, open);
});
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

// Runs on every boy page: a hidden marker with the page's address (it travels with the picture, so the test can read which page a tile
// shows), a switch for "he is looking at this tab" (headless browsers call every tab visible), and the size of each full picture.
function boyScript() {
  const w = window as any;
  if (window.top !== window) return;
  let looking = true;
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => looking ? 'visible' : 'hidden' });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => !looking });
  document.hasFocus = () => looking;
  w.__look = (v: boolean) => { looking = v; document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event(v ? 'focus' : 'blur')); };
  const mark = () => { if (!document.body || document.getElementById('fttWhere')) return; const i = document.createElement('i'); i.id = 'fttWhere'; i.hidden = true; i.setAttribute('data-where', location.pathname); document.body.appendChild(i); };
  document.addEventListener('DOMContentLoaded', mark); setInterval(mark, 500);
  w.__full = [];
  let lib: any, wrapped: any;
  Object.defineProperty(window, 'rrweb', { configurable: true, set(v) { lib = v; wrapped = null; }, get() {
    if (!lib || !lib.record) return lib;
    if (!wrapped) {
      const record: any = (o: any) => lib.record({ ...o, emit: (e: any, c: any) => { if (e.type === 2) w.__full.push(JSON.stringify(e).length); return o.emit(e, c); } });
      record.addCustomEvent = (...a: any[]) => lib.record.addCustomEvent(...a); record.takeFullSnapshot = (...a: any[]) => lib.record.takeFullSnapshot(...a);
      wrapped = { ...lib, record };
    }
    return wrapped;
  } });
}
const look = (p: Page, v: boolean) => p.evaluate(x => (window as any).__look(x), v);
// What the teacher sees on one boy's tile: the page in the picture and every word on the tile.
const tileOf = (t: Page, name: string) => t.evaluate(who => {
  const tile = Array.from(document.querySelectorAll('.board-tile')).find(x => (x.querySelector('.board-name')?.textContent || '').startsWith(who));
  if (!tile) return { where: '(no tile)', text: '' };
  let where = '(no picture)';
  for (const root of Array.from(tile.querySelectorAll('.lm-root')) as HTMLElement[]) if (root.style.visibility !== 'hidden') where = root.querySelector('iframe')?.contentDocument?.getElementById('fttWhere')?.getAttribute('data-where') || '(unmarked)';
  return { where, text: (Array.from(tile.querySelectorAll('span')) as HTMLElement[]).filter(s => s.offsetParent && s.textContent).map(s => s.textContent).join(' | ') };
}, name);
async function follow(t: Page, name: string, want: string, wait = PAGE_WAIT_MS) {
  const from = Date.now(); let last = await tileOf(t, name);
  while (last.where !== want && Date.now() - from < wait) { await t.waitForTimeout(250); last = await tileOf(t, name); }
  return { ok: last.where === want, secs: Math.round((Date.now() - from) / 100) / 10, shows: last.where, text: last.text };
}

test('the tile follows the boy from page to page and from tab to tab', async ({ browser }) => {
  const problems: string[] = [], log: any[] = [];
  const note = (step: string, r: any) => { log.push({ step, ...r }); console.log('FOLLOW ' + step + ' ' + JSON.stringify(r)); if (!r.ok) problems.push(step + ': tile shows ' + r.shows + ' (' + r.text + ')'); };
  const mk = async (boy: boolean) => { const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c); if (boy) await c.addInitScript(boyScript); return c; };
  const classroom = `${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`;

  const tc = await mk(false), t = await tc.newPage();
  t.on('dialog', d => d.accept().catch(() => undefined));
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(classroom, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 60000 }).toBe(true);

  const signIn = async (boy: { name: string; passcode: string }) => {
    const p = await (await mk(true)).newPage(); p.on('dialog', d => d.accept().catch(() => undefined));
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
    await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
    const pick = p.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true }), bar = p.locator('#studentBar:not(.hidden)');
    await pick.or(bar).first().waitFor({ timeout: 60000 });
    if (await pick.isVisible()) await pick.click();
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
    return p;
  };
  const one = await signIn(boys[0]), two = await signIn(boys[1]);
  await two.goto(SITE + DAVENING, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 180000 }).toBeGreaterThanOrEqual(2);
  await t.getByRole('button', { name: /^Student Screens/ }).click();
  await expect.poll(() => t.locator('.board-tile').count(), { timeout: 60000 }).toBe(2);

  // ---- 1. One tab, page after page ----
  for (const where of TOUR) {
    await one.goto(SITE + where, { waitUntil: 'domcontentloaded' });
    const landed = await one.evaluate(() => location.pathname);
    const r = await follow(t, boys[0].name, landed);
    const size = await one.evaluate(() => ({ fullPictures: (window as any).__full.slice(0, 6), conn: (window as any).ClassPointerConn?.state?.() || null })).catch(() => null);
    note('page ' + where + (landed === where ? '' : ' (went to ' + landed + ')'), { ...r, ...size });
    if (!r.ok || where === DAVENING || ['/chazara/index.html', '/halacha/index.html', '/chayus-meter/index.html'].includes(where)) await shot(t, 'one-tab-' + (where.split('/')[1] || 'home') + (r.ok ? '' : '-STUCK'));
  }

  await one.goBack({ waitUntil: 'domcontentloaded' });
  note('the Back button', await follow(t, boys[0].name, await one.evaluate(() => location.pathname)));

  // ---- The picture is old and says so: he looks at something else, then opens a page that cannot send its picture ----
  const says = async (view: Page, words: RegExp, wait: number) => { let text = ''; for (const end = Date.now() + wait; Date.now() < end;) { text = (await tileOf(view, boys[0].name)).text; if (words.test(text)) return { ok: true, shows: '', text }; await view.waitForTimeout(500); } return { ok: false, shows: '(label)', text }; };
  await one.goto(SITE + DAVENING, { waitUntil: 'domcontentloaded' }); await follow(t, boys[0].name, DAVENING);
  await look(one, false);
  note('he is on another tab or app', await says(t, /On another tab or app · \d+ sec ago/, 30000));
  await shot(t, 'label-on-another-tab-or-app');
  await look(one, true);
  await one.context().route('**/rrweb.umd.min.js*', r => r.abort());
  await one.goto(SITE + '/chazara/index.html', { waitUntil: 'domcontentloaded' });
  note('old picture, seconds', await says(t, /Old picture · \d+ sec ago/, 60000));
  note('old picture, minutes', await says(t, /Old picture · [1-9] min ago/, 150000));
  await shot(t, 'label-old-picture-minutes');
  await t.locator('.board-tile', { hasText: boys[0].name }).click();
  await expect(t.locator('.board-age-large')).toContainText(/Old picture · \d+ min ago/);
  await t.waitForTimeout(1500);
  const large = await t.evaluate(() => { const roots = Array.from(document.querySelectorAll('.board-mirror-large .lm-root')) as HTMLElement[]; return roots.map(r => r.querySelector('iframe')?.contentDocument?.getElementById('fttWhere')?.getAttribute('data-where')).filter(Boolean).pop() || '(blank)'; });
  note('opened large, his last picture is still there', { ok: large === DAVENING, shows: large, text: '' });
  await shot(t, 'label-old-picture-opened-large');
  await t.getByRole('button', { name: /Back to gallery/ }).click();
  await one.context().unroute('**/rrweb.umd.min.js*');
  await one.goto(SITE + '/halacha/index.html', { waitUntil: 'domcontentloaded' });
  note('the label goes away on the next page', await (async () => { const r = await follow(t, boys[0].name, '/halacha/index.html'); await t.waitForTimeout(1500); const { text } = await tileOf(t, boys[0].name); return { ...r, ok: r.ok && !/Old picture|another tab/.test(text), text }; })());

  // ---- 2. Two tabs (the teacher's first tab keeps showing Student Screens, so the second one joins while the boys are already streaming): the tile shows the one he is looking at (lesson tab, then a second Student Screens tab) ----
  const CHAZARA = '/chazara/index.html';
  const openTab = async (from: Page, where: string) => { const [p] = await Promise.all([from.context().waitForEvent('page'), from.evaluate(u => { window.open(u); }, SITE + where)]); await p.waitForLoadState('domcontentloaded'); await look(from, false); return p; };
  const back = await openTab(two, CHAZARA);
  const twoTabs = async (view: Page, label: string) => {
    note(label + ': looks at Chazara (second tab)', await follow(view, boys[1].name, CHAZARA));
    await shot(view, label.replace(/\W+/g, '-') + '-chazara-in-front');
    await look(back, false); await look(two, true);
    note(label + ': back to Davening (first tab)', await follow(view, boys[1].name, DAVENING));
    await shot(view, label.replace(/\W+/g, '-') + '-davening-in-front');
    await look(two, false); await look(back, true);
    note(label + ': Chazara again', await follow(view, boys[1].name, CHAZARA));
    // The tab behind loses its connection and joins again: it is now the newest connection, but he is not looking at it.
    await two.evaluate(() => (window as any).ClassPointerConn?.simulateDrop?.());
    await expect.poll(() => two.evaluate(() => (window as any).ClassPointerConn?.state?.().admitted), { timeout: 60000 }).toBe(true);
    await view.waitForTimeout(8000);
    note(label + ': the hidden Davening tab reconnected', await follow(view, boys[1].name, CHAZARA, 1000));
    await shot(view, label.replace(/\W+/g, '-') + '-hidden-tab-reconnected');
  };
  await twoTabs(t, 'lesson tab');
  const b = await tc.newPage(); b.on('dialog', d => d.accept().catch(() => undefined));
  await b.goto(classroom, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => b.evaluate(() => (window as any).ClassPointerTeacherTabs?.isCompanion?.()), { timeout: 60000 }).toBe(true);
  await expect.poll(() => b.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 30000 }).toBeGreaterThanOrEqual(2);
  await expect.poll(async () => { if (!(await b.locator('.board-tile').count())) await b.getByRole('button', { name: /^Student Screens/ }).click(); await b.waitForTimeout(1500); return b.locator('.board-tile').count(); }, { timeout: 60000 }).toBe(2);
  await twoTabs(b, 'second teacher tab');

  fs.writeFileSync(path.join(SHOTS, 'follow-log.json'), JSON.stringify(log, null, 1));
  // Real classes: a page change must show within a few seconds (the limit allows for GitHub's slow machines).
  for (const r of log) if (r.secs > 12 && r.ok) problems.push(r.step + ': took ' + r.secs + ' seconds');
  console.log('lesson tab link:', JSON.stringify(await t.evaluate(() => (window as any).ClassPointerTeacherDebug?.())), 'slow or wrong:', JSON.stringify(problems));
  expect(problems, 'every tile showed the page the boy was looking at').toEqual([]);
});
