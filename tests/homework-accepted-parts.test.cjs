'use strict';
// #347 (29 Dec 2026 classroom report): after the teacher's whole-assignment Mark done, the single Workbook part still said
// "Not done yet" with its own Mark done button. Accepted homework now shows one clear status: parts lose their own buttons,
// keep only what the boy really did (nothing is ticked for him), and one-part homework has no second Mark done at all.
// Undo Mark done changes nothing on the parts, so their real statuses come straight back.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { homeworkApi } = require('../backend/functions/homework-core.cjs');

const dir = path.join(__dirname, '..', 'assignment-center');
const teacherSrc = fs.readFileSync(path.join(dir, 'teacher.html'), 'utf8');
const itemsSrc = fs.readFileSync(path.join(dir, 'homework-items.js'), 'utf8');

// A tiny DOM: enough for el(), append() and reading text back.
function makeDocument() {
  class Node {
    constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.textContent = ''; this.className = ''; this.attrs = {}; this.dataset = {}; this.style = {}; this.classList = { add: c => { this.className += ' ' + c; } }; }
    append(...xs) { xs.forEach(x => { if (x != null) this.children.push(typeof x === 'string' ? Object.assign(new Node('#text'), { textContent: x }) : x); }); }
    appendChild(x) { this.append(x); return x; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    addEventListener() {}
    querySelectorAll() { return []; }
    get text() { return [this.textContent].concat(this.children.map(c => c.text)).join(' '); }
    all(pred, out = []) { if (pred(this)) out.push(this); this.children.forEach(c => c.all(pred, out)); return out; }
  }
  return { createElement: t => new Node(t), createTextNode: t => Object.assign(new Node('#text'), { textContent: t }), getElementById: () => ({}), head: new Node('head') };
}

function loadItems(document) {
  const ctx = { document, window: {}, console };
  ctx.globalThis = ctx;
  vm.runInNewContext(itemsSrc.replace('typeof window !== \'undefined\' ? window : globalThis', 'window'), ctx);
  return ctx.window.HomeworkItems;
}

// Runs the real boyPanel from teacher.html with everything around it stubbed.
function boyPanel(student, items) {
  const start = teacherSrc.indexOf('function boyPanel(a,id)');
  const end = teacherSrc.indexOf('\n// One tap: Absent or Excused', start);
  assert.ok(start > 0 && end > start, 'boyPanel found in teacher.html');
  const document = makeDocument();
  const HI = loadItems(document);
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
  const stub = () => el('div');
  const ctx = {
    document, HI, el, console,
    H: { nth: n => n + 'th', when: () => 'today', conversation: stub },
    closeButton: stub, kindOf: (a, s) => (s.status === 'approved' ? 'done' : 'not'), KIND_TEXT: { done: 'Done', not: 'Not started' }, EXCUSE_TEXT: {},
    excusedOf: () => '', isOverdue: () => false, pubOf: () => 'sent', excuseBox: stub, historyBox: () => null, isWaiting: () => false,
    reviewPanel: stub, markDoneBox: () => el('div', 'MARK-DONE-BOX'), canSendBack: () => false, sendBackBox: stub, workBox: () => el('div', 'PAGES-EVIDENCE'),
    gradeCell: stub, api: async () => ({}), load: async () => {}, say: () => {}, showScreen: () => {}, Msgs: {}, markSeen: () => {}, state: {}
  };
  vm.runInNewContext(teacherSrc.slice(start, end) + '\nresult=boyPanel(A,"s1");', Object.assign(ctx, { A: { id: 'a1', title: 'Workbook', items, students: { s1: Object.assign({ name: 'Sam One' }, student) } } }));
  const panel = ctx.result;
  const buttons = panel.all(n => n.tagName === 'BUTTON').map(b => b.textContent);
  return { text: panel.text, buttons, partRows: panel.all(n => /track-item/.test(n.className)).length };
}

const WB = { id: 'i1', type: 'workbook', details: { workbook: 'Chumash Workbook', pages: [1, 2, 3, 4, 5, 6, 7] } };
const POSUK = { id: 'i2', type: 'posuk', details: { sefer: 'Bereishis', perek: 1, from: 1, to: 3, skills: ['reading'] } };

test('one-part homework marked done: one Done status, no Parts area, no second Mark done, page evidence kept', () => {
  const r = boyPanel({ status: 'approved', teacherDone: { at: 1 }, itemsDone: {} }, [WB]);
  assert.equal(r.partRows, 0);
  assert.doesNotMatch(r.text, /Not done yet/);
  assert.doesNotMatch(r.text, /\bParts\b/);
  assert.ok(!r.buttons.includes('Mark done') && !r.buttons.includes('Undo'), 'no part buttons: ' + r.buttons);
  assert.match(r.text, /MARK-DONE-BOX/);
  assert.match(r.text, /PAGES-EVIDENCE/, 'the real pages (5 of 7 sent, missing ones too) are still shown');
});

test('several parts accepted: parts stay, without buttons, showing only what he really did', () => {
  const r = boyPanel({ status: 'approved', teacherDone: { at: 1 }, itemsDone: { i2: 5 } }, [WB, POSUK]);
  assert.equal(r.partRows, 2);
  assert.ok(!r.buttons.includes('Mark done') && !r.buttons.includes('Undo'), 'no part buttons: ' + r.buttons);
  assert.doesNotMatch(r.text, /Not done yet/);
  assert.match(r.text, /You marked the whole assignment done/);
  assert.match(r.text, /Not ticked on its own · covered by the whole assignment/, 'the unticked part is not shown as done');
  assert.match(r.text, /Done · today/, 'the part he really did stays Done');
});

