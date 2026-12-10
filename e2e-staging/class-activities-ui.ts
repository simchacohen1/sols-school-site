import { expect, type Locator, type Page } from '@playwright/test';

// Helpers for the redesigned teacher Class Activities page (top bar, Folders column, picture cards, ⋯ menu, pop-ups).
export async function openUpload(page: Page) {
  await page.locator('#openUpload').click();
  await expect(page.locator('#title')).toBeVisible();
}
// Press the card's ⋯ button and choose an entry of its menu (Rename, Replace file, Move to folder, Which classes, Saved progress, Reset progress, Archive, Delete).
export async function menuAction(page: Page, row: Locator, name: string) {
  await row.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name }).click();
}
