'use strict';
// Class times (class-schedule.html): every teacher sets the meeting times of their OWN classes from Teacher Home, the owner of every
// class, and the page names the classes with no times yet. Runs the real page script against a small fake page and database.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const S = require('../class-schedule.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setTimeout(r, 0)); };
const MORNING = { enabled: false, days: { mon: { a: { start: '08:45', end: '12:00' } }, tue: { a: { start: '08:45', end: '12:00' } } } };

async function open({ uid = 't1', claims = {}, search = '', data = {}, denyRead = [], denyWrite = false }) {
  const el = tag => { const l = {}; let text = ''; const e = { tag, style: {}, dataset: {}, children: [], attrs: {}, hidden: false, disabled: false, checked: false, value: '', className: '',
    setAttribute(k, v) { e.attrs[k] = v; }, append(...k) { e.children.push(...k); }, appendChild(k) { e.children.push(k); return k; }, addEventListener(t, f) { l[t] = f; }, fire: t => l[t] && l[t]({}) };
    Object.defineProperty(e, 'textContent', { get: () => text || e.children.map(c => c.textContent || '').join(' '), set: v => { text = String(v); e.children = []; } }); return e; };
  const ids = {}, $ = id => ids[id] || (ids[id] = el('div'));
  const reads = [], writes = [], listeners = {};
  const at = p => p.split('/').reduce((o, k) => (o == null ? null : o[k] === undefined ? null : o[k]), data);
  const db = { ref: p => ({
    once: async () => { reads.push(p); return { val: () => at(p) }; },
    on: (_t, ok, no) => { reads.push(p); if (denyRead.some(id => p.includes('/' + id + '/'))) setTimeout(() => no(new Error('permission_denied')), 0); else { listeners[p] = ok; setTimeout(() => ok({ val: () => at(p) }), 0); } },
    set: async v => { if (denyWrite) throw Object.assign(new Error('x'), { code: 'PERMISSION_DENIED' }); writes.push([p, v]); },
    remove: async () => { writes.push([p, null]); } }) };
  const user = { uid, getIdTokenResult: async () => ({ claims }), getIdToken: async () => 'tok' };
  const firebase = { apps: [{}], database: () => db, auth: () => ({ onAuthStateChanged: f => f(user) }) };
  const fetched = [];
  const window = { B3ClassSchedule: S, firebase, B3_FIREBASE_CONFIG: { databaseURL: 'https://db.test' }, addEventListener() {} };
  const document = { body: el('body'), getElementById: $, createElement: el, createTextNode: t => ({ textContent: t }) };
  document.body.classList = { add() {} };
  vm.runInNewContext(read('class-schedule-editor.js'), { window, document, firebase, location: { search }, localStorage: { getItem: () => null }, URLSearchParams, confirm: () => true, setTimeout, console,
    fetch: async u => { fetched.push(u); return { ok: true, json: async () => Object.fromEntries(Object.keys(at('b3Games/workspaces/b3-2026/classes')).map(k => [k, true])) }; } });
  await settle();
  return { $, reads, writes, fetched, list: () => $('list').children.map(b => b.textContent), pick: async name => { $('list').children.find(b => b.textContent.startsWith(name)).fire('click'); await settle(); },
    addMonday: () => $('rows').children[0].children[1].children.at(-1).fire('click'), save: async () => { $('save').fire('click'); await settle(); } };
}
const world = () => ({
  b3Games: { admins: { own: { active: true } }, workspaces: { 'b3-2026': {
    teachers: { t1: { active: true, role: 'teacher', classIds: { a: true, b: true } }, own: { active: true, role: 'owner' }, gone: { active: false, classIds: { a: true } } },
    classes: { a: { name: 'B5 ET - Morning' }, b: { name: 'B5 WT - Afternoon' }, c: { name: 'Someone else' }, d: { name: 'Closed class', active: false } } } } },
  multiplayerCenter: { workspaces: { 'b3-2026': { classes: { a: { schedule: MORNING } } } } }
});

