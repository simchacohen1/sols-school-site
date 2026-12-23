'use strict';
// Quiz Center teacher redesign (2026-12, mockups 01 Home, 06 Give quiz, 07 Live quiz grid).
// Keeps a later change from silently undoing it: pages of 10 questions, Select questions + Open/Lock selected + Reveal,
// the one-screen Give step (classes + Only some students, 4 settings, one big button), and the Home cards. Nothing removed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const html = read('weekly-quiz/teacher.html');
const control = read('weekly-quiz/teacher-control.js');
const builder = read('weekly-quiz/teacher-builder.js');
const css = read('weekly-quiz/teacher-redesign.css');
const between = (src, a, b) => src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a)));

// ---- run the real teacher-control.js with a small fake page ----
function pageWith(nQuestions, opts = {}) {
  const els = {};
  const mkEl = id => ({ id, innerHTML: '', textContent: '', value: '', title: '', checked: false, children: [], attrs: {}, onclick: null,
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, on) { (on === undefined ? !this._s.has(c) : on) ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    setAttribute(k, v) { this.attrs[k] = String(v); }, appendChild(c) { this.children.push(c); return c; }, querySelector: () => null });
  const byId = id => els[id] || (els[id] = mkEl(id));
  const writes = [];
  const ref = p => ({ child: c => ref(p + '/' + c), update: async u => { writes.push({ p, u }); }, set: async v => { writes.push({ p, v }); } });
  const ctx = {
    console, Date, Math, Object, Number, String, Array, JSON, Set, setTimeout, byId, confirm: () => opts.confirm !== false,
    firebase: { database: { ServerValue: { TIMESTAMP: 'TS' } } },
    db: { ref },
    QROOT: 'b3Quiz', esc: s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'), asArray: v => Array.isArray(v) ? v : Object.values(v || {}),
    CLASS_SPACE: false, WQ_CLASS: 'et', roster: { a: { name: 'Arik' }, b: { name: 'Moshe' } }, CLASS_ROSTERS: { et: { label: 'B3 ET', students: ['a', 'b'] } }, giveRosterCache: {},
    isHiddenStudent: () => false, studentAssignmentQueue: {}, completions: {}, allLaunches: {}, allResponses: {}, activeLaunchByClass: {},
    liveClassId: 'et', activeLaunchId: 'L1', liveLaunch: null, liveResponses: {}, currentQ: 0, nigriMarkSent: () => null,
    skillLabel: () => 'Any subject', classLabel: id => id, setupMsg() {}, renderLiveExtras: undefined, fmtDate: () => 'today', getLaunchLink: () => 'link', questionDetailHtml: () => '', questionKeyText: () => 'a',
    WQTypes: { fmtPoints: n => String(n), pointsOf: r => Number(r.points) || 0, typeOf: () => 'mc', label: () => 'Multiple choice' },
    WQMarks: { pendingCount: () => 0, pendingText: () => '', isPending: r => !!r.pending, markOf: (n, resp) => { let pts = 0; Object.values(resp || {}).forEach(r => { pts += Number(r.points) || 0; }); return { points: pts, pending: 0, total: n, pct: n ? Math.round(pts / n * 100) : 0 }; } },
    document: { getElementById: () => null, querySelectorAll: () => [], addEventListener() {}, createElement: () => mkEl('') },
  };
  vm.createContext(ctx);
  vm.runInContext(control, ctx);
  ctx.__n = nQuestions;
  vm.runInContext("liveLaunch = { classId: 'et', started: true, quizSnapshot: { title: 'T', questions: Array.from({ length: __n }, (_, i) => ({ q: 'q' + i })) }, questionStates: Object.fromEntries(Array.from({ length: __n }, (_, i) => [i, { open: i < 3 }])) }; liveResponses = { a: { 0: { points: 1 }, 12: { points: 1 } }, b: {} };", ctx);
  return { ctx, els, byId, writes };
}
const plain = x => JSON.parse(JSON.stringify(x));
const heads = h => [...h.matchAll(/>(Q\d+)<\/th>/g)].map(m => m[1]);

