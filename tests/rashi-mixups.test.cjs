// Rashi Letters "Letters I mix up": the counting, and that every activity and the teacher page stay wired to it.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const M = require('../rashi-letters/mixups-core.js');
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const student = read('rashi-letters/student.html'), teacher = read('rashi-letters/teacher.html'), lab = read('rashi-letters/alphabet-lab.js');
const ALL = 'אבגדהוזחטיכךלמםנןסעפףצץקרשת'.split('');

test('both directions are one pair; a dot, the same letter or a word is not a mix-up', () => {
  assert.equal(M.pairKey('ס', 'ם'), M.pairKey('ם', 'ס'));
  assert.equal(M.pairKey('ס', 'ם').length, 2);
  assert.equal(M.pairKey('שׁ', 'שׂ'), '');
  assert.equal(M.pairKey('בּ', 'ב'), '');
  assert.equal(M.pairKey('בּ', 'כ'), M.pairKey('כ', 'ב'));
  assert.equal(M.pairKey('שלום', 'ם'), '');
});
test('on the list after 2 mix-ups, worst first; one slip does not count', () => {
  const all = {}, add = (a, b, t) => { const k = M.pairKey(a, b); all[k] = M.addMixup(all[k], t); };
  add('ד', 'ר', 1); assert.equal(M.active(all).length, 0);
  add('ס', 'ם', 2); add('ם', 'ס', 3); add('ס', 'ם', 4); add('ר', 'ד', 5);
  assert.deepEqual(M.active(all).map(p => [p.key, p.open]), [[M.pairKey('ס', 'ם'), 3], [M.pairKey('ד', 'ר'), 2]]);
});
test('4 right in a row fixes a pair, a mistake starts again, 2 new mix-ups bring it back', () => {
  let r = M.addMixup(M.addMixup(null, 1), 2); const k = M.pairKey('ס', 'ם');
  for (const ok of [true, true, true, false, true, true, true]) r = M.addPractice(r, ok, 5);
  assert.equal(M.active({ [k]: r }).length, 1);
  r = M.addPractice(r, true, 9);
  assert.equal(M.active({ [k]: r }).length, 0); assert.equal(M.fixed({ [k]: r })[0].clearedAt, 9); assert.equal(r.n, 2);
  r = M.addMixup(r, 10); assert.equal(M.active({ [k]: r }).length, 0);
  r = M.addMixup(r, 11); assert.equal(M.active({ [k]: r })[0].open, 2); assert.equal(M.fixed({ [k]: r }).length, 0);
});
test('the round: 8 questions on only his pairs, both letters always among 4 different choices', () => {
  for (const n of [1, 2, 3]) {
    const pairs = [['ם', 'ס'], ['ד', 'ר'], ['ה', 'ח']].slice(0, n).map(letters => ({ key: letters.join(''), letters }));
    const qs = M.round(pairs, ALL, a => a.slice());
    assert.equal(qs.length, 8);
    for (const q of qs) { assert.ok(q.key.includes(q.target)); assert.equal(new Set(q.choices).size, 4); for (const ch of q.key) assert.ok(q.choices.includes(ch)); }
    for (const p of pairs) assert.deepEqual(new Set(qs.filter(q => q.key === p.key).map(q => q.target)), new Set(p.letters));
  }
});
test('every letter activity saves the mix-up; whole words do not', () => {
  assert.match(student, /if\(answeredPhase==='letter'\) recordMixup\(currentTarget, letter\);/);   // letter quests
  assert.match(student, /recordMixup\(target,ch\)/);                                               // look-alike match
  assert.match(student, /recordMixup\(q\.t,ch\)/);                                                 // race
  assert.match(lab, /recordMixup\(q\.ch,opt\)/);                                                   // Alef-Beis Lab, Tricky pairs
  assert.doesNotMatch(student, /recordMixup\(target,w\)/);
  assert.match(student, /if\(!key \|\| teacherPreview \|\| !studentId\) return;/);
});
test('teacher page has the Mix-ups view, from the same counting', () => {
  assert.match(teacher, /data-ls="mix"/); assert.match(teacher, /mixups-core\.js/); assert.match(teacher, /MX\.active\(data\[id\]\.mixups\)/);
});
test('Record Reading after the look-alike match does not use a list that is not there', () => {
  const fn = student.slice(student.indexOf('function renderSimMatch'), student.indexOf('function startSimMemory'));
  assert.doesNotMatch(fn, /\bg\.(level|order)/); assert.match(fn, /openHub\(allRecSections\(\)\)/);
});
