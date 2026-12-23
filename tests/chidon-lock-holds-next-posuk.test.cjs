const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
// Chumash חידון (record_pesukim/student.html?mode=quiz): when the class or the tool is locked, Next/Prev Posuk and the
// posuk menus must not load or move to any posuk behind the lock cover.
const html=fs.readFileSync('record_pesukim/student.html','utf8');
const fn=(name)=>{const i=html.indexOf('async function '+name+'(');assert.ok(i>0,name);return html.slice(i,i+400)};
test('the lock check exists and reads both the class gate and the tool lock',()=>{
  const i=html.indexOf('function toolIsLockedNow(');assert.ok(i>0);
  const body=html.slice(i,i+500);
  assert.match(body,/B3GameGate/);assert.match(body,/B3StudentLock/);
});
test('goToPosuk refuses first thing while locked',()=>{
  assert.match(fn('goToPosuk'),/\{\s*if\(toolIsLockedNow\(\)\)\{sayClosed\(\);return;\}/);
});
test('loading the selected pesukim refuses while locked',()=>{
  assert.match(fn('loadSelectedPesukim'),/\{\s*if\(toolIsLockedNow\(\)\)\{\s*resetScroll\(\);\s*sayClosed\(\);\s*return;\s*\}/);
});
test('the game gate exposes isLocked and the student lock exposes feature + isLocked',()=>{
  assert.match(fs.readFileSync('game-gate.js','utf8'),/window\.B3GameGate = \{[^}]*isLocked/);
  assert.match(fs.readFileSync('student-lock.js','utf8'),/feature: feature,\s*\n\s*isLocked:/);
});
