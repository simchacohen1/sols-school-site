'use strict';
// #347 comment 8129428168 item 3: the Assignments report on its own page gets a simple week / chosen-days choice, says which
// date of an assignment counts (open during the days, given in them, or due in them), and keeps the choice when the teacher
// opens one boy, one assignment, and comes Back. "All assignments" stays the default, so nothing changes until he picks days.
// Fictional fixture only: two weeks, one boy with an excused one, one handed in and waiting, one sent back, several missing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const RR = require('../assignment-center/report-range.js');
const RC = require('../class-reports/core.js');
const B = require('../assignment-center/boy-progress.js');
const page = fs.readFileSync(path.join(__dirname, '..', 'assignment-center', 'teacher.html'), 'utf8').replace(/\r\n/g, '\n'); // the same on Windows and Linux checkouts

const day = d => RC.startMs(d) + 12 * 3600000;   // noon New York on that day
const NOW = day('2026-12-29');                     // a Tuesday: this week is Sun 27 Dec – Sat 2 Jan, last week 20–26 Dec
const A = (id, given, due, st) => ({ id, title: 'Fictional ' + id, givenAt: day(given), dueAt: due ? day(due) : null, students: { boy1: { name: 'Fictional Boy', st } } });
// Last week: 3 given. This week: 4 given. One crosses the weekend (given last week, due this week).
const LIST = [
  A('lw-done', '2026-12-21', '2026-12-23', 'done'),
  A('lw-missing', '2026-12-21', '2026-12-24', 'open'),
  A('cross-missing', '2026-12-24', '2026-12-28', 'open'),
  A('tw-excused', '2026-12-27', '2026-12-30', 'excused'),
  A('tw-waiting', '2026-12-27', '2026-12-31', 'waiting'),
  A('tw-returned', '2026-12-28', '2026-12-31', 'returned'),
  A('tw-missing', '2026-12-28', null, 'open')
];
const keep = f => LIST.filter(a => RR.keeps(a, a.givenAt, f, RR.window(f, RC, NOW))).map(a => a.id);
const byBoy = f => B.rows({ classId: 'TEST-RANGE', students: { boy1: { name: 'Fictional Boy' } }, assignments: LIST.filter(a => RR.keeps(a, a.givenAt, f, RR.window(f, RC, NOW))),
  state: (a, s) => s.st, late: (a, s) => s.st === 'open' && a.dueAt != null && a.dueAt < NOW })[0];

test('"All assignments" is the default and leaves every assignment in (the page before this change)', () => {
  assert.deepEqual(RR.clean({}), { time: 'all', from: '', to: '', basis: 'open' });
  assert.equal(RR.window({}, RC, NOW), null);
  assert.deepEqual(keep({}), LIST.map(a => a.id));
  assert.deepEqual(RR.clean({ time: 'nonsense', basis: 'x' }), { time: 'all', from: '', to: '', basis: 'open' });
});

test('this week, open on any of its days (the Class Reports rule): includes the one given last week and due this week', () => {
  assert.deepEqual(keep({ time: 'week' }), ['cross-missing', 'tw-excused', 'tw-waiting', 'tw-returned', 'tw-missing']);
  const w = RR.window({ time: 'week' }, RC, NOW);
  assert.equal(w.from, '2026-12-27'); assert.equal(w.to, '2027-01-02');
});

test('this week by "given on these days" or "due on these days" is labelled and counted that way', () => {
  assert.deepEqual(keep({ time: 'week', basis: 'given' }), ['tw-excused', 'tw-waiting', 'tw-returned', 'tw-missing']);
  assert.deepEqual(keep({ time: 'week', basis: 'due' }), ['cross-missing', 'tw-excused', 'tw-waiting', 'tw-returned'], 'no due date is never "due this week"');
  assert.match(RR.label({ time: 'week', basis: 'given' }, RC, NOW), /^This week \(.*Dec 27.*Jan 2.*\) · assignments given on these days$/);
  assert.match(RR.label({ time: 'week' }, RC, NOW), /open on any of these days \(from the day it was given until it was due\)/);
  assert.equal(RR.label({}, RC, NOW), 'All assignments (any date)');
});

