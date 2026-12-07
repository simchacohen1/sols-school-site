'use strict';
// Firebase scripts must never leave a page dead when gstatic.com cannot be reached (7 Dec 2026: Multiplayer, Shorashim,
// Game Show, Class Gallery and My Files all got stuck for boys). Every page that loads a Firebase script from gstatic.com
// falls back to our own identical copy under vendor/firebase/<same version>/ , scripts that cannot fall back in order
// (defer/async) load our own copy first, and firebase-recover.js is the safety net. Also: no live page may carry the
// staging-only bootstrap ("Staging Firebase configuration was not generated" on every live Multiplayer load).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const SKIP = /^(node_modules|\.git|\.claude|preview-pointer-repair|vendor|staging-build|staging-results|docs|backup-before|e2e|tests|backend|test-results)/;

function pages() {
  const out = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name), rel = path.relative(root, p).split(path.sep).join('/');
      if (SKIP.test(rel) || rel.includes('/backup-before')) continue;
      if (e.isDirectory()) walk(p); else if (rel.endsWith('.html')) out.push(rel);
    }
  })(root);
  return out;
}
const TAG = /<script\b([^>]*)\bsrc=(["'])https:\/\/www\.gstatic\.com\/firebasejs\/([\d.]+)\/(firebase-[a-z]+(?:-compat)?\.js)\2([^>]*)><\/script>/g;

test('every sync Firebase script from gstatic.com is followed by a fallback to our own copy of the same version and file', () => {
  let tags = 0;
  for (const rel of pages()) {
    const s = fs.readFileSync(path.join(root, rel), 'utf8');
    let m; TAG.lastIndex = 0;
    while ((m = TAG.exec(s))) {
      tags += 1;
      const [whole, pre, , ver, file, post] = m;
      const local = `vendor/firebase/${ver}/${file}`;
      assert.ok(fs.existsSync(path.join(root, local)), `${rel}: our own copy ${local} is missing`);
      if (/\b(defer|async)\b|type=["']module/.test(pre + post)) { assert.fail(`${rel}: a deferred script still loads ${file} from gstatic.com first (cannot fall back in order); load ${local} instead`); }
      const after = s.slice(m.index + whole.length, m.index + whole.length + 400);
      assert.match(after, new RegExp(`document\\.write\\('<script src="(?:\\.\\./)*${local.replace(/[.]/g, '\\.')}">`), `${rel}: ${file} (${ver}) has no fallback to ${local}`);
    }
  }
  assert.ok(tags > 150, 'the check really looked at the pages');
});

test('deferred Firebase scripts load our own copy, and every vendor file a page names exists', () => {
  for (const rel of pages()) {
    const s = fs.readFileSync(path.join(root, rel), 'utf8');
    const dir = path.dirname(rel);
    for (const m of s.matchAll(/src=["']((?:\.\.\/)*)(?:\/)?vendor\/firebase\/([\d.]+)\/(firebase-[a-z-]+\.js)["']/g)) {
      assert.ok(fs.existsSync(path.join(root, 'vendor', 'firebase', m[2], m[3])), `${rel}: vendor/firebase/${m[2]}/${m[3]} is missing`);
      void dir;
    }
  }
  for (const f of ['class-pointer-prototype/my-files.html', 'class-pointer-prototype/classroom.html', 'class-pointer-prototype/dashboard.html', 'kriah-assessment/index.html']) {
    assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /<script defer src="\.\.\/vendor\/firebase\//, f);
  }
});

test('no live page carries the staging-only bootstrap (it threw "Staging Firebase configuration was not generated" on live)', () => {
  for (const rel of pages()) {
    const s = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.doesNotMatch(s, /staging\/firebase-config\.generated\.js/, rel);
    assert.doesNotMatch(s, /<script src="[./]*staging\/staging-config\.js"/, rel);
  }
  // The staging build still adds it by itself when a page has none.
  assert.match(fs.readFileSync(path.join(root, 'staging', 'prepare-site.cjs'), 'utf8'), /if \(!content\.includes\(marker\)\)/);
});

test('scripts that load Firebase later (student lock, class pointer sharing and saved work, Multiplayer functions) also fall back to our own copy', () => {
  const read = f => fs.readFileSync(path.join(root, f), 'utf8');
  assert.match(read('student-lock.js'), /function loadFb\(file\)[^\n]*vendor\/firebase\/12\.15\.0/);
  assert.doesNotMatch(read('student-lock.js'), /await load\(FB \+/);
  assert.match(read('class-pointer-prototype/activity-share.js'), /const loadFb=[^\n]*vendor\/firebase\/12\.15\.0/);
  assert.match(read('class-pointer-prototype/saved-work.js'), /LOCAL_SDK/);
  assert.doesNotMatch(read('class-pointer-prototype/saved-work.js'), /await load\(SDK\+/);
  assert.match(read('multiplayer/identity.js'), /triedLocal/);
  assert.match(read('teacher-global-bootstrap.js'), /vendor\/firebase\/12\.15\.0/);
  assert.match(read('game-gate.js'), /vendor\/firebase\/12\.15\.0/);
});

test('Shorashim does not crash half way when Firebase is missing (no "Cannot access db before initialization")', () => {
  const app = fs.readFileSync(path.join(root, 'shorashim', 'app.js'), 'utf8');
  assert.match(app, /const FIREBASE_READY = !!\(window\.firebase && firebase\.apps && firebase\.database && firebase\.storage\);/);
  assert.match(app, /const cloudDb = FIREBASE_READY \? firebase\.database\(\) : null;/);
  assert.match(app, /const cloudStorage = FIREBASE_READY \? firebase\.storage\(\) : null;/);
  // Run the top of the file's Firebase lines the way a browser with no Firebase would, then the later `let db` line.
  const head = app.slice(app.indexOf('const FIREBASE_CONFIG'), app.indexOf("const SHORASHIM_BASE_ROOT"));
  assert.doesNotThrow(() => new Function('window', 'firebase', head)({}, undefined));
});

test('firebase-recover.js: reload twice by itself, then a Try again bar; pages without Firebase are left alone', () => {
  const r = require('../firebase-recover.js');
  assert.deepEqual(r.wanted(['https://www.gstatic.com/firebasejs/12.15.0/firebase-app-compat.js', '../vendor/firebase/12.15.0/firebase-auth-compat.js', 'app.js', 'https://x.test/firebase-fake.js']).sort(), ['app', 'auth']);
  assert.deepEqual(r.wanted(['a.js', 'b.js']), []);
  assert.deepEqual(r.missing(['app', 'auth', 'database'], undefined), ['app', 'auth', 'database']);
  assert.deepEqual(r.missing(['app', 'auth', 'database'], { auth() {} }), ['database']);
  assert.deepEqual(r.missing(['app', 'auth'], { auth() {}, database() {} }), []);
  assert.equal(r.decide([], 0), 'ok');
  assert.equal(r.decide(['auth'], 0), 'reload');
  assert.equal(r.decide(['auth'], 1), 'reload');
  assert.equal(r.decide(['auth'], 2), 'bar');
  const store = {}; const storage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } };
  assert.equal(r.readTries(storage, 1000), 0);
  r.writeTries(storage, 2, 1000);
  assert.equal(r.readTries(storage, 2000), 2);
  assert.equal(r.readTries(storage, 1000 + 11 * 60 * 1000), 0, 'forgotten after ten minutes');
  const dr = fs.readFileSync(path.join(root, 'domain-redirect.js'), 'utf8');
  assert.match(dr, /\/firebase-recover\.js\?v=/);
  assert.match(dr, /window\.top !== window\.self/);
});