test('a teacher sees only their own classes, and the ones with no times are named', async () => {
  const p = await open({ data: world() });
  assert.deepEqual(p.list(), ['B5 ET - Morning Mon, Tue', 'B5 WT - Afternoon No times yet']);
  assert.equal(p.$('missing').textContent, 'No times yet: B5 WT - Afternoon');
  assert.equal(p.$('title').textContent, 'Class times · B5 WT - Afternoon', 'opens on the class that still needs times');
  assert.ok(!p.reads.some(r => r.includes('/classes/c/')), 'another teacher\'s class is never read');
});
test('the owner sees every active class', async () => {
  const p = await open({ uid: 'own', data: world() });
  assert.equal(p.list().length, 3);
  assert.match(p.fetched[0], /classes\.json\?shallow=true/, 'ids only, never the records that hold the students');
});
test('class names only: nothing about a student is read', async () => {
  for (const uid of ['t1', 'own']) {
    const p = await open({ uid, data: world() });
    assert.ok(!p.reads.some(r => /members|students/.test(r) || /\/classes\/[^/]+$/.test(r)), p.reads.join('\n'));
  }
});
test('saving the times writes only that class, and entering times does not close the class at other times by itself', async () => {
  const p = await open({ data: world(), search: '?class=b' });
  p.addMonday(); await p.save();
  assert.equal(JSON.stringify(p.writes), JSON.stringify([['multiplayerCenter/workspaces/b3-2026/classes/b/schedule', { enabled: false, days: { mon: { a: { start: '13:00', end: '14:00' } } } }]]));
  assert.equal(S.closedNow(p.writes[0][1], Date.parse('2026-12-14T23:00:00Z')), false);
  assert.equal(p.$('status').textContent, 'Saved.');
  assert.equal(p.$('missing').textContent, 'Every class you can see has its times.');
});
test('the close box with no times at all saves nothing (it would have shut the class all week)', async () => {
  const p = await open({ data: world(), search: '?class=b' });
  p.$('enabled').checked = true; p.$('enabled').fire('change'); await p.save();
  assert.equal(JSON.stringify(p.writes), JSON.stringify([['multiplayerCenter/workspaces/b3-2026/classes/b/schedule', null]]));
});
test('a class whose times cannot be read is never overwritten, and a refused save keeps what was typed', async () => {
  const p = await open({ data: world(), search: '?class=b', denyRead: ['b'] });
  assert.match(p.$('status').textContent, /can’t be shown yet/); assert.equal(p.$('save').disabled, true);
  await p.save(); assert.deepEqual(p.writes, []);
  const q = await open({ data: world(), search: '?class=b', denyWrite: true });
  q.addMonday(); await q.save();
  assert.match(q.$('status').textContent, /cannot change this class’s times yet/); assert.match(q.$('now').textContent, /1:00 pm/); assert.equal(q.$('save').disabled, false);
});
test('a boy, or a teacher who is no longer active, gets no classes', async () => {
  assert.deepEqual((await open({ data: world(), claims: { b3StudentId: 's' } })).list(), []);
  assert.deepEqual((await open({ uid: 'gone', data: world() })).list(), []);
});
test('Teacher Home and Principal Home open the page; it fits one screen', () => {
  const home = read('teacher-home.html');
  assert.match(home, /if\(!previewActive\)side\['class-times'\]=classTimesItem\(id\)/); assert.match(home, /id="phClassTimes" href="class-schedule\.html"/);
  assert.match(home, /sideItems:previewActive\?\{\}:\{'class-times'/);
  const L = require('../shared/teacher-home-layout.js'); assert.ok(L.DEFAULT_PINNED.includes('class-times'));
  assert.match(read('class-schedule.html'), /body\{[^}]*overflow:hidden/);
  assert.doesNotMatch(read('class-schedule.html'), /multiplayer\/identity\.js/, 'classes without the Arcade can have times too');
});
