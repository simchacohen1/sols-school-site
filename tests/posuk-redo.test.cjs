// Redo (teacher grades AND asks for a redo): server rules, alerts, student list helpers and page wiring.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const core = require('../backend/functions/posuk-review-core.cjs');
const alerts = require('../shared/grade-alerts-core.js');
const notice = require('../shared/redo-notice.js');

function fakeDb(initial = {}){
  const root = JSON.parse(JSON.stringify(initial));
  const parts = p => p.split('/').filter(Boolean);
  const read = p => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), root);
  const write = (p, v) => {
    const ks = parts(p); let o = root;
    ks.slice(0, -1).forEach(k => { if(o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; });
    if(v === null || v === undefined) delete o[ks[ks.length - 1]]; else o[ks[ks.length - 1]] = JSON.parse(JSON.stringify(v));
  };
  const snap = v => ({ val: () => (v === undefined ? null : JSON.parse(JSON.stringify(v))), exists: () => v !== undefined && v !== null });
  return { root, ref(p){ return {
    async get(){ return snap(read(p)); },
    async set(v){ write(p, v); },
    async update(v){ Object.entries(v).forEach(([k, x]) => write(p + '/' + k, x)); },
    async transaction(fn){
      const cur = read(p);
      const next = fn(cur === undefined ? null : JSON.parse(JSON.stringify(cur)));
      if(next === undefined) return { committed:false, snapshot: snap(read(p)) };
      write(p, next); return { committed:true, snapshot: snap(read(p)) };
    }
  }; } };
}
const SID = 'stu1', KEY = 'Vayeitzei_29_5';
function setup(){
  const init = { studentRewards: { students: { rw1: { rewardBalance: 0, name: 'Dovid' } } }, posukPractice: { attempts: { [SID]: { [KEY]: {
    a1: { combinedAudioStoragePath: `posukPractice/${SID}/a1.webm` }, a2: { combinedAudioStoragePath: `posukPractice/${SID}/a2.webm` } } } } } };
  const db = fakeDb(init);
  let t = 1_000_000;
  const review = core.createPosukReview({ rtdb: db, now: () => t, resolveRewardStudentId: async () => 'rw1', studentInfo: async () => ({ name: 'Dovid', classId: 'et' }), fileExists: async () => true });
  return { db, review, tick: ms => { t += ms; }, balance: () => db.root.studentRewards.students.rw1.rewardBalance, sub: id => db.root.posukPractice.submissions[SID][id], row: () => db.root.posukPractice.reviews[SID][KEY] };
}
const scope = { students: { [SID]: { classId: 'et', classIds: ['et'] } }, selected: 'et', owner: false };
const send = (s, id) => s.review.submit({ studentId: SID, classId: 'et', selectionKey: KEY, attemptId: id, hebrewText: 'x', sefer: 'Bereishis' });
const grade = (s, id, extra) => s.review.grade({ teacherEmail: 't@x.test', scope, studentId: SID, submissionId: id, ...extra });

test('gold 10 with redo: points paid, NOT locked, redo recorded', async () => {
  const s = setup(); await send(s, 'a1');
  const out = await grade(s, 'a1', { points: 10, redo: true, redoNote: 'Slower please' });
  assert.equal(out.redo, true); assert.equal(out.points, 10);
  assert.equal(s.balance(), 5);                       // -5 send, +10 grade
  assert.equal(s.sub('a1').status, 'gold'); assert.equal(s.sub('a1').lockedUntil, null);
  assert.equal(s.sub('a1').redo, true); assert.equal(s.sub('a1').redoNote, 'Slower please');
  assert.equal(s.row().redo, true); assert.equal(s.row().redoNote, 'Slower please'); assert.equal(s.row().lockedUntil, null);
});

test('without redo a gold grade still locks for a month', async () => {
  const s = setup(); await send(s, 'a1'); await grade(s, 'a1', { points: 10 });
  assert.ok(s.sub('a1').lockedUntil > 1_000_000); assert.equal(s.sub('a1').redo, false);
  s.tick(1000);
  await assert.rejects(send(s, 'a2'), /gold standard and locked/);
});

