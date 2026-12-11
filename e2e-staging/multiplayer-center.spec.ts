import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { SITE, loadCredentials, signInStudent, chooseClassIfAsked, watchPage, expectStagingIsolation, type PageWatch } from './staging-common';

// Runs only against the isolated staging site with fictional TEST-ALEF students.
const credentials = loadCredentials();
const classAccounts = credentials?.studentAccounts.filter(row => row.classId === 'TEST-ALEF') || [];
const NOT_CONFIGURED = 'NOT VERIFIED: fictional staging credentials are not configured';

async function finishRashiRace(page: Page) {
  for (let question = 1; question <= 10; question += 1) {
    const target = page.locator('#simArea .letter-box .sim-big');
    await expect(target).toBeVisible({ timeout: 30000 });
    const letter = (await target.textContent())?.trim() || '';
    const choices = await page.locator('#simArea .choice-btn').allTextContents();
    const answer = choices.findIndex(choice => choice.trim() === letter);
    expect(answer, 'the displayed matching letter is one of the choices').toBeGreaterThanOrEqual(0);
    await page.locator('#simArea .choice-btn').nth(answer).click();
    if (question < 10) {
      await expect(page.locator('#simArea .sim-status')).toContainText(`Letter ${question + 1} of 10`, { timeout: 15000 });
    }
  }
  await expect(page.locator('#simArea')).toContainText(/wins!|You won the race!/, { timeout: 30000 });
}

const gameJourneys: Array<{ name: string; card: number; hostBox: string; guestBox: string; status: string; nextStatus: string; choices: string; configureWeeklyQuiz?: boolean }> = [
  { name: 'Shorashim Race', card: 0, hostBox: '#shFriendsBox', guestBox: '#shFriendsBox', status: 'Question 1 of', nextStatus: 'Question 2 of', choices: '.b3r-choices button' },
  { name: 'Yiddish Race', card: 1, hostBox: '#yiFriendsBox', guestBox: '#yiFriendsBox', status: 'Question 1 of', nextStatus: 'Question 2 of', choices: '.b3r-choices button' },
  { name: 'Gematria Race', card: 2, hostBox: '#raceBox', guestBox: '#raceBox', status: 'Question 1 of', nextStatus: 'Question 2 of', choices: '.b3r-choices button' },
  { name: 'Weekly Quiz Race', card: 3, hostBox: '#raceBox', guestBox: '#raceBox', status: 'Question 1 of', nextStatus: 'Question 2 of', choices: '.b3r-choices button', configureWeeklyQuiz: true },
  { name: 'Rashi Letters Match', card: 4, hostBox: '#simArea', guestBox: '#simArea', status: 'Letter 1 of', nextStatus: 'Letter 2 of', choices: '.choice-btn' },
];

const gameCategory: Record<string, { label: string; count: number }> = {
  'Shorashim Race': { label: 'Torah & Jewish', count: 5 }, 'Yiddish Race': { label: 'Torah & Jewish', count: 5 },
  'Gematria Race': { label: 'Torah & Jewish', count: 5 }, 'Weekly Quiz Race': { label: 'Torah & Jewish', count: 5 },
  'Rashi Letters Match': { label: 'Torah & Jewish', count: 5 }, 'Connect 4': { label: 'Board & Strategy', count: 5 },
  'Tic Tac Toe': { label: 'Board & Strategy', count: 5 }, Checkers: { label: 'Board & Strategy', count: 5 },
  Othello: { label: 'Board & Strategy', count: 5 }, Ludo: { label: 'Board & Strategy', count: 5 },
  'Memory Match': { label: 'Cards & Matching', count: 5 }, Set: { label: 'Cards & Matching', count: 5 },
  Dominoes: { label: 'Cards & Matching', count: 5 }, 'Go Fish': { label: 'Cards & Matching', count: 5 },
  'Uno-style Cards': { label: 'Cards & Matching', count: 5 }, Bingo: { label: 'Quick Challenges', count: 2 },
  'Math Race': { label: 'Quick Challenges', count: 2 },
};

