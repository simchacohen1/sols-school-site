// Quiz Center fixes of 18 Dec 2026 (B3 ET / WT):
//   1. "Send marks to Nigri" works for every quiz (ended and older too), never makes a duplicate mark, and shows when it was last sent.
//   2. The teacher sees plainly when Score & review is hidden from the boys, with one tap to show it.
//   3. On the boy's screen "answered" (blue, arrow / dot) never looks like "right" (green tick).
// The Nigri part runs the real nigri-quiz-marks.js with fake page parts; nothing here talks to Nigri.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const root = __dirname + '/..';
const read = f => fs.readFileSync(root + '/' + f, 'utf8');
const M = require('../weekly-quiz/live-marks.js');

const Q3 = { title: 'Parsha Vayeshev', skillType: 'comprehension', questions: [{}, {}, {}] };
const right = { correct: true, points: 1 }, wrong = { correct: false, points: 0 };
const BOYS = [{ id: 'ari_greenberg', name: 'Ari Greenberg' }, { id: 'zev_rosenfeld', name: 'Zev Rosenfeld' }, { id: 'leib_wolf', name: 'Leib Wolf' }];

// An ended quiz R1 open in Results (nothing is out). Ari and Zev took it; Leib did not.
function world(over = {}) {
  const launches = Object.assign({ R1: { classId: 'wt', quizSnapshot: Q3, createdAt: Date.UTC(2026, 11, 14, 15), started: false, endedAt: 1 } }, over.launches || {});
  const responses = Object.assign({ R1: { ari_greenberg: { 0: right, 1: right, 2: wrong }, zev_rosenfeld: { 0: right, 1: wrong, 2: wrong } } }, over.responses || {});
  const comps = Object.assign({ R1: { ari_greenberg: { completedAt: 1 }, zev_rosenfeld: { completedAt: 1 } } }, over.completions || {});
  const els = {}, byId = id => (els[id] = els[id] || { id, textContent: '', title: '', hidden: false, disabled: false, className: '' });
  const alerts = [], confirms = [], sent = [];
  let tid = 100;
  const setPath = (obj, path, v) => { const k = path.split('/'); let o = obj; k.slice(0, -1).forEach(x => { o = o[x] = o[x] || {}; }); o[k[k.length - 1]] = v; };
  const db = { ref: p => ({
    child: () => ({ transaction: async fn => ({ committed: fn(null) !== undefined }), remove: async () => {} }),
    update: async u => { const id = p.split('/').pop(); Object.entries(u).forEach(([k, v]) => setPath(launches[id], k, typeof v === 'object' && v ? JSON.parse(JSON.stringify(v)) : v)); },
  }) };
  const sandbox = {
    window: {
      WEEKLY_NIGRI_ROSTER: null, B3NigriGate: { ready: Promise.resolve({ allowed: true }) },
      B3QuizNigri: { nigriName: id => ({ ari_greenberg: 'Greenberg Ari', zev_rosenfeld: 'Rosenfeld Zev', leib_wolf: 'Wolf Yisroel Arye Leib' })[id] || '', onList: () => true },
      NigriConnect: { ensureConnected: async () => '', sendMarks: async body => { sent.push(JSON.parse(JSON.stringify(body))); tid += 1; return { response: { ok: true, json: async () => ({ status: 'success', test_id: String(tid), results: [] }) } }; } },
      NigriAuth: { request: async () => ({ response: null }) },
    },
    document: { addEventListener() {}, removeEventListener() {}, createElement: () => ({ style: {}, append() {}, appendChild() {}, setAttribute() {}, addEventListener() {}, focus() {}, remove() {} }), body: { appendChild() {} } },
    location: { hostname: 'sols.tools' }, activeLaunchId: '', liveLaunch: null, liveResponses: {}, liveQuestions: () => [],
    allLaunches: launches, allResponses: responses, completions: comps, resultsLaunchId: 'R1',
    WQMarks: M, rosterRowsForLaunch: () => BOYS, classLabel: id => id, QROOT: 'b3Quiz', TS: () => Date.UTC(2026, 11, 18, 19, 41),
    byId, db, alert: m => alerts.push(m), confirm: m => { confirms.push(m); return true; }, setInterval: () => {},
    console, Date, Number, String, Object, Promise, Array, Set, RegExp, JSON,
  };
  require('./helpers/nigri-subject-box.cjs')(sandbox.document);
  vm.createContext(sandbox); vm.runInContext(read('weekly-quiz/nigri-quiz-marks.js'), sandbox);
  const send = () => sandbox.window.sendQuizMarksToNigri('R1', 'resultsNigriStatus');
  return { sandbox, launches, responses, comps, els, byId, alerts, confirms, sent, send };
}
const flush = () => new Promise(r => setImmediate(r));

