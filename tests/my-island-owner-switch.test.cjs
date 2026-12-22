'use strict';
// The owner's "Tools ON / OFF" switch (Owner Admin): My Island hidden from every boy, still open for teachers and the owner.
// The real game-gate.js runs in a sandbox; the panels and pages are checked for the same record (siteSettings.games.my-island).
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs');
const policy = require('../arcade-open-policy.js');
const status = require('../boys-panel-status.js');
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const OFF = { games: { 'my-island': false } }, ON = { games: { 'my-island': true } };
const OPEN = { 'my-island': Date.now() + 3600000, 'word-bank': Date.now() + 3600000 };

function gate(tool, { classId = 'c1', teacher = null, pending = false } = {}) {
  const storage = new Map(Object.entries({ b3Games_studentId: 'child', b3Games_studentClass: classId }));
  const noop = () => {}, parts = {}, popups = [{ closed: 0, close() { this.closed++; } }];
  const element = () => ({ style: {}, dataset: {}, parentNode: { removeChild: noop }, appendChild: noop, setAttribute: noop, contains: () => false, addEventListener: noop, querySelector: s => (parts[s] = parts[s] || { textContent: '', style: {}, appendChild: noop }), remove: noop });
  const document = { currentScript: { src: 'https://example.test/game-gate.js', getAttribute: k => k === 'data-game-id' ? tool : null }, head: element(), documentElement: element(), body: element(), scripts: [], readyState: 'complete', createElement: element, getElementById: () => null, querySelector: () => null, querySelectorAll: s => s === 'dialog[open]' ? popups : [], addEventListener: noop };
  const firebase = { auth: () => ({ currentUser: { getIdToken: async () => 'synthetic-id-token' } }) };
  const data = {
    '/b3Games/students/child/profile': { active: true },
    '/b3Games/students/child/memberships': { a: { workspaceId: 'b3-2026', classId, active: true } },
    ['/b3Games/workspaces/b3-2026/classes/' + classId]: { active: true, siteEnabled: true, access: { mode: 'open' }, members: { child: { active: true } }, toolGrants: {} },
    ['/multiplayerCenter/workspaces/b3-2026/classes/' + classId]: { itemAccess: { openUntil: OPEN } }
  };
  const rest = url => {
    const p = new URL(url).pathname.replace(/\.json$/, '');
    if (p in data) return data[p];
    const parent = Object.keys(data).find(k => p.startsWith(k + '/'));
    return parent ? p.slice(parent.length + 1).split('/').reduce((v, k) => v && v[k], data[parent]) ?? null : null;
  };
  const win = { firebase, B3StudentTools: require('../backend/functions/student-tool-policy.js'), B3ArcadeOpen: policy, B3LockAllowCore: require('../lock-allow-core.js'), B3ClassDay: require('../class-day.js'), addEventListener: noop, dispatchEvent: noop };
  const store = { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) };
  const ctx = { document, window: win, firebase, location: { search: '?class=' + classId, pathname: '/' }, sessionStorage: store, localStorage: store, URL, URLSearchParams, AbortController, Intl, Date, console, Event: function Event(t) { this.type = t; }, CustomEvent: function CustomEvent(t) { this.type = t; }, JSON, setTimeout: () => 1, clearTimeout: noop, setInterval: noop, fetch: async url => ({ ok: true, json: async () => rest(url) }) };
  const start = /  (?:if \(!isGuestPreview\(\)\) )?watchTeacherAccess\(\);\s*checkNow\(\);/, source = read('game-gate.js');
  assert.match(source, start);
  vm.runInNewContext(source.replace(start, '  window.t={resolveStudentClass,decide,ready:markAuthReady,overlay:()=>overlay,set:(a,c,p)=>{verifiedTeacherAccess=a;teacherClassRecord=c;teacherCheckPending=p;}};'), ctx);
  win.t.ready();
  win.t.set(teacher, teacher && { active: true, toolGrants: {} }, pending);
  return { ...win.t, popups, classLine: () => (parts['#b3GateClass'] || {}).textContent, title: () => win.t.overlay() ? parts['#b3GateTitle'].textContent : 'open' };
}

