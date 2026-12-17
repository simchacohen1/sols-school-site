'use strict';
// "Allow now" in the real student gate (game-gate.js run in a sandbox, same harness as arcade-close-remaining-tools.test.cjs):
// while the class is LOCKED only the allowed item gets through, even if it is closed in the normal list; everything else stays
// locked; with the class open the normal list decides; the emergency lock still wins.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs');
const policy = require('../arcade-open-policy.js');
globalThis.B3ArcadeOpen = policy;
const allowCore = require('../lock-allow-core.js');
const WS = '/b3Games/workspaces/b3-2026/classes/c1';
function gate({ tool, search = '', pathname = '/', data = {}, homework = null, pin = '1234' }) {
  const storage = new Map(Object.entries({ b3Games_studentId: 'child', b3Games_studentClass: 'c1', b3Games_classPin: pin }));
  const noop = () => {};
  const element = () => ({ style: {}, dataset: {}, parentNode: { removeChild: noop }, appendChild: noop, setAttribute: noop, contains: () => false, querySelector: () => ({ textContent: '', style: {} }), remove: noop, set innerHTML(v) { this.html = v; } });
  const document = { currentScript: { src: 'https://example.test/game-gate.js', getAttribute: k => k === 'data-game-id' ? tool : null }, head: element(), documentElement: element(), body: element(), scripts: [], readyState: 'complete', createElement: element, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop };
  const firebase = { auth: () => ({ currentUser: { getIdToken: async () => 'synthetic-id-token' } }) };
  const readRest = url => {
    const path = new URL(url).pathname.replace(/\.json$/, '');
    if (Object.prototype.hasOwnProperty.call(data, path + '.json')) return data[path + '.json'];
    const parent = Object.keys(data).map(k => k.replace(/\.json$/, '')).filter(k => path.startsWith(k + '/')).sort((a, b) => b.length - a.length)[0];
    if (!parent) return data[path] ?? null;
    return path.slice(parent.length + 1).split('/').reduce((v, k) => v && v[k], data[parent + '.json']);
  };
  const win = { firebase, B3StudentTools: require('../backend/functions/student-tool-policy.js'), B3ArcadeOpen: policy, B3LockAllowCore: allowCore, B3ClassDay: require('../class-day.js'), addEventListener: noop, dispatchEvent: noop };
  if (homework) win.HomeworkCommon = { call: async body => { homework.calls.push(body); return homework.reply; } };
  const ctx = { document, window: win, firebase, location: { search, pathname }, sessionStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) }, localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) }, URL, URLSearchParams, AbortController, Intl, Date, console, Event: function Event(t) { this.type = t; }, JSON, setTimeout: () => 1, clearTimeout: noop, setInterval: noop, fetch: async url => ({ ok: true, json: async () => readRest(url) }) };
  let source = fs.readFileSync('game-gate.js', 'utf8').replace(/\r\n/g, '\n');
  source = source.replace(/  (?:if \(!isGuestPreview\(\)\) )?watchTeacherAccess\(\);\s*checkNow\(\);/, `  window.testGate={resolveStudentClass,decide:s=>{teacherCheckPending=false;decide(s);},overlay:()=>overlay,ready:markAuthReady};`);
  vm.runInNewContext(source, ctx);
  ctx.window.testGate.ready();
  return ctx.window.testGate;
}
const soon = ms => Date.now() + ms;
// A platform class (not ET/WT). access = the class lock; itemAccess = the 🔒 panel's record.
function world({ access = {}, itemAccess = {} }) {
  return {
    '/b3Games/students/child/profile.json': { name: 'Child', active: true },
    '/b3Games/students/child/memberships.json': { a: { workspaceId: 'b3-2026', classId: 'c1', active: true } },
    [WS + '.json']: { active: true, siteEnabled: true, access, members: { child: { active: true } }, toolGrants: {} },
    '/multiplayerCenter/workspaces/b3-2026/classes/c1.json': { itemAccess }
  };
}
async function opens(tool, w, settings = {}) {
  const g = gate({ tool, data: world(w) });
  await g.resolveStudentClass(); g.decide(settings);
  return g.overlay() === null;
}
const LOCKED = { mode: 'locked' };

test('locked class: a tool open in the normal list is still locked', async () => {
  assert.equal(await opens('chayus-meter', { access: LOCKED, itemAccess: { openUntil: { 'chayus-meter': soon(3600000) } } }), false);
});
test('locked class: Allow now lets that tool through, even though it is closed in the normal list', async () => {
  assert.equal(await opens('chayus-meter', { access: LOCKED, itemAccess: { allowUntil: { 'chayus-meter': soon(600000) } } }), true);
});
test('locked class: everything that is not allowed stays locked', async () => {
  assert.equal(await opens('chayus-meter', { access: LOCKED, itemAccess: { openUntil: { 'chayus-meter': soon(3600000) }, allowUntil: { 'word-bank': soon(600000) } } }), false);
});
test('an allowance that ran out no longer lets it through', async () => {
  assert.equal(await opens('chayus-meter', { access: LOCKED, itemAccess: { allowUntil: { 'chayus-meter': soon(-1000) } } }), false);
});
test('class open (not locked): the normal list decides, an allowance opens nothing', async () => {
  assert.equal(await opens('chayus-meter', { access: { mode: 'open' }, itemAccess: { allowUntil: { 'chayus-meter': soon(600000) } } }), false);
  assert.equal(await opens('chayus-meter', { access: { mode: 'locked', openUntil: soon(-1000) }, itemAccess: {} }), false, 'a timed unlock that ran out');
  assert.equal(await opens('chayus-meter', { access: { mode: 'open' }, itemAccess: { openUntil: { 'chayus-meter': soon(600000) } } }), true);
});
// Live bug, 17 Dec 2026: the boys saw the games during "Unlock class for 15 min", but the page itself stayed closed.
test('a timed unlock opens the page itself, except what the teacher closed and during the emergency lock', async () => {
  const access = { mode: 'locked', openUntil: soon(600000) };
  assert.equal(await opens('chayus-meter', { access, itemAccess: {} }), true);
  assert.equal(await opens('chayus-meter', { access, itemAccess: { allowUntil: { 'chayus-meter': soon(600000) } } }), true);
  assert.equal(await opens('chayus-meter', { access, itemAccess: { closedUntil: { 'chayus-meter': soon(600000) } } }), false);
  assert.equal(await opens('chayus-meter', { access, itemAccess: {} }, { siteEnabled: false }), false);
});
test('the owner emergency lock still wins over an allowance', async () => {
  assert.equal(await opens('chayus-meter', { access: LOCKED, itemAccess: { allowUntil: { 'chayus-meter': soon(600000) } } }, { siteEnabled: false }), false);
});
test('a teacher-only page is never let through', async () => {
  assert.equal(await opens('work-timer', { access: LOCKED, itemAccess: { allowUntil: { 'work-timer': soon(600000) } } }), false);
});
