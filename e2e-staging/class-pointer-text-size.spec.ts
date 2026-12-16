import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadCredentials } from './staging-common';

// Owner, 15 Dec 2026: words typed with the Text tool of the left DRAW toolbar were far too big, most of all on a workbook or an
// Interactive. Now: Medium (the start) is the size of the worksheet's own words (16 pixels); Small / Medium / Large under the
// colors; the choice is remembered; the words grow and shrink with the page. Checked over an Interactive workbook (its own zoom
// buttons and scrolling), a PDF (the lesson's zoom), a whiteboard and a shared screen.
// Runs in the session's OWN temporary class.  FTT_TEXTSIZE_PREVIEW=https://fun-torah-tools-staging--<channel>.web.app
const SITE = String(process.env.FTT_TEXTSIZE_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TEXTSIZE_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_TEXTSIZE_SHOTS || path.join('staging-results', 'text-size-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const credentials = loadCredentials();
const teacher = credentials?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
test.skip(!SITE || !teacher?.uid, 'Needs FTT_TEXTSIZE_PREVIEW and the fictional staging credentials file.');
test.setTimeout(360000);

const CI_CLASS = String(process.env.FTT_TEXTSIZE_CLASS || '');
let CLASS = CI_CLASS;
const contexts: BrowserContext[] = [];
const helper = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8' }).trim();
test.beforeAll(() => { if (!CI_CLASS) CLASS = helper('create', '--name', 'text-size', '--student', 'test_student_alef', '--teacher', teacher.uid).split(/\s+/).pop()!; });
test.afterEach(async () => { for (const c of contexts.splice(0)) await c.close().catch(() => undefined); });
test.afterAll(() => { if (CLASS && !CI_CLASS) { try { helper('delete', CLASS); } catch { console.error('Could not delete the temporary class ' + CLASS); } } });
let n = 0;
const shot = async (page: Page, name: string) => { n += 1; await page.screenshot({ path: path.join(SHOTS, String(n).padStart(2, '0') + '-' + name + '.png') }); };
const STAMP = 'Text size test ' + Date.now();

function workbookPdf(pages = 4): Buffer {
  const objs: string[] = [];
  const kids: number[] = [];
  objs[1] = '<</Type/Catalog/Pages 2 0 R>>';
  objs[3] = '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold>>';
  let next = 4;
  for (let i = 1; i <= pages; i++) {
    const stream = `0.15 0.35 0.85 RG 14 w 7 7 598 778 re S BT /F1 40 Tf 170 720 Td (TOP of page ${i}) Tj ET BT /F1 12 Tf 60 600 Td (1. Ordinary worksheet words, twelve points high, like most workbooks.) Tj ET BT /F1 40 Tf 130 40 Td (BOTTOM of page ${i}) Tj ET`;
    const content = next++, page = next++;
    objs[content] = `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`;
    objs[page] = `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents ${content} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`;
    kids.push(page);
  }
  objs[2] = `<</Type/Pages/Kids[${kids.map(k => k + ' 0 R').join(' ')}]/Count ${pages}>>`;
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let i = 1; i < objs.length; i++) { offsets[i] = Buffer.byteLength(out); out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + offsets.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer<</Size ${objs.length}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}


// A stand-in workbook with ordinary 16 pixel words; its own buttons zoom the page (words and all) inside its frame.
const WORKBOOK = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;font:16px Arial,sans-serif}body{display:flex;flex-direction:column}
#tb{display:flex;gap:8px;padding:6px 12px;background:#e2e8f0}#area{flex:1;min-height:0;overflow:auto;background:#64748b}
#page{background:#fff;width:700px;height:900px;margin:8px auto;position:relative;transform-origin:0 0}
#page p{position:absolute;left:30px;margin:0;font-size:1em}
</style></head><body><div id="tb"><button id="out">-</button><button id="in">+</button><button id="fit">Fit page</button></div>
<div id="area"><div id="page"><p style="top:2em">1. Write the missing word on the line. ____________</p><p style="top:8em">2. The worksheet's own words are 16 pixels high.</p></div></div>
<script>var z=1,p=document.getElementById('page');function draw(){p.style.width=700*z+'px';p.style.height=900*z+'px';p.style.fontSize=16*z+'px'}
document.getElementById('in').onclick=function(){z*=1.5;draw()};document.getElementById('out').onclick=function(){z/=1.5;draw()};document.getElementById('fit').onclick=function(){z=1;draw();document.getElementById('area').scrollTop=0}</script></body></html>`;

async function openTeacher(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(ctx);
  const t = await ctx.newPage();
  // A shared screen asks for its words in a browser box.
  t.on('dialog', d => (d.type() === 'prompt' ? d.accept('answer here') : d.accept()).catch(() => undefined));
  // A pretend screen to share: a still worksheet, 1366 wide.
  await t.addInitScript(() => {
    if (!navigator.mediaDevices) return;
    navigator.mediaDevices.getDisplayMedia = async () => {
      const c = document.createElement('canvas'); c.width = 1366; c.height = 768; const g = c.getContext('2d')!;
      const paint = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, 1366, 768); g.fillStyle = '#111'; g.font = '16px Arial'; g.fillText('1. Ordinary worksheet words, 16 pixels high.', 200, 200); };
      paint(); setInterval(paint, 200); return c.captureStream(5);
    };
  });
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  await openClassroom(t);
  return t;
}
async function openClassroom(t: Page) {
  await t.goto(`${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect(t.locator('[data-source="openInteractive"]')).toBeVisible({ timeout: 60000 });
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.started?.()), { timeout: 90000 }).toBe(true);
}
const sizeBtn = (t: Page, px: number) => t.locator(`#fttAnnotate .fa-sizes.fa-words .fa-size[data-px="${px}"]`);
async function textTool(t: Page) {
  await t.evaluate(() => { const a = (window as any).FTTAnnotate; if (a.state().mode !== 'open') a.open(); });
  await t.locator('#fttAnnotate .fa-tool[data-tool="text"]').click();
  for (const px of [12, 16, 24]) await expect(sizeBtn(t, px)).toBeVisible();
  // The whole toolbar is on the screen, and none of its buttons sits on another.
  const bad = await t.evaluate(() => {
    const list = Array.from(document.querySelectorAll('#fttAnnotate .fa-bar button, #fttAnnotate .fa-bar label')).filter(e => (e as HTMLElement).offsetWidth > 0).map(e => ({ name: e.getAttribute('aria-label') || '', r: e.getBoundingClientRect() }));
    const out = list.filter(i => i.r.left < 0 || i.r.top < 0 || i.r.right > innerWidth || i.r.bottom > innerHeight).map(i => i.name + ' is off the screen');
    list.forEach((a, i) => list.slice(i + 1).forEach(b => { if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 1) out.push(a.name + ' over ' + b.name); }));
    return out;
  });
  expect(bad).toEqual([]);
}
// The typed (red) words on the toolbar's drawing layer: their box in window pixels.
const inkBox = (t: Page) => t.evaluate(() => {
  const c = document.querySelector('#fttAnnotate .fa-ink') as HTMLCanvasElement, k = c.width / innerWidth, d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  let x1 = 1e9, y1 = 1e9, x2 = -1, y2 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const i = (y * c.width + x) * 4; if (d[i + 3] > 120 && d[i] > 150 && d[i + 1] < 90 && d[i + 2] < 90) { if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; } }
  return x2 < 0 ? null : { x: x1 / k, y: y1 / k, w: (x2 - x1 + 1) / k, h: (y2 - y1 + 1) / k };
});

