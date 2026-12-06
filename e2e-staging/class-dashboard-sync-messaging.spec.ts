import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Class Dashboard on a staging preview of the branch:
//   1. it follows the shared class (the class tag at the top), and a switch on the dashboard moves the tag;
//   2. "Message selected parents" over WhatsApp click-to-chat (tick boxes, one message, first name filled in,
//      father/mother/both, step through the chats, recent messages, mic) and the privacy of the numbers.
// ONLY made-up boys and made-up 555-01xx numbers are used. They are written to the staging owner-only record
// studentRewards/privateClassDashboard for the run and the record is put back (or removed) afterwards.
//   FTT_CD_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<the ignored staging/test-credentials.local.json>
const SITE = String(process.env.FTT_CD_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_CD_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_CD_SHOTS || path.join('staging-results', 'class-dashboard-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const owner = credentials?.adultAccounts.find(a => a.role === 'owner');
const student = credentials?.studentAccounts.find(s => s.classId === 'TEST-BEIS');
test.skip(!SITE || !owner || !student, 'Needs FTT_CD_PREVIEW and the fictional staging credentials file.');
test.describe.configure({ mode: 'serial' });
test.setTimeout(240000);

const REC = 'studentRewards/privateClassDashboard';
const boy = (id: string, first: string, last: string, cls: string, father: string, fatherPhone: string, mother: string, motherPhone: string) => ({
  id, first, last, city: 'New York', region: 'NY', country: 'USA', flag: '🇺🇸', tz: 'America/New_York', lat: 40.7, lon: -74, cls, age: 9,
  hebBday: '1 Tishrei 5787', street: '', father, mother, fatherPhone, motherPhone
});
const FAKE = {
  students: [
    boy('t1', 'Testy', 'Alpha', 'B3 ET', 'Dad Alpha', '+1 555 010 0101', 'Mom Alpha', '+1 555 010 0102'),
    boy('t2', 'Sample', 'Bravo', 'B3 ET', 'Dad Bravo', '', 'Mom Bravo', '+1 555 010 0103'),
    boy('t3', 'Madeup', 'Charlie', 'B3 ET', '', '', '', ''),
    boy('t4', 'Pretend', 'Delta', 'B3 WT', 'Dad Delta', '+1 555 010 0104', 'Mom Delta', '+1 555 010 0105')
  ],
  groupInfo: { 'B3 ET': { waLink: 'https://chat.whatsapp.com/fake' }, 'B3 WT': { waLink: 'https://chat.whatsapp.com/fake' } },
  schoolEmail: 'school@example.invalid', groupBccEmails: {}
};
const MSG = "didn't finish Chumash page 12 in class today.";

let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
let ctx: BrowserContext, backup: any = null, recordTouched = false;
const db = (page: Page, op: 'get' | 'set' | 'remove', value?: unknown) => page.evaluate(async ({ op, value, REC }) => {
  const ref = (window as any).firebase.database().ref(REC);
  try {
    if (op === 'get') return { ok: true, value: (await ref.once('value')).val() };
    if (op === 'set') await ref.set(value); else await ref.remove();
    return { ok: true };
  } catch (e: any) { return { ok: false, code: String(e?.code || e?.message || e) }; }
}, { op, value, REC });

test.beforeAll(async ({ browser }) => {
  ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await page.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: owner!.email, password: owner!.password });
  const got = await db(page, 'get');
  expect(got.ok, 'the staging owner can read the private record').toBe(true);
  backup = (got as any).value;
  recordTouched = true;
  expect((await db(page, 'set', { ...FAKE, savedAt: Date.now() })).ok).toBe(true);
  await page.close();
});
test.afterAll(async () => {
  if (ctx && recordTouched) {
    const page = await ctx.newPage();
    try {
      await page.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 30000 });
      await db(page, backup ? 'set' : 'remove', backup);
    } catch { console.error('Could not put the staging private record back; remove ' + REC + ' on staging by hand.'); }
  }
  await ctx?.close().catch(() => undefined);
});

