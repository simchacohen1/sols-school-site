// B5 ET Morning and B5 ET Afternoon: one Nigri class ("B5 ET"), the lists in record_pesukim/weekly-nigri-roster.js, used by both the
// Weekly marks page and the Weekly Quiz "Send marks to Nigri" button. Nothing here talks to Nigri.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const root = __dirname + '/..';
const rosterSrc = fs.readFileSync(root + '/record_pesukim/weekly-nigri-roster.js', 'utf8');
const quizSrc = fs.readFileSync(root + '/weekly-quiz/nigri-quiz-marks.js', 'utf8');
function loadRoster() { const w = {}; vm.runInNewContext(rosterSrc, { window: w }); return w.WEEKLY_NIGRI_ROSTER; }

test('B5 ET Afternoon is on the roster: same Nigri class "B5 ET" as the morning, same 16 boys, "Last First", shown with its own title', () => {
  const R = loadRoster();
  const m = R.rosters.b5_et_morning, a = R.rosters.b5_et_afternoon;
  assert.equal(a.length, 16); assert.equal(new Set(a).size, 16);
  assert.deepEqual([...a].sort(), [...m].sort());
  assert.equal(R.classSections.b5_et_morning, 'B5 ET'); assert.equal(R.classSections.b5_et_afternoon, 'B5 ET');
  assert.equal(R.classTitles.b5_et_morning, 'B5 ET Morning'); assert.equal(R.classTitles.b5_et_afternoon, 'B5 ET Afternoon');
  assert.notEqual(R.classTitles.b5_et_morning, R.classTitles.b5_et_afternoon);
  for (const sid of a) assert.match(R.names[sid], /^\S+( \S+)+$/, sid);
  // B3 untouched.
  assert.equal(R.classSections.et, 'B3 ET'); assert.equal(R.classSections.wt, 'B3 WT');
  assert.equal(R.rosters.et.length, 12); assert.equal(R.rosters.wt.length, 6);
});

test('the Weekly marks page shows the class title but still sends the Nigri class name', () => {
  const page = fs.readFileSync(root + '/record_pesukim/weekly-nigri.js', 'utf8');
  assert.match(page, /const classLabel = k => \(ROSTER \? ROSTER\.classSections\[k\] : 'Staging test class'\)/);
  assert.match(page, /const classTitle = k => \(ROSTER && ROSTER\.classTitles && ROSTER\.classTitles\[k\]\) \|\| classLabel\(k\)/);
  assert.match(page, /esc\(classTitle\(k\)\) \+ '<\/option>'/);               // the class choice list
  assert.match(page, /C\.defaultFields\(k, range, classLabel\(cls\)\)/);       // the Nigri class_section default stays "B5 ET"
});

// ---- the Weekly Quiz button, run with the real file and fake page parts ----
function runQuiz({ classId, boys, roster = loadRoster(), skill = 'mixed', host = 'sols.tools', label = id => id, dialogAnswer = true, liveExtra = {}, b3 = null }) {
  const alerts = [], sent = [], status = { textContent: '', className: '' }, dialogs = [], updates = [];
  // A tiny fake page so the split dialog can open: it records what the teacher is shown and presses Send (or Cancel).
  const el = () => ({ style: {}, children: [], setAttribute() {}, addEventListener() {}, focus() {}, remove() {}, append(...a) { this.children.push(...a); this.lastChild = a[a.length - 1]; }, appendChild(c) { this.append(c); return c; } });
  const made = [];
  const document = { activeElement: null, addEventListener() {}, removeEventListener() {}, createElement() { const e = el(); made.push(e); return e; },
    body: { appendChild() { const t = made.find(e => e.id === 'fttNigriSplitText'), b = made.find(e => e.id === (dialogAnswer ? 'fttNigriSplitSend' : 'fttNigriSplitCancel')); dialogs.push(t.textContent); b.onclick(); } } };
  const answered = Object.fromEntries(boys.map(b => [b.id, true]));
  const ok = { ok: true, json: async () => ({ status: 'success', test_id: '7', results: [] }) };
  const sandbox = {
    window: {
      WEEKLY_NIGRI_ROSTER: roster, B3NigriGate: { ready: new Promise(() => {}) },
      B3QuizNigri: b3 || { nigriName: id => (id === 'berel_raichik' ? 'Raichik Berel' : '') },
      NigriConnect: { ensureConnected: async () => '', sendMarks: async body => { sent.push(body); return { response: ok }; } },
      NigriAuth: { request: async () => ({ response: null }) },
    },
    document, location: { hostname: host }, activeLaunchId: 'L1', liveLaunch: Object.assign({ classId, quizSnapshot: { title: 'Quiz', skillType: skill } }, liveExtra),
    completions: { L1: Object.fromEntries(boys.map(b => [b.id, true])) }, liveResponses: answered,
    liveQuestions: () => [1, 2], WQMarks: { markOf: () => ({ answered: 2, pct: 50, pending: 0, total: 2 }), pendingCount: require('../weekly-quiz/live-marks.js').pendingCount, pendingText: require('../weekly-quiz/live-marks.js').pendingText },
    rosterRowsForLaunch: () => boys, classLabel: label, QROOT: 'q', TS: () => 0,
    byId: id => (id === 'nigriMarksStatus' ? status : { disabled: false, textContent: '', title: '', hidden: false }),
    db: { ref: () => ({ child: () => ({ transaction: async fn => ({ committed: fn(null) !== undefined }), remove: async () => {} }), update: async u => { updates.push(u); } }) },
    alert: m => alerts.push(m), confirm: () => true, setInterval: () => {}, console, Date, Number, String, Object, Promise, Array, Set, RegExp,
  };
  require('./helpers/nigri-subject-box.cjs')(sandbox.document);
  vm.createContext(sandbox); vm.runInContext(quizSrc, sandbox);
  return sandbox.window.sendQuizMarksToNigri().then(() => ({ alerts, sent, status: status.textContent, dialogs, updates }));
}

