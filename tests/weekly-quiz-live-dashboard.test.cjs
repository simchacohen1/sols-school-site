'use strict';
// Weekly Quiz teacher page redesign (mockup docs/weekly-quiz-mockup.png): three sections, a bottom action bar, a "More" panel,
// the shared class choice, and nothing removed. These checks keep a later change from silently undoing it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const html = read('weekly-quiz/teacher.html');
const live = html.slice(html.indexOf('<section id="panelLive"'), html.indexOf('<!-- make-up dialog -->'));
const between = (src, a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));

test('Quiz control: a slim top row, a question strip, the big live grid and the bottom bar, in that order', () => {
  const iTop = live.indexOf('class="card wq-card wq-setup"'), iStrip = live.indexOf('class="card wq-card wq-qstrip"'), iGrid = live.indexOf('class="card wq-card wq-responses"'), iBar = live.indexOf('id="liveBar"');
  assert.ok(iTop > 0 && iStrip > iTop && iGrid > iStrip && iBar > iGrid);
  assert.match(live, /<table id="liveGrid" class="wq-grid">/);
});

test('top row: quiz name, status, Copy link, Open all, Lock all and More', () => {
  const top = between(live, 'class="card wq-card wq-setup"', 'class="card wq-card wq-qstrip"');
  for (const x of ['id="liveQuizTitle"', 'id="liveStatus"', 'copyStudentLink()', 'setAllOpen(true)', 'setAllOpen(false)', 'id="liveMore"']) assert.ok(top.includes(x), x);
});

test('the question strip: Q of N, Previous/Next, Open this question, Lock this question, Reveal answer (and the question numbers)', () => {
  const strip = between(live, 'class="card wq-card wq-qstrip"', 'class="card wq-card wq-responses"');
  for (const x of ['id="liveQShort"', 'prevQuestion()', 'nextQuestion()', 'id="openBtn"', 'id="lockBtn"', 'id="revealBtn"', 'id="questionStrip"', 'id="liveCountdown"', 'id="liveQState"']) assert.ok(strip.includes(x), x);
  // the question text and its answer stay on the page for assistive tools, and show in full when a question heading is clicked
  for (const x of ['id="liveQtext"', 'id="liveQDetail"', 'id="liveAnswer"']) assert.ok(strip.includes(x), x);
});

test('the bottom action bar holds Score & review, Make-up, Show on Zoom, Send marks to Nigri and End quiz', () => {
  const bar = live.slice(live.indexOf('id="liveBar"'));
  for (const id of ['scoreReleaseBtn', 'zoomBtn', 'nigriMarksBtn']) assert.match(bar, new RegExp('id="' + id + '"'));
  assert.match(bar, /onclick="openMakeupDialog\(\)"/);
  assert.match(bar, /onclick="stopLaunch\(\)"/);
  assert.match(bar, /onclick="sendQuizMarksToNigri\(\)"/);
  assert.match(bar, /data-nigri-connect="link"/);
  assert.match(bar, /id="nigriMarksStatus"/);
  assert.match(bar, /id="liveSummary"/);
});

test('Settings, Move everyone, One student, the quiz picker and the student link live in the More panel', () => {
  const more = between(live, '<details class="wq-more"', '</details>');
  for (const x of ['id="liveSettings"', 'id="moveAllSelect"', 'id="nextAllBtn"', 'moveEveryone()', 'id="moveOneStudent"', 'id="moveOneSelect"', 'moveOneStudent()', 'id="runSelect"', 'id="liveLinkBox"']) assert.ok(more.includes(x), x);
});

test('a boy\'s name menu has Move him and Retake; Auto-refresh and the legend sit under the grid', () => {
  assert.match(live, /id="boyMenu"[\s\S]*boyMenuMove\(\)[\s\S]*boyMenuRetake\(\)/);
  const foot = between(live, 'class="wq-gridfoot"', 'id="liveBar"');
  for (const x of ['id="liveAutoRefresh"', 'id="liveRefreshNow"', 'id="liveUpdated"', 'In the quiz right now', 'Adjusted by teacher']) assert.ok(foot.includes(x), x);
});

test('the class is the shared class choice: no page-local class picker, the class is only shown', () => {
  assert.ok(!html.includes('id="liveClassSelect"'));
  assert.match(html, /id="liveClassTag"/);
  const control = read('weekly-quiz/teacher-control.js');
  assert.ok(!control.includes('changeLiveClass'));
  assert.match(control, /function fillLiveClassSelect\(\) \{ const t = byId\('liveClassTag'\); if \(t\) t\.textContent = classLabel\(liveClassId\); \}/);
  // the page itself still loads the shared class gate and opens on the class named by it
  assert.match(html, /class-confirm-gate\.js/);
  assert.match(html, /window\.B3ClassGate\.(requireInUrl|choose)/);
});

