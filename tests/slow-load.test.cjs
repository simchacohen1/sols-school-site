'use strict';
// Slow internet (23 Dec 2026): a game page must never be plain white. It says "Loading…" at once, says when the internet is slow, tries
// again by itself (downloading its files fresh, like Ctrl+F5), and never loops. Activities are covered while they load, and a lost
// connection no longer throws a boy out.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const src = read('domain-redirect.js');
const from = src.indexOf("(function (root) {\n  'use strict';\n  var WORDS_MS"), end = "})(typeof window !== 'undefined' ? window : null);";
const block = src.slice(from, src.indexOf(end, from) + end.length);
const GAME_PAGES = ['multiplayer/index.html', 'multiplayer/game.html', 'multiplayer/playground.html', 'multiplayer/ice.html', 'game-show/player.html'];

// The real code in a small pretend browser with its own clock.
function page(o = {}) {
  let time = 1e6, tick = null, reloads = 0; const fetched = [], errors = [], store = o.store || {};
  const el = tag => {
    const e = { tagName: tag, style: {}, attrs: {}, kids: {}, textContent: '', hidden: false, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, f) { this['on' + t] = f; }, remove() { html.kids = html.kids.filter(k => k !== e); },
      querySelector(s) { return this.kids[s] || (this.kids[s] = el(s)); } };
    return e;
  };
  const html = { classList: { contains: c => c === 'b3-loading' && !!p.loading }, kids: [], appendChild(e) { this.kids.push(e); } };
  const p = { gate: true, loading: false, html, fetched, store, reloads: () => reloads };
  const document = { documentElement: html, readyState: 'loading', createElement: el, getElementById: id => (id === 'b3-gate-hide-style' && p.gate ? {} : null), addEventListener: (t, f) => { if (t === 'error') errors.push(f); },
    querySelectorAll: () => [{ src: 'https://sols.tools/multiplayer/game.js?v=1' }, { src: 'https://sols.tools/vendor/firebase/x.js' }, { src: 'https://other.example/x.js' }] };
  class Clock extends Date { static now() { return time; } }
  const w = { document, Date: Clock, Promise, JSON, Array, String, setInterval: f => { tick = f; return 1; }, clearInterval: () => { tick = null; }, setTimeout: () => 0,
    sessionStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } }, location: { origin: 'https://sols.tools', reload: () => { reloads++; } },
    fetch: async (u, opt) => { fetched.push([u, opt.cache]); return { text: async () => '' }; } };
  w.window = w; w.top = w.self = w;
  if (o.framed) w.top = {};
  vm.runInNewContext(block, w);
  return Object.assign(p, { document, w, pass(ms) { for (const end = time + ms; time < end;) { time += 150; if (tick) tick(); } }, box: () => html.kids[0], words: () => html.kids[0] && html.kids[0].querySelector('[data-words]').textContent,
    button: () => html.kids[0].querySelector('button'), fail: target => errors.forEach(f => f({ target })), settle: () => new Promise(r => setImmediate(r)) });
}
const script = (s, x = {}) => ({ tagName: 'SCRIPT', src: s, async: false, getAttribute: () => null, ...x });

test('a blank page gets a spinner, then "Loading…", then "slow", then Try again; it goes away when the page shows', () => {
  const p = page(); p.w.B3SlowLoad.show();
  assert.equal(p.words(), '', 'the first moment has no words, so a fast page does not flash them');
  p.pass(1050); assert.equal(p.words(), 'Loading…');
  p.pass(6000); assert.match(p.words(), /internet is slow/); assert.equal(p.button().hidden, true);
  p.pass(6000); assert.equal(p.button().hidden, false);
  p.document.readyState = 'complete'; p.gate = false; p.pass(300);
  assert.equal(p.box(), undefined); assert.equal(p.reloads(), 0);
});
test('a script of the page that never arrived: it tries again by itself with fresh files, at most twice', async () => {
  const store = {};
  for (let i = 1; i <= 3; i++) {
    const p = page({ store }); p.fail(script('https://sols.tools/multiplayer/game.js?v=1'));
    p.document.readyState = 'complete'; p.gate = false; p.pass(300); await p.settle();
    assert.equal(p.reloads(), i <= 2 ? 1 : 0, 'try ' + i);
    if (i === 1) assert.deepEqual(p.fetched, [['https://sols.tools/multiplayer/game.js?v=1', 'reload']], 'past the saved copy; Firebase and other websites are left alone');
  }
});
test('a page where nothing arrives for a long time tries again; a page only waiting for the open/closed check does not', async () => {
  const p = page(); p.w.B3SlowLoad.show(); p.pass(46000); await p.settle(); assert.equal(p.reloads(), 1);
  const q = page(); q.document.readyState = 'complete'; q.pass(60000); await q.settle(); assert.equal(q.reloads(), 0);
});
test('scripts with their own fallback, extra scripts and other websites never cause a reload', () => {
  const { countsAsMissing } = page().w.B3SlowLoad, at = 'https://sols.tools';
  assert.equal(countsAsMissing(script(at + '/a.js'), at), true);
  assert.equal(countsAsMissing(script(at + '/a.js', { async: true }), at), false);
  assert.equal(countsAsMissing(script(at + '/a.js', { getAttribute: k => (k === 'onerror' ? 'x()' : null) }), at), false);
  assert.equal(countsAsMissing(script(at + '/vendor/firebase/a.js'), at), false);
  assert.equal(countsAsMissing(script('https://fonts.example/a.js'), at), false);
});
test('inside a frame it does nothing', () => { const p = page({ framed: true }); p.w.B3SlowLoad.show(); p.pass(3000); assert.equal(p.box(), undefined); });

for (const f of GAME_PAGES) test(f + ': "Loading…" comes first, before any other script can keep the screen white', () => {
  const t = read(f), head = t.slice(0, t.indexOf('</head>')), body = t.slice(t.indexOf('<body'));
  const blocking = (head.match(/<script\b[^>]*\bsrc="[^"]+"[^>]*>/g) || []).filter(s => !/domain-redirect\.js|b3-loading\.js/.test(s));
  assert.deepEqual(blocking, [], 'scripts belong in <body>, after the Loading screen');
  assert.match(body, /^<body[^>]*>\n<script>window\.B3SlowLoad&&B3SlowLoad\.show\(\);<\/script>/);
  assert.match(body, /fresh-page\.js\?v=[^"]+" data-once="1"/, 'a new version is picked up without Ctrl+F5');
});
test('activities and lab tools: "Loading…" until the file is there; a lost connection covers it, it does not close it', () => {
  for (const f of ['class-activities/view.html', 'labs/view.html']) {
    const t = read(f);
    assert.match(t, /B3SlowLoad\.show\(\)/); assert.match(t, /waitForFrame\(frame\);\n\s*frame\.src = u\.href;/, f);
    assert.match(t, /if \(lost >= (MAX_LOST|5)\) cover\(true\);/, f);
    assert.doesNotMatch(t, /closed because the connection was lost/, f);
    assert.match(t, /d\.open === false\) \{ close\(/, f + ': the teacher closing it still closes it');
  }
});
test('the home button waits for the whole page, so it stays at the bottom although the scripts are in <body>', () => {
  const g = read('game-gate.js');
  assert.match(g, /if \(document\.readyState !== "loading"\) setupHomeButton\(\);/);
  assert.doesNotMatch(g, /if \(document\.body\) setupHomeButton/);
});