test('Quiz, B5 ET Afternoon: sent to Nigri class "B5 ET" under each boy\'s "Last First" name (by id, or by the same words)', async () => {
  const r = await runQuiz({ classId: 'b5_et_afternoon', boys: [
    { id: 'eliyahu_cheruff', name: 'Eliyahu Cheruff' },          // site id equals the roster id
    { id: 'abc123', name: 'Zelig Baumgarten' },                  // site id differs: matched by name
    { id: 'zzz9', name: 'Zev Rosenfeld' },                       // the B5 Zev, not the B3 WT one
  ] });
  assert.equal(r.sent.length, 1);
  assert.equal(r.sent[0].class_section, 'B5 ET');
  assert.equal(r.sent[0].topic, 'Chumash');
  assert.deepEqual([...r.sent[0].students.map(s => s.name)].sort(), ['Baumgarten Zelig', 'Cheruff Eliyahu', 'Rosenfeld Zev']);
});

test('Quiz, B5 ET Morning goes to the same Nigri class', async () => {
  const r = await runQuiz({ classId: 'b5_et_morning', boys: [{ id: 'nissi_waks', name: 'Nissi Waks' }] });
  assert.equal(r.sent[0].class_section, 'B5 ET'); assert.equal(r.sent[0].students[0].name, 'Waks Nissi');
});

test('Quiz: a boy who is not on the B5 Nigri list is not sent and is named; if nobody is listed, nothing is sent', async () => {
  const some = await runQuiz({ classId: 'b5_et_afternoon', boys: [{ id: 'nissi_waks', name: 'Nissi Waks' }, { id: 'new1', name: 'Levi Greenberg' }] });
  assert.deepEqual([...some.sent[0].students.map(s => s.name)], ['Waks Nissi']);
  const none = await runQuiz({ classId: 'b5_et_afternoon', boys: [{ id: 'new1', name: 'Levi Greenberg' }] });
  assert.equal(none.sent.length, 0);
  assert.match(none.status, /Not on the Nigri list for this class: Levi Greenberg/);
  assert.match(none.status, /ask the owner to add them/);
});

test('Quiz: B3 ET and B3 WT behave as before (fixed names, unlisted boys fall back to the roster name)', async () => {
  const r = await runQuiz({ classId: 'et', boys: [{ id: 'berel_raichik', name: 'Berel Raichik' }, { id: 'someone', name: 'Some One' }] });
  assert.equal(r.sent[0].class_section, 'B3 ET');
  assert.deepEqual([...r.sent[0].students.map(s => s.name)], ['Raichik Berel', 'Some One']);
  const w = await runQuiz({ classId: 'wt', boys: [{ id: 'berel_raichik', name: 'Berel Raichik' }] });
  assert.equal(w.sent[0].class_section, 'B3 WT');
});

