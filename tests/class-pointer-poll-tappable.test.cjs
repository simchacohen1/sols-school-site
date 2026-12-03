const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const dir = __dirname + '/../class-pointer-prototype/';
const read = f => fs.readFileSync(dir + f, 'utf8');
const Core = require(dir + 'poll-core.js');

// A tiny fake page: just enough DOM for the student's poll dialog. Records where the dialog lives and whether it is open/modal.
function page({ embedded = true, hasStage = false, throwModal = false } = {}) {
  const log = [];
  function node(tag) {
    const n = { tagName: String(tag).toUpperCase(), children: [], parentElement: null, style: {}, dataset: {}, nodeType: 1, listeners: {}, attrs: {},
      classList: { s: new Set(), add(c) { this.s.add(c) }, remove(c) { this.s.delete(c) }, toggle(c, on) { on ? this.s.add(c) : this.s.delete(c) }, contains(c) { return this.s.has(c) } },
      set className(v) { this.classList.s = new Set(String(v).split(/\s+/).filter(Boolean)) }, get className() { return [...this.classList.s].join(' ') },
      append(...c) { for (const x of c) { if (typeof x === 'object') { x.parentElement?.children.splice(x.parentElement.children.indexOf(x), 1); x.parentElement = n; n.children.push(x) } } },
      appendChild(c) { n.append(c); return c },
      replaceChildren(...c) { n.children = []; n.append(...c) },
      setAttribute(k, v) { n.attrs[k] = v }, removeAttribute(k) { delete n.attrs[k] },
      addEventListener(t, f) { (n.listeners[t] = n.listeners[t] || []).push(f) },
      querySelector() { return null }, querySelectorAll() { return [] }, focus() { }, remove() { }, textContent: '', inert: false,
      get isConnected() { let p = n; while (p.parentElement) p = p.parentElement; return p === doc.documentElement || p === doc.body }
    };
    if (tag === 'dialog') {
      n.open = false; n.modal = false;
      n.showModal = () => { if (throwModal) throw new Error('InvalidStateError'); n.open = true; n.modal = true; log.push('showModal@' + (n.parentElement?.id || n.parentElement?.tagName)) };
      n.show = () => { n.open = true; n.modal = false; log.push('show@' + (n.parentElement?.id || n.parentElement?.tagName)) };
      n.close = () => { n.open = false; n.modal = false };
    }
    return n;
  }
  const body = node('body'), stage = node('div'); stage.id = 'stage';
  const docListeners = {};
  const doc = {
    body, documentElement: body, head: node('head'), fullscreenElement: null, currentScript: { src: 'https://sols.tools/class-pointer-prototype/poll.js' },
    createElement: node, getElementById: id => (id === 'stage' && hasStage ? stage : null),
    addEventListener(t, f) { (docListeners[t] = docListeners[t] || []).push(f) },
    fire(t) { for (const f of docListeners[t] || []) f({}) }
  };
  if (hasStage) body.append(stage);
  const bridge = { isTeacher: false, embedded, send() { }, sendTeacher() { return true }, members: () => new Map(), presence: () => new Map(), started: () => true, owner: () => 'x', sharing: () => false, status() { } };
  const sandbox = { window: { ClassPointerBridge: bridge, ClassPointerPollCore: Core, addEventListener() { } }, document: doc, setTimeout, clearTimeout, setInterval, clearInterval, URL, console, Date };
  sandbox.window.document = doc;
  vm.createContext(sandbox);
  vm.runInContext(read('poll.js'), sandbox);
  const sent = c => { const p = Core.create('thumbs', 'Pick one', [], 'p-' + c); return { ...Core.view(p, 'a'), type: 'poll-state' } };
  return { doc, body, stage, log, api: sandbox.window.ClassPointerPoll, message: sent, dialog: () => (hasStage && !embedded ? stage : body).children.find(c => c.tagName === 'DIALOG') || (function find(n) { for (const c of n.children) { if (c.tagName === 'DIALOG') return c; const f = find(c); if (f) return f } })(body) };
}

test('a poll that needs an answer opens as a modal dialog on the boy’s page and is not inert', () => {
  const p = page();
  assert.equal(p.api.fromTeacher(p.message(1)), true);
  const d = p.dialog();
  assert.equal(d.open, true); assert.equal(d.modal, true); assert.equal(d.inert, false);
});

test('a refused modal (browser error) still shows the poll as a fixed card instead of nothing', () => {
  const p = page({ throwModal: true });
  p.api.fromTeacher(p.message(2));
  const d = p.dialog();
  assert.equal(d.open || d.attrs.open !== undefined, true, 'the poll is shown');
  assert.equal(d.classList.contains('cp-poll-forced'), true);
});

test('going full screen moves the poll INTO the full-screen element and opens it again on top; leaving puts it back', () => {
  const p = page({ embedded: false, hasStage: true });
  p.api.fromTeacher(p.message(3));
  const d = p.dialog();
  assert.equal(d.parentElement, p.stage);
  const full = p.doc.createElement('section'); full.id = 'lessonFull'; p.body.append(full);
  p.doc.fullscreenElement = full;
  p.doc.fire('fullscreenchange');
  assert.equal(d.parentElement, full, 'inside the full-screen element');
  assert.equal(d.open && d.modal, true, 'opened again as a modal so it is on top');
  p.doc.fullscreenElement = null;
  p.doc.fire('fullscreenchange');
  assert.equal(d.parentElement, p.stage, 'back on the stage');
  assert.equal(d.open && d.modal, true);
});

test('a video as the full-screen element cannot hold the poll: it stays on the page', () => {
  const p = page();
  p.api.fromTeacher(p.message(4));
  const v = p.doc.createElement('video'); p.body.append(v); p.doc.fullscreenElement = v;
  p.doc.fire('fullscreenchange');
  assert.equal(p.dialog().parentElement, p.body);
});

test('the poll style keeps answers tappable and the card on the screen (no fixed height, touch friendly, own cap on height, corner card unchanged)', () => {
  const css = read('poll.css');
  assert.match(css, /\.cp-poll:not\(\.cp-poll-mini\)\{max-height:calc\(100vh - 16px\);max-height:calc\(100dvh - 16px\)\}/);
  assert.match(css, /\.cp-poll button,\.cp-poll input,\.cp-poll select\{touch-action:manipulation;pointer-events:auto\}/);
  assert.match(css, /\.cp-poll-forced\{position:fixed;inset:0;margin:auto/);
  assert.match(css, /\.cp-poll-mini\{position:fixed;inset:auto auto 16px 16px;margin:0;width:min\(340px,92vw\);max-height:60vh/);
});

test('the boy’s lesson picture lays the pointer and drawings out again when the teacher’s picture changes size or the window changes', () => {
  const share = read('activity-share.js');
  assert.match(share, /lessonVideo\.addEventListener\('resize',renderLessonMarks\)/);
  assert.match(share, /window\.addEventListener\('resize',renderLessonMarks\)/);
  assert.match(share, /lessonVideo\.addEventListener\('loadedmetadata',renderLessonMarks\)/);
  assert.match(share, /new ResizeObserver\(renderLessonMarks\)\.observe\(lessonStage\)/);
  // The overlay itself always fills the boy's own screen, whatever the teacher does.
  assert.match(share, /lessonOverlay\.style\.cssText='position:fixed;inset:0;/);
  assert.match(share, /lessonVideo\.style\.cssText='display:block;position:absolute;inset:0;width:100%;height:100%;object-fit:contain/);
});