test('a redo opens a gold posuk: he re-sends (normal fee), the redo clears, only the difference is paid', async () => {
  const s = setup(); await send(s, 'a1'); await grade(s, 'a1', { points: 7, redo: true });
  s.tick(1000);
  assert.equal(await s.review.hasRedo({ studentId: SID, keys: [KEY] }), true);
  const r = await send(s, 'a2');
  assert.equal(r.pointsCharged, 5);
  assert.equal(s.row().status, 'pending'); assert.equal(s.row().redo, undefined);
  assert.equal(s.sub('a1').redoResolvedAt > 0, true); assert.equal(s.sub('a2').redoFrom.id, 'a1');
  assert.equal(await s.review.hasRedo({ studentId: SID, keys: [KEY] }), false);
  await grade(s, 'a2', { points: 10 });
  assert.equal(s.balance(), -5 + 7 - 5 + 3);          // 7 earned, then only +3 more for reaching 10
});

test('toggling redo off again restores the gold lock; the note is saved and trimmed', async () => {
  const s = setup(); await send(s, 'a1');
  await grade(s, 'a1', { points: 10, redo: true, redoNote: '  <b>again</b>  ' });
  assert.equal(s.sub('a1').redoNote, 'bagain/b');       // angle brackets removed
  await grade(s, 'a1', { points: 10, redo: false });
  assert.ok(s.sub('a1').lockedUntil > 0); assert.equal(s.row().redo, undefined);
  assert.equal(await s.review.hasRedo({ studentId: SID, keys: [KEY] }), false);
});

test('a redo is refused once he already sent a newer recording', async () => {
  const s = setup(); await send(s, 'a1'); await grade(s, 'a1', { points: 5, redo: true });
  await send(s, 'a2');
  await assert.rejects(grade(s, 'a1', { points: 5, redo: true }), /newer recording/);
});

test('deleting the recording he sent to answer a redo puts the redo request back', async () => {
  const s = setup(); await send(s, 'a1'); await grade(s, 'a1', { points: 6, redo: true, redoNote: 'n' });
  await send(s, 'a2');
  await s.review.discard({ byStudent: true, studentId: SID, submissionId: 'a2' });
  assert.equal(s.row().redo, true); assert.equal(s.row().submissionId, 'a1');
  assert.ok(!s.sub('a1').redoResolvedAt);
  assert.equal(await s.review.hasRedo({ studentId: SID, keys: [KEY] }), true);
});

test('alerts: a redo item keeps its badge until he sends again, and the pop-up shows once', () => {
  const sub = { id: 'a1', status: 'gold', score: 10, gradedAt: 5000, perek: 29, startPosuk: 5, endPosuk: 5, pointsAwarded: 10, redo: true, redoAt: 6000, redoNote: 'Slower' };
  const [item] = alerts.fromPosuk({ a1: sub }, null);
  assert.equal(item.redo, true); assert.equal(item.note, 'Slower'); assert.match(item.sig, /\|r6000$/);
  const seen = { [item.key]: { sig: item.sig, shown: true, viewed: true } };
  const plan = alerts.plan([item], seen, 0);
  assert.equal(plan.badge.length, 1); assert.equal(plan.popup.length, 0);   // opened, but the redo badge stays
  assert.equal(alerts.countRedo(plan.badge, 'posuk'), 1);
  const [after] = alerts.fromPosuk({ a1: { ...sub, redoResolvedAt: 9000 } }, null);
  assert.equal(after.redo, false);
  assert.equal(alerts.plan([after], { [item.key]: { sig: after.sig, shown: true, viewed: true } }, 0).badge.length, 0);   // sent again: badge gone
});

test('student list: redo rows per tool, newest first, with a link that opens the posuk', () => {
  const rows = {
    Vayeitzei_29_5: { status: 'gold', redo: true, redoAt: 10, redoNote: 'n', submissionId: 'a1', selectionKey: 'Vayeitzei_29_5', sefer: 'Bereishis', score: 8 },
    Vayeitzei_29_6: { status: 'gold', redo: true, redoAt: 10, submissionId: 'a1', selectionKey: 'Vayeitzei_29_5-6', sefer: 'Bereishis' },
    Berachos_1_2: { status: 'scored', redo: true, redoAt: 20, submissionId: 'm1', selectionKey: 'Berachos_1_2', unit: 'mishnah', sefer: 'Berachos' },
    Vayeitzei_29_7: { status: 'gold', lockedUntil: 99 }
  };
  const posuk = notice.redoRows(rows, 'posuk'), mish = notice.redoRows(rows, 'mishnah');
  assert.equal(posuk.length, 1); assert.equal(mish.length, 1);         // one entry per recording
  assert.equal(posuk[0].label, 'Perek 29 · Posuk 5');
  assert.equal(mish[0].label, 'Perek 1 · Mishnah part 2');
  assert.equal(notice.linkFor(posuk[0], 'posuk'), '?sefer=Bereishis&perek=29&posuk=5');
});

