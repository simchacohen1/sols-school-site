'use strict';
// Monday 14 Dec 2026: after the teacher pressed Stop, a shown boy's screen stayed on another boy's page; and "Send to students" with a
// PDF open did not send that PDF (it offered "This whiteboard", or only opened the library list).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'class-pointer-prototype', f), 'utf8').replace(/\r\n/g, '\n');
const wait = ms => new Promise(r => setTimeout(r, ms));
function el(tag) {
  const set = new Set();
  return { tagName: tag, children: [], style: {}, attrs: {}, textContent: '', classList: { add: x => set.add(x), remove: x => set.delete(x), contains: x => set.has(x) },
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener() {}, getClientRects: () => [], append(...c) { c.forEach(x => this.appendChild(x)); }, replaceChildren() { this.children = []; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }, remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(x => x !== this); this.parentNode = null; } };
}
function teacher() {
  let now = 1e6, tick = null; const sent = [], presence = new Map();
  class D extends Date { static now() { return now; } }
  const window = { ClassPointerBridge: { presence: () => presence, send: (c, m) => sent.push([c.peer, m]), status() {} }, addEventListener() {} };
  vm.runInNewContext(read('teacher-present.js'), { window, document: { createElement: el }, Date: D, setInterval: f => { tick = f; return 1; }, clearInterval: () => { tick = null; }, console });
  return { P: window.ClassPointerPresent, sent, add: (id, name) => { const p = { id, studentId: id, name, admitted: true, presence: true, connection: { open: true, peer: id, dataChannel: { bufferedAmount: 0 } } }; presence.set(id, p); return p; },
    pass: ms => { for (let i = 0; i < ms; i += 5000) { now += 5000; tick && tick(); } }, running: () => !!tick, to: (id, type) => sent.filter(([p, m]) => p === id && m.type === type).map(x => x[1]) };
}
function boy() {
  const html = el('html'), window = { ClassPointerLiveMirror: { attach() {}, fromStudent() {}, forget() {}, ready: () => true }, addEventListener() {} };
  const timers = [];
  vm.runInNewContext(read('student-present.js'), { window, document: { currentScript: { src: 'https://sols.tools/x/student-present.js' }, documentElement: html, head: el('head'), createElement: el, querySelector: () => null }, URL, Date, console,
    setTimeout: (f, ms) => { timers.push({ f, ms, on: true }); return timers.length; }, clearTimeout: i => { if (timers[i - 1]) timers[i - 1].on = false; }, setInterval: () => 1, clearInterval() {} });
  const api = window.ClassPointerPresentStudent; api.connect(() => true);
  return { say: m => api.message(m, () => true), shown: () => html.children.some(c => c.id === 'fttPresentOverlay'), state: api.state, silence: () => timers.filter(t => t.on && t.ms === 20000).forEach(t => t.f()) };
}

test('Stop is repeated for a minute, and told to a boy who was reconnecting when it was pressed', () => {
  const t = teacher(), a = t.add('a', 'Avi'), b = t.add('b', 'Beni');
  t.P.start(a); const token = t.to('b', 'present-start')[0].token; assert.ok(token);
  b.connection.open = false; t.P.stop(); assert.equal(t.to('b', 'present-stop').length, 0);
  b.connection.open = true; t.P.joined();
  assert.equal(t.to('b', 'present-stop')[0].token, token);
  t.pass(10000); assert.ok(t.to('b', 'present-stop').length >= 3);
  t.pass(70000); const total = t.sent.length; t.pass(20000);
  assert.equal(t.sent.length, total, 'and then it is quiet'); assert.equal(t.running(), false);
});

test('a new showing is not closed by the repeated Stop of the one before', async () => {
  const t = teacher(), s = boy(), a = t.add('a', 'Avi'), b = t.add('b', 'Beni'); t.add('c', 'Chaim');
  t.P.start(a); const first = t.to('c', 'present-start').at(-1); s.say(first); await wait(5);
  t.P.stop(); const stop = t.to('c', 'present-stop').at(-1);
  t.P.start(b); s.say(t.to('c', 'present-start').at(-1)); await wait(5);
  s.say(stop); assert.equal(s.shown(), true); assert.equal(s.state().presenting.name, 'Beni');
  t.pass(10000); assert.equal(t.to('c', 'present-stop').filter(m => m.token !== first.token).length, 0);
});

