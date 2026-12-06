'use strict';
// Owner's Nigri student id import: reading the file, matching, odd classes, what is saved. FAKE names and ids only.
// The real export is never in the repo; this file builds a fake .xlsx in memory.
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');
const I = require('../sync-to-nigri/nigri-student-import-core.js');

// ---- a tiny fake .xlsx builder (zip of xml) ----
function crc32(buf) { let c, crc = ~0; for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function zip(files, { store = false } = {}) {
  const parts = [], central = []; let offset = 0;
  Object.entries(files).forEach(([name, text]) => {
    const raw = Buffer.from(text, 'utf8'), data = store ? raw : zlib.deflateRawSync(raw), nameB = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(store ? 0 : 8, 8); lh.writeUInt32LE(crc32(raw), 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nameB.length, 26);
    parts.push(lh, nameB, data);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(store ? 0 : 8, 10); ch.writeUInt32LE(crc32(raw), 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nameB.length, 28); ch.writeUInt32LE(offset, 42);
    central.push(ch, nameB); offset += 30 + nameB.length + data.length;
  });
  const cd = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, end]));
}
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function xlsx(rows, opts) {
  const strings = [], idx = new Map();
  const sidx = s => { if (!idx.has(s)) { idx.set(s, strings.length); strings.push(s); } return idx.get(s); };
  const colName = i => String.fromCharCode(65 + i);
  const sheet = '<?xml version="1.0"?><worksheet><sheetData>' + rows.map((r, ri) => '<row r="' + (ri + 1) + '">' + r.map((v, ci) => v === '' || v == null ? '' :
    (typeof v === 'number' ? '<c r="' + colName(ci) + (ri + 1) + '"><v>' + v + '</v></c>' : '<c r="' + colName(ci) + (ri + 1) + '" t="s"><v>' + sidx(String(v)) + '</v></c>')).join('') + '</row>').join('') + '</sheetData></worksheet>';
  const sst = '<?xml version="1.0"?><sst>' + strings.map(s => '<si><t xml:space="preserve">' + esc(s) + '</t></si>').join('') + '</sst>';
  return zip({ '[Content_Types].xml': '<x/>', 'xl/workbook.xml': '<workbook/>', 'xl/sharedStrings.xml': sst, 'xl/worksheets/sheet1.xml': sheet }, opts);
}
const HEAD = ['LastName', 'kidFirst', 'childID', 'childGrades', 'totalDaySection', '', ''];
const row = (last, first, id, grade, day = 'Full Day') => [last, first, String(id), grade, day, '', ''];

// ---- fake school ----
const site = [
  { id: 'et3', name: 'B3 ET Morning', students: [{ id: 'dovid_fakeman', name: 'Dovid Fakeman' }, { id: 'moshe_faker', name: 'Moshe Chaim Faker' }, { id: 'zalman_dup1', name: 'Zalman Samedude' }, { id: 'zalman_dup2', name: 'Zalman Samedude' }] },
  { id: 'wt3', name: 'B3 WT Morning', students: [{ id: 'levi_fakest', name: 'Levi Fakest' }] },
  { id: 'et8a', name: 'B8 ET 1', students: [{ id: 'yossi_eight', name: 'Yossi Eightson' }, { id: 'avrum_eight', name: 'Avrum Eightson' }] },
  { id: 'wt8', name: 'B8 WT', students: [{ id: 'shmuel_wt', name: 'Shmuel Weston' }] }
];

test('reads a real-shaped xlsx: shared strings, numbers, blank cells, Hebrew, entities', async () => {
  const rows = await I.readXlsx(xlsx([HEAD, row('Fake & Sons', 'Dovid', 5001, 'B3 ET'), ['Faker', 'שלמה', 5002, 'B3 ET', 'Full Day', '', 'כהן']].map(r => r.map(c => c))));
  assert.deepEqual(rows[0].slice(0, 5), HEAD.slice(0, 5));
  assert.equal(rows[1][0], 'Fake & Sons');
  assert.equal(rows[2][1], 'שלמה');
  assert.equal(rows[2][2], '5002', 'a number cell becomes text');
  assert.equal(rows[2][6], 'כהן');
});

