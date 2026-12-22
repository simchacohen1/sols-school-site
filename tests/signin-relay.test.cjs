'use strict';
// Sign-in relay for boys behind home internet filters that block Google's sign-in addresses (21 Dec 2026).
// Server: backend/functions/signin-relay-core.cjs (+ staging copy). Page: the "Sign-in relay" block in domain-redirect.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const core = require('../backend/functions/signin-relay-core.cjs');
const KEY = 'AIza' + 'x'.repeat(35);

function fakeResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body), json: async () => body };
}
function deps(over = {}) {
  const calls = [];
  return {
    calls,
    fetchImpl: async (url, init) => { calls.push({ url, init }); return fakeResponse(200, { idToken: 'tok' }); },
    keyIsOurs: async k => k === KEY,
    isAllowedOrigin: o => o === 'https://sols.tools',
    log: () => {},
    ...over
  };
}
function req(over = {}) {
  return { method: 'POST', path: '/it/v1/accounts:signInWithCustomToken', query: { key: KEY },
    headers: { origin: 'https://sols.tools', 'content-type': 'application/json', 'x-client-version': 'Chrome/JsCore/12.15.0/FirebaseCore-web', cookie: 'secret=1' },
    rawBody: Buffer.from('{"token":"custom","returnSecureToken":true}'), ...over };
}

test('server: the live and staging copies of the core are identical', () => {
  assert.equal(read('backend/functions-staging/signin-relay-core.cjs'), read('backend/functions/signin-relay-core.cjs'));
});

