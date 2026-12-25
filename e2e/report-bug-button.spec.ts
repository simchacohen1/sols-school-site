import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import { wire, BASE } from './helpers/synthetic-site';
import { overlapsAtEverySize } from './helpers/overlap-detector';

// "Report a bug" button (report-bug.js): a real-browser check on the local synthetic site (no Firebase, no network).
// One small button on every page, parked in a free spot, never over anything; one tap captures a screenshot, the page,
// the last taps, errors and failed requests by itself; passwords and typed text are never captured; the report is sent
// to the server function. The server side is covered by tests/bug-report-core.test.cjs.
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough');

const FIXTURE = BASE + '/e2e/fixtures/report-bug-page.html';
const FUNCTION = /cloudfunctions\.net\/bugReport/;

async function open(context: BrowserContext, role: 'student' | 'teacher', url = FIXTURE) {
  await wire(context, role);
  // Stand-in sign-in that gives the function a token, as a student's or a teacher's real sign-in would.
  await context.addInitScript((role) => {
    const fb = (window as any).firebase;
    const user = fb.auth().currentUser;
    user.getIdTokenResult = async () => ({ token: 'tok-' + role, claims: role === 'student' ? { b3StudentRole: 'student' } : {} });
  }, role);
  const sent: { headers: Record<string, string>; body: any }[] = [];
  await context.route(FUNCTION, async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    sent.push({ headers: req.headers(), body: JSON.parse(req.postData() || '{}') });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, id: 'r1', routedTo: role === 'student' ? 'teacher' : 'owner' }) });
  });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('load');
  return { page, sent };
}
const button = (page: Page) => page.locator('#b3-report-bug-root .b3rb-bug');

