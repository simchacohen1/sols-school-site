import { execFileSync } from 'node:child_process';
import { expect, type Page } from '@playwright/test';

/* The class's one learning source, as if its teacher chose it (owner 2026-12-28: boys have no choice of their own): 'vocab1' the regular path, 'c-perek23' a perek,
   'booklet', or a list. Only a temporary test class. The boy gets it the next time the page opens. */
export const setSource = (classId: string, key: string) => { execFileSync('node', ['scripts/staging-test-class.mjs', 'source', classId, key], { encoding: 'utf8' }); };

/* Shorashim home since the guided redesign (owner 2026-12-26): one Continue Learning button. The level card, the games, rewards, friends,
   speed run, My Words Wall and "Check what I know" are on the More screen. Opens it from home; does nothing when it is already open. */
export async function openMore(p: Page) {
  if (await p.locator('#v-more').isVisible()) return;
  await p.locator('#moreActs').click(); await expect(p.locator('#v-more')).toBeVisible();
}
