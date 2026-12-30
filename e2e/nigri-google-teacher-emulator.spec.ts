import { test, expect, type Browser, type Page } from '@playwright/test';
import http from 'node:http';
import { execSync } from 'node:child_process';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { ref, get, update } from 'firebase/database';
import { PROJECT, WORKSPACE, CLASS_ID, DB_PORT, fictionalOwnerRules, serveSyntheticSite, closeSyntheticSite, configureBrowser } from './helpers/synthetic-firebase';

// A Google teacher sends quiz marks to Nigri, from sign-in to "already in Nigri", on the local emulators only: the Auth emulator gives a
// Google-type sign-in, the real funTorahTeacherClaim function links the invitation, the real rules answer, the real page runs.
// No real account, no hosted database. Nigri is answered inside the browser, and any other outside address is blocked.
test.skip(!process.env.FIREBASE_AUTH_EMULATOR_HOST, 'Run with the demo Firebase Auth/Database/Functions emulators.');
test.setTimeout(120_000);

const W = `b3Games/workspaces/${WORKSPACE}`, INVITE = 'teacher_example_test', MAIL = 'teacher@example.test', PASSWORD = 'fictional-only-1';
const BOY = 'fict_alpha', LIVE = 'gt_live', ENDED = 'gt_ended', TITLE = 'Google teacher check';
const ROOTS: Record<string, string> = { et: 'b3Quiz', [CLASS_ID]: `b3Quiz/classes/${CLASS_ID}` };
const FLAG = `${W}/schools/nigri_school/syncsToNigri`;
const FIVE = ['nigriMarksBtn', 'nigriMarksMoreBtn', 'resultsNigriTopBtn', 'resultsNigriMoreBtn', 'resultsNigriBtn'];
let env: Awaited<ReturnType<typeof initializeTestEnvironment>>, server: http.Server, origin: string;
const write = (values: Record<string, unknown>) => env.withSecurityRulesDisabled(async c => { await update(ref(c.database()), values); });
async function readFixture(p: string) { let v: any; await env.withSecurityRulesDisabled(async c => { v = (await get(ref(c.database(), p))).val(); }); return v; }

async function seed() {
  await env.clearDatabase();
  const questions = [0, 1].map(i => ({ q: `Question ${i + 1}?`, choices: ['Right', 'Wrong'], correctIndex: 0, skillType: 'comprehension' }));
  const answers = Object.fromEntries(questions.map((_, i) => [i, { choice: 0, correct: true, points: 1, name: 'Alpha Fictional', at: Date.now() }]));
  const values: Record<string, unknown> = {
    [`${W}/schools/nigri_school`]: { name: 'Fictional Nigri School', syncsToNigri: true, createdAt: 1, updatedAt: 1 },
    // Not claimed yet: the sign-in itself must link it.
    [`${W}/teacherInvites/${INVITE}`]: { email: MAIL, name: 'Fictional Teacher', active: true, schoolId: 'nigri_school', classIds: { et: true, [CLASS_ID]: true } }
  };
  for (const [cls, root] of Object.entries(ROOTS)) {
    values[`${W}/classes/${cls}`] = { name: cls === 'et' ? 'Fictional B3 ET' : 'Pilot Room Alpha', active: true, toolGrants: { 'weekly-quiz': true }, members: { [BOY]: { name: 'Alpha Fictional', active: true } } };
    for (const id of [LIVE, ENDED]) {
      values[`${root}/launches/${id}`] = { quizId: 'gt', classId: cls, createdAt: Date.now(), started: id === LIVE, quizSnapshot: { title: TITLE, skillType: 'comprehension', questions }, targetStudents: { [BOY]: true }, ...(id === ENDED ? { endedAt: Date.now(), showScore: true } : {}) };
      values[`${root}/responses/${id}`] = { [BOY]: answers };
      values[`${root}/completions/${id}`] = { [BOY]: { name: 'Alpha Fictional', at: Date.now() } };
    }
  }
  await write(values);
}
test.beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, database: { host: '127.0.0.1', port: DB_PORT, rules: fictionalOwnerRules() } });
  ({ server, origin } = await serveSyntheticSite());
});
test.beforeEach(seed);
test.afterAll(async () => { await env?.cleanup(); await closeSyntheticSite(server); });

