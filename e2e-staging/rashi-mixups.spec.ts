import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';
import { loadCredentials, signInAdult } from './staging-common';

// Rashi Letters "Letters I mix up", with the real sign-in and database rules: a boy mixes up two letters, sees the pair,
// practices it until it is fixed, and his teacher sees the same thing. Run on GitHub Actions with students=5 (a fresh boy
// in his own temporary class).
const SITE = (process.env.FTT_MIXUPS_SITE || '').replace(/\/$/, '');
const BOYS = process.env.FTT_MIXUPS_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_MIXUPS_BOYS, 'utf8')) : null;
const CLASS = (BOYS && BOYS.classId) || '';
const SHOTS = process.env.FTT_SHOT_DIR || '';
const credentials = loadCredentials();
test.skip(!SITE || !BOYS || !credentials, 'NOT VERIFIED: FTT_MIXUPS_SITE, FTT_MIXUPS_BOYS (students=5) and credentials are required');
test.use({ viewport: { width: 1366, height: 768 }, actionTimeout: 30000 });

async function relayFunctions(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/cloudfunctions\.net|\.run\.app/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
}
async function shot(page: Page, name: string) {
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); }
}
const run = (page: Page, code: string) => page.evaluate(c => (window as any).eval(c), code);

test('a boy sees and fixes the letters he mixes up, and his teacher sees the same pairs', async ({ browser }) => {
  test.setTimeout(300000);
  const boy = BOYS.boys[0];
  // Everything starts closed in a new class: the teacher opens Rashi Letters for his own (temporary) class.
  const tctx = await browser.newContext(); const tp = await tctx.newPage();
  tp.on('pageerror', e => console.log('TEACHER PAGEERROR', e.message));
  await relayFunctions(tp);
  await signInAdult(tp, credentials!.adultAccounts.find(a => a.email === 'teacher.alef@funtorahtools-staging.test')!, SITE);
  await tp.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
  await tp.evaluate(cls => (window as any).firebase.database().ref('multiplayerCenter/workspaces/b3-2026/classes/' + cls + '/itemAccess/defaultOn/rashi-letters').set(true), CLASS);

  const sctx = await browser.newContext(); const sp = await sctx.newPage();
  sp.on('pageerror', e => console.log('BOY PAGEERROR', e.message));
  await relayFunctions(sp);
  await sp.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await sp.locator('#studentNameInput').fill(boy.name);
  await sp.locator('#classPinInput').fill(boy.passcode);
  await sp.locator('#studentSignInBtn').click();
  await expect(sp.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  const openRashi = async () => { await sp.goto(SITE + '/rashi-letters/student.html', { waitUntil: 'domcontentloaded' }); await expect(sp.locator('#letterGrid .letter-pick-btn').first()).toBeVisible({ timeout: 60000 }); await expect(sp.locator('#b3-gate-overlay')).toHaveCount(0, { timeout: 30000 }); };
  await openRashi();
  await expect(sp.locator('#mixBox')).toBeHidden();

  // Look-alike match: shown a Rashi hey, he taps ches (the question is set so it does not depend on luck; the taps are real).
  for (let i = 0; i < 3; i++) {
    await run(sp, "openSimilar(); do { simMatch={order:['ה'],round:0,correct:0}; renderSimMatch(); } while(![...document.querySelectorAll('#simArea .choice-btn')].some(b=>b.textContent==='ח'))");
    await sp.locator('#simArea .choice-btn').getByText('ח', { exact: true }).click();
    if (!i) await shot(sp, 'mix-1-boy-taps-the-wrong-letter');
    await sp.waitForTimeout(700);
  }
  await openRashi();   // from the saved record, not from memory
  await expect(sp.locator('#mixBox .mix-pair')).toHaveCount(1);
  await expect(sp.locator('#mixBox')).toContainText('3 times');
  await shot(sp, 'mix-2-boy-menu-letters-i-mix-up');

  await tp.goto(SITE + '/rashi-letters/teacher.html?class=' + CLASS + '&tab=letters', { waitUntil: 'domcontentloaded' });
  await tp.locator('[data-ls="mix"]').click({ timeout: 60000 });
  const row = tp.locator('#letterHolder .ls-mix tbody tr').filter({ hasText: boy.name });
  await expect(row).toContainText('3 times', { timeout: 60000 });
  await shot(tp, 'mix-3-teacher-mix-ups');

  await sp.locator('#mixGo').click();
  await shot(sp, 'mix-4-boy-practice-round');
  for (let i = 1; i <= 8; i++) {
    await expect(sp.locator('#mixArea .sim-status')).toContainText('Question ' + i + ' of 8');
    const t = (await sp.locator('#mixArea .sim-big').textContent())!.trim();
    expect('הח').toContain(t);
    await sp.locator('#mixArea .choice-btn').getByText(t, { exact: true }).click();
  }
  await expect(sp.locator('#mixArea')).toContainText('You got 8 of 8!');
  await shot(sp, 'mix-5-boy-fixed-the-pair');
  await sp.waitForTimeout(1500);
  await openRashi();
  await expect(sp.locator('#mixBox')).toBeHidden();

  await tp.locator('#refreshBtn').click();
  await expect(row).toContainText('All fixed', { timeout: 30000 });
  await expect(row.locator('.ls-good')).toContainText('✓');
  await shot(tp, 'mix-6-teacher-sees-it-fixed');
  await tctx.close(); await sctx.close();
});