test('reads stored (not compressed) zips too, and refuses things that are not an xlsx or are too big', async () => {
  assert.equal((await I.readXlsx(xlsx([HEAD, row('Fakeman', 'Dovid', 1, 'B3 ET')], { store: true })))[1][2], '1');
  await assert.rejects(() => I.readXlsx(new Uint8Array(Buffer.from('this is not a zip file at all, just text'))), /does not look like an Excel/);
  await assert.rejects(() => I.readXlsx(new Uint8Array(I.MAX_FILE + 10)), /too big/);
  await assert.rejects(() => I.readXlsx(zip({ 'readme.txt': 'hi' })), /no sheet/);
});

test('csv works too (quotes and commas)', () => {
  const rows = I.parseCsv('LastName,kidFirst,childID,childGrades\n"Fakeman, Jr",Dovid,5001,B3 ET\n');
  assert.deepEqual(rows[1], ['Fakeman, Jr', 'Dovid', '5001', 'B3 ET']);
});

test('columns are found by name; the two unnamed columns after totalDaySection are the Hebrew last/first name', () => {
  const unnamed = I.parseRows([HEAD, ['Faker', 'Moshe', '5002', 'B3 ET', 'Full Day', 'כהן', 'משה']]);
  assert.equal(unnamed.students[0].lastHe, 'כהן'); assert.equal(unnamed.students[0].firstHe, 'משה');
  const named = I.parseRows([['FirstName_he', 'childGrades', 'childID', 'kidFirst', 'LastName', 'LastName_he'], ['משה', 'B3 ET', '5002', 'Moshe', 'Faker', 'כהן']]);
  assert.equal(named.students[0].first, 'Moshe'); assert.equal(named.students[0].firstHe, 'משה'); assert.equal(named.students[0].lastHe, 'כהן');
  const missing = I.parseRows([['Name', 'Grade'], ['x', 'y']]);
  assert.equal(missing.columnsOk, false); assert.match(missing.problems[0], /childID/);
});

test('rows with no valid childID or a repeated childID are skipped and reported', () => {
  const r = I.parseRows([HEAD, row('Fakeman', 'Dovid', 5001, 'B3 ET'), row('Bad', 'Row', 'abc', 'B3 ET'), row('Dup', 'Row', 5001, 'B3 ET'), ['', '', '', '', '', '', '']]);
  assert.equal(r.students.length, 1);
  assert.equal(r.problems.length, 2);
  assert.match(r.problems.join(' '), /Row 3.*no valid childID/); assert.match(r.problems.join(' '), /Row 4.*repeats childID 5001/);
});

test('odd classes are flagged: "B8" and "B8 / B8 ET 1"; normal ones are not', () => {
  assert.deepEqual(I.parseGrades('B3 ET'), { labels: ['B3 ET'], odd: false, reason: '' });
  assert.deepEqual(I.parseGrades('B7 ET 2').odd, false);
  assert.equal(I.parseGrades('B8').odd, true);
  const two = I.parseGrades('B8 / B8 ET 1');
  assert.deepEqual(two.labels, ['B8', 'B8 ET 1']); assert.equal(two.odd, true); assert.match(two.reason, /more than one/);
  assert.equal(I.parseGrades('').odd, true);
});

function run(rows, opts) { return I.matchStudents(I.parseRows([HEAD, ...rows]).students, site, opts); }

test('names (either order) match inside the right class; Matched X of Y per class', () => {
  const r = run([row('Fakeman', 'Dovid', 5001, 'B3 ET'), row('Faker', 'Moshe', 5002, 'B3 ET'), row('Fakest', 'Levi', 5003, 'B3 WT'), row('Nomatch', 'Zev', 5004, 'B3 ET')]);
  assert.equal(r.rows.find(x => x.childID === '5001').siteStudentId, 'dovid_fakeman');
  assert.equal(r.rows.find(x => x.childID === '5002').siteStudentId, 'moshe_faker', 'Moshe Faker fits Moshe Chaim Faker');
  assert.equal(r.rows.find(x => x.childID === '5003').siteStudentId, 'levi_fakest');
  assert.equal(r.rows.find(x => x.childID === '5004').siteStudentId, undefined);
  assert.equal(I.summaryText(r), 'Matched 3 of 4');
  const g = Object.fromEntries(r.groups.map(x => [x.label, [x.matched, x.total]]));
  assert.deepEqual(g, { 'B3 ET': [2, 3], 'B3 WT': [1, 1] });
  assert.deepEqual(r.groups.find(x => x.label === 'B3 ET').ourClasses, ['B3 ET Morning']);
  assert.deepEqual(r.unmatched.map(x => x.childID), ['5004']);
});

