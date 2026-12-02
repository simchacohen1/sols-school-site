'use strict';
// Class Pointer: the teacher can let a student SELECT. Next to Point, Highlight and Draw, "Select" lets a student pick, move,
// resize and change the pieces on the teacher's whiteboard (words, pictures, shapes, pieces of an imported slide). With zones on,
// only pieces inside the student's own box.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const C = require('../class-pointer-prototype/classroom-core.js');
const Z = require('../class-pointer-prototype/board-zones-core.js');
const room = read('class-pointer-prototype/classroom.js');
function grab(source, start) {
  const i = source.indexOf(start); assert.ok(i >= 0, start + ' is in the source');
  let depth = 0;
  for (let k = source.indexOf('{', i); k < source.length; k++) { const c = source[k]; if (c === '{') depth++; else if (c === '}' && !--depth) return source.slice(i, k + 1); }
  assert.fail('unbalanced ' + start);
}

test('the teacher has a Select permission next to Point, Highlight and Draw (checkbox, Everyone button, per-student level)', () => {
  const html = read('class-pointer-prototype/classroom.html'), dash = read('class-pointer-prototype/teacher-dashboard.js');
  assert.match(html, /<input type="checkbox" id="allowSelect"> Select<\/label>/);
  assert.match(dash, /\['select','\+ Select'\]/);
  assert.match(room, /const LEVELS=\['none','point','highlight','pen','select'\]/);
  assert.match(room, /\['allowPen','pen'\],\['allowSelect','select'\]/);
});

test('Select is on top of Draw: a level of Select also points, highlights and draws', () => {
  const levelTools = vm.runInNewContext(grab(room, 'function levelTools(level)') + ';levelTools');
  assert.deepEqual({ ...levelTools('select') }, { pointer: true, highlight: true, pen: true, select: true });
  assert.deepEqual({ ...levelTools('pen') }, { pointer: true, highlight: true, pen: true, select: false });
  assert.deepEqual({ ...levelTools('highlight') }, { pointer: true, highlight: true, pen: false, select: false });
  const levelOf = vm.runInNewContext(grab(room, 'function levelOf(member)') + ';levelOf', { memberTools: m => m.tools });
  assert.equal(levelOf({ allowed: true, tools: levelTools('select') }), 'select');
  assert.equal(levelOf({ allowed: true, tools: levelTools('pen') }), 'pen');
});

function theRoom({ zones, locked = false, select = true } = {}) {
  const store = new C.HighlightStore();
  const zoneState = zones ? { zones, locked } : null;
  const sandbox = { highlightStore: store, C, Array, Z, zoneState, writingAllowed: () => true, studentMessageToDocument: m => m,
    toolAllowed: tool => tool !== 'select' || select };
  sandbox.zonesOn = () => !!zoneState && Z.active(zoneState.zones);
  sandbox.zoneAllows = (m, stroke) => !sandbox.zonesOn() || Z.allows(zoneState.zones, zoneState.locked, Z.keyOf(m), stroke);
  const code = "const PIECE_OWNERS=['teacher','saved'];" + ['function mayChangePiece(member,mark)', 'function swapStudentMarks(member,ids,strokes)', 'function canEditStudentMark(member,mark)', 'function replaceStudentMarks(member,changes)']
    .map(name => grab(room, name)).join(';') + ';({replaceStudentMarks,swapStudentMarks})';
  return { store, api: vm.runInNewContext(code, sandbox) };
}
const rect = (x1, y1, x2, y2) => ({ tool: 'rectangle', color: '#1d4ed8', size: .016, points: [{ x: x1, y: y1 }, { x: x2, y: y2 }] });
const words = (text, x, y) => ({ tool: 'text', color: '#1f2937', size: .03, text, block: 'bk1', points: [{ x, y }, { x: x + .2, y: y + .04 }] });
const avi = { id: 'student:a', studentId: 'avi', name: 'Avi', presence: false };

test('with Select and no zones a student moves any piece the teacher made, and it stays the teacher\'s', () => {
  const { store, api } = theRoom();
  store.add('teacher', rect(.1, .2, .2, .3));
  const mark = store.strokes[0];
  assert.equal(api.replaceStudentMarks(avi, [{ id: mark.id, stroke: rect(.3, .3, .4, .4) }]), true);
  assert.equal(store.strokes[0].owner, 'teacher');
  assert.deepEqual(store.strokes[0].points[0], { x: .3, y: .3 });
});

test('pieces that came from an imported slide (saved marks) can be moved too', () => {
  const { store, api } = theRoom();
  store.restore([{ ...rect(.5, .5, .6, .6), owner: 'student' }]);
  assert.equal(store.strokes[0].owner, 'saved');
  assert.equal(api.replaceStudentMarks(avi, [{ id: store.strokes[0].id, stroke: rect(.1, .1, .2, .2) }]), true);
});

test('without Select a student cannot touch the teacher\'s pieces', () => {
  const { store, api } = theRoom({ select: false });
  store.add('teacher', rect(.1, .2, .2, .3));
  assert.equal(api.replaceStudentMarks(avi, [{ id: store.strokes[0].id, stroke: rect(.3, .3, .4, .4) }]), false);
  assert.deepEqual(store.strokes[0].points[0], { x: .1, y: .2 });
});

