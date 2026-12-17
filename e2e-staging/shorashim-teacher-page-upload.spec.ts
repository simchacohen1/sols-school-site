import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';
// The OLDER Shorashim teacher page (shorashim/teacher.html, Manage Learning Lists): Choose Screenshot and Ctrl+V add the picture to the word,
// selected for students, and it is still there after a reload. Its uploader is shared with the Picture Suggestions page (owner 2026-12-16).
// It uses nothing new, so it can also be run on the main staging site to compare with the page before a change. Own temporary class only.
const SITE = String(process.env.FTT_SHORASHIM_OLD_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_SHORASHIM_OLD_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_SHORASHIM_OLD_SHOTS || path.join('staging-results', 'shorashim-old-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const creds = loadCredentials();
const teacher = creds?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const owner = creds?.adultAccounts.find(a => a.role === 'owner') as any;
test.skip(!SITE || !teacher || !owner, 'NOT VERIFIED: set FTT_SHORASHIM_OLD_PREVIEW and the fictional staging credentials');
const tempClass = (...a: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...a], { encoding: 'utf8' }).trim().split(/\s+/).pop()!;

test('older teacher page: a chosen file and a Ctrl+V picture are uploaded, selected and kept', async ({ browser }) => {
  test.setTimeout(5 * 60 * 1000);
  const own = !process.env.FTT_SHORASHIM_OLD_CLASS;
  if (own) { try { tempClass('delete', 'TEST-SHORASHIM-OLD'); } catch { /* nothing left over */ } }
  const CLASS = process.env.FTT_SHORASHIM_OLD_CLASS || tempClass('create', '--name', 'shorashim-old', '--teacher', teacher.uid);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const p = await ctx.newPage();
  const errors: string[] = []; p.on('pageerror', e => errors.push(e.message));
  const CAT = `posukPractice/shorashimLearning/classes/${CLASS}/catalog`;
  const put = (at: string, v: any) => p.evaluate(([a, x]: any) => (window as any).firebase.database().ref(a).set(x), [at, v]);
  const saved = () => p.evaluate(async a => {
    const v = (await (window as any).firebase.database().ref(a + '/shorashim').once('value')).val() || [];
    return (Object.values(v) as any[]).find(x => x && x.id === 'test-upload-word')?.art || [];
  }, CAT);
  const open = async () => {
    await p.goto(`${SITE}/shorashim/teacher.html?class=${CLASS}&tab=lists`, { waitUntil: 'domcontentloaded' });
    await expect(p.locator('#teacherApp')).toBeVisible({ timeout: 60000 });
    await p.locator('[data-tab="lists"]').click();
    await expect(p.locator('.catalog-teacher-row[data-id="test-upload-word"] [data-screenshot-upload]')).toBeVisible({ timeout: 60000 });
  };
  try {
    await signInAdult(p, owner, SITE);
    await put(CAT, { shorashim: [{ id: 'test-upload-word', front: 'בַּיִת', english: 'House', perek: 18, art: ['🏠'], artPool: ['🏠'] }] });
    await open();
    const row = p.locator('.catalog-teacher-row[data-id="test-upload-word"]');
    const chosen = row.locator('.teacher-art-chip.selected .teacher-uploaded-thumb');
    const png = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d')!; x.fillStyle = '#fde68a'; x.fillRect(0, 0, 1200, 900); x.fillStyle = '#b91c1c'; x.fillRect(350, 300, 500, 450); return c.toDataURL('image/png').split(',')[1]; });

    const chooser = p.waitForEvent('filechooser');
    await row.locator('[data-screenshot-upload]').click();
    await (await chooser).setFiles({ name: 'house.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await expect(chosen).toHaveCount(1, { timeout: 30000 });
    await expect.poll(async () => (await saved()).length).toBe(2);
    const first = await saved();
    expect(first[0], 'the old picture stays').toBe('🏠');
    expect(first[1]).toContain('/o/shorashim-teacher-pictures%2F');

    await p.evaluate(async () => {
      const k = document.createElement('canvas'); k.width = k.height = 400; const x = k.getContext('2d')!; x.fillStyle = '#2563eb'; x.fillRect(0, 0, 400, 400);
      const b = await new Promise<Blob>(r => k.toBlob(z => r(z!), 'image/png')); await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]);
    });
    await row.locator('[data-screenshot-paste]').click();
    await p.keyboard.press('Control+V');
    await expect(chosen).toHaveCount(2, { timeout: 30000 });
    await expect.poll(async () => (await saved()).length).toBe(3);

    await open();   // reload: both are kept, selected, and really load
    await expect(chosen).toHaveCount(2);
    await row.scrollIntoViewIfNeeded();
    for (const i of [0, 1]) await expect.poll(() => chosen.nth(i).evaluate((x: HTMLImageElement) => x.naturalWidth), { timeout: 20000 }).toBe([1000, 400][i]);
    await expect(row.locator('.teacher-art-count')).toContainText('3/4');
    await p.screenshot({ path: path.join(SHOTS, '01-older-teacher-page-both-uploads-kept.png') });
    expect(errors, 'no page errors').toEqual([]);
  } finally {
    await put(`posukPractice/shorashimLearning/classes/${CLASS}`, null).catch(e => console.warn('clean up failed', String(e).slice(0, 200)));
    if (own) { try { tempClass('delete', CLASS); } catch (e) { console.warn('class delete failed', e); } }
    await ctx.close().catch(() => undefined);
  }
});
