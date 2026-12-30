'use strict';
// Report a bug: the browser side (pure parts). Passwords and typed text are never captured, only the last minute of
// taps is kept, the report has no query strings, the button finds a free spot, and every page gets the button through
// the one shared loader. The real-browser checks (screenshot, no overlap, sending) are in e2e/report-bug-button.spec.ts.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const R = require('../report-bug.js');
const S = require('../report-bug-shot.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// A tiny stand-in for a page element.
function fake(tag, attrs = {}, text = '', parent = null) {
  const el = {
    tagName: tag.toUpperCase(), id: attrs.id || '', type: attrs.type, textContent: text, parentElement: parent,
    getAttribute: n => (n in attrs ? attrs[n] : null), hasAttribute: n => n in attrs
  };
  return el;
}

test('password fields and fields named like passwords are private; ordinary fields are not', () => {
  assert.equal(R.isSensitiveField(fake('input', { type: 'password' })), true);
  assert.equal(R.isSensitiveField(fake('input', { type: 'text', name: 'student-passcode' })), true);
  assert.equal(R.isSensitiveField(fake('input', { type: 'text', placeholder: 'Your PIN' })), true);
  assert.equal(R.isSensitiveField(fake('input', { type: 'text', autocomplete: 'one-time-code' })), true);
  assert.equal(R.isSensitiveField(fake('input', { type: 'text', 'data-private': '' })), true);
  assert.equal(R.isSensitiveField(fake('input', { type: 'text', name: 'answer' })), false);
  assert.equal(R.isSensitiveField(fake('button', {}, 'Go')), false);
  assert.ok(S._sensitive.test('passcode') && S._sensitive.test('Password') && !S._sensitive.test('answer'));
});

test('what was tapped is described in a few words, and never includes typed text', () => {
  const btn = fake('button', { id: 'go' }, 'Start the game');
  assert.equal(R.describeTarget(btn), 'button#go');
  const span = fake('span', {}, 'inner', btn);
  assert.match(R.describeTarget(span), /^button#go/);
  const field = fake('input', { type: 'text', name: 'answer' }, 'typed words here');
  assert.ok(!R.describeTarget(field).includes('typed words'));
  const pw = fake('input', { type: 'password' }, 'hunter2');
  assert.ok(!R.describeTarget(pw).includes('hunter2'));
  assert.match(R.describeTarget(pw), /private field/);
});

test('addresses lose their query string and hash', () => {
  assert.equal(R.cleanUrl('https://sols.tools/chavrusa/index.html?ticket=SECRET#x'), '/chavrusa/index.html');
  assert.equal(R.cleanUrl('/a/b.html?passcode=1234'), '/a/b.html');
  assert.ok(!R.cleanUrl('https://example.com/x?token=abc').includes('token'));
});

test('only the last minute of taps is kept, newest last, and the lists stay small', () => {
  const now = 1_000_000;
  const clicks = [{ at: now - 90_000, what: 'old', path: '/' }, { at: now - 50_000, what: 'a', path: '/' }, { at: now - 1000, what: 'b', path: '/' }];
  const report = R.buildReport({ now, clicks, errors: [], requests: [], href: 'https://sols.tools/x.html?q=1', title: 'T', hasShot: true });
  assert.deepEqual(report.clicks.map(c => c.what), ['a', 'b']);
  assert.deepEqual(report.clicks.map(c => c.t), [50, 1]);
  assert.equal(report.page.path, '/x.html');
  assert.equal(report.screenshotMissing, false);
  assert.equal(R.buildReport({ now, clicks: [], errors: [], requests: [], href: '/', hasShot: false }).screenshotMissing, true);
  const list = [];
  for (let i = 0; i < 500; i += 1) R.push(list, { at: now, what: String(i) }, 40);
  assert.ok(list.length <= 80);
});

test('a class hint is kept only when it looks like a class id; the report has no sign-in fields at all', () => {
  const ok = R.buildReport({ now: 1, clicks: [], errors: [], requests: [], href: '/', classHint: 'TEST-ALEF', hasShot: true });
  assert.equal(ok.classHint, 'TEST-ALEF');
  assert.equal(R.buildReport({ now: 1, clicks: [], errors: [], requests: [], href: '/', classHint: '<script>', hasShot: true }).classHint, '');
  assert.deepEqual(Object.keys(ok).sort(), ['classHint', 'clicks', 'errors', 'lang', 'page', 'reason', 'requests', 'screenshotMissing', 'ua', 'viewport']);
});

test('the button takes the first free spot, then a compact one, and gives up (keyboard shortcut) when none is free', () => {
  const sizes = [{ w: 104, h: 26 }, { w: 30, h: 30, compact: true }];
  assert.deepEqual(R.pickSpot(1366, 657, sizes, () => true), { x: 8, y: 657 - 26 - 8, w: 104, h: 26, compact: false });
  const blockedLeft = (x) => x > 200;
  assert.ok(R.pickSpot(1366, 657, sizes, blockedLeft).x > 200);
  const onlyCompact = (x, y, w) => w === 30;
  assert.equal(R.pickSpot(1366, 657, sizes, onlyCompact).compact, true);
  assert.equal(R.pickSpot(1366, 657, sizes, () => false), null);
});

test('every page gets the button through the one shared loader, which skips frames, Guest Mode and opted-out pages', () => {
  const loader = read('domain-redirect.js');
  assert.match(loader, /\/report-bug\.js\?v=/);
  assert.match(loader, /window\.top !== window\.self/);
  const widget = read('report-bug.js');
  assert.match(widget, /data-no-report-bug/);
  assert.match(widget, /b3Games_guest/);
  assert.match(widget, /top !== win\.self/);
  assert.match(widget, /@media print/);
});

test('the widget never listens to key presses for content and never reads field values', () => {
  const widget = read('report-bug.js');
  // The only key listeners are Escape in the box and the Alt+Shift+B shortcut.
  const keys = widget.match(/addEventListener\('key\w+'/g) || [];
  assert.equal(keys.length, 2);
  assert.ok(!/\.value\b/.test(widget.replace(/\/\*[\s\S]*?\*\//g, '')), 'report-bug.js must not read any field value');
  assert.match(read('report-bug-shot.js'), /sensitiveField\(node\)/);
});

test('the function address is the production one in source (the staging build rewrites it) and every page-facing file parses', () => {
  assert.equal(R.FUNCTION_URL, 'https://us-central1-b3-games.cloudfunctions.net/bugReport');
  assert.match(read('bug-reports/index.html'), /us-central1-b3-games\.cloudfunctions\.net\/bugReport/);
});

test('the inbox is registered for teachers and the owner', () => {
  assert.match(read('shared/home-tool-registry.js'), /id:"bug-reports"[^}]*audiences:\["admin","teacher"\]/);
  assert.match(read('owner-sidebar.js'), /id: 'bug-reports'/);
  assert.match(read('tests/student-lock-pages.manifest.cjs'), /"bug-reports\/index\.html"/);
});

test('the tiny student sharing window opts out (its tests expect only the sharing buttons)', () => {
  assert.match(read('class-pointer-prototype/student-share-window.html').split('\n')[1], /<html[^>]*data-no-report-bug/);
});

test('a place check that is due sooner is never pushed back by other page changes (the button must not stay on "Edit home" after a resize)', () => {
  const src = read('report-bug.js'), fn = src.slice(src.indexOf('  var placeDue = 0;'), src.indexOf('  var CSS = '));
  let now = 0; const set = [], cleared = [];
  const win = { setTimeout: (f, d) => { set.push(now + d); return set.length; }, clearTimeout: id => cleared.push(id) };
  const s = new Function('win', 'Date', 'place', 'var placeTimer = 0;' + fn + 'return schedulePlace;')(win, { now: () => now }, () => {});
  s(100); now = 50; s(300); s(300);
  assert.deepEqual([set, cleared], [[100], []], 'the resize check still runs at 100 ms');
  s(10);
  assert.deepEqual([set, cleared], [[100, 60], [1]], 'a sooner one takes over');
});

test('a tap never records visible text, aria-label or title (they carry names): only kind, id and type/role', () => {
  const ask = fake('button', { id: 'askShare', 'aria-label': 'Ask Moshe Levi to share his screen', title: 'Moshe Levi' }, 'Ask Moshe Levi to share');
  assert.equal(R.describeTarget(ask), 'button#askShare');
  const greet = fake('div', {}, 'Hi, Moshe Levi! Here is what you have');
  assert.equal(R.describeTarget(greet), 'div');
  const tab = fake('div', { role: 'tab', 'aria-label': 'Moshe Levi' }, 'Moshe Levi');
  assert.equal(R.describeTarget(tab), 'div[role=tab]');
  const name = fake('input', { id: 'studentNameInput', type: 'text' }, 'Moshe');
  assert.equal(R.describeTarget(name), 'input#studentNameInput[text]');
  const odd = fake('a', { id: 'x "Moshe Levi"' }, 'Moshe Levi');
  assert.equal(R.describeTarget(odd), 'a');
});

test('REGRESSION: while the access check hides the page, the button picks no spot (every spot looked free, and it landed on the home button)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'report-bug.js'), 'utf8').replace(/\r\n/g, '\n');
  const a = src.indexOf('  function place() {'), body = src.slice(a, src.indexOf('\n  }\n', a) + 4), again = [], picked = [];
  let visibility = 'hidden';
  const place = new Function('win', 'doc', 'schedulePlace', 'pickSpot', `const noticeBox=()=>null,floorFor=(b,vh)=>vh;let placeTimer=0,dialogOpen=false,spot=null,textRectCache=null;let student=false;const SIZES=[],STUDENT_SIZES=[],PAIR=0,PAIR_COMPACT=0,ideaBtn={style:{}},isFree=()=>true,btn={},root_={style:{}},allowed=()=>true;${body}return place;`)(
    { getComputedStyle: () => ({ visibility }), innerWidth: 1366, innerHeight: 768 }, { documentElement: {} }, ms => again.push(ms), () => { picked.push(1); return { x: 1, y: 1, w: 9, h: 9 }; });
  place(); assert.deepEqual([again.length, picked.length], [1, 0]);
  visibility = 'visible'; place(); assert.deepEqual([again.length, picked.length], [1, 1]);
});
test('while a page is settling the button looks for a free corner again at least four times a second', () => {
  const s = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'report-bug.js'), 'utf8');
  const every = Number(/SETTLE_EVERY_MS = (\d+)/.exec(s)[1]), until = Number(/SETTLE_MS = (\d+)/.exec(s)[1]);
  assert.ok(every <= 250); assert.ok(until >= 5000);
  assert.match(s, /at <= SETTLE_MS; at \+= SETTLE_EVERY_MS\) win\.setTimeout\(place, at\)/);
  assert.match(s, /ResizeObserver\(function \(\) \{ schedulePlace/);
});

test('REGRESSION #1587: the buttons keep clear of the boy\'s permanent line, which lets clicks through and so is not found by a hit test', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'report-bug.js'), 'utf8').replace(/\r\n/g, '\n');
  const helpers = src.slice(src.indexOf('  function noticeBox() {'), src.indexOf('  function isFree('));
  const { touches, floorFor } = new Function('doc', helpers + 'return { touches, floorFor };')({});
  const pair = [{ w: 264, h: 26 }];
  for (const [vw, vh, width] of [[1366, 768, 438], [1024, 768, 438], [900, 700, 438], [390, 740, 358], [320, 600, 300]]) {
    const line = { left: (vw - width) / 2, right: (vw + width) / 2, top: vh - 24, bottom: vh - 2 };
    const floor = floorFor(line, vh, 264);
    const at = R.pickSpot(vw, floor, pair, (x, y, w, h) => !touches(line, x, y, w, h));
    assert.ok(at && !touches(line, at.x, at.y, at.w, at.h), `${vw} px: clear of the line`);
    assert.ok(at.y + at.h <= vh && at.y + at.h >= vh - 34, `${vw} px: still at the bottom, not in the middle of his work`);
  }
  assert.equal(floorFor(null, 768, 264), 768, 'no line (a teacher): nothing changes');
  assert.match(src, /function isFree\(x, y, w, h\) \{\n    if \(touches\(noticeBox\(\), x, y, w, h\)\) return false;/);
});
