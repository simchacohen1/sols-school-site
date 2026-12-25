import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Class Pointer "Interactive": the teacher opens an HTML activity; every boy sees it live; only the boy the teacher picks can tap
// it, and everyone sees what he tapped. Take back / Stop end it. The activity cannot reach the network, this site's storage or
// the teacher's page. It is kept in My files under its own Interactive filter.
//   FTT_IA_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
//   FTT_STAGING_CREDENTIALS_FILE=<ignored staging/test-credentials.local.json>   (teacher account)
// Boys: on GitHub Actions the run makes them and their temporary class (FTT_IA_BOYS); locally:
//   node scripts/staging-test-boys.mjs create 2 --prefix ia   (and delete --prefix ia after)
const SITE = String(process.env.FTT_IA_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_IA_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_IA_SHOTS || path.join('staging-results', 'interactive-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const BOYS_FILE = path.join('staging-results', 'ia-boys.local.json');
const CI_BOYS = process.env.FTT_IA_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_IA_BOYS, 'utf8')) : null;
// With 2 to 4 boys the run makes a temporary class (FTT_IA_CLASS) holding the fixed fictional boys A1 and A2.
const RUN_CLASS = String(process.env.FTT_IA_CLASS || '');
const fixedBoys = (credentials?.studentAccounts || []).filter((s: any) => s.classId === 'TEST-ALEF' && /^Test Student A[12]$/.test(s.name)).sort((x: any, y: any) => x.name.localeCompare(y.name)).map((s: any) => ({ id: '', name: s.name, passcode: s.passcode }));
const boys: { id: string; name: string; passcode: string }[] = CI_BOYS ? CI_BOYS.boys : RUN_CLASS ? fixedBoys : fs.existsSync(BOYS_FILE) ? JSON.parse(fs.readFileSync(BOYS_FILE, 'utf8')).boys : [];
test.skip(!SITE || !teacher?.uid || boys.length < 2, 'Needs FTT_IA_PREVIEW, the staging credentials file and 2 fictional boys.');
test.setTimeout(600000);
test.use({ actionTimeout: 60000 });

let CLASS = CI_BOYS?.classId || RUN_CLASS || '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use the temporary class only.');
const OWN_CLASS = !CI_BOYS && !RUN_CLASS;
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const contexts: BrowserContext[] = [];
let teacherPage: Page | null = null;
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { if (!OWN_CLASS) return; CLASS = helper('create', '--name', 'interactive', '--teacher', teacher.uid, ...boys.slice(0, 2).flatMap(b => ['--student', b.id])).split(/\s+/).pop()!; });
test.afterAll(async () => {
  // this run's own file goes even when the test failed: a full My files keeps no new activity, and the next run would fail for that
  if (teacherPage) await clearOld(teacherPage, 0, STAMP).catch(e => console.warn('could not clear', STAMP, e));
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS && OWN_CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } }
});

const STAMP = 'IA test ' + Date.now().toString(36);
// A small multiple-choice activity. It also tries to reach the network, this site's storage and the teacher's page, and writes
// down what happened: all three must be blocked.
const ACTIVITY = `<!doctype html><html><head><title>${STAMP}</title><style>
body{font:24px system-ui,sans-serif;margin:30px;background:#fffbea}button{font:700 30px system-ui;margin:10px;padding:18px 34px;border-radius:14px}
#result{font-weight:900;color:#1d4ed8;min-height:40px}#sec{font-size:14px;color:#555}</style></head><body>
<h1>Question: which letter is Beis?</h1>
<button id="a" onclick="pick('Alef')">Alef</button><button id="b" onclick="pick('Beis')">Beis</button><button id="c" onclick="pick('Gimmel')">Gimmel</button>
<p id="posuk" dir="rtl" style="margin:6px 0;line-height:1.5"></p><p id="plain" dir="rtl" style="margin:6px 0;line-height:1.5"></p><p id="word" style="margin:0;font-size:18px">No word yet</p>
<p id="result">No answer yet</p><p id="sec">checking…</p>
<script>
// "Find the word": the same words twice, each word its own box (posuk) and one line of plain text (plain)
const WORDS=Array.from({length:44},(_,i)=>'מלה'+(i+1));
document.getElementById('posuk').innerHTML=WORDS.map((w,i)=>'<span id="w'+(i+1)+'" onclick="found(\\'box '+(i+1)+'\\')">'+w+'</span>').join(' ');
const plain=document.getElementById('plain');plain.textContent=WORDS.join(' ');
plain.onclick=e=>{const c=document.caretRangeFromPoint(e.clientX,e.clientY),t=c.startContainer.data;let s=c.startOffset,x=s;while(s>0&&t[s-1]!==' ')s--;while(x<t.length&&t[x]!==' ')x++;found('text '+t.slice(s,x).replace(/[^0-9]/g,''))};
function found(x){document.getElementById('word').textContent='Found '+x}
let taps=0;function pick(x){taps++;document.getElementById('result').textContent='Picked '+x+' ('+taps+')';if(x==='Beis')alert('Correct!')}
const sec=[];
try{localStorage.setItem('x','1');sec.push('storage OPEN')}catch(e){sec.push('storage blocked')}
try{const t=parent.document.title;sec.push('parent OPEN')}catch(e){sec.push('parent blocked')}
try{document.cookie='a=1';sec.push(document.cookie?'cookie OPEN':'cookie blocked')}catch(e){sec.push('cookie blocked')}
fetch('https://www.gstatic.com/generate_204',{mode:'no-cors'}).then(()=>{sec.push('network OPEN');show()},()=>{sec.push('network blocked');show()});
function show(){document.getElementById('sec').textContent=sec.join(', ')}show();
</script></body></html>`;

