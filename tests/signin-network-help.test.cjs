// Regression: when an internet filter blocks Google's sign-in service, the boy (and the teacher box)
// is told exactly which addresses to allow, instead of "Firebase sign-in was interrupted" or the raw
// "Firebase: A network AuthError ... (auth/network-request-failed)".
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const help=require('../shared/signin-network-help.js');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');

test('recognises the Firebase network error by code and by its raw message',()=>{
  assert.equal(help.isNetworkBlock({code:'auth/network-request-failed'}),true);
  assert.equal(help.isNetworkBlock({message:'Firebase: A network AuthError (such as timeout, interrupted connection or unreachable host) has occurred. (auth/network-request-failed).'}),true);
  assert.equal(help.isNetworkBlock({code:'auth/popup-closed-by-user'}),false);
  assert.equal(help.isNetworkBlock(null),false);
});

test('teacher sign-in also treats the blocked-helper internal error as a filter block',()=>{
  assert.equal(help.isTeacherSignInBlocked({code:'auth/internal-error'}),true);
  assert.equal(help.isTeacherSignInBlocked({message:'Firebase: Error (auth/internal-error).'}),true);
  assert.equal(help.isTeacherSignInBlocked({code:'auth/network-request-failed'}),true);
  assert.equal(help.isTeacherSignInBlocked({code:'b3/unauthorized-user',message:'This Google account is not authorized'}),false);
  assert.equal(help.isNetworkBlock({code:'auth/internal-error'}),false,'boys keep the network-only check');
});

test('student message names the exact Google sign-in addresses and what to try',()=>{
  const m=help.studentMessage();
  assert.match(m,/passcode is right/);
  assert.match(m,/identitytoolkit\.googleapis\.com/);
  assert.match(m,/securetoken\.googleapis\.com/);
  assert.match(m,/Reload/);
  assert.match(m,/different internet connection/);
  assert.doesNotMatch(m,/Firebase/);
});

test('teacher message also names auth.sols.tools and the Google account pages',()=>{
  const m=help.teacherMessage();
  for(const host of ['auth.sols.tools','accounts.google.com','apis.google.com','identitytoolkit.googleapis.com','securetoken.googleapis.com'])assert.ok(m.includes(host),host);
  assert.doesNotMatch(m,/Firebase/);
});

test('home page loads the helper and uses it for the student and teacher sign-in errors',()=>{
  assert.match(html,/<script src="shared\/signin-network-help\.js\?v=[^"]+" defer><\/script>/);
  assert.doesNotMatch(html,/Firebase sign-in was interrupted/);
  assert.match(html,/FTTSignInNetworkHelp\?\.studentMessage\(\)/);
  assert.match(html,/FTTSignInNetworkHelp\?\.isTeacherSignInBlocked\(e\)\?window\.FTTSignInNetworkHelp\.teacherMessage\(\)/);
  assert.match(html,/help\.isTeacherSignInBlocked\(\{message:raw\}\)\?help\.teacherMessage\(\):raw/);
  // The one retry for a short connection drop stays.
  assert.match(html,/retryError\?\.code==="auth\/network-request-failed"/);
});