test('the button is there, small, and never covers anything (at three window sizes)', async ({ context }) => {
  const { page } = await open(context, 'student');
  await expect(button(page)).toBeVisible();
  const box = (await button(page).boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(125);
  expect(box.height).toBeLessThanOrEqual(32);
  await page.waitForTimeout(400);
  const problems = await overlapsAtEverySize(page);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('it moves out of the way of a floating bar in the corner it would have taken', async ({ context }) => {
  const { page } = await open(context, 'teacher');
  await page.waitForTimeout(400);
  const bar = (await page.locator('#bar').boundingBox())!;
  const b = (await button(page).boundingBox())!;
  const overlap = !(b.x + b.width <= bar.x || b.x >= bar.x + bar.width || b.y + b.height <= bar.y || b.y >= bar.y + bar.height);
  expect(overlap, 'the button must not sit on the bar').toBe(false);
  // Scroll the long page: still not over anything.
  await page.mouse.wheel(0, 1200);
  await page.waitForTimeout(500);
  const problems = await overlapsAtEverySize(page);
  expect(problems, problems.join('\n')).toEqual([]);
});

test('one tap on a reason sends everything it captured, and nothing private', async ({ context }, info) => {
  const { page, sent } = await open(context, 'student');
  await page.locator('#go').click();
  await page.locator('#boom').click();
  await page.locator('#net').click();
  await page.waitForTimeout(300);
  await button(page).click();
  const dialog = page.locator('#b3-report-bug-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: "Didn't work" })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Stuck' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Looks wrong' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('dialog.png') });
  await dialog.getByRole('button', { name: 'Stuck' }).click();
  await expect(dialog.getByText('Your report went to your teacher.')).toBeVisible({ timeout: 15000 });
  expect(sent).toHaveLength(1);
  const { headers, body } = sent[0];
  expect(headers['authorization']).toBe('Bearer tok-student');
  expect(body.action).toBe('submit');
  expect(body.report.reason).toBe('stuck');
  expect(body.report.page.path).toBe('/e2e/fixtures/report-bug-page.html');
  expect(body.report.page.title).toBe('Report bug fixture');
  expect(body.report.classHint).toBe('et');
  expect(body.report.viewport.w).toBeGreaterThan(300);
  expect(body.report.clicks.map((c: any) => c.what).join('|')).toMatch(/button#go(\||$)/);
  // A tap never carries visible text, labels or titles (they hold boys' names): only kind, id and type.
  expect(body.report.clicks.map((c: any) => c.what).join('|')).not.toContain('"');
  expect(body.report.clicks.map((c: any) => c.what).join('|')).toMatch(/button#boom/);
  expect(body.report.errors.map((e: any) => e.msg).join('|')).toMatch(/Fixture exploded/);
  expect(body.report.requests.some((r: any) => /missing-endpoint/.test(r.url) && r.status === 404)).toBe(true);
  expect(body.screenshot.startsWith('data:image/jpeg;base64,')).toBe(true);
  expect(body.screenshot.length).toBeLessThan(420000);
  expect(body.report.screenshotMissing).toBe(false);
  const everything = JSON.stringify(body);
  for (const secret of ['s3cretPW', 'PASSCODE-9876', 'TOPSECRET-TEXT', 'the typed answer', 'SHOULD-NOT-LEAK', 'tok-student']) expect(everything, secret + ' must not be in the report').not.toContain(secret);
  expect(everything).not.toContain('?token=');
});

test('the screenshot shows the page but leaves out password, passcode and private content', async ({ context }, info) => {
  const { page } = await open(context, 'student');
  await page.waitForTimeout(300);
  const svg: string = await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => { const s = document.createElement('script'); s.src = '/report-bug-shot.js'; s.onload = () => resolve(); s.onerror = () => reject(new Error('shot script')); document.head.appendChild(s); });
    return (window as any).B3ReportBugShot._build('#b3-report-bug-root,#b3-report-bug-dialog');
  });
  expect(svg).toContain('Pick an answer');
  expect(svg).toContain('the typed answer'); // an ordinary field is drawn as it is
  for (const secret of ['s3cretPW', 'PASSCODE-9876', 'TOPSECRET-TEXT']) expect(svg).not.toContain(secret);
  expect(svg).not.toContain('Report a bug'); // the button itself is not in the picture
  // The finished picture is a real, non-blank JPEG drawn from the page's colours.
  const shot: string = await page.evaluate(() => (window as any).B3ReportBugShot.capture({ ignore: '#b3-report-bug-root,#b3-report-bug-dialog' }));
  expect(shot.startsWith('data:image/jpeg;base64,')).toBe(true);
  const stats = await page.evaluate(async (src) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d')!; ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data; const seen = new Set<string>();
    for (let i = 0; i < d.length; i += 4 * 97) seen.add((d[i] >> 5) + ',' + (d[i + 1] >> 5) + ',' + (d[i + 2] >> 5));
    return { w: img.width, h: img.height, colours: seen.size };
  }, shot);
  expect(stats.w).toBeGreaterThan(300);
  expect(stats.colours).toBeGreaterThan(4);
  const bytes = Buffer.from(shot.split(',')[1], 'base64');
  require('node:fs').writeFileSync(info.outputPath('captured-screenshot.jpg'), bytes);
});

test('taking the screenshot is quick and light', async ({ context }) => {
  const { page } = await open(context, 'teacher');
  await page.evaluate(() => new Promise<void>((resolve, reject) => { const s = document.createElement('script'); s.src = '/report-bug-shot.js'; s.onload = () => resolve(); s.onerror = () => reject(new Error('x')); document.head.appendChild(s); }));
  const ms = await page.evaluate(async () => { const t = performance.now(); await (window as any).B3ReportBugShot.capture({ ignore: '#b3-report-bug-root' }); return performance.now() - t; });
  expect(ms).toBeLessThan(2500);
});

test('Send with no reason works, and a teacher is told the report was sent', async ({ context }) => {
  const { page, sent } = await open(context, 'teacher');
  await button(page).click();
  await page.locator('#b3-report-bug-dialog .b3rb-send').click();
  await expect(page.locator('#b3-report-bug-dialog')).toContainText('Your report was sent.', { timeout: 15000 });
  expect(sent[0].body.report.reason).toBe('');
  expect(sent[0].body.audio).toBe('');
});

test('a failed send says so and can be tried again', async ({ context }) => {
  await wire(context, 'student');
  let calls = 0;
  await context.route(FUNCTION, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    calls += 1;
    if (calls === 1) return route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: 'The report could not be saved.' }) });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, routedTo: 'teacher' }) });
  });
  const page = await context.newPage();
  await page.goto(FIXTURE, { waitUntil: 'load' });
  await button(page).click();
  const dialog = page.locator('#b3-report-bug-dialog');
  await dialog.locator('.b3rb-send').click();
  await expect(dialog).toContainText('could not be saved', { timeout: 15000 });
  await dialog.locator('.b3rb-send').click();
  await expect(dialog).toContainText('Your report went to your teacher.', { timeout: 15000 });
});

test('Cancel and Escape close the box and the button comes back', async ({ context }) => {
  const { page, sent } = await open(context, 'student');
  await button(page).click();
  await page.locator('#b3-report-bug-dialog .b3rb-cancel').click();
  await expect(page.locator('#b3-report-bug-dialog')).toHaveCount(0);
  await expect(button(page)).toBeVisible();
  await button(page).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#b3-report-bug-dialog')).toHaveCount(0);
  expect(sent).toHaveLength(0);
});

