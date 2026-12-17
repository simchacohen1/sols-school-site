import { test, expect, type Browser } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials, signInAdult } from './staging-common';

// The owner signs in with a fresh browser: the once-a-day setup step (migrateWorkspaceData in site-settings.js) runs,
// and the owner's saved class list, and whatever else is saved in the same records, is still there afterwards.
//   FTT_OWNERKEEP_PREVIEW = the branch's staging preview address
//   FTT_OWNERKEEP_CLASS   = temp class id (TEST-...)
// ci:owner-teaches  (the GitHub workflow makes the fictional owner a teacher of its temporary class)
const SITE = String(process.env.FTT_OWNERKEEP_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_OWNERKEEP_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_OWNERKEEP_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class.');
const SHOTS = process.env.FTT_OWNERKEEP_SHOTS || path.join('staging-results', 'owner-signin-keeps-classes');
fs.mkdirSync(SHOTS, { recursive: true });
const owner = loadCredentials()?.adultAccounts.find(a => a.role === 'owner');

test.skip(!SITE || !CLASS || !owner, 'NOT VERIFIED: set FTT_OWNERKEEP_PREVIEW, FTT_OWNERKEEP_CLASS and the fictional credentials');
test.setTimeout(5 * 60 * 1000);

const WS = 'b3Games/workspaces/b3-2026';

// A browser where the setup step counts as already done today: used only to prepare, read and tidy up.
async function quietOwner(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('b3Games_workspaceSeedAt', String(Date.now())); } catch { /* no storage on this page */ } });
  const page = await ctx.newPage();
  await signInAdult(page, owner!, SITE);
  const uid = String(await (await page.waitForFunction(() => (window as any).firebase?.auth?.().currentUser?.uid, null, { timeout: 30000 })).jsonValue());
  // Teacher Home is a still page for this helper: the home page may move the owner on by itself.
  await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(id => (window as any).firebase?.auth?.().currentUser?.uid === id, uid, { timeout: 30000 });
  return {
    uid, ctx,
    read: (p: string): Promise<any> => page.evaluate(async x => (await (window as any).firebase.database().ref(x).once('value')).val(), p),
    write: (p: string, v: unknown) => page.evaluate(async ([x, y]) => { await (window as any).firebase.database().ref(x as string).set(y); }, [p, v] as const),
  };
}

test('owner signs in with a fresh browser: the class list and the other saved fields are unchanged', async ({ browser }) => {
  const q = await quietOwner(browser);
  const list = `${WS}/teachers/${q.uid}/classIds`, lesson = `b3Games/teachers/${q.uid}/halacha/${CLASS}`, note = `b3Games/admins/${q.uid}/${CLASS}`;
  try {
    // Run this spec on its own: owner-teacher-home-classes.spec.ts takes the same class off the list when it ends.
    // Runs of other branches share this fictional owner, and one still on the old code can empty the list meanwhile.
    // The old code empties it on EVERY fresh sign-in, so one clean round out of three is real proof; three bad ones fail.
    let last: any = null, kept = false;
    for (let round = 1; round <= 3 && !kept; round++) {
      await q.write(`${list}/${CLASS}`, true);
      await q.write(lesson, { round });
      await q.write(note, { round });
      const before = await q.read(list), stampBefore = await q.read(`b3Games/teachers/${q.uid}/updatedAt`);
      const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      try {
        const page = await ctx.newPage(), warnings: string[] = [];
        page.on('console', m => { if (/Could not (migrate|seed|mirror)/.test(m.text())) warnings.push(m.text().slice(0, 300)); });
        // What THIS browser sends to the database, so a change made by somebody else's run cannot be mistaken for ours.
        let sent = '';
        page.on('websocket', ws => ws.on('framesent', f => { sent += String(f.payload); }));
        await signInAdult(page, owner!, SITE);
        await expect.poll(() => q.read(`b3Games/teachers/${q.uid}/updatedAt`), { message: 'the setup step ran and the database rules allowed it', timeout: 60000 }).not.toBe(stampBefore);
        expect(warnings, 'the setup step reported no refusal').toEqual([]);
        expect(await q.read(`${WS}/teachers/${q.uid}/role`)).toBe('owner');
        for (const record of [`${WS}/teachers/${q.uid}`, `b3Games/teachers/${q.uid}`, `b3Games/admins/${q.uid}`]) {
          expect(sent, `the setup step wrote single fields of ${record.replace(q.uid, '<owner>')}`).toContain(`"${record}/role":`);
          expect(sent.includes(`"${record}":`), `this browser never replaces the whole record ${record.replace(q.uid, '<owner>')}`).toBe(false);
        }
        last = { before, after: await q.read(list), lesson: await q.read(lesson), note: await q.read(note) };
        console.log(`round ${round}: classes before ${Object.keys(before || {}).length}, after ${Object.keys(last.after || {}).length}; Halacha area ${last.lesson ? 'kept' : 'LOST'}, admin field ${last.note ? 'kept' : 'LOST'}`);
        kept = JSON.stringify(last) === JSON.stringify({ before, after: before, lesson: { round }, note: { round } });
        if (kept) {
          await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
          await expect(page.locator('#homeClassPick')).toContainText(CLASS.slice(5), { ignoreCase: true, timeout: 45000 });
          await page.screenshot({ path: path.join(SHOTS, 'owner-fresh-browser-class-still-listed.png') });
        }
      } finally { await ctx.close(); }
    }
    expect(last.after, 'class list unchanged by the sign-in').toEqual(last.before);
    expect(last.lesson, 'own Halacha lesson area kept').not.toBeNull();
    expect(last.note, 'other saved admin fields kept').not.toBeNull();
    expect(kept).toBe(true);
  } finally {
    await q.write(lesson, null).catch(() => undefined);
    await q.write(note, null).catch(() => undefined);
    await q.ctx.close();   // the run's temporary class, and its entry in the list, is deleted by the workflow
  }
});