test('every page script still parses, and the stylesheet is linked', () => {
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
  assert.ok(scripts.length);
  for (const s of scripts) new vm.Script(s);
  for (const f of ['teacher-control.js', 'teacher-live.js']) new vm.Script(read('weekly-quiz/' + f));
  assert.match(html, /teacher-live-dashboard\.css\?v=/);
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'weekly-quiz', 'teacher-live-dashboard.css')));
});

test('the live table is redrawn on realtime answers and on a short timer (a few seconds, not a minute)', () => {
  const control = read('weekly-quiz/teacher-control.js'), liveJs = read('weekly-quiz/teacher-live.js');
  assert.match(control, /liveResponseRef\.on\('value', s => \{ liveResponses = s\.val\(\) \|\| \{\}; allResponses\[id\] = liveResponses; renderLiveGrid\(\)/);
  const m = liveJs.match(/renderLiveGrid\(\); \}, (\d+)\);/);
  assert.ok(m && Number(m[1]) <= 5000, 'timer redraw is 5 s or faster');
});
// ---- behaviour: run the real teacher-control.js with a small fake page ----
function pageWith() {
  const els = {};
  const byId = id => els[id] || (els[id] = { id, innerHTML: '', textContent: '', value: '', classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } } });
  const ctx = {
    console, Date, Math, Object, Number, String, Array, JSON, setTimeout, byId, firebase: { database: { ServerValue: { TIMESTAMP: 1 } } },
    esc: s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), asArray: v => Array.isArray(v) ? v : Object.values(v || {}),
    CLASS_SPACE: false, WQ_CLASS: 'et', roster: {}, CLASS_ROSTERS: { et: { label: 'B3 ET', students: ['a', 'b'] } }, giveRosterCache: {},
    isHiddenStudent: () => false, studentAssignmentQueue: {}, completions: {}, allLaunches: {}, allResponses: {}, activeLaunchByClass: {},
    liveClassId: 'et', activeLaunchId: 'L1', liveLaunch: null, liveResponses: {}, currentQ: 0, nigriMarkSent: () => null,
    WQTypes: { fmtPoints: n => String(n), pointsOf: r => Number(r.points) || 0 },
    WQMarks: { pendingCount: require('../weekly-quiz/live-marks.js').pendingCount, pendingText: require('../weekly-quiz/live-marks.js').pendingText, isPending: r => !!r.pending, markOf: (n, resp) => { let pts = 0, ans = 0; Object.values(resp || {}).forEach(r => { ans++; pts += Number(r.points) || 0; }); return { points: pts, answered: ans, pending: 0, total: n, pct: n ? Math.round(pts / n * 100) : 0 }; } },
    document: { getElementById: () => null, querySelectorAll: () => [], addEventListener() {} },
  };
  ctx.roster = { a: { name: 'Arik' }, b: { name: 'Moshe' } };
  vm.createContext(ctx);
  vm.runInContext(read('weekly-quiz/teacher-control.js'), ctx);
  vm.runInContext("liveLaunch = { classId: 'et', started: true, quizSnapshot: { title: 'T', questions: [{ q: 'one' }, { q: 'two' }] }, questionStates: { 0: { open: true }, 1: { open: false } } }; liveResponses = { a: { 0: { points: 1 }, 1: { points: 0 } }, b: {} };", ctx);
  return { ctx, els, byId };
}


test('the grid: boys down the side, a box per question, score at the end of the row, "Correct (out of N)" along the bottom, current column highlighted', () => {
  const { ctx, byId } = pageWith();
  vm.runInContext('renderLiveGrid(true)', ctx);
  const h = byId('liveGrid').innerHTML;
  assert.match(h, /<th class="stcol">Student<\/th>/);
  assert.match(h, /Q1<\/th>/); assert.match(h, /Q2<\/th>/);
  assert.match(h, /class="qhead qcurrent"[^>]*onclick="openQuestionResults\(0\)"/);
  assert.match(h, /Arik/); assert.match(h, /Moshe/);
  assert.match(h, /class="cell correct qcur"/);            // a right answer is a green box, in the current column
  assert.match(h, /class="cell incorrect locked"/);       // a wrong one is red
  assert.match(h, /class="live-mark"[^>]*><b>1\/2<\/b>/);  // the score at the end of the row
  assert.match(h, /Correct \(out of 2\)/);
  assert.match(h, /<td class="cor qcur">1\/2<\/td>/);
  assert.ok(!/Move \/ retake/.test(h), 'the move/retake column is gone: a boy\'s name opens the menu');
  assert.match(h, /class="stname"[^>]*onclick="openBoyMenu\(this\.dataset\.sid,this\)"/);
  assert.match(h, /onclick="openAnswerModal\('a',0,'live'\)"/);
});