async function browserFor(browser: Browser, owner = false) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 768 } }), sent: any[] = [], said: string[] = [], calls: string[] = [];
  const open = async () => {
    const page = await context.newPage();
    await (owner ? configureBrowser(page, [], [], 'owner') : configureBrowser(page, [], []));
    // Registered last, so these answer first.
    await context.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
    await context.route(/nigrisync\.onrender\.com/, async route => {
      const req = route.request(), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, where = new URL(req.url()).pathname;
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const json = (body: unknown) => route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(body) });
      calls.push(where + ' from ' + new URL(req.frame().page().url()).pathname);
      if (where === '/health') return json({ ok: true });
      if (where === '/nigri-login') return json({ saved: true, hint: '123' });
      if (where === '/sync-marks') { const b = JSON.parse(req.postData() || '{}'); sent.push(b); return json({ status: 'success', test_id: '9001', results: (b.students || []).map((s: any) => s.name + ' ok') }); }
      return json({ saved: false });
    });
    page.on('dialog', d => { said.push(d.message()); d.accept().catch(() => undefined); });
    return page;
  };
  return { context, open, sent, said, calls };
}
const openQuiz = (page: Page, cls: string) => page.goto(`${origin}/weekly-quiz/teacher.html?class=${cls}`, { waitUntil: 'domcontentloaded' });
async function googleSignIn(page: Page, cls: string) {
  await openQuiz(page, cls);
  await page.locator('#lockGoogle').click();
  await expect(page.locator('#mainContent')).toBeVisible({ timeout: 30000 });
}
const token = (page: Page, renew = false) => page.evaluate(async r => { const u = (window as any).firebase.auth().currentUser, t = await u.getIdTokenResult(r); return { provider: t.signInProvider, uid: u.uid }; }, renew);
const canRead = (page: Page, p: string) => page.evaluate(async x => { try { return { ok: true, value: (await (window as any).firebase.database().ref(x).once('value')).val() }; } catch (e) { return { ok: false }; } }, p);
const hidden = (page: Page) => page.evaluate(ids => ids.filter(id => (document.getElementById(id) as HTMLElement).hidden), FIVE);
async function showLive(page: Page) {
  await page.waitForFunction(`!!(allLaunches && allLaunches[${JSON.stringify(LIVE)}])`, null, { timeout: 30000 });
  await page.evaluate(`selectedRunId=${JSON.stringify(LIVE)};showTab('live');syncLive()`);
  await expect(page.locator('#liveQuizTitle')).toHaveText(TITLE, { timeout: 20000 });
}

// B3 ET sends only boys on its own Nigri list, and the fictional boy is not on it. Put him on it in this browser only; the page file is unchanged.
async function onB3List(page: Page) {
  await page.evaluate(boy => { const q = (window as any).B3QuizNigri, was = q.onList; q.onList = (c: string, id: string) => id === boy || was(c, id); }, BOY);
  expect(await page.evaluate(boy => (window as any).B3QuizNigri.onList('et', boy), BOY)).toBe(true);
  await showLive(page);
}

