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

// 21 Dec 2026: 43 of 403 bug reports showed gstatic.com blocked by a boy's home filter (each page then waited for the
// failed load before using our copy). Pages now load our own copy first and never ask gstatic.com at all.
test('no page loads a Firebase script from gstatic.com: every one loads our own copy, and that path really exists from the page', () => {
  let ours = 0;
  for (const rel of pages()) {
    const s = fs.readFileSync(path.join(root, rel), 'utf8');
    TAG.lastIndex = 0;
    const m = TAG.exec(s);
    assert.equal(m, null, `${rel}: loads ${m && m[4]} (${m && m[3]}) from gstatic.com; load vendor/firebase/${m && m[3]}/${m && m[4]} instead`);
    for (const v of s.matchAll(/<script\b[^>]*\bsrc=["']((?:\.\.\/)*vendor\/firebase\/[\d.]+\/firebase-[a-z-]+\.js)["']/g)) {
      ours += 1;
      assert.ok(fs.existsSync(path.join(root, path.dirname(rel), v[1])), `${rel}: ${v[1]} does not exist from this page's folder`);
    }
  }
  assert.ok(ours > 150, 'the check really looked at the pages');
});

test('scripts that load Firebase by themselves try our own copy before gstatic.com', () => {
  const order = {
    'student-lock.js': /load\(new URL\('vendor\/firebase\/12\.15\.0\/' \+ file, base\)\.href\)\.catch\(function \(\) \{ return load\(FB \+ file\)/,
    'teacher-global-bootstrap.js': /try \{ await add\(new URL\('vendor\/firebase\/12\.15\.0\/'\+filename,base\)\.href\); \}\s*catch \(_\) \{ await add\('https:\/\/www\.gstatic\.com/,
    'game-gate.js': /loadOneScript\(new URL\("vendor\/firebase\/"\+m\[1\]\+"\/"\+m\[2\],rootBase\)\.href\)\.catch\(function\(\)\{ return loadOneScript\(url\); \}\)/,
    'multiplayer/identity.js': /script\.src = SELF \? new URL\('\.\.\/vendor\/firebase\/' \+ version \+ '\/' \+ file, SELF\)\.href : GSTATIC;/,
    'class-pointer-prototype/activity-share.js': /load\(new URL\('vendor\/firebase\/12\.15\.0\/'\+file,root\)\.href\)\.catch\(\(\)=>load\('https:\/\/www\.gstatic\.com/,
    'class-pointer-prototype/saved-work.js': /load\(LOCAL_SDK\+file\)\.catch\(\(\)=>load\(SDK\+file\)\)/
  };
  for (const [f, re] of Object.entries(order)) assert.match(fs.readFileSync(path.join(root, f), 'utf8'), re, f);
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
  assert.match(read('multiplayer/identity.js'), /triedGstatic/);
  assert.match(read('teacher-global-bootstrap.js'), /vendor\/firebase\/12\.15\.0/);
  assert.match(read('game-gate.js'), /"vendor\/firebase\/"\+m\[1\]/);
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
