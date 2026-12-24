import { test, expect, Page, BrowserContext } from '@playwright/test';
import path from 'node:path';
import { wire, BASE } from './helpers/synthetic-site';
import { overlapsAtEverySize, OVERLAP_SIZES } from './helpers/overlap-detector';

// Rashi Letters teacher page, one screen per tab (AGENTS.md "No long lists" + "Avoid page scrolling"):
// tabs To mark · Boys · Letter scores; "To mark" is first and shows a short list of names with ONE recording open;
// the letter grid fits without side-scrolling ("Letters to work on" by default, "Show all letters" on request);
// one Teacher/Student switch; no old "Close practice for students" checkbox; nothing overlaps at any window size.
// Local and synthetic: a made-up class of 14 boys, a pretend server, no Firebase, no real students.
test.skip(({ browserName }) => browserName !== 'chromium', 'Layout check: one browser is enough');

const SHOTS = path.resolve(__dirname, '..', 'test-results', 'rashi-teacher-tabs');
const NAMES = ['Avi Adler', 'Boruch Bloom', 'Chaim Cohen', 'Dovid Dayan', 'Eli Eisen', 'Feivel Fried', 'Gedalya Gold', 'Hershy Hecht',
  'Itzik Isaacs', 'Kalman Katz', 'Levi Lerner', 'Mendel Mintz', 'Nosson Nagel', 'Ori Oster'];
const SIDS = NAMES.map((_, i) => 'boy' + (i + 1));
const WORDS = 'וירא אליו ה׳ באלני ממרא והוא ישב פתח האהל כחם היום וישא עיניו וירא והנה שלשה אנשים נצבים עליו וירא וירץ לקראתם מפתח האהל וישתחו ארצה'.split(' ');
const LETTERS = 'אבגדהוזחטיכךלמםנןסעפףצץקרשת'.split('');
const now = Date.now();

function pending() {
  // 9 boys are waiting: far too many big cards to stack on one screen.
  return SIDS.slice(0, 9).map((sid, i) => ({ id: 'req' + (i + 1), studentId: sid, studentName: NAMES[i], classId: 'et', className: 'ET', sectionId: 'vayeira-18-' + (i + 1),
    sectionLabel: 'Vayeira 18:' + (i + 1), attempt: i === 2 ? 2 : 1, createdAt: now - (i + 1) * 60000, durationMs: 21000, audioUrl: BASE + '/missing-audio.mp3', words: WORDS, v2: true, sendOpen: true }));
}
function recent() {
  return [{ id: 'old1', studentId: SIDS[10], studentName: NAMES[10], classId: 'et', className: 'ET', sectionId: 'vayeira-17-1', sectionLabel: 'Vayeira 17:1', attempt: 1,
    createdAt: now - 3600000, gradedAt: now - 1800000, durationMs: 18000, audioUrl: BASE + '/missing-audio.mp3', words: WORDS, v2: true, letterReview: { total: 60, missed: [3, 9], missedCount: 2 } }];
}
function letterStats() {
  const students: any = {};
  SIDS.forEach((sid, i) => {
    const letters: any = {};
    LETTERS.forEach((k, j) => { const seen = 10 + ((i + j) % 7); letters[k] = { seen, missed: (i * 3 + j) % 5 === 0 ? 4 : (i + j) % 9 === 0 ? 2 : 0 }; });
    students[sid] = { readings: 3 + i, letters };
  });
  return { students };
}