for (const [cls, label] of [['et', 'the older B3 address'], [CLASS_ID, 'a class of his own']]) test(`Google teacher, ${label}: sees the buttons, sends once, and a new tab sends nothing more`, async ({ browser }, info) => {
  const s = await browserFor(browser);
  try {
    const page = await s.open();
    await googleSignIn(page, cls);
    const me = await token(page);
    expect(me.provider).toBe('google.com');
    expect((await readFixture(`${W}/teacherInvites/${INVITE}`)).claimedUid, 'the sign-in linked the invitation').toBe(me.uid);
    expect(await canRead(page, FLAG)).toEqual({ ok: true, value: true });
    for (const p of [`${W}/schools`, `${W}/schools/nigri_school`, `${W}/schools/nigri_school/name`]) expect(await canRead(page, p), p).toEqual({ ok: false });
    await showLive(page);
    await expect.poll(() => hidden(page), { timeout: 15000 }).toEqual([]);
    expect(new URL(page.url()).searchParams.get('class')).toBe(cls);
    if (cls === 'et') {
      await expect(page.locator('#nigriMarksBtn'), 'a boy who is not on the B3 list is never counted').toHaveText('Send marks to Nigri');
      await onB3List(page);
    }
    await expect(page.locator('#nigriMarksBtn')).toHaveText('Send marks to Nigri (1)', { timeout: 15000 });
    await page.locator('#nigriMarksBtn').click();
    if (cls === 'et') {   // B3: the suggested Nigri subject is shown first
      await expect(page.locator('#fttNigriTopicSelect')).toHaveValue('Chumash Comprehension');
      await page.locator('#fttNigriTopicDialog').getByRole('button', { name: 'Use this subject' }).click();
    }
    await expect(page.locator('#nigriLastSent')).toContainText('9001', { timeout: 60000 });
    expect(s.sent).toHaveLength(1); expect(s.sent[0].students).toHaveLength(1); expect(Number(s.sent[0].students[0].mark)).toBe(100);
    if (cls === 'et') expect(s.sent[0].class_section).toBe('B3 ET');
    await page.locator('#nigriMarksBtn').click();
    await expect.poll(() => s.said.some(t => /already in Nigri, so nothing new was sent/.test(t)), { timeout: 15000 }).toBe(true);
    // A new tab gets the saved Google sign-in back, also after its token is renewed.
    const tab = await s.open();
    await openQuiz(tab, cls);
    await expect(tab.locator('#mainContent')).toBeVisible({ timeout: 45000 });
    await showLive(tab);
    await expect.poll(() => hidden(tab), { timeout: 15000 }).toEqual([]);
    expect((await token(tab, true)).provider, 'still Google after the token is renewed').toBe('google.com');
    expect(await canRead(tab, FLAG)).toEqual({ ok: true, value: true });
    if (cls === 'et') await onB3List(tab);
    await tab.locator('#nigriMarksBtn').click();
    await expect.poll(() => s.said.filter(t => /already in Nigri, so nothing new was sent/.test(t)).length, { timeout: 15000 }).toBe(2);
    expect(s.sent, 'never a second mark').toHaveLength(1);
    await tab.screenshot({ path: info.outputPath(`google-teacher-${cls}.png`) });
  } finally { await s.context.unrouteAll({ behavior: 'ignoreErrors' }); await s.context.close(); }
});

test('the same teacher account signed in with a password is refused, and no mark is sent', async ({ browser }) => {
  // Two separate browsers: the site puts a saved Google sign-in back after a plain sign-out, so the password browser must never have had one.
  const g = await browserFor(browser), s = await browserFor(browser);
  try {
    const first = await g.open();
    await googleSignIn(first, 'et');
    const google = await token(first);
    await first.evaluate(async p => (window as any).firebase.auth().currentUser.updatePassword(p), PASSWORD);

    const page = await s.open();
    await openQuiz(page, 'et');
    await expect.poll(() => page.evaluate(() => (window as any).B3NigriGate?.result?.reason), { timeout: 30000 }).toBe('signed-out');
    const mine = await page.evaluate(async ({ mail, password }) => { const u = (await (window as any).firebase.auth().signInWithEmailAndPassword(mail, password)).user, t = await u.getIdTokenResult(); return { provider: t.signInProvider, uid: u.uid, verified: u.emailVerified }; }, { mail: MAIL, password: PASSWORD });
    expect(mine).toEqual({ provider: 'password', uid: google.uid, verified: true });   // only the sign-in method differs
    expect((await readFixture(`${W}/teachers/${google.uid}`)).active).toBe(true);
    // Refused at once, and still refused after every one of the page's own retries (3, three seconds apart).
    await expect.poll(() => page.evaluate(() => (window as any).B3NigriGate.result.reason), { timeout: 15000 }).toBe('check-failed');
    expect(await hidden(page)).toEqual(FIVE);
    await page.waitForTimeout(11000);
    expect((await token(page)).provider).toBe('password');
    expect(await canRead(page, FLAG)).toEqual({ ok: false });
    expect(await page.evaluate(() => (window as any).B3NigriGate.result)).toMatchObject({ allowed: false, reason: 'check-failed' });
    expect(await hidden(page)).toEqual(FIVE);
    expect(s.sent).toEqual([]);
  } finally { for (const x of [g, s]) { await x.context.unrouteAll({ behavior: 'ignoreErrors' }); await x.context.close(); } }
});