test('Interactive workbook: words start at 16 pixels, Small / Medium / Large is remembered, and the words follow the workbook\'s own zoom', async ({ browser }) => {
  const t = await openTeacher(browser);
  const open = async () => {
    const chooser = t.waitForEvent('filechooser');
    await t.locator('[data-source="openInteractive"]').click();
    await (await chooser).setFiles({ name: STAMP + '.html', mimeType: 'text/html', buffer: Buffer.from(WORKBOOK) });
    const d = t.locator('#cpiaChoose'); await expect(d).toBeVisible({ timeout: 30000 }); await d.locator('[data-mode="watch"]').click();
    await expect(t.frameLocator('#cpInteractive iframe').locator('#page')).toBeVisible({ timeout: 30000 });
    await t.waitForTimeout(1200);
  };
  const inside = t.frameLocator('#cpInteractive iframe');
  try {
    await open();
    await textTool(t);
    await expect(sizeBtn(t, 16), 'Medium is the start').toHaveAttribute('aria-pressed', 'true');
    // The toolbar makes room for itself: wait until the page has stopped moving.
    const spot = async () => (await inside.locator('#page p').first().boundingBox())!;
    let line = await spot();
    await expect.poll(async () => { const was = line; await t.waitForTimeout(400); line = await spot(); return Math.abs(line.x - was.x) + Math.abs(line.y - was.y); }, { timeout: 15000 }).toBeLessThan(.5);
    await t.mouse.click(line.x + 20, line.y + 40);
    const editor = t.locator('#fttAnnotate .fa-editor');
    await expect(editor).toBeVisible();
    // The workbook is shown enlarged (it fills the width), and the words with it: every size below is times this.
    const big = (await inside.locator('#page').boundingBox())!.width / 700;
    expect(big, 'the 700 pixel page fills the width').toBeGreaterThan(1.3);
    const typing = () => editor.evaluate(e => parseFloat(getComputedStyle(e).fontSize));
    expect(Math.abs(await typing() - 16 * big), 'while typing: as big as the worksheet\'s own words').toBeLessThan(.5);
    await t.keyboard.type('Typed answer Hg');
    await shot(t, 'interactive-typing-medium');
    await t.keyboard.press('Enter');
    await expect.poll(() => inkBox(t)).not.toBeNull();
    await t.waitForTimeout(400);
    // Where the words are on the workbook's page, as a fraction of the page.
    const onPage = async () => { const ink = (await inkBox(t))!, page = (await inside.locator('#page').boundingBox())!; return { w: ink.w, part: ink.w / page.width, page: page.width, h: ink.h, y: ink.y, fx: (ink.x - page.x) / page.width, fy: (ink.y - page.y) / page.height }; };
    const before = await onPage();
    expect(before.h, '16 pixel letters, top of H to the tail of y/g').toBeGreaterThan(10 * big); expect(before.h).toBeLessThan(20 * big);
    await shot(t, 'interactive-medium-next-to-the-worksheet-words');

    // The workbook's own + button: the words grow with the page and stay on their spot. Picking the pointer can also move the
    // activity itself; the words catch up with that within a moment (a 200 ms look), so they get 2 seconds to settle.
    // Several rounds: words that really drift off their spot never settle, and fail here.
    const settled = async (grown: number, what: string) => {
      const from = Date.now(); let first = '', now = await onPage();
      const off = () => Math.max(Math.abs(now.fx - before.fx), Math.abs(now.fy - before.fy));
      await expect.poll(async () => { now = await onPage(); const ok = Math.abs(now.w / before.w - grown) < .1; if (ok && !first) first = off().toFixed(4); return ok && off() < .01; }, { message: what + ': on the same spot of the page', timeout: 2000, intervals: [50] }).toBe(true);
      console.log(`${what}: off by ${first} when first grown, settled after ${Date.now() - from} ms`);
      await t.waitForTimeout(400); now = await onPage();
      expect(off(), what + ': and they stay there').toBeLessThan(.01);
      return now;
    };
    for (let round = 1; round <= 4; round++) {
      await t.locator('#fttAnnotate .fa-tool[data-tool="pointer"]').click();
      await inside.locator('#in').click(); await settled(1.5, 'round ' + round + ' zoomed in');
      await inside.locator('#fit').click(); await settled(1, 'round ' + round + ' back to the whole page');
      await textTool(t);
    }
    await t.locator('#fttAnnotate .fa-tool[data-tool="pointer"]').click();
    await inside.locator('#in').click();
    const zoomed = await settled(1.5, 'zoomed in');
    await shot(t, 'interactive-zoomed-in-words-grew');
    // Scrolled: the words move with the page.
    await inside.locator('#area').evaluate(e => { e.scrollTop = 40; });
    await expect.poll(async () => Math.round(zoomed.y - ((await inkBox(t))?.y ?? 0)), { timeout: 8000 }).toBeGreaterThan(36 * big);
    await inside.locator('#fit').click();
    // The Text tool's colors and sizes make the toolbar wider, so with the pointer the workbook has a little more room and is shown a
    // little bigger, words and all: the words keep their share of the page, within 3 pixels.
    await expect.poll(async () => { const now = await onPage(); return Math.abs(now.part - before.part) * now.page; }, { timeout: 8000 }).toBeLessThan(3);

    // Large, then Small; a reload remembers Small.
    await textTool(t); await sizeBtn(t, 24).click();
    await t.waitForTimeout(800); await settled(1, 'before the Large words'); line = await spot();
    // Well clear of the first words: they are enlarged too, and a click within 13 pixels of them opens them again.
    await t.mouse.click(line.x + 20, line.y + 40 + 50 * big); await expect(editor).toBeVisible();
    expect(await editor.inputValue(), 'a new box, not the first words again').toBe('');
    expect(Math.abs(await typing() - 24 * big)).toBeLessThan(.5);
    // Straight from typing to S, with no Enter: the words are finished and the tap still counts.
    await t.keyboard.type('Large');
    await sizeBtn(t, 12).click(); await expect(sizeBtn(t, 12)).toHaveAttribute('aria-pressed', 'true');
    await t.mouse.click(line.x + 20, line.y + 40 + 105 * big); /* below the Large words, which are enlarged too */ await expect(editor).toBeVisible();
    expect(Math.abs(await typing() - 12 * big)).toBeLessThan(.5);
    await t.keyboard.type('Small'); await t.keyboard.press('Enter');
    await t.waitForTimeout(300); await shot(t, 'interactive-medium-large-small');
    await openClassroom(t); await open(); await textTool(t);
    await expect(sizeBtn(t, 12), 'Small is remembered after a reload').toHaveAttribute('aria-pressed', 'true');
    await shot(t, 'remembered-after-reload');
  } finally {
    await t.evaluate(async (stamp) => {
      (window as any).ClassPointerInteractive?.stop?.(true);
      const fb = (window as any).firebase, prefix = (window as any).FTTSavedWorkCore.teacherPrefix(fb.auth().currentUser.uid), found = await fb.storage().ref(prefix).listAll();
      for (const ref of found.items) { if (!ref.name.endsWith('.json')) continue; const m = await ref.getMetadata(); if (m.customMetadata?.kind === 'interactive' && String(m.customMetadata?.displayName || '').startsWith(stamp)) await ref.delete(); }
    }, STAMP).catch(() => undefined);
  }
});

