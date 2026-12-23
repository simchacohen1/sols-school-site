'use strict';
// 18 Dec 2026, B3 ET: Berel Raichik took "B3 ET Shoroshim Week 12" but the teacher dashboard never listed him.
// His account id is student_a01a… (from the class record), while the teacher page's built-in B3 ET list only had
// slug ids (and an old "berel_raichik" that never existed as an account). His answers were saved, only hidden.
// These checks keep a later change from hiding a boy again.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const html = read('weekly-quiz/teacher.html');
const control = read('weekly-quiz/teacher-control.js');
const BEREL = 'student_a01a530c7b964c89acc0395e83104410';

function pageContext() {
  const rosters = html.slice(html.indexOf('const CLASS_ROSTERS={'), html.indexOf('const SKILL_LABELS='));
  const rules = html.slice(html.indexOf('const TEST_WORD='), html.indexOf('function asArray(v)'));
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(rosters + '\nvar roster={};\n' + rules + '\nthis.CLASS_ROSTERS=CLASS_ROSTERS;this.getRoster=()=>roster;this.setLegacy=v=>{legacyRoster=v;rebuildRoster();};', ctx);
  return ctx;
}

const NISSAN = 'student_1940a6f742b84938b8d97d7904a51f12';
test('the morning B3 ET list has Berel\'s real account, never the afternoon-only Nissan Eber', () => {
  const c = pageContext();
  const et = c.CLASS_ROSTERS.et.students;
  assert.ok(et.includes(BEREL) && !et.includes('berel_raichik'));
  assert.ok(!et.includes(NISSAN));
});

test('the class record only gives names: it never adds a boy (afternoon-only boys stay off) or removes one', () => {
  const c = pageContext();
  const before = c.CLASS_ROSTERS.et.students.slice();
  c.setLegacy({ chaim_chaikin: { name: 'Chaim Chaikin' } });
  c.mergeClassMembers('et', {
    chaim_chaikin: { active: true, name: 'Chaim C (class record)' },
    [BEREL]: { active: true, name: 'Berel Raichik', studentId: BEREL },
    [NISSAN]: { active: true, name: 'Nissan Eber' },
    yossi_gourarie: { active: false, name: 'Yossi Gourarie' }
  });
  assert.deepEqual(c.CLASS_ROSTERS.et.students, before);
  assert.equal(c.getRoster()[BEREL].name, 'Berel Raichik');
  assert.equal(c.getRoster().chaim_chaikin.name, 'Chaim Chaikin', 'the old name list still wins for boys it has');
  c.setLegacy({});
  assert.equal(c.getRoster()[BEREL].name, 'Berel Raichik', 'a later update from the old name list keeps the class-record names');
  assert.equal(c.mergeClassMembers('nope', {}), false);
});

test('the teacher page reads the B3 ET and B3 WT class records after sign-in', () => {
  const attach = html.slice(html.indexOf('function attachQuizListeners(){'), html.indexOf("db.ref(QROOT+'/quizzes')"));
  assert.match(attach, /\['et','wt'\]\.forEach\(c=>db\.ref\('b3Games\/workspaces\/b3-2026\/classes\/'\+c\+'\/members'\)/);
  assert.match(attach, /mergeClassMembers\(c,snap\.val\(\)\)/);
  assert.doesNotMatch(html.slice(html.indexOf('function mergeClassMembers('), html.indexOf('function asArray(v)')), /students\s*=/, 'the class record never changes who is on the list');
  assert.match(html, /db\.ref\('posukPractice\/allowedStudents'\)\.on\('value',snap=>\{legacyRoster=snap\.val\(\)\|\|\{\};rebuildRoster\(\);/);
});

function dashboardContext(state) {
  const fn = control.slice(control.indexOf('function rosterRowsForLaunch('), control.indexOf('function questionOptions('));
  const nameOfSrc = control.slice(control.indexOf('function nameOf('), control.indexOf('\n', control.indexOf('function nameOf(')));
  const ctx = Object.assign({ giveRosterCache: {}, isHiddenStudent: id => id === 'simcha_cohen' }, state);
  vm.createContext(ctx);
  vm.runInContext(nameOfSrc + '\n' + fn, ctx);
  return ctx;
}

test('a boy who saved answers is always on the dashboard, even when he is missing from the class list', () => {
  const launch = { classId: 'et', started: true };
  const responses = {
    chaim_chaikin: [{ points: 1, name: 'Chaim Chaikin' }],
    [BEREL]: [null, { points: 1, name: 'Berel  Raichik' }],
    simcha_cohen: { 0: { points: 1, name: 'Simcha' } }
  };
  const c = dashboardContext({
    CLASS_ROSTERS: { et: { label: 'B3 ET', students: ['chaim_chaikin', 'avrohom_rosenfeld', 'simcha_cohen'] } },
    roster: { chaim_chaikin: { name: 'Chaim Chaikin' }, avrohom_rosenfeld: { name: 'Avrohom Rosenfeld' } },
    liveLaunch: launch, activeLaunchId: 'L1', allLaunches: { L1: launch }, allResponses: { L1: responses }, liveResponses: responses, completions: { L1: {} }
  });
  const rows = c.rosterRowsForLaunch(launch);
  assert.deepEqual(rows.map(r => r.id), ['avrohom_rosenfeld', BEREL, 'chaim_chaikin']);
  assert.equal(rows.find(r => r.id === BEREL).name, 'Berel Raichik');
});

test('a boy who only has a completion (and an ended quiz looked up from history) is listed too', () => {
  const l2 = { classId: 'et', endedAt: 1 };
  const c = dashboardContext({
    CLASS_ROSTERS: { et: { label: 'B3 ET', students: ['chaim_chaikin'] } }, roster: {},
    liveLaunch: null, activeLaunchId: '', allLaunches: { L2: l2 }, allResponses: {}, liveResponses: {},
    completions: { L2: { [BEREL]: { name: 'Berel Raichik', pct: 72 } } }
  });
  const rows = c.rosterRowsForLaunch(l2);
  assert.ok(rows.some(r => r.id === BEREL && r.name === 'Berel Raichik'));
});

test('Nigri: Berel stays berel_raichik on the list (same as Weekly marks), and his score is read from his real account', () => {
  const nigri = read('weekly-quiz/nigri-sync.js');
  const et = nigri.slice(nigri.indexOf('    et: ['), nigri.indexOf('\n', nigri.indexOf('    et: [')));
  assert.ok(et.includes("'berel_raichik'") && !et.includes(BEREL) && !et.includes(NISSAN));
  assert.match(nigri, new RegExp("NIGRI_ACCOUNTS = \\{ berel_raichik: '" + BEREL + "', sholom_levertov: 'student_314b354d2ed2417693d2747f871b116b' \\}"));
  assert.match(nigri, /const sc = rawScore\(lid, acct\(sid\)\)/);
  assert.match(nigri, new RegExp(BEREL + ": 'Raichik Berel'"));
});
