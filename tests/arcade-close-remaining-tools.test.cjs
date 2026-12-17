'use strict';
// Every student tool starts CLOSED (arcade-open-policy.js), including the pages that used to skip the shared gate:
// Chayus Meter, Davening, Homework, Chavrusa of the Day, Word Bank, Work Timer, the Yiddish story pages, Chossid Lamdan and every
// Class Pointer student window. Homework links stay open only while that homework is really assigned to the boy.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs');
const policy = require('../arcade-open-policy.js');
const manifest = require('./student-lock-pages.manifest.cjs');

// Work Timer is not here: it is teacher-only (see the Work Timer tests at the end), so a boy never gets in.
const NEW_TOOLS = ['chayus-meter', 'davening', 'homework', 'chavrusa', 'word-bank', 'class-activities'];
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
  const win = { firebase, B3StudentTools: require('../backend/functions/student-tool-policy.js'), B3ArcadeOpen: policy, B3ClassSchedule: require('../class-schedule.js'), addEventListener: noop };
  if (homework) win.HomeworkCommon = { call: async body => { homework.calls.push(body); return homework.reply; } };
  const ctx = { document, window: win, firebase, location: { search, pathname }, sessionStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) }, localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) }, URL, URLSearchParams, AbortController, Intl, Date, console, setTimeout: () => 1, clearTimeout: noop, setInterval: noop, fetch: async url => ({ ok: true, json: async () => readRest(url) }) };
  let source = fs.readFileSync('game-gate.js', 'utf8').replace(/\r\n/g, '\n');
  source = source.replace(/  (?:if \(!isGuestPreview\(\)\) )?watchTeacherAccess\(\);\s*checkNow\(\);/, `  window.testGate={resolveStudentClass,decide:s=>{teacherCheckPending=false;decide(s);},overlay:()=>overlay,ready:markAuthReady};`);
  vm.runInNewContext(source, ctx);
  ctx.window.testGate.ready();
  return ctx.window.testGate;
}
// A class with NO tool grant for the new pages (they have no class tool switch), and the arcade record as given.
function world(itemAccess) {
  return {
    '/b3Games/students/child/profile.json': { name: 'Child', active: true },
    '/b3Games/students/child/memberships.json': { a: { workspaceId: 'b3-2026', classId: 'c1', active: true } },
    [WS + '.json']: { active: true, members: { child: { active: true } }, toolGrants: { 'multiplayer-center': true } },
    '/multiplayerCenter/workspaces/b3-2026/classes/c1.json': itemAccess ? { itemAccess } : {}
  };
}
const nowPlus = ms => Date.now() + ms;

