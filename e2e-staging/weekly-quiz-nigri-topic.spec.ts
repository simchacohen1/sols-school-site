import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// Weekly Quiz "Send to Nigri" screen: topic from the quiz subject, shown, changeable, remembered per class, required. Staging PREVIEW,
// fictional owner. The screen exists only on the East / West Track page (?class=et), so no class is created or touched. Nothing is
// sent to Nigri: the screen is opened with made-up quiz launches placed in the page, and the empty-topic Save is refused before any request.
//   FTT_QT_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app FTT_STAGING_CREDENTIALS_FILE=<file> \
//     node scripts/pw-lock.cjs run <session> -- npx playwright test -c playwright.staging.config.ts e2e-staging/weekly-quiz-nigri-topic.spec.ts --workers=1
const SITE = String(process.env.FTT_QT_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_QT_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_QT_SHOTS || path.join('staging-results', 'weekly-quiz-nigri-topic');
fs.mkdirSync(SHOTS, { recursive: true });
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');
test.skip(!SITE || !owner, 'NOT VERIFIED: set FTT_QT_PREVIEW and the fictional staging credentials to run this');
test.setTimeout(4 * 60 * 1000);

test('the topic starts from the quiz subject, can be changed, is remembered per class and subject, and is required', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  // Staging replaces nigri-sync.js with a "disabled" stub. Serve this branch's real file instead, so the real screen is what is tested;
  // the service address is still the disabled staging one, so nothing can reach Nigri.
  await ctx.route(/\/weekly-quiz\/nigri-sync\.js/, route => route.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(path.join(__dirname, '..', 'weekly-quiz', 'nigri-sync.js')) }));
  const page = await ctx.newPage();
  const requests: string[] = [];
  page.on('request', r => { if (/nigrisync|staging-disabled/.test(r.url()) && !/health/.test(r.url())) requests.push(r.method() + ' ' + new URL(r.url()).pathname); });
  const dialogs: string[] = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.dismiss().catch(() => undefined); });
  let n = 0;
  const shot = (name: string) => page.screenshot({ path: path.join(SHOTS, String(++n).padStart(2, '0') + '-' + name + '.png') });
  try {
    await signInAdult(page, owner!, SITE);
    await page.goto(SITE + '/weekly-quiz/teacher.html?class=et', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window as any).B3QuizNigri && !!(window as any).B3NigriTopic, null, { timeout: 90000 });
    await page.evaluate(() => { localStorage.clear(); });
    // Made-up launches for the East Track / West Track classes (the only ones Nigri sync is set up for). The page refreshes its own list of
    // quizzes from the database, so each launch is put back right before the screen is opened.
    const LAUNCHES: Record<string, [string, string, string]> = {
      'QT-SHOR': ['et', 'shorashim', 'Fake Shorashim quiz'], 'QT-TRANS': ['et', 'translation', 'Fake Translation quiz'],
      'QT-WT': ['wt', 'comprehension', 'Fake Comprehension quiz'], 'QT-GEN': ['et', 'general', 'Fake General quiz']
    };
    const open = (id: string) => page.evaluate(([lid, def]: [string, string[]]) => {
      (window as any).eval('allLaunches')[lid] = { id: lid, classId: def[0], createdAt: Date.now(), quizSnapshot: { title: def[2], skillType: def[1], questions: [] } };
      (window as any).B3QuizNigri.open(lid);
    }, [id, LAUNCHES[id]] as [string, string[]]);
    const state = () => page.evaluate(() => ({
      topic: (document.getElementById('nigriTopic') as HTMLSelectElement).value, note: document.getElementById('nigriTopicNote')!.textContent
    }));

    await open('QT-SHOR');
    expect((await state()).topic).toBe('Shoroshim');
    expect((await state()).note).toMatch(/Matches this quiz/);
    await expect(page.locator('#nigriTopic')).toBeVisible();
    await shot('shorashim-quiz-topic-Shoroshim');
    await open('QT-TRANS');
    expect((await state()).topic).toBe('Chumash Translation');
    await open('QT-WT');
    expect((await state()).topic).toBe('Chumash Comprehension');

    // The teacher changes the West Track topic: it is remembered for that class (and subject) only
    await page.selectOption('#nigriTopic', 'Parsha');
    await expect(page.locator('#nigriTopicNote')).toContainText('remembered for this class');
    await shot('west-track-changed-to-Parsha');
    await open('QT-SHOR');
    expect((await state()).topic).toBe('Shoroshim');   // East Track quiz is not affected
    await open('QT-WT');
    expect((await state()).topic).toBe('Parsha');      // remembered
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window as any).B3QuizNigri, null, { timeout: 90000 });
    await open('QT-WT');
    expect((await state()).topic, 'still remembered after the page is reloaded').toBe('Parsha');

    // A quiz with no single subject starts empty, and Save is refused until a topic is chosen (nothing is sent)
    await open('QT-GEN');
    expect((await state()).topic).toBe('');
    await expect(page.locator('#nigriTopicNote')).toContainText('Choose the Nigri topic');
    await page.locator('#nigriName').fill('Fake mark name');
    await page.locator('#nigriSyncBtn').click();
    await expect.poll(() => dialogs.join('|'), { timeout: 15000 }).toContain('Choose the Nigri topic for this mark before saving.');
    expect(requests.filter(r => /POST/.test(r)), 'nothing was sent to the sync service').toEqual([]);
    await shot('no-topic-save-refused');
  } finally { await ctx.close(); }
});
