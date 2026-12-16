'use strict';
// 15 Dec 2026, B3 ET: 9 boys connected, 0 saw the Interactive, all "no answer". The workbook was one message of about 3 MB; on a slow
// connection nothing else got through, so each boy's page closed the activity after 16 s (or dropped the lesson after 20) and it was sent
// again from the start, for ever. Now it goes in small pieces with room in between. These tests keep that from being undone.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Core = require('../class-pointer-prototype/interactive-core.js');
const read = p => fs.readFileSync(__dirname + '/../' + p, 'utf8').replace(/\r\n/g, '\n');
const mode = read('class-pointer-prototype/interactive-mode.js');
const view = read('class-pointer-prototype/interactive-view.js');
const classroom = read('class-pointer-prototype/classroom.js');
const share = read('class-pointer-prototype/activity-share.js');
const bytes = n => Uint8Array.from({ length: n }, (_, i) => (i * 7) % 251);

test('a big message is cut into pieces and joined back exactly; a small one is left alone', () => {
  const d = bytes(Core.PART_BYTES * 3 + 11), parts = Core.splitParts({ type: 'ia-own', id: 'a1', name: 'Workbook', c: 1, d }, 5);
  assert.equal(parts.length, 4);
  assert.ok(parts.every(p => p.type === 'ia-part' && p.id === 'a1' && p.t === 5 && p.n === 4 && p.d.byteLength <= Core.PART_BYTES));
  assert.deepEqual(parts.map(p => !!p.head), [true, false, false, false]);
  let state = null, got; const pct = [];
  for (const p of parts) { got = Core.joinPart(state, p); assert.ok(got); state = got.state; pct.push(got.pct); }
  assert.deepEqual(pct, [25, 50, 75, 100]);
  assert.deepEqual(got.message, { type: 'ia-own', id: 'a1', name: 'Workbook', c: 1, d });
  assert.equal(Core.isBig({ d: bytes(100) }), false); assert.equal(Core.isBig({ d: 'text' }), false); assert.equal(Core.isBig({ d }), true);
});

test('a missing piece, a piece of another sending, or junk is refused', () => {
  const parts = Core.splitParts({ type: 'ia-data', id: 'a1', c: 1, d: bytes(Core.PART_BYTES * 3) }, 1);
  const first = Core.joinPart(null, parts[0]);
  assert.equal(Core.joinPart(first.state, parts[2]), null);
  assert.equal(Core.joinPart(first.state, { ...parts[1], t: 2 }), null);
  assert.equal(Core.joinPart(null, parts[1]), null);
  assert.equal(Core.joinPart(null, { ...parts[0], head: { type: 'ia-stop', id: 'a1' } }), null, 'only an activity can come in pieces');
  assert.equal(Core.joinPart(null, { ...parts[0], n: 100000 }), null);
  assert.equal(Core.joinPart(null, { ...parts[0], d: bytes(Core.PART_BYTES + 1) }), null);
});

