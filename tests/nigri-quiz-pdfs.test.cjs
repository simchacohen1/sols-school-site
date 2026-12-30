// 18 Dec 2026: "Send marks to Nigri" (now the one way to send) must attach each boy's PDF report, every time, and marks
// already sent without PDFs (like #13717) get a safe "Add missing PDFs" that checks first and never makes a mark.
// Runs the real nigri-quiz-marks.js with fake page parts and a fake Nigri; nothing here talks to Nigri.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const root = __dirname + '/..';
const read = f => fs.readFileSync(root + '/' + f, 'utf8');
const M = require('../weekly-quiz/live-marks.js');

const Q3 = { title: 'Shoroshim Week 12', skillType: 'shorashim', questions: [{ q: 'a', choices: ['x', 'y'] }, { q: 'b', choices: ['x', 'y'] }, { q: 'c', choices: ['x', 'y'] }] };
const right = { correct: true, points: 1 }, wrong = { correct: false, points: 0 };
const BOYS = [{ id: 'yossi', name: 'Yossi Gourarie' }, { id: 'moshe', name: 'Moshe Lapine' }, { id: 'kehos', name: 'Kehos Notik' }];
const NIGRI = { yossi: 'Gourarie Yossi', moshe: 'Lapine Moshe', kehos: 'Notik Kehos' };

function world({ launchesOver, pdfOk = true, attach } = {}) {
  const launches = launchesOver || { R1: { classId: 'et', quizSnapshot: Q3, createdAt: Date.UTC(2026, 11, 18, 15), started: false, endedAt: 1 } };
  const responses = { R1: { yossi: { 0: right, 1: right, 2: wrong }, moshe: { 0: right, 1: wrong, 2: wrong } } };
  const comps = { R1: { yossi: { completedAt: 1 }, moshe: { completedAt: 1 } } };
  const els = {}, byId = id => (els[id] = els[id] || { id, textContent: '', title: '', hidden: false, disabled: false, className: '' });
  const confirms = [], posts = [], built = [];
  let confirmAnswers = [];
  const setPath = (obj, path, v) => { const k = path.split('/'); let o = obj; k.slice(0, -1).forEach(x => { o = o[x] = o[x] || {}; }); o[k[k.length - 1]] = v; };
  const db = { ref: p => ({
    child: () => ({ transaction: async fn => ({ committed: fn(null) !== undefined }), remove: async () => {} }),
    update: async u => { const id = p.split('/').pop(); Object.entries(u).forEach(([k, v]) => setPath(launches[id], k, typeof v === 'object' && v ? JSON.parse(JSON.stringify(v)) : v)); },
  }) };
  const reply = data => ({ response: { ok: true, json: async () => data } });
  const sandbox = {
    window: {
      WEEKLY_NIGRI_ROSTER: null, B3NigriGate: { ready: Promise.resolve({ allowed: true }) },
      B3QuizNigri: { nigriName: id => NIGRI[id] || '', onList: () => true },
      jspdf: {},
      B3QuizReportPDF: { buildStudentReportPDF: (meta, qs, resp) => { built.push({ meta, qs: qs.length, resp }); if (!pdfOk) throw new Error('no font'); return 'JVBERi0xLjQgZmFrZQ=='; } },
      NigriConnect: {
        ensureConnected: async () => '',
        sendMarks: async body => { posts.push({ path: '/sync-marks', body: JSON.parse(JSON.stringify(body)) }); return reply({ status: 'success', test_id: '13717', results: [] }); },
        postToService: async (path, body) => { posts.push({ path, body: JSON.parse(JSON.stringify(body)) }); return reply(attach ? attach(body) : { status: 'success', attached: body.students.map(s => s.name), skipped: [] }); },
      },
      NigriAuth: { request: async () => ({ response: null }) },
    },
    document: { addEventListener() {}, removeEventListener() {}, createElement: () => ({ style: {}, append() {}, appendChild() {}, setAttribute() {}, addEventListener() {}, focus() {}, remove() {} }), body: { appendChild() {} }, querySelectorAll: () => [] },
    location: { hostname: 'sols.tools', href: 'https://sols.tools/weekly-quiz/teacher.html' }, activeLaunchId: '', liveLaunch: null, liveResponses: {}, liveQuestions: () => [],
    allLaunches: launches, allResponses: responses, completions: comps, resultsLaunchId: 'R1',
    WQMarks: M, rosterRowsForLaunch: () => BOYS, classLabel: id => id, QROOT: 'b3Quiz', TS: () => Date.UTC(2026, 11, 18, 20, 11),
    byId, db, alert: () => {}, confirm: m => { confirms.push(m); return confirmAnswers.length ? confirmAnswers.shift() : true; }, setInterval: () => {},
    console, Date, Number, String, Object, Promise, Array, Set, RegExp, JSON, URL,
  };
  require('./helpers/nigri-subject-box.cjs')(sandbox.document);
  vm.createContext(sandbox); vm.runInContext(read('weekly-quiz/nigri-quiz-marks.js'), sandbox);
  return { sandbox, launches, els, byId, confirms, posts, built, answer: a => { confirmAnswers = a; },
    send: () => sandbox.window.sendQuizMarksToNigri('R1', 'resultsNigriStatus'), fix: () => sandbox.window.addMissingNigriPdfs('R1', 'resultsNigriStatus') };
}