test('done by itself (no teacher Mark done) is just as clear', () => {
  const r = boyPanel({ status: 'approved', itemsDone: { i2: 5 } }, [WB, POSUK]);
  assert.match(r.text, /The whole assignment is done/);
  assert.ok(!r.buttons.includes('Mark done'));
});

test('unfinished multi-part homework keeps every part\'s own button', () => {
  const r = boyPanel({ status: 'assigned', itemsDone: { i2: 5 } }, [WB, POSUK]);
  assert.match(r.text, /Not done yet/);
  assert.deepEqual(r.buttons.filter(b => b === 'Mark done' || b === 'Undo').sort(), ['Mark done', 'Undo']);
});

test('unfinished one-part homework: only the whole-assignment Mark done; a real tick can still be undone', () => {
  const open = boyPanel({ status: 'assigned', itemsDone: {} }, [WB]);
  assert.ok(!open.buttons.includes('Mark done'), 'no duplicate part Mark done');
  assert.match(open.text, /MARK-DONE-BOX/);
  assert.match(open.text, /Not done yet/, 'the true part status is still shown');
  const ticked = boyPanel({ status: 'assigned', itemsDone: { i1: 5 } }, [WB]);
  assert.ok(ticked.buttons.includes('Undo'), 'a real part tick keeps its Undo');
});

test('student checklist: accepted homework says Done, and the rows keep his real part status', () => {
  const document = makeDocument();
  const HI = loadItems(document);
  const box = HI.checklist({ status: 'approved', items: [WB, POSUK], itemsDone: { i2: 5 }, files: [] }, {});
  assert.match(box.text, /✅ Done — your teacher accepted the whole assignment\./);
  assert.doesNotMatch(box.text, /Done: 1 of 2/);
  assert.match(box.text, /Posuk Practice — done/, 'his real part stays done');
  assert.equal(box.all(n => /hwi-row done/.test(n.className)).length, 1, 'the unticked part is not shown as done');
  const open = HI.checklist({ status: 'assigned', items: [WB, POSUK], itemsDone: { i2: 5 }, files: [] }, {});
  assert.match(open.text, /Done: 1 of 2/, 'unfinished homework is unchanged');
});

// Server truth: Mark done and Undo Mark done never touch the part ticks, so Undo restores the real statuses.
function makeStore(seed) {
  const data = JSON.parse(JSON.stringify(seed));
  const parts = p => p.split('/');
  const get = async p => { let n = data; for (const k of parts(p)) { if (n == null) return null; n = n[k]; } return n === undefined ? null : JSON.parse(JSON.stringify(n)); };
  const set = async (p, v) => { const k = parts(p); let n = data; for (const s of k.slice(0, -1)) n = n[s] = n[s] || {}; if (v === null) delete n[k[k.length - 1]]; else n[k[k.length - 1]] = JSON.parse(JSON.stringify(v)); };
  const tx = async (p, fn) => { const cur = await get(p); const out = fn(cur); if (out === undefined) return { committed: false }; await set(p, out); return { committed: true }; };
  return { get, set, tx, data };
}

test('Mark done then Undo Mark done leaves the part ticks and sent pages exactly as they were', async () => {
  const store = makeStore({
    b3Games: { admins: {}, workspaces: { 'b3-2026': {
      classes: { et: { name: 'ET', toolGrants: { homework: true }, members: { s1: { active: true } } } },
      teachers: { t1: { active: true, classIds: { et: true } } } } },
      students: { s1: { profile: { name: 'Sam One' }, memberships: { m: { workspaceId: 'b3-2026', classId: 'et' } } } } },
    b3Private: { passcodes: { s1: { passcode: '1111' } } }
  });
  const T = { identity: { uid: 't1', email: 't1@x.org', email_verified: true, firebase: { sign_in_provider: 'google.com' } } };
  let n = 0;
  const call = body => homeworkApi(store, T, { classId: 'et', ...body }, 1000, () => 'x' + (++n));
  const made = await call({ action: 'create', title: 'Workbook', items: [{ type: 'workbook', details: { workbook: 'Chumash Workbook', pages: [1, 2, 3, 4, 5, 6, 7] } }, { type: 'other', details: { text: 'Read' } }], type: 'other', details: '' });
  const aid = made.id || made.assignmentId;
  assert.ok(aid, 'created: ' + JSON.stringify(made));
  await call({ action: 'publish', assignmentId: aid });
  const recPath = 'assignmentCenter/workspaces/b3-2026/classes/et/students/s1/assignments/' + aid;
  const before = await store.get(recPath) || {};
  const def = (await store.get('assignmentCenter/workspaces/b3-2026/classes/et/definitions/' + aid));
  const other = def.items.find(i => i.type === 'other').id;
  await store.set(recPath, { ...before, status: 'in_progress', itemsDone: { [other]: 900 }, files: [{ id: 'f1', page: 1 }, { id: 'f2', page: 2 }] });
  await call({ action: 'markComplete', assignmentId: aid, studentId: 's1', note: 'accepted' });
  const marked = await store.get(recPath);
  assert.equal(marked.status, 'approved');
  assert.deepEqual(marked.itemsDone, { [other]: 900 }, 'Mark done ticks nothing for him');
  await call({ action: 'markComplete', assignmentId: aid, studentId: 's1', done: false });
  const undone = await store.get(recPath);
  assert.equal(undone.status, 'in_progress');
  assert.deepEqual(undone.itemsDone, { [other]: 900 });
  assert.equal(undone.files.length, 2, 'sent pages untouched');
});