async function openDashboard(sharedClass?: string) {
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  // Record every chat the dashboard tries to open instead of really opening WhatsApp.
  await page.addInitScript(() => {
    (window as any).__opened = [];
    window.open = ((url: string) => { (window as any).__opened.push(String(url)); return null; }) as any;
  });
  if (sharedClass) {
    // Choose the class the way a teacher does (the class gate), and let the page settle before leaving it.
    await page.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window as any).B3ClassGate && !!(window as any).firebase?.auth?.().currentUser, null, { timeout: 45000 });
    await page.evaluate(id => (window as any).B3ClassGate.setSite(id), sharedClass);
    await page.waitForTimeout(1500);
    await page.goto(SITE + '/teacher-home.html?class=' + sharedClass, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
  }
  await page.goto(SITE + '/class-dashboard/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#privateGate')).toBeHidden({ timeout: 60000 });
  return page;
}
const activeTab = (p: Page) => p.locator('.tab-btn.active');
const classTag = (p: Page) => p.locator('#fttTeacherClassBtn .ftt-class-name');

test('1a. the dashboard opens on the shared class, not on a fixed tab', async () => {
  for (const [id, tab] of [['et', 'B3 ET'], ['wt', 'B3 WT']] as const) {
    const page = await openDashboard(id);
    await expect(activeTab(page)).toContainText(tab);
    await expect(page.locator('.grid.active .card:visible').first()).toBeVisible();
    await expect(classTag(page)).toHaveText(tab, { timeout: 30000 });
    if (id === 'et') await shot(page, 'dashboard-opens-on-shared-class-ET-tag-matches');
    await page.close();
  }
});

test('1b. a switch in the class tag (here or in another tab) moves the dashboard, and a tab click moves the tag', async () => {
  const page = await openDashboard('wt');
  await expect(activeTab(page)).toContainText('B3 WT');
  await expect(classTag(page)).toHaveText('B3 WT', { timeout: 30000 });
  // The class tag switched to ET -> the dashboard follows.
  await classTag(page).click();
  await page.locator('#fttTeacherClassMenu button', { hasText: 'B3 ET' }).click();
  await expect(activeTab(page)).toContainText('B3 ET');
  await shot(page, 'tag-switched-to-ET-dashboard-followed');
  // Another tab of the same browser switches to WT -> this dashboard follows without a reload.
  const other = await ctx.newPage();
  await other.goto(SITE + '/teacher-home.html', { waitUntil: 'domcontentloaded' });
  await other.waitForFunction(() => !!(window as any).B3ClassGate, null, { timeout: 30000 });
  await other.evaluate(() => (window as any).B3ClassGate.setSite('wt'));
  await expect(activeTab(page)).toContainText('B3 WT', { timeout: 15000 });
  await expect(classTag(page)).toHaveText('B3 WT', { timeout: 15000 });
  await other.close();
  // Clicking the tab on the dashboard updates the tag.
  await page.locator('.tab-btn', { hasText: 'B3 ET' }).click();
  await expect(classTag(page)).toHaveText('B3 ET', { timeout: 15000 });
  expect(await page.evaluate(() => localStorage.getItem('b3TeacherClass:*'))).toBe('et');
  await shot(page, 'dashboard-tab-clicked-tag-followed');
  await page.close();
});

