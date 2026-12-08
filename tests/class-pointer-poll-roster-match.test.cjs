// Regression: Class Pointer poll counts said "3 of 12 answered" but the list showed one boy answered and two "waiting".
// Cause: answers were stored under the connection id when a boy had no verified student id, so a reconnect (or a second tab / Live Screens page)
// orphaned the answer: still counted, but no longer matched to his name. Answers must follow the boy, not the connection.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const dir = __dirname + '/../class-pointer-prototype/';
const Core = require(dir + 'poll-core.js');

function teacherPage(roster) {
  function node(tag) {
    const n = { tagName: String(tag).toUpperCase(), children: [], parentElement: null, style: {}, dataset: {}, nodeType: 1, attrs: {}, text: '',
      classList: { s: new Set(), add(c) { this.s.add(c) }, remove(c) { this.s.delete(c) }, toggle(c, on) { on ? this.s.add(c) : this.s.delete(c) }, contains(c) { return this.s.has(c) } },
      set className(v) { this.classList.s = new Set(String(v).split(/\s+/).filter(Boolean)) }, get className() { return [...this.classList.s].join(' ') },
      append(...c) { for (const x of c) { if (typeof x === 'object') { x.parentElement = n; n.children.push(x) } } },
      replaceChildren(...c) { n.children = []; n.append(...c) },
      value: tag === 'select' ? '60' : '', setAttribute(k, v) { n.attrs[k] = v }, addEventListener() { }, querySelector() { return null }, querySelectorAll() { return [] }, focus() { }, remove() { }, inert: false,
      set textContent(v) { n.text = v }, get textContent() { return n.text + n.children.map(c => c.textContent).join(' ') }
    };
    if (tag === 'dialog') { n.open = false; n.showModal = n.show = () => { n.open = true }; n.close = () => { n.open = false } }
    return n;
  }
  const body = node('body'), doc = { body, head: node('head'), fullscreenElement: null, currentScript: { src: 'https://x/poll.js' },
    createElement: node, createTextNode: t => ({ textContent: t, children: [] }), getElementById: () => null, addEventListener() { } };
  const members = new Map(), sent = [];
  const bridge = { isTeacher: true, members: () => members, presence: () => new Map(), started: () => true, send: (c, m) => sent.push([c, m]) };
  const sandbox = { window: { ClassPointerBridge: bridge, ClassPointerPollCore: Core, addEventListener() { }, ClassPointerDashboard: { students: async () => roster } }, document: doc, setTimeout, clearTimeout, setInterval, clearInterval, URL, console, Date, crypto: { randomUUID: () => 'poll-1' } };
  sandbox.window.document = doc; vm.createContext(sandbox); vm.runInContext(fs.readFileSync(dir + 'poll.js', 'utf8'), sandbox);
  const find = (n, f) => { if (f(n)) return n; for (const c of n.children) { const r = find(c, f); if (r) return r } return null };
  const join = (id, name, studentId) => { const m = { id, name, studentId: studentId || null, admitted: true, connection: 'c-' + id }; members.set(id, m); return m };
  const leave = id => members.delete(id);
  const api = sandbox.window.ClassPointerPoll, dialog = () => find(body, n => n.tagName === 'DIALOG');
  async function start() { api.open(); await find(dialog(), n => n.tagName === 'BUTTON' && n.text === 'Send').onclick(); }
  const rows = () => { const out = {}; (function walk(n) { if (n.tagName === 'LI') out[n.children[0].text] = n.children[1]?.text; n.children.forEach(walk) })(dialog()); return out };
  const heading = () => find(dialog(), n => n.tagName === 'H3').text;
  return { api, join, leave, start, rows, heading, sent };
}
const roster = [{ id: 'r1', name: 'Boy One' }, { id: 'r2', name: 'Boy Two' }, { id: 'r3', name: 'Boy Three' }, { id: 'r4', name: 'Boy Four' }];

test('an answer from a boy with no verified id still lands on his roster name, even after he reconnects', async () => {
  const t = teacherPage(roster);
  const one = t.join('s1', 'Boy One', 'r1'), two = t.join('s2', 'Boy Two', null), three = t.join('s3', 'boy three ', null);
  await t.start();
  t.api.fromStudent(one, { id: 'poll-1', choice: 0 }); t.api.fromStudent(two, { id: 'poll-1', choice: 1 }); t.api.fromStudent(three, { id: 'poll-1', choice: 1 });
  assert.match(t.heading(), /3 of 4 answered/);
  // Boy Two refreshes: a brand-new connection id. His answer must stay on his name.
  t.leave('s2'); const twoAgain = t.join('s2b', 'Boy Two', null);
  t.api.fromStudent(twoAgain, { id: 'poll-1', choice: 1 });
  const r = t.rows();
  assert.match(r['Boy Two'], /No/); assert.match(r['Boy Three'], /No/); assert.match(r['Boy One'], /Yes/); assert.match(r['Boy Four'], /waiting/);
  assert.equal(Object.keys(r).length, 4, 'no duplicate rows for the same boy');
  assert.match(t.heading(), /3 of 4 answered/);
  // The reconnected boy is told his answer (not "unanswered").
  t.sent.length = 0; t.api.fromStudent(twoAgain, { id: 'poll-1', choice: 1 });
  assert.equal(t.sent.at(-1)[1].choice, 1);
});

test('the answered count in the list always matches the totals, even for a boy who has left', async () => {
  const t = teacherPage(roster);
  const gone = t.join('s9', 'Visitor Boy', null);
  await t.start();
  t.api.fromStudent(gone, { id: 'poll-1', choice: 1 }); t.leave('s9');
  assert.match(t.heading(), /1 of 5 answered/);
  assert.equal(t.rows()['Visitor Boy'], '👎 No');
});

test('a boy with a verified id keeps the same row when he reconnects with a new connection', async () => {
  const t = teacherPage(roster);
  const a = t.join('p1', 'Boy One', 'r1'); await t.start();
  t.api.fromStudent(a, { id: 'poll-1', choice: 0 }); t.leave('p1'); const b = t.join('p2', 'Boy One', 'r1');
  t.sent.length = 0; t.api.fromStudent(b, { id: 'poll-1', choice: 0 });
  assert.equal(t.sent.at(-1)[1].choice, 0); assert.match(t.heading(), /1 of 4 answered/);
});
