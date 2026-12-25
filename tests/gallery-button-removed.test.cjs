'use strict';
// The owner had the site-wide "📌 Add to Gallery" button removed (Dec 24, 2026). It must not come back on any page, and
// the teacher toolbar, which loads through the same file, must stay. The Class Gallery page itself is not touched.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const LOADERS = ['gallery-share.js', 'preview-pointer-repair/gallery-share.js'];
const SKIP = /^(node_modules|\.git|\.claude|\.github|docs|tests|e2e|e2e-staging|e2e-monitor|test-results|staging-results|playwright-report)$|backup/i;

function files(dir = '') {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(e => {
    const rel = dir ? dir + '/' + e.name : e.name;
    if (e.isDirectory()) return SKIP.test(e.name) ? [] : files(rel);
    return /\.(js|css|html)$/.test(e.name) && !SKIP.test(e.name) ? [rel] : [];
  });
}

test('no page, script or style has the Add to Gallery button or anything made for it', () => {
  const found = files().filter(f => /fttGalleryShareButton|fttGalleryShareDialog|FTTGalleryCaptureImage|data-gallery-slot|📌 Add to Gallery/.test(read(f)));
  assert.deepEqual(found, []);
});

test('the shared loader makes no button and contacts no server; it only loads the teacher toolbar', () => {
  for (const file of LOADERS) {
    const added = [];
    const document = {
      currentScript: { src: 'https://site.test/gallery-share.js' },
      head: { appendChild: el => added.push(el) },
      createElement: tag => ({ tag }),
    };
    vm.runInNewContext(read(file), { window: {}, document, URL, fetch: () => assert.fail(file + ' must not contact a server') });
    assert.equal(added.length, 1, file);
    assert.equal(added[0].tag, 'script', file);
    assert.match(added[0].src, /^https:\/\/site\.test\/teacher-global-controls\.js/, file);
  }
});

test('the Class Gallery page keeps its own upload form and its posts', () => {
  const page = read('class-gallery/index.html');
  assert.match(page, /classGallery\/posts/);
  assert.match(page, /function applyGalleryPosts\(/);
});
