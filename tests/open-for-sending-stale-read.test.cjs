'use strict';
// LIVE BUG (Dec 10 2026): in Rashi Letters, locking Rashi 3 also locked Rashi 4 (and Rashi 1).
// Cause: after a save the lock buttons said "not busy" BEFORE re-reading from the server. A tap in that gap ("Open up to
// here") was shown at once, then the slow re-read of the OLDER state came back and painted Rashi 1, 3 and 4 locked again.
// This test drives the real module on a small fake page with a fake server whose reads can be held back.
const test = require('node:test');
const assert = require('node:assert/strict');

/* ---------- a tiny fake page: just what shared/open-for-sending-ui.js touches ---------- */
function makeEl(tag) {
  const el = {
    tagName: tag, children: [], attrs: {}, parent: null, textContent: '', title: '', className: '',
    classList: {
      set: new Set(),
      add(c) { this.set.add(c); },
      toggle(c, on) { if (on) this.set.add(c); else this.set.delete(c); },
      contains(c) { return this.set.has(c); }
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    hasAttribute(k) { return k in this.attrs; },
    appendChild(c) { c.parent = this; this.children.push(c); return c; },
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(x => x !== this); },
    get firstChild() { return this.children[0]; },
    get lastChild() { return this.children[this.children.length - 1]; },
    contains(x) { for (let n = x; n; n = n.parent) if (n === this) return true; return false; },
    closest(sel) { const m = /^\[([\w-]+)\]$/.exec(sel); for (let n = this; n; n = n.parent) if (m && n.hasAttribute && n.hasAttribute(m[1])) return n; return null; },
    querySelector(sel) { const m = /\.([\w-]+)$/.exec(sel); return (m && this.children.find(c => String(c.className).split(' ').includes(m[1]))) || null; },
    addEventListener() {},
    set innerHTML(html) { // the module only builds the two per-item controls this way
      this.children = [];
      for (const m of String(html).matchAll(/data-ofs-act="(\w+)"/g)) { const s = makeEl('span'); s.setAttribute('data-ofs-act', m[1]); this.appendChild(s); }
    },
    get innerHTML() { return ''; }
  };
  return el;
}
const listeners = {};
const doc = {
  head: makeEl('head'),
  getElementById: () => null,
  createElement: makeEl,
  addEventListener(type, fn) { listeners[type] = fn; },
  removeEventListener() {}
};
globalThis.self = { document: doc };
delete require.cache[require.resolve('../shared/open-for-sending-ui.js')];
const ui = require('../shared/open-for-sending-ui.js');
delete globalThis.self;

/* ---------- a fake server: changes apply at once, each read can be held back ---------- */
function fakeServer() {
  const items = new Set();
  const heldReads = [];
  let holdReads = false;
  const call = async (action, fields) => {
    if (action === 'submissionOpenChange') {
      if (fields.op === 'open') items.add(fields.rule); else if (fields.op === 'close') items.delete(fields.rule);
      return { ok: true };
    }
    const snapshot = () => ({ all: false, rules: [...items], students: {} });
    if (!holdReads) return snapshot();
    return new Promise(resolve => heldReads.push(() => resolve(snapshot())));
  };
  return { call, items, heldReads, hold(on) { holdReads = on; } };
}
const tick = () => new Promise(r => setTimeout(r, 0));
async function settle() { for (let i = 0; i < 20; i++) await tick(); }

test('regression: a slow re-read never puts back what was just opened (locking Rashi 3 must not lock Rashi 4)', async () => {
  const server = fakeServer();
  const rules = [1, 2, 3, 4, 5].map(n => 'r:vayeira-18-' + n);
  const rows = rules.map(rule => ({ el: makeEl('div'), rule }));
  ui.create({ mode: 'teacher', classId: 'T', className: 'T', call: server.call, getItems: () => rows, universe: () => rules, controlStyle: 'wide' });
  await settle();
  const state = i => rows[i].el.getAttribute('data-ofs');
  const tap = (i, act) => listeners.click({
    target: rows[i].el.children.find(c => c.hasAttribute('data-ofs-ctl')).children.find(c => c.getAttribute('data-ofs-act') === act),
    preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}
  });
  assert.deepEqual(rules.map((_, i) => state(i)), ['locked', 'locked', 'locked', 'locked', 'locked']);

  // 1. One tap opens Rashi 2. Its save finishes but the re-read after it is slow.
  server.hold(true);
  tap(1, 'toggle');
  await settle();
  assert.equal(server.heldReads.length, 1, 'the re-read after opening Rashi 2 is waiting');
  // 2. While that re-read is still out, "Open up to here" on Rashi 4.
  tap(3, 'upto');
  await settle();
  // 3. The OLD re-read (only Rashi 2 open) comes back now. It must not leave Rashi 1, 3 and 4 locked.
  server.heldReads.shift()();
  await settle();
  assert.deepEqual([0, 1, 2, 3].map(state), ['open', 'open', 'open', 'open'], 'an old re-read must not undo what was just shown');
  assert.equal(state(4), 'locked');
  server.hold(false);
  while (server.heldReads.length) server.heldReads.shift()();
  await settle();
  assert.deepEqual([...server.items].sort(), rules.slice(0, 4));

  // 4. One tap closes Rashi 3 only: Rashi 2 and Rashi 4 stay open.
  tap(2, 'toggle');
  await settle();
  assert.deepEqual(rules.map((_, i) => state(i)), ['open', 'open', 'locked', 'open', 'locked']);
  assert.deepEqual([...server.items].sort(), ['r:vayeira-18-1', 'r:vayeira-18-2', 'r:vayeira-18-4']);
});

test('regression: the lock buttons stay busy until the re-read is back (a tap in between waits its turn)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'shared', 'open-for-sending-ui.js'), 'utf8');
  assert.match(src, /await refresh\(\); S\.busy = false;/, 'busy must be cleared only after the re-read');
  assert.doesNotMatch(src, /S\.busy = false; await refresh\(\)/, 'clearing busy before the re-read lets an old read undo a new tap');
  assert.match(src, /if \(shownAtStart !== S\.shown\) return;/, 'a read older than the last shown change is thrown away');
});