const upTo = n => Array.from({ length: n }, (_, i) => 'Q' + (i + 1));
test('the live grid is one table with every question, whatever the current question is', () => {
  const { ctx, byId } = pageWith(29);
  vm.runInContext('renderLiveGrid(true)', ctx);
  assert.deepEqual(heads(byId('liveGrid').innerHTML), upTo(29));
  vm.runInContext('currentQ = 12; renderLiveGrid(true)', ctx);
  const h = byId('liveGrid').innerHTML;
  assert.deepEqual(heads(h), upTo(29));
  assert.match(h, /class="qhead qcurrent"[^>]*onclick="openQuestionResults\(12\)"/);
  // the score at the end of each row counts the whole quiz
  assert.match(h, /class="live-mark"[^>]*><b>2\/29<\/b>/);
  assert.match(h, /<td class="scorecol"><\/td><\/tr><\/tfoot>/, 'the Score column has a fixed cell in the bottom row too');
});

test('names on the left and Score on the right stay fixed while the table scrolls sideways', () => {
  const grid = read('weekly-quiz/teacher-live-dashboard.css');
  assert.match(grid, /td\.stname\{[^}]*position:sticky;left:3px/);
  assert.match(grid, /th\.scorecol,td\.live-mark,td\.scorecol\)\{position:sticky;right:3px;background:#fff/);
});

test('a quiz with 10 or fewer questions shows them all; locked questions are marked on their heading', () => {
  const { ctx, byId } = pageWith(4);
  vm.runInContext('renderLiveGrid(true)', ctx);
  const h = byId('liveGrid').innerHTML;
  assert.deepEqual(heads(h), ['Q1', 'Q2', 'Q3', 'Q4']);
  assert.match(h, /data-open="1"[^>]*onclick="openQuestionResults\(0\)"/);
  assert.match(h, /data-open="0"[^>]*onclick="openQuestionResults\(3\)"/);
});

test('page buttons: Q1–Q10, Q11–Q20, Q21–Q29; a button only jumps along the table, the current question stays', () => {
  const { ctx, byId } = pageWith(29);
  vm.runInContext('renderGridPager(29)', ctx);
  const strip = byId('questionStrip');
  assert.deepEqual(plain(strip.children.map(b => b.textContent)), ['Q1\u2013Q10', 'Q11\u2013Q20', 'Q21\u2013Q29']);
  assert.ok(strip.children[0].classList.contains('active'));
  vm.runInContext('goGridPage(2)', ctx);
  assert.equal(ctx.currentQ, 0, 'Open / Lock still act on the same question');
  assert.ok(byId('questionStrip').children.at(-1).classList.contains('active'));
  assert.equal(byId('gridPageLabel').textContent, 'Q21 \u2013 Q29 of 29');
});

test('with Select questions off, Open / Lock / Reveal act on the current question only', async () => {
  const { ctx, byId, writes } = pageWith(29);
  vm.runInContext('currentQ = 4; renderGridPager(29)', ctx);
  assert.match(byId('openBtn').textContent, /Open Q5$/);
  assert.match(byId('lockBtn').textContent, /Lock Q5$/);
  await vm.runInContext('setSelectedOpen(true)', ctx);
  assert.deepEqual(plain(writes.pop().u), { 'questionStates/4/open': true, 'questionStates/4/openedAt': 'TS' });
  await vm.runInContext('revealSelected()', ctx);
  assert.deepEqual(plain(writes.pop().u), { 'questionStates/4/reveal': true });
});

test('Select questions ticks the group of 10 in view; Open selected / Lock selected write every ticked question', async () => {
  const { ctx, byId, writes } = pageWith(29);
  vm.runInContext('currentQ = 12; goGridPage(1); setGridSelect(true)', ctx);
  assert.deepEqual(plain(vm.runInContext('selectedQuestions()', ctx)), [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  assert.match(byId('openBtn').textContent, /Open selected$/);
  assert.match(byId('liveGrid').innerHTML, /class="qsel"[^>]*checked[^>]*toggleGridQuestion\(10\)/);
  vm.runInContext('toggleGridQuestion(10); toggleGridQuestion(11)', ctx);
  await vm.runInContext('setSelectedOpen(false)', ctx);
  const u = writes.pop().u;
  assert.deepEqual(Object.keys(u).sort(), [12, 13, 14, 15, 16, 17, 18, 19].map(i => 'questionStates/' + i + '/open').sort());
  assert.ok(Object.values(u).every(v => v === false));
  // nothing ticked any more: back to the current question
  vm.runInContext('[12,13,14,15,16,17,18,19].forEach(i => toggleGridQuestion(i))', ctx);
  assert.deepEqual(plain(vm.runInContext('selectedQuestions()', ctx)), [12]);
  vm.runInContext('setGridSelect(false)', ctx);
  assert.ok(!/class="qsel"/.test(byId('liveGrid').innerHTML));
});

test('locking several questions asks first; cancelling writes nothing', async () => {
  const { ctx, writes } = pageWith(29, { confirm: false });
  vm.runInContext('setGridSelect(true)', ctx);
  await vm.runInContext('setSelectedOpen(false)', ctx);
  assert.equal(writes.length, 0);
});

test('Show on Zoom is gone, with everything only it used (owner, 23 Dec 2026)', () => {
  for (const f of ['teacher.html', 'teacher-live.js', 'teacher-control.js']) assert.doesNotMatch(read('weekly-quiz/' + f), /show on zoom|zoomBtn|zoomOverlay|zoomOn|renderZoom|\.zoom-|setCurrentOpen|toggleReveal|perChoice/i, f);
});

test('the strip: Select questions, page buttons, Open selected, Lock selected, Reveal answer (ids kept)', () => {
  const live = html.slice(html.indexOf('<section id="panelLive"'), html.indexOf('<!-- make-up dialog -->'));
  const strip = between(live, 'class="card wq-card wq-qstrip"', 'class="card wq-card wq-responses"');
  for (const x of ['id="gridSelectBox"', 'setGridSelect(this.checked)', 'setGridSelect(this.checked)"> Select</label>', 'id="questionStrip"', 'id="gridPageLabel"',
    'id="openBtn" onclick="setSelectedOpen(true)"', 'id="lockBtn" onclick="setSelectedOpen(false)"', 'id="revealBtn" onclick="revealSelected()"', 'prevQuestion()', 'nextQuestion()']) assert.ok(strip.includes(x), x);
});

test('Give step: Working on box, classes + Only some students, 4 settings, one big Give quiz to students button', () => {
  const give = between(html, '<div class="setup-step hidden" id="stepAssign">', '<!-- ================= RESULTS');
  for (const x of ['id="giveWorkingOn"', 'id="giveQuizName"', 'id="giveClassPicker"', 'id="giveSomeBtn"', 'onclick="toggleGiveSome()"', 'id="giveSomeWrap"', 'id="giveStudents"',
    'giveTickAll(true)', 'giveTickAll(false)', 'id="giveSettings"', 'id="giveBtn" class="primary launch-main-button" onclick="giveQuiz()"', 'Give quiz to students',
    'id="giveResult"', 'id="giveLinkBox"', 'copyGiveLink()', 'openControlPanel()']) assert.ok(give.includes(x), x);
  assert.match(control, /function toggleGiveSome\(force\)/);
  assert.match(builder, /\['currentQuizName', 'giveQuizName'\]/);
  assert.match(css, /\.launch-settings \.qset-grid\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  // the four settings are still the same four
  assert.match(read('weekly-quiz/teacher-live.js'), /qsetSelect\(idp \+ 'Pacing'[\s\S]*'Change'[\s\S]*'Show'[\s\S]*'Timer'/);
});

test('Only some students opens and closes the tick list', () => {
  const { ctx, byId } = pageWith(2);
  byId('giveSomeWrap').classList.add('hidden');
  vm.runInContext('toggleGiveSome()', ctx);
  assert.ok(!byId('giveSomeWrap').classList.contains('hidden'));
  assert.equal(byId('giveSomeBtn').attrs['aria-expanded'], 'true');
  vm.runInContext('toggleGiveSome()', ctx);
  assert.ok(byId('giveSomeWrap').classList.contains('hidden'));
});

test('Home: Create a Quiz banner and three ways; My Quizzes rows keep every button (some in the ⋯ menu since 2026-12-14) and show a subject tag', () => {
  const home = between(html, '<div class="setup-step" id="stepLibrary">', '<!-- Import a file -->');
  for (const x of ['class="create-banner"', 'Create a Quiz', 'id="createWrite"', 'id="createImport"', 'id="createGenerate"', 'id="quizSearch"',
    'id="quizTabCurrent"', 'id="quizTabGiven"', 'id="quizTabPast"', 'id="quizTabDrafts"', 'id="quizTabLibrary"', 'id="quizList"']) assert.ok(home.includes(x), x);
  const list = between(builder, 'function renderQuizList()', '/* =====================  VIEW a quiz');
  for (const x of ["text: 'Give to class'", "text: 'View'", "text: 'Edit'", "'Back to Ready to Give' : 'Archive'", "text: 'Add to school library'", "text: 'Update the library version'", 'subjectTagEl(subject)', 'quiz-item qrow'])
    assert.ok(list.includes(x), x);
  assert.match(builder, /const QUIZ_SUBJECT_ICON = \{ shorashim: 'shorashim'/);
  for (const name of ['shorashim', 'posuk-practice-scroll', 'chavrusa', 'weekly-quiz']) assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', 'teacher-icons-bold', name + '.webp')), name);
});

test('the header keeps Home, Quiz control and the Reports menu (Results, Student Progress), and the new stylesheet is linked last', () => {
  const simple = read('weekly-quiz/teacher-simple.js');
  assert.match(simple, /Reports \\u25BE/);
  assert.match(simple, /append\(\$\('tabResults'\), \$\('tabProgress'\)\)/);
  assert.match(simple, /more\.classList\.toggle\('active', name === 'results' \|\| name === 'progress'\)/);
  const iLive = html.indexOf('teacher-live-dashboard.css'), iNew = html.indexOf('teacher-redesign.css?v=');
  assert.ok(iLive > 0 && iNew > iLive, 'teacher-redesign.css loads after the other stylesheets');
  new vm.Script(control); new vm.Script(builder); new vm.Script(simple);
});

test('Home fits the window at laptop size: only the quiz list scrolls inside its box', () => {
  assert.match(css, /@media\(min-width:1101px\) and \(min-height:620px\)\{[\s\S]*#stepLibrary \.home-grid\{height:calc\(100vh - var\(--qc-top/);
  assert.match(css, /#stepLibrary \.home-quizzes #quizList\{[^}]*overflow:auto/);
  assert.match(read('weekly-quiz/teacher-simple.js'), /--qc-top/);
});

test('Firebase is started only once (site-settings.js can start it first; a second start stopped the whole page on staging)', () => {
  assert.match(html, /if\(!firebase\.apps\.length\)firebase\.initializeApp\(window\.B3_FIREBASE_CONFIG\|\|firebaseConfig\);const db=firebase\.database\(\);/);
  assert.ok(!/\nfirebase\.initializeApp\(firebaseConfig\)/.test(html));
});

test('"mark changed since sending" is never clipped inside the name cell (it must stay clickable; staging caught it covered)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'weekly-quiz', 'teacher-redesign.css'), 'utf8');
  assert.match(css, /td\.stname:has\(\.nigri-changed\)\{white-space:normal;overflow:visible/);
  assert.match(css, /td\.stname \.chip\.nigri-changed\{display:inline-block;white-space:normal/);
});

test('Give: a teacher with many classes still fits one screen (the class buttons scroll in their own box)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'weekly-quiz', 'teacher-redesign.css'), 'utf8');
  assert.match(css, /\.who-row \.class-picker\{max-height:118px;overflow-y:auto/);
});
