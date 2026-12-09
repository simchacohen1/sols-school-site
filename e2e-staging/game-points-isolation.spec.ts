import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadCredentials, signInAdult } from './staging-common';

// Game points live only in the Game Center. A boy finishes an Arcade game (against the computer, so one browser is
// enough) and we check on the staging database that: his Game Center balance went up, his Student Rewards balance did
// not change, and no "Arcade game" entry appeared in his Student Rewards history. A teacher browser checks the wording.
// Runs on a preview channel of fun-torah-tools-staging with the fictional TEST-ALEF accounts only.
// Set FTT_POINTS_PREVIEW to the preview address and FTT_STAGING_CREDENTIALS_FILE to the ignored credentials file.
const SITE = String(process.env.FTT_POINTS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_POINTS_PREVIEW must be a fun-torah-tools-staging address.');
const PROJECT = 'fun-torah-tools-staging';
const SHOTS = process.env.FTT_POINTS_SHOTS || path.join('staging-results', 'game-points-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const student = credentials?.studentAccounts.find(s => s.classId === 'TEST-ALEF' && s.name === 'Test Student A1');
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };

function dbGet(p: string): any {
  const out = path.join(SHOTS, '.tmp-' + Math.random().toString(36).slice(2) + '.json');
  const r = spawnSync('firebase', ['database:get', p, '--project', PROJECT, '--output', out], { shell: true, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('database:get failed: ' + (r.stderr || r.stdout).slice(0, 200));
  try { const t = fs.readFileSync(out, 'utf8').trim(); return t ? JSON.parse(t) : null; } finally { fs.rmSync(out, { force: true }); }
}
function rewardsOf(name: string) {
  const all = dbGet('/studentRewards/students') || {};
  const id = Object.keys(all).find(k => all[k]?.name === name);
  if (!id) throw new Error('no Student Rewards account for ' + name);
  const requests = dbGet('/studentRewards/pointRequests') || {};
  const game = Object.values<any>(requests).filter(r => r?.rewardStudentId === id && (r.source === 'multiplayer-game' || r.source === 'tag-power' || /^Arcade game|^Tag Power/.test(String(r.reason || ''))));
  return { id, balance: Number(all[id].rewardBalance || 0), gameEntries: game.length, b3: String(all[id].b3StudentId || '') };
}
const gameCenterBalance = (b3: string) => Number((dbGet(`/b3Private/multiplayerGames/gameCenter/students/${b3}/balance`)) || 0);

async function signIn(page: Page) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student!.name);
  await page.locator('#classPinInput').fill(student!.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Test Class Alef' });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

test.skip(!SITE || !student || !teacherAccount, 'NOT VERIFIED: set FTT_POINTS_PREVIEW and the fictional staging credentials');

test('a finished Arcade game pays Game Center points and leaves Student Rewards untouched', async ({ browser }) => {
  test.setTimeout(240000);
  const before = rewardsOf(student!.name);
  const gcBefore = before.b3 ? gameCenterBalance(before.b3) : 0;
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  await signIn(page);
  await page.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#gameCenterBalance')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('#gameCenterBalanceValue')).toHaveText(String(gcBefore));
  await shot(page, 'student-game-center-balance-before');

  await page.locator('.category-group.category-strategy .category-heading').click();
  await page.getByRole('button', { name: 'Start Game: Tic Tac Toe', exact: true }).click();
  await page.getByRole('button', { name: 'Play the computer now' }).click({ timeout: 60000 });
  await expect(page.locator('.tic-board')).toBeVisible({ timeout: 60000 });
  for (let i = 0; i < 12; i += 1) {
    if (await page.locator('#coinResult').isVisible()) break;
    const open = page.locator('.tic-board button:not([disabled])').first();
    if (await open.count()) await open.click({ timeout: 5000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
  }
  await expect(page.locator('#coinResult')).toContainText(/Game Center point/, { timeout: 60000 });
  await expect(page.locator('#coinResult')).not.toContainText('Student Rewards');
  await expect(page.locator('#coinResult')).toContainText('Game Center balance:');
  await shot(page, 'student-game-finished-shows-Game-Center-points');

  const after = rewardsOf(student!.name);
  const gcAfter = gameCenterBalance(after.b3);
  expect(gcAfter, 'Game Center balance went up').toBeGreaterThan(gcBefore);
  expect(after.balance, 'Student Rewards balance did not change').toBe(before.balance);
  expect(after.gameEntries, 'no game entry was added to Student Rewards history').toBe(before.gameEntries);

  await page.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#gameCenterBalanceValue')).toHaveText(String(gcAfter), { timeout: 60000 });
  await shot(page, 'student-game-center-balance-after');
  await ctx.close();
});

test('teacher sees that game points are Game Center points', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  await signInAdult(page, teacherAccount!, SITE);
  await page.goto(SITE + '/multiplayer/index.html', { waitUntil: 'domcontentloaded' });
  await page.locator('#mcSettingsBtn').click({ timeout: 60000 });
  await expect(page.locator('#gamePointsSettings')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('#gamePointsSettings')).toContainText('Game Center points');
  await expect(page.locator('#gamePointsSettings')).not.toContainText('pay Student Rewards');
  await shot(page, 'teacher-game-points-settings-say-Game-Center');
  await ctx.close();
});
