import { test, expect, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { loadCredentials, signInAdult } from './staging-common';
const { makeZip } = require('../tests/helpers/make-zip.cjs');

// Teacher Labs: a tool uploaded as a ZIP, in a real browser on a staging preview. Fictional accounts and the run's own temporary class.
//   refused ZIPs say why and send nothing -> a good ZIP is joined and uploaded -> it runs in the locked box -> replaced by a second ZIP
//   -> a refused ZIP while replacing never saves the old tool as if it was replaced -> separate files still work.
// Same variables as teacher-labs.spec.ts. Do not run both specs at once: they use the same fictional teacher's lab.
const SITE = String(process.env.FTT_LABS_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_LABS_PREVIEW must be a fun-torah-tools-staging address.');
const CLASS = String(process.env.FTT_LABS_CLASS || '');
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use your own temporary class (TEST-<NAME>), never a shared one.');
const FN = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/teacherLabs';
const SHOTS = process.env.FTT_LABS_SHOTS || path.join('staging-results', 'labs-zip-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const FIX = path.join(__dirname, 'fixtures', 'lab-tool');
const credentials = loadCredentials();
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');

const tool = (word: string) => [
  { name: 'my-tool/index.html', data: '<!doctype html><title>ZIP words</title><link rel="stylesheet" href="css/style.css"><h1 id="w"></h1><img id="p" src="img/dot.png"><script src="sols-lab.js"></script><script src="game.js"></script>' },
  { name: 'my-tool/css/style.css', data: 'h1{color:rgb(1, 2, 3)}' },
  { name: 'my-tool/game.js', data: `document.getElementById('w').textContent=${JSON.stringify(word)};SolsLab.me().then(m=>{document.body.dataset.role=m.role})` },
  { name: 'my-tool/img/dot.png', store: true, data: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') },
];
const page1 = { name: 'index.html', data: '<p>x</p>' };
const asFile = (buffer: Buffer, name = 'tool.zip') => ({ name, mimeType: 'application/zip', buffer });

let teacher: Page, owner: Page, uid = '', toolId = '';
const uploads: string[] = [];
const mine: string[] = [];
const call = (page: Page, body: Record<string, unknown>) => page.evaluate(async ([url, b]) => {
  const token = await (window as any).firebase.auth().currentUser.getIdToken();
  const r = await fetch(url as string, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}, [FN, body] as const);
async function open(browser: Browser) {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
const shot = (name: string) => teacher.screenshot({ path: path.join(SHOTS, name + '.png') });
async function manage() {
  await teacher.goto(SITE + '/labs/manage.html', { waitUntil: 'domcontentloaded' });
  await expect(teacher.locator('#app')).toBeVisible({ timeout: 45000 });
}
async function seesTool(word: string) {
  await teacher.goto(`${SITE}/labs/view.html?id=${toolId}&class=${CLASS}`, { waitUntil: 'domcontentloaded' });
  await expect.poll(async () => {
    for (const f of teacher.frames()) if (await f.locator('#w').count().catch(() => 0)) return f.evaluate(() => [document.getElementById('w')!.textContent, getComputedStyle(document.getElementById('w')!).color, (document.getElementById('p') as HTMLImageElement).naturalWidth, document.body.dataset.role].join('|')).catch(() => '');
    return '';
  }, { timeout: 60000 }).toBe(word + '|rgb(1, 2, 3)|1|teacher');
}

test.describe.configure({ mode: 'serial' });
test.setTimeout(3 * 60 * 1000);
test.skip(!SITE || !CLASS || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_LABS_PREVIEW, FTT_LABS_CLASS and the fictional staging credentials to run this');

test.beforeAll(async ({ browser }) => {
  teacher = await open(browser); owner = await open(browser);
  await signInAdult(teacher, teacherAccount!, SITE);
  await signInAdult(owner, ownerAccount!, SITE);
  uid = await teacher.evaluate(() => (window as any).firebase.auth().currentUser.uid);
  const on = await call(owner, { action: 'setBuilder', uid, on: true, lab: 'ci-alef' });
  expect(on.status, JSON.stringify(on.data)).toBe(200);
  teacher.on('request', r => { if (r.url() === FN && r.method() === 'POST' && /"action":"(upload|update)"/.test(r.postData() || '')) uploads.push(r.postData() || ''); });
});
test.afterAll(async () => {
  try {
    for (const id of mine) await call(teacher, { action: 'delete', id });
    if (uid) await call(owner, { action: 'setBuilder', uid, on: false });
  } finally { await teacher?.context().close(); await owner?.context().close(); }
});

test('1. bad ZIPs are refused with a reason, and nothing is sent', async () => {
  await manage();
  await teacher.locator('#name').fill('Should not upload');
  await teacher.locator(`#classes input[value="${CLASS}"]`).check();
  const bomb = makeZip([page1, { name: 'a.txt', data: '', size: 10, packed: zlib.deflateRawSync(Buffer.alloc(200 * 1024 * 1024)) }]);
  const cases: [string, Buffer, RegExp][] = [
    ['outside', makeZip([page1, { name: '../a.js', data: '1' }]), /outside its folder/],
    ['twice', makeZip([page1, { name: 'INDEX.html', data: '1' }]), /same file name twice/],
    ['program', makeZip([page1, { name: 'run.exe', data: '1' }]), /cannot use/],
    ['bomb', bomb, /lies about its size/],
    ['internet', makeZip([{ name: 'index.html', data: '<script src="https://cdn.example.com/x.js"></script>' }]), /from the internet/],
    ['two pages', makeZip([{ name: 'a.html', data: '1' }, { name: 'b.html', data: '1' }]), /more than one/],
  ];
  for (const [name, zip, why] of cases) {
    await teacher.locator('#files').setInputFiles(asFile(zip));
    await expect(teacher.locator('#err'), name).toHaveText(why);
    await teacher.locator('#save').click();
    await expect(teacher.locator('#err'), name).toHaveText(/ZIP is not ready/);
  }
  await teacher.locator('#files').setInputFiles([asFile(makeZip([page1])), { name: 'b.js', mimeType: 'text/javascript', buffer: Buffer.from('1') }]);
  await expect(teacher.locator('#err')).toHaveText(/by itself/);
  await shot('01-zip-refused');
  expect(uploads).toEqual([]);
});

test('2. a good ZIP is joined, uploaded and runs in the locked box', async () => {
  await manage();
  await teacher.locator('#files').setInputFiles(asFile(makeZip(tool('First version'))));
  await expect(teacher.locator('#fileNote')).toContainText('4 files joined into one page');
  await expect(teacher.locator('#name')).toHaveValue('ZIP words');
  await expect(teacher.locator('#warn')).toBeHidden();
  await teacher.locator(`#classes input[value="${CLASS}"]`).check();
  await shot('02-zip-ready');
  const answer = teacher.waitForResponse(r => r.url() === FN && /"action":"upload"/.test(r.request().postData() || ''));
  await teacher.locator('#save').click();
  toolId = (await (await answer).json()).id; mine.push(toolId);
  await expect(teacher.locator(`[data-tool="${toolId}"]`)).toBeVisible();
  const item = await call(teacher, { action: 'mine' });
  expect(item.data.tools.find((t: any) => t.id === toolId).classIds).toEqual([CLASS]);
  await seesTool('First version');
  await shot('03-zip-tool-running');
});

test('3. replacing by ZIP: a refused ZIP changes nothing, a good one gives version 2', async () => {
  await manage();
  await teacher.locator(`[data-tool="${toolId}"]`).getByRole('button', { name: 'Change or replace' }).click();
  const before = uploads.length;
  await teacher.locator('#files').setInputFiles(asFile(makeZip([page1, page1])));
  await expect(teacher.locator('#err')).toHaveText(/same file name twice/);
  await teacher.locator('#save').click();
  await expect(teacher.locator('#err')).toHaveText(/ZIP is not ready/);
  expect(uploads.length).toBe(before);
  await teacher.locator('#files').setInputFiles(asFile(makeZip(tool('Second version'))));
  await expect(teacher.locator('#fileNote')).toContainText('4 files joined');
  await teacher.locator('#save').click();
  await expect(teacher.locator(`[data-tool="${toolId}"]`)).toContainText('version 2', { timeout: 30000 });
  await seesTool('Second version');
});

test('4. choosing separate files still works as before', async () => {
  await manage();
  await teacher.locator('#files').setInputFiles(['index.html', 'app.js', 'style.css'].map(f => path.join(FIX, f)));
  await expect(teacher.locator('#fileNote')).toContainText('3 files joined into one page');
  await expect(teacher.locator('#err')).toHaveText('');
});