test('2a. tick boxes, Select all and Clear', async () => {
  const page = await openDashboard('et');
  const boxes = page.locator('.grid.active .pick-box');
  await expect(boxes).toHaveCount(3);
  await expect(page.locator('#msgOpen')).toBeDisabled();
  await boxes.first().check();
  await expect(page.locator('#pickCount')).toHaveText('1 selected');
  await page.locator('#pickAll').click();
  await expect(page.locator('#pickCount')).toHaveText('3 selected');
  await expect(page.locator('.grid.active .card.picked')).toHaveCount(3);
  await shot(page, 'select-all-three-ET-boys');
  await page.locator('#pickClear').click();
  await expect(page.locator('#pickCount')).toHaveText('No one selected');
  await expect(page.locator('#msgOpen')).toBeDisabled();
  // Select all only takes the boys the search is showing.
  await page.locator('#searchBox').fill('Testy');
  await page.locator('#pickAll').click();
  await expect(page.locator('#pickCount')).toHaveText('1 selected');
  // Switching class clears the selection, so nobody unseen is messaged.
  await page.locator('#searchBox').fill('');
  await page.locator('.tab-btn', { hasText: 'B3 WT' }).click();
  await expect(page.locator('#pickCount')).toHaveText('No one selected');
  await page.close();
});

test('2b. one message, first name filled in, father/mother/both, step through the chats, recents, mic', async () => {
  const page = await openDashboard('et');
  // A made-up microphone, so the mic button can be tested without a real one.
  // The page reads SpeechRecognition once at load, so reload it with the made-up one in place.
  await page.addInitScript(() => {
    class FakeRec { onresult: any; onend: any; onerror: any; continuous = false; interimResults = false; lang = '';
      start() { setTimeout(() => this.onresult && this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: ' and please bring it tomorrow' }], { isFinal: true })] }), 50); }
      stop() { this.onend && this.onend(); } }
    (window as any).webkitSpeechRecognition = FakeRec; (window as any).SpeechRecognition = FakeRec;
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#privateGate')).toBeHidden({ timeout: 60000 });
  await page.locator('.tab-btn', { hasText: 'B3 ET' }).click();
  await expect(page.locator('#msgRecent')).toBeHidden();   // nothing remembered yet: no empty "Recent messages" heading
  await page.locator('#pickAll').click();
  await page.locator('#msgOpen').click();
  await expect(page.locator('#msgOverlay')).toBeVisible();
  await page.locator('#msgText').fill(MSG);
  // Both: Testy father+mother, Sample mother (father has no number), Madeup nobody (skipped).
  const preview = page.locator('#msgPreview li');
  await expect(preview).toHaveCount(3);
  await expect(preview.nth(0)).toContainText("Testy didn't finish Chumash page 12 in class today.");
  await expect(preview.nth(2)).toContainText("Sample didn't finish");
  await expect(page.locator('#msgSkipNote')).toContainText("Sample's father");
  await expect(page.locator('#msgSkipNote')).toContainText("Madeup's mother");
  await shot(page, 'message-box-preview-both-with-skipped-note');
  await page.locator('input[name="msgWho"][value="father"]').check();
  await expect(preview).toHaveCount(1);
  await page.locator('input[name="msgWho"][value="mother"]').check();
  await expect(preview).toHaveCount(2);
  await page.locator('input[name="msgWho"][value="both"]').check();
  // Mic: the spoken words land in the box.
  await page.locator('#msgMic').click();
  await expect(page.locator('#msgText')).toHaveValue(MSG + ' and please bring it tomorrow');
  await page.locator('#msgMic').click();
  await page.locator('#msgText').fill(MSG);
  // {name} placement.
  await page.locator('#msgText').fill('Hello, {name} was great today. Thanks, {name}!');
  await expect(preview.nth(0)).toContainText('Hello, Testy was great today. Thanks, Testy!');
  await page.locator('#msgText').fill(MSG);
  // Step through.
  await page.locator('#msgStart').click();
  await expect(page.locator('#msgStepInfo')).toContainText('Chat 1 of 3');
  await expect(page.locator('#msgNext')).toBeDisabled();
  await page.locator('#msgOpenChat').click();
  await shot(page, 'open-chat-1-of-3-then-Next');
  const opened = () => page.evaluate(() => (window as any).__opened as string[]);
  expect((await opened())[0]).toBe('https://wa.me/15550100101?text=' + encodeURIComponent("Testy didn't finish Chumash page 12 in class today."));
  await expect(page.locator('#msgOpenChat')).toBeDisabled();
  await page.locator('#msgNext').click();
  await expect(page.locator('#msgStepInfo')).toContainText('Chat 2 of 3');
  await page.locator('#msgOpenChat').click();
  await page.locator('#msgNext').click();
  await page.locator('#msgOpenChat').click();
  const urls = await opened();
  expect(urls.map(u => u.match(/wa\.me\/(\d+)/)![1])).toEqual(['15550100101', '15550100102', '15550100103']);
  await page.locator('#msgNext').click();
  await expect(page.locator('#msgStepInfo')).toContainText('All done: 3 chats opened');
  await shot(page, 'all-done-3-chats-opened');
  await page.locator('#msgDone').click();
  await expect(page.locator('#msgOverlay')).toBeHidden();
  // Recent messages come back, newest first, and reuse works.
  await page.locator('#msgOpen').click();
  await expect(page.locator('#msgRecentList button').first()).toHaveText(MSG);
  await page.locator('#msgText').fill('A second message about {name}.');
  await page.locator('#msgStart').click();
  await page.locator('#msgDone').click();
  await page.locator('#msgOpen').click();
  await expect(page.locator('#msgRecentList button').first()).toHaveText('A second message about {name}.');
  await page.locator('#msgRecentList button', { hasText: "didn't finish" }).click();
  await expect(page.locator('#msgText')).toHaveValue(MSG);
  await shot(page, 'recent-messages-reuse');
  // Only wording is remembered, never a number or a name list.
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(stored).not.toMatch(/555|0100/);
  await page.close();
});