test('pages: teacher has the Redo toggle with the R key, students list and watch redos, server routes pass it on', () => {
  const t = fs.readFileSync('record_pesukim/teacher.html', 'utf8');
  assert.match(t, /data-redo="1"/); assert.match(t, /e\.key === 'r' \|\| e\.key === 'R'/); assert.match(t, /Redo requested/);
  assert.match(t, /B3RedoTeacher.sendMessage/); assert.match(fs.readFileSync('shared/redo-teacher.js', 'utf8'), /action: 'dmSend'/);
  for(const f of ['record_pesukim/student.html', 'record-mishnayos/student.html']){
    const p = fs.readFileSync(f, 'utf8');
    assert.match(p, /id="redoList"/); assert.match(p, /B3RedoNotice\.watch/); assert.match(p, /redo-notice\.js/);
    assert.match(p, /r\.row\.redo !== true/);
  }
  assert.match(fs.readFileSync('index.html', 'utf8'), /redo-notice\.js/);
  for(const f of ['backend/functions/student-rewards-auto-award.js', 'backend/functions-staging/student-rewards-auto-award.js']){
    const fn = fs.readFileSync(f, 'utf8');
    assert.match(fn, /redo:body\.redo===true/); assert.match(fn, /posukReview\.hasRedo/);
  }
  assert.equal(fs.readFileSync('backend/functions/posuk-review-core.cjs', 'utf8'), fs.readFileSync('backend/functions-staging/posuk-review-core.cjs', 'utf8'));
});

test('Rashi: a redo lets him record a 5/5 section again, keeps the points, and clears when he sends again', () => {
  const rashi = require('../backend/functions/rashi-recording-core.cjs');
  const graded = { status: 'approved', letterReview: { total: 10 }, bestPoints: 5, attemptId: 'x', attempt: 1 };
  assert.equal(rashi.canRerecord(graded), false);
  const redo = { ...graded, redo: true, redoNote: 'Slower' };
  assert.equal(rashi.canRerecord(redo), true); assert.equal(rashi.canSendAgain(redo), true);
  const pub = rashi.publicStatus(redo, null);
  assert.equal(pub.redo, true); assert.equal(pub.redoNote, 'Slower'); assert.equal(pub.canRerecord, true);
  const claimed = rashi.claim(redo, { attemptId: 'y', status: 'pending' });
  assert.equal(claimed.write.priorPoints, 5); assert.equal(claimed.write.redo, undefined);   // the new record has no redo
  assert.equal(fs.readFileSync('backend/functions/rashi-recording-core.cjs', 'utf8'), fs.readFileSync('backend/functions-staging/rashi-recording-core.cjs', 'utf8'));
  const [item] = alerts.fromRashi({ zayin: { ...pub, status: 'approved', reviewedAt: 100, letterMode: true, redoAt: 200 } }, null);
  assert.equal(item.redo, true); assert.equal(item.note, 'Slower');
  assert.equal(alerts.rashiSeen('zayin', { ...pub, status: 'approved', reviewedAt: 100, redoAt: 200 }, 1).value.sig, item.sig);
  const t = fs.readFileSync('rashi-letters/teacher.html', 'utf8');
  assert.match(t, /data-redo="1"/); assert.match(t, /redo:sendingRedo/);
  const fn = fs.readFileSync('backend/functions/student-rewards-auto-award.js', 'utf8');
  assert.match(fn, /wantRedo/); assert.match(fn, /redo?.?redo|.redo!==true|.redo===true/);
});

test('shared teacher helper: the note is cleaned and the message names what to record again', () => {
  const T = require('../shared/redo-teacher.js');
  assert.equal(T.cleanNote('  <b>Slower</b> please  '), 'bSlower/b please');
  assert.equal(T.cleanNote('x'.repeat(400)).length, 300);
  assert.equal(T.messageText('Perek 29 · Posuk 5', 'Slower'), '↩ Please record Perek 29 · Posuk 5 again. Slower');
  assert.equal(T.messageText('Perek 29 · Posuk 5', ''), '↩ Please record Perek 29 · Posuk 5 again.');
});

