const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
// Prize Store Cancel looked like it did nothing when a browser blocked pop-up dialogs (confirm() answers "no" at once).
// The question must be asked in the page, and the cancel itself must still go to the server once.
const src=fs.readFileSync('student-rewards/student.js','utf8');
const body=src.slice(src.indexOf('async function cancelRequest('),src.indexOf('function showBlocked'));
test('Cancel asks its question inside the page, not with the browser confirm()',()=>{
  assert.ok(!/\bconfirm\(/.test(body),'cancelRequest must not call confirm()');
  assert.match(body,/await askYesNo\(/);
  assert.match(src,/function askYesNo\(/);
});
test('Cancel is sent to the server only after a yes, and a second press while busy or asking is ignored',()=>{
  assert.match(body,/if\(state\.busy\|\|document\.getElementById\('prizeAskBox'\)\)return/);
  assert.ok(body.indexOf('askYesNo(')<body.indexOf('C.CANCEL_URL'),'ask before calling the server');
  assert.ok(body.indexOf("if(!await askYesNo")<body.indexOf('state.busy=true'));
});
test('the page loads the new student.js version',()=>{
  // Any version from the cancel fix (2026-12-05) on; later changes (e.g. island coins) bump it again.
  const v=/student\.js\?g=1&v=(\d{8})/.exec(fs.readFileSync('student-rewards/student.html','utf8'));
  assert.ok(v&&Number(v[1])>=20261205,'student.js version is from the cancel fix or later');
});
