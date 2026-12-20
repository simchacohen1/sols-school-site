// Regression: every class we can send marks for maps to a class_section that the Nigri sync service knows
// ("Unknown class_section: B5 ET" on live, 2026-12-06: the service only knew B3 ET/WT). Nothing here talks to Nigri.
// Set PRINT_NIGRI_CLASS_TABLE=1 to print the full mapping table.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const root = __dirname + '/..';
const SECTIONS = JSON.parse(fs.readFileSync(root + '/shared/nigri-class-sections.json', 'utf8')).sections;
const w = {}; vm.runInNewContext(fs.readFileSync(root + '/record_pesukim/weekly-nigri-roster.js', 'utf8'), { window: w });
const R = w.WEEKLY_NIGRI_ROSTER;

test('the shared list has the 18 Nigri classes, no duplicates, written the way Nigri writes them', () => {
  assert.equal(SECTIONS.length, 18); assert.equal(new Set(SECTIONS).size, 18);
  for (const s of SECTIONS) assert.match(s, /^B[2-8] (ET|WT)( [12])?$/, s);
});

test('every site class (B3 ET/WT, B2-B8 ET/WT, ET 1/ET 2, Morning/Afternoon) maps to a class_section the service knows', () => {
  const keys = Object.keys(R.rosters);
  assert.ok(keys.length >= 31);
  const rows = [];
  for (const k of keys) {
    const sec = R.classSections[k];
    assert.ok(SECTIONS.includes(sec), k + ' -> "' + sec + '" is not a known Nigri class_section');
    assert.ok(R.classTitles[k], k + ' has a title');
    rows.push([R.classTitles[k], k, sec]);
  }
  assert.deepEqual([...new Set(Object.values(R.classSections))].sort(), [...SECTIONS].sort(), 'every Nigri class has at least one site class');
  assert.equal(R.classSections.b5_et_morning, 'B5 ET'); assert.equal(R.classSections.b5_et_afternoon, 'B5 ET');
  assert.equal(R.classSections.et, 'B3 ET'); assert.equal(R.classSections.wt, 'B3 WT');
  if (process.env.PRINT_NIGRI_CLASS_TABLE) console.log(rows.map(r => r.join(' | ')).join('\n'));
});

test('the Weekly Quiz send also names the quiz student (student_id) so the service can find a non-B3 boy\'s Nigri id', () => {
  const src = fs.readFileSync(root + '/weekly-quiz/nigri-quiz-marks.js', 'utf8');
  assert.match(src, /students: g\.boys\.map\(x => \{[\s\S]{0,400}?\{ name: x\.nigriName, student_id: x\.id,/);   // each boy also gets his PDF report (18 Dec)
  const core = fs.readFileSync(root + '/shared/weekly-practice-marks-core.js', 'utf8');
  assert.match(core, /name: nigriNames\[r\.sid\], student_id: r\.id \|\| r\.sid,/);
});