test('an ENDED quiz (nothing out) can be sent from Results: only boys who took it, each his own mark, on the quiz\'s own date', async () => {
  const w = world();
  await w.send();
  assert.equal(w.sent.length, 1);
  const body = w.sent[0];
  assert.equal(body.class_section, 'B3 WT'); assert.equal(body.test_name, 'Parsha Vayeshev'); assert.equal(body.date, '2026-12-14');
  assert.deepEqual(body.students.map(s => [s.name, s.mark]), [['Greenberg Ari', 67], ['Rosenfeld Zev', 33]]);
  assert.ok(!JSON.stringify(body).includes('Wolf'), 'a boy who did not take the quiz gets no mark');
  assert.match(w.confirms.at(-1), /Did not take the quiz, no mark: Leib Wolf/);
  assert.equal(w.launches.R1.nigriMarks.ari_greenberg.mark, 67);
  assert.equal(w.launches.R1.nigriMarksEntry.testId, '101');
  assert.match(w.byId('resultsNigriStatus').textContent, /Sent 2 marks to Nigri \(mark #101\)/);
});

test('sending again never makes a duplicate: nothing is sent, the teacher is told when it was last sent', async () => {
  const w = world();
  await w.send(); await w.send();
  assert.equal(w.sent.length, 1, 'the second press sent nothing');
  assert.match(w.alerts.at(-1), /already in Nigri, so nothing new was sent \(no second mark\)/);
  assert.match(w.alerts.at(-1), /Last sent to Nigri: .*Dec 18.* \(mark #101\) · 2 boys/);
  assert.match(w.sandbox.window.nigriLastSentText('R1'), /^Last sent to Nigri: .*Dec 18/);
  w.sandbox.window.refreshNigriMarksButton(); await flush();
  assert.match(w.byId('resultsNigriInfo').textContent, /Last sent to Nigri: .*\(mark #101\)/);
  assert.equal(w.byId('resultsNigriInfo').hidden, false);
});

test('a boy who takes a make-up later is sent once, in the one follow-up mark; boys already in Nigri are not sent again', async () => {
  const w = world();
  await w.send();
  w.launches.M1 = { classId: 'wt', quizSnapshot: Q3, makeupOf: 'R1', targetStudents: { leib_wolf: true }, createdAt: Date.UTC(2026, 11, 16), started: true };
  w.responses.M1 = { leib_wolf: { 0: right, 1: right, 2: right } }; w.comps.M1 = { leib_wolf: { completedAt: 2 } };
  await w.send();
  assert.equal(w.sent.length, 2);
  assert.equal(w.sent[1].test_name, 'Parsha Vayeshev (late boys)');
  assert.deepEqual(w.sent[1].students.map(s => [s.name, s.mark]), [['Wolf Yisroel Arye Leib', 100]]);
  await w.send();
  assert.equal(w.sent.length, 2, 'and never a third mark');
});

test('a mark that changed after sending is shown with was → now, never re-sent as a new mark', async () => {
  const w = world();
  await w.send();
  w.responses.R1.zev_rosenfeld[1] = Object.assign({}, right, { adjusted: true });   // teacher adjusted an answer
  w.sandbox.window.refreshNigriMarksButton(); await flush();
  assert.equal(w.byId('resultsNigriChanges').hidden, false);
  assert.match(w.byId('resultsNigriChanges').textContent, /1 mark changed since sending .*Zev Rosenfeld 33% → 67%/);
  assert.equal(w.byId('resultsNigriChangesAck').hidden, false);
  await w.send();
  assert.equal(w.sent.length, 1);
  assert.match(w.alerts.at(-1), /fix in Nigri by hand\): Zev Rosenfeld 33% → 67%/);
});

test('a quiz sent the older way (Results screen) counts as already in Nigri: no second mark', async () => {
  const w = world({ launches: { R1: { classId: 'wt', quizSnapshot: Q3, createdAt: 1, endedAt: 1, nigriSync: { at: Date.UTC(2026, 11, 15, 14), testId: '55' } } } });
  await w.send();
  assert.equal(w.sent.length, 0);
  assert.match(w.alerts.at(-1), /already in Nigri.*\(mark #55\)/s);
  const src = read('weekly-quiz/nigri-sync.js');
  assert.match(src, /if \(l\.nigriSync \|\| l\.nigriMarksEntry \|\| l\.nigriFollowUp\)/, 'the older screen refuses a quiz already in Nigri');
  assert.match(src, /mark: s\.missing \? null : s\.mark/, 'the older screen gives a boy who did not take it no mark');
});

test('still blocked while a typed answer is unmarked, for an ended quiz too', async () => {
  const w = world({ responses: { R1: { ari_greenberg: { 0: right, 1: { pending: true, points: 0 }, 2: wrong } } } });
  w.sandbox.window.refreshNigriMarksButton(); await flush();
  assert.equal(w.byId('resultsNigriBtn').disabled, true);
  await w.send();
  assert.equal(w.sent.length, 0);
  assert.match(w.alerts.at(-1), /Nothing was sent\. 1 typed answer left to mark/);
});

test('the Send button is on the quiz pages: live bar + More, Results top + More + bottom row; the Home list sends from Results', () => {
  const t = read('weekly-quiz/teacher.html'), b = read('weekly-quiz/teacher-builder.js');
  for (const id of ['nigriMarksBtn', 'nigriMarksMoreBtn', 'resultsNigriTopBtn', 'resultsNigriMoreBtn', 'resultsNigriBtn', 'resultsNigriInfo', 'nigriLastSent'])
    assert.match(t, new RegExp('id="' + id + '"'), id);
  assert.match(t, /sendQuizMarksToNigri\(resultsLaunchId,'resultsNigriStatus'\)/);
  assert.match(b, /window\.sendQuizMarksToNigri\(id, 'resultsNigriStatus'\)/);
  assert.doesNotMatch(b, /Sending again creates another mark/);
});

test('Score & review hidden: amber button that says so with one tap to show; a banner on Results with "Show scores to boys"', () => {
  const c = read('weekly-quiz/teacher-control.js'), t = read('weekly-quiz/teacher.html'), css = read('weekly-quiz/teacher-redesign.css');
  assert.match(c, /Scores hidden \\u00B7 Show to boys/);
  assert.match(c, /classList\.toggle\('score-hidden'/);
  assert.match(c, /aria-label', shown \? 'Score & review: shown/);
  assert.match(css, /#scoreReleaseBtn\.score-hidden\{/);
  assert.match(t, /id="scoreHiddenBanner"/);
  assert.match(t, /function renderScoreHiddenBanner\(l\)/);
  assert.match(t, /Scores are hidden from the boys\./);
  assert.match(t, /onclick="toggleResultsScoreRelease\(true\)">Show scores to boys</);
  assert.match(t, /renderScoreHiddenBanner\(l\);/);
  // Counts the boys of the results table who finished (staging 18 Dec: an id-only hidden-account check counted 0).
  assert.match(t, /done=launchStudentRows\(l\)\.filter\(st=>comp\[st\.id\]\)\.length/);
});

test('boy\'s screen: answered is blue with an arrow / dot, right is green with a tick, and a key says which is which', () => {
  const s = read('weekly-quiz/index.html');
  assert.match(s, /\.nav button\.answered\{background:var\(--light\)/);
  assert.doesNotMatch(s, /\.nav button\.answered\{background:var\(--good-bg\)/);
  assert.match(s, /\.nav button\.right::after\{content:'\\2713'/);
  assert.match(s, /\.nav button\.answered::after\{content:'\\2022'/);
  assert.match(s, /\.status\.sent\{/);
  assert.doesNotMatch(s, /'✓ Sent/, 'no green tick for a saved answer');
  assert.match(s, /'➤ Sent — answer saved'/);
  assert.match(s, /answered \(not marked yet\)/);
  // The key is on its own line: "#progressText" stays exactly "x of y answered" (other tests and pages read it).
  assert.match(s, /<div id="navKey" class="nav-key" hidden><\/div>/);
  assert.match(s, /if\(el\)el\.textContent=answeredCount\+' of '\+total\+' answered';/);
  assert.match(s, /kind==='pending'\?'sent'/);
});