test('moving to another question moves the highlighted column', () => {
  const { ctx, byId } = pageWith();
  vm.runInContext('currentQ = 1; renderLiveGrid(true)', ctx);
  const h = byId('liveGrid').innerHTML;
  assert.match(h, /class="qhead qcurrent"[^>]*onclick="openQuestionResults\(1\)"/);
  assert.match(h, /<td class="cor qcur">0\/2<\/td>/);
});

test('a partly right answer is a yellow ~, a pending one is marked, no answer is a grey dash', () => {
  const { ctx, byId } = pageWith();
  vm.runInContext("liveResponses = { a: { 0: { points: 0.5 } }, b: { 0: { pending: true } } }; renderLiveGrid(true)", ctx);
  const h = byId('liveGrid').innerHTML;
  assert.match(h, /class="cell partial qcur"[^>]*>~<\/td>/);
  assert.match(h, /class="cell pending qcur"/);
  assert.match(h, /class="cell blank locked"[^>]*>\u2013<\/td>/);
});

test('Auto-refresh off freezes the grid, Refresh now and turning it back on update it', () => {
  const { ctx, byId } = pageWith();
  vm.runInContext('renderLiveGrid(true)', ctx);
  const before = byId('liveGrid').innerHTML;
  vm.runInContext("setLiveAutoRefresh(false); liveResponses = { a: { 0: { points: 0 } }, b: { 0: { points: 1 } } }; renderLiveGrid();", ctx);
  assert.equal(byId('liveGrid').innerHTML, before, 'frozen');
  assert.ok(!byId('liveRefreshNow').classList.contains('hidden'));
  vm.runInContext('renderLiveGrid(true)', ctx);
  assert.notEqual(byId('liveGrid').innerHTML, before, 'refreshed on demand');
  vm.runInContext('setLiveAutoRefresh(true)', ctx);
  assert.ok(byId('liveRefreshNow').classList.contains('hidden'));
});

test('Nigri marks sent are counted in the bar and the row keeps its sent chip', () => {
  const { ctx, byId } = pageWith();
  vm.runInContext("nigriMarkSent = id => id === 'a' ? { mark: 100 } : null; renderLiveGrid(true)", ctx);
  assert.match(byId('liveSummary').innerHTML, /Marks sent<\/div><b>1<\/b>/);
  assert.match(byId('liveGrid').innerHTML, /nigri-sent/);
});

test('the Nigri "mark changed" chip does not also open the name menu', () => {
  const { ctx, byId } = pageWith();
  vm.runInContext("nigriMarkSent = id => id === 'a' ? { mark: 100 } : null; nigriMarkChange = id => id === 'a' ? { now: 50 } : null; renderLiveGrid(true)", ctx);
  assert.match(byId('liveGrid').innerHTML, /class="chip nigri-changed"[^>]*onclick="event\.stopPropagation\(\);nigriMarkAcknowledge/);
});

test('End quiz reads the class id before it awaits (the live launch goes null mid-way, which used to throw and leave the class pointer behind)', () => {
  const src = read('weekly-quiz/teacher-control.js');
  const body = src.slice(src.indexOf('async function stopLaunch'), src.indexOf('async function copyStudentLink'));
  assert.match(body, /endClassId = liveLaunch\.classId/);
  assert.ok(!/activeLaunchByClass\[liveLaunch\.classId\]/.test(body), 'must not read liveLaunch after an await');
});


test('fit-the-window layout: a laptop window holds the whole page (only the grid scrolls, sideways too with the names frozen); Google sign-in hidden when signed in', () => {
  const css = read('weekly-quiz/teacher-live-dashboard.css');
  assert.match(css, /@media\(min-width:1101px\)\{[\s\S]*\.wq-live\{display:grid;[^}]*grid-template-rows:auto auto minmax\(0,1fr\) auto;[^}]*height:calc\(100vh - var\(--wq-top/);
  assert.match(css, /\.wq-responses \.grid-wrap\{[^}]*overflow:auto/);
  assert.match(css, /\.wq-grid th\.stcol,[^{]*\{[^}]*position:sticky;left:0/);
  assert.match(css, /\.wq-more-body\{position:absolute/);
  assert.match(css, /\.wq-bar\{display:flex/);
  assert.match(read('weekly-quiz/teacher-live.js'), /--wq-top/);
  assert.match(html, /paidSignInButton\.style\.display = \(user && authorized\)/);
});
