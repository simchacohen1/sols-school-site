import { test, expect } from '@playwright/test';
import path from 'node:path';
import { expectStagingIsolation, loadCredentials, signInStudent } from './staging-common';

const SITE = String(process.env.FTT_PGPAUSE_PREVIEW || '').replace(/\/$/, '');
const classId = process.env.FTT_PGPAUSE_CLASS || '';
const shots = process.env.FTT_PGPAUSE_SHOTS || '';

test('signed-in Playground links show the pause and reopen Monday at 8 a.m. Eastern', async ({ page }, testInfo) => {
  test.setTimeout(120000);
  expect(SITE).toMatch(/^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/);
  expect(classId).toMatch(/^TEST-CI-/);
  const student = loadCredentials()?.studentAccounts.find(s => s.classId === 'TEST-ALEF');
  if (!student) throw new Error('Missing fictional staging student.');
  await signInStudent(page, { ...student, classId }, SITE);
  for (const game of ['tag', 'reverse', 'manhunt']) {
    await page.clock.setFixedTime(new Date());
    await page.goto(SITE + '/multiplayer/playground.html?game=' + game + '&classId=' + encodeURIComponent(classId), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#pgTitle')).toBeVisible({ timeout: 30000 });
    await expectStagingIsolation(page);
    await page.clock.setFixedTime(new Date('2026-12-21T12:59:59Z'));
    await expect(page.locator('#pgTemporaryPause')).toBeVisible();
    await expect(page.locator('button[data-mode=tag]')).toBeDisabled();
    await expect(page.locator('button[data-mode=manhunt]')).toBeDisabled();
    await expect(page.locator('button[data-mode=reverse]')).toBeDisabled();
    await expect(page.locator('#pgCreate')).toBeDisabled();
  }
  await page.screenshot({ path: shots ? path.join(shots, 'playground-pause.png') : testInfo.outputPath('playground-pause.png') });
  await page.clock.setFixedTime(new Date('2026-12-21T13:00:00Z'));
  await expect(page.locator('#pgTemporaryPause')).toBeHidden();
  await expect(page.locator('button[data-mode=tag]')).toBeEnabled();
  await expect(page.locator('button[data-mode=manhunt]')).toBeEnabled();
  await expect(page.locator('button[data-mode=reverse]')).toBeEnabled();
});