test('the new tools are in the catalog, closed by default, and feed the teacher checklist and settings page', () => {
  for (const id of NEW_TOOLS) {
    const item = policy.ITEMS.find(i => i.id === id);
    assert.ok(item && item.group === 'tool' && !item.exempt, id + ' must be a normal student tool item');
    assert.equal(policy.evaluate({}, id, Date.now()).open, false, id + ' starts closed');
    assert.equal(policy.evaluate({ itemAccess: { openUntil: { [id]: nowPlus(60000) } } }, id, Date.now()).open, true);
    assert.equal(policy.evaluate({ itemAccess: { defaultOn: { [id]: true } } }, id, Date.now()).open, true);
    assert.equal(policy.isArcadeOnly(id), true);
  }
  // The checklist (multiplayer/center.js) and the settings page (games-tools-settings.js) build their rows from policy.ITEMS.
  assert.match(fs.readFileSync('multiplayer/center.js', 'utf8'), /shownItems\(\)\.filter\(function \(item\) \{ return item\.group === "tool"/);
  assert.match(fs.readFileSync('multiplayer/center.js', 'utf8'), /shownItems = function \(\) \{ return policy\.ITEMS\.filter/);
  assert.match(fs.readFileSync('games-tools-settings.js', 'utf8'), /policy\.ITEMS\.filter/);
});
test('backend copies of the policy stay equal', () => {
  const a = fs.readFileSync('arcade-open-policy.js', 'utf8');
  assert.equal(fs.readFileSync('backend/functions/arcade-open-policy.cjs', 'utf8'), a);
  assert.equal(fs.readFileSync('backend/functions-staging/arcade-open-policy.cjs', 'utf8'), a);
});
test('no student page skips the gate: every student page loads game-gate.js with an id from the policy (home page excepted)', () => {
  const missing = [];
  for (const page of Object.keys(manifest.STUDENT_PAGES)) {
    if (page === 'index.html') continue; // the sign-in home page: it only holds the tiles
    if (page === 'class-pointer-prototype/classroom.html') continue; // the teacher's lesson page (students are held by the lock there and follow through the other Class Pointer pages)
    if (page === 'class-pointer-prototype/student-share-window.html') continue; // the share pop-up exists only inside a live lesson (which already opens Class Pointer) and must show only its Resume button
    // Teacher Labs: every lab tool is its own 🔒 item (lab-<id>, made by the teacher), so these pages have no one fixed item to gate.
    // The server decides per tool and per boy (labs/view.html asks again every 5 seconds and closes the tool), see teacher-labs-core.cjs openNow.
    if (page === 'labs/index.html' || page === 'labs/view.html') continue;
    // One class's own tool (Shakla v'Tarya): a fixed lab- item that the policy knows and starts closed, so it is in no other class's list.
    if (page === 'shakla/index.html') { assert.match(fs.readFileSync(page, 'utf8'), /game-gate\.js[^>]*data-game-id="lab-shaklavtarya"/); assert.equal(policy.isArcadeOnly('lab-shaklavtarya'), true); continue; }
    const html = fs.readFileSync(page, 'utf8');
    const id = (html.match(/game-gate\.js[^>]*data-game-id=["']([^"']+)/) || [])[1];
    if (!id || (id !== 'multiplayer-center' && !policy.ITEMS.some(i => i.id === id) && !policy.isTeacherOnly(id))) missing.push(page + ' -> ' + (id || 'no gate'));
  }
  assert.deepEqual(missing, []);
});
test('each newly covered page names its own item and loads the gate before the lock', () => {
  const want = { 'chayus-meter/index.html': 'chayus-meter', 'davening_student_app_et/index.html': 'davening', 'davening_student_app_wt/index.html': 'davening', 'assignment-center/index.html': 'homework', 'assignment-center/student.html': 'homework', 'chavrusa/index.html': 'chavrusa', 'word-bank/index.html': 'word-bank', 'work-timer/index.html': 'work-timer', 'work_timer_v4/index.html': 'work-timer', 'yiddish/story.html': 'yiddish', 'yiddish/story2/index.html': 'yiddish', 'chossid-lamdan.html': 'weekly-quiz', 'weekly-quiz/chossid-lamdan.html': 'weekly-quiz', 'class-pointer-prototype/index.html': 'class-pointer', 'class-pointer-prototype/my-files.html': 'class-pointer', 'class-activities/index.html': 'class-activities', 'class-activities/view.html': 'class-activities' };
  for (const [page, id] of Object.entries(want)) {
    const html = fs.readFileSync(page, 'utf8');
    assert.ok(new RegExp('game-gate\\.js[^>]*data-game-id="' + id + '"').test(html), page);
    assert.ok(html.indexOf('game-gate.js') < html.indexOf('student-lock.js'), page + ' loads the gate before the lock');
  }
});
for (const tool of NEW_TOOLS) {
  test(tool + ': a boy sees it closed until the teacher opens it, with no class tool grant needed', async () => {
    let g = gate({ tool, data: world(null) });
    await g.resolveStudentClass(); g.decide({});
    assert.ok(g.overlay(), 'closed by default');
    g = gate({ tool, data: world({ openUntil: { [tool]: nowPlus(3600000) } }) });
    await g.resolveStudentClass(); g.decide({});
    assert.equal(g.overlay(), null, 'open once the teacher opens it');
    g = gate({ tool, data: world({ defaultOn: { [tool]: true }, closedUntil: { [tool]: nowPlus(1800000) } }) });
    await g.resolveStudentClass(); g.decide({});
    assert.ok(g.overlay(), 'closed again when the teacher closes it');
  });
}
const assignment = (status, items) => ({ ok: true, assignments: [{ id: 'hw1', status, items }] });
const posukItem = [{ id: 'it1', type: 'posuk' }];
async function homeworkCase({ reply, search = '?hw=hw1&hwItem=it1', pathname = '/record_pesukim/student.html', itemAccess = null, pin }) {
  const homework = { calls: [], reply };
  const data = world(itemAccess);
  data[WS + '.json'].toolGrants['posuk-practice-scroll'] = true;
  const g = gate({ tool: 'posuk-practice-scroll', search, pathname, data, homework, pin });
  await g.resolveStudentClass(); g.decide({});
  return { open: g.overlay() === null, homework };
}
test('homework link stays open while that homework is assigned, in progress or sent back', async () => {
  for (const status of ['assigned', 'in_progress', 'returned']) {
    const r = await homeworkCase({ reply: assignment(status, posukItem) });
    assert.equal(r.open, true, status);
    assert.equal(r.homework.calls[0].action, 'studentList');
  }
});
test('homework link is closed once the homework is finished, removed, wrong, forged or unverifiable', async () => {
  assert.equal((await homeworkCase({ reply: assignment('approved', posukItem) })).open, false, 'completed');
  assert.equal((await homeworkCase({ reply: assignment('submitted', posukItem) })).open, false, 'handed in');
  assert.equal((await homeworkCase({ reply: { ok: true, assignments: [] } })).open, false, 'no longer assigned to him');
  assert.equal((await homeworkCase({ reply: assignment('assigned', posukItem), search: '?hw=other&hwItem=it1' })).open, false, 'another assignment id');
  assert.equal((await homeworkCase({ reply: assignment('assigned', posukItem), search: '?hw=hw1&hwItem=nope' })).open, false, 'item not on the homework');
  assert.equal((await homeworkCase({ reply: assignment('assigned', posukItem), pathname: '/chazara/index.html' })).open, false, 'item belongs to another page');
  assert.equal((await homeworkCase({ reply: assignment('assigned', [{ id: 'it1', type: 'workbook' }]) })).open, false, 'item type with no page');
  assert.equal((await homeworkCase({ reply: assignment('assigned', posukItem), pin: '' })).open, false, 'no sign-in pin');
  assert.equal((await homeworkCase({ reply: undefined })).open, false, 'portal gave no answer');
  assert.equal((await homeworkCase({ reply: assignment('assigned', posukItem), search: '' })).open, false, 'no homework link at all');
});
test('a teacher opening the tool still opens it with no homework link', async () => {
  const r = await homeworkCase({ reply: undefined, search: '', itemAccess: { openUntil: { 'posuk-practice-scroll': nowPlus(60000) } } });
  assert.equal(r.open, true);
});

// Class Pointer opens by itself while the teacher has a live lesson for the class, closes when it ends; everything else stays closed.
async function pointerCase(sessions, tool = 'class-pointer') {
  const data = world(null);
  data[WS + '.json'].toolGrants['class-pointer'] = true;
  data[WS + '.json'].toolGrants['chavrusa'] = true;
  if (sessions !== undefined) data[WS + '/classPointerSessions.json'] = sessions;
  const g = gate({ tool, data });
  await g.resolveStudentClass(); g.decide({});
  return g.overlay() === null;
}
const lesson = (over = {}) => ({ room1: { roomId: 'room1', teacherUid: 't', createdAt: Date.now() - 60000, lastSeenAt: Date.now() - 5000, ...over } });
test('Class Pointer is closed with no lesson, and opens by itself while a lesson is live', async () => {
  assert.equal(await pointerCase(undefined), false, 'no lesson');
  assert.equal(await pointerCase({}), false, 'empty');
  assert.equal(await pointerCase(lesson()), true, 'live lesson');
});
test('Class Pointer closes when the lesson has ended, died or is not a real lesson row', async () => {
  assert.equal(await pointerCase(lesson({ lastSeenAt: Date.now() - 200000 })), false, 'no heartbeat for 3+ minutes');
  assert.equal(await pointerCase(lesson({ teacherOfflineAt: Date.now() - 130000 })), false, 'teacher offline 2+ minutes');
  assert.equal(await pointerCase(lesson({ createdAt: Date.now() - 15000000 })), false, 'older than 4 hours');
  assert.equal(await pointerCase(lesson({ roomId: 'other' })), false, 'row not matching its key');
});
test('a live Class Pointer lesson opens nothing else', async () => {
  assert.equal(await pointerCase(lesson(), 'chavrusa'), false);
  assert.equal(await pointerCase(lesson(), 'word-bank'), false);
});

// Work Timer: the owner's own client time tracker, NOT a student tool. It is in no teacher list and a boy can never open it.
test('Work Timer is not in Student tools (or any list) and is always closed for boys, whatever the class record says', () => {
  const status = require('../boys-panel-status.js');
  assert.equal(policy.ITEMS.some(i => i.id === 'work-timer'), false, 'not in the 🔒 panel / settings / View as teacher lists');
  assert.equal(policy.isKnown('work-timer'), true, 'still known, so even a cached gate keeps it closed');
  assert.equal(policy.isTeacherOnly('work-timer'), true);
  const now = Date.now();
  for (const state of [{}, { itemAccess: { openUntil: { 'work-timer': nowPlus(3600000) } } }, { itemAccess: { defaultOn: { 'work-timer': true } } }, { school: { defaultOn: { 'work-timer': true } } }]) {
    assert.deepEqual(policy.evaluate(state, 'work-timer', now), { open: false, reason: 'teacher-only', until: 0 });
  }
  assert.deepEqual(policy.openWrites(['work-timer'], now, 0), policy.openWrites([], now, 0), 'Open selected cannot open it');
  assert.deepEqual(policy.defaultWrites('work-timer', true), {}, 'cannot be set to open by default');
  assert.ok(!status.describe(policy, {}, now).some(i => i.id === 'work-timer'), 'not in View as teacher');
  for (const file of ['backend/functions/arcade-open-policy.cjs', 'backend/functions-staging/arcade-open-policy.cjs']) {
    assert.equal(require('../' + file).isTeacherOnly('work-timer'), true, file);
  }
});
test('Work Timer: a boy sees "This is a teacher tool" even when the teacher opened it for the class', async () => {
  for (const itemAccess of [null, { openUntil: { 'work-timer': nowPlus(3600000) } }, { defaultOn: { 'work-timer': true } }]) {
    const g = gate({ tool: 'work-timer', data: world(itemAccess) });
    await g.resolveStudentClass(); g.decide({});
    assert.ok(g.overlay(), 'closed for a boy: ' + JSON.stringify(itemAccess));
  }
  const src = fs.readFileSync('game-gate.js', 'utf8');
  assert.match(src, /TEACHER_ONLY_PAGES = \{ "work-timer": true \}/, 'the gate keeps its own copy, so a cached policy cannot open it');
  assert.match(src, /showClosed\("This is a teacher tool"/);
  assert.match(fs.readFileSync('work-timer/index.html', 'utf8'), /guest-mode\.js[^>]*data-guest="block"/, 'guests cannot open it either');
});

// A live lesson opens Class Pointer by itself THROUGH the class lock, the class's meeting times and "What can the boys use?"
// (owner, 14 Dec 2026: like "Allow now" for Class Pointer only). The emergency lock, the class's Class Pointer switch and a boy's
// own "turned off for you" still win; every other tool stays locked; when the lesson ends the lock is back.
// sessions: null = no lesson record at all.
async function lockedPointerCase({ sessions = lesson(), tool = 'class-pointer', classPatch = {}, settings = {}, grant = true, studentTools = null, schedule = null, classId = 'c1' } = {}) {
  const data = world(null);
  if (classId !== 'c1') {
    data['/b3Games/students/child/memberships.json'] = { a: { workspaceId: 'b3-2026', classId, active: true } };
    const path = '/b3Games/workspaces/b3-2026/classes/' + classId;
    data[path + '.json'] = data[WS + '.json']; delete data[WS + '.json'];
    data['/multiplayerCenter/workspaces/b3-2026/classes/' + classId + '.json'] = {};
    if (sessions !== null) data[path + '/classPointerSessions.json'] = sessions;
  } else if (sessions !== null) data[WS + '/classPointerSessions.json'] = sessions;
  const cls = data['/b3Games/workspaces/b3-2026/classes/' + classId + '.json'];
  Object.assign(cls, classPatch);
  if (grant) cls.toolGrants['class-pointer'] = true;
  cls.toolGrants['word-bank'] = true;
  if (studentTools) cls.members.child.toolAccess = studentTools;
  if (schedule) data['/multiplayerCenter/workspaces/b3-2026/classes/' + classId + '.json'] = { schedule };
  const g = gate({ tool, data });
  await g.resolveStudentClass(); g.decide(settings);
  return g.overlay() === null;
}
const lockedClass = { siteEnabled: false, access: { mode: 'locked' } };
test('class locked: a live lesson lets Class Pointer (only) through, and the lock is back when the lesson ends', async () => {
  assert.equal(await lockedPointerCase({ sessions: null, classPatch: lockedClass }), false, 'locked, no lesson: closed');
  assert.equal(await lockedPointerCase({ classPatch: lockedClass }), true, 'locked, live lesson: Class Pointer opens');
  assert.equal(await lockedPointerCase({ classPatch: { access: { mode: 'locked' } } }), true, 'access/mode locked alone');
  assert.equal(await lockedPointerCase({ classPatch: lockedClass, tool: 'word-bank' }), false, 'every other tool stays locked');
  assert.equal(await lockedPointerCase({ classPatch: lockedClass, sessions: lesson({ lastSeenAt: Date.now() - 200000 }) }), false, 'lesson ended (no heartbeat): locked again');
  assert.equal(await lockedPointerCase({ classPatch: lockedClass, sessions: lesson({ teacherOfflineAt: Date.now() - 130000 }) }), false, 'teacher gone: locked again');
});
test('B3 ET / WT locked: a live lesson lets Class Pointer through; the activity switch still wins', async () => {
  const etLocked = { classAccess: { et: { mode: 'locked' } } };
  assert.equal(await lockedPointerCase({ classId: 'et', sessions: null, settings: etLocked }), false, 'ET locked, no lesson');
  assert.equal(await lockedPointerCase({ classId: 'et', settings: etLocked }), true, 'ET locked, live lesson');
  assert.equal(await lockedPointerCase({ classId: 'et', settings: { ...etLocked, classGames: { et: { 'class-pointer': false } } } }), false, 'Class Pointer switched off for ET');
});
test('a live lesson does not beat the emergency lock, a class with Class Pointer switched off, or a boy turned off', async () => {
  assert.equal(await lockedPointerCase({ settings: { siteEnabled: false } }), false, 'emergency lock');
  assert.equal(await lockedPointerCase({ classPatch: lockedClass, grant: false }), false, 'no Class Pointer for the class');
  assert.equal(await lockedPointerCase({ studentTools: { 'class-pointer': false } }), false, 'turned off for this boy');
});
test('outside the class meeting times a live lesson still opens Class Pointer (the teacher is teaching now)', async () => {
  const never = { enabled: true, days: {} };   // a saved schedule with no meeting: the class is closed all the time
  assert.equal(await lockedPointerCase({ schedule: never, sessions: null }), false, 'no lesson: closed by the schedule');
  assert.equal(await lockedPointerCase({ schedule: never }), true, 'live lesson: open');
  assert.equal(await lockedPointerCase({ schedule: never, tool: 'word-bank' }), false, 'other tools stay closed');
});
test('the teacher is never asked "Class Pointer is closed, open it?": the dialog is gone', () => {
  assert.equal(fs.existsSync('class-pointer-prototype/class-pointer-open-check.js'), false);
  const html = fs.readFileSync('class-pointer-prototype/classroom.html', 'utf8');
  assert.doesNotMatch(html, /class-pointer-open-check/);
  for (const f of ['class-pointer-prototype/interactive-mode.js', 'class-pointer-prototype/teacher-present.js']) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /ClassPointerOpenCheck/, f);
});
