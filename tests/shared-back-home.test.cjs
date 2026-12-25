'use strict';
// Owner, 24 Dec 2026: one pair on every page, "← Back" and "🏠 Home", instead of a different link on each page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');

// A tiny page around back-nav.js: enough to ask where Home and Back go.
function page({ url, entries, at, session = {}, referrer = '' }) {
  const went = [], store = { ...session };
  const loc = { href: 'https://x.test' + url, origin: 'https://x.test', get pathname() { return new URL(loc._h || 'https://x.test' + url).pathname; } };
  Object.defineProperty(loc, 'href', { get: () => 'https://x.test' + url, set: v => went.push(new URL(v).pathname) });
  const w = { location: loc, URL, Date, JSON, Object, Array, Promise, setTimeout: () => 0, setInterval: () => 0,
    addEventListener() {}, history: { length: 3, back: () => went.push('history.back') },
    sessionStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    document: { currentScript: { src: 'https://x.test/back-nav.js' }, readyState: 'loading', addEventListener() {}, referrer, getElementById: () => null } };
  w.window = w; w.self = w; w.top = w;
  if (entries) w.navigation = { entries: () => entries.map((e, i) => ({ key: String(i), index: i, url: e.startsWith('hidden:') ? null : 'https://x.test' + e })), currentEntry: { index: at }, traverseTo: k => { went.push(entries[k]); } };
  vm.runInNewContext(read('back-nav.js'), w);
  return { nav: w.B3BackNav, went, store, home: () => new URL(w.B3BackNav.homeHref()).pathname };
}
const BOY = { b3Games_studentId: 's1' };

test('Home: Teacher Home for a teacher, the boys\' home for a boy', () => {
  assert.equal(page({ url: '/gematria/index.html', session: BOY }).home(), '/index.html');
  assert.equal(page({ url: '/gematria/teacher.html' }).home(), '/teacher-home.html');
  assert.equal(page({ url: '/weekly-quiz/teacher.html' }).home(), '/teacher-home.html');
  assert.equal(page({ url: '/class-reports/index.html' }).home(), '/teacher-home.html');
  assert.equal(page({ url: '/gematria/teacher.html', session: BOY }).home(), '/index.html', 'a boy never gets sent to Teacher Home');
  const p = page({ url: '/gematria/index.html', session: BOY }); p.nav.setTeacher(true);
  assert.equal(p.home(), '/teacher-home.html', 'a signed-in teacher on a boys\' page');
});
test('Back: the page before, and Home when there is none', () => {
  let p = page({ url: '/gematria/index.html', session: BOY, entries: ['/', '/word-bank/index.html', '/gematria/index.html'], at: 2 }); p.nav.back();
  assert.deepEqual(p.went, ['/word-bank/index.html']);
  p = page({ url: '/gematria/index.html', session: BOY, entries: ['/gematria/index.html'], at: 0 }); p.nav.back();
  assert.deepEqual(p.went, ['/index.html']);
  p = page({ url: '/gematria/teacher.html', entries: ['/gematria/teacher.html'], at: 0 }); p.nav.back();
  assert.deepEqual(p.went, ['/teacher-home.html']);
  p = page({ url: '/gematria/teacher.html', entries: ['/teacher-home.html', '/gematria/teacher.html?class=et', '/gematria/teacher.html?class=wt'], at: 2 }); p.nav.back();
  assert.deepEqual(p.went, ['/teacher-home.html'], 'the same page with another class is not the page before');
});
test('Back never leaves a boy on a locked page, and never bounces', () => {
  const locked = JSON.stringify({ '/word-bank/': Date.now() });
  let p = page({ url: '/gematria/index.html', session: { ...BOY, b3NavLocked: locked }, entries: ['/', '/word-bank/index.html', '/gematria/index.html'], at: 2 }); p.nav.back();
  assert.deepEqual(p.went, ['/'], 'the locked page is skipped');
  p = page({ url: '/gematria/index.html', session: { ...BOY, b3NavLocked: locked }, entries: ['/word-bank/index.html', '/gematria/index.html'], at: 1 }); p.nav.back();
  assert.deepEqual(p.went, ['/index.html'], 'only a locked page behind him: Home');
  p = page({ url: '/gematria/index.html', session: { ...BOY, b3NavLastBack: JSON.stringify({ from: '/gematria/', at: Date.now() - 1000 }) }, entries: ['/word-bank/index.html', '/gematria/index.html'], at: 1 }); p.nav.back();
  assert.deepEqual(p.went, ['/index.html'], 'sent straight back here a second ago: Home');
});
test('Back works after pages that hide their address (no-referrer: Class Pointer, an open activity, all of staging)', () => {
  const trail = t => JSON.stringify(t), now = '/gematria/index.html';
  let p = page({ url: now, session: { ...BOY, b3NavTrail: trail([['1', '/word-bank/']]) }, entries: ['hidden:home', 'hidden:word-bank', now], at: 2 }); p.nav.back();
  assert.deepEqual(p.went, ['hidden:word-bank']);
  p = page({ url: now, session: { ...BOY, b3NavTrail: trail([['1', '/word-bank/']]), b3NavLocked: JSON.stringify({ '/word-bank/': Date.now() }) }, entries: ['hidden:home', 'hidden:word-bank', now], at: 2 }); p.nav.back();
  assert.deepEqual(p.went, ['hidden:home'], 'a locked page is still skipped');
  p = page({ url: now, session: { ...BOY, b3NavTrail: trail([['1', '/gematria/']]) }, entries: ['hidden:home', 'hidden:same', now], at: 2 }); p.nav.back();
  assert.deepEqual(p.went, ['hidden:home'], 'the same page is still not the page before');
});
test('Back without the browser\'s page list: only to a page of this site', () => {
  let p = page({ url: '/gematria/index.html', session: BOY, referrer: 'https://x.test/word-bank/index.html' }); p.nav.back();
  assert.deepEqual(p.went, ['history.back']);
  p = page({ url: '/gematria/index.html', session: BOY, referrer: 'https://elsewhere.test/' }); p.nav.back();
  assert.deepEqual(p.went, ['/index.html']);
});
test('the locked screens always have Home', () => {
  assert.match(read('student-lock.js'), /back\.textContent = '🏠 Home'/);
  assert.match(read('game-gate.js'), />🏠 Home<\/a>/);
});
test('no page has its own old home link again', () => {
  const files = execSync('git ls-files "*.html"', { cwd: root }).toString().trim().split('\n')
    .filter(f => !/^(preview-pointer-repair|backup-|e2e|tests|docs|staging|testing|vendor|backend|scripts|auth-hosting|_apps-host)|backup-/.test(f) && fs.existsSync(path.join(root, f)));
  const old = /<a\b[^>]*href="[^"]*"[^>]*>\s*(?:(?:←|&larr;|⬅|&#8962;)\s*(?:Teacher Home|Teacher home|Teacher Center|Principal Home|Home|Fun Torah Tools|SOLS Tools|Main site)|(?:←|&larr;)?\s*Back to (?:SOLS Tools|Fun Torah Tools|games|Learning Island|B3))\s*<\/a>/;
  const bad = files.filter(f => old.test(read(f)) || /back-nav\.js"[^>]*data-label/.test(read(f)));
  assert.deepEqual(bad, [], 'use <span data-b3-nav></span> in the header, or nothing at all');
});
test('every boys\' page and every teacher page loads the pair', () => {
  assert.match(read('game-gate.js'), /back-nav\.js/);
  assert.match(read('teacher-global-controls.js'), /back-nav\.js/);
});

