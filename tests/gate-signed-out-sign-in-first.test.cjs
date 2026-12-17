'use strict';
// Owner, 2026-12-10: a signed-out visitor who opens a tool (e.g. /chazara-cycle/) must get the normal student sign-in first,
// not a "Closed right now" / "Please sign in again" card; the tool's gate is checked only after he signs in.
// The shared gate (game-gate.js) sends him to the home page sign-in and stores where to come back to.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

const gate = fs.readFileSync('game-gate.js', 'utf8');
const start = gate.indexOf("  // The page to return to after the home page's student sign-in");
const end = gate.indexOf('  function getStoredStudentId()');
const helpers = gate.slice(start, end);

function run(href, { framed = false, stored = {} } = {}) {
  const u = new URL(href);
  const store = new Map(Object.entries(stored)), replaced = [];
  const win = {}; win.self = win; win.top = framed ? {} : win;
  const ctx = vm.createContext({
    URL, window: win, rootBase: new URL('https://funtorahtools.com/'),
    location: { origin: u.origin, pathname: u.pathname, search: u.search, replace: h => replaced.push(h) },
    sessionStorage: { setItem: (k, v) => store.set(k, v), getItem: k => store.get(k) || null }
  });
  vm.runInContext(helpers, ctx);
  const sent = ctx.sendToStudentSignIn();
  return { sent, replaced, returnTo: store.get('b3StudentReturnTo') };
}

test('the helpers are found in game-gate.js', () => {
  assert.ok(start > 0 && end > start);
});

test('signed-out on /chazara-cycle/: goes to the home page sign-in and comes back to Chazara after', () => {
  const r = run('https://funtorahtools.com/chazara-cycle/');
  assert.equal(r.sent, true);
  assert.deepEqual(r.replaced, ['https://funtorahtools.com/index.html']);
  assert.equal(r.returnTo, 'chazara-cycle/index.html');
});

test('the old Chazara and other tool pages get the same, query kept when the home page accepts it', () => {
  assert.equal(run('https://funtorahtools.com/chazara/index.html').returnTo, 'chazara/index.html');
  assert.equal(run('https://funtorahtools.com/weekly-quiz/index.html?quiz=abc').returnTo, 'weekly-quiz/index.html?quiz=abc');
  // A query the home page would refuse is dropped, the page itself is kept.
  assert.equal(run('https://funtorahtools.com/chazara/index.html?a=b,c').returnTo, 'chazara/index.html');
});

test('the return address always matches what the home page accepts after sign-in', () => {
  const home = fs.readFileSync('index.html', 'utf8');
  assert.match(home, /b3StudentReturnTo/);
  const accepts = /^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+\.html(\?[A-Za-z0-9_=&%.-]*)?$/;
  for (const href of ['https://funtorahtools.com/chazara-cycle/', 'https://funtorahtools.com/chayus-meter/index.html?class=x'])
    assert.match(run(href).returnTo, accepts);
});

test('inside a frame (teacher preview, embedded tools) it never navigates: the card is shown as before', () => {
  const r = run('https://funtorahtools.com/chazara-cycle/', { framed: true });
  assert.equal(r.sent, false);
  assert.deepEqual(r.replaced, []);
});

test('decide(): sign-in first only when no student is stored, after the teacher check, before any closed card', () => {
  const i = gate.indexOf('    if(!studentActive){');
  const block = gate.slice(i, i + 900);
  const pending = block.indexOf('if(teacherCheckPending)return;');
  const signIn = block.indexOf('if(!getStoredStudentId()&&sendToStudentSignIn())return;');
  const card = block.indexOf('showClosed("Please sign in again"');
  assert.ok(pending > 0 && signIn > pending && card > signIn, 'order: teacher check, sign-in, then the card');
  // The tool's own open/closed checks come after the student is verified (so "Closed right now" never shows signed out).
  assert.ok(gate.indexOf('else showClosed("Closed right now"') > i);
});

test('the home page itself has no gate, so this can never loop', () => {
  assert.doesNotMatch(fs.readFileSync('index.html', 'utf8'), /game-gate\.js/);
});
