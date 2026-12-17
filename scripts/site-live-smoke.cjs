'use strict';
// Anonymous, read-only check of the LIVE site at sols.tools (funtorahtools.com only redirects there).
//
// What this does NOT do: sign in, use any account, read or write any class or
// student data, or deploy anything. It only looks at the public pages the way a
// stranger with no account would.
//
// It answers two questions:
//   1. Did the change I merged actually reach the live site?
//   2. Do the main pages still load without crashing, and stay locked to
//      visitors who are not signed in?

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { expectedLiveFiles, sha: normalizedSha, solsTitle } = require('./sols-expected.cjs');

const ROOT = (process.env.SITE_URL || 'https://sols.tools').replace(/\/+$/, '') + '/';
const ON_SOLS = new URL(ROOT).hostname.endsWith('sols.tools');

// Files whose published copy must match this repository. If one of these is
// stale, a merged change never reached the live site.
const PUBLISHED = [
  'index.html',
  'shorashim/index.html',
  'shorashim/app.js',
  'sefer-hamitzvos/index.html',
  'class-pointer-prototype/dashboard.html'
];

// Pages to open in a real browser. Each entry says what must be true for a
// visitor who is NOT signed in.
const PAGES = [
  {
    name: 'Home',
    path: 'index.html',
    title: 'Fun Torah Tools',
    // sols.tools shows the school emblem on the home page.
    solsIcon: '/sols-favicon-32x32.png',
    front: true
  },
  {
    name: 'Shorashim',
    path: 'shorashim/index.html',
    title: 'Shorashim Learning Lab',
    // The practice area must stay hidden until a student or teacher signs in.
    mustStayHidden: '#appShell'
  },
  {
    name: 'Sefer HaMitzvos',
    path: 'sefer-hamitzvos/index.html',
    title: 'Daily Sefer HaMitzvos • Fun Torah Tools'
  },
  {
    name: 'Class Pointer',
    path: 'class-pointer-prototype/dashboard.html?teacher=1',
    // An inner page: page name first on sols.tools, and its own section icon.
    title: 'Class Pointer · SOLS',
    icon: '/assets/favicons/pointer-teacher.svg',
    front: true,
    heading: 'Classroom Sharing',
    // Nobody signed out may see a class to start.
    mustHaveNone: '#teacherClassButtons button'
  }
];

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const stamp = process.env.GITHUB_SHA || 'site-smoke';

const problems = [];
const warnings = [];

async function verifyPublishedFiles() {
  // GitHub Pages and its CDN can take a few minutes after a merge, so keep
  // retrying before calling a file stale.
  const expected = expectedLiveFiles(PUBLISHED);
  const pending = new Set(PUBLISHED);
  const deadline = Date.now() + 6 * 60 * 1000;

  while (pending.size && Date.now() < deadline) {
    for (const path of Array.from(pending)) {
      try {
        const url = new URL(path, ROOT);
        url.searchParams.set('release-check', stamp);
        const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
        if (response.ok && normalizedSha(await response.text()) === normalizedSha(expected.get(path))) {
          pending.delete(path);
          console.log('Live copy matches the repository:', path);
        }
      } catch (error) {
        console.log('Still waiting for:', path, '(' + error.name + ')');
      }
    }
    if (pending.size) {
      console.log('Waiting for GitHub Pages:', pending.size, 'file(s) not updated yet');
      await pause(15000);
    }
  }

  for (const path of pending) {
    problems.push('The live site is still serving an old copy of ' + path +
      '. A merged change has not reached sols.tools.');
  }
}

// True once the tab is on the home page. A page can move twice in a row (the old Shorashim address goes to the new page, which
// goes to the home page). waitForURL gives up at once when the first move is interrupted, so keep looking until the time is up.
async function reachesHome(tab, ms) {
  const atHome = u => u.pathname === '/' || u.pathname === '/index.html';
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    try {
      await tab.waitForURL(atHome, { timeout: Math.max(1, deadline - Date.now()), waitUntil: 'domcontentloaded' });
      return true;
    } catch { await pause(250); }
  }
  return atHome(new URL(tab.url()));
}