// ---- Redo WITHOUT a mark ("Send redo (no mark)")
test('redo with no mark: no points, status "redo", posuk reopens, sending again clears it', async () => {
  const s = setup(); await send(s, 'a1');
  const out = await grade(s, 'a1', { noMark: true, redo: true, redoNote: 'Slower please' });
  assert.equal(out.redo, true); assert.equal(out.points, 0); assert.equal(out.score, null); assert.equal(out.status, 'redo');
  assert.equal(s.balance(), -5);                      // only the send fee, nothing paid
  assert.equal(s.sub('a1').status, 'redo'); assert.equal(s.sub('a1').score, null); assert.equal(s.sub('a1').redoNote, 'Slower please');
  assert.equal(s.row().status, 'redo'); assert.equal(s.row().score, null); assert.equal(s.row().redo, true);
  assert.equal(await s.review.hasRedo({ studentId: SID, keys: [KEY] }), true);
  s.tick(1000);
  const r = await send(s, 'a2');                      // not blocked, normal fee
  assert.equal(r.pointsCharged, 5); assert.equal(s.sub('a1').redoResolvedAt > 0, true);
  await grade(s, 'a2', { points: 10 });
  assert.equal(s.balance(), -5 - 5 + 10);
});

test('noMark needs redo: a plain grade or a missing number is never treated as a no-mark redo', async () => {
  const s = setup(); await send(s, 'a1');
  const out = await grade(s, 'a1', { noMark: true });  // no redo flag: old behaviour (0/10)
  assert.equal(out.score, 0); assert.equal(s.sub('a1').status, 'retry');
});

test('a no-mark redo is refused once the recording has a mark; a mark can follow a no-mark redo', async () => {
  const s = setup(); await send(s, 'a1'); await grade(s, 'a1', { points: 6 });
  await assert.rejects(grade(s, 'a1', { noMark: true, redo: true }), /already has a mark/);
  const t = setup(); await send(t, 'a1'); await grade(t, 'a1', { noMark: true, redo: true });
  const out = await grade(t, 'a1', { points: 8, redo: true });
  assert.equal(out.score, 8); assert.equal(t.balance(), -5 + 8); assert.equal(t.sub('a1').status, 'scored');
});

test('alerts: a no-mark redo shows as "Redo" with its note, redos first, and unseen() drops what he has opened', () => {
  const subs = {
    a: { id: 'a', status: 'redo', redo: true, redoNote: 'Slower', gradedAt: 2000, redoAt: 2000, perek: 1, startPosuk: 6, endPosuk: 6, sefer: 'Bereishis' },
    b: { id: 'b', status: 'scored', score: 8, pointsAwarded: 8, gradedAt: 3000, perek: 1, startPosuk: 7, endPosuk: 7, sefer: 'Bereishis', teacherNote: 'Nice' },
    c: { id: 'c', status: 'pending', perek: 1, startPosuk: 8, endPosuk: 8 },
  };
  const items = alerts.fromPosuk(subs, null);
  assert.deepEqual(items.map(i => i.key).sort(), ['posuk_a', 'posuk_b']);
  const a = items.find(i => i.key === 'posuk_a');
  assert.equal(a.gradeText, 'Redo'); assert.equal(a.noMark, true); assert.equal(a.redo, true); assert.equal(a.note, 'Slower'); assert.equal(a.pointsText, '');
  const list = alerts.unseen(items, {}, 0);
  assert.deepEqual(list.map(i => i.key), ['posuk_a', 'posuk_b']);                 // redo first even though b is newer
  const store = { [a.key]: alerts.seenFromItem(a, 5000).value };
  assert.deepEqual(alerts.unseen(items, store, 0).map(i => i.key), ['posuk_b']);   // opened = gone
  assert.deepEqual(alerts.unseen(items, {}, 9999), []);                            // older than the first-run time
  const regraded = alerts.fromPosuk({ ...subs, b: { ...subs.b, gradedAt: 6000 } }, null).find(i => i.key === 'posuk_b');
  assert.deepEqual(alerts.unseen([regraded], { posuk_b: alerts.seenFromItem(items.find(i => i.key === 'posuk_b'), 5000).value }, 0).map(i => i.key), ['posuk_b']);   // graded again = new
  assert.equal(alerts.posukSeen(subs.a, 1).key, 'posuk_a');
});

test('page wiring: the no-mark button, the home banner and the top-of-page grades list', () => {
  const teacher = fs.readFileSync('record_pesukim/teacher.html', 'utf8'), student = fs.readFileSync('record_pesukim/student.html', 'utf8'), home = fs.readFileSync('grade-alerts.js', 'utf8');
  assert.match(teacher, /data-redonomark="1"[^>]*>Send redo \(no mark\)</);
  assert.match(teacher, /noMark: true, redo: true/);
  assert.match(teacher, /markingPicked\(card, s, null\)/);
  assert.match(student, /id="newGrades"/); assert.match(student, /Your grades are in!/); assert.match(student, /Try again/);
  assert.match(home, /Your grades are in!/); assert.match(home, /Core\.unseen\(/);
});