test('every boy sent gets his own PDF report, and the record says so', async () => {
  const w = world();
  await w.send();
  const s = w.posts.filter(p => p.path === '/sync-marks');
  assert.equal(s.length, 1);
  for (const st of s[0].body.students) {
    assert.equal(st.report_base64, 'JVBERi0xLjQgZmFrZQ==');
    assert.equal(st.report_filename, st.name + ' - Shoroshim Week 12.pdf');
  }
  assert.deepEqual(w.built.map(b => [b.meta.studentName, b.meta.scoreText, b.meta.className]), [['Gourarie Yossi', 'Score: 67%', 'B3 ET'], ['Lapine Moshe', 'Score: 33%', 'B3 ET']]);
  assert.equal(w.built[0].qs, 3, 'the report has the quiz questions');
  assert.equal(w.launches.R1.nigriMarks.yossi.pdf, true);
  assert.match(w.byId('resultsNigriStatus').textContent, /PDF report is attached/);
});

test('if a PDF cannot be made the mark still goes, he is told, and the boy is offered "Add missing PDFs" later', async () => {
  const w = world({ pdfOk: false });
  await w.send();
  assert.equal(w.posts[0].body.students[0].report_base64, undefined);
  assert.match(w.byId('resultsNigriStatus').textContent, /No PDF report could be made for: Yossi Gourarie, Moshe Lapine/);
  assert.equal(w.launches.R1.nigriMarks.yossi.pdf, false);
});

// Mark #13717 as it was really saved on 18 Dec: records with a mark number but no pdf field.
const SENT_NO_PDF = () => ({ R1: { classId: 'et', quizSnapshot: Q3, createdAt: Date.UTC(2026, 11, 18, 15), started: false, endedAt: 1,
  nigriMarksEntry: { testId: '13717', name: 'Shoroshim Week 12', at: 1 },
  nigriMarks: { yossi: { mark: 67, at: 1, testId: '13717', section: 'B3 ET' }, moshe: { mark: 33, at: 1, testId: '13717', section: 'B3 ET' } } } });

test('a mark sent without PDFs shows "Add missing PDFs to Nigri mark #13717 (2)"', async () => {
  const w = world({ launchesOver: SENT_NO_PDF() });
  await new Promise(r => setImmediate(r)); w.sandbox.window.refreshNigriMarksButton();
  const b = w.byId('resultsNigriPdfFix');
  assert.equal(b.hidden, false);
  assert.equal(b.textContent, 'Add missing PDFs to Nigri mark #13717 (2)');
  assert.equal(w.sandbox.window.__nigriMissingPdfs('R1')[0].title, 'Shoroshim Week 12');
});

test('Add missing PDFs: checks first (dry run), then saves to the SAME mark; never /sync-marks; records pdf ✓', async () => {
  const w = world({ launchesOver: SENT_NO_PDF() });
  await w.fix();
  assert.deepEqual(w.posts.map(p => [p.path, p.body.dry_run]), [['/attach-reports', true], ['/attach-reports', false]]);
  const b = w.posts[1].body;
  assert.equal(b.test_id, '13717'); assert.equal(b.class_section, 'B3 ET'); assert.equal(b.test_name, 'Shoroshim Week 12');
  assert.deepEqual(b.students.map(s => s.name), ['Gourarie Yossi', 'Lapine Moshe']);
  for (const s of b.students) { assert.ok(s.report_base64); assert.ok(!('mark' in s) && !('attendance' in s) && !('comment' in s), 'never a mark'); }
  assert.deepEqual(w.built.map(x => x.meta.scoreText), ['Score: 67%', 'Score: 33%'], 'the PDF shows the mark that is in Nigri');
  assert.equal(w.launches.R1.nigriMarks.yossi.pdf, true); assert.equal(w.launches.R1.nigriMarks.yossi.mark, 67);
  assert.match(w.byId('resultsNigriStatus').textContent, /Added 2 PDF reports to Nigri mark #13717/);
  w.sandbox.window.refreshNigriMarksButton();
  assert.equal(w.byId('resultsNigriPdfFix').hidden, true, 'the button goes away');
});

test('Add missing PDFs: Cancel after the check saves nothing', async () => {
  const w = world({ launchesOver: SENT_NO_PDF() });
  w.answer([true, false]);
  await w.fix();
  assert.deepEqual(w.posts.map(p => p.body.dry_run), [true]);
  assert.match(w.byId('resultsNigriStatus').textContent, /Cancelled\. Nothing was changed/);
  assert.equal(w.launches.R1.nigriMarks.yossi.pdf, undefined);
});

test('Add missing PDFs: a refused check (wrong mark) stops before any save', async () => {
  const w = world({ launchesOver: SENT_NO_PDF(), attach: () => ({ status: 'error', detail: 'Mark #13717 in Nigri is called "X", not "Shoroshim Week 12". Nothing was changed.' }) });
  await w.fix();
  assert.equal(w.posts.length, 1);
  assert.match(w.byId('resultsNigriStatus').textContent, /Nothing was changed in Nigri: Mark #13717/);
});

test('one send button only: the older "Send with PDF reports" button is gone', () => {
  const html = read('weekly-quiz/teacher.html');
  assert.ok(!html.includes('resultsNigriPdfBtn'));
  assert.ok(!html.includes('Send with PDF reports'));
  assert.match(html, /id="resultsNigriPdfFix"/);
  assert.ok(!html.includes('nigriMarksPdfFix'), 'the live bar stays one row at 1366x768');
});
