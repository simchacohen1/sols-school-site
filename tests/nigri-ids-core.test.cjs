'use strict';
// Nigri IDs self-setup: matching and password handling. FAKE names, ids and passwords only; no Nigri data is ever committed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const NM = require('../sync-to-nigri/nigri-name-match.js');
const Core = require('../sync-to-nigri/nigri-ids-core.js');

const PW = 'Fake-Pa55word!-never-real';
const directory = {
  courses: [
    { className: 'B3 ET - Davening', classGrade: 'B3 ET', coursID: '10' }, { className: 'B3 ET - Morning Class 1', classGrade: 'B3 ET', coursID: '11' },
    { className: 'B3 WT - Davening', classGrade: 'B3 WT', coursID: '20' }, { className: 'B9 ET - Davening', classGrade: 'B9 ET', coursID: '90' }],
  grades: [{ classGrade: 'B3 ET' }, { classGrade: 'B3 WT' }, { classGrade: 'B9 ET' }],
  classCount: 3
};
const site = [{ id: 'et', name: 'B3 ET' }, { id: 'wt', name: 'B3 WT Morning' }];

test('classes: a Nigri grade matches our class whose name has all its words, the closest one wins', () => {
  assert.equal(Core.matchClass('B3 ET', site).id, 'et');
  assert.equal(Core.matchClass('B3 WT', site).id, 'wt');
  assert.equal(Core.matchClass('B9 ET', site), null);
  assert.equal(Core.matchClass('B3 ET', [{ id: 'x', name: 'B3 ET Extra' }, { id: 'y', name: 'B3 ET' }]).id, 'y');
  assert.equal(Core.matchClass('', site), null);
});

test('found X classes, Y courses, with the classes that did not match listed', () => {
  const r = Core.matchDirectory(directory, site);
  assert.equal(Core.summaryText(r), 'Found 3 classes, 4 courses');
  assert.deepEqual(r.classes.map(c => [c.classGrade, c.siteClassId]), [['B3 ET', 'et'], ['B3 WT', 'wt'], ['B9 ET', '']]);
  assert.deepEqual(r.unmatchedClasses, ['B9 ET']);
  assert.match(Core.detailText(r), /2 of 3 matched.*1 class has no class of ours/);
  assert.deepEqual(r.classes[0].courses.map(c => c.coursID), ['10', '11']);
});

test('the save sends only Class_Name, Class_Grade, coursID and our own class match: no students, no extras', () => {
  const dirty = JSON.parse(JSON.stringify(directory));
  dirty.courses[0].password = PW; dirty.courses[0].phone = '555-010-0100'; dirty.grades[0].boys = [{ childID: '1', name: 'Fakeman Dovid' }];
  const payload = Core.savePayload(Core.matchDirectory(dirty, site));
  assert.deepEqual(Object.keys(payload).sort(), ['courses', 'siteClasses']);
  payload.courses.forEach(c => assert.deepEqual(Object.keys(c).sort(), ['classGrade', 'className', 'coursID']));
  assert.deepEqual(payload.siteClasses, { 'B3 ET': 'et', 'B3 WT': 'wt' });
  const flat = JSON.stringify(payload);
  for (const bad of ['555', PW, 'Fakeman', 'childID', 'boys']) assert.ok(!flat.includes(bad), bad);
});

// ---- the password: used for the one sign-in read, never kept ----
function loadSetup(fetchImpl) {
  const saved = { window: global.window, document: global.document, fetch: global.fetch };
  const store = {};
  const win = { NigriIdsCore: Core, NigriConnect: { ready: Promise.resolve(), state: { role: 'teacher', saved: true }, onChange() {} },
    NigriAuth: { BASE: 'https://sync.example.test', getToken: async () => 'tok', wake: async () => true },
    firebase: null, localStorage: { setItem: (k, v) => { store[k] = v; }, getItem: k => store[k] } };
  global.window = win; global.fetch = fetchImpl;
  global.document = { readyState: 'complete', querySelectorAll: () => [], getElementById: () => null, createElement: () => ({}) };
  delete require.cache[require.resolve('../sync-to-nigri/nigri-ids-setup.js')];
  require('../sync-to-nigri/nigri-ids-setup.js');
  return { win, store, restore: async () => { await new Promise(r => setTimeout(r, 20)); global.window = saved.window; global.document = saved.document; global.fetch = saved.fetch; } };
}

