// B3 "Send marks to Nigri": the suggested Nigri subject is always shown before the first send and can be changed; the last question shows
// the subject and the date; a follow-up mark keeps the first mark's subject. Real nigri-quiz-marks.js, fake page parts; nothing talks to Nigri.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');
const M = require('../weekly-quiz/live-marks.js');
const T = require('../weekly-quiz/nigri-topic-memory.js');
const right = { correct: true, points: 1 };
const DAY = new Date(2026, 11, 14, 10).getTime();   // Mon, Dec 14, 2026

function world({ classId = 'et', skill = 'translation', pick = '', root = {}, ok = true, confirms = () => true, whileOpen = null, roster = null, label = id => id } = {}) {
  const L = { R1: Object.assign({ classId, quizSnapshot: { title: 'Fictional quiz', skillType: skill, questions: [{}, {}] }, createdAt: DAY, endedAt: 1, started: false }, root) };
  const responses = { R1: { boy_a: { 0: right, 1: right } } }, completions = { R1: { boy_a: {} } }, boys = [{ id: 'boy_a', name: 'Test Boy A' }, { id: 'boy_b', name: 'Test Boy B' }];
  const els = {}, byId = id => (els[id] = els[id] || { id }), alerts = [], asked = [], sent = [];
  const document = { addEventListener() {}, removeEventListener() {}, createElement: () => ({ style: {} }), body: { appendChild() {} } };
  const w = { L, responses, completions, alerts, asked, sent, byId };
  const boxes = require('./helpers/nigri-subject-box.cjs')(document, n => { if (whileOpen) whileOpen(w); return typeof pick === 'function' ? pick(n) : pick; });
  const sandbox = {
    window: { WEEKLY_NIGRI_ROSTER: roster, B3NigriGate: { ready: new Promise(() => {}) }, B3QuizNigri: { nigriName: () => '', onList: () => true }, NigriAuth: {},
      NigriConnect: { ensureConnected: async () => '', sendMarks: async b => { sent.push(JSON.parse(JSON.stringify(b))); return { response: { ok, status: ok ? 200 : 500, json: async () => (ok ? { status: 'success', test_id: '7' + sent.length, results: [] } : { status: 'error', detail: 'made up' }) } }; } } },
    document, location: { hostname: 'sols.tools' }, activeLaunchId: '', liveLaunch: null, liveResponses: {}, liveQuestions: () => [], allLaunches: L, allResponses: responses, completions, resultsLaunchId: 'R1',
    WQMarks: M, rosterRowsForLaunch: () => boys, classLabel: label, QROOT: 'b3Quiz', TS: () => Date.now(), byId,
    db: { ref: () => ({ child: () => ({ transaction: async fn => ({ committed: fn(null) !== undefined }), remove: async () => {} }), update: async u => { Object.entries(u).forEach(([k, v]) => { const p = k.split('/'); let o = L.R1; p.slice(0, -1).forEach(x => { o = o[x] = o[x] || {}; }); o[p.at(-1)] = v; }); } }) },
    alert: m => alerts.push(m), confirm: m => { asked.push(m); return confirms(asked.length); }, setInterval: () => {}, console, Date, Number, String, Object, Promise, Array, Set, RegExp, JSON,
  };
  vm.createContext(sandbox); vm.runInContext(read('weekly-quiz/nigri-quiz-marks.js'), sandbox);
  return Object.assign(w, { boxes, send: () => sandbox.window.sendQuizMarksToNigri('R1', 'resultsNigriStatus'), status: () => byId('resultsNigriStatus').textContent });
}

test('the suggested subject is shown already chosen, for every quiz subject, in B3 ET and B3 WT; pressing on sends exactly it', async () => {
  for (const [classId, section] of [['et', 'B3 ET'], ['wt', 'B3 WT']])
    for (const [skill, want] of [['translation', 'Chumash Translation'], ['shorashim', 'Shoroshim'], ['comprehension', 'Chumash Comprehension'], ['mixed', 'Chumash'], ['integrated', 'Chumash']]) {
      const w = world({ classId, skill }); await w.send();
      assert.equal(w.boxes.length, 1); assert.equal(w.boxes[0].suggested, want); assert.deepEqual(w.boxes[0].options, T.TOPICS);
      assert.match(w.boxes[0].text, new RegExp('“Fictional quiz” \\(' + section + ', Mon, Dec 14, 2026\\)'));
      assert.deepEqual([w.sent.length, w.sent[0].topic, w.sent[0].class_section, w.sent[0].date], [1, want, section, '2026-12-14']);
      assert.ok(!('topic_id' in w.sent[0]), 'B3 sends the same fields as before');
    }
});

test('another subject can be chosen: Nigri gets it, the quiz remembers it, and the quiz\'s own subject is not touched', async () => {
  const w = world({ pick: 'Parsha' }); await w.send();
  assert.equal(w.sent[0].topic, 'Parsha'); assert.equal(w.L.R1.nigriTopic, 'Parsha');
  assert.equal(w.L.R1.quizSnapshot.skillType, 'translation');
  assert.match(w.asked[0], /Nigri subject: Parsha\nDate in Nigri: Mon, Dec 14, 2026 \(the day the quiz was given\)/);
});