// Words on the lesson itself: letter height as a fraction of the page's width.
const lessonWords = (t: Page) => t.evaluate(() => { const e = document.querySelector('#pdfInk text[data-text-mark]') as SVGTextElement | null; return e ? { px: Number(e.getAttribute('font-size')), page: document.getElementById('pdfContent')!.getBoundingClientRect().width } : null; });
async function typeOnLesson(t: Page, words: string) {
  const box = (await t.locator('#pdfContent').boundingBox())!, view = (await t.locator('#pdfView').boundingBox())!;
  const x = box.x + box.width * .5, y = Math.max(box.y, view.y) + Math.min(box.height, view.height) * .45;
  await t.keyboard.press('Escape'); await t.mouse.click(x, y);
  await expect(t.locator('#pdfTextEditInput')).toBeVisible();
  await t.keyboard.type(words); await t.keyboard.press('Control+Enter');
  await expect.poll(() => lessonWords(t)).not.toBeNull();
  return (await lessonWords(t))!;
}

test('PDF workbook: words are as big as the worksheet\'s own 12 point words and grow with the zoom', async ({ browser }) => {
  const t = await openTeacher(browser);
  await t.locator('#pdfFile').setInputFiles({ name: 'text-size.pdf', mimeType: 'application/pdf', buffer: workbookPdf(1) });
  await expect(t.locator('#pdfContent .pdf-page canvas').first()).toBeVisible({ timeout: 60000 });
  await t.waitForTimeout(1200);
  await textTool(t); await expect(sizeBtn(t, 16)).toHaveAttribute('aria-pressed', 'true');
  const a = await typeOnLesson(t, 'Typed on the PDF');
  expect(Math.abs(a.px / a.page * 612 - 12), 'letters are 12 points of the page').toBeLessThan(.4);
  await shot(t, 'pdf-medium-whole-page');
  await t.locator('[data-action="zoom-fit-width"]').click(); await t.waitForTimeout(800);
  const b = (await lessonWords(t))!;
  expect(b.page).toBeGreaterThan(a.page * 1.2);
  expect(Math.abs(b.px / b.page - a.px / a.page), 'the words grew with the page').toBeLessThan(.0005);
  await shot(t, 'pdf-medium-fit-width');
  // Picked words take Small / Medium / Large too.
  await t.evaluate(() => (window as any).FTTAnnotate.select('select'));
  await t.locator('#pdfInk text[data-text-mark]').first().evaluate(e => e.scrollIntoView({ block: 'center' })); await t.waitForTimeout(400);
  const mark = (await t.locator('#pdfInk text[data-text-mark]').first().boundingBox())!;
  await t.mouse.click(mark.x + mark.width / 2, mark.y + mark.height / 2);
  await expect(sizeBtn(t, 24)).toBeVisible({ timeout: 5000 }); await sizeBtn(t, 24).click();
  await expect.poll(async () => { const w = (await lessonWords(t))!; return Math.round(w.px / w.page * 612); }).toBe(18);
  await shot(t, 'pdf-picked-words-large');
});

