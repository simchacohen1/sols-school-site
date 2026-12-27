'use strict';
// Class times (class-schedule.html): every teacher sets the meeting times of their OWN classes from Teacher Home, the owner of every
// class, and the page names the classes with no times yet. Runs the real page script against a small fake page and database.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const S = require('../class-schedule.js'), D = require('../class-day.js'), M = require('../master-schedule.js');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setTimeout(r, 0)); };
const MORNING = { enabled: false, days: { mon: { a: { start: '08:45', end: '12:00' } }, tue: { a: { start: '08:45', end: '12:00' } } } };

const Door = require('../shared/one-lock-door.js');
async function open({ uid = 't1', claims = {}, search = '', data = {}, denyRead = [], denyWrite = false, newLock = null }) {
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
  const b3Saves = [];
  const window = { B3ClassSchedule: S, B3ClassDay: D, B3MasterSchedule: M, B3SiteSettings: { getCurrentAccess: () => ({ authorized: true }), updateClassLockWindows: async (id, week) => { b3Saves.push([id, week]); } }, firebase, B3_FIREBASE_CONFIG: { databaseURL: 'https://db.test' }, addEventListener() {} };
  if (newLock !== null) { window.B3OneLockClient = {};
    window.B3OneLockDoor = { create: o => Door.create({ ...o, client: { watch: w => { setTimeout(() => w.onChange({ ready: true, on: newLock }), 0); return { stop() {} }; } } }) }; }
  const document = { body: el('body'), getElementById: $, createElement: el, createTextNode: t => ({ textContent: t }) };
  document.body.classList = { add() {} };
  vm.runInNewContext(read('class-schedule-editor.js'), { window, document, firebase, location: { search }, localStorage: { getItem: () => null }, URLSearchParams, confirm: () => true, setTimeout, console,
    fetch: async u => { fetched.push(u); return { ok: true, json: async () => Object.fromEntries(Object.keys(at('b3Games/workspaces/b3-2026/classes')).map(k => [k, true])) }; } });
  await settle();
  return { $, reads, writes, fetched, b3Saves, list: () => $('list').children.map(b => b.textContent), pick: async name => { $('list').children.find(b => b.textContent.startsWith(name)).fire('click'); await settle(); },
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
test('saving the times writes only that class, and does not start them: that is the choice Keep to schedule', async () => {
  const p = await open({ data: world(), search: '?class=b' });
  p.addMonday(); await p.save();
  assert.equal(JSON.stringify(p.writes), JSON.stringify([['multiplayerCenter/workspaces/b3-2026/classes/b/schedule', { enabled: false, days: { mon: { a: { start: '13:00', end: '14:00' } } } }]]));
  assert.equal(D.isOpen({ classId: 'b', access: {}, schedule: p.writes[0][1] }, Date.parse('2026-12-14T23:00:00Z')), true);
  const inClass = Date.parse('2026-12-14T18:30:00Z'), saved = p.writes[0][1];
  assert.equal(D.isOpen({ classId: 'b', access: {}, schedule: saved }, inClass), true, 'nothing changes for the boys yet');
  assert.equal(D.isOpen({ classId: 'b', access: { mode: 'auto' }, schedule: { ...saved, enabled: true } }, inClass), false, 'closed during its class time once the teacher chose it');
  assert.equal(p.$('status').textContent, 'Saved. Not in use yet: choose Keep to schedule on Teacher Home.');
  const using = world(); using.multiplayerCenter.workspaces['b3-2026'].classes.b = { schedule: { enabled: true, days: { tue: { a: { start: '09:00', end: '10:00' } } } } };
  const q = await open({ data: using, search: '?class=b' }); q.addMonday(); await q.save();
  assert.equal(q.writes[0][1].enabled, true, 'a class that keeps to its times goes on doing so'); assert.equal(q.$('status').textContent, 'Saved.');
  assert.equal(p.$('missing').textContent, 'Every class you can see has its times.');
});
test('B3 ET / WT: the same page shows their own timetable and saves it there, up to 6 times a day', async () => {
  const data = world(); data.b3Games.workspaces['b3-2026'].classes.et = { name: 'ET' };
  data.b3Games.workspaces['b3-2026'].teachers.t1.classIds.et = true; data.b3Games.siteSettings = { classAccess: { et: { mode: 'auto' } } };
  const p = await open({ data, search: '?class=et' });
  assert.equal(p.$('title').textContent, 'Class times · B3 ET'); assert.match(p.$('explain').textContent, /up to 6 times a day/);
  assert.match(p.$('now').textContent, /Mon 8:45 am – 10:17 am, .*2:35 pm – 3:15 pm/);
  const tuesday = p.$('rows').children[1].children[1].children; tuesday[0].children.at(-1).fire('click'); await p.save();
  assert.equal(p.writes.length, 0); assert.equal(p.b3Saves[0][0], 'et'); assert.equal(p.b3Saves[0][1].tue.length, 5); assert.equal(p.b3Saves[0][1].mon.length, 6); assert.equal(p.b3Saves[0][1].sun.length, 0);
});
// The new lock on (26 Dec 2026): the page sets times only, B3 included, and the lock really follows the times that were saved.
test('new lock on: B3 ET and B3 WT times are saved where they always were, nothing else is, and the lock follows them', async () => {
  const L = require('../shared/one-lock.js'), on = { on: true, at: 1, by: 'Rabbi' }, mon = t => Date.parse('2026-12-21T' + t + ':00-05:00');
  for (const [id, first] of [['et', '08:45'], ['wt', '12:20']]) {
    const data = world(); data.b3Games.workspaces['b3-2026'].classes[id] = { name: id.toUpperCase() };
    data.b3Games.workspaces['b3-2026'].teachers.t1.classIds[id] = true; data.b3Games.siteSettings = { classAccess: { [id]: { mode: 'locked' } } };   // the old setting says Locked
    const p = await open({ data, search: '?class=' + id, newLock: true });
    assert.match(p.$('explain').textContent, /This page sets only the times\.$/); assert.doesNotMatch(p.$('explain').textContent, /Keep to schedule/);
    assert.equal(p.$('lockPageLine').hidden, false); assert.equal(p.$('lockPageLink').href, 'one-lock.html?class=' + id + '&page=plan');
    p.$('rows').children[0].children[1].children[0].children.at(-1).fire('click'); await p.save();   // Monday's first class time is taken off
    assert.equal(p.$('status').textContent, 'Saved.'); assert.deepEqual(p.writes, []); assert.equal(p.b3Saves.length, 1);
    assert.deepEqual(data.b3Games.siteSettings.classAccess[id], { mode: 'locked' });
    // Before school until noon is open on the plan. It counts until the (new) first class, then the class decides.
    const plan = { free: { every: { s: { start: '06:00', end: '23:00', open: { tools: on } } } } };
    const open_ = (week, t) => L.isOpen({ emergency: false, classes: { [id]: L.withTimes(plan, D.timesOf(id, { settings: { classAccess: { [id]: week ? { lockWindows: week } : {} } } })) } }, 'chazara', mon(t));
    const saved = JSON.parse(JSON.stringify(p.b3Saves[0][1])), next = saved.mon[0].start;
    assert.ok(next > first); assert.equal(open_(null, first), false); assert.equal(open_(saved, first), true); assert.equal(open_(saved, next), false);
  }
});
test('new lock off: the old words, the old "not in use yet" and no link', async () => {
  const p = await open({ data: world(), search: '?class=b', newLock: false });
  assert.match(p.$('explain').textContent, /Keep to schedule/); assert.equal(p.$('lockPageLine').hidden, true);
  p.addMonday(); await p.save(); assert.match(p.$('status').textContent, /Not in use yet/);
});
test('Master Schedule: the class name picks the times, one tap fills them in, and only "Save times" saves them', async () => {
  const p = await open({ data: world(), search: '?class=b' });
  assert.equal(p.$('masterClass').value, 'b5-wt'); assert.equal(p.$('masterPart').value, 'second'); assert.equal(p.$('masterFill').disabled, false);
  p.$('masterFill').fire('click'); await settle();
  assert.deepEqual(p.writes, [], 'filling in saves nothing');
  assert.match(p.$('status').textContent, /Not saved yet/); assert.equal(p.$('masterFill').disabled, true, 'already filled in');
  await p.save();
  assert.equal(p.writes.length, 1);
  assert.equal(JSON.stringify(p.writes[0][1].days.mon), JSON.stringify({ a: { start: '16:15', end: '17:15' }, b: { start: '17:30', end: '18:45' } }));
  assert.equal(p.writes[0][1].days.fri, undefined, 'no afternoon on Friday');
});
test('Master Schedule: nothing can be filled in for a class whose times could not be read', async () => {
  const p = await open({ data: world(), search: '?class=b', denyRead: ['b'] });
  assert.equal(p.$('masterFill').disabled, true);
  p.$('masterFill').fire('click'); await p.save();
  assert.deepEqual(p.writes, []);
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
