'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const C = require('../shared/weekly-practice-marks-core.js');

test('a week is Sunday to Saturday in New York time, dated Friday', () => {
  const r = C.weekRange('2026-11-18'); // Wednesday
  assert.equal(r.start, '2026-11-15'); assert.equal(r.end, '2026-11-21'); assert.equal(r.friday, '2026-11-20');
  assert.equal(C.weekRange('2026-11-15').start, '2026-11-15');
  assert.equal(C.weekRange('2026-11-21').start, '2026-11-15');
  assert.equal(C.weekRange('nope'), null);
});
test('week boundaries follow New York midnight, including the daylight-saving change', () => {
  const r = C.weekRange('2026-11-01'); // clocks go back that Sunday
  assert.equal(C.nyDateIso(r.from), '2026-11-01');
  assert.equal(C.nyDateIso(r.from - 1), '2026-10-31');
  assert.equal(C.nyDateIso(r.to - 1), '2026-11-07');
  assert.equal(C.nyDateIso(r.to), '2026-11-08');
  assert.equal((r.to - r.from) / 3600000, 7 * 24 + 1);
});
test('posuk grade: 0-10 score x10, old gold/retry grades map the same way', () => {
  assert.equal(C.posukPercent({ status: 'gold', score: 10 }), 100);
  assert.equal(C.posukPercent({ status: 'scored', score: 6 }), 60);
  assert.equal(C.posukPercent({ status: 'gold', mistakes: 2 }), 80);
  assert.equal(C.posukPercent({ status: 'gold', mistakes: 0, bonus: 5, pointsAwarded: 15 }), 100);
  assert.equal(C.posukPercent({ status: 'retry' }), 0);
  assert.equal(C.posukPercent({ status: 'pending' }), null);
  assert.equal(C.posukPercent({ status: 'deleted' }), null);
});
test('averages every graded item of the week, skips other weeks, and counts ungraded', () => {
  const range = C.weekRange('2026-11-18'), mid = range.from + 3 * 86400000;
  const res = C.collectStudent({
    submissions: { a: { status: 'gold', score: 10, gradedAt: mid }, b: { status: 'scored', score: 6, gradedAt: mid },
      old: { status: 'gold', score: 10, gradedAt: range.from - 1000 }, wait: { status: 'pending', submittedAt: mid } },
    attempts: { k1: { x: { timestamp: mid, comprehensionScore: 80 }, y: { timestamp: mid, comprehensionScore: 100 }, z: { timestamp: range.to, comprehensionScore: 0 }, n: { timestamp: mid } } },
    rashi: [{ grade: 90, gradedAt: mid }, { grade: 70, gradedAt: mid }, { grade: 10, gradedAt: range.to + 5 }], rashiPending: 2
  }, range);
  assert.deepEqual(res.posuk, { n: 2, mark: 80, done: 2, missed: 0, redoZero: 0, doneMark: 80 });
  assert.deepEqual(res.chidon, { n: 2, mark: 90 });
  assert.deepEqual(res.rashi, { n: 2, mark: 80 });
  assert.equal(res.ungraded, 3);
});
test('a tool with no activity gives no mark', () => {
  const res = C.collectStudent({}, C.weekRange('2026-11-18'));
  assert.equal(res.posuk.mark, null); assert.equal(res.chidon.mark, null); assert.equal(res.rashi.mark, null);
});
test('Nigri bodies: right topic, Posuk Practice as a quiz, Friday date, only boys with a mark, empty mark skipped', () => {
  const range = C.weekRange('2026-11-18');
  const names = { a: 'Boy A', b: 'Boy B' };
  const rows = [
    { sid: 'a', result: { posuk: { n: 2, mark: 80 }, chidon: { n: 1, mark: 100 }, rashi: { n: 0, mark: null } } },
    { sid: 'b', result: { posuk: { n: 0, mark: null }, chidon: { n: 0, mark: null }, rashi: { n: 0, mark: null } } }];
  const bodies = C.nigriBodies(rows, range, 'B3 ET', names);
  assert.deepEqual(bodies.map(b => b.kind), ['posuk', 'chidon']);
  const p = bodies[0].body;
  assert.equal(p.topic, 'Chumash Translation'); assert.equal(p.type, 'quiz'); assert.equal(bodies[1].body.type, 'classwork'); assert.equal(p.date, '2026-11-20'); assert.equal(p.class_section, 'B3 ET');
  assert.deepEqual(p.students.map(s => [s.name, s.mark]), [['Boy A', 80]]);
  assert.equal(bodies[1].body.topic, 'Chumash Comprehension');
});
test('matching practice students to the roster by id or by name words', () => {
  const roster = ['chaim_chaikin', 'yossi_gourarie'], names = { chaim_chaikin: 'Chaikin Mayer Chaim', yossi_gourarie: 'Gourarie Yossi' };
  assert.equal(C.matchRosterId('yossi_gourarie', 'x', roster, names), 'yossi_gourarie');
  assert.equal(C.matchRosterId('abc123', 'Yossi Gourarie', roster, names), 'yossi_gourarie');
  assert.equal(C.matchRosterId('abc124', 'Somebody Else', roster, names), null);
});
test('wiring: page loads the helpers; staging gets no real roster; rules block a second send', () => {
  const page = fs.readFileSync(__dirname + '/../sync-to-nigri/weekly-marks.html', 'utf8');
  ['nigri-connect.js', 'weekly-practice-marks-core.js', 'weekly-nigri-roster.js', 'weekly-nigri.js'].forEach(f => assert.ok(page.includes(f), f));
  assert.ok(fs.readFileSync(__dirname + '/../staging/prepare-site.cjs', 'utf8').includes("record_pesukim/weekly-nigri-roster.js"));
  const ui = fs.readFileSync(__dirname + '/../record_pesukim/weekly-nigri.js', 'utf8');
  assert.ok(!/1qaz/.test(ui), 'the key lives only in the roster file, which staging replaces with a stub');
  assert.match(ui, /NigriAuth\.request\('\/sync-marks'[\s\S]*?ROSTER && ROSTER\.syncKey\)/);
  assert.ok(!/1qaz/.test('window.WEEKLY_NIGRI_ROSTER = null;'));
  for (const f of ['firebase-rules.json', 'firebase-rules.hardened.json']) {
    const r = JSON.parse(fs.readFileSync(__dirname + '/../' + f, 'utf8')).rules.b3Quiz.weeklyPracticeNigri.$classId.$week.$kind;
    assert.match(r['.write'], /!data\.exists\(\)/);
  }
});