test('Quiz: B3 ET sends only boys on the morning Nigri list; an afternoon-only boy who answered (Nissan Eber) is never sent', async () => {
  const BEREL = 'student_a01a530c7b964c89acc0395e83104410', NISSAN = 'student_1940a6f742b84938b8d97d7904a51f12';
  const src = fs.readFileSync(root + '/weekly-quiz/nigri-sync.js', 'utf8');
  const et = src.slice(src.indexOf('    et: ['), src.indexOf('\n', src.indexOf('    et: [')));
  const morning = [...et.matchAll(/'([^']+)'/g)].map(m => m[1]);
  assert.ok(morning.includes('berel_raichik') && !morning.includes(NISSAN));
  // Same rule as B3QuizNigri.onList: on the list by id, or by the real account of a boy on the list.
  const accounts = { berel_raichik: BEREL };
  const b3 = { nigriName: id => (id === BEREL ? 'Raichik Berel' : ''), onList: (c, id) => c === 'et' && morning.some(s => s === id || accounts[s] === id) };
  const r = await runQuiz({ classId: 'et', b3, boys: [{ id: BEREL, name: 'Berel Raichik' }, { id: NISSAN, name: 'Nissan Eber' }] });
  assert.deepEqual([...r.sent[0].students.map(s => s.name)], ['Raichik Berel']);
  assert.ok(!JSON.stringify(r.sent).includes('Eber') && !JSON.stringify(r.sent).includes(NISSAN));
});

test('Quiz: other classes are still stopped, and the message lists the classes that can send', async () => {
  const r = await runQuiz({ classId: 'b4_et', boys: [{ id: 'x', name: 'X Y' }] });
  assert.equal(r.sent.length, 0);
  assert.match(r.status, /B2 ET, B2 WT, B3 ET, B3 WT, B4 ET 1, B4 ET 2, B4 WT, B5 ET, B5 WT, B6 ET 1/);
});

test('Quiz on staging (roster file empty): a fictional class still sends to the stand-in; nothing B5 is active', async () => {
  const r = await runQuiz({ classId: 'TEST-X', boys: [{ id: 'x', name: 'Test Student' }], roster: null, host: 'fun-torah-tools-staging--abc.web.app' });
  assert.equal(r.sent.length, 1); assert.equal(r.sent[0].class_section, 'TEST-X'); assert.equal(r.sent[0].students[0].name, 'Test Student');
});

test('the quiz page loads the roster file before the Nigri marks script, and the staging package still blanks that file', () => {
  const page = fs.readFileSync(root + '/weekly-quiz/teacher.html', 'utf8');
  const a = page.indexOf('weekly-nigri-roster.js'), b = page.indexOf('nigri-quiz-marks.js');
  assert.ok(a > 0 && b > a);
  assert.ok(fs.readFileSync(root + '/staging/prepare-site.cjs', 'utf8').includes('record_pesukim/weekly-nigri-roster.js'));
});

// ---- every real class: our class -> Nigri class, by the rule "Morning and Afternoon of a class are the same Nigri class" ----
const NIGRI_CLASSES = ['B2 ET', 'B2 WT', 'B3 ET', 'B3 WT', 'B4 ET 1', 'B4 ET 2', 'B4 WT', 'B5 ET', 'B5 WT', 'B6 ET 1', 'B6 ET 2', 'B6 WT',
  'B7 ET 1', 'B7 ET 2', 'B7 WT', 'B8 ET 1', 'B8 ET 2', 'B8 WT'];
const siteName = nigri => { const w = nigri.split(' '); return w.slice(1).concat(w[0]).join(' '); };   // 'Last First' -> 'First Last'

test('every class title maps to Nigri by the rule (drop Morning/Afternoon), all 18 Nigri classes are reachable, every boy is Last First', () => {
  const R = loadRoster();
  const keys = Object.keys(R.rosters);
  assert.ok(keys.length >= 31);
  for (const k of keys) {
    const title = R.classTitles[k];
    assert.ok(title, k + ' has a title');
    const expect = k === 'et' || k === 'wt' ? title : title.replace(/ (Morning|Afternoon)$/, '');
    assert.equal(R.classSections[k], expect, k);
    assert.ok(NIGRI_CLASSES.includes(R.classSections[k]), k + ' maps to a class Nigri has');
    assert.ok(R.rosters[k].length >= 5, k + ' has boys');
    for (const sid of R.rosters[k]) assert.match(R.names[sid], /^\S+( \S+)+$/, sid);
  }
  assert.deepEqual([...new Set(Object.values(R.classSections))].sort(), [...NIGRI_CLASSES].sort());
  assert.equal(new Set(Object.values(R.classTitles)).size, keys.length, 'no two classes share a title');
  assert.equal(R.classSections.b6_et_1_morning, 'B6 ET 1'); assert.equal(R.classSections.b2_wt_afternoon, 'B2 WT');
  assert.equal(R.classSections.b8_et_2_morning, 'B8 ET 2'); assert.equal(R.classSections.b4_wt_afternoon, 'B4 WT');
});

