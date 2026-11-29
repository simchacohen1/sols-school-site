import { test, expect, type Page } from '@playwright/test';

// A student's own whiteboard has the same text strip as the teacher's: size, bold, font, colors and left / center / right,
// right above the words while they are typed or picked. The page is the real student-boards.js + the shared drawing toolbar,
// with an in-memory connection to the teacher (no Firebase, no peers, no students' data).
async function openStudentBoard(page: Page) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.setContent(`<!doctype html><html><body>
    <div id="stage" style="width:960px;height:540px;position:relative;margin-left:120px;margin-top:60px"></div>
  </body></html>`);
  await page.addStyleTag({ path: 'class-pointer-prototype/classroom.css' });
  await page.addStyleTag({ path: 'class-pointer-prototype/student-boards.css' });
  await page.evaluate(() => {
    (window as any).__out = [];
    (window as any).ClassPointerBridge = {
      isTeacher: false, started: () => true, members: () => new Map(),
      send: () => {}, sendTeacher: (message: any) => (window as any).__out.push(message),
      status: (text: string) => ((window as any).__status = text), fail: () => {},
    };
  });
  await page.addScriptTag({ path: 'class-pointer-prototype/board-clipboard.js' });
  await page.addScriptTag({ path: 'class-pointer-prototype/annotation-toolbar.js' });
  await page.addScriptTag({ path: 'class-pointer-prototype/student-boards.js' });
  await page.evaluate(() => {
    (window as any).FTTAnnotate.setRole('student');
    (window as any).ClassPointerBoards.fromTeacher({ type: 'board-mode', on: true, mode: 'boards', blocked: false, strokes: [], text: null });
  });
  await expect(page.locator('#fttAnnotate .fa-bar')).toBeVisible();
}

const board = (page: Page) => page.locator('#myBoard canvas');
const marks = (page: Page) => page.evaluate(() => ((window as any).ClassPointerBoards.exportBoard().strokes as any[]).map(s => ({ ...s })));
const strip = (page: Page) => page.locator('#fttAnnotate .fa-textbar');
// Start words with the Text tool: wait for the tool and its drawing area, and click again if a slow machine missed the first click.
async function startWords(page: Page, fx: number, fy: number) {
  const text = page.locator('#fttAnnotate .fa-tool[data-tool="text"]');
  await expect(async () => {
    if ((await text.getAttribute('aria-pressed')) !== 'true') await text.click({ timeout: 2000 });
    await expect(text).toHaveAttribute('aria-pressed', 'true', { timeout: 1500 });
  }).toPass({ timeout: 20000 });
  await expect(page.locator('#fttAnnotate .fa-capture')).toBeVisible();
  await expect(async () => {
    const b = (await board(page).boundingBox())!;
    await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy);
    await expect(page.locator('.fa-editor')).toBeFocused({ timeout: 2000 });
  }).toPass({ timeout: 20000 });
}

test('a student types words and the text strip changes size, bold, font, color and alignment right above them', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  try {
    await openStudentBoard(page);
    await expect(strip(page)).toBeHidden();
    const b = (await board(page).boundingBox())!;
    await startWords(page, 0.2, 0.4);
    await page.keyboard.type('Shalom class');
    // The strip is there while typing, above the words.
    await expect(strip(page)).toBeVisible();
    const typing = (await page.locator('.fa-editor').boundingBox())!, bar = (await strip(page).boundingBox())!;
    expect(bar.y + bar.height).toBeLessThanOrEqual(typing.y + 1);
    for (const label of ['Text size', 'A−', 'A+', 'B', 'Left', 'Center', 'Right']) await expect(strip(page)).toContainText(label);
    await expect(strip(page).getByRole('combobox', { name: 'Font' })).toBeVisible();
    const before = Number(await strip(page).locator('.fa-tb-size').textContent());
    await strip(page).getByRole('button', { name: 'Bigger letters' }).click();
    await strip(page).getByRole('button', { name: 'Bigger letters' }).click();
    expect(Number(await strip(page).locator('.fa-tb-size').textContent())).toBeGreaterThan(before);
    await strip(page).getByRole('button', { name: 'Bold' }).click();
    await strip(page).getByRole('combobox', { name: 'Font' }).selectOption('david');
    await strip(page).getByRole('button', { name: 'Line the words up on the center' }).click();
    const swatch = strip(page).locator('.fa-tb-swatch').nth(3);
    const color = (await swatch.getAttribute('data-color'))!;
    await swatch.click();
    // The words are still being typed after all those choices.
    await expect(page.locator('.fa-editor')).toBeVisible();
    await page.mouse.move(b.x + 5, b.y + b.height - 5);
    await page.screenshot({ path: 'test-results/student-text-strip-typing.png' });
    await page.keyboard.press('Enter');
    await expect(strip(page)).toBeHidden();
    const [mark] = (await marks(page)).filter(m => m.tool === 'text');
    expect(mark.text).toBe('Shalom class');
    expect(mark.bold).toBe(true);
    expect(mark.font).toBe('david');
    expect(mark.align).toBe('center');
    expect(mark.color).toBe(color);
    expect(Math.round(mark.size * 1000)).toBeGreaterThan(before);
    // The teacher is sent the same mark.
    const sent = await page.evaluate(() => (window as any).__out.filter((m: any) => m.stroke?.tool === 'text' || m.type === 'board-add').length);
    expect(sent).toBeGreaterThan(0);
  } finally { await context.close(); }
});

test('a student picks words with Select and the text strip changes them; the strip leaves with the selection', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  try {
    await openStudentBoard(page);
    const b = (await board(page).boundingBox())!;
    await startWords(page, 0.25, 0.3);
    await page.keyboard.type('Pick me');
    await page.keyboard.press('Enter');
    await page.locator('#fttAnnotate .fa-tool[data-tool="select"]').click();
    await expect(strip(page)).toBeHidden();
    await expect(async () => {
      await page.mouse.click(b.x + b.width * 0.25 + 12, b.y + b.height * 0.3 + 7);
      await expect(strip(page)).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20000 });
    await strip(page).getByRole('button', { name: 'Bold' }).click();
    await strip(page).getByRole('button', { name: 'Line the words up on the right' }).click();
    await strip(page).getByRole('combobox', { name: 'Font' }).selectOption('mono');
    await expect(strip(page)).toBeVisible();
    await page.screenshot({ path: 'test-results/student-text-strip-picked.png' });
    const [mark] = (await marks(page)).filter(m => m.tool === 'text');
    expect(mark.text).toBe('Pick me');
    expect(mark.bold).toBe(true);
    expect(mark.align).toBe('right');
    expect(mark.font).toBe('mono');
    expect((await marks(page)).filter(m => m.tool === 'text')).toHaveLength(1);
    // Letting go of the words takes the strip away.
    await page.mouse.click(b.x + b.width * 0.8, b.y + b.height * 0.8);
    await expect(strip(page)).toBeHidden();
  } finally { await context.close(); }
});