// Where on HIS screen a boy must tap to hit an element of the copy he sees (the copy is scaled to fit).
const replayPoint = (p: Page, selector: string) => p.evaluate((sel) => {
  const frame = document.querySelector('#cpIaView iframe') as HTMLIFrameElement | null;
  const doc = frame?.contentDocument; const el = doc?.querySelector(sel) as HTMLElement | null;
  if (!frame || !el) return null;
  const r = frame.getBoundingClientRect(), scale = r.width / (frame.offsetWidth || r.width), e = el.getBoundingClientRect();
  return { x: r.left + (e.left + e.width / 2) * scale, y: r.top + (e.top + e.height / 2) * scale };
}, selector);
const replayText = (p: Page) => p.evaluate(() => (document.querySelector('#cpIaView iframe') as HTMLIFrameElement | null)?.contentDocument?.body?.innerText || '');
const banner = (p: Page) => p.evaluate(() => (document.querySelector('#cpIaView .cpia-banner') as HTMLElement | null)?.textContent || '');
// No two visible controls in the teacher's bar may overlap.
const barOverlaps = (p: Page) => p.evaluate(() => {
  const els = Array.from(document.querySelectorAll('.cpia-bar > *, .cpia-names > button')).filter(e => (e as HTMLElement).offsetWidth > 0);
  const out: string[] = []; const names = document.querySelector('.cpia-names')!.getBoundingClientRect();
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i].getBoundingClientRect(), b = els[j].getBoundingClientRect();
    if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
    // A chip partly scrolled out counts only with its visible part (the row clips the rest).
    const seen = (e: Element, r: DOMRect) => e.parentElement?.classList.contains('cpia-names') ? { left: Math.max(r.left, names.left), right: Math.min(r.right, names.right), top: r.top, bottom: r.bottom } : r;
    const va = seen(els[i], a), vb = seen(els[j], b);
    if (va.right <= va.left || vb.right <= vb.left) continue;
    if (va.left < vb.right - 1 && vb.left < va.right - 1 && va.top < vb.bottom - 1 && vb.top < va.bottom - 1) out.push((els[i].textContent || '') + ' / ' + (els[j].textContent || ''));
  }
  return out;
});
// The staging file bucket allows downloads only from the main staging address (CORS), not from a preview channel. Opening a
// saved file from My files downloads it, so for the preview the test relays those downloads from Node (same as other specs).
async function relayStorageDownloads(page: Page) {
  const origin = new URL(SITE).origin;
  await page.route(/firebasestorage\.googleapis\.com\/v0\/b\/fun-torah-tools-staging[^/]*\/o\/[^?]+\?alt=media/, async route => {
    const req = route.request();
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization', 'access-control-allow-methods': 'GET, OPTIONS', vary: 'Origin' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const res = await route.fetch({ headers: { ...req.headers(), origin: 'https://fun-torah-tools-staging.web.app' } });
    await route.fulfill({ response: res, headers: { ...res.headers(), ...cors } });
  });
}
const clearOld = (t: Page, olderThanMs: number, only = 'IA test ') => t.evaluate(async ({ age, only }) => {
  const fb = (window as any).firebase, uid = fb.auth().currentUser.uid, prefix = (window as any).FTTSavedWorkCore.teacherPrefix(uid), found = await fb.storage().ref(prefix).listAll();
  await Promise.all(found.items.filter((r: any) => r.name.endsWith('.json')).map(async (ref: any) => { const m = await ref.getMetadata().catch(() => null); if (m?.customMetadata?.kind === 'interactive' && String(m.customMetadata.displayName || '').startsWith(only) && Date.now() - Date.parse(m.timeCreated) >= age) await ref.delete().catch(() => undefined); }));
}, { age: olderThanMs, only });
const watchMode = async (p: Page) => { const d = p.locator('#cpiaChoose'); await expect(d).toBeVisible({ timeout: 30000 }); await d.locator('[data-mode="watch"]').click(); await expect(d).toHaveCount(0); };
const pageScrolls = (p: Page) => p.evaluate(() => document.scrollingElement!.scrollHeight > innerHeight + 2);