async function openGame(page: Page, gameName: string) {
  const category = gameCategory[gameName];
  const categoryKey: Record<string, string> = { 'Torah & Jewish': 'torah', 'Board & Strategy': 'strategy', 'Cards & Matching': 'cards', 'Quick Challenges': 'challenges' };
  await page.locator(`.category-group.category-${categoryKey[category.label]} .category-heading`).click();
  await page.getByRole('button', { name: `Start Game: ${gameName}`, exact: true }).click();
}

async function answerOneQuestion(page: Page, game: typeof gameJourneys[number]) {
  const box = page.locator(game.guestBox);
  await expect(box).toContainText(game.status, { timeout: 30000 });
  await box.locator(game.choices).first().click();
  await expect(box).toContainText(game.nextStatus, { timeout: 15000 });
}

function latestInvite(page: Page, studentName: string, gameName: string) {
  return page.locator('.invite').filter({ hasText: studentName }).filter({ hasText: gameName }).last();
}

test('a signed-out visitor gets the sign-in gate, not the games', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  try {
    await page.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Please sign in again')).toBeVisible({ timeout: 45000 });
    // The games are drawn behind the gate but cannot be reached: the gate covers the whole page, so a click on any Start Game button
    // lands on the gate, and none of them is above it.
    const reach = await page.evaluate(() => {
      const gate = document.getElementById('b3-gate-overlay');
      const rect = gate ? gate.getBoundingClientRect() : null;
      const buttons = Array.from(document.querySelectorAll('button')).filter(b => /^Start Game:/.test(b.getAttribute('aria-label') || b.textContent || ''));
      const reachable = buttons.filter(b => {
        const r = b.getBoundingClientRect();
        if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) return false;
        const hit = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)));
        return !!hit && !gate!.contains(hit);
      }).length;
      return { covers: !!rect && rect.width >= innerWidth - 1 && rect.height >= innerHeight - 1, reachable };
    });
    expect(reach.covers, 'the sign-in gate covers the whole page').toBe(true);
    expect(reach.reachable, 'no Start Game button is reachable behind the gate').toBe(0);
  } finally { await context.close(); }
});