async function openPage(context: BrowserContext, query = '') {
  await wire(context, 'admin');
  const calls: any[] = [];
  // The page's own class scripts are replaced by a made-up class of 14 boys (registered last, so these win).
  await context.route('**/teacher-class-scope.js*', r => r.fulfill({ contentType: 'text/javascript', body: `window.FunTorahTeacherScope={roster:async function(){var s={};${JSON.stringify(SIDS)}.forEach(function(id,i){s[id]={name:${JSON.stringify(NAMES)}[i]};});return {students:s,classes:{et:{name:'ET'}},selected:'et'};}};` }));
  await context.route('**/class-confirm-gate.js*', r => r.fulfill({ contentType: 'text/javascript', body: 'window.B3ClassGate={requireInUrl:async function(){return "et";}};' }));
  await context.route('**/studentRewardsAutoAward*', async route => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push(body);
    const out = body.action === 'rashi-list-pending' ? { requests: pending(), recent: recent() }
      : body.action === 'rashi-letter-stats' ? letterStats()
      : body.action === 'rashi-letter-marks' ? { ok: true, parts: 4, points: 4, paidTotal: 4, canRerecord: true }
      : { ok: true };
    return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(out) });
  });
  // Practice progress for each boy (the Boys tab table).
  await context.addInitScript(({ sids }) => {
    const w = window as any;
    const progress: any = {};
    sids.forEach((id: string, i: number) => { progress['rashiLetters/progress/' + id] = { currentUnitIndex: i % 9, currentPhase: i % 2 ? 'word' : 'letter', lastActive: Date.now() - i * 3600000,
      units: { zayin_letter: { attempts: 10 + i, correct: 8 + (i % 3) }, bet_letter: { attempts: 6, correct: 5 } }, alphabetLab: { mastered: { a: true, b: true }, stats: {} },
      // boy1 has none, boy2 fixed his, the rest still mix letters up (Letter scores > Mix-ups)
      ...(i === 0 ? {} : { mixups: i === 1 ? { 'םס': { n: 3, open: 0, streak: 0, last: 1, clearedAt: Date.now() } }
        : Object.fromEntries(['םס', 'דר', 'הח', 'גנ', 'אצ', 'לצ', 'וז'].slice(0, i > 11 ? 7 : 1 + i % 4).map((k, j) => [k, { n: 9 - j, open: 8 - j, streak: 0, last: Date.now(), clearedAt: 0 }])) }) }; });
    // The synthetic site's stand-in Firebase is already in place: answer the progress paths from the made-up data.
    const fb = w.firebase, base = fb.database;
    const db = () => { const d = base(); const ref = d.ref; return { ...d, ref: (p: string) => { const r = ref(p); return p in progress ? { ...r, once: async () => ({ val: () => progress[p], exists: () => true }) } : r; } }; };
    fb.database = Object.assign(db, base);
    w.confirm = () => true;
  }, { sids: SIDS });
  const page = await context.newPage();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(BASE + '/rashi-letters/teacher.html?class=et' + query, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#teacherApp')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#recQueue .rq-item')).toHaveCount(9, { timeout: 15000 });
  await page.waitForTimeout(400);
  return { page, calls };
}
const pageScroll = (page: Page) => page.evaluate(() => (document.scrollingElement || document.documentElement).scrollHeight - innerHeight);
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, name + '.png') });