test('REGRESSION: a late "start" of a stopped showing does not put it back on the screen', async () => {
  const s = boy();
  s.say({ type: 'present-start', name: 'Avi', token: 'p1', epoch: 1 }); await wait(5); assert.equal(s.shown(), true);
  s.say({ type: 'present-stop', token: 'p1' }); assert.equal(s.shown(), false);
  s.say({ type: 'present-start', name: 'Avi', token: 'p1', epoch: 1 }); await wait(5); assert.equal(s.shown(), false);
  // Also when Stop overtook the very first message.
  s.say({ type: 'present-stop', token: 'p2' }); s.say({ type: 'present-start', name: 'Avi', token: 'p2', epoch: 1 }); await wait(5); assert.equal(s.shown(), false);
  // An older teacher page sends no token: Stop still always closes.
  s.say({ type: 'present-start', name: 'Avi', epoch: 1 }); await wait(5); assert.equal(s.shown(), true); s.say({ type: 'present-stop' }); assert.equal(s.shown(), false);
});

test('the boy being shown does not stay on "You are showing the class" when the teacher\'s messages stop coming', () => {
  const s = boy(); s.say({ type: 'present-start', name: 'Avi', self: true, token: 'p1' });
  assert.equal(s.state().presenting.self, true); s.silence(); assert.equal(s.state().presenting, null);
});

test('with a PDF open, Send to students offers This PDF, not This whiteboard', () => {
  const src = read('classroom-annotate.js'), from = src.indexOf('  function sendItems(){'), fn = src.slice(from, src.indexOf('\n  }\n', from) + 4);
  const items = kind => { const calls = [], window = { ClassPointerPdf: { active: () => true }, FTTSavedWork: { sendCurrent() {} }, PointerPdfLibrary: { hasCurrent: () => true, sendCurrent: () => calls.push('sent'), openForSend() {} } };
    const list = new Function('window', 'isBoard', fn + 'return sendItems();')(window, () => kind === 'whiteboard'); return { labels: list.map(i => i.label), list, calls }; };
  const pdf = items('pdf'); assert.deepEqual(pdf.labels, ['This PDF', 'Another PDF from my library']); pdf.list[0].onClick(); assert.deepEqual(pdf.calls, ['sent']);
  assert.ok(items('whiteboard').labels.includes('This whiteboard'));
});

function library({ saved = null, size = 1000, answer = { subject: '', important: false }, fail = null } = {}) {
  const src = read('pdf-library.js'), from = src.indexOf('  const MAX_SEND_BYTES='), code = src.slice(from, src.indexOf('  trigger.onclick', from)), said = [], sent = [];
  const api = new Function('window', 'said', 'answer', 'saved', 'size', `let currentFile={name:'Chumash page.pdf',size},activeId=saved,saving=false;const say=t=>said.push(t),errorText=e=>e.message,askSend=async()=>answer;
    async function saveCurrentPdf(){said.push('saved');activeId='new.pdf';return true}${code}return sendCurrentPdf;`)({ FTTSavedWork: { worksheets: { send: async (id, name) => { if (fail) throw Error(fail); sent.push([id, name]); return { name }; } } } }, said, answer, saved, size);
  return { api, said, sent };
}
test('the open PDF is kept in My files when needed, then sent; a failure or Cancel is clear', async () => {
  let l = library(); assert.equal(await l.api(), true); assert.deepEqual(l.sent, [['new.pdf', 'Chumash page']]); assert.equal(l.said[0], 'saved');
  l = library({ saved: 'old.pdf' }); await l.api(); assert.deepEqual(l.sent, [['old.pdf', 'Chumash page']]); assert.ok(!l.said.includes('saved'));
  l = library({ answer: null }); assert.equal(await l.api(), false); assert.deepEqual(l.sent, []); assert.ok(!l.said.includes('saved'), 'Cancel saves nothing');
  l = library({ size: 30 * 1024 * 1024 }); await l.api(); assert.match(l.said[0], /25 MB/);
  l = library({ fail: 'No internet.' }); assert.equal(await l.api(), false); assert.match(l.said.at(-1), /Not sent: No internet/);
});