test('with zones on, Select works only inside the student\'s own box, never when locked, never for a page that only watches the video', () => {
  const zones = [{ id: 'z1', x: .05, y: .1, w: .4, h: .5, owners: [{ k: 'avi', n: 'Avi' }] }];
  const { store, api } = theRoom({ zones });
  store.add('teacher', rect(.1, .2, .2, .3)); store.add('teacher', rect(.6, .2, .7, .3));
  const [inside, outside] = store.strokes.map(s => s.id);
  assert.equal(api.replaceStudentMarks(avi, [{ id: inside, stroke: rect(.2, .3, .3, .4) }]), true);
  assert.equal(api.replaceStudentMarks(avi, [{ id: inside, stroke: rect(.6, .3, .7, .4) }]), false, 'cannot be dragged out of the box');
  assert.equal(api.replaceStudentMarks(avi, [{ id: outside, stroke: rect(.1, .3, .2, .4) }]), false, 'a piece outside the box stays put');
  assert.equal(api.replaceStudentMarks({ ...avi, studentId: 'benny', name: 'Benny' }, [{ id: inside, stroke: rect(.1, .3, .2, .4) }]), false, 'another student\'s box is not theirs');
  assert.equal(api.replaceStudentMarks({ id: 'presence:x', presence: true }, [{ id: inside, stroke: rect(.1, .3, .2, .4) }]), false);
  const locked = theRoom({ zones, locked: true });
  locked.store.add('teacher', rect(.1, .2, .2, .3));
  assert.equal(locked.api.replaceStudentMarks(avi, [{ id: locked.store.strokes[0].id, stroke: rect(.2, .3, .3, .4) }]), false);
});

test('a student with Select can change the words of a teacher text box (swap), and a swap obeys the same rules', () => {
  const { store, api } = theRoom();
  store.add('teacher', words('Shalom', .1, .1)); store.add('teacher', rect(.5, .5, .6, .6));
  const [text, shape] = store.strokes.map(s => s.id);
  assert.equal(api.swapStudentMarks(avi, [text], [words('Shalom class', .1, .1)]), true);
  assert.equal(store.strokes.length, 2);
  const now = store.strokes.find(s => s.tool === 'text');
  assert.equal(now.text, 'Shalom class'); assert.equal(now.owner, 'teacher');
  assert.equal(api.swapStudentMarks(avi, [shape], [words('nope', .1, .1)]), false, 'only words can be swapped');
  assert.equal(api.swapStudentMarks(avi, [now.id], [rect(.1, .1, .2, .2)]), false, 'words are swapped for words');
  assert.equal(api.swapStudentMarks(avi, [now.id, 'missing'], [words('x', .1, .1)]), false);
  const zones = [{ id: 'z1', x: .05, y: .5, w: .4, h: .4, owners: [{ k: 'avi', n: 'Avi' }] }];
  const zoned = theRoom({ zones });
  zoned.store.add('teacher', words('far', .1, .1));
  assert.equal(zoned.api.swapStudentMarks(avi, [zoned.store.strokes[0].id], [words('far away', .1, .1)]), false, 'outside the box');
  const none = theRoom({ select: false });
  none.store.add('teacher', words('mine', .1, .1));
  assert.equal(none.api.swapStudentMarks(avi, [none.store.strokes[0].id], [words('changed', .1, .1)]), false, 'no Select, no change');
});

test('the teacher page accepts Select edits from a student whose only tool is Select, and routes a swap', () => {
  assert.match(room, /selected\(member\)&&memberTools\(member\)\?\.select\)\)\{/);
  assert.match(room, /else if\(message\.action==='swap'&&swapStudentMarks\(member,message\.ids,message\.strokes\)\)publishHighlights\(\);/);
  assert.match(room, /swapMarks\(ids,strokes\)\{if\(!isTeacher\)return editPieceWords\(ids,strokes\);/);
});

test('the student page lets a Select student pick the teacher\'s pieces (words get handles, pictures resize)', () => {
  const pdf = read('class-pointer-prototype/pdf-mode.js'), annotate = read('class-pointer-prototype/classroom-annotate.js');
  assert.match(pdf, /return !!B\.selectsPieces\?\.\(\)&&\(stroke\.owner==='teacher'\|\|stroke\.owner==='saved'\)/);
  assert.match(pdf, /const zoneHit=piecesOpen\(\)\?teacherMarkAt\(event,p,true,true\):null;/);
  assert.match(pdf, /picked\?\.tool==='text'&&at&&\(isTeacher\|\|zoneSelectable\(picked\)\)/);
  assert.match(annotate, /highlightShapes\(\)\.length>0&&SELECTABLE\.includes\(B\.lessonKind\?\.\(\)\)\)\|\|!!B\.selectsPieces\?\.\(\)/);
  assert.match(room, /selectsPieces:\(\)=>!isTeacher&&toolAllowed\('select'\)/);
  assert.match(read('class-pointer-prototype/annotation-toolbar.js'), /select:\['select','pointer','highlight','text','shape','eraser','pen'\]/);
});

test('a watching activity page treats the Select level like Draw', () => {
  assert.match(read('class-pointer-prototype/activity-share.js'), /\['none','point','highlight','pen','select'\]\.includes\(message\.level\)\)\{const level=message\.level==='select'\?'pen':message\.level/);
});

test('every script this change touched still compiles (a stray line break in a string once broke the whole teacher dashboard)', () => {
  for (const file of ['classroom.js', 'pdf-mode.js', 'classroom-annotate.js', 'annotation-toolbar.js', 'activity-share.js', 'teacher-dashboard.js'])
    assert.doesNotThrow(() => new vm.Script(read('class-pointer-prototype/' + file), { filename: file }), file);
});
