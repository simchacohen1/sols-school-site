import { expect, type Page } from '@playwright/test';
import fs from 'node:fs';

// Small helpers for specs that use the workflow's FRESH fictional boys (input students=5) and a database token for
// staging only. Staging only: every address here is the staging project's.
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
export type Boy = { id: string; name: string; passcode: string };
export type Fresh = { classId: string; className: string; boys: Boy[] };

export function stagingSite(value: string | undefined): string {
  const site = String(value || '').replace(/\/$/, '');
  if (site && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(site)) throw new Error('The preview must be a fun-torah-tools-staging address.');
  return site;
}
export function freshBoys(file: string | undefined): Fresh | null {
  if (!file) return null;
  const made = JSON.parse(fs.readFileSync(file, 'utf8')) as Fresh;
  if (!/^TEST-[A-Z0-9-]+$/.test(made.classId) || ['TEST-ALEF', 'TEST-BEIS'].includes(made.classId)) throw new Error('Use your own temporary class, never a shared one.');
  return made;
}
export async function stagingDb(method: 'GET' | 'PUT' | 'PATCH' | 'DELETE', at: string, body?: unknown) {
  const r = await fetch(`${DB}/${at}.json`, { method, headers: { Authorization: 'Bearer ' + (process.env.ACCESS_TOKEN || ''), 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${at}: ${r.status}`);
  return r.json();
}
export const classAccess = (classId: string) => `multiplayerCenter/workspaces/b3-2026/classes/${classId}/itemAccess`;
export const openItem = (classId: string, item: string, ms = 3600000) => stagingDb('PUT', `${classAccess(classId)}/openUntil/${item}`, Date.now() + ms);

export async function signInFreshBoy(page: Page, site: string, fresh: Fresh, boy: Boy) {
  await page.goto(site + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(boy.name);
  await page.locator('#classPinInput').fill(boy.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: fresh.className, exact: true });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}