test('Interactive: boys see it live, only the chosen boy can tap, Take back and Stop end it, kept in My files', async ({ browser }) => {
  const mkCtx = async () => { const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx); return ctx; };
  const newPage = async (ctx: BrowserContext) => { const p = await ctx.newPage(); p.on('dialog', d => d.accept().catch(() => undefined)); return p; };

  const t = await newPage(await mkCtx()); teacherPage = t;
  await relayStorageDownloads(t);
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openWhiteboard"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 180000 }).toBe(true);
  // The class may have Class Pointer closed for the boys: the "open it?" dialog (class-pointer-open-check.js) asks; open it.
  await clearOld(t, 20 * 60000);   // leftovers of runs that stopped half way: a full My files keeps no new activity
  { const open = t.locator('#cpOpenCheckOpen'); if (await open.isVisible({ timeout: 8000 }).catch(() => false)) await open.click(); }

  const signIn = async (p: Page, boy: { name: string; passcode: string }) => {
    await p.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
    const bar = p.locator('#studentBar:not(.hidden)');
    if (!(await bar.isVisible().catch(() => false))) {
      await expect(p.locator('#studentSignInBtn')).toBeVisible({ timeout: 45000 });
      await p.locator('#studentNameInput').fill(boy.name); await p.locator('#classPinInput').fill(boy.passcode); await p.locator('#studentSignInBtn').click();
      const pick = p.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5), exact: true });
      await pick.or(bar).first().waitFor({ timeout: 60000 });
      if (await pick.isVisible()) await pick.click();
    }
    await expect(p.locator('#studentBar')).toBeVisible({ timeout: 45000 });
  };
  const a = await newPage(await mkCtx()), b = await newPage(await mkCtx());
  await signIn(a, boys[0]); await signIn(b, boys[1]);
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 300000 }).toBeGreaterThanOrEqual(2);

  // (Boys connecting can take a few minutes on a busy staging server.)
  // 1. The new Interactive card is on the start screen, and the page still fits without scrolling.
  const card = t.locator('[data-source="openInteractive"]');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Interactive');
  expect(await pageScrolls(t), 'teacher start screen fits at 1366x768').toBe(false);
  // All seven choices on one row, and the start card itself does not need scrolling (its title stays in view).
  const pick = await t.evaluate(() => {
    const card = document.getElementById('cpSourcePicker')!, tops = Array.from(card.querySelectorAll('.cp-source-tile')).map(b => Math.round(b.getBoundingClientRect().top));
    return { tiles: tops.length, rows: new Set(tops).size, overflow: card.scrollHeight - card.clientHeight };
  });
  expect(pick.tiles).toBe(7);
  expect(pick.rows, 'the seven choices fit on one row').toBe(1);
  expect(pick.overflow, 'the start card needs no scrolling').toBeLessThanOrEqual(2);
  await shot(t, 'teacher-start-screen-with-Interactive-card');

  // 2. Open the activity (HTML file).
  const chooser = t.waitForEvent('filechooser');
  await card.click();
  await (await chooser).setFiles({ name: STAMP + '.html', mimeType: 'text/html', buffer: Buffer.from(ACTIVITY) });
  // The teacher now chooses how the boys get it; this test covers "Everyone watches my copy" (as before).
  await watchMode(t);
  await expect(t.locator('#cpInteractive')).toBeVisible({ timeout: 30000 });
  const bar = t.locator('.cpia-bar');
  await expect(bar).toContainText('Interactive · Control: You');
  await expect(bar.getByRole('button', { name: 'Take back' })).toBeDisabled();
  await expect(bar.getByRole('button', { name: 'Stop' })).toBeVisible();
  for (const boy of boys.slice(0, 2)) await expect(bar.locator('.cpia-names button').filter({ hasText: boy.name })).toBeVisible({ timeout: 30000 });
  const frame = t.frameLocator('#cpInteractive iframe');
  await expect(frame.locator('h1')).toContainText('which letter is Beis');
  expect(await t.locator('#cpInteractive iframe').getAttribute('sandbox')).toBe('allow-scripts');
  // The activity cannot reach the network, this site's storage, cookies or the teacher's page.
  await expect(frame.locator('#sec')).toContainText('network blocked', { timeout: 20000 });
  await expect(frame.locator('#sec')).toContainText('storage blocked');
  await expect(frame.locator('#sec')).toContainText('parent blocked');
  await expect(frame.locator('#sec')).not.toContainText('OPEN');
  // Nothing of ours shows inside the activity (no empty boxes left by the recorder).
  expect(await frame.locator('iframe:visible').count(), 'no stray empty frames inside the activity').toBe(0);
  expect(await barOverlaps(t), 'nothing in the bar overlaps').toEqual([]);
  expect(await pageScrolls(t), 'teacher page fits at 1366x768 with Interactive open').toBe(false);
  await expect(t.locator('#cpStopBtn')).toContainText('Stop interactive');
  await shot(t, 'teacher-interactive-open-bar-Control-You-and-boys-names');

  // 3. Every boy sees it live; nobody can tap.
  for (const p of [a, b]) {
    await expect(p.locator('#cpIaView')).toBeVisible({ timeout: 60000 });
    await expect.poll(() => replayText(p), { timeout: 60000 }).toContain('which letter is Beis');
    expect(await banner(p)).toContain('watch your teacher');
  }
  await shot(a, 'boy-A-sees-activity-watching');
  // The teacher taps an answer himself: the boys see it.
  await frame.locator('#a').click();
  await expect(frame.locator('#result')).toHaveText('Picked Alef (1)');
  for (const p of [a, b]) await expect.poll(() => replayText(p), { timeout: 30000 }).toContain('Picked Alef (1)');
  // A boy without a turn taps: nothing reaches the teacher.
  const pointA = await replayPoint(a, '#c');
  await a.mouse.click(pointA!.x, pointA!.y);
  await t.waitForTimeout(2000);
  await expect(frame.locator('#result')).toHaveText('Picked Alef (1)');

  // 4. Give boy A control: big banner for him only; his tap goes in and everyone sees it.
  await bar.locator('.cpia-names button').filter({ hasText: boys[0].name }).click();
  await expect(bar).toContainText('Control: ' + boys[0].name);
  await expect(bar.getByRole('button', { name: 'Take back' })).toBeEnabled();
  await expect.poll(() => banner(a), { timeout: 20000 }).toContain('Your turn — tap your answer');
  expect(await banner(b)).toContain('watch your teacher');
  await shot(a, 'boy-A-Your-turn-banner');
  await shot(b, 'boy-B-still-watching');
  await shot(t, 'teacher-bar-Control-boy-A');
  // 4b. Find the word (Posuk Practice, 23 Dec 2026): his lines wrap differently from the teacher's; the word he taps is the word that counts.
  await a.evaluate(() => { const d = (document.querySelector('#cpIaView iframe') as HTMLIFrameElement).contentDocument!; const s = d.createElement('style'); s.textContent = '#posuk,#plain{font-size:20px!important}'; d.head.append(s); });
  const plainWord = (p: Page, n: number) => p.evaluate(n => {
    const frame = document.querySelector('#cpIaView iframe') as HTMLIFrameElement, doc = frame.contentDocument!, t = doc.querySelector('#plain')!.firstChild as Text, w = 'מלה' + n + ' ', i = t.data.indexOf(w), g = doc.createRange(); g.setStart(t, i); g.setEnd(t, i + w.length - 1);
    const r = frame.getBoundingClientRect(), scale = r.width / (frame.offsetWidth || r.width), e = g.getClientRects()[0]; return { x: r.left + (e.left + e.width / 2) * scale, y: r.top + (e.top + e.height / 2) * scale };
  }, n);
  const rows = (d: Document) => Array.from(d.querySelectorAll('#posuk span')).map(e => Math.round(e.getBoundingClientRect().top));
  const mine = await a.evaluate(f => { const g = new Function('return ' + f)(); return g((document.querySelector('#cpIaView iframe') as HTMLIFrameElement).contentDocument); }, rows.toString()), his = await frame.locator('body').evaluate((b, f) => new Function('return ' + f)()(b.ownerDocument), rows.toString());
  const breaks = (l: number[]) => l.flatMap((y, i) => (i && y !== l[i - 1] ? [i] : [])).join();
  expect(breaks(mine as number[]), 'the lines really wrap differently').not.toBe(breaks(his as number[]));
  for (const k of [14, 27, 41]) {
    const box = await replayPoint(a, '#w' + k); await a.waitForTimeout(400); await a.mouse.click(box!.x, box!.y); await expect(frame.locator('#word')).toHaveText('Found box ' + k, { timeout: 20000 });
    const text = await plainWord(a, k); await a.waitForTimeout(400); await a.mouse.click(text.x, text.y); await expect(frame.locator('#word')).toHaveText('Found text ' + k, { timeout: 20000 });
  }
  // (smaller letters: other line breaks, and every word still on his screen)
  await shot(a, 'boy-A-tapped-word-41-his-lines-wrap-differently'); await shot(t, 'teacher-has-the-same-word-41');
  await a.waitForTimeout(600);   // a second tap within 0.15 s is taken for a double tap and left out (interactive-view.js tap())
  const beis = await replayPoint(a, '#b');
  await a.mouse.click(beis!.x, beis!.y);
  await expect(frame.locator('#result')).toHaveText('Picked Beis (2)', { timeout: 20000 });
  for (const p of [a, b]) await expect.poll(() => replayText(p), { timeout: 30000 }).toContain('Picked Beis (2)');
  // alert() in the activity shows as a note inside it, and the lesson does not freeze.
  await expect(frame.getByText('Correct!')).toBeVisible({ timeout: 5000 });
  await shot(t, 'teacher-sees-boy-A-tapped-Beis');
  await shot(b, 'boy-B-sees-boy-A-answer-live');

  // 5. Boy B forges a tap while A has control: refused.
  await b.evaluate(() => { const v = (window as any).ClassPointerInteractiveView; (window as any).ClassPointerBridge.sendTeacher({ type: 'ia-tap', id: v.id(), x: 0.5, y: 0.3 }); });
  await t.waitForTimeout(2000);
  await expect(frame.locator('#result')).toHaveText('Picked Beis (2)');

  // 6. Take back: A's turn ends at once; his taps (even forged) do nothing.
  await bar.getByRole('button', { name: 'Take back' }).click();
  await expect(bar).toContainText('Control: You');
  await expect.poll(() => banner(a), { timeout: 20000 }).toContain('watch your teacher');
  const gimmel = await replayPoint(a, '#c');
  await a.mouse.click(gimmel!.x, gimmel!.y);
  await a.evaluate(({ x, y }) => { const v = (window as any).ClassPointerInteractiveView; (window as any).ClassPointerBridge.sendTeacher({ type: 'ia-tap', id: v.id(), x, y }); }, { x: 0.5, y: 0.3 });
  await t.waitForTimeout(2000);
  await expect(frame.locator('#result')).toHaveText('Picked Beis (2)');
  await shot(a, 'boy-A-after-Take-back-watching-again');

  // 7. Give boy B a turn, then Stop: everyone's copy closes.
  await bar.locator('.cpia-names button').filter({ hasText: boys[1].name }).click();
  await expect.poll(() => banner(b), { timeout: 20000 }).toContain('Your turn');
  expect(await banner(a)).toContain('watch your teacher');
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(t.locator('#cpInteractive')).toBeHidden();
  for (const p of [a, b]) await expect(p.locator('#cpIaView')).toHaveCount(0, { timeout: 20000 });
  await expect(t.locator('#cpSourcePicker')).toBeVisible();
  await shot(b, 'boy-B-after-Stop-back-to-his-page');

  // 8. My files: the activity was kept, under its own Interactive filter, and opens from there.
  await t.evaluate(() => (window as any).FTTTeacherFiles.open());
  const dlg = t.locator('.tf-dialog[open]');
  await expect(dlg).toBeVisible({ timeout: 30000 });
  await dlg.locator('.tf-nav-item', { hasText: 'Interactive' }).click();
  const fileCard = dlg.locator('.tf-card', { hasText: STAMP });
  await expect(fileCard).toBeVisible({ timeout: 30000 });
  await shot(t, 'my-files-Interactive-filter');
  // My files opens a file by clicking its card (PR 1320 removed the Open buttons).
  await fileCard.locator('.tf-name').click();
  await watchMode(t);
  await expect(t.locator('#cpInteractive')).toBeVisible({ timeout: 30000 });
  await expect(t.frameLocator('#cpInteractive iframe').locator('h1')).toContainText('which letter is Beis');
  await expect(a.locator('#cpIaView')).toBeVisible({ timeout: 60000 });
  await shot(t, 'reopened-from-My-files');
  await t.locator('.cpia-stop').click(); // while an activity is open its own Stop replaces the red one
  await expect(t.locator('#cpInteractive')).toBeHidden();
  await expect(a.locator('#cpIaView')).toHaveCount(0, { timeout: 20000 });

  // Clean up: remove the test activities from the teacher's My files.
  await clearOld(t, 0, STAMP);
});