test('a boy is never matched to a student of another class just because the name fits', () => {
  const r = run([row('Fakest', 'Levi', 5003, 'B3 ET')]);   // Levi Fakest is in B3 WT only
  assert.equal(r.rows[0].siteStudentId, undefined);
});

test('two of our students with the same name are not guessed; two boys fitting one student are both left for the owner', () => {
  const r = run([row('Samedude', 'Zalman', 5010, 'B3 ET'), row('Fakeman', 'Dovid', 5001, 'B3 ET'), row('Fakeman', 'Dovid', 5011, 'B3 ET')]);
  assert.equal(r.rows[0].siteStudentId, undefined, 'tie between two Zalmans');
  assert.equal(r.rows[1].siteStudentId, undefined); assert.equal(r.rows[2].siteStudentId, undefined);
  assert.match(r.rows[1].flag, /same student/);
});

test('odd classes are flagged and still matched by name inside every class that fits', () => {
  const r = run([row('Eightson', 'Yossi', 5020, 'B8'), row('Weston', 'Shmuel', 5021, 'B8 / B8 ET 1'), row('Eightson', 'Avrum', 5022, 'B8 ET 1')]);
  assert.equal(r.rows[0].siteStudentId, 'yossi_eight'); assert.equal(r.rows[0].odd, true);
  assert.equal(r.rows[1].siteStudentId, 'shmuel_wt'); assert.match(r.rows[1].oddReason, /more than one/);
  assert.equal(r.rows[2].siteStudentId, 'avrum_eight'); assert.equal(r.rows[2].odd, false);
  assert.deepEqual(r.oddRows.map(x => x.gradeText), ['B8', 'B8 / B8 ET 1']);
  assert.deepEqual(r.groups.map(g => [g.label, g.odd]), [['B8 ET 1', false], ['B8', true], ['B8 / B8 ET 1', true]], 'odd classes are listed after the normal ones');
});

test('Hebrew names match a Hebrew-named student of ours', () => {
  const heSite = [{ id: 'c1', name: 'B3 ET', students: [{ id: 'moshe_he', name: 'משה כהן' }, { id: 'other', name: 'דוד לוי' }] }];
  const rows = I.parseRows([HEAD, ['Cohen', 'Moshe', '5030', 'B3 ET', 'Full Day', 'כהן', 'משה']]).students;
  assert.equal(I.matchStudents(rows, heSite).rows[0].siteStudentId, 'moshe_he');
});

test('a class of the file that we do not have leaves its boys unmatched, with every student offered in the picker', () => {
  const r = run([row('Fakeman', 'Dovid', 5001, 'B9 ET')]);
  assert.equal(r.rows[0].siteStudentId, undefined);
  assert.deepEqual(r.groups[0].ourClasses, []);
  const c = I.choices(r, '5001');
  assert.equal(c.inClass.length, 0); assert.ok(c.others.some(s => s.id === 'dovid_fakeman'));
});