test('both roster copies (weekly quiz sync and weekly practice marks) list the same boys and Nigri names', () => {
  const quiz = fs.readFileSync(__dirname + '/../weekly-quiz/nigri-sync.js', 'utf8');
  const grab = re => { const m = re.exec(quiz); return m && m[1]; };
  const rosters = new Function('return ' + grab(/const NIGRI_ROSTERS = (\{[\s\S]*?\});\s*const NIGRI_NAMES/))();
  const names = new Function('return ' + grab(/const NIGRI_NAMES = (\{[\s\S]*?\});/))();
  global.window = {}; eval(fs.readFileSync(__dirname + '/../record_pesukim/weekly-nigri-roster.js', 'utf8'));
  const R = global.window.WEEKLY_NIGRI_ROSTER; delete global.window;
  // The weekly quiz sync only covers B3. The weekly practice marks may cover more classes (B5 ET Morning, added 3 Dec 2026): the B3 lists
  // and the B3 boys' Nigri names must stay identical in both copies.
  assert.deepEqual({ et: R.rosters.et, wt: R.rosters.wt }, rosters);
  for (const sid of [...rosters.et, ...rosters.wt]) assert.equal(R.names[sid], names[sid], sid);
  assert.ok(R.rosters.et.includes('berel_raichik') && R.names.berel_raichik === 'Raichik Berel');
});