test('Cancel in the box, or in the last question, sends and records nothing; the next try asks again', async () => {
  const a = world({ pick: null }); await a.send();
  assert.equal(a.sent.length, 0); assert.equal(a.asked.length, 0); assert.match(a.status(), /No Nigri subject chosen\. Nothing was sent/);
  const b = world({ pick: 'Parsha', confirms: n => n > 1 }); await b.send();
  assert.equal(b.sent.length, 0); assert.equal(b.L.R1.nigriTopic, undefined);
  await b.send(); assert.equal(b.boxes.length, 2); assert.equal(b.boxes[1].suggested, 'Chumash Translation'); assert.equal(b.sent.length, 1);
});

test('a send Nigri did not save keeps no subject, so he can choose again', async () => {
  const w = world({ pick: 'Parsha', ok: false }); await w.send();
  assert.equal(w.L.R1.nigriTopic, undefined); assert.equal(w.L.R1.nigriMarksEntry, undefined);
  await w.send(); assert.equal(w.boxes.length, 2);
});

test('"Any subject": nothing is suggested, he must choose', async () => {
  const w = world({ skill: 'general', pick: 'Chumash' }); await w.send();
  assert.equal(w.boxes[0].suggested, ''); assert.match(w.boxes[0].text, /Any subject/); assert.equal(w.sent[0].topic, 'Chumash');
});

const late = w => { w.responses.R1.boy_b = { 0: right }; w.completions.R1.boy_b = {}; };
test('late boys: the follow-up keeps the first mark\'s subject without asking, and says why and which date', async () => {
  const w = world({ pick: 'Parsha' }); await w.send(); late(w); await w.send();
  assert.equal(w.boxes.length, 1, 'not asked again'); assert.equal(w.sent[1].topic, 'Parsha'); assert.equal(w.sent[1].test_name, 'Fictional quiz (late boys)');
  assert.deepEqual(w.sent[1].students.map(s => s.name), ['Test Boy B']);
  assert.match(w.asked.at(-1), /Nigri subject: Parsha \(the same as the first mark, so this quiz stays under one subject; a mark already in Nigri is never changed from here\)/);
  assert.match(w.asked.at(-1), /\(today; the quiz was given Mon, Dec 14, 2026\)/);
  assert.equal(w.L.R1.nigriMarks.boy_a.testId, '71', 'the first record is untouched');
});

test('quizzes sent before this change: the follow-up keeps the subject the first mark really went under; the older screen\'s quizzes still never get a second mark', async () => {
  const marks = () => ({ boy_a: { mark: 100, at: 1, testId: '5' } }), entry = { testId: '5', name: 'Fictional quiz', at: 1 };
  const a = world({ root: { nigriMarks: marks(), nigriMarksEntry: entry } }); late(a); await a.send();
  assert.equal(a.boxes.length, 0); assert.equal(a.sent[0].topic, 'Chumash Translation');
  const b = world({ skill: 'general', root: { nigriMarks: marks(), nigriMarksEntry: entry, nigriTopic: 'Chumash-HW' } }); late(b); await b.send();
  assert.equal(b.boxes.length, 0); assert.equal(b.sent[0].topic, 'Chumash-HW');
  const c = world({ root: { nigriMarks: marks(), nigriSync: { at: 1, testId: '5', topic: 'Parsha' } } }); late(c); await c.send();
  assert.equal(c.sent.length, 0);
});

test('sent from another screen while the box was open: no second mark for that boy', async () => {
  const w = world({ pick: 'Parsha', whileOpen: x => { x.L.R1.nigriTopic = 'Chumash'; x.L.R1.nigriMarksEntry = { testId: '5', name: 'Fictional quiz', at: 1 }; x.L.R1.nigriMarks = { boy_a: { mark: 100, at: 1, testId: '5' } }; } });
  await w.send(); assert.equal(w.sent.length, 0); assert.match(w.alerts.at(-1), /already in Nigri/);
});

test('an answer that needs marking arrives while the box is open: still nothing is sent', async () => {
  const w = world({ whileOpen: x => { x.responses.R1.boy_a[1] = { pending: true, points: 0 }; } });
  await w.send(); assert.equal(w.sent.length, 0); assert.match(w.alerts.at(-1), /1 typed answer left to mark/);
});

test('other classes: no B3 box; their last question shows the subject and date too', async () => {
  const w = world({ classId: 'b5_et_morning', roster: { rosters: { b5_et_morning: ['boy_a', 'boy_b'] }, names: { boy_a: 'A Test', boy_b: 'B Test' }, classSections: { b5_et_morning: 'B5 ET' } } });
  await w.send(); assert.equal(w.boxes.length, 0); assert.equal(w.sent[0].class_section, 'B5 ET');
  assert.match(w.asked[0], /Nigri subject: Chumash Translation\nDate in Nigri: Mon, Dec 14, 2026/);
});