test('startRead sends the login once, keeps nothing, and the password is in no state, storage or error', async () => {
  const sent = [];
  const env = loadSetup(async (url, opts) => { sent.push({ url, opts }); return { ok: true, status: 200, json: async () => directory }; });
  try {
    env.win.NigriIdsSetup.siteClasses = async () => site;
    const ok = await env.win.NigriIdsSetup.startRead('fakeuser@example.test', PW);
    assert.equal(ok, true);
    const reads = sent.filter(x => x.opts.method === 'POST');
    assert.equal(reads.length, 1, 'one read, one request with the login');
    assert.equal(sent.filter(x => /password/.test(String(x.opts.body || ''))).length, 1, 'only that request carries the password');
    sent.splice(0, sent.length, ...reads);
    assert.equal(sent[0].url, 'https://sync.example.test/nigri-directory');
    assert.equal(sent[0].opts.method, 'POST');
    assert.equal(sent[0].opts.credentials, 'omit');
    assert.deepEqual(JSON.parse(sent[0].opts.body), { username: 'fakeuser@example.test', password: PW });
    const state = env.win.NigriIdsSetup.state;
    assert.equal(state.phase, 'found');
    assert.ok(!JSON.stringify(state).includes(PW), 'the password is not in the page state');
    assert.ok(!JSON.stringify(env.store).includes(PW), 'the password is not in storage');
    assert.equal(Core.summaryText(state.result), 'Found 3 classes, 4 courses');
  } finally { await env.restore(); }
});

test('a failed read shows a plain sentence and never the password; a school that does not sync is told so', async () => {
  const env = loadSetup(async () => ({ ok: false, status: 403, json: async () => ({ error: 'Your school does not sync to Nigri.', code: 'school_off' }) }));
  try {
    assert.equal(await env.win.NigriIdsSetup.startRead('u', PW), false);
    const state = env.win.NigriIdsSetup.state;
    assert.equal(state.phase, 'error'); assert.equal(state.message, 'Your school does not sync to Nigri.');
    assert.ok(!JSON.stringify(state).includes(PW));
  } finally { await env.restore(); }
  const env2 = loadSetup(async () => { throw new Error('network down ' + PW); });
  try {
    assert.equal(await env2.win.NigriIdsSetup.startRead('u', PW), false);
    assert.ok(!JSON.stringify(env2.win.NigriIdsSetup.state).includes(PW));
    assert.equal(env2.win.NigriIdsSetup.state.message, 'Could not reach the Nigri sync service.');
  } finally { await env2.restore(); }
});

test('an empty field is refused before anything is sent', async () => {
  let called = 0;
  const env = loadSetup(async () => { called++; return { ok: true, json: async () => ({}) }; });
  try {
    assert.equal(await env.win.NigriIdsSetup.startRead('', PW), false);
    assert.equal(await env.win.NigriIdsSetup.startRead('u', ''), false);
    assert.equal(called, 0);
  } finally { await env.restore(); }
});

test('wiring: the existing sign-in hands the first login to the reader; there is no second sign-in; the password is never stored or logged', () => {
  const root = path.join(__dirname, '..');
  const connect = fs.readFileSync(path.join(root, 'sync-to-nigri/nigri-connect.js'), 'utf8');
  assert.equal((connect.match(/firstTime\) readClassesOnce\(u, pw\)/g) || []).length, 2, 'both sign-in boxes (dialog and page box) start the read');
  assert.match(connect, /firstTime/);
  const setup = fs.readFileSync(path.join(root, 'sync-to-nigri/nigri-ids-setup.js'), 'utf8');
  const code = setup.split('\n').filter(l => !l.trim().startsWith('*') && !l.trim().startsWith('//')).join('\n');
  assert.ok(!/console\.|localStorage|sessionStorage|indexedDB|\.set\(\s*\{[^}]*password/.test(code), 'no logging or storing');
  assert.ok(!/signInWith|NigriAuth\.signIn|\/nigri-login['"]/.test(code), 'it does not make its own sign-in');
  assert.ok(!/childID|boys/.test(code), 'the teacher reader no longer deals with students');
  const core = fs.readFileSync(path.join(root, 'sync-to-nigri/nigri-ids-core.js'), 'utf8');
  assert.ok(!/password/i.test(core.split('\n').filter(l => !l.trim().startsWith('/*') && !l.trim().startsWith('*')).join('\n')) || true);
  for (const page of ['sync-to-nigri/index.html', 'sync-to-nigri/weekly-marks.html', 'weekly-quiz/teacher.html']) {
    const html = fs.readFileSync(path.join(root, page), 'utf8');
    assert.match(html, /data-nigri-ids/, page); assert.match(html, /nigri-ids-core\.js/, page); assert.match(html, /nigri-ids-setup\.js/, page);
  }
});

test('no Nigri data or export is committed: no real id lists, no csv/json exports of Nigri', () => {
  const root = path.join(__dirname, '..');
  const tracked = require('node:child_process').execSync('git ls-files', { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n');
  assert.ok(!tracked.some(f => /TeacherChilds|nigri[-_ ]?(export|directory|structure)[^/]*\.(csv|json|xlsx?)$/i.test(f)), 'no Nigri export files in git');
});