test('B5 ET Morning is on the weekly marks list: Nigri class "B5 ET", every boy written "Last First", no clashes with B3', () => {
  global.window = {}; eval(fs.readFileSync(__dirname + '/../record_pesukim/weekly-nigri-roster.js', 'utf8'));
  const R = global.window.WEEKLY_NIGRI_ROSTER; delete global.window;
  const b5 = R.rosters.b5_et_morning;
  assert.equal(R.classSections.b5_et_morning, 'B5 ET');
  assert.equal(b5.length, 16);
  assert.equal(new Set(b5).size, 16, 'no boy twice');
  const nigriNames = b5.map(sid => R.names[sid]);
  assert.ok(nigriNames.every(n => typeof n === 'string' && /^\S+( \S+)+$/.test(n)), 'every name is "Last First" (at least two words)');
  assert.equal(new Set(nigriNames).size, 16, 'no two B5 boys share a Nigri name');
  // The boy with the b5 id suffix is written without it, like Nigri writes him.
  assert.equal(R.names.zev_rosenfeld_b5, 'Rosenfeld Zev');
  assert.ok(!b5.includes('zev_rosenfeld'), 'the B3 WT boy is a different boy');
  // Ids never overlap with B3's, so a boy cannot be taken for a B3 boy.
  for (const sid of b5) { assert.ok(!R.rosters.et.includes(sid) && !R.rosters.wt.includes(sid), sid); assert.ok(R.names[sid], sid + ' has a Nigri name'); }
  // The two odd class entries (a single name and a test entry) are not sent to Nigri.
  assert.ok(!nigriNames.some(n => /^simcha$/i.test(n) || /^Zev Reb$|^Reb Zev$/i.test(n)));
  // The older classes are untouched.
  assert.equal(R.classSections.et, 'B3 ET'); assert.equal(R.classSections.wt, 'B3 WT');
});

test('the weekly marks page lists every roster class, so B5 ET is a choice next to B3 ET and B3 WT', () => {
  const page = fs.readFileSync(__dirname + '/../record_pesukim/weekly-nigri.js', 'utf8');
  assert.match(page, /function classKeys\(\) \{ return ROSTER \? Object\.keys\(ROSTER\.rosters\) : \['test'\]; \}/);
  assert.match(page, /const classLabel = k => \(ROSTER \? ROSTER\.classSections\[k\] : 'Staging test class'\)/);
});

test('owner send: sign-in first, old key only as the 401 fallback, same key as the Weekly Quiz', () => {
  const quiz = fs.readFileSync(__dirname + '/../weekly-quiz/nigri-sync.js', 'utf8');
  const quizKey = /const SYNC_KEY = '([^']+)'/.exec(quiz)[1];
  global.window = {}; eval(fs.readFileSync(__dirname + '/../record_pesukim/weekly-nigri-roster.js', 'utf8'));
  const R = global.window.WEEKLY_NIGRI_ROSTER; delete global.window;
  assert.equal(R.syncKey, quizKey);
});