test('no button in Guest Mode, on an opted-out page, or inside a frame', async ({ context }) => {
  await wire(context, 'student');
  await context.addInitScript(() => { if (location.search.includes('guest=1')) sessionStorage.setItem('b3Games_guest', '1'); });
  const page = await context.newPage();
  await page.goto(FIXTURE + '?guest=1', { waitUntil: 'load' });
  await page.waitForTimeout(500);
  await expect(page.locator('#b3-report-bug-root')).toHaveCount(0);
  await context.route(BASE + '/optout.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html data-no-report-bug><head><script src="/domain-redirect.js"></script></head><body><p>Hello</p></body></html>' }));
  await context.route(BASE + '/framed.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><iframe src="/e2e/fixtures/report-bug-page.html" width="800" height="500"></iframe></body></html>' }));
  const other = await context.newPage();
  await other.goto(BASE + '/optout.html', { waitUntil: 'load' });
  await other.waitForTimeout(500);
  await expect(other.locator('#b3-report-bug-root')).toHaveCount(0);
  await other.goto(BASE + '/framed.html', { waitUntil: 'load' });
  await other.waitForTimeout(800);
  await expect(other.locator('#b3-report-bug-root')).toHaveCount(0);
  await expect(other.frameLocator('iframe').locator('#b3-report-bug-root')).toHaveCount(0);
});

test('the button is on real site pages as a student and as a teacher', async ({ context }) => {
  for (const [role, rel] of [['student', '/index.html'], ['teacher', '/teacher-home.html'], ['student', '/chavrusa/index.html'], ['teacher', '/bug-reports/index.html']] as const) {
    const c = await context.browser()!.newContext();
    await wire(c, role);
    const page = await c.newPage();
    await page.goto(BASE + rel, { waitUntil: 'load' });
    await page.waitForTimeout(1200);
    await expect(page.locator('#b3-report-bug-root'), `${role} ${rel}`).toHaveCount(1);
    await c.close();
  }
});

// ---- "Suggest an idea" (suggest-idea.js), boys only
const ideaButton = (page: Page) => page.locator('#b3-report-bug-root .b3rb-idea');

test('a boy has "Suggest an idea" next to the bug button, over nothing at three window sizes; a teacher does not have it', async ({ context, browser }) => {
  const { page } = await open(context, 'student');
  await expect(ideaButton(page)).toBeVisible();
  const a = (await button(page).boundingBox())!, b = (await ideaButton(page).boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(a.x + a.width);
  expect(Math.abs(a.y - b.y)).toBeLessThan(1);
  const problems = await overlapsAtEverySize(page);
  expect(problems, problems.join('\n')).toEqual([]);
  const other = await browser.newContext();
  const teacher = (await open(other, 'teacher')).page;
  await expect(button(teacher)).toBeVisible();
  await teacher.waitForTimeout(600);
  await expect(ideaButton(teacher)).toBeHidden();
  await other.close();
});

test('an idea is typed and sent with the page and the picture he added; the page underneath never gets his keys', async ({ context }) => {
  const { page, sent } = await open(context, 'student');
  await page.evaluate(() => { (window as any).keysSeen = 0; document.addEventListener('keydown', () => { (window as any).keysSeen += 1; }); });
  await ideaButton(page).click();
  const box = page.locator('#b3-idea-dialog');
  await box.getByRole('button', { name: 'Send my idea' }).click();
  await expect(box).toContainText('Please type your idea first.');
  await box.locator('textarea').pressSequentially('A timer please');
  await page.keyboard.press('Escape'); // words he typed are not thrown away
  expect(await page.evaluate(() => (window as any).keysSeen)).toBe(0);
  await box.getByRole('button', { name: 'Add a picture of this page' }).click();
  await expect(box.locator('img')).toBeVisible({ timeout: 15000 });
  await box.getByRole('button', { name: 'Send my idea' }).click();
  await expect(box).toContainText('Your idea was sent.', { timeout: 15000 });
  expect(sent).toHaveLength(1);
  expect(sent[0].headers.authorization).toBe('Bearer tok-student');
  const { screenshot, ...rest } = sent[0].body;
  expect(rest).toEqual({ action: 'idea-submit', text: 'A timer please', page: { path: '/e2e/fixtures/report-bug-page.html', title: 'Report bug fixture' } });
  expect(screenshot.startsWith('data:image/jpeg;base64,')).toBe(true);
  await box.getByRole('button', { name: 'Close' }).click();
  await expect(ideaButton(page)).toBeVisible();
});

test('the bug box leads a boy to "Suggest an idea" (for a page with room for one button only), and no picture is sent unless he adds it', async ({ context }) => {
  const { page, sent } = await open(context, 'student');
  await expect(ideaButton(page)).toBeVisible();
  await button(page).click();
  await page.locator('#b3-report-bug-dialog').getByRole('button', { name: 'Suggest an idea instead' }).click();
  const box = page.locator('#b3-idea-dialog');
  await expect(page.locator('#b3-report-bug-dialog')).toHaveCount(0);
  await box.locator('textarea').fill('More games');
  await box.getByRole('button', { name: 'Send my idea' }).click();
  await expect(box).toContainText('Your idea was sent.', { timeout: 15000 });
  expect(sent[0].body.screenshot).toBe('');
});