// The site's own sign-in gives up after about 10 seconds in all and goes back to the front page, so a slower claim never reaches this page.
test('a slow first sign-in (the claim takes 5 seconds): the buttons show by themselves; another school and an anonymous visitor are refused', async ({ browser }) => {
  const s = await browserFor(browser), other = await browserFor(browser);
  try {
    await write({ [`${W}/schools/other_school`]: { name: 'Other Fictional School', syncsToNigri: true, createdAt: 1, updatedAt: 1 } });
    const page = await s.open(), claims: number[] = [];
    await page.route(/funTorahTeacherClaim/, async route => {
      if (route.request().method() === 'POST') { claims.push(Date.now()); await new Promise(r => setTimeout(r, 5000)); }
      await route.fallback();
    });
    await openQuiz(page, CLASS_ID);
    await page.locator('#lockGoogle').click();
    await expect.poll(() => claims.length, { timeout: 30000 }).toBeGreaterThan(0);
    await page.waitForTimeout(3500);   // the first tries are over: not linked yet, so still refused and hidden
    expect((await readFixture(`${W}/teacherInvites/${INVITE}`)).claimedUid ?? null).toBe(null);
    expect(await hidden(page)).toEqual(FIVE);
    await expect.poll(() => hidden(page), { timeout: 30000 }).toEqual([]);   // no refresh
    await expect(page.locator('#mainContent')).toBeVisible();
    expect((await readFixture(`${W}/teacherInvites/${INVITE}`)).claimedUid).toBe((await token(page)).uid);
    expect(await canRead(page, FLAG)).toEqual({ ok: true, value: true });
    expect(await canRead(page, `${W}/schools/other_school/syncsToNigri`), 'another school').toEqual({ ok: false });

    const visitor = await other.open();
    await openQuiz(visitor, CLASS_ID);
    await expect.poll(() => visitor.evaluate(() => (window as any).B3NigriGate?.result?.reason), { timeout: 30000 }).toBe('signed-out');
    expect(await canRead(visitor, FLAG), 'signed out').toEqual({ ok: false });
    expect(await hidden(visitor)).toEqual(FIVE);
    // Anonymous: the site sends him away from a teacher page, so only what he can see is checked here. The database's refusal of a real
    // anonymous token is in tests/nigri-google-provider-emulator.test.cjs.
    await visitor.evaluate(() => { (window as any).firebase.auth().signInAnonymously(); });
    await visitor.waitForTimeout(5000);
    for (const id of FIVE) await expect(visitor.locator('#' + id), 'anonymous: ' + id).toBeHidden();
    expect([...s.sent, ...other.sent]).toEqual([]);
  } finally { for (const x of [s, other]) { await x.context.unrouteAll({ behavior: 'ignoreErrors' }); await x.context.close(); } }
});