// ---- send outcome: a week locks only when every boy saved ----
const names = ['Greenberg Ari', 'Rosenfeld Zev', 'Vogel Leibel'];
test('every row filled: complete, week finished', () => {
  const o = C.parseSendOutcome(true, { status: 'success', test_id: '77', results: ['Mark created (testID=77)', 'Greenberg Ari: filled (attendance=present)', 'Rosenfeld Zev: filled (attendance=present)', 'Vogel Leibel: filled (attendance=present)', 'Final Save! submitted'] }, names);
  assert.equal(o.complete, true); assert.equal(o.testId, '77'); assert.deepEqual(o.failed, []);
});
test('success with one FAILED row: mark exists, not complete, that boy is listed', () => {
  const o = C.parseSendOutcome(true, { status: 'success', test_id: '78', results: ['Mark created (testID=78)', 'Greenberg Ari: filled (attendance=present)', 'Rosenfeld Zev: FAILED - field not found', 'Vogel Leibel: filled (attendance=present)', "Could not set 'Marking done': x"] }, names);
  assert.equal(o.complete, false); assert.equal(o.created, true);
  assert.deepEqual(o.failed, ['Rosenfeld Zev']); assert.match(o.reasons['Rosenfeld Zev'], /field not found/); assert.equal(o.warnings.length, 1);
});
test('a 500 AFTER the mark was created keeps the week locked (the old empty-mark bug): everyone is failed when the final Save failed', () => {
  const o = C.parseSendOutcome(false, { status: 'error', detail: 'Mark 79 was created and student rows were filled, but the final Save! failed: timeout', completed_before_failure: ['Mark created (testID=79)', 'Greenberg Ari: filled (attendance=present)'] }, names);
  assert.equal(o.created, true); assert.equal(o.testId, '79'); assert.equal(o.complete, false); assert.deepEqual(o.failed, names);
});
test('a 500 BEFORE any mark was created leaves nothing half-saved (safe to try again)', () => {
  const o = C.parseSendOutcome(false, { status: 'error', detail: "Could not select topic 'Chumash Translation'", completed_before_failure: [] }, names);
  assert.equal(o.created, false); assert.equal(o.complete, false); assert.deepEqual(o.failed, []);
});
test('a server error page with no JSON is treated as not created', () => {
  assert.equal(C.parseSendOutcome(false, null, names).created, false);
});
test('retry body: only the failed boys, same mark details, " #2" at the end of the name', () => {
  const body = { class_section: 'B3 ET', topic: 'Chumash Translation', test_name: 'X - week of 2026-11-15', type: 'classwork', date: '2026-11-20', students: names.map(n => ({ name: n, mark: 90 })) };
  const r = C.retryBody(body, ['Vogel Leibel']);
  assert.equal(r.test_name, 'X - week of 2026-11-15 #2'); assert.deepEqual(r.students.map(s => s.name), ['Vogel Leibel']); assert.equal(r.date, '2026-11-20');
  assert.equal(body.students.length, 3);
});
test('rules: any teacher can start a send, but only the owner can unlock a locked week', () => {
  for (const f of ['firebase-rules.json', 'firebase-rules.hardened.json', 'staging/database.rules.json']) {
    const r = JSON.parse(fs.readFileSync(__dirname + '/../' + f, 'utf8')).rules.b3Quiz.weeklyPracticeNigri.$classId.$week.$kind;
    assert.doesNotMatch(r['.write'], /!newData\.exists\(\)/, f + ': a teacher must not be able to delete a locked week');
    assert.match(r['.write'], /== 'sending'/); assert.match(r['.write'], /'partial' && newData\.child\('state'\)\.val\(\) == 'retrying'/);
    assert.match(r['.write'], /email_verified == true\)$/, f + ': owner clause');
    for (const st of ['sent', 'partial', 'retrying', 'unconfirmed']) assert.ok(r['.validate'].includes("'" + st + "'"), st);
  }
});
test('wiring: wake before claiming, retry, owner-only unlock, name matching, reminder until sent', () => {
  const ui = fs.readFileSync(__dirname + '/../record_pesukim/weekly-nigri.js', 'utf8');
  assert.ok(ui.indexOf('await wakeNigri(status)') < ui.indexOf('ref.transaction'), 'wake comes before the week is claimed');
  assert.ok(ui.indexOf("ref.on('value', warm)") > 0 && ui.indexOf("ref.on('value', warm)") < ui.indexOf("cur.state === 'partial'"), 'warm the local copy before the retry transaction');
  assert.match(ui, /data-retry/); assert.match(ui, /Retry failed/);
  assert.match(ui, /async function unlock[\s\S]*?!isOwnerNow\(\)\) return/);
  assert.match(ui, /data-unlock[\s\S]*?\bowner\b/); assert.match(ui, /if \(rec && owner\)/);
  assert.match(ui, /NigriNameMatch/); assert.match(ui, /weeklyMarks'\) === 'last'/);
  const page = fs.readFileSync(__dirname + '/../sync-to-nigri/weekly-marks.html', 'utf8');
  assert.match(page, /nigri-name-match\.js\?v=/);
  const home = fs.readFileSync(__dirname + '/../teacher-home.html', 'utf8');
  assert.match(home, /Weekly marks ready to send/); assert.match(home, /Done for this week/); assert.match(home, /sent>=3/); assert.ok(!/day!=='Sun'/.test(home), 'stays until sent, not only on Sunday');
  assert.match(home, /sync-to-nigri\/weekly-marks\.html\?class='\+encodeURIComponent\(chosen\)\+'&weeklyMarks=last/);
  assert.ok(!/\.send|sync-marks|fetch\(/.test(home.slice(home.indexOf('function weeklyMarksReminder'), home.indexOf('async function render'))), 'the reminder never sends anything');
});

// ---- rework: week buttons, editable fields, score breakdown ----
test('the week is shown as Sun Nov 22 - Sat Nov 28 and the three quick buttons point at the right weeks', () => {
  assert.equal(C.weekTitle(C.weekRange('2026-11-25')), 'Sun Nov 22 \u2013 Sat Nov 28');
  assert.equal(C.weekTitle(C.weekRange('2026-11-22')), 'Sun Nov 22 \u2013 Sat Nov 28');
  const p = C.weekPresets('2026-12-02'); // a Wednesday
  assert.deepEqual(p.map(x => [x.key, x.label, x.date]), [['this', 'This week', '2026-11-29'], ['last', 'Last week', '2026-11-22'], ['before', 'Week before', '2026-11-15']]);
  assert.equal(C.weekPresets('2026-11-29')[0].date, '2026-11-29'); // a Sunday starts its own week
});
test('defaults: Posuk Practice quiz, Chidon and Rashi classwork, Chumash Translation / Chumash Comprehension / Chumash-Rashi, Friday date, no subject', () => {
  const r = C.weekRange('2026-11-18');
  const d = k => C.defaultFields(k, r, 'B3 ET');
  assert.deepEqual([d('posuk').topic, d('chidon').topic, d('rashi').topic], ['Chumash Translation', 'Chumash Comprehension', 'Chumash-Rashi']);
  assert.deepEqual(['posuk', 'chidon', 'rashi'].map(k => d(k).type), ['quiz', 'classwork', 'classwork']);
  assert.ok(['posuk', 'chidon', 'rashi'].every(k => !('subject' in d(k)) && d(k).date === '2026-11-20'));
  assert.deepEqual(C.TYPES.map(t => t[1]), ['quiz', 'test', 'classwork', 'homework']);
});
test('edited fields change what is sent; a blank field falls back to the default; no subject is ever sent', () => {
  const rows = [{ sid: 'a', result: { posuk: { mark: 80, n: 1 }, chidon: { mark: 90, n: 1 }, rashi: { mark: null, n: 0 } } }];
  const names = { a: 'Boy A' }, r = Object.assign(C.weekRange('2026-11-18'), { parsha: 'Vayetzei' });
  const plain = C.nigriBodies(rows, r, 'B3 ET', names);
  assert.ok(!('subject' in plain[0].body));
  const edited = C.nigriBodies(rows, r, 'B3 ET', names, { posuk: { class_section: ' B3 WT ', subject: 'Chumash', topic: 'Chumash', type: 'quiz', test_name: 'My quiz', date: '2026-11-19' }, chidon: { topic: '', test_name: '  ' } });
  const p = edited.find(b => b.kind === 'posuk').body, c = edited.find(b => b.kind === 'chidon').body;
  assert.deepEqual([p.class_section, p.topic, p.type, p.test_name, p.date], ['B3 WT', 'Chumash', 'quiz', 'My quiz', '2026-11-19']);
  assert.ok(!('subject' in p), 'even an old remembered subject is never sent');
  assert.deepEqual([c.topic, c.type, c.test_name], ['Chumash Comprehension', 'classwork', 'Chumash Chidon Vayetzei']);
});
test('a score keeps the results behind it: date, item, score, and how many were counted', () => {
  const r = C.weekRange('2026-11-18');
  const at = r.from + 1000;
  const res = C.collectStudent({
    submissions: { s1: { status: 'gold', mistakes: 2, gradedAt: at, title: 'Bereishis 1:1' }, s2: { status: 'scored', score: 10, gradedAt: at + 5, submittedAt: at } },
    attempts: { posuk_a: { x: { comprehensionScore: 95, timestamp: at } } },
    rashi: [{ grade: 70, weight: 10, gradedAt: at }, { grade: 90, weight: 30, gradedAt: at + 1 }]
  }, r);
  assert.equal(res.posuk.n, 2); assert.equal(res.details.posuk.length, 2);
  assert.deepEqual(res.details.posuk.map(d => d.score).sort((a, b) => a - b), [80, 100]);
  assert.ok(res.details.posuk.some(d => d.item === 'Bereishis 1:1'));
  assert.deepEqual(res.details.chidon.map(d => [d.item, d.score]), [['Chidon · posuk a', 95]]);
  assert.equal(res.rashi.mark, 85); assert.deepEqual(res.details.rashi.map(d => d.weight), [10, 30]);
  assert.equal(res.details.posuk.length, res.posuk.n);
});
test('the page shows the week buttons, the editable Nigri fields and clickable scores, and checks fields before sending', () => {
  const fs = require('fs'), path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'record_pesukim', 'weekly-nigri.js'), 'utf8');
  for (const needle of ['data-week', 'wpnWeekTitle', 'what will be created on Nigri', 'data-f="class_section"', 'data-f="topic"', 'data-f="type"', 'data-f="test_name"', 'data-f="date"', 'wpn-score', 'showBreakdown', 'checkFields(item.body)', 'remember(s.cls, kind']) assert.ok(src.includes(needle), needle);
  assert.ok(!src.includes('Any day in the week'));
  assert.ok(!/subject/i.test(src.replace(/Nigri has no subject/g, '')), 'the page has no Subject field');
});

