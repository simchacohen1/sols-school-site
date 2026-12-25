import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';
import { studentPage } from './posuk-smaller-common';
import { findOverlaps } from '../e2e/helpers/overlap-detector';

// Owner, 24 Dec 2026: from Dec 27 the daily cards use our own drawings; a card without one shows no picture, never the older company ones.
// Fictional boy, the run's own temporary class.
const SITE = String(process.env.FTT_SEFEROWN_SITE || '').replace(/\/$/, ''), CLASS = process.env.FTT_SEFEROWN_CLASS || '', SHOTS = process.env.FTT_SEFEROWN_SHOTS || '';
const credentials = loadCredentials();
test.skip(!SITE || !CLASS || !credentials, 'NOT VERIFIED: FTT_SEFEROWN_SITE, FTT_SEFEROWN_CLASS and credentials are required');
test.setTimeout(240000);
const shot = async (p: Page, name: string) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const watch = (p: Page) => { const old: string[] = []; p.on('request', r => { if (/sefer-hamitzvos\/(coloring|original)\//.test(r.url())) old.push(r.url()); }); return old; };
const loaded = (p: Page) => p.locator('#outline').evaluate(i => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 1000);

test('our own drawing opens and can be colored; a card without one has no picture', async ({ browser }) => {
  const boy = await studentPage(browser, SITE, CLASS), old = watch(boy);
  await boy.goto(SITE + '/sefer-hamitzvos/', { waitUntil: 'domcontentloaded' });
  await expect(boy.locator('#dayCards button').first()).toBeVisible({ timeout: 45000 });
  await boy.clock.setFixedTime(new Date('2026-12-26T17:00:00Z'));
  await boy.locator('#today').click();
  await expect(boy.locator('#outline')).toHaveAttribute('src', /coloring-v2\/576\.png/, { timeout: 20000 });
  await expect.poll(() => loaded(boy)).toBe(true);
  await expect(boy.locator('#notice')).toHaveText('', { timeout: 30000 });
  await expect(boy.locator('.art')).toBeVisible(); await expect(boy.locator('#colorControls')).toBeVisible();
  await shot(boy, '1-boy-our-own-drawing');
  // Jan 7, 2027: a day with no drawings of our own yet.
  await boy.clock.setFixedTime(new Date('2027-01-07T17:00:00Z'));
  await boy.locator('#today').click();
  await boy.locator('#dayCards [data-card="613"]').click();
  await expect(boy.locator('#notice')).toContainText('coming soon');
  await expect(boy.locator('.art')).toBeHidden(); await expect(boy.locator('#colorControls')).toBeHidden();
  await expect(boy.locator('#mitzvahVocabulary')).toBeVisible(); await expect(boy.locator('#mitzvahDescription')).not.toHaveText('');
  await boy.waitForTimeout(1500);
  await shot(boy, '2-boy-card-without-a-drawing-no-picture');
  expect.soft(await findOverlaps(boy)).toEqual([]);
  expect(old, 'no older company picture is ever loaded').toEqual([]);
});