test('the picker: class students first, a student already matched to another boy is not offered, assigning moves him, clearing frees him', () => {
  const r = run([row('Fakeman', 'Dovid', 5001, 'B3 ET'), row('Nomatch', 'Zev', 5004, 'B3 ET')]);
  let c = I.choices(r, '5004');
  assert.ok(c.inClass.some(s => s.id === 'zalman_dup1')); assert.ok(!c.inClass.some(s => s.id === 'dovid_fakeman') && !c.others.some(s => s.id === 'dovid_fakeman'));
  I.assign(r, '5004', 'zalman_dup1');
  assert.equal(r.rows[1].siteStudentId, 'zalman_dup1'); assert.equal(I.summaryText(r), 'Matched 2 of 2'); assert.equal(r.unmatched.length, 0);
  I.assign(r, '5004', 'dovid_fakeman');   // moves him from 5001
  assert.equal(r.rows[0].siteStudentId, undefined); assert.equal(r.rows[1].siteStudentId, 'dovid_fakeman');
  I.assign(r, '5004', '');
  assert.equal(r.rows[1].siteStudentId, undefined);
  assert.ok(I.choices(r, '5004').inClass.some(s => s.id === 'dovid_fakeman'));
});

test('a saved earlier import is kept when the file is imported again (including a hand-picked match)', () => {
  const r = run([row('Nomatch', 'Zev', 5004, 'B3 ET')], { saved: { zalman_dup2: '5004', gone_student: '9999' } });
  assert.equal(r.rows[0].siteStudentId, 'zalman_dup2'); assert.equal(r.rows[0].how, 'saved');
});

test('the save holds ONLY { ourStudentId: childID }: no names, grades, day section or Hebrew', () => {
  const r = run([row('Fakeman', 'Dovid', 5001, 'B3 ET'), row('Faker', 'Moshe', 5002, 'B3 ET'), row('Nomatch', 'Zev', 5004, 'B3 ET')]);
  const payload = I.savePayload(r);
  assert.deepEqual(payload, { ids: { dovid_fakeman: '5001', moshe_faker: '5002' } });
  const flat = JSON.stringify(payload);
  for (const bad of ['Fakeman', 'Dovid', 'Zev', 'B3 ET', 'Full Day', 'Nomatch']) assert.ok(!flat.includes(bad), bad);
});

test('saving one school keeps the ids already saved for students of other schools, and drops stale ones of this school', () => {
  const r = run([row('Fakeman', 'Dovid', 5001, 'B3 ET')]);
  const payload = I.savePayload(r, { other_school_kid: '777', moshe_faker: '5002' });   // moshe_faker is in this school but not matched now
  assert.deepEqual(payload, { ids: { other_school_kid: '777', dovid_fakeman: '5001' } });
});

test('wiring: the admin page loads the import, the file is read in the browser only, and only ids go to the service', () => {
  const root = path.join(__dirname, '..');
  const admin = fs.readFileSync(path.join(root, 'owner-admin.html'), 'utf8');
  for (const f of ['nigri-name-match.js', 'nigri-student-import-core.js', 'nigri-student-import.js']) assert.match(admin, new RegExp(f.replace('.', '\\.')), f);
  assert.match(admin, /data-view="nigri"/);
  const ui = fs.readFileSync(path.join(root, 'sync-to-nigri/nigri-student-import.js'), 'utf8');
  const code = ui.split('\n').filter(l => !l.trim().startsWith('*') && !l.trim().startsWith('//') && !l.trim().startsWith('/*')).join('\n');
  assert.ok(!/localStorage|sessionStorage|indexedDB|console\./.test(code), 'file data is never stored or logged');
  assert.match(code, /\/nigri-student-ids/);
  assert.match(code, /nigri-auth\.js/, 'the sign-in helper is loaded when the section opens');
  assert.ok(!/nigri-auth\.js/.test(admin), 'the admin page itself does not load it (the school-gate rule for pages that reach the sync service)');
  assert.ok(!/\bnames?\s*:|gradeText|childGrades/.test(code.slice(code.indexOf('async function save'), code.indexOf('async function save') + 900)), 'the save sends ids only');
});

test('no Nigri export or student list is committed (the xlsx, csv or json exports stay out of git)', () => {
  const root = path.join(__dirname, '..');
  const tracked = require('node:child_process').execSync('git ls-files', { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n');
  assert.ok(!tracked.some(f => /students[ _-]*with[ _-]*id|KidsExport|TeacherChilds/i.test(f)), 'no Nigri student export in git');
  const ignore = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
  assert.match(ignore, /students\*with\*id/); assert.match(ignore, /KidsExport/);
});