test('server: passes the three sign-in calls to Google unchanged, with only the plain headers', async () => {
  for (const [p, url] of [
    ['/it/v1/accounts:signInWithCustomToken', 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken'],
    ['/it/v1/accounts:lookup', 'https://identitytoolkit.googleapis.com/v1/accounts:lookup'],
    ['/st/v1/token', 'https://securetoken.googleapis.com/v1/token']
  ]) {
    const d = deps();
    const out = await core.relay(req({ path: p }), d);
    assert.equal(out.status, 200);
    assert.deepEqual(JSON.parse(out.body), { idToken: 'tok' });
    assert.equal(d.calls.length, 1);
    assert.equal(d.calls[0].url, url + '?key=' + KEY);
    assert.equal(d.calls[0].init.body, '{"token":"custom","returnSecureToken":true}');
    const h = d.calls[0].init.headers;
    assert.equal(h['x-client-version'], 'Chrome/JsCore/12.15.0/FirebaseCore-web');
    assert.equal(h.Referer, 'https://sols.tools/');
    assert.equal(h.cookie, undefined, 'cookies are never passed on');
  }
});

test('server: Google\'s error answers come back as they are (so Firebase shows its usual messages)', async () => {
  const d = deps({ fetchImpl: async () => fakeResponse(400, { error: { message: 'INVALID_CUSTOM_TOKEN' } }) });
  const out = await core.relay(req(), d);
  assert.equal(out.status, 400);
  assert.match(out.body, /INVALID_CUSTOM_TOKEN/);
});

test('server: refuses anything that is not one of the three calls from our own pages with our own key', async () => {
  const cases = [
    [req({ path: '/it/v1/accounts:signUp' }), 404],
    [req({ path: '/it/v1/accounts:delete' }), 404],
    [req({ path: '/it/v1/accounts:signInWithIdp' }), 404],
    [req({ path: '/../v1/token' }), 404],
    [req({ method: 'GET' }), 405],
    [req({ headers: { 'content-type': 'application/json' } }), 403],
    [req({ headers: { origin: 'https://evil.example', 'content-type': 'application/json' } }), 403],
    [req({ query: { key: 'AIza' + 'y'.repeat(35) } }), 403],
    [req({ query: {} }), 403],
    [req({ headers: { origin: 'https://sols.tools', 'content-type': 'text/plain' } }), 415],
    [req({ rawBody: Buffer.alloc(core.MAX_BODY + 1, 97) }), 413]
  ];
  for (const [r, status] of cases) {
    const d = deps();
    const out = await core.relay(r, d);
    assert.equal(out.status, status, r.path + ' ' + JSON.stringify(r.headers));
    assert.equal(d.calls.length, 0, 'nothing is sent to Google');
  }
});

test('server: an unreachable Google gives 504, and the log never holds tokens or bodies', async () => {
  const logs = [];
  const d = deps({ fetchImpl: async () => { throw new Error('down'); }, log: e => logs.push(JSON.stringify(e)) });
  assert.equal((await core.relay(req(), d)).status, 504);
  const d2 = deps({ log: e => logs.push(JSON.stringify(e)) });
  await core.relay(req({ path: '/st/v1/token', headers: { origin: 'https://sols.tools', 'content-type': 'application/x-www-form-urlencoded' }, rawBody: 'grant_type=refresh_token&refresh_token=SECRETREFRESH' }), d2);
  assert.ok(logs.length >= 2);
  for (const l of logs) assert.doesNotMatch(l, /SECRETREFRESH|custom|AIza/);
});

test('server: the API key must belong to this project (checked with Google once, then remembered)', async () => {
  let asked = 0;
  const check = core.makeKeyChecker({ projectIds: ['568530046190', 'b3-games'], fetchImpl: async url => {
    asked++;
    return fakeResponse(200, { projectId: url.includes(KEY) ? '568530046190' : '644865469135' });
  } });
  assert.equal(await check(KEY), true);
  assert.equal(await check(KEY), true);
  assert.equal(asked, 1);
  assert.equal(await check('AIza' + 'z'.repeat(35)), false);
  assert.equal(await check('not-a-key'), false);
  assert.equal(asked, 2, 'a malformed key is refused without asking Google');
  const down = core.makeKeyChecker({ projectIds: ['568530046190'], fetchImpl: async () => { throw new Error('down'); } });
  assert.equal(await down(KEY), false);
});

test('server: both index files export the relay, live and staging origins are our own sites only', () => {
  assert.match(read('backend/functions/index.js'), /exports\.funTorahSignInRelay = require\("\.\/signin-relay"\)\.funTorahSignInRelay;/);
  assert.match(read('backend/functions-staging/index.js'), /exports\.funTorahSignInRelay = require\('\.\/signin-relay'\)\.funTorahSignInRelay;/);
  const live = read('backend/functions/signin-relay.js');
  assert.match(live, /const ORIGINS=\['https:\/\/simchacohen1\.github\.io','https:\/\/sols\.tools','https:\/\/www\.sols\.tools'\];/);
  assert.match(read('backend/functions-staging/signin-relay.js'), /isAllowedOrigin:isStagingOrigin/);
  // Each copy checks keys against its own project's number (the site config's messagingSenderId).
  assert.match(live, /PROJECT_NUMBER='568530046190'/);
  assert.match(read('firebase-config.js'), /messagingSenderId: "568530046190"/);
  assert.match(read('backend/functions-staging/signin-relay.js'), /PROJECT_NUMBER='644865469135'/);
});

// ---- Page side: run domain-redirect.js in a small fake browser ----
function page(hostname, network) {
  const sent = [];
  const storage = new Map();
  const win = {
    location: { hostname, pathname: '/', search: '', hash: '', replace() {} },
    sessionStorage: { getItem: k => storage.has(k) ? storage.get(k) : null, setItem: (k, v) => storage.set(k, String(v)) },
    AbortController,
    fetch: async (url, init) => { sent.push(url); return network(url, init); },
    document: { head: { appendChild() {} }, createElement: () => ({}) }
  };
  win.top = win; win.self = win; win.window = win;
  vm.runInNewContext(read('domain-redirect.js'), { window: win, location: win.location, document: win.document, setTimeout, clearTimeout, AbortController, Date, Number, String });
  return { win, sent, storage };
}
const GOOGLE = 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=' + KEY;
const REFRESH = 'https://securetoken.googleapis.com/v1/token?key=' + KEY;
const RELAY = 'https://us-central1-b3-games.cloudfunctions.net/funTorahSignInRelay/';
const blocked = url => /googleapis\.com/.test(url) ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve({ ok: true, status: 200, via: url });

test('page: Google reachable: the relay is never used', async () => {
  const p = page('sols.tools', url => Promise.resolve({ ok: true, status: 200, via: url }));
  const res = await p.win.fetch(GOOGLE, { method: 'POST', body: '{}' });
  assert.equal(res.via, GOOGLE);
  assert.deepEqual(p.sent, [GOOGLE]);
});

test('page: Google blocked: the same request goes through our relay, and later calls go there first', async () => {
  const p = page('sols.tools', blocked);
  const res = await p.win.fetch(GOOGLE, { method: 'POST', body: '{"token":"t"}' });
  assert.equal(res.via, RELAY + 'it/v1/accounts:signInWithCustomToken?key=' + KEY);
  assert.deepEqual(p.sent, [GOOGLE, res.via]);
  p.sent.length = 0;
  const r2 = await p.win.fetch(REFRESH, { method: 'POST', body: 'grant_type=refresh_token&refresh_token=x' });
  assert.equal(r2.via, RELAY + 'st/v1/token?key=' + KEY);
  assert.deepEqual(p.sent, [r2.via], 'remembered: no wasted try at Google');
});

test('page: Google and the relay both blocked: Firebase gets the original network error (the plain help message shows)', async () => {
  const p = page('sols.tools', () => Promise.reject(new TypeError('Failed to fetch')));
  await assert.rejects(p.win.fetch(GOOGLE, { method: 'POST', body: '{}' }), /Failed to fetch/);
  assert.equal(p.storage.size, 0);
});

test('page: everything else is left alone', async () => {
  const p = page('sols.tools', blocked);
  for (const url of [
    'https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + KEY,
    'https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=' + KEY,
    'https://identitytoolkit.googleapis.com/v1/projects?key=' + KEY,
    'https://b3-games-default-rtdb.firebaseio.com/x.json'
  ]) {
    p.sent.length = 0;
    await p.win.fetch(url, { method: 'POST', body: '{}' }).catch(() => null);
    assert.deepEqual(p.sent, [url], url);
  }
});

test('page: only our sites use a relay, each its own project', () => {
  const p = page('localhost', blocked);
  const api = p.win.B3SignInRelay;
  assert.equal(api.relayBase('sols.tools'), RELAY);
  assert.equal(api.relayBase('www.sols.tools'), RELAY);
  assert.equal(api.relayBase('simchacohen1.github.io'), RELAY);
  assert.equal(api.relayBase('fun-torah-tools-staging--signin-relay-ab12cd.web.app'), 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/funTorahSignInRelay/');
  assert.equal(api.relayBase('localhost'), '');
  assert.equal(api.relayBase('evil.example'), '');
  assert.equal(api.relayBase('fun-torah-tools-staging--x.web.app.evil.example'), '');
});

test('page: on localhost a blocked Google is not relayed', async () => {
  const p = page('localhost', blocked);
  await assert.rejects(p.win.fetch(GOOGLE, { method: 'POST', body: '{}' }));
  assert.deepEqual(p.sent, [GOOGLE]);
});

test('page: the relay block runs before any other script is added', () => {
  const src = read('domain-redirect.js');
  assert.ok(src.indexOf('root.fetch = function') < src.indexOf('chanukah-theme.js'));
});

test('the live relay is a plain export line, so the main-branch Action deploys it alone and never asks the owner', () => {
  const { parseIndex } = require('../scripts/plan-live-functions.cjs');
  const parsed = parseIndex(read('backend/functions/index.js'));
  const entry = parsed.entries.find(e => e.name === 'funTorahSignInRelay');
  assert.ok(entry, 'funTorahSignInRelay must be exported as exports.x = require("./m").x');
  assert.match(parsed.rest, /^(?![\s\S]*[Ss]ign-in relay)/, 'no extra relay lines (comments count) outside the export line');
});