test('To mark is the first tab: a short list of who is waiting and ONE recording open, no page scrolling', async ({ context }) => {
  const { page, calls } = await openPage(context);
  await expect(page.locator('#rtTabMark')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#rtCntMark')).toHaveText('9');
  await expect(page.locator('#cntWaiting')).toHaveText('9');
  await expect(page.locator('#recList .rcard')).toHaveCount(1);
  await expect(page.locator('#recList .rcard .rc-name')).toHaveText(NAMES[0]);
  await expect(page.locator('#recList .rd-nav')).toContainText('1 of 9');
  expect(await pageScroll(page)).toBeLessThanOrEqual(1);
  // The buttons to finish a recording are on the screen without scrolling (only a long Rashi text scrolls in its own box).
  for (const size of OVERLAP_SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.waitForTimeout(150);
    for (const sel of ['[data-play]', '[data-done]', '[data-delete]', '[data-redo]', '[data-next]'])
      await expect(page.locator('#recList ' + sel), sel + ' at ' + size.width + 'x' + size.height).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForTimeout(150);
  await shot(page, '1-to-mark-tab-queue-and-one-recording');

  // Open another boy from the list, then "Next".
  await page.locator('#recQueue [data-qid="req3"]').click();
  await expect(page.locator('#recList .rcard .rc-name')).toHaveText(NAMES[2]);
  await expect(page.locator('#recQueue [data-qid="req3"]')).toHaveAttribute('aria-current', 'true');
  await page.locator('#recList [data-next]').click();
  await expect(page.locator('#recList .rcard .rc-name')).toHaveText(NAMES[3]);

  // Marking still works the same way: tap a letter, it saves on its own, the boy gets a ✔ in the list.
  await page.locator('#recList .rcard [data-l]').nth(2).click();
  await expect(page.locator('#recList [data-field="msg"]')).toContainText('Saved', { timeout: 10000 });
  const mark = calls.find(c => c.action === 'rashi-letter-marks');
  expect(mark).toBeTruthy(); expect(mark.requestId).toBe('req4'); expect(mark.missed).toEqual([2]);
  await expect(page.locator('#recQueue [data-qid="req4"]')).toHaveClass(/done/);
  await expect(page.locator('#rtCntMark')).toHaveText('8');
  await shot(page, '2-marked-one-boy-gets-a-check');
  // Next skips to the next boy still waiting; "Marked today" lists the marked ones the same way.
  await page.locator('#recList [data-next]').click();
  await expect(page.locator('#recList .rcard .rc-name')).toHaveText(NAMES[4]);
  await page.locator('#tabMarked').click();
  await expect(page.locator('#recQueue .rq-item')).toHaveCount(2);
  await expect(page.locator('#recList .rcard')).toHaveCount(1);
  expect(await pageScroll(page)).toBeLessThanOrEqual(1);
});

test('one Teacher/Student switch, no old lock checkbox; Boys and Letter scores tabs fit on one screen', async ({ context }) => {
  const { page } = await openPage(context);
  await expect(page.locator('#viewSwitch')).toBeVisible();
  await expect(page.locator('#viewSwitch a')).toHaveCount(1);
  await expect(page.locator('#viewSwitch a')).toHaveText('Student');
  await expect(page.locator('#studentViewLink')).toHaveAttribute('href', 'student.html?class=et');
  await expect(page.locator('#lockToggle')).toHaveCount(0);
  await expect(page.getByText('Close practice for students')).toHaveCount(0);
  await expect(page.getByText(/Student view/)).toHaveCount(0);

  await page.locator('#rtTabBoys').click();
  await expect(page.locator('#rtPaneBoys')).toBeVisible();
  await expect(page.locator('#rtPaneMark')).toBeHidden();
  await expect(page.locator('#whoRecordedStrip .wr-chip')).toHaveCount(14);
  await expect(page.locator('#tableHolder tbody tr')).toHaveCount(14);
  expect(await pageScroll(page)).toBeLessThanOrEqual(1);
  await shot(page, '3-boys-tab-progress');
  await page.locator('[data-boys="history"]').click();
  await expect(page.locator('#earlierList')).toBeVisible();
  await expect(page.locator('#earlierList')).toContainText('Vayeira 18:1');
  expect(await pageScroll(page)).toBeLessThanOrEqual(1);
  await shot(page, '4-boys-tab-earlier-history');
  // Picking a boy filters every tab, and the top bar says so.
  await page.locator('#whoRecordedStrip [data-wr-sid="boy2"]').click();
  await expect(page.locator('#rtPick')).toBeVisible();
  await expect(page.locator('#rtPick')).toContainText('Showing only ' + NAMES[1]);
  await page.locator('#rtTabMark').click();
  await expect(page.locator('#recQueue .rq-item')).toHaveCount(1);
  await page.locator('#rtPick [data-clear]').click();
  await expect(page.locator('#recQueue .rq-item')).toHaveCount(9);
  await expect(page.locator('#rtPick')).toBeHidden();

  await page.locator('#rtTabLetters').click();
  const holder = page.locator('#letterHolder');
  await expect(holder.locator('table.ls-weak tbody tr')).toHaveCount(14);
  await expect(holder.locator('.ls-chip').first()).toBeVisible();
  for (const view of ['weak', 'all']) {
    if (view === 'all') { await page.locator('[data-ls="all"]').click(); await expect(holder.locator('table.ls-all th.lh')).toHaveCount(27); }
    for (const size of OVERLAP_SIZES) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.waitForTimeout(150);
      const side = await holder.evaluate(el => el.scrollWidth - el.clientWidth);
      expect(side, `letter scores (${view}) side-scroll at ${size.width}x${size.height}`).toBeLessThanOrEqual(1);
      expect(await pageScroll(page), `page scroll on Letter scores (${view}) at ${size.width}x${size.height}`).toBeLessThanOrEqual(1);
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(150);
    await shot(page, view === 'weak' ? '5-letter-scores-letters-to-work-on' : '6-letter-scores-all-letters-fit');
  }
});

test('Letter scores > Mix-ups: one row per boy, worst pair first, fixed pairs ticked', async ({ context }) => {
  const { page } = await openPage(context, '&tab=letters');
  await page.locator('[data-ls="mix"]').click();
  const rows = page.locator('#letterHolder table.ls-mix tbody tr');
  await expect(rows).toHaveCount(13);
  await expect(rows.filter({ hasText: NAMES[1] })).toContainText('All fixed');
  await expect(rows.filter({ hasText: NAMES[1] }).locator('.ls-good')).toContainText('✓');
  await expect(rows.filter({ hasText: NAMES[2] }).locator('.ls-chip').first()).toContainText('8 times');
  await expect(rows.filter({ hasText: NAMES[13] })).toContainText('+2 more');
  await expect(page.locator('#lsKey')).toBeHidden();
  await shot(page, '7-letter-scores-mix-ups');
  await page.locator('[data-ls="weak"]').click();
  await expect(page.locator('#letterHolder table.ls-weak tbody tr')).toHaveCount(14);
  await expect(page.locator('#lsKey')).toBeVisible();
});

test('nothing overlaps on any tab at any window size, and no tab scrolls the page', async ({ context }) => {
  const { page } = await openPage(context);
  for (const [tab, extra] of [['#rtTabMark', ''], ['#rtTabBoys', ''], ['#rtTabBoys', '[data-boys="history"]'], ['#rtTabLetters', ''], ['#rtTabLetters', '[data-ls="all"]'], ['#rtTabLetters', '[data-ls="mix"]']]) {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.locator(tab).click();
    if (extra) await page.locator(extra).click();
    await page.waitForTimeout(200);
    const problems = await overlapsAtEverySize(page);
    expect(problems, `Overlaps on ${tab} ${extra}:\n  ` + problems.join('\n  ')).toEqual([]);
    for (const size of OVERLAP_SIZES) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.waitForTimeout(150);
      expect(await pageScroll(page), `page scroll on ${tab} ${extra} at ${size.width}x${size.height}`).toBeLessThanOrEqual(1);
    }
  }
});

test('links still land in the right place: ?tab=letters, ?tab=recordings, ?open=<recording>', async ({ context }) => {
  let { page } = await openPage(context, '&tab=letters');
  await expect(page.locator('#rtTabLetters')).toHaveAttribute('aria-selected', 'true');
  await page.goto(BASE + '/rashi-letters/teacher.html?class=et&tab=recordings', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#recQueue .rq-item')).toHaveCount(9, { timeout: 15000 });
  await expect(page.locator('#rtTabMark')).toHaveAttribute('aria-selected', 'true');
  await page.goto(BASE + '/rashi-letters/teacher.html?class=et&open=req6', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#recList .rcard[data-id="req6"]')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#recQueue [data-qid="req6"]')).toHaveAttribute('aria-current', 'true');
  await page.goto(BASE + '/rashi-letters/teacher.html?class=et&open=old1', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#recList .rcard[data-id="old1"]')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#tabMarked')).toHaveAttribute('aria-selected', 'true');
});