test('no boy is on the lists of two different Nigri classes, and the combined B4 ET 1+2 afternoon has no single Nigri class', () => {
  const R = loadRoster();
  const home = {};
  for (const [k, list] of Object.entries(R.rosters)) for (const sid of list) { home[sid] = home[sid] || new Set(); home[sid].add(R.classSections[k]); }
  for (const [sid, secs] of Object.entries(home)) assert.equal(secs.size, 1, sid + ' is in ' + [...secs].join(' and '));
  assert.ok(!Object.keys(R.rosters).some(k => /b4_et_1_2/.test(k)));
});

test('an afternoon class never lists a boy whose morning class is a different Nigri class', () => {
  const R = loadRoster();
  for (const k of Object.keys(R.rosters).filter(k => /_afternoon$/.test(k))) {
    const morning = R.rosters[k.replace('_afternoon', '_morning')];
    if (!morning) continue;
    // every afternoon boy who is on any morning list is on the list of the SAME class
    const anyMorning = new Set(Object.keys(R.rosters).filter(m => /_morning$/.test(m)).flatMap(m => R.rosters[m]));
    for (const sid of R.rosters[k]) if (anyMorning.has(sid)) assert.ok(morning.includes(sid), k + ': ' + sid + ' has his morning in another class');
  }
});

test('Quiz: a class is found by its name too, so a different class id still works', async () => {
  const R = loadRoster();
  const sid = R.rosters.b6_wt_afternoon[0];
  const r = await runQuiz({ classId: 'class_77', label: () => 'B6 WT · Afternoon', boys: [{ id: 'x1', name: siteName(R.names[sid]) }] });
  assert.equal(r.sent.length, 1); assert.equal(r.sent[0].class_section, 'B6 WT'); assert.equal(r.sent[0].students[0].name, R.names[sid]);
});

test('Quiz: B6 ET 1 Afternoon does not send a boy whose home class is B6 ET 2 (he is named instead)', async () => {
  const R = loadRoster();
  const own = R.rosters.b6_et_1_afternoon[0];
  const other = R.rosters.b6_et_2_morning.find(sid => !R.rosters.b6_et_1_afternoon.includes(sid));
  const r = await runQuiz({ classId: 'b6_et_1_afternoon', boys: [{ id: 'a', name: siteName(R.names[own]) }, { id: 'b', name: siteName(R.names[other]) }] });
  assert.equal(r.sent.length, 1); assert.equal(r.sent[0].class_section, 'B6 ET 1');
  assert.deepEqual([...r.sent[0].students.map(s => s.name)], [R.names[own]]);
});

test('Quiz: every linked class sends to its own Nigri class', async () => {
  const R = loadRoster();
  for (const k of Object.keys(R.rosters).filter(k => k !== 'et' && k !== 'wt')) {
    const sid = R.rosters[k][0];
    const r = await runQuiz({ classId: k, boys: [{ id: 'z', name: siteName(R.names[sid]) }] });
    assert.equal(r.sent.length, 1, k); assert.equal(r.sent[0].class_section, R.classSections[k], k);
    assert.equal(r.sent[0].students[0].name, R.names[sid], k);
  }
});

// ---- B4 ET 1+2 Afternoon: one site class, two Nigri classes. Each boy goes to the Nigri class of his own morning class. ----
const AFT = { classId: 'b4_et_1_2_afternoon', label: () => 'B4 ET 1+2 · Afternoon' };
const boy = (R, sid, id) => ({ id: id || sid, name: siteName(R.names[sid]) });