test('2c. layout: nothing overlaps at a laptop, small laptop and Chromebook size', async () => {
  const page = await openDashboard('et');
  for (const size of [{ width: 1366, height: 768 }, { width: 1024, height: 700 }, { width: 1366, height: 600 }]) {
    await page.setViewportSize(size);
    await page.locator('#pickAll').click();
    const bad = await page.evaluate(() => {
      const els = ['#msgBar', '#tabs', '#groupActions', '.search-wrap'].map(s => document.querySelector(s) as HTMLElement).filter(Boolean);
      const r = els.map(e => e.getBoundingClientRect());
      const hit: string[] = [];
      for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
        const a = r[i], b = r[j];
        if (a.width && b.width && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) hit.push(els[i].id || els[i].className + ' x ' + (els[j].id || els[j].className));
      }
      return hit;
    });
    expect(bad, `controls overlap at ${size.width}x${size.height}`).toEqual([]);
    await page.locator('#msgOpen').click();
    const dialogFits = await page.evaluate(() => { const d = document.querySelector('.msg-dialog') as HTMLElement, r = d.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; });
    expect(dialogFits, `message box fits at ${size.width}x${size.height}`).toBe(true);
    if (size.width === 1024) await shot(page, 'message-box-small-laptop');
    await page.locator('#msgCancel').click();
    await page.locator('#pickClear').click();
  }
  await shot(page, 'dashboard-with-message-bar');
  await page.close();
});

test('3. privacy: a student cannot read the private record; no numbers are on the public page', async ({ browser }) => {
  const sctx = await browser.newContext();
  const page = await sctx.newPage();
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(student!.name);
  await page.locator('#classPinInput').fill(student!.passcode);
  await page.locator('#studentSignInBtn').click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  const res = await db(page, 'get');
  expect(res.ok, 'the student must be refused').toBe(false);
  expect(String((res as any).code)).toMatch(/permission/i);
  // The dashboard page for a student shows the sign-in gate, never a number.
  await page.goto(SITE + '/class-dashboard/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/555[\s-]?010|0100|Mom Alpha|Dad Alpha/);
  await expect(page.locator('#privateGate')).toBeVisible();
  const source = await (await page.request.get(SITE + '/class-dashboard/index.html')).text() + await (await page.request.get(SITE + '/class-dashboard/parent-messages.js')).text();
  expect(source).not.toMatch(/\+\d[\d\s().-]{8,}\d/);
  await sctx.close();
});
