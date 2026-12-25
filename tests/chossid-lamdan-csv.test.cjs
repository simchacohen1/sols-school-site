'use strict';
// Marks from a CSV file on the Chossid Lamdan page (24 Dec 2026). Made-up boys only.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const C = require('../shared/chossid-lamdan-csv.js'), L = require('../shared/chossid-lamdan-marks.js');
const page = fs.readFileSync(__dirname + '/../sync-to-nigri/chossid-lamdan.html', 'utf8').replace(/\r\n/g, '\n');
const ET = ['Testone Ploni', 'Testtwo Almoni', 'Testthree Moshe'], WT = ['Testfour Dovid', 'Testfive Levi'];
const CLASSES = [
  { id: 'a', titles: ['B3 ET', 'B3 ET · Morning'], section: 'B3 ET', names: ET },
  { id: 'b', titles: ['B3 WT', 'B3 WT'], section: 'B3 WT', names: WT },
  { id: 'c', titles: ['B3 ET Afternoon', 'B3 ET · Afternoon'], section: 'B3 ET', names: ET }];
const one = t => C.parse(t)[0];

test('the owner\'s own example line, with and without a title row, columns in any order', () => {
  const want = { cls: 'B3 ET', name: 'Ploni Testone', mark: '100', badMark: '', comment: 'Great job!' };
  for (const t of ['B3 ET, Ploni Testone, 100, Great job!', 'Class,Boy name,Mark,Comment\r\nB3 ET,Ploni Testone,100,Great job!', '\uFEFFmark,comment,class,boy name\n100,Great job!,B3 ET,Ploni Testone', 'B3 ET;Ploni Testone;100;Great job!', 'B3 ET\tPloni Testone\t100\tGreat job!']) {
    const { line, ...r } = one(t); assert.deepEqual(r, want, t);
  }
});
test('comments: commas, quotes and line breaks survive; empty columns from Excel are ignored', () => {
  assert.equal(one('B3 ET,P T,90,"Great, ""really"" great\nweek"').comment, 'Great, "really" great\nweek');
  assert.equal(one('B3 ET, P T, 90, "Great, job"').comment, 'Great, job');
  assert.equal(one('B3 ET,P T,90,Great job, keep going').comment, 'Great job, keep going');
  assert.equal(one('B3 ET,P T,90,Great job,,,').comment, 'Great job');
  assert.equal(C.parse('class,boy name,mark,comment\n,,,\n\nB3 ET,P T,90,x\n').length, 1);
  assert.throws(() => C.parse('B3 ET,P T,90,"never closed'), /never closed/);
});
test('marks: whole numbers 0-100; anything else is shown and stays empty; 0 is a mark', () => {
  assert.deepEqual(['0', '95%', '88.0', '', '101', 'A+', '9.5', '-5'].map(m => { const r = one('B3 ET,P T,' + m + ',c'); return [r.mark, r.badMark]; }),
    [['0', ''], ['95', ''], ['88', ''], ['', ''], ['', '101'], ['', 'A+'], ['', '9.5'], ['', '-5']]);
});
test('the file: Excel\'s old alphabet is read, an Excel workbook and an empty or wrong file are refused in plain words', () => {
  assert.equal(C.decode(Uint8Array.from([0x41, 0x92, 0x73])), 'A\u2019s');
  assert.throws(() => C.decode(Uint8Array.from([0x50, 0x4b, 3, 4])), /Excel file, not a CSV/);
  assert.throws(() => C.parse(''), /empty/); assert.throws(() => C.parse('class,mark\nB3 ET,90'), /title row/);
});
test('class names: morning, afternoon, one class only, and an empty class column', () => {
  const id = (t, list = CLASSES) => (C.classFor(t, list, 'b') || {}).id;
  assert.deepEqual(['B3 ET', 'b3et', 'B3 ET Morning', 'B3 ET · Afternoon', 'B3 ET Afternoon', 'B3 WT', '', 'B4 ET'].map(t => id(t)), ['a', 'a', 'a', 'c', 'c', 'b', 'b', undefined]);
  assert.equal(id('B3 ET', [CLASSES[2]]), 'c', 'a teacher with only the afternoon class may write B3 ET');
});
test('names: same name in any order matches; a different spelling, a stranger and a boy listed twice are asked, never guessed', () => {
  const g = C.match(C.parse('B3 ET,Ploni Testone,90,a\nB3 ET,Almony Testtwo,80,b\nB3 ET,Somebody Else,70,c'), CLASSES, 'a').groups[0];
  assert.deepEqual(g.rows.map(r => [r.pick, r.guess, r.why]), [['Testone Ploni', '', ''], ['', 'Testtwo Almoni', 'unknown'], ['', '', 'unknown']]);
  assert.deepEqual(C.problems(g), { open: 2, twice: [] });
  g.rows[1].pick = 'Testone Ploni'; g.rows[2].pick = C.LEAVE_OUT; assert.deepEqual(C.problems(g), { open: 0, twice: ['Testone Ploni'] });
  const t = C.match(C.parse('B3 ET,Ploni Testone,90,a\nB3 ET,Testone Ploni,80,b'), CLASSES, 'a').groups[0];
  assert.deepEqual(t.rows.map(r => [r.pick, r.why]), [['', 'twice'], ['', 'twice']]);
});
test('filling: boys not in the CSV are empty, not 95, and later ratings do not fill them in', () => {
  const g = C.match(C.parse('B3 ET,Ploni Testone,100,Great job!\nB3 ET,Moshe Testthree,,'), CLASSES, 'a').groups[0];
  const before = Object.fromEntries(ET.map(n => [n, { name: n, mark: 95, comment: 'auto', learning: 3, participation: 3, noRatings: true, edited: false }]));
  const after = C.fill(before, g);
  assert.deepEqual(ET.map(n => [after[n].mark, after[n].comment]), [[100, 'Great job!'], ['', ''], ['', '']]);
  assert.equal(before[ET[0]].mark, 95);
  const fresh = Object.fromEntries(ET.map(n => [n, { name: n, mark: 86, comment: 'new', learning: 2, participation: 2, noRatings: false, edited: false }]));
  const r = L.refreshStudents(after, fresh, []); assert.deepEqual(ET.map(n => r.students[n].mark), [100, '', '']); assert.deepEqual(r.changed, []);
});
test('blank CSV: every class and boy, reads back as nothing filled in; one class filled in leaves the other alone', () => {
  const t = C.blank(CLASSES.slice(0, 2).map(c => ({ title: c.titles[0], names: c.names })));
  assert.equal(t.split('\r\n').length, 7); assert.ok(t.startsWith('\uFEFFclass,boy name,mark,comment\r\nB3 ET,Testone Ploni,,\r\n'));
  let m = C.match(C.parse(t), CLASSES, 'a'); assert.deepEqual([m.groups.length, m.untouched], [0, ['a', 'b']]);
  m = C.match(C.parse(t.replace('Testfour Dovid,,', 'Testfour Dovid,97,Nice')), CLASSES, 'a');
  assert.deepEqual([m.groups.map(g => g.id), m.untouched], [['b'], ['a']]); assert.equal(C.problems(m.groups[0]).open, 0);
});
test('page: uploading and filling never send; a boy with no mark is left out and named before sending', () => {
  const part = page.slice(page.indexOf('// ---------- marks from a CSV file'), page.indexOf('// ---------- send ----------'));
  assert.ok(part.length > 1000); assert.doesNotMatch(part, /sendToNigri|sync-marks|NigriAuth|NigriConnect|sendBtn/);
  const send = page.slice(page.indexOf('// ---------- send ----------'));
  assert.match(send, /if\(d\.csv&&CSV\.isEmpty\(s\)\)/); assert.match(send, /LEFT OUT, no mark: /);
  assert.match(page, /if\(sent\)warn\(/); assert.match(part, /Rejected, not a class you teach/);
});
