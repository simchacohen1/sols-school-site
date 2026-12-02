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
  assert.deepEqual(res.posuk, { n: 2, mark: 80 });
  assert.deepEqual(res.chidon, { n: 2, mark: 90 });
  assert.deepEqual(res.rashi, { n: 2, mark: 80 });
  assert.equal(res.ungraded, 3);
});
test('a tool with no activity gives no mark', () => {
  const res = C.collectStudent({}, C.weekRange('2026-11-18'));
  assert.equal(res.posuk.mark, null); assert.equal(res.chidon.mark, null); assert.equal(res.rashi.mark, null);
});
test('Nigri bodies: right topic, classwork, Friday date, only boys with a mark, empty mark skipped', () => {
  const range = C.weekRange('2026-11-18');
  const names = { a: 'Boy A', b: 'Boy B' };
  const rows = [
    { sid: 'a', result: { posuk: { n: 2, mark: 80 }, chidon: { n: 1, mark: 100 }, rashi: { n: 0, mark: null } } },
    { sid: 'b', result: { posuk: { n: 0, mark: null }, chidon: { n: 0, mark: null }, rashi: { n: 0, mark: null } } }];
  const bodies = C.nigriBodies(rows, range, 'B3 ET', names);
  assert.deepEqual(bodies.map(b => b.kind), ['posuk', 'chidon']);
  const p = bodies[0].body;
  assert.equal(p.topic, 'Chumash Translation'); assert.equal(p.type, 'classwork'); assert.equal(p.date, '2026-11-20'); assert.equal(p.class_section, 'B3 ET');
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
  assert.deepEqual(R.rosters, rosters);
  assert.deepEqual(R.names, names);
  assert.ok(R.rosters.et.includes('berel_raichik') && R.names.berel_raichik === 'Raichik Berel');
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
test('retry body: only the failed boys, same mark details, " (retry)" in the name', () => {
  const body = { class_section: 'B3 ET', topic: 'Chumash Translation', test_name: 'X - week of 2026-11-15', type: 'classwork', date: '2026-11-20', students: names.map(n => ({ name: n, mark: 90 })) };
  const r = C.retryBody(body, ['Vogel Leibel']);
  assert.equal(r.test_name, 'X - week of 2026-11-15 (retry)'); assert.deepEqual(r.students.map(s => s.name), ['Vogel Leibel']); assert.equal(r.date, '2026-11-20');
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