test('last week and chosen days; chosen days with nothing picked leaves everything in', () => {
  assert.deepEqual(keep({ time: 'lastweek' }), ['lw-done', 'lw-missing', 'cross-missing']);
  assert.deepEqual(keep({ time: 'lastweek', basis: 'given' }), ['lw-done', 'lw-missing', 'cross-missing']);
  assert.deepEqual(keep({ time: 'custom', from: '2026-12-28', to: '2026-12-28', basis: 'given' }), ['tw-returned', 'tw-missing']);
  assert.deepEqual(keep({ time: 'custom', from: '2026-12-28', to: '2026-12-27', basis: 'given' }), ['tw-excused', 'tw-waiting', 'tw-returned', 'tw-missing'], 'reversed days are swapped');
  assert.equal(RR.window({ time: 'custom' }, RC, NOW), null);
  assert.match(RR.label({ time: 'custom' }, RC, NOW), /choose a first and last day/);
});

test('date-scoped By boy totals: excused is not counted, waiting counts as handed in, returned and open are missing', () => {
  const tw = byBoy({ time: 'week' });
  assert.equal(tw.given, 4, 'five open this week, minus the excused one');
  assert.equal(tw.done, 1, 'the handed-in one waiting for a check');
  assert.deepEqual(tw.waiting, ['tw-waiting']);
  assert.deepEqual(tw.returned, ['tw-returned']);
  assert.deepEqual(tw.missing.map(x => x.id).sort(), ['cross-missing', 'tw-missing', 'tw-returned']);
  assert.equal(tw.level, 'behind', 'cross-missing was due 28 Dec, so it is past due');
  const lw = byBoy({ time: 'lastweek', basis: 'given' });
  assert.equal(lw.given, 3); assert.equal(lw.done, 1);
  assert.deepEqual(lw.missing.map(x => x.id).sort(), ['cross-missing', 'lw-missing']);
  const all = byBoy({});
  assert.equal(all.given, 6); assert.equal(all.done, 2);
});

