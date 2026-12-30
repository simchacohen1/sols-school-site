import { test, expect } from '@playwright/test';
import zlib from 'node:zlib';
import { openMyLab } from './labs-stub';
const { makeZip } = require('../tests/helpers/make-zip.cjs');

// My lab (labs/manage.html): a tool uploaded as one ZIP, opened by the real browser (labs/zip.js, labs/bundle.js). The server is pretend.
const page1 = { name: 'index.html', data: '<title>One</title><p>x</p>' };
const zipFile = (buffer: Buffer) => ({ name: 'tool.zip', mimeType: 'application/zip', buffer });

test('a good ZIP is joined and only the finished page is sent', async ({ page }) => {
  const { sent } = await openMyLab(page);
  await page.locator('#files').setInputFiles(zipFile(makeZip([
    { name: 't/index.html', data: '<!doctype html><title>My words</title><link rel="stylesheet" href="s.css"><script src="sols-lab.js"></script><script src="g.js"></script>' },
    { name: 't/s.css', data: 'p{color:red}' }, { name: 't/g.js', data: 'var a="שלום";'.repeat(3000) }, { name: 't/README.md', data: 'x' },
  ])));
  await expect(page.locator('#fileNote')).toContainText('3 files joined into one page');
  await expect(page.locator('#fileNote')).toContainText('README.md');
  await expect(page.locator('#name')).toHaveValue('My words');
  await page.locator('#save').click();
  await expect(page.locator('#status')).toContainText('Uploaded');
  expect(sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ action: 'upload', name: 'My words', classIds: ['c1'] });
  expect(sent[0].html).toContain('שלום'); expect(sent[0].html).toContain('window.SolsLab = {');
  expect(Object.keys(sent[0]).sort()).toEqual(['action', 'classIds', 'html', 'icon', 'name']);
});

test('bad ZIPs are refused with a reason, quickly, and nothing is sent', async ({ page }) => {
  const { sent, outside } = await openMyLab(page);
  await page.locator('#name').fill('X');
  const cases: [Buffer, RegExp][] = [
    [makeZip([page1, { name: '../a.js', data: '1' }]), /outside its folder/],
    [makeZip([page1, { name: 'INDEX.html', data: '1' }]), /same file name twice/],
    [makeZip([page1, { name: 'run.exe', data: '1' }]), /cannot use/],
    [makeZip([page1, { name: 'a.txt', data: '', size: 10, packed: zlib.deflateRawSync(Buffer.alloc(300 * 1024 * 1024)) }]), /lies about its size/],
    [makeZip([page1, { name: 'a.js', data: '1', crc: 5 }]), /damaged/],
    [makeZip([{ name: 'index.html', data: '<script src="https://cdn.example.com/x.js"></script>' }]), /from the internet/],
    [makeZip([{ name: 'index.html', data: '<img src="a.png">'.repeat(3000) }, { name: 'a.png', data: Buffer.alloc(9000, 7) }]), /too big when its files are joined/],
    [Buffer.from('not a zip'), /not a ZIP/],
  ];
  for (const [zip, why] of cases) {
    await page.locator('#files').setInputFiles(zipFile(zip));
    await expect(page.locator('#err')).toHaveText(why);
    await page.locator('#save').click();
    await expect(page.locator('#err')).toHaveText(/ZIP is not ready/);
  }
  await page.locator('#files').setInputFiles([zipFile(makeZip([page1])), { name: 'b.js', mimeType: 'text/javascript', buffer: Buffer.from('1') }]);
  await expect(page.locator('#err')).toHaveText(/by itself/);
  expect(sent).toEqual([]); expect(outside).toEqual([]);
});

test('replacing: a refused ZIP never saves the old tool as if it was replaced; separate files work as before', async ({ page }) => {
  const { sent } = await openMyLab(page, [{ id: 'lb_abcdefgh12345678', name: 'Old', icon: '🧪', classIds: ['c1'], version: 1 }]);
  await page.getByRole('button', { name: 'Change or replace' }).click();
  await page.locator('#files').setInputFiles(zipFile(makeZip([page1, page1])));
  await expect(page.locator('#err')).toHaveText(/same file name twice/);
  await page.locator('#save').click();
  await expect(page.locator('#err')).toHaveText(/ZIP is not ready/);
  expect(sent).toEqual([]);
  await page.locator('#files').setInputFiles([{ name: 'index.html', mimeType: 'text/html', buffer: Buffer.from('<script src="b.js"></script>') }, { name: 'b.js', mimeType: 'text/javascript', buffer: Buffer.from('var one=1') }]);
  await expect(page.locator('#fileNote')).toContainText('2 files joined');
  await page.locator('#save').click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ action: 'upload', id: 'lb_abcdefgh12345678' });
  expect(sent[0].html).toContain('var one=1');
});
