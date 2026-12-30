'use strict';
// One teacher account, signed in different ways, with REAL tokens from the Auth emulator (not hand-written claims), against the real rules.
// Everything is the same account (same uid, same verified address, same claimed invitation), so only the sign-in method differs.
// Uses the staging copy of the rules: it has a fictional owner, and staging-rules-match-live.test.cjs proves it is otherwise the same.
// Run: B3_RUN_AUTH_EMULATOR_TESTS=1 firebase emulators:exec --project demo-b3-provider --config firebase.security-test.json --only auth,database "node --test tests/nigri-google-provider-emulator.test.cjs"
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const on = process.env.B3_RUN_AUTH_EMULATOR_TESTS === '1', NS = 'demo-b3-provider';
const AUTH = 'http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/', DB = 'http://127.0.0.1:19100/', W = 'b3Games/workspaces/b3-2026/';
const CLAUSE = "auth.token.firebase.sign_in_provider == 'google.com' && ";
const MAIL = 'fictional.teacher@example.test', PASSWORD = 'fictional-only-1';
const auth = async (action, body) => { const r = await fetch(AUTH + action + '?key=fake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true, ...body }) }); const out = await r.json(); assert.equal(r.status, 200, action + ' ' + JSON.stringify(out)); return out; };
const idp = (providerId, sub, extra) => auth('accounts:signInWithIdp', { requestUri: 'http://localhost', returnIdpCredential: true, postBody: new URLSearchParams({ providerId, id_token: JSON.stringify({ sub, email: MAIL, email_verified: true, name: 'Fictional Teacher' }) }).toString(), ...extra });
const claims = token => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
const put = async (p, raw) => { const r = await fetch(DB + p + '.json?ns=' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: raw }); assert.equal(r.status, 200, 'write ' + p); };
const putRules = text => put('.settings/rules', text), putData = (p, v) => put(p, JSON.stringify(v));
const read = async (token, p) => (await fetch(DB + p + '.json?ns=' + NS + (token ? '&auth=' + token : ''))).status;

(on ? test : test.skip)('the same teacher: Google sign-in is let in, every other sign-in method is refused', async () => {
  const strict = fs.readFileSync(path.join(__dirname, '../staging/database.rules.json'), 'utf8');
  assert.equal(strict.split(CLAUSE).length, 2, 'the Google condition is in exactly one rule');
  const google = await idp('google.com', 'google-1'), uid = google.localId, invite = 'fictional_teacher_example_test';
  await auth('accounts:update', { idToken: google.idToken, password: PASSWORD });
  for (const p of ['github.com', 'microsoft.com', 'apple.com']) { const fresh = await idp('google.com', 'google-1'); await idp(p, p + '-1', { idToken: fresh.idToken }); }
  const tokens = {
    'google.com': (await idp('google.com', 'google-1')).idToken,
    password: (await auth('accounts:signInWithPassword', { email: MAIL, password: PASSWORD })).idToken,
    'github.com': (await idp('github.com', 'github.com-1')).idToken, 'microsoft.com': (await idp('microsoft.com', 'microsoft.com-1')).idToken, 'apple.com': (await idp('apple.com', 'apple.com-1')).idToken,
    custom: (await auth('accounts:signInWithCustomToken', { token: JSON.stringify({ uid }) })).idToken
  };
  for (const [p, t] of Object.entries(tokens)) { const c = claims(t); assert.deepEqual([c.firebase.sign_in_provider, c.sub, c.email, c.email_verified], [p, uid, MAIL, true], 'only the method differs: ' + p); }
  const anon = (await auth('accounts:signUp', {})).idToken;
  // A Google session keeps its method when the token is renewed (every hour, and in a new tab).
  const r = await fetch('http://127.0.0.1:19099/securetoken.googleapis.com/v1/token?key=fake', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: google.refreshToken }) });
  const renewed = (await r.json()).id_token;
  assert.equal(claims(renewed).firebase.sign_in_provider, 'google.com');

  await putRules(strict);
  await putData('b3Games', { workspaces: { 'b3-2026': {
    teachers: { [uid]: { uid, email: MAIL, role: 'teacher', accountType: 'teacher', active: true, inviteId: invite, classIds: { et: true } } },
    teacherInvites: { [invite]: { email: MAIL, name: 'Fictional Teacher', active: true, claimedUid: uid, schoolId: 'school_on', classIds: { et: true } } },
    schools: { school_on: { name: 'Fictional school', syncsToNigri: true }, school_other: { name: 'Other', syncsToNigri: true } } } } });
  const FLAG = W + 'schools/school_on/syncsToNigri';
  const result = async () => { const out = {}; for (const [p, t] of Object.entries({ ...tokens, 'google.com, renewed': renewed, anonymous: anon, 'signed out': '' })) out[p] = await read(t, FLAG); return out; };
  const now = await result(); console.log('with the Google condition   ', JSON.stringify(now));
  for (const [p, s] of Object.entries(now)) assert.equal(s, /^google\.com/.test(p) ? 200 : 401, p);
  // Google alone is not enough: every other condition still counts.
  for (const p of ['schools', 'schools/school_on', 'schools/school_on/name', 'schools/school_other/syncsToNigri']) assert.equal(await read(tokens['google.com'], W + p), 401, p);
  for (const [p, v, back] of [['teachers/' + uid + '/active', false, true], ['teachers/' + uid + '/accountType', 'principal', 'teacher'], ['teacherInvites/' + invite + '/active', false, true], ['teacherInvites/' + invite + '/claimedUid', 'someone_else', uid],
    ['teacherInvites/' + invite + '/email', 'else@example.test', MAIL], ['teacherInvites/' + invite + '/schoolId', 'school_other', 'school_on'], ['teacherInvites/' + invite + '/accountType', 'principal', null]]) {
    await putData(W + p, v); assert.equal(await read(tokens['google.com'], FLAG), 401, p + ' = ' + v);
    await putData(W + p, back); assert.equal(await read(tokens['google.com'], FLAG), 200, p + ' put back');
  }
  // The rule of PR 1619 (without the Google condition), for comparison.
  await putRules(strict.replace(CLAUSE, ''));
  const before = await result(); console.log('without the Google condition', JSON.stringify(before));
  assert.equal(before.password, 200, 'this is what the stricter rule closes'); assert.equal(before.anonymous, 401); assert.equal(before['signed out'], 401);
});