test('the page uses one choice for By assignment, By boy and the boy\'s own page, and loads the helpers it needs', () => {
  assert.ok(page.includes('<script src="../class-reports/core.js'), 'the New York day helper Class Reports uses');
  assert.match(page, /<script src="report-range\.js\?v=[0-9a-f]{8}"><\/script>/);
  assert.match(page, /function renderStudentList\(box\)\{[^\n]*pubOf\(a\)!=='draft'&&shownInRange\(a\)/, 'By boy');
  assert.match(page, /function renderAssignmentCards\(box\)\{[^\n]*pubOf\(a\)==='draft'\|\|shownInRange\(a\)/, 'By assignment (drafts keep their own tab)');
  assert.match(page, /var scoped=every\.filter\(shownInRange\)/, 'the boy\'s page keeps the days and, inside Class Reports, the item');
  assert.match(page, /function shownInRange\(a\)\{if\(window\.B3Report\)return inReport\(a\)/, 'inside Class Reports its own filters still decide');
});

test('drilling in and Back keep the view, days and tab; "Show all" is a deliberate choice', () => {
  // A boy's page opens an assignment beside the same list (no forced switch to By assignment) and can go back to him.
  assert.match(page, /b\.onclick=function\(\)\{openBoyWork\(a\.id,id\)\}/);
  const boyWork = page.match(/function openBoyWork\(aid,sid\)\{[^\n]*/)[0];
  assert.ok(!/reportView\s*=/.test(boyWork), 'openBoyWork never changes By boy / By assignment');
  assert.ok(!/state\.range\s*=/.test(boyWork), 'nor the days');
  assert.match(page, /bk\.onclick=function\(\)\{openStudent\(id,true\)\}/, '← Back to the boy keeps his "Show all" choice');
  assert.match(page, /\.backReports'\)\.forEach\(function\(b\)\{b\.onclick=function\(\)\{renderReports\(\);showScreen\('screenAssignments'\)/, 'Back from his page redraws the same list');
  assert.match(page, /id='detailAllToggle'|sw\.id='detailAllToggle'/);
  assert.match(page, /openStudent\(id,keepAll\)\{if\(state\.openStudentId!==id\|\|!keepAll\)state\.detailAll=false/);
});

test('report only: the change adds no server call, record write or status change', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'assignment-center', 'report-range.js'), 'utf8');
  assert.ok(!/firebase\.|fetch\(|api\(|\.ref\(|localStorage/.test(src), "report-range.js reads and writes nothing");
  for (const fn of ['drawRange', 'setRange', 'openBoyWork', 'shownInRange', 'rangeText']) {
    const body = page.match(new RegExp('function ' + fn + '\\([^)]*\\)\\{[^\\n]*(\\n  [^\\n]*)*'))[0];
    assert.ok(!/\bapi\(|\.set\(|\.update\(|\.push\(\{/.test(body), fn + ' only draws');
  }
});

// #1601 review comment 8145802615: scope or class changes while something is open.
test('Class Reports filter changes redraw an open boy page too, and drop selection, Back-to-boy and "Show all"', () => {
  assert.match(page, /window\.B3Report\.onChange\(function\(\)\{scopeChanged\(\);if\(!state\.data\)return;if\(!\$\('screenAssignments'\)\.hidden\)renderReports\(\);if\(!\$\('screenStudent'\)\.hidden\)renderStudentDetail\(\)\}\)/);
  assert.match(page, /function scopeChanged\(\)\{state\.sel=null;state\.detailAll=false;state\.backToStudent=null\}/);
  assert.match(page, /function setRange\(change\)\{[^\n]*scopeChanged\(\);renderReports\(\)\}/, 'own days choice resets the same way');
});

test('switching class mid-drilldown: nothing of the old class stays; shared boy keeps his page, another boy goes back to the list', () => {
  assert.match(page, /\$\('cls'\)\.onchange=function\(\)\{[^\n]*resetForm\(\);classChanged\(\);load\(\)\};/);
  assert.match(page, /state\.classId=c\.classId;resetForm\(\);classChanged\(\);await load\(\)/, 'the Messages class switch too');
  assert.match(page, /function classChanged\(\)\{scopeChanged\(\);[^\n]*Loading this class/);
  assert.match(page, /state\.data=data;state\.dataClassId=classId;/);
  assert.match(page, /function renderStudentDetail\(\)\{[^\n]*if\(!d\)return;\n  if\(state\.dataClassId!==state\.classId\)\{root\.replaceChildren\(loadingCard\(\)\);return\}/, 'never redrawn from the old class while the new one loads (it shows loading or the error)');
  assert.match(page, /if\(!\(d\.students&&d\.students\[id\]\)&&!d\.assignments\.some\([^\n]*state\.openStudentId=null;state\.detailAll=false;renderReports\(\);showScreen\('screenAssignments'\)/);
});

test('the waiting strip keeps every date and says so when days are chosen', () => {
  assert.match(page, /if\(rangeText\(\)\)\{var all=el\('small','· all dates, not only the days chosen','muted'\);all\.id='waitingAllDates';h\.append\(all\)\}/);
  const strip = page.match(/function waitingList\(\)\{[^\n]*/)[0];
  assert.ok(!/shownInRange|inReport/.test(strip), 'the strip itself is not filtered');
});

// #1601 review 8147251320: while another class loads (or fails), nothing of the previous class is shown.
test('class switch: list, waiting strip and side panel show loading at once, then error with Try again; days and view stay', () => {
  assert.match(page, /function classLoading\(\)\{return !!state\.data&&state\.dataClassId!==state\.classId\}/);
  assert.match(page, /function waitingList\(\)\{var out=\[\];if\(state\.data&&state\.dataClassId!==state\.classId\)return out;/, 'no previous-class waiting work (strip, badges); written out so the badge test can run it alone');
  assert.match(page, /drawWaitingCount\(\);drawRange\(\);\n  if\(classLoading\(\)\)\{renderClassLoading\(\);return\}/, 'the report draws the loading state, after the days and before any list');
  const draw = page.match(/function renderClassLoading\(\)\{[^\n]*\n[^\n]*\n[^\n]*/)[0];
  for (const part of ["$('list').replaceChildren(loadingCard())", "$('sidePanel').replaceChildren(", "strip.replaceChildren(", "$('asgTabs').replaceChildren()"]) assert.ok(draw.includes(part), part);
  assert.ok(!/state\.range\s*=[^=]|reportView\s*=[^=]/.test(draw), 'days and view are kept');
  assert.match(page, /function classChanged\(\)\{scopeChanged\(\);state\.waitOpenGroup=null;state\.loadError='';drawWaitingCount\(\);if\(!\$\('screenAssignments'\)\.hidden&&state\.data\)renderReports\(\);/, 'drawn at once on the switch');
  assert.match(page, /if\(classId===state\.classId&&state\.dataClassId!==classId\)\{state\.loadError=e\.message\|\|'Please try again\.';try\{renderOpenScreens\(\)\}/, 'a failed load of the class being opened shows the error');
  assert.match(page, /b\.id='classLoadRetry';b\.onclick=function\(\)\{state\.loadError='';renderOpenScreens\(\);load\(\)\}/, 'Try again loads the same class again');
  assert.match(page, /state\.data=data;state\.dataClassId=classId;state\.loadError='';/);
  assert.match(page, /if\(state\.dataClassId!==state\.classId\)\{root\.replaceChildren\(loadingCard\(\)\);return\}/, 'the boy page shows the same loading / error');
});
