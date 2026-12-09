const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync('record_pesukim/teacher.html','utf8');
const tab=html.slice(html.indexOf('async function loadClassPesukimTab'),html.indexOf('Translation recordings (teacher voice'));
test('class Pesukim tab offers a Sefer menu for both ends, Bereishis through Devarim',()=>{
  assert.match(tab,/\[startPerek,endPerek\]\.forEach\(fillChumashPerekOptions\)/);
  const fn=html.slice(html.indexOf('function fillChumashPerekOptions'),html.indexOf('function setChumashPerek'));
  assert.match(fn,/SEFER_ORDER\.forEach/);
  const books=[...html.matchAll(/^  "(\w+)": \{ sefaria:"\w+"/gm)].map(m=>m[1]);
  assert.deepEqual(books,['Bereishis','Shemos','Vayikra','Bamidbar','Devarim']);
});
test('the saved window keeps the sefer of each end',()=>{
  assert.match(tab,/startSefer:s0\.sefer/);assert.match(tab,/endSefer:e0\.sefer/);
  assert.match(tab,/chumashPosition\(e0\.sefer,e0\.perek,ev\)<chumashPosition\(s0\.sefer,s0\.perek,sv\)/);
});
test('the tab text does not claim the choice is limited to Bereishis',()=>{
  assert.doesNotMatch(tab,/from Sefer Bereishis/i);
  assert.match(tab,/Bereishis through Devarim/);
});
test('a regular teacher on a non-ET/WT class gets this tab; ET/WT stays owner-only',()=>{
  assert.match(html,/if\(ownSpaceClassId\(\)\)document\.getElementById\('accessTabBtn'\)/);
  assert.match(html,/const ownClass=ownSpaceClassId\(\);\s*if\(ownClass\)return loadClassPesukimTab\(ownClass\)/);
});
test('rules let an assigned active teacher write the class posukPracticeLimit',()=>{
  const r=JSON.parse(fs.readFileSync('firebase-rules.json','utf8')).rules.b3Games.workspaces.$workspaceId.classes.$classId.posukPracticeLimit['.write'];
  assert.match(r,/teachers\/' \+ auth\.uid \+ '\/active'\)\.val\(\) == true/);
  assert.match(r,/classIds\/' \+ \$classId\)\.val\(\) == true/);
});
