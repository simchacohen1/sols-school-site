// Teacher Google sign-in on phones (2026-12-13).
// On an iPhone the Google pop-up opened as a new tab, its hand-back page was
// blocked ("Pop-ups blocked on auth.sols.tools") and sols.tools stayed blank.
// Phones and tablets now sign in by redirect and the returning page finishes
// the sign-in (or explains why it failed). Computers keep the pop-up.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const source = fs.readFileSync('site-settings.js', 'utf8');

const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1';
const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const WINDOWS_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const teacher = { uid: 'teacher-uid', email: 'teacher@school.test', emailVerified: true, providerData: [{ providerId: 'google.com' }] };
const stranger = { uid: 'other-uid', email: 'someone@gmail.test', emailVerified: true, providerData: [{ providerId: 'google.com' }] };

function setup({ ua = WINDOWS_CHROME, touch = 0, session = {}, redirectResult = null, redirectError = null, popupError = null } = {}) {
  const data = new Map(Object.entries(session));
  const sessionStorage = { getItem: k => data.has(k) ? data.get(k) : null, setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k) };
  const callbacks = [];
  const fire = u => { for (const cb of callbacks) cb(u); };
  const auth = {
    currentUser: null,
    setPersistence: async p => { auth.persistence = p; },
    updateCurrentUser: async u => { auth.currentUser = u; fire(u); },
    onAuthStateChanged: cb => { callbacks.push(cb); queueMicrotask(() => cb(auth.currentUser)); return () => {}; },
    signOut: async () => { const had = auth.currentUser; auth.currentUser = null; if (had) fire(null); },
  };
  const calls = [];
  const savedAuth = {
    currentUser: redirectResult ? redirectResult.user : null,
    authStateReady: async () => {},
    setPersistence: async p => { savedAuth.persistence = p; },
    signInWithPopup: async () => { calls.push('popup'); if (popupError) throw popupError; savedAuth.currentUser = teacher; return { user: teacher }; },
    signInWithRedirect: async () => { calls.push('redirect'); },
    getRedirectResult: async () => { calls.push('getRedirectResult'); if (redirectError) throw redirectError; return redirectResult || { user: null }; },
    signOut: async () => { savedAuth.currentUser = null; },
  };
  // Only teacher-uid is an active admin record; everyone else has no teacher record and no invitation.
  const values = { 'b3Games/admins/teacher-uid': { active: true } };
  const firebase = {
    apps: [{}], app: () => ({ auth: () => savedAuth }), auth: () => auth,
    database: () => ({ ref: path => ({ once: async () => ({ val: () => values[path] ?? null }), update: async () => {}, on() {}, off() {} }) }),
  };
  firebase.auth.Auth = { Persistence: { LOCAL: 'LOCAL', SESSION: 'SESSION' } };
  firebase.auth.GoogleAuthProvider = class { setCustomParameters() {} };
  const window = {
    firebase,
    navigator: { userAgent: ua, maxTouchPoints: touch },
    B3_FIREBASE_CONFIG: Object.fromEntries(['apiKey', 'authDomain', 'databaseURL', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'].map(k => [k, 'test'])),
  };
  vm.runInNewContext(source, {
    window, firebase, sessionStorage, setTimeout, clearTimeout, queueMicrotask,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { readyState: 'loading', addEventListener() {}, getElementsByTagName: () => [] },
    location: { href: 'https://example.test/' }, URL, console: { ...console, warn() {}, error() {} }, Intl, Date, fetch: async () => { throw new Error('no network in tests'); },
  });
  return { api: window.B3SiteSettings, auth, savedAuth, calls, sessionStorage };
}
const settle = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };

for (const [name, ua, touch] of [['iPhone Chrome', IPHONE_CHROME, 5], ['iPhone Safari', IPHONE_SAFARI, 5], ['Android phone', ANDROID, 5], ['iPad (desktop site)', IPAD_DESKTOP, 5]]) {
  test(`${name}: Sign in with Google goes by redirect, never a pop-up`, async () => {
    const t = setup({ ua, touch });
    const result = await t.api.signInWithGoogle();
    assert.equal(result, null, 'a redirect has no immediate user');
    assert.deepEqual(t.calls, ['redirect']);
    assert.equal(t.savedAuth.persistence, 'LOCAL', 'the login is still remembered for other tabs');
    assert.ok(t.sessionStorage.getItem('b3GoogleRedirectSignIn'), 'the page knows to finish the trip when it comes back');
  });
}

