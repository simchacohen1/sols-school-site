'use strict';
// Assignments "By boy" (21 Dec 2026): one row per boy, worst first, a coloured bar (red behind, yellow some missing, green all done),
// the names of the assignments he is missing, small waiting / sent back tags, and only this class's boys
// (B3 ET leaves out afternoon-only boys such as Nissan Eber).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const B = require('../assignment-center/boy-progress.js');
const page = fs.readFileSync(path.join(root, 'assignment-center/teacher.html'), 'utf8');

const NOW = 1000;
const state = (a, s) => s.st;
const late = (a, s) => s.st !== 'done' && s.st !== 'waiting' && a.dueAt != null && a.dueAt < NOW;
const A = (id, dueAt, students) => ({ id, title: 'Title ' + id, dueAt, students });

test('one row per boy, worst first: behind (past due), then some missing, then all done, then nothing given', () => {
  const rows = B.rows({ classId: 'TEST-X', state, late,
    students: { done: { name: 'Avi' }, some: { name: 'Benny' }, behind: { name: 'Chaim' }, none: { name: 'Dovid' } },
    assignments: [
      A('a1', 500, { done: { name: 'Avi', st: 'done' }, some: { name: 'Benny', st: 'done' }, behind: { name: 'Chaim', st: 'open' } }),
      A('a2', 5000, { done: { name: 'Avi', st: 'waiting' }, some: { name: 'Benny', st: 'open' }, behind: { name: 'Chaim', st: 'done' } })
    ] });
  assert.deepEqual(rows.map(r => r.id), ['behind', 'some', 'done', 'none']);
  assert.deepEqual(rows.map(r => r.level), ['behind', 'some', 'all', 'none']);
  const avi = rows.find(r => r.id === 'done');
  assert.equal(avi.done, 2, 'handed in and waiting for a check counts as done for the bar');
  assert.deepEqual(avi.waiting, ['a2']);
  assert.deepEqual(rows[0].missing.map(x => [x.id, x.late]), [['a1', true]]);
});

test('missing names: past due first; sent back work is missing and tagged', () => {
  const rows = B.rows({ classId: 'TEST-X', state, late, students: { b: { name: 'B' } },
    assignments: [A('soon', 9000, { b: { st: 'open' } }), A('old', 100, { b: { st: 'returned' } }), A('later', 9999, { b: { st: 'open' } })] });
  assert.deepEqual(rows[0].missing.map(x => x.id), ['old', 'soon', 'later']);
  assert.deepEqual(rows[0].returned, ['old']);
  assert.equal(rows[0].done, 0);
  assert.equal(rows[0].level, 'behind');
});

test('Absent / Excused for an assignment is not counted for him: not given, not missing', () => {
  const rows = B.rows({ classId: 'TEST-X', state, late, students: { b: { name: 'B' } },
    assignments: [A('past', 100, { b: { st: 'excused' } }), A('done', 9000, { b: { st: 'done' } })] });
  assert.equal(rows[0].given, 1);
  assert.deepEqual(rows[0].missing, []);
  assert.equal(rows[0].level, 'all');
  assert.match(page, /k==='excused'\?'excused'/, 'the page passes excused through');
});

test('more boys behind first: more past due, then more missing', () => {
  const rows = B.rows({ classId: 'TEST-X', state, late, students: {},
    assignments: [A('p1', 1, { x: { name: 'X', st: 'open' }, y: { name: 'Y', st: 'open' } }), A('p2', 2, { x: { name: 'X', st: 'done' }, y: { name: 'Y', st: 'open' } })] });
  assert.deepEqual(rows.map(r => r.id), ['y', 'x']);
});

test('B3 ET shows only its morning boys: an afternoon-only boy (Nissan Eber) is left out, also from assignments', () => {
  const rows = B.rows({ classId: 'et', state, late,
    students: { chaim_chaikin: { name: 'Chaim Chaikin' }, nissan_eber: { name: 'Nissan Eber' } },
    assignments: [A('a1', null, { chaim_chaikin: { name: 'Chaim Chaikin', st: 'open' }, nissan_eber: { name: 'Nissan Eber', st: 'open' } })] });
  assert.deepEqual(rows.map(r => r.name), ['Chaim Chaikin']);
  assert.equal(B.inClass('et', 'nissan_eber'), false);
  assert.equal(B.inClass('et', 'student_a01a530c7b964c89acc0395e83104410'), true, 'Berel Raichik by his real account');
  assert.equal(B.inClass('some-other-class', 'anyone'), true, 'classes without a list keep every boy');
});

test('the morning lists are the same boys as Quiz Center\'s B3 lists', () => {
  const quiz = fs.readFileSync(path.join(root, 'weekly-quiz/teacher.html'), 'utf8');
  const m = quiz.match(/const CLASS_ROSTERS\s*=\s*(\{[\s\S]*?\n\});/);
  const lists = vm.runInNewContext('(' + m[1] + ')');
  for (const c of ['et', 'wt']) {
    for (const id of lists[c].students) assert.ok(B.inClass(c, id), c + ' should include ' + id);
  }
  const src = fs.readFileSync(path.join(root, 'assignment-center/boy-progress.js'), 'utf8');
  const mine = vm.runInNewContext('(' + src.match(/\/\*morning-lists\*\/([\s\S]*?)\/\*end-morning-lists\*\//)[1] + ')');
  for (const c of ['et', 'wt']) assert.deepEqual([...mine[c]].sort(), [...lists[c].students].sort());
});

test('real morning lists are replaced in the staging package', () => {
  const prep = fs.readFileSync(path.join(root, 'staging/prepare-site.cjs'), 'utf8');
  assert.match(prep, /assignment-center\/boy-progress\.js/);
  assert.match(prep, /HW_MORNING_BOYS_TEST/);
});

test('the By boy view has no Handed in / Sent back columns any more, only small tags', () => {
  const start = page.indexOf('function renderStudentList'), body = page.slice(start, page.indexOf('function openAssignmentsView'));
  assert.ok(start > 0);
  assert.ok(!body.includes("'Handed in'") && !body.includes("'Sent back'"), 'no old columns');
  assert.match(body, /waiting for your check/);
  assert.match(body, /sent back/);
  assert.match(body, /HomeworkByBoy\.rows\(\{classId:state\.classId/);
  assert.match(page, /<script src="boy-progress\.js\?v=[0-9a-f]{8}"><\/script>/);
});
