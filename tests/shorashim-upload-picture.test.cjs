'use strict';
// Owner-only "Upload picture" on the Picture Suggestions page (shorashim/revamp/pictures.html): it shares the uploader of
// shorashim/teacher-screenshot.js, only the owner can use it, and an uploaded picture is only PROPOSED (boys see it after Approve).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const js = read('shorashim/revamp/pictures.js'), html = read('shorashim/revamp/pictures.html'), up = read('shorashim/teacher-screenshot.js');
const storageRules = read('storage-rules.hardened.rules');
const section = storageRules.slice(storageRules.indexOf('match /shorashim-teacher-pictures'), storageRules.indexOf('match /shorashim-recordings'));
const OWNER = section.match(/token\.email == '([^']+)'/)[1];   // the one account the Storage rule lets upload
const urlRule = new RegExp(require('../firebase-rules.json').rules.shorashimPictures.proposed.$wordId.url['.validate'].match(/matches\(\/(.*)\/\)/)[1]);

function load(user) {
  const puts = [];
  const ctx = vm.createContext({ URL, window: {}, firebase: {
    auth: () => ({ currentUser: user }),
    storage: () => ({ ref: p => ({ put: async (blob, meta) => { puts.push({ p, blob, meta }); },
      getDownloadURL: async () => 'https://firebasestorage.googleapis.com/v0/b/b3-games.firebasestorage.app/o/' + encodeURIComponent(p) + '?alt=media&token=12345678-1234-1234-1234-123456789012' }) }),
  } });
  vm.runInContext(up, ctx);   // no renderCatalog here: the word catalog part of the old teacher page must not run
  return { U: ctx.window.ShorashimPictureUpload, puts };
}

test('the shared uploader works on a page without the word catalog and gives a link the database rules accept', async () => {
  const { U, puts } = load({ uid: 'abcdefghijklmnopqrstuvwxyz12', email: OWNER, emailVerified: true });
  assert.equal(U.ownerSignedIn(), true);
  const url = await U.store({ size: 5 });
  assert.equal(puts.length, 1);
  assert.match(puts[0].p, /^shorashim-teacher-pictures\/abcdefghijklmnopqrstuvwxyz12\/\d+-[a-z0-9]+\.webp$/);
  assert.equal(puts[0].meta.contentType, 'image/webp');
  assert.ok(urlRule.test(url), 'rules accept ' + url);
  assert.deepEqual({ ...require('../shorashim/revamp/pics.js').parse(url) }, { src: url });
});

test('nobody but the verified owner can upload', async () => {
  for (const user of [null, { uid: 'a', email: OWNER, emailVerified: false }, { uid: 'a', email: 'teacher@example.test', emailVerified: true }]) {
    const { U, puts } = load(user);
    assert.equal(U.ownerSignedIn(), false);
    await assert.rejects(U.store({ size: 5 }));
    assert.equal(puts.length, 0);
  }
  assert.match(html, /class="p2up hidden" id="pUpRow"/, 'hidden until the owner check passes');
  assert.match(js, /\$\('pUpRow'\)\.classList\.toggle\('hidden', !\(U && U\.ownerSignedIn\(\)\)\)/);
});

test('an uploaded picture is proposed, never approved by the upload', () => {
  const flow = js.slice(js.indexOf('const upMsg'), js.indexOf('async function useDlg'));
  assert.match(flow, /U\.store\(dlg\.blob\)/); assert.match(flow, /await useDlg\(url\)/);
  assert.doesNotMatch(flow, /approveUrl|approvePicture|approve\(/);
  const use = js.slice(js.indexOf('async function useDlg'), js.indexOf("$('pList').innerHTML"));
  assert.match(use, /S\.proposePicture\(db, id, url\)/);
  assert.doesNotMatch(use, /approveUrl|approvePicture/);
});

test('Ctrl+V is caught on the whole page while the Replace window is open', () => {
  assert.match(js, /document\.addEventListener\('paste'[\s\S]{0,200}if \(!ui\.dlg\) return;/);
});

test('the page loads storage and the uploader before its own script; the boy page loads neither', () => {
  const at = s => { const i = html.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at('firebase-storage-compat.js') < at('teacher-screenshot.js?v=') && at('teacher-screenshot.js?v=') < at('<script src="pictures.js?v='));
  assert.doesNotMatch(read('shorashim/revamp/index.html'), /teacher-screenshot|firebase-storage/);
});