test('computer: Sign in with Google still uses the pop-up', async () => {
  const t = setup({ ua: WINDOWS_CHROME });
  const user = await t.api.signInWithGoogle();
  assert.deepEqual(t.calls, ['popup']);
  assert.equal(user, teacher);
  assert.equal(t.sessionStorage.getItem('b3GoogleRedirectSignIn'), null);
});

test('computer: a blocked pop-up falls back to the redirect', async () => {
  const t = setup({ ua: WINDOWS_CHROME, popupError: Object.assign(new Error('blocked'), { code: 'auth/popup-blocked' }) });
  const result = await t.api.signInWithGoogle();
  assert.equal(result, null);
  assert.deepEqual(t.calls, ['popup', 'redirect']);
  assert.ok(t.sessionStorage.getItem('b3GoogleRedirectSignIn'));
});

test('coming back from Google as a real teacher finishes the sign-in in this tab', async () => {
  const t = setup({ ua: IPHONE_CHROME, touch: 5, session: { b3GoogleRedirectSignIn: '1' }, redirectResult: { user: teacher } });
  const seen = [];
  t.api.onAuthStateChanged((user, authorized) => seen.push([user && user.uid, authorized]));
  await settle();
  assert.ok(t.calls.includes('getRedirectResult'));
  assert.equal(t.auth.currentUser, teacher, 'the login is copied into this tab');
  assert.equal(t.auth.persistence, 'SESSION');
  assert.deepEqual(seen.at(-1), ['teacher-uid', true], 'the page is told an authorized teacher signed in');
  assert.equal(t.sessionStorage.getItem('b3GoogleRedirectSignIn'), null, 'the trip is finished once');
  assert.equal(t.api.takeGoogleSignInError(), '');
});

test('coming back with a Google account that is not a teacher signs it out and says why', async () => {
  const t = setup({ ua: IPHONE_CHROME, touch: 5, session: { b3GoogleRedirectSignIn: '1' }, redirectResult: { user: stranger } });
  const seen = [];
  t.api.onAuthStateChanged((user, authorized) => seen.push([user && user.uid, authorized]));
  await settle(10);
  assert.equal(t.auth.currentUser, null);
  assert.equal(t.savedAuth.currentUser, null, 'the wrong account is not remembered');
  assert.deepEqual(seen.at(-1), [null, false], 'the page ends on the sign-in screen, not blank');
  const message = t.api.takeGoogleSignInError();
  assert.match(message, /someone@gmail\.test/, 'the message names the account that was used');
  assert.match(message, /not set up as a Fun Torah Tools teacher/);
  assert.equal(t.api.takeGoogleSignInError(), '', 'the message is shown once');
});

test('a failed return from Google never leaves the page waiting', async () => {
  const t = setup({ ua: IPHONE_SAFARI, touch: 5, session: { b3GoogleRedirectSignIn: '1' }, redirectError: Object.assign(new Error('x'), { code: 'auth/network-request-failed' }) });
  const seen = [];
  t.api.onAuthStateChanged((user, authorized) => seen.push([user && user.uid, authorized]));
  await settle();
  assert.deepEqual(seen.at(-1), [null, false]);
  assert.match(t.api.takeGoogleSignInError(), /did not finish \(auth\/network-request-failed\)/);
  assert.equal(t.sessionStorage.getItem('b3GoogleRedirectSignIn'), null);
});

test('a normal page load (no sign-in trip) never asks Google for a redirect result', async () => {
  const t = setup({ ua: IPHONE_CHROME, touch: 5 });
  t.api.onAuthStateChanged(() => {});
  await settle();
  assert.ok(!t.calls.includes('getRedirectResult'));
});

test('home page and Teacher Home show the reason a phone sign-in failed', () => {
  const home = fs.readFileSync('index.html', 'utf8');
  assert.match(home, /takeGoogleSignInError/);
  assert.match(home, /b3-google-signin-error/);
  assert.match(home, /Opening Google sign-in/);
  const teacherHome = fs.readFileSync('teacher-home.html', 'utf8');
  assert.match(teacherHome, /api\.takeGoogleSignInError/);
});