async function checkPages() {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();

    // Keep this check anonymous: never touch the real database, stored files or
    // backend functions.
    await context.route(
      /(?:firebaseio\.com|firebasedatabase\.app|firebasestorage\.googleapis\.com|cloudfunctions\.net)/,
      route => route.abort()
    );
    await context.routeWebSocket(
      /(?:firebaseio\.com|firebasedatabase\.app)/,
      ws => ws.close()
    );

    for (const page of PAGES) {
      const tab = await context.newPage();
      const errors = [];
      tab.on('pageerror', error => errors.push(error.message));

      try {
        const url = ROOT + page.path + (page.path.includes('?') ? '&' : '?') +
          'release-check=' + encodeURIComponent(stamp);
        const response = await tab.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });

        if (!response || response.status() !== 200) {
          problems.push(page.name + ' did not load. The server answered with ' +
            (response ? response.status() : 'no response') + '.');
          continue;
        }

        let expectedTitle = page.title;
        if (ON_SOLS) {
          if (expectedTitle) expectedTitle = solsTitle(expectedTitle);
          if (!page.front) {
            // On sols.tools a visitor who is not signed in is sent back to the home page from any page
            // outside the front door (home, teacher sign-in, Class Pointer). That is the page staying
            // locked, so it counts as a pass. If the page stays instead, its own checks run below.
            const sentHome = await reachesHome(tab, 20000);
            if (sentHome) {
              const homeTitle = await tab.title();
              if (homeTitle !== solsTitle('Fun Torah Tools')) {
                problems.push(page.name + ' was sent home, but the home page title was "' + homeTitle + '".');
              }
              for (const area of ['#gamesArea', '#appShell']) {
                if (await tab.locator(area).isVisible().catch(() => false)) {
                  problems.push(page.name + ' sent a visitor home, but ' + area + ' is visible there.');
                }
              }
              console.log('Checked:', page.name, '(sent back to the home page, as expected)');
              continue;
            }
          }
        }

        if (expectedTitle) {
          const title = await tab.title();
          if (title !== expectedTitle) {
            problems.push(page.name + ' loaded but the page title was "' + title +
              '" instead of "' + expectedTitle + '".');
          }
        }

        const iconWanted = page.icon || (ON_SOLS && page.solsIcon);
        if (iconWanted) {
          const hrefs = await tab.locator('link[rel~="icon"]').evaluateAll(links => links.map(l => l.getAttribute('href') || ''));
          if (!hrefs.some(h => h.includes(iconWanted))) {
            problems.push(page.name + ' loaded but its tab icon was ' + (hrefs.join(', ') || 'missing') +
              ' instead of ' + iconWanted + '.');
          }
        }

        if (page.heading) {
          try {
            await tab.getByRole('heading', { name: page.heading, exact: true })
              .waitFor({ state: 'visible', timeout: 20000 });
          } catch {
            problems.push(page.name + ' loaded but the "' + page.heading +
              '" heading never appeared.');
          }
        }

        if (page.mustStayHidden) {
          const visible = await tab.locator(page.mustStayHidden).isVisible().catch(() => false);
          if (visible) {
            problems.push(page.name + ' showed its practice area to a visitor who is not ' +
              'signed in. This is a security problem, not only a reliability one.');
          }
        }

        if (page.mustHaveNone) {
          const count = await tab.locator(page.mustHaveNone).count();
          if (count > 0) {
            problems.push(page.name + ' offered ' + count + ' class(es) to a visitor who is ' +
              'not signed in. This is a security problem, not only a reliability one.');
          }
        }

        console.log('Checked:', page.name);
      } catch (error) {
        problems.push(page.name + ' could not be checked at all: ' + error.message);
      } finally {
        // These are reported but do not fail the run. Because this check blocks
        // the database on purpose, some of these errors are caused by the check
        // itself rather than by a real fault. Read them, do not panic at them.
        if (errors.length) {
          warnings.push(page.name + ': ' + errors.join(' | '));
        }
        await tab.close();
      }
    }
  } finally {
    await browser.close();
  }
}

(async () => {
  await verifyPublishedFiles();
  await checkPages();

  if (warnings.length) {
    console.log('\nJavaScript messages seen (not failures):');
    for (const warning of warnings) console.log('  - ' + warning);
  }

  if (problems.length) {
    console.log('\nProblems found on the live site:');
    for (const problem of problems) console.log('  - ' + problem);
  } else {
    console.log('\nAll checked pages are live, up to date, and still locked to signed-out visitors.');
  }

  assert.deepEqual(problems, [], 'The live site has problems listed above.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
