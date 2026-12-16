'use strict';
// Owner, 2026-12-14: every boy-facing Shorashim link opens the new page (shorashim/revamp/index.html), behind the same
// open/close gate (game-gate.js, data-game-id="shorashim"), with no separate on/off switch. The old page stays for teachers
// only: a boy who still reaches it (old bookmark, old link) is sent to the new page with his query (class, homework, race room).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const NEW = 'shorashim/revamp/index.html';

test('the home tiles open the new pages: boys the new page, teachers the new teacher page', () => {
  const reg = read('shared/home-tool-registry.js');
  assert.match(reg, /\{id:"shorashim",title:"Shorashim",icon:"[^"]+",href:"shorashim\/revamp\/index\.html",teacherHref:"shorashim\/revamp\/teacher\.html"\}/);
});

test('teacher links open the new teacher page; the old teacher page only by address (and its two Approvals queues)', () => {
  const NEWT = 'shorashim/revamp/teacher.html';
  assert.match(read('shared/home-tool-registry.js'), /id:"shorashim-dash",[^}]*href:"shorashim\/revamp\/teacher\.html"/);
  assert.ok(read('index.html').includes('"shorashim":"' + NEWT + '",'), 'admin home teacher version');
  assert.ok(read('teacher-preview-tool.html').includes('"shorashim":["Shorashim","' + NEWT + '"]'), 'Teacher Preview tool');
  assert.ok(read('activity-history/core.js').includes("page: '" + NEWT + "'"), 'activity history link');
  assert.ok(read('teacher-student-split.html').includes('"shorashim":["Shorashim","shorashim/index.html","' + NEWT + '"]'), 'Split View teacher side');
  // owner's choice: recordings and word approvals exist only on the old teacher page, so those two Approvals links stay there
  const approvals = (read('shared/home-tool-registry.js') + read('index.html')).match(/href:"shorashim\/teacher\.html[^"]*"/g) || [];
  assert.deepEqual(approvals.sort(), ['href:"shorashim/teacher.html?tab=lists&approval=pending"', 'href:"shorashim/teacher.html?tab=recordings"', 'href:"shorashim/teacher.html?tab=recordings"'].sort());
  assert.match(read('shared/home-tool-registry.js'), /\{grant:"shorashim",title:"Shorashim recordings",icon:"[^"]+",href:"shorashim\/teacher\.html\?tab=recordings"\}/);
  assert.ok(fs.existsSync(path.join(root, 'shorashim/teacher.html')), 'the old teacher page is still there');
});

test('homework, the Multiplayer Center and Follow the Teacher send boys to the new page', () => {
  assert.match(read('assignment-center/homework-common.js'), /shorashim: '\.\.\/shorashim\/revamp\/index\.html'/);
  assert.match(read('assignment-center/homework-items.js'), /shorashim: \{ name: 'Shorashim', icon: '[^']+', url: '\.\.\/shorashim\/revamp\/index\.html' \}/);
  assert.match(read('multiplayer/center.js'), /key: "shorashim", name: "Shorashim Race"[^}]*url: "\.\.\/shorashim\/revamp\/index\.html"/);
  assert.match(read('follow-teacher/core.js'), /shorashim: Object\.freeze\(\{label: 'Shorashim', path: '\/shorashim\/revamp\/'\}\)/);
  // the homework gate in game-gate.js still recognises the new page as a Shorashim page
  assert.match(read('game-gate.js'), /shorashim: "shorashim"/);
  assert.ok(('/' + NEW).indexOf('/shorashim/') !== -1);
});

test('no boy-facing file still links to the old page', () => {
  const files = ['shared/home-tool-registry.js', 'assignment-center/homework-common.js', 'assignment-center/homework-items.js', 'multiplayer/center.js', 'shorashim/revamp/friends.js'];
  for (const f of files) assert.doesNotMatch(read(f), /shorashim\/index\.html/, f + ' links to the old Shorashim page');
});

test('the new page has the same open/close gate and no separate switch', () => {
  const html = read(NEW);
  assert.match(html, /<script src="\.\.\/\.\.\/game-gate\.js[^"]*" data-game-id="shorashim"><\/script>/);
  assert.match(html, /student-lock\.js[^"]*" data-feature="shorashim"/);
  const app = read('shorashim/revamp/app.js');
  assert.doesNotMatch(app, /settings\.enabled/, 'the new page must not have its own on/off switch');
  assert.doesNotMatch(app, /has not turned on Shorashim/);
  const t = read('shorashim/revamp/teacher.html');
  assert.doesNotMatch(t, /id="enabled"/, 'the teacher page has no on/off switch');
  assert.doesNotMatch(read('shorashim/revamp/teacher.js'), /enabled: on/);
});

test('the new page keeps Shorashim homework working and sends Guest Mode to the old sample page', () => {
  const html = read(NEW);
  const hm = html.indexOf('assignment-center/homework-mode.js'), hw = html.indexOf('src="homework.js'), app = html.indexOf('src="app.js');
  assert.ok(hm > 0 && hw > hm && app > 0, 'homework-mode.js then homework.js are loaded');
  assert.match(read('shorashim/revamp/app.js'), /dispatchEvent\(new CustomEvent\('shorashim-practice'/);
  const guest = html.indexOf('B3Guest.isGuest()'), gate = html.indexOf('game-gate.js');
  assert.ok(guest > 0 && guest < gate, 'guests leave before the gate runs');
  assert.match(html, /location\.replace\('\.\.\/index\.html' \+ location\.search \+ location\.hash\)/);
});

test('homework counting: a round of 10 answers, or 5 minutes, or the minutes the teacher set', () => {
  const H = require('../shorashim/revamp/homework.js');
  let c = { answers: 0, seconds: 0 };
  for (let i = 0; i < 9; i++) c = H.add(c, 3);
  assert.equal(H.isDone(c, 0), false);
  c = H.add(c, 3);
  assert.equal(H.isDone(c, 0), true, '10 answers = one round');
  assert.equal(H.isDone({ answers: 2, seconds: 300 }, 0), true, '5 minutes');
  const need = H.wantSeconds('10');
  assert.equal(need, 600);
  assert.equal(H.isDone({ answers: 50, seconds: 599 }, need), false, 'with minutes set, answers alone do not finish it');
  assert.equal(H.isDone({ answers: 1, seconds: 600 }, need), true);
  assert.equal(H.wantSeconds('999'), 180 * 60, 'at most 3 hours');
  assert.equal(H.add({ answers: 0, seconds: 0 }, 5000).seconds, 120, 'a long pause counts at most 2 minutes');
  assert.equal(H.add({ answers: 0, seconds: 0 }, -5).seconds, 0);
});

test('homework: ticked once by itself, and nothing at all outside homework mode', () => {
  const H = require('../shorashim/revamp/homework.js');
  const fake = (active) => {
    const store = {}, listeners = {}, calls = { complete: 0, status: '' };
    const w = {
      sessionStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } },
      addEventListener: (n, f) => { listeners[n] = f; },
      HomeworkMode: { active, assignmentId: 'a1', itemId: 'i1', params: new URLSearchParams(''), isDone: () => false,
        setStatus: s => { calls.status = s; }, complete: () => { calls.complete++; } },
    };
    return { w, listeners, calls, store };
  };
  const off = fake(false);
  assert.equal(H.start(off.w), false);
  assert.equal(Object.keys(off.listeners).length, 0);
  const on = fake(true);
  assert.equal(H.start(on.w), true);
  assert.match(on.calls.status, /10 answers/);
  for (let i = 0; i < 12; i++) on.listeners['shorashim-practice']({ detail: { seconds: 2 } });
  assert.equal(on.calls.complete, 1, 'completed exactly once');
  assert.equal(JSON.parse(on.store.shorashimRevampHw_a1_i1).answers, 10);
});

test('the old page is for teachers only: anyone else is sent to the new page with the same query', () => {
  const app = read('shorashim/app.js');
  const login = app.slice(app.indexOf('function bindCloudLogin'), app.indexOf('// Follow destinations'));
  assert.match(login, /if\(isGuestPreview\(\)\)\{enterGuestPreview\(\);return;\}/, 'Guest Mode keeps the sample cards');
  assert.match(login, /if\(user&&authorized\)\{await enterTeacherPreview\(user,access\);return;\}\s*\/\/[^\n]*\n\s*location\.replace\(oldShorashimRedirectUrl\(location\)\);/);
  assert.doesNotMatch(login, /trySavedStudent\(\)/, 'a boy is never signed in on the old page');
  const fn = app.match(/function oldShorashimRedirectUrl\(loc\)\{[^\n]*\}/)[0];
  const url = vm.runInNewContext(fn + '; oldShorashimRedirectUrl', {});
  assert.equal(url({ search: '?class=TEST-1&hw=a&hwItem=b', hash: '#x' }), 'revamp/index.html?class=TEST-1&hw=a&hwItem=b#x');
  assert.equal(url({ search: '?b3Multiplayer=start', hash: '' }), 'revamp/index.html?b3Multiplayer=start');
  assert.equal(new URL(url({ search: '', hash: '' }), 'https://sols.tools/shorashim/index.html').pathname, '/shorashim/revamp/index.html');
  assert.equal(new URL(url({ search: '', hash: '' }), 'https://sols.tools/shorashim/').pathname, '/shorashim/revamp/index.html');
  assert.match(read('shorashim/index.html'), /<script src="app\.js\?v=20261214-teachers-only"><\/script>/);
});