// ---- breakdown lines say exactly what each score was, and open the recording / result ----
test('breakdown: a Posuk Practice line names the sefer, perek and posuk (a range for several pesukim), never just "recording"', () => {
  const r = C.weekRange('2026-11-18'), at = r.from + 1000;
  const res = C.collectStudent({ submissions: {
    a: { id: 'sub1', status: 'scored', score: 8, gradedAt: at, sefer: 'Bereishis', perek: 24, startPosuk: 3, endPosuk: 5 },
    b: { id: 'sub2', status: 'scored', score: 10, gradedAt: at + 1, perek: 12, startPosuk: 7, endPosuk: 7 },
    c: { id: 'sub3', status: 'scored', score: 10, gradedAt: at + 2, posukKeys: ['ChayeiSarah_24_10'] }
  } }, r);
  const items = res.details.posuk.map(d => d.item);
  assert.deepEqual(items, ['Bereishis · Perek 24 · Pasuk 3–5', 'Perek 12 · Pasuk 7', 'Chayei Sarah · Perek 24 · Pasuk 10']);
  assert.ok(items.every(i => !/^Posuk Practice recording$/.test(i)));
  assert.deepEqual(res.details.posuk.map(d => d.ref), [{ type: 'posuk', id: 'sub1' }, { type: 'posuk', id: 'sub2' }, { type: 'posuk', id: 'sub3' }]);
});
test('breakdown: a recording with no posuk on it says so instead of pretending', () => {
  const r = C.weekRange('2026-11-18');
  const res = C.collectStudent({ submissions: { a: { id: 'x', status: 'scored', score: 5, gradedAt: r.from + 5 } } }, r);
  assert.match(res.details.posuk[0].item, /which posuk is not recorded/);
});
test('breakdown: a Chidon line says which Chidon (parsha, perek, posuk or range)', () => {
  const r = C.weekRange('2026-11-18'), at = r.from + 1000;
  const res = C.collectStudent({ attempts: { ChayeiSarah_24_10: { x: { comprehensionScore: 90, timestamp: at } }, 'Bereishis_1_3-5': { y: { comprehensionScore: 70, timestamp: at } } } }, r);
  assert.deepEqual(res.details.chidon.map(d => d.item).sort(), ['Chidon · Bereishis · Perek 1 · Pasuk 3–5', 'Chidon · Chayei Sarah · Perek 24 · Pasuk 10']);
  assert.deepEqual(res.details.chidon.map(d => d.ref.posukKey).sort(), ['Bereishis_1_3-5', 'ChayeiSarah_24_10']);
});
test('breakdown: a Rashi line says which Rashi (section) and keeps the letters count', () => {
  const r = C.weekRange('2026-11-18'), at = r.from + 1000;
  const res = C.collectStudent({ rashi: [{ grade: 90, weight: 30, gradedAt: at, sectionLabel: 'Vayeira · Section 2', requestId: 'req9' }, { grade: 80, gradedAt: at + 1 }] }, r);
  assert.equal(res.details.rashi[0].item, 'Rashi reading · Vayeira · Section 2 (30 letters)');
  assert.deepEqual(res.details.rashi[0].ref, { type: 'rashi', id: 'req9' });
  assert.match(res.details.rashi[1].item, /which section is not recorded/);
});
test('breakdown: each line links to the recording or result (and to nothing when it cannot)', () => {
  assert.equal(C.detailLink('posuk', { type: 'posuk', id: 'sub1' }, 'stu1', 'et'), 'record_pesukim/teacher.html?view=marking&open=stu1%7Csub1');
  assert.equal(C.detailLink('chidon', { type: 'chidon', posukKey: 'ChayeiSarah_24_10' }, 'stu1', 'et'), 'record_pesukim/teacher.html?class=et&student=stu1&posuk=ChayeiSarah_24_10&tab=comprehension');
  assert.equal(C.detailLink('rashi', { type: 'rashi', id: 'req9' }, 'stu1', 'et'), 'rashi-letters/teacher.html?class=et&open=req9');
  assert.equal(C.detailLink('posuk', { type: 'posuk', id: '' }, 'stu1', 'et'), '');
  assert.equal(C.detailLink('rashi', null, 'stu1', 'et'), '');
});
test('breakdown: the page draws the lines as links, and the teacher pages and the Rashi server answer them', () => {
  const fs = require('fs');
  const page = fs.readFileSync('record_pesukim/weekly-nigri.js', 'utf8');
  assert.match(page, /C\.detailLink\(kind, d\.ref, row\.id/);
  assert.match(page, /class="wpn-open"/);
  const teacher = fs.readFileSync('record_pesukim/teacher.html', 'utf8');
  assert.match(teacher, /get\('open'\)/); assert.match(teacher, /linkQ\.get\('student'\)/);
  assert.match(fs.readFileSync('rashi-letters/teacher.html', 'utf8'), /function focusLinkedRecording/);
  for (const f of ['backend/functions/student-rewards-auto-award.js', 'backend/functions-staging/student-rewards-auto-award.js']) {
    const src = fs.readFileSync(f, 'utf8');
    assert.match(src, /sectionLabel:rashiCore\.sectionLabel\(String\(record\.sectionId\|\|rowKey\)\),requestId:String\(record\.requestId\|\|''\)/, f);
  }
});