test("My Island on a phone: the top bar wraps, so Back and Home do not push the name under the other buttons", () => {
  const css = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "my-island", "island.css"), "utf8");
  assert.match(css, /@media \(max-width:700px\)\{[^\n]*\.top\{height:auto;[^}]*flex-wrap:wrap/);
});

test("Prize Store: the side menu leaves room at the top for Back and Home (they covered its logo)", () => {
  assert.match(read("student-rewards/teacher.html"), /body:has\(#fttTeacherQuickStrip #b3BackNav\) \.side\{padding-top:84px!important\}/);
});

test("Home on the lock screen works while the page gate's own cover is up too (its taps were swallowed)", () => {
  const gate = read("game-gate.js"), from = gate.indexOf('["click","pointerdown","keydown","submit"].forEach'), block = gate.slice(from, gate.indexOf("});\n", gate.indexOf("},true);", from)) + 3);
  const on = {}, tap = where => { let stopped = false; on.click({ target: { closest: sel => (sel === where ? {} : null) }, preventDefault() { stopped = true; }, stopImmediatePropagation() {} }); return stopped; };
  vm.runInNewContext(block, { overlay: { contains: () => false }, window: {}, document: { addEventListener: (type, fn) => { on[type] = fn; } } });
  assert.equal(tap("#b3StudentLockCover"), false, "Home on the lock screen");
  assert.equal(tap("main"), true, "the page behind stays closed");
});

test("Class Pointer's old header link clean-up never takes the shared Home button (it hid Home on a slow load)", () => {
  const js = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "class-pointer-prototype", "teacher-dashboard.js"), "utf8");
  assert.match(js, /header\?\.querySelector\('a\[href\]:not\(\.b3-nav-btn\)'\)/);
});