test('OFF: a boy whose class has My Island open sees "Coming soon", in ET / WT and in every other class', async () => {
  for (const classId of ['c1', 'et', 'wt']) {
    const g = gate('my-island', { classId });
    await g.resolveStudentClass(); g.decide(OFF);
    assert.equal(g.title(), 'Coming soon', classId);
    assert.ok(!g.classLine(), 'it is hidden for everyone, so it never says "Closed for class"');
    assert.ok(g.popups[0].closed > 0, 'a pop-up of the page cannot sit above the cover');
  }
});
test('OFF: a teacher (in his own class) and the owner get in, to show it to the class', () => {
  const teacher = gate('my-island', { teacher: { authorized: true, role: 'teacher', classIds: ['c1'] } });
  teacher.decide(OFF); assert.equal(teacher.title(), 'open');
  const other = gate('my-island', { classId: 'c2', teacher: { authorized: true, role: 'teacher', classIds: ['c1'] } });
  other.decide(OFF); assert.equal(other.title(), 'Choose your class', 'never a class that is not his');
  const owner = gate('my-island', { teacher: { authorized: true, role: 'admin', classIds: ['*'] } });
  owner.decide(OFF); assert.equal(owner.title(), 'open');
});
test('OFF: nothing is shown until the sign-in is known, so the owner never sees a flash of "Coming soon"', () => {
  const g = gate('my-island', { pending: true });
  g.decide(OFF); assert.equal(g.overlay(), null);
});
test('ON (or never set): the normal rules decide; other tools never follow this switch', async () => {
  for (const settings of [ON, {}]) {
    const g = gate('my-island'); await g.resolveStudentClass(); g.decide(settings);
    assert.equal(g.title(), 'open');
    assert.equal(g.popups[0].closed, 0);
  }
  const other = gate('word-bank'); await other.resolveStudentClass(); other.decide(OFF);
  assert.equal(other.title(), 'open');
});
test('teacher panel count and read-only list leave a hidden tool out', () => {
  const state = { itemAccess: { openUntil: OPEN } };
  const ids = s => status.describe(policy, s, Date.now()).map(i => i.id);
  assert.ok(ids(state).includes('my-island'));
  const hidden = { ...state, schoolTools: OFF.games };
  assert.ok(!ids(hidden).includes('my-island'));
  assert.equal(status.summarize(policy, hidden).total, status.summarize(policy, state).total - 1);
  assert.equal(status.summarize(policy, hidden).open, status.summarize(policy, state).open - 1);
});
test('Owner Admin has the switch, it writes only its own value, and its tools are the ones the gate closes', () => {
  const html = read('owner-admin.html'), tools = JSON.parse(html.match(/const SCHOOL_SWITCH_TOOLS=(\[\[.*?\]\]),/)[1]).map(t => t[0]);
  const pages = Object.keys(JSON.parse(read('game-gate.js').match(/var SCHOOL_SWITCH_PAGES = (\{.*?\});/)[1]));
  assert.deepEqual(tools, pages);
  assert.ok(tools.includes('my-island'));
  assert.match(html, /db\.ref\("b3Games\/siteSettings\/games\/"\+id\)\.set\(on\)/);
  assert.match(html, /data-view="tool-switches"/);
});
test('every list that shows My Island reads the same switch', () => {
  const home = read('index.html');
  assert.equal((home.match(/hiddenByOwner\(game\.id\)/g) || []).length, 5, 'guest, teacher, ET/WT, other classes and the new lock');
  assert.match(home, /allowTile=id=>!hiddenByOwner\(id\)&&/, '"Allow now" in a locked class does not bring a hidden tool back');
  assert.match(read('multiplayer/center.js'), /b3Games\/siteSettings\/games/);
  assert.match(read('games-tools-settings.js'), /if \(isHidden\(item\.id\)\) return false/);
  assert.match(read('student-rewards/student.js'), /siteSettings\/games\/my-island'\)\.once\('value'\)\.then\(s=>s\.val\(\)===false\?\{open:false\}/);
  const admin = read('admin.html');
  assert.match(admin, /cpAllFeatures\(\)\.filter\(f=>!cpHiddenByOwner\(f\.id\)\)/);
  assert.match(admin, /cpGames\(\)\.filter\(t=>!cpHiddenByOwner\(t\.id\)\)/);
  // Other tools that were already marked inactive long ago keep showing where they show today: only My Island is hidden here.
  assert.match(admin, /function cpHiddenByOwner\(id\)\{return id==="my-island"&&/);
  assert.match(home, /const hiddenByOwner=id=>id==="my-island"&&\(!siteSettingsLoaded\|\|currentSettings\.games\?\.\[id\]===false\);/);
});
test('OFF: the island page itself never calls the server for a boy; ON again reloads it', async () => {
  const src = read('my-island/island.js').replace(/\r/g, '');
  assert.match(src, /signedIn = boySignedIn\(\) && await ownerSwitchOn\(\) && await signIn\(\)/, 'the switch is read before signing him in');
  assert.match(src, /return previewApi\(action, payload \|\| \{\}\);\n    if \(switchedOff\) throw/, 'switched OFF while he plays: no more calls');
  const part = src.match(/  var switchedOff = false;\n  function ownerSwitchOn\(\) \{[\s\S]*?\n  \}\n/)[0];
  let send, path, reloads = 0;
  const on = vm.runInNewContext(part + 'ownerSwitchOn', { Promise, Error, setTimeout: () => 1, location: { reload: () => reloads++ },
    app: () => ({ database: () => ({ ref: p => { path = p; return { on: (_, cb) => { send = v => cb({ val: () => v }); } }; } }) }) });
  let p = on(); send(false); assert.equal(await p, false);
  assert.equal(path, 'b3Games/siteSettings/games/my-island');
  send(true); assert.equal(reloads, 1);
  for (const v of [true, null]) { p = on(); send(v); assert.equal(await p, true); }
  assert.equal(reloads, 1);
});

test('the panel keeps a class\'s own tools (Shakla v\'Tarya) when the owner\'s ON/OFF settings arrive', () => {
  const center = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'multiplayer/center.js'), 'utf8');
  const lists = center.match(/allIds = shownItems\(\)[^;]*;/g) || [];
  assert.equal(lists.length, 2);
  for (const l of lists) assert.match(l, /\.concat\(classOnly\)/);
});

test('guests never see the owner\'s "My Island — shop items" tile; the other teacher tools stay in their preview', () => {
  const home = read('index.html');
  const rule = home.match(/const hide=(card\.id==="actAsStudentCard"[^;]+);/);
  assert.ok(rule, 'renderGuest decides which teacher tiles are hidden');
  const hide = href => vm.runInNewContext(rule[1], { card: { id: '' }, base: href.split('?')[0] });
  const w = {}; w.window = w; vm.runInNewContext(read('shared/home-tool-registry.js'), w);
  const tools = w.B3HomeToolRegistry.teacherTools.filter(t => t.audiences.includes('admin') && t.href);
  const shop = tools.find(t => t.id === 'my-island-shop');
  assert.equal(hide(shop.href), true);
  assert.equal(tools.filter(t => /my-island/.test(t.href) && !hide(t.href)).length, 0);
  for (const id of ['rewards-dash', 'gematria-dash', 'name-picker', 'class-dashboard']) assert.equal(hide(tools.find(t => t.id === id).href), false, id);
});