test('every game the class has stays visible in category grids on desktop, tablet, and phone', async ({ browser }) => {
  test.skip(!credentials, NOT_CONFIGURED);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const watch = await watchPage(page);
  try {
    // The arcade is for signed-in classmates only now (the page shows a sign-in gate to anyone else).
    await signInStudent(page, classAccounts[0]);
    await page.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    await expectStagingIsolation(page);

    const heading = page.locator('#gamesHeading');
    await expect(heading).toHaveText(/^All \d+ games, ready to play$/, { timeout: 45000 });
    const total = Number((await heading.textContent())!.match(/\d+/)![0]);
    expect(total, 'the class has games').toBeGreaterThan(0);
    await expect(page.locator('.game')).toHaveCount(total);
    await expect(page.locator('.game-mini')).toHaveCount(0);
    await expect(page.locator('.game-illustration')).toHaveCount(total);
    await expect(page.getByRole('button', { name: /^Start Game:/ })).toHaveCount(total);
    await expect(page.getByRole('button', { name: /make (all )?(bigger|smaller)/i })).toHaveCount(0);
    await expect(page.locator('.category-expand-label, .all-games-link')).toHaveCount(0);

    const categories = [
      { key: 'torah', label: 'Torah & Jewish', count: 5, games: ['Shorashim Race', 'Yiddish Race', 'Gematria Race', 'Weekly Quiz Race', 'Rashi Letters Match'] },
      { key: 'strategy', label: 'Board & Strategy', count: 5, games: ['Connect 4', 'Tic Tac Toe', 'Checkers', 'Othello', 'Ludo'] },
      { key: 'cards', label: 'Cards & Matching', count: 5, games: ['Memory Match', 'Set', 'Dominoes', 'Go Fish', 'Uno-style Cards'] },
      { key: 'challenges', label: 'Quick Challenges', count: 2, games: ['Bingo', 'Math Race'] },
      { key: 'dreidel', label: 'Dreidel (Chanukah)', count: 10, games: ['Dreidel on Ice', 'Dreidel Classic', 'Dreidel Battle', 'Dreidel Target', 'Longest Spin', 'Dreidel Bowling', 'Gelt Grab', 'Letter Hunt', 'Dreidel Distance', 'Dreidel Championship'] },
      { key: 'playground', label: 'Playground Games', count: 2, games: ['Regular Tag', 'Manhunt'] },
    ];
    let seen = 0;
    for (const category of categories) {
      const group = page.locator(`.category-group.category-${category.key}`);
      if (!(await group.count())) continue;   // a category switched off for the class is not shown
      await expect(group.locator('.category-heading')).toContainText(category.label);
      const names = await group.locator('.game-name').allTextContents();
      expect(names.length).toBeGreaterThan(0);
      for (const name of names) expect(category.games, name + ' belongs to ' + category.label).toContain(name);
      await expect(group.locator('.game')).toHaveCount(names.length);
      await expect(group.locator('.game-launch')).toHaveCount(names.length);
      seen += names.length;
    }
    expect(seen, 'every shown game sits in a known category').toBe(total);

    if (await page.locator('.game-connect-four .game-art').count()) {
    const connectFourArt = await page.locator('.game-connect-four .game-art').evaluate(element => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return { width: rect.width, height: rect.height, background: style.backgroundImage, radius: style.borderRadius, art: element.innerHTML };
    });
    expect(connectFourArt.width).toBeGreaterThanOrEqual(100);
    expect(connectFourArt.width).toBeCloseTo(connectFourArt.height, 0);
    expect(connectFourArt.background).toContain('linear-gradient');
    expect(parseFloat(connectFourArt.radius)).toBeGreaterThan(10);
    expect(connectFourArt.art).toMatch(/connect-four-holes|id="c4-/);   // the tile art (CARD_ART in multiplayer/art.js) or the older board art
    }

    // The shelf is a tidy grid (center.css lays the Torah shelf out two per row on the Arcade page): every tile the same width, side by side in rows, none overlapping another, none off the page.
    async function expectCenteredThreeTwoLayout() {
      const boxes = await page.locator('.category-torah .category-game-grid > .game').evaluateAll(elements =>
        elements.map(element => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }),
      );
      if (boxes.length < 2) return;
      const vw = await page.evaluate(() => window.innerWidth);
      for (const b of boxes) {
        expect(Math.abs(b.w - boxes[0].w), 'every tile in the shelf has the same width').toBeLessThan(2);
        expect(b.x, 'tile starts on the page').toBeGreaterThanOrEqual(0);
        expect(b.x + b.w, 'tile ends on the page').toBeLessThanOrEqual(vw + 1);
      }
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const p = boxes[i], q = boxes[j];
        const overlap = p.x < q.x + q.w - 1 && q.x < p.x + p.w - 1 && p.y < q.y + q.h - 1 && q.y < p.y + p.h - 1;
        expect(overlap, 'shelf tiles ' + i + ' and ' + j + ' do not overlap').toBe(false);
      }
      const rows = new Set(boxes.map(b => Math.round(b.y)));
      expect(rows.size, 'the tiles sit in rows, not one long column, on a wide window').toBeLessThanOrEqual(vw >= 700 ? Math.ceil(boxes.length / 2) : boxes.length);
    }
    await expectCenteredThreeTwoLayout();

    for (const key of ['connect-four', 'tic-tac-toe', 'checkers', 'reversi', 'shorashim']) {
      if (await page.locator(`.game-${key} .game-illustration`).count()) await expect(page.locator(`.game-${key} .game-illustration`)).toBeVisible();
    }
    if (await page.locator('.game-uno-style .game-illustration').count()) expect(await page.locator('.game-uno-style .game-illustration').innerHTML()).not.toContain('🃏');

    for (const viewport of [{ width: 820, height: 1180 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      await expect(page.locator('.game')).toHaveCount(total);
      await expectCenteredThreeTwoLayout();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${viewport.width}px layout has no horizontal page overflow`).toBe(true);
    }
    expect(watch.productionRequests).toEqual([]);
    expect(watch.pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});
test.describe('Multiplayer Center staging journeys @multiplayer @auth', () => {
  test.skip(!credentials, NOT_CONFIGURED);

  let host: Page;
  let guest: Page;
  let hostWatch: PageWatch;
  let guestWatch: PageWatch;
  let hostContext: BrowserContext;
  let guestContext: BrowserContext;

  test.beforeAll(async ({ browser }) => {
    hostContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    host = await hostContext.newPage();
    guest = await guestContext.newPage();
    [hostWatch, guestWatch] = await Promise.all([watchPage(host), watchPage(guest)]);
    await signInStudent(host, classAccounts[0]);
    if (classAccounts[1]) await signInStudent(guest, classAccounts[1]);
  });

  test.beforeEach(async () => {
    hostWatch.productionRequests.length = 0;
    hostWatch.pageErrors.length = 0;
    guestWatch.productionRequests.length = 0;
    guestWatch.pageErrors.length = 0;
  });

  test.afterEach(async () => {
    expect(hostWatch.productionRequests, 'host requests to production').toEqual([]);
    expect(guestWatch.productionRequests, 'guest requests to production').toEqual([]);
  });

  test.afterAll(async () => {
    await Promise.all([hostContext?.close(), guestContext?.close()]);
  });

  test('signing in from the arcade returns the student to the games', async ({ browser }) => {
    test.setTimeout(240000);   // the sign-in server can take 15 s to wake and the journey has several 45 s waits
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const pageWatch = await watchPage(page);
    try {
      const t0 = Date.now(); const mark = (m: string) => console.log('SIGNIN-RETURN +' + Math.round((Date.now() - t0) / 1000) + 's ' + m + ' @ ' + page.url());
      await page.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
      await expectStagingIsolation(page);
      mark('arcade loaded signed out');
      // Signed out: the arcade shows its sign-in gate; the way back goes to the sign-in page.
      await expect(page.getByText('Please sign in again')).toBeVisible({ timeout: 45000 });
      // The game gate (game-gate.js) covers the page with its own way back when it is up; use the one that is on top.
      const gateBack = page.locator('#b3-gate-overlay a', { hasText: 'Back to Fun Torah Tools' });
      if (await gateBack.isVisible().catch(() => false)) await gateBack.click({ timeout: 30000 });
      else await page.getByRole('link', { name: /Back to Fun Torah Tools/ }).or(page.getByRole('button', { name: /Back to Fun Torah Tools/ })).first().click({ timeout: 30000 });
      mark('clicked the way back');
      await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });

      await page.locator('#studentNameInput').fill(classAccounts[0].name);
      await page.locator('#classPinInput').fill(classAccounts[0].passcode);
      await page.locator('#studentSignInBtn').click({ timeout: 30000 });
      mark('sign-in sent');
      await chooseClassIfAsked(page, classAccounts[0].classId);
      mark('class chosen');

      await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
      mark('signed in on Home');
      await page.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
      mark('arcade loaded signed in');
      await expectStagingIsolation(page);
      await expect(page.locator('#accountStatus')).toContainText(classAccounts[0].name, { timeout: 45000 });
      await expect(page.locator('#gamesHeading')).toHaveText(/^All \d+ games, ready to play$/, { timeout: 30000 });
      expect(await page.locator('.game').count()).toBeGreaterThan(0);
      expect(pageWatch.productionRequests, 'sign-in journey requests to production').toEqual([]);
      expect(pageWatch.pageErrors, 'sign-in journey browser errors').toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('host invitation is class scoped, guests can leave, rejoin, and wait for the host', async () => {
    test.skip(classAccounts.length < 2, 'NOT VERIFIED: a second fictional TEST-ALEF account is required for multiplayer');
    await host.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    await expectStagingIsolation(host);
    await expect(host.locator('#accountStatus')).toContainText(classAccounts[0].name, { timeout: 30000 });
    await openGame(host, 'Rashi Letters Match');
    await expect(host).toHaveURL(/rashi-letters\/student\.html\?b3Multiplayer=start/);
    await expect(host.locator('#simArea')).toContainText('Waiting for friends to join', { timeout: 45000 });

    await guest.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    await expectStagingIsolation(guest);
    await expect(guest.locator('#accountStatus')).toContainText(classAccounts[1].name, { timeout: 30000 });
    const invite = latestInvite(guest, classAccounts[0].name, 'Rashi Letters Match');
    await expect(invite).toContainText('Rashi Letters Match', { timeout: 30000 });
    await expect(invite).toContainText(/1 players? waiting/);
    await invite.getByRole('button', { name: 'Join Game' }).click();
    await expect(guest).toHaveURL(/rashi-letters\/student\.html\?b3Multiplayer=join/);
    await expect(guest.locator('#simArea')).toContainText('Waiting for', { timeout: 30000 });
    // A browser refresh must rejoin the same waiting room without losing the host's control.
    await guest.reload({ waitUntil: 'domcontentloaded' });
    await expect(guest.locator('#simArea')).toContainText('Waiting for', { timeout: 30000 });
    await expect(host.locator('#simArea')).toContainText('2 players here', { timeout: 15000 });

    // Leaving removes the guest from the host's roster and keeps the host in control.
    await guest.getByRole('button', { name: '← Leave' }).click();
    await expect(host.locator('#simArea')).toContainText('1 player here', { timeout: 15000 });
    await expect(host.locator('#simArea .mp-panel > button')).toBeDisabled();

    await guest.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    const returnInvite = latestInvite(guest, classAccounts[0].name, 'Rashi Letters Match');
    await returnInvite.getByRole('button', { name: 'Join Game' }).click();
    await expect(host.locator('#simArea').getByRole('button', { name: /Start the race/ })).toBeEnabled({ timeout: 15000 });
    await host.locator('#simArea').getByRole('button', { name: /Start the race/ }).click();
    await expect(host.locator('#simArea')).toContainText('Get ready', { timeout: 10000 });
    await expect(guest.locator('#simArea')).toContainText('Get ready', { timeout: 10000 });
    await Promise.all([finishRashiRace(host), finishRashiRace(guest)]);
    expect(hostWatch.pageErrors).toEqual([]);
    expect(guestWatch.pageErrors).toEqual([]);
  });

  test('Not Now dismisses a waiting invitation and the mobile center stays usable', async () => {
    test.skip(classAccounts.length < 2, 'NOT VERIFIED: a second fictional TEST-ALEF account is required for invitation testing');
    await host.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    await expectStagingIsolation(host);
    await openGame(host, 'Rashi Letters Match');
    await expect(host.locator('#simArea')).toContainText('Waiting for friends to join', { timeout: 45000 });

    await guest.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    await expectStagingIsolation(guest);
    const matchingInvites = guest.locator('.invite').filter({ hasText: classAccounts[0].name }).filter({ hasText: 'Rashi Letters Match' });
    const invite = matchingInvites.last();
    await expect(invite).toBeVisible({ timeout: 30000 });
    const inviteCount = await matchingInvites.count();
    await invite.getByRole('button', { name: 'Not Now' }).click();
    await expect(matchingInvites).toHaveCount(inviteCount - 1);
    await expect(guest.locator('.category-group').first()).toBeVisible();
    expect(guestWatch.pageErrors).toEqual([]);
  });

  test('three classmates can run different games and join the one they choose', async ({ browser }) => {
    test.skip(classAccounts.length < 3, 'NOT VERIFIED: three fictional TEST-ALEF students are required');
    const secondHost = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const secondHostWatch = await watchPage(secondHost);
    try {
      await signInStudent(secondHost, classAccounts[2]);
      await host.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
      await expectStagingIsolation(host);
      await openGame(host, 'Rashi Letters Match');
      await expect(host.locator('#simArea')).toContainText('Waiting for friends to join', { timeout: 45000 });

      await secondHost.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
      await expectStagingIsolation(secondHost);
      await openGame(secondHost, 'Gematria Race');
      await expect(secondHost.locator('#raceBox')).toContainText('Waiting for friends to join', { timeout: 45000 });

      await guest.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
      await expectStagingIsolation(guest);
      const rashiInvites = guest.locator('.invite').filter({ hasText: classAccounts[0].name }).filter({ hasText: 'Rashi Letters Match' });
      const rashi = rashiInvites.last();
      const gematria = latestInvite(guest, classAccounts[2].name, 'Gematria Race');
      await expect(rashi).toContainText('Rashi Letters Match', { timeout: 30000 });
      await expect(gematria).toContainText('Gematria Race', { timeout: 30000 });
      const rashiCount = await rashiInvites.count();
      await rashi.getByRole('button', { name: 'Not Now' }).click();
      await expect(rashiInvites).toHaveCount(rashiCount - 1);
      await expect(gematria).toBeVisible();
      await gematria.getByRole('button', { name: 'Join Game' }).click();
      await expect(guest).toHaveURL(/gematria\/index\.html\?b3Multiplayer=join/);
      await expect(guest.locator('#raceBox')).toContainText('Waiting for', { timeout: 30000 });
      await expect(secondHost.locator('#raceBox').getByRole('button', { name: /Start the race/ })).toBeEnabled({ timeout: 15000 });
      await expect(host.locator('#simArea')).toContainText('1 player here', { timeout: 15000 });
      expect(secondHostWatch.productionRequests).toEqual([]);
      expect(secondHostWatch.pageErrors).toEqual([]);
    } finally {
      await secondHost.close();
    }
  });

  for (const game of gameJourneys) {
    test(`${game.name} starts, joins, and accepts live answers`, async () => {
      test.skip(classAccounts.length < 2, 'NOT VERIFIED: a second fictional TEST-ALEF account is required for multiplayer');
      await host.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
      await expectStagingIsolation(host);
      await openGame(host, game.name);
      if (game.configureWeeklyQuiz) {
        await expect(host.locator('#posukGrid button').first()).toBeVisible({ timeout: 45000 });
        await host.getByRole('button', { name: 'Select All' }).click();
        await host.getByRole('button', { name: /Race My Friends/ }).click();
      }
      await expect(host.locator(game.hostBox)).toBeVisible();
      await expect(host.locator(game.hostBox)).toContainText('Waiting for friends to join', { timeout: 60000 });

      await guest.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
      await expectStagingIsolation(guest);
      const invite = latestInvite(guest, classAccounts[0].name, game.name);
      await expect(invite).toContainText(game.name, { timeout: 30000 });
      await expect(guest.getByRole('heading', { name: 'Friends waiting to play' })).toBeVisible();
      await expect(guest.locator('#invitationSummary')).toContainText(/class games? to join/);
      await invite.getByRole('button', { name: 'Join Game' }).click();
      await expect(guest.locator(game.guestBox)).toBeVisible();
      await expect(guest.locator(game.guestBox)).toContainText('Waiting for', { timeout: 30000 });

      const start = host.locator(game.hostBox).getByRole('button', { name: /Start the race/ });
      await expect(start).toBeEnabled({ timeout: 15000 });
      await start.click();
      await expect(host.locator(game.hostBox)).toContainText('Get ready', { timeout: 10000 });
      await expect(guest.locator(game.guestBox)).toContainText('Get ready', { timeout: 10000 });
      await Promise.all([answerOneQuestion(host, game), answerOneQuestion(guest, game)]);
      expect(hostWatch.pageErrors).toEqual([]);
      expect(guestWatch.pageErrors).toEqual([]);
    });
  }

  test('a disconnected host closes the waiting room with a clear way back', async () => {
    test.skip(classAccounts.length < 2, 'NOT VERIFIED: a second fictional TEST-ALEF account is required for multiplayer');
    await host.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    await expectStagingIsolation(host);
    await openGame(host, 'Rashi Letters Match');
    await expect(host.locator('#simArea')).toContainText('Waiting for friends to join', { timeout: 45000 });

    await guest.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
    await expectStagingIsolation(guest);
    const invite = latestInvite(guest, classAccounts[0].name, 'Rashi Letters Match');
    await invite.getByRole('button', { name: 'Join Game' }).click();
    await expect(guest.locator('#simArea')).toContainText('Waiting for', { timeout: 30000 });
    await host.close();
    await expect(guest.locator('#simArea')).toContainText('The host left. This waiting room has closed.', { timeout: 30000 });
    await guest.locator('#simArea').getByRole('button', { name: 'Browse other games' }).click();
    await expect(guest).toHaveURL(/multiplayer\/index\.html/);
    await expect(guest.locator('.category-group').first()).toBeVisible();
  });
});