// The teacher's real sending code, with a line that empties slowly.
function sender() {
  const body = mode.slice(mode.indexOf('  function put(entry,message){'), mode.indexOf('  function renderBar(){'));
  assert.ok(body.length > 500);
  const timers = [], sent = [], state = { active: true, id: 'a1' }, seen = { sentAt: {}, reports: {} }, lines = new Map();
  const channel = { bufferedAmount: 0 }, entry = { parts: true, studentId: 's1', connection: { open: true, dataChannel: channel } };
  const send = (e, m) => { sent.push(m); channel.bufferedAmount += m.d ? m.d.byteLength : 50; return true; };
  const api = new Function('Core', 'lines', 'state', 'seen', 'send', 'setTimeout', 'clearTimeout', 'let lineNo=0;const active=()=>state.active,entries=()=>[];' + body + ';return {put,dropLine,dropLines,getting}')(
    Core, lines, state, seen, send, f => { timers.push(f); return timers.length; }, () => { timers.length = 0; });
  return { ...api, sent, entry, channel, lines, state, tick(room) { channel.bufferedAmount = Math.max(0, channel.bufferedAmount - room); const f = timers.shift(); if (f) f(); return !!f; } };
}
test('teacher: never more than a little ahead on the line, so keep-alives get through; what follows waits its turn', () => {
  const s = sender();
  s.put(s.entry, { type: 'ia-own', id: 'a1', c: 1, d: bytes(3000000) });
  s.put(s.entry, { type: 'ia-follow', id: 'a1' });
  assert.ok(s.sent.length < 5, 'only the first pieces go at once');
  assert.ok(s.getting()['id:s1'] < 10);
  let most = 0, rounds = 0;
  while (s.lines.size && rounds++ < 5000) { most = Math.max(most, s.channel.bufferedAmount); s.tick(20000); }
  assert.ok(most <= Core.SEND_AHEAD + Core.PART_BYTES, 'most waiting on the line: ' + most);
  assert.equal(s.sent.at(-1).type, 'ia-follow', 'Follow me comes after the whole activity');
  assert.equal(s.sent.filter(m => m.type === 'ia-part').length, Math.ceil(3000000 / Core.PART_BYTES));
  assert.deepEqual(s.getting(), {});
});
test('teacher: a page from before this still gets it whole; a closed activity or connection stops the sending', () => {
  const s = sender();
  s.put({ ...s.entry, parts: undefined }, { type: 'ia-data', id: 'a1', c: 1, d: bytes(3000000) });
  assert.deepEqual(s.sent.map(m => m.type), ['ia-data']);
  const r = sender(); r.put(r.entry, { type: 'ia-data', id: 'a1', c: 1, d: bytes(3000000) });
  const before = r.sent.length; r.state.active = false; r.tick(1e9);
  assert.equal(r.sent.length, before); assert.equal(r.lines.size, 0);
});
test('teacher: big sends go through put, and Send again does not restart one that is still on its way', () => {
  assert.match(mode, /put\(e,\{type:'ia-data',id,\.\.\.packed\}\)/);
  assert.match(mode, /put\(e,\{type:'ia-own',/);
  assert.doesNotMatch(mode, /[^a-z]send\(e,\{type:'ia-(data|own)'/);
  assert.match(mode, /if\(coming\[k\]!==undefined\)\{keys\.delete\(k\);left\+\+\}/);
  assert.match(classroom, /admitPresence\(connection,verified,message\.activity,message\.parts===true\)/);
  assert.match(share, /name:ticket\.studentName,parts:true\}/);
});

test('boy: a copy still on its way is not closed after 16 seconds, and every piece counts as a sign of life', () => {
  assert.match(view, /SILENT_MS=16000,GETTING_MS=60000/);
  assert.match(view, /Date\.now\(\)-v\.lastAt>\(v\.shown\?SILENT_MS:GETTING_MS\)/);
  const fn = view.slice(view.indexOf('function part(message,id)'), view.indexOf('function fromTeacher('));
  assert.match(fn, /v\.lastAt=Date\.now\(\)/); assert.match(fn, /got\.pct\+'%'/);
  assert.match(fn, /view\.own&&head\.again!==true/, 'his own copy and what he typed stay when his connection comes back');
});

test('bar: nobody is named with a reason in the first seconds after opening', () => {
  assert.match(mode, /for\(const p of present\)if\(!seen\.sentAt\[p\.key\]\)seen\.sentAt\[p\.key\]=Date\.now\(\);/);
});

const avi = [{ key: 'id:a', name: 'Avi', page: 'Davening ET' }], now = 100000;
test('bar: how much he has got, then "on another page" instead of "no answer"', () => {
  assert.deepEqual(Core.seeSummary(avi, {}, {}, now, { 'id:a': 40 }).notYet, [{ key: 'id:a', name: 'Avi', why: 'loading', text: 'getting it now, 40%' }]);
  const gone = Core.seeSummary(avi, {}, {}, now).notYet[0];
  assert.equal(gone.text, 'on another page: Davening ET'); assert.equal(gone.why, 'no-answer', 'the log keeps its own code');
  assert.equal(Core.seeSummary([{ key: 'id:a', name: 'Avi' }], {}, {}, now).notYet[0].text, 'no answer from his page');
  assert.equal(Core.seeSummary(avi, { 'id:a': { why: 'shown', at: now } }, {}, now).seeing, 1, 'another page that shows it counts as seeing it');
});
test('the page he is on comes from the tab he is looking at; the Class Pointer page is not "another page"', () => {
  const tab = (activity, lookAt) => ({ admitted: true, studentId: 'a', name: 'Avi', activity, lookAt, connection: { open: true } });
  assert.equal(Core.roster([tab('Shorashim', 0), tab('Davening ET', 9)])[0].page, 'Davening ET');
  assert.equal(Core.roster([tab('Presentation', 9)])[0].page, undefined);
  const back = tab('Shorashim', 0), front = tab('Davening ET', 9);
  assert.equal(Core.waitsBehind(back, [back, front]), true, 'a tab behind another one waits');
  assert.equal(Core.waitsBehind(front, [back, front]), false);
  assert.equal(Core.waitsBehind(back, [back]), false, 'his only tab always gets it');
});

test('boy: "Tap to join" card: only in a live lesson he cannot connect to, can be closed, opens Class Pointer, which shows "Show to class" too', () => {
  const fn = share.slice(share.indexOf('function checkJoinCard()'), share.indexOf('function schedulePresence('));
  assert.match(fn, /live=!!s&&sameStudent\(\)&&Number\.isFinite/); assert.match(fn, /wanted=!connected&&live&&!!connectingSince/); assert.match(fn, /if\(connected\|\|!live\)closeJoinCard\(\)/);
  assert.match(fn, /serverNow\(\)-s\.lastSeenAt<180000/);
  assert.match(fn, /joinClosed=room;closeJoinCard\(\)/);
  assert.match(fn, /class-pointer-prototype\/student-view\.html/);
  assert.match(fn, /!persistentShareWindow&&!presentationView/);
  assert.match(share, /if\(persistentShareWindow\|\|\(presentationView&&!message\)\|\|!conn\)return;/);
});

// Found on staging 15 Dec 2026: on a locked page the lock swallowed every press, so neither "Tap to join" nor ✕ did anything.
test('"Tap to join" and its close button work on a locked page; the page behind stays locked', () => {
  const gate = read('game-gate.js');
  const from = gate.indexOf('  ["click","pointerdown","keydown","submit"].forEach'), blocker = gate.slice(from, gate.indexOf('  if (!isGuestPreview()) watchTeacherAccess();', from));
  const a = share.indexOf('window.B3PointerAssignedUI={'), hook = share.slice(a, share.indexOf('}};', a) + 3);
  const inCard = {}, inPage = {}, handlers = {};
  const card = { contains: x => x === inCard };
  let cardOn = true, same = true;
  const document = { addEventListener: (type, fn) => { handlers[type] = fn; }, getElementById: id => (id === 'fttJoinCard' && cardOn ? card : null) };
  const window = {}, none = { contains: () => false };
  new Function('window', 'document', 'sameStudent', 'holder', 'active', 'permissionReady', 'permission', 'holderState', 'admitted', 'lessonActive', 'lessonOverlay', 'reopen', hook)(window, document, () => same, none, null, false, {}, null, false, false, none, none);
  new Function('window', 'document', 'overlay', blocker)(window, document, none);
  const blocked = (type, target) => { let stopped = false; handlers[type]({ target, preventDefault() {}, stopImmediatePropagation() { stopped = true; } }); return stopped; };
  for (const type of ['click', 'pointerdown', 'keydown']) {
    assert.equal(blocked(type, inCard), false, type + ' on the card gets through');
    assert.equal(blocked(type, inPage), true, type + ' on the locked page does not');
  }
  same = false; assert.equal(blocked('click', inCard), true, 'not for another student');
  same = true; cardOn = false; assert.equal(blocked('click', inCard), true);
});
