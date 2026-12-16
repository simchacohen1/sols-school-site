'use strict';
// Monday 14 Dec 2026 (ET): a boy put his House away by mistake ("deleted"), and My Island flashed on the screen while it was closed.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const js = read('my-island/island.js');
const part = (from, to) => { const a = js.indexOf(from), b = js.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return js.slice(a, b); };

function dialogPage(answer) {
  const els = {}, $ = id => els[id] = els[id] || { id, textContent: '', innerHTML: '', focus() { els.focused = id; } };
  $('confirm').showModal = function () { this.shown = true; this.returnValue = answer; setTimeout(() => this.onclose(), 0); };
  const state = { balance: 900, island: { items: { i1: { itemId: 'house', level: 2 } } } };
  const api = new Function('$', 'state', 'item', 'pictureFor', part('  function confirmBuy(', '  async function spend(') + 'return { confirmBuy, confirmAway };')($, state, id => ({ id, name: 'House' }), () => '<svg/>');
  return { api, els };
}
test('Put away asks "Are you sure?", says he keeps it, and only Yes does it', async () => {
  let p = dialogPage('no'); assert.equal(await p.api.confirmAway('i1'), false);
  assert.match(p.els.confirmQ.textContent, /Are you sure you want to put away your House\?/);
  assert.match(p.els.confirmLeft.textContent, /You keep it/); assert.equal(p.els.confirmYes.textContent, 'Yes, put it away');
  assert.equal(p.els.focused, 'confirmNo', 'Enter pressed by accident keeps the building');
  p = dialogPage('yes'); assert.equal(await p.api.confirmAway('i1'), true);
  // The same box for buying says its own words again.
  assert.equal(await p.api.confirmBuy('', 'Buy House for 400 🪙?', 400), true);
  assert.equal(p.els.confirmYes.textContent, 'Yes, buy it'); assert.match(p.els.confirmLeft.textContent, /500 coins left/);
  assert.doesNotMatch(js, /'away'\) place\(/, 'the button never puts away without asking');
});

test('the island stays behind its loading screen until the teacher\'s locks are known', async () => {
  assert.ok(js.indexOf('await locksKnown();') > js.indexOf('await reload();\n        await') - 1 && js.indexOf('await locksKnown();') < js.indexOf("$('loading').hidden = true;"));
  const window = { B3StudentLock: { ready: false } }; let done = false;
  const locksKnown = new Function('window', part('  function locksKnown()', '  // ---------- start') + 'return locksKnown;')(window);
  const wait = locksKnown().then(() => { done = true; });
  await new Promise(r => setTimeout(r, 250)); assert.equal(done, false);
  window.B3StudentLock.ready = true; await wait; assert.equal(done, true);
  delete window.B3StudentLock; await locksKnown(); // no lock script: nothing to wait for
  // Only a real answer counts. On staging a refused first read was taken as one, and the island showed for 3 seconds until the next try.
  const lock = read('student-lock.js'); assert.match(lock, /get ready\(\) \{ return locksRead; \}/);
  const refused = lock.slice(lock.indexOf('  function attachLive(cid)'), lock.indexOf('  function refreshLocks()'));
  assert.match(refused, /readFailed = true/); assert.doesNotMatch(refused, /locksRead/);
});

test('the loading screen is drawn on top of the island and hides it', () => {
  // Staging 15 Dec 2026: the buildings and the boy (z-index 100 and more) were drawn over "Loading your island…".
  const rule = read('my-island/island.css').match(/\n\.loading\{[^}]*\}/)[0];
  assert.ok(Number(/z-index:(\d+)/.exec(rule)[1]) >= 100000); assert.match(rule, /background:#0f6fc6/);
});

test('no pop-up of the island opens on top of the closed page', () => {
  const found = {}, document = { getElementById: id => found[id] || null };
  const covered = new Function('document', part('  function pageCovered()', '  function watchCover()') + 'return pageCovered;')(document);
  assert.equal(covered(), false); found['b3-gate-overlay'] = {}; assert.equal(covered(), true);
  delete found['b3-gate-overlay']; found.b3StudentLockCover = { hidden: true }; assert.equal(covered(), false);
  found.b3StudentLockCover.hidden = false; assert.equal(covered(), true);
  assert.match(js, /function maybeCelebrate\(\) \{\n    if \(pageCovered\(\)\) return;/);
});

test('Add to Gallery can not float over the island: outside the shop header it does not show', () => {
  assert.match(read('my-island/island.css'), /#fttGalleryShareButton:not\(\.ftt-gallery-inline\)\{display:none!important\}/);
});
