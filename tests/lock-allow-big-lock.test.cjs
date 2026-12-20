'use strict';
// 15 Dec 2026, live in class: "Allow now" did nothing after the big LOCK button. That button locks the class AND every tool
// (setAll), and the home page hid every tile ("Your class is locked"), so the boy could not reach the allowed tool or use it.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const policy = require('../arcade-open-policy.js');
globalThis.B3ArcadeOpen = policy;
const allowCore = require('../lock-allow-core.js'), lockCore = require('../student-lock-core.js'), tools = require('../backend/functions/student-tool-policy.js');
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const soon = () => Date.now() + 600000;
const allLocked = () => Object.fromEntries(lockCore.FEATURES.map(f => [f.id, { locked: true, at: 1 }]));

// ---- the boys' home page ----
require('../shared/home-tool-registry.js');
function home({ ids = {}, classLocked = true, emergency = false, grants = {}, school = Date.now(), classId = 'et' }) {
  const src = read('index.html'), from = src.indexOf('  let myAllowUntil=null,allowRedrawTimer=null;'), to = src.indexOf('  function renderStudentAccess(){');
  assert.ok(from > 0 && to > from);
  const note = { only: false, classList: { toggle: (_c, v) => { note.only = v; } }, textContent: 'Special access', links: [], append(a) { this.links.push(a.textContent); } };
  const win = { B3LockAllowCore: allowCore, B3ArcadeOpen: policy, B3StudentTools: tools, dispatchEvent() {} };
  const defs = ['posuk-practice-scroll', 'shorashim', 'gematria', 'halacha', 'chayus-meter', 'class-activities', 'my-island', 'weekly-quiz', 'multiplayer-center', 'lab-shaklavtarya'].map(id => ({ id }));
  const made = new Function('window', 'el', 'currentSettings', 'gameDefinitions', 'myClassRecord', 'document', 'T', 'B3HomeToolRegistry',
    'const myStudentId="b",myClassId=T.classId,isAuthorizedTeacher=false,setTimeout=()=>1,clearTimeout=()=>{},renderStudentAccess=()=>{},schoolNow=()=>T.school;' + src.slice(from, to) +
    ';myAllowUntil=T.ids;const allow=allowedDuringLock(T.locked);renderAllowNote(allow.ids);return{allow,shows:allowShows(allow)};')(
    win, () => note, { siteEnabled: !emergency }, defs, { toolGrants: grants }, { createElement: () => ({ style: {}, dataset: {} }), querySelectorAll: () => [] }, { ids, locked: classLocked, school, classId }, globalThis.B3HomeToolRegistry);
  return { tiles: defs.map(d => d.id).filter(id => made.allow.tile(id) && made.allow.granted(id)), note, shows: made.shows, info: win.B3LockAllow };
}
const on = Object.fromEntries(['gematria', 'halacha', 'multiplayer-center', 'class-activities', 'posuk-practice-scroll'].map(k => [k, true]));
test('home: Shakla v\'Tarya allowed during the lock shows for B5 ET Morning and for no other class', () => {
  const ids = { 'lab-shaklavtarya': soon() };
  assert.deepEqual(home({ ids, classId: 'b5_et_morning' }).tiles, ['lab-shaklavtarya']);
  assert.deepEqual(home({ ids, classId: 'b5_et_afternoon' }).tiles, []);
});
test('home: a locked class shows only the allowed tile', () => {
  const h = home({ ids: { gematria: soon() }, grants: on });
  assert.deepEqual(h.tiles, ['gematria']);
  assert.deepEqual(h.info, { locked: true, ids: ['gematria'] });
  assert.match(h.note.textContent, /only what you see here/);
  assert.equal(h.note.only, true, 'the welcome heading makes room for the allowed tool');
  assert.equal(home({ ids: { gematria: soon() }, grants: on, classLocked: false }).note.only, false);
  assert.match(read('index.html'), /#gamesArea\.allow-only \.island-intro \{ display: none/);
});
test('home: the school\'s clock decides, not the clock of the computer he sits at', () => {
  const ids = { gematria: Date.now() + 600000 };
  assert.deepEqual(home({ ids, grants: on, school: ids.gematria + 1000 }).tiles, [], 'run out by the school\'s time');
  assert.deepEqual(home({ ids: { gematria: Date.now() - 600000 }, grants: on, school: Date.now() - 1200000 }).tiles, ['gematria'], 'still running by the school\'s time');
});
test('home: nothing allowed, run out, class open, emergency lock: no tile from Allow now', () => {
  assert.deepEqual(home({ grants: on }).tiles, []);
  assert.deepEqual(home({ ids: { gematria: Date.now() - 1 }, grants: on }).tiles, []);
  assert.deepEqual(home({ ids: { gematria: soon() }, grants: on, classLocked: false }).tiles, []);
  assert.deepEqual(home({ ids: { gematria: soon() }, grants: on, emergency: true }).tiles, []);
});
test('home: an Arcade game shows the Arcade tile; a tool switched off for the class stays off; the Davening tile covers both pages', () => {
  assert.deepEqual(home({ ids: { 'connect-four': soon() }, grants: on }).tiles, ['multiplayer-center']);
  assert.deepEqual(home({ ids: { halacha: soon() }, grants: {} }).tiles, []);
  assert.deepEqual(home({ ids: { davening: soon() } }).tiles, ['chayus-meter']);
});
test('home: an allowed tool with no tile gets a link', () => {
  const h = home({ ids: { 'word-bank': soon() } });
  assert.equal(h.shows, true); assert.deepEqual(h.note.links, ['Word Bank']);
});
test('home: a group with no visible tile is hidden, also when a companion tile has not caught up yet', () => {
  const src = read('index.html'), from = src.indexOf('  function updateGameGroupVisibility(){'), to = src.indexOf('  let studentNudgeRotationTimer=null;');
  const card = (gameId, classes, companionOf) => ({ dataset: { gameId, companionOf }, classList: { contains: c => classes.includes(c) } });
  const run = cards => {
    let hidden = null;
    const group = { querySelectorAll: () => cards, classList: { toggle: (_c, v) => { hidden = v; } } };
    new Function('document', 'primaryGameCards', src.slice(from, to) + ';updateGameGroupVisibility();')({ querySelectorAll: () => [group] }, cards.filter(c => !c.dataset.companionOf));
    return hidden;
  };
  assert.equal(run([card('p', ['hidden']), card('p', [], 'p')]), true);
  assert.equal(run([card('p', []), card('p', [], 'p')]), false);
  assert.equal(run([card('p', ['tile-locked-out']), card('p', [], 'p')]), false, 'a starred companion tile keeps the group');
});
test('home: both class kinds use it', () => {
  const src = read('index.html');
  assert.match(src, /classLocked&&!anyStar&&!anyAllowed/);
  assert.match(src, /\|\|scheduledOpenNow\(game\.id\)\|\|allow\.tile\(game\.id\)/);
  assert.match(src, /\/itemAccess\/allowUntil"\);/);
});

// ---- the servers, with the records the big LOCK button really leaves ----
const store = (cid, { allow = {}, flag = null, mode = 'locked' } = {}) => {
  const data = {
    'b3Games/siteSettings': {}, [`b3Games/workspaces/b3-2026/classes/${cid}`]: { access: { mode } }, [`b3Games/workspaces/b3-2026/classes/${cid}/access`]: { mode },
    [`b3Games/workspaces/b3-2026/classes/${cid}/toolGrants/class-activities`]: true, [`b3Games/workspaces/b3-2026/classes/${cid}/locks`]: { features: allLocked() },
    [`multiplayerCenter/workspaces/b3-2026/classes/${cid}/gamesLocked`]: flag, [`multiplayerCenter/workspaces/b3-2026/classes/${cid}/itemAccess`]: { allowUntil: allow }
  };
  return async p => data[p] === undefined ? null : data[p];
};
for (const dir of ['backend/functions', 'backend/functions-staging']) {
  test(dir + ': the Arcade opens for an allowed game after the big LOCK, not otherwise', async () => {
    const src = read(dir + '/multiplayer-games.js'), from = src.indexOf('async function classGamesLocked('), to = src.indexOf('// Classes of the actor\'s lobby');
    const r = n => require(`../${dir}/${n}`);
    const locked = new Function('SAFE_ID', 'readSchoolDefaults', 'featureLockedForClass', 'arcadeOpen', 'lockAllow', 'allowsMultiplayer', 'dayStatus', 'readLightClass', 'oneLockServer', src.slice(from, to) + ';return classGamesLocked;')(
      /^[A-Za-z0-9_-]+$/, async () => ({ defaultOn: {}, dailyMinutes: {}, groups: {} }), r('student-locks-core.cjs').featureLockedForClass, r('arcade-open-policy.cjs'), r('lock-allow-server.cjs'), () => false, r('multiplayer-lock-policy.cjs').dayStatus, r('class-light-read.cjs').readLightClass, { isOn: async () => false });
    const ask = opt => { const get = store('c1', opt); return locked({ ref: p => ({ get: async () => { const v = await get(p); return { val: () => v }; } }) }, 'b3-2026', 'c1'); };
    assert.equal(await ask({ allow: { 'connect-four': soon() } }), false);
    assert.equal(await ask({}), true);
    assert.equal(await ask({ allow: { halacha: soon() } }), true);
    assert.equal(await ask({ allow: { 'connect-four': soon() }, flag: true }), true, 'the Arcade\'s own Lock Games button still wins');
    assert.equal(await ask({ allow: { 'connect-four': soon() }, mode: 'open' }), true, 'class open, games locked by hand: an old allowance opens nothing');
  });
  test(dir + ': Class Activities opens when allowed after the big LOCK, not otherwise', async () => {
    const src = read(dir + '/class-activities-core.cjs'), from = src.indexOf('async function lockedFor('), to = src.indexOf('async function loadRecord(');
    const r = n => require(`../${dir}/${n}`);
    const lockedFor = new Function('base', 'FEATURE', 'WS', 'allowsTool', 'lockAllow', 'featureLockedForClass', 'oneLockServer', src.slice(from, to) + ';return lockedFor;')(
      'b3Games/workspaces/b3-2026/', 'class-activities', 'b3-2026', ({ classRow }) => classRow.access.mode !== 'locked', r('lock-allow-server.cjs'), r('student-locks-core.cjs').featureLockedForClass, { isOn: async () => false });
    const ask = opt => lockedFor({ get: store('c1', opt), classId: 'c1', studentId: 's', now: Date.now });
    assert.equal(await ask({ allow: { 'class-activities': soon() } }), false);
    assert.equal(await ask({}), true);
    assert.equal(await ask({ allow: { halacha: soon() } }), true);
    assert.equal(await ask({ allow: { 'class-activities': soon() }, mode: 'open' }), true, 'locked by hand in an open class stays locked');
  });
}
test('both function folders are the same for the three changed files', () => {
  for (const f of ['class-activities-core.cjs', 'teacher-labs-core.cjs']) assert.equal(read('backend/functions-staging/' + f), read('backend/functions/' + f), f);
});