// Owner, 29 Dec 2026: regular teachers use the Quiz Center only. The weekly marks reminder opens the separate Sync to Nigri page.
async function teacherHome(page: Page) {
  await page.goto(`${origin}/teacher-home.html?class=et`, { waitUntil: 'domcontentloaded' });
  const ask = page.locator('#b3ClassGate'), shell = page.locator('#thShell');
  await expect(ask.or(shell).filter({ visible: true }).first()).toBeVisible({ timeout: 45000 });
  await page.waitForTimeout(1500);
  if (await ask.isVisible()) { await ask.locator('select').selectOption('et'); await ask.getByRole('button', { name: 'Open this class' }).click(); }
  await expect(ask).toBeHidden({ timeout: 15000 });
  await expect(shell).toBeVisible({ timeout: 45000 });
  await expect(page.locator('#homeClassPick')).toHaveValue('et', { timeout: 20000 });
}
test('Teacher Home: a B3 ET teacher whose school check says yes gets no weekly marks reminder and no Sync to Nigri link; the owner still gets it', async ({ browser }, info) => {
  const t = await browserFor(browser), o = await browserFor(browser, true);
  try {
    const quiz = await t.open();
    await googleSignIn(quiz, 'et');
    await expect.poll(() => hidden(quiz), { timeout: 15000 }).toEqual([]);   // the check really says yes for this teacher
    const note = '#weeklyMarksNote';

    // Control: the same teacher in the same browser, with only the page's owner check forced to "yes", does get it. So nothing else (school,
    // class, day) is what hides it below. tests/weekly-reminder-owner-only.test.cjs runs the function itself.
    const before = await t.open();
    await before.addInitScript(() => { let real: any; Object.defineProperty(window, 'B3OwnerTeacherView', { configurable: true, get: () => real, set: v => { real = { ...v, isOwnerUser: () => true }; } }); });
    await teacherHome(before);
    await expect(before.locator(note)).toBeVisible({ timeout: 20000 });
    await before.close();

    const home = await t.open();
    await teacherHome(home);
    await home.waitForTimeout(6000);
    await expect(home.locator(note)).toBeHidden();
    await expect(home.locator('#weeklyMarksOpen')).toHaveCount(0);
    await expect(home.locator('a[href*="sync-to-nigri"]')).toHaveCount(0);
    await home.screenshot({ path: info.outputPath('teacher-home-regular-teacher.png') });

    const own = await o.open();
    await own.goto(`${origin}/owner-admin.html?embedded=1`, { waitUntil: 'domcontentloaded' });
    await own.getByRole('button', { name: 'Sign in with Google' }).click();
    await expect(own.locator('#ownerArea')).toBeVisible({ timeout: 30000 });
    const mail: string = await own.evaluate(() => (window as any).firebase.auth().currentUser.email.toLowerCase());
    // The local site's owner is fictional; tell the owner check about him in this browser only.
    await own.route(/\/owner-teacher-view\.js/, async r => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace(/const OWNER_EMAIL = '[^']+'/, `const OWNER_EMAIL = '${mail}'`) }); });
    await write({ [`${W}/teacherInvites/${mail.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`]: { email: mail, name: 'Fictional Owner', active: true, schoolId: 'nigri_school', classIds: { et: true } } });
    await teacherHome(own);
    await expect(own.locator(note)).toBeVisible({ timeout: 30000 });
    await expect(own.locator(note)).toContainText('Weekly marks ready to send');
    await own.screenshot({ path: info.outputPath('teacher-home-owner.png') });
    expect([...t.sent, ...o.sent]).toEqual([]);
  } finally { for (const x of [t, o]) { await x.context.unrouteAll({ behavior: 'ignoreErrors' }); await x.context.close(); } }
});

// The same teacher and the same addresses, before and after: reading the school setting must open the Quiz Center button and nothing else.
const SEPARATE = ['sync-to-nigri/index.html', 'sync-to-nigri/weekly-marks.html', 'sync-to-nigri/chossid-lamdan.html', 'sync-to-nigri/classtime.html', 'chossid-lamdan.html', 'weekly-quiz/chossid-lamdan.html', 'weekly-quiz/B3SchoolMarksBridge.html'];
const BEFORE = '71636579e';   // main on 29 Dec 2026, before this change
const loadRules = async (text: string) => { const e = await initializeTestEnvironment({ projectId: PROJECT, database: { host: '127.0.0.1', port: DB_PORT, rules: text } }); await e.cleanup(); };
function rulesBefore() { const all = JSON.parse(fictionalOwnerRules()); const schools = all.rules.b3Games.workspaces.$workspaceId.schools; expect(Object.keys(schools.$schoolId)).toEqual(['syncsToNigri']); delete schools.$schoolId; return JSON.stringify(all); }
async function gateOn(page: Page, path: string) {
  await page.goto(`${origin}/${path}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(() => page.evaluate(() => { const g = (window as any).B3NigriGate?.result; return g && g.reason !== 'signed-out' ? g.reason : ''; }), { timeout: 30000, message: path }).not.toBe('');
  return page.evaluate(() => ({ reason: (window as any).B3NigriGate.result.reason as string, locked: document.documentElement.classList.contains('ftt-nigri-locked') }));
}
test('separate Sync to Nigri pages by direct address: closed to the teacher before and after, open to the owner', async ({ browser }, info) => {
  test.setTimeout(240_000);
  const t = await browserFor(browser), o = await browserFor(browser, true);
  try {
    // Before: main's own check and gate, with the rules as they are live. (The workflow fetches that commit.)
    const old = (f: string) => execSync(`git show ${BEFORE}:${f}`, { encoding: 'utf8', maxBuffer: 1e8 });
    await loadRules(rulesBefore());
    const quiz = await t.open();
    await googleSignIn(quiz, 'et');
    const before = await t.open(), was: Record<string, string> = {};
    for (const f of ['school-scope.js', 'sync-to-nigri/nigri-school-gate.js']) { const body = old(f); await before.route(new RegExp('/' + f.replace(/[.]/g, '\\.') + '(\\?|$)'), r => r.fulfill({ contentType: 'text/javascript', body })); }
    for (const p of SEPARATE) { const g = await gateOn(before, p); was[p] = g.reason; expect(g.locked, 'before: ' + p).toBe(true); }
    console.log('BEFORE', JSON.stringify(was));
    await before.close(); await quiz.close();   // an open Quiz Center would ask again under the new rules, and rightly get its answer

    // After: this branch's rules and pages.
    await loadRules(fictionalOwnerRules());
    t.calls.length = 0;
    const page = await t.open(), now: Record<string, string> = {};
    for (const p of SEPARATE) {
      const g = await gateOn(page, p); now[p] = g.reason;
      // "owner-only" is given only to someone the school check let through, so without the owner-only mark this page would have opened.
      expect(g, 'after: ' + p).toEqual({ reason: 'owner-only', locked: true });
      await expect(page.locator('#fttNigriGate')).toContainText('from the Quiz Center');
      if (p === SEPARATE[0]) await page.screenshot({ path: info.outputPath('separate-page-teacher.png') });
    }
    console.log('AFTER', JSON.stringify(now));
    expect(t.calls.filter(c => !c.startsWith('/health ')), 'nothing asked of Nigri from those pages').toEqual([]);
    await openQuiz(page, 'et');
    await expect(page.locator('#mainContent')).toBeVisible({ timeout: 45000 });
    await showLive(page);
    await expect.poll(() => hidden(page), { timeout: 15000, message: 'the Quiz Center buttons are there' }).toEqual([]);
    await expect.poll(() => t.calls.some(c => c === '/nigri-login from /weekly-quiz/teacher.html'), { timeout: 15000, message: 'the list does see calls: the Quiz Center makes one' }).toBe(true);

    const own = await o.open();
    await own.goto(`${origin}/owner-admin.html?embedded=1`, { waitUntil: 'domcontentloaded' });
    await own.getByRole('button', { name: 'Sign in with Google' }).click();
    await expect(own.locator('#ownerArea')).toBeVisible({ timeout: 30000 });
    const mail: string = await own.evaluate(() => (window as any).firebase.auth().currentUser.email.toLowerCase());
    await own.route(/\/school-scope\.js/, async r => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()).replace(/OWNER_EMAIL = '[^']+'/, `OWNER_EMAIL = '${mail}'`) }); });
    for (const p of SEPARATE) expect(await gateOn(own, p), 'owner: ' + p).toEqual({ reason: 'owner', locked: false });
    expect([...t.sent, ...o.sent]).toEqual([]);
  } finally {
    await loadRules(fictionalOwnerRules());
    for (const x of [t, o]) { await x.context.unrouteAll({ behavior: 'ignoreErrors' }); await x.context.close(); }
  }
});