test('B4 ET 1+2 Afternoon: each boy is sent to his own class (B4 ET 1 or B4 ET 2), one mark per Nigri class, split shown first', async () => {
  const R = loadRoster();
  const one = R.rosters.b4_et_1_morning.slice(0, 2), two = R.rosters.b4_et_2_morning.slice(0, 2);
  // one boy by roster id, one by the same words of his name (a different site id), mixed order
  const boys = [boy(R, one[0]), boy(R, two[0], 'site-x1'), boy(R, one[1], 'site-x2'), boy(R, two[1])];
  const r = await runQuiz(Object.assign({ boys }, AFT));
  assert.equal(r.sent.length, 2);
  const by = Object.fromEntries(r.sent.map(b => [b.class_section, b]));
  assert.deepEqual(Object.keys(by).sort(), ['B4 ET 1', 'B4 ET 2']);
  assert.deepEqual([...by['B4 ET 1'].students.map(s => s.name)].sort(), [...one].map(s => R.names[s]).sort());
  assert.deepEqual([...by['B4 ET 2'].students.map(s => s.name)].sort(), [...two].map(s => R.names[s]).sort());
  assert.deepEqual([...by['B4 ET 2'].students.map(s => s.student_id)].sort(), ['site-x1', two[1]].sort());
  for (const b of r.sent) { assert.equal(b.test_name, 'Quiz'); assert.equal(b.type, 'quiz'); }
  // the split was shown before sending
  assert.equal(r.dialogs.length, 1);
  assert.match(r.dialogs[0], /▶ B4 ET 1 · “Quiz” · 2 boys/); assert.match(r.dialogs[0], /▶ B4 ET 2 · “Quiz” · 2 boys/);
  for (const sid of one.concat(two)) assert.ok(r.dialogs[0].includes(siteName(R.names[sid])), sid);
  // what is saved on the quiz remembers each boy's class and each class's mark
  const u = Object.assign({}, ...r.updates);
  assert.deepEqual([...u.nigriMarksEntry.sections].sort(), ['B4 ET 1', 'B4 ET 2']);
  assert.equal(u['nigriMarks/' + one[0]].section, 'B4 ET 1'); assert.equal(u['nigriMarks/' + two[1]].section, 'B4 ET 2');
});

test('B4 ET 1+2 Afternoon: a boy whose class cannot be found is listed on the split screen and NOT sent', async () => {
  const R = loadRoster();
  const a = R.rosters.b4_et_1_morning[0], b = R.rosters.b4_et_2_morning[0];
  const r = await runQuiz(Object.assign({ boys: [boy(R, a), boy(R, b), { id: 'zz', name: 'Nobody Known' }] }, AFT));
  assert.equal(r.sent.length, 2);
  assert.ok(!r.sent.some(x => x.students.some(s => /Known/.test(s.name))));
  assert.match(r.dialogs[0], /could not be found, so he is NOT sent.*Nobody Known/);
  // only unknown boys: nothing is sent and no split screen is needed
  const none = await runQuiz(Object.assign({ boys: [{ id: 'zz', name: 'Nobody Known' }] }, AFT));
  assert.equal(none.sent.length, 0); assert.equal(none.dialogs.length, 0);
  assert.match(none.status, /Not on the Nigri list for this class: Nobody Known/);
});

test('B4 ET 1+2 Afternoon: Cancel on the split screen sends nothing; a boy named like two different boys is never guessed', async () => {
  const R = loadRoster();
  const cancel = await runQuiz(Object.assign({ boys: [boy(R, R.rosters.b4_et_1_morning[0])], dialogAnswer: false }, AFT));
  assert.equal(cancel.sent.length, 0); assert.equal(cancel.dialogs.length, 1);
  // a made-up roster where the same words are in BOTH classes: his class is unknown, so he is not sent
  const roster = loadRoster(); roster.rosters.b4_et_2_morning.push('dup_boy'); roster.rosters.b4_et_1_morning.push('dup_boy2');
  roster.names.dup_boy = 'Same Name'; roster.names.dup_boy2 = 'Same Name';
  const r = await runQuiz(Object.assign({ boys: [{ id: 'site9', name: 'Name Same' }], roster }, AFT));
  assert.equal(r.sent.length, 0); assert.match(r.status, /Name Same/);
});

test('B4 ET 1+2 Afternoon: a boy who finishes later goes to a follow-up mark of HIS class only; the other class gets its first mark', async () => {
  const R = loadRoster();
  const a = R.rosters.b4_et_1_morning[0], b = R.rosters.b4_et_2_morning[0];
  const r = await runQuiz(Object.assign({ boys: [boy(R, a), boy(R, b)], liveExtra: { nigriMarksEntry: { testId: '5', name: 'Quiz', sections: ['B4 ET 1'] } } }, AFT));
  const by = Object.fromEntries(r.sent.map(x => [x.class_section, x]));
  assert.equal(by['B4 ET 1'].test_name, 'Quiz (late boys)');
  assert.equal(by['B4 ET 2'].test_name, 'Quiz');
});

test('the other classes still send exactly one mark with no split screen', async () => {
  const R = loadRoster();
  const r = await runQuiz({ classId: 'b4_et_1_morning', boys: [boy(R, R.rosters.b4_et_1_morning[0])] });
  assert.equal(r.sent.length, 1); assert.equal(r.sent[0].class_section, 'B4 ET 1'); assert.equal(r.dialogs.length, 0);
});