test('whiteboard and shared screen: words start at 16', async ({ browser }) => {
  const t = await openTeacher(browser);
  await t.locator('[data-source="openWhiteboard"]').click();
  await expect(t.locator('#pdfContent iframe')).toBeVisible({ timeout: 60000 });
  await t.waitForTimeout(2500);
  await textTool(t); await expect(sizeBtn(t, 16)).toHaveAttribute('aria-pressed', 'true');
  const a = await typeOnLesson(t, 'Typed on the whiteboard');
  expect(Math.abs(a.px / a.page * 1280 - 16)).toBeLessThan(.4);
  await shot(t, 'whiteboard-medium');
  await t.evaluate(() => (window as any).ClassPointerPdf.close()); await t.waitForTimeout(800);

  await t.evaluate(() => (document.getElementById('shareScreen') as HTMLButtonElement).click());
  await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge.lessonKind()), { timeout: 30000 }).toBe('screen');
  await t.waitForTimeout(1500);
  await textTool(t);
  const s = (await t.locator('#stage').boundingBox())!;
  await t.keyboard.press('Escape'); await t.mouse.click(s.x + s.width * .45, s.y + s.height * .5);
  const words = t.locator('#highlightLayer text').first();
  await expect(words).toHaveText('answer here', { timeout: 10000 });
  const px = Number(await words.getAttribute('font-size'));
  expect(px / 1366 * 1280, 'about the size of the words on the shared worksheet').toBeGreaterThan(15); expect(px / 1366 * 1280).toBeLessThan(17);
  await shot(t, 'shared-screen-medium');
});
