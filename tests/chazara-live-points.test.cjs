'use strict';
// Live Chazara points on the server (backend/functions/chazara-live-core.cjs): 3 points per completed minute of
// detected speaking (owner, 27 Dec 2026; it was 1), paid only by the server, never more than real time allows, never
// twice, at most 20 paid minutes a day. Minutes paid before the change keep their 1 point.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../backend/functions/chazara-live-core.cjs');
const { toolForSource } = require('../backend/functions/student-practice-auth.cjs');

function memoryStore() {
  const data = {};
  const copy = v => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  const get = async p => (p in data ? copy(data[p]) : null);
  // Like the server SDK: the first pass may see null even when a value exists; returning a value retries with the real one.
  const tx = async (p, fn) => {
    if (p in data) { const first = fn(null); if (first === undefined) return { committed: false }; }
    const next = fn(p in data ? copy(data[p]) : null);
    if (next === undefined) return { committed: false };
    if (next === null) delete data[p]; else data[p] = copy(next);
    return { committed: true };
  };
  return { data, get, tx };
}
function awarder(paid = [], { failOn, amounts } = {}) {
  return async ({ requestId, minute, points }) => {
    if (failOn && failOn(minute)) return { ok: false, error: 'balance busy' };
    const already = paid.includes(requestId);
    if (!already) { paid.push(requestId); if (amounts) amounts.push(points); }
    return { ok: true, newlyAwarded: !already };
  };
}
const T0 = Date.parse('2026-12-10T19:00:00Z'); // 2pm New York
const S = 1000;
const SID = 'test_student_alef1', SES = 'sessionAAAA1', SES2 = 'sessionBBBB2';

test('source chazara-live is gated by the Chazara tool (closed by default like the Chazara page)', () => {
  assert.equal(toolForSource(core.SOURCE), 'chazara');
});

test('a session must be started first; then 3 points per completed minute', async () => {
  const store = memoryStore(), paid = [];
  let r = await core.report({ store, award: awarder(paid), studentId: SID, sessionId: SES, reportedSeconds: 30, nowMs: T0 });
  assert.equal(r.ok, false); assert.equal(r.status, 409);
  assert.equal((await core.start({ store, studentId: SID, sessionId: SES, nowMs: T0 })).ok, true);
  r = await core.report({ store, award: awarder(paid), studentId: SID, sessionId: SES, reportedSeconds: 59, nowMs: T0 + 60 * S });
  assert.equal(r.sessionPoints, 0); assert.equal(paid.length, 0);
  r = await core.report({ store, award: awarder(paid), studentId: SID, sessionId: SES, reportedSeconds: 125, nowMs: T0 + 130 * S });
  assert.equal(r.sessionPoints, 6); assert.equal(r.sessionMinutesPaid, 2); assert.equal(r.newlyAwarded, 2); assert.equal(paid.length, 2);
  assert.deepEqual(paid, [core.requestIdFor(SID, '2026-12-10', SES, 1), core.requestIdFor(SID, '2026-12-10', SES, 2)]);
});

test('never more counted time than really passed since the session started', async () => {
  const store = memoryStore(), paid = [];
  await core.start({ store, studentId: SID, sessionId: SES, nowMs: T0 });
  const r = await core.report({ store, award: awarder(paid), studentId: SID, sessionId: SES, reportedSeconds: 600, nowMs: T0 + 30 * S });
  assert.ok(r.sessionCountedSeconds <= 30 + core.SLACK_SECONDS, 'capped at real time');
  assert.equal(r.sessionPoints, 0);
});

test('replaying the same report pays nothing more', async () => {
  const store = memoryStore(), paid = [];
  await core.start({ store, studentId: SID, sessionId: SES, nowMs: T0 });
  await core.report({ store, award: awarder(paid), studentId: SID, sessionId: SES, reportedSeconds: 61, nowMs: T0 + 70 * S });
  const again = await core.report({ store, award: awarder(paid), studentId: SID, sessionId: SES, reportedSeconds: 61, nowMs: T0 + 75 * S });
  assert.equal(again.sessionPoints, 3); assert.equal(again.newlyAwarded, 0); assert.equal(paid.length, 1);
});

test('two tabs at once cannot count double time', async () => {
  const store = memoryStore(), paid = [];
  await core.start({ store, studentId: SID, sessionId: SES, nowMs: T0 });
  await core.start({ store, studentId: SID, sessionId: SES2, nowMs: T0 });
  for (let t = 20; t <= 120; t += 20) {
    await core.report({ store, award: awarder(paid), studentId: SID, sessionId: SES, reportedSeconds: t, nowMs: T0 + t * S });
    await core.report({ store, award: awarder(paid), studentId: SID, sessionId: SES2, reportedSeconds: t, nowMs: T0 + t * S + 10 });
  }
  const day = store.data[`studentRewards/chazaraLive/${SID}/2026-12-10`];
  assert.ok(day.countedSeconds <= 120 + 6 * 2 * core.SLACK_SECONDS + 1, 'day total ~ real time, not double: ' + day.countedSeconds);
});

test('the day pays at most MAX_MINUTES_PER_DAY minutes (20 = 60 points), across sessions', async () => {
  const store = memoryStore(), paid = [];
  let now = T0;
  for (let n = 0; n < 3; n++) {
    const ses = 'sessionCAP' + n;
    await core.start({ store, studentId: SID, sessionId: ses, nowMs: now });
    for (let s = 20; s <= 20 * 60; s += 20) { now += 20 * S; await core.report({ store, award: awarder(paid), studentId: SID, sessionId: ses, reportedSeconds: s, nowMs: now }); }
  }
  assert.equal(core.MAX_MINUTES_PER_DAY, 20); assert.equal(core.MAX_POINTS_PER_DAY, 60);
  assert.equal(paid.length, core.MAX_MINUTES_PER_DAY);
  const r = await core.report({ store, award: awarder(paid), studentId: SID, sessionId: 'sessionCAP2', reportedSeconds: 1200, nowMs: now + S });
  assert.equal(r.dayPoints, core.MAX_POINTS_PER_DAY); assert.equal(r.dayMinutesPaid, 20); assert.equal(r.capped, true);
});

test('a session counts at most its limit', async () => {
  const store = memoryStore(), paid = [];
  await core.start({ store, studentId: SID, sessionId: SES, nowMs: T0 });
  let now = T0;
  for (let s = 20; s <= 40 * 60; s += 20) { now += 20 * S; await core.report({ store, award: awarder(paid), studentId: SID, sessionId: SES, reportedSeconds: s, nowMs: now }); }
  const r = await core.report({ store, award: awarder(paid), studentId: SID, sessionId: SES, reportedSeconds: 9999, nowMs: now + 20 * S });
  assert.ok(r.sessionCountedSeconds <= core.MAX_SESSION_SECONDS);
});

test('a failed payment gives the minute back, and the next report pays it', async () => {
  const store = memoryStore(), paid = [];
  await core.start({ store, studentId: SID, sessionId: SES, nowMs: T0 });
  let r = await core.report({ store, award: awarder(paid, { failOn: () => true }), studentId: SID, sessionId: SES, reportedSeconds: 61, nowMs: T0 + 65 * S });
  assert.equal(r.sessionPoints, 0); assert.ok(r.awardError);
  assert.equal(store.data[`studentRewards/chazaraLive/${SID}/2026-12-10`].sessions[SES].awardedPoints, 0, 'the 3 points are given back too');
  r = await core.report({ store, award: awarder(paid), studentId: SID, sessionId: SES, reportedSeconds: 62, nowMs: T0 + 66 * S });
  assert.equal(r.sessionPoints, 3); assert.equal(paid.length, 1);
});

test('no Student Rewards row: time is saved, points wait', async () => {
  const store = memoryStore(), paid = [];
  await core.start({ store, studentId: SID, sessionId: SES, nowMs: T0 });
  let r = await core.report({ store, award: awarder(paid), studentId: SID, sessionId: SES, reportedSeconds: 61, nowMs: T0 + 65 * S, noRewardRow: true });
  assert.equal(r.pointsNotSetUp, true); assert.equal(r.sessionPoints, 0); assert.ok(r.sessionCountedSeconds >= 61);
  r = await core.report({ store, award: awarder(paid), studentId: SID, sessionId: SES, reportedSeconds: 61, nowMs: T0 + 70 * S });
  assert.equal(r.sessionPoints, 3);
});

test('the off-switch records and pays nothing', async () => {
  const store = memoryStore(), paid = [];
  assert.equal((await core.start({ store, studentId: SID, sessionId: SES, nowMs: T0, enabled: false })).paused, true);
  const r = await core.report({ store, award: awarder(paid), studentId: SID, sessionId: SES, reportedSeconds: 61, nowMs: T0 + 65 * S, enabled: false });
  assert.equal(r.paused, true); assert.equal(paid.length, 0); assert.deepEqual(store.data, {});
});

test('bad input is refused', async () => {
  const store = memoryStore();
  assert.equal((await core.start({ store, studentId: SID, sessionId: 'x', nowMs: T0 })).ok, false);
  await core.start({ store, studentId: SID, sessionId: SES, nowMs: T0 });
  assert.equal((await core.report({ store, award: awarder(), studentId: SID, sessionId: SES, reportedSeconds: -1, nowMs: T0 })).ok, false);
  assert.equal((await core.report({ store, award: awarder(), studentId: SID, sessionId: SES, reportedSeconds: 'abc', nowMs: T0 })).ok, false);
});

test('teacher week: cycle size, place, minutes and points for Sunday to Saturday', async () => {
  const days = core.weekDays(T0);
  assert.deepEqual([days[0], days[6]], ['2026-12-06', '2026-12-12']);
  const db = {
    [`studentRewards/chazaraLive/${SID}`]: {
      '2026-12-10': { countedSeconds: 185, sessions: { a: { awardedMinutes: 3, awardedPoints: 9 } } },
      '2026-12-08': { countedSeconds: 60, sessions: { b: { awardedMinutes: 1 } } },
      '2026-12-01': { countedSeconds: 900, sessions: { c: { awardedMinutes: 15 } } }
    },
    [`posukPractice/chazara/students/${SID}/cycle`]: { items: { Bereishis_1_1: {}, Bereishis_1_2: {}, Bereishis_1_3: {} }, next: 'Bereishis_1_3', round: 2 }
  };
  const out = await core.classWeek({ get: async p => db[p] || null, students: { [SID]: { name: 'Test Student A1' }, other_boy: { name: 'B' } }, nowMs: T0 });
  const me = out.students[SID];
  assert.equal(me.cycleSize, 3); assert.equal(me.place, 2); assert.equal(me.next, 'Bereishis_1_3'); assert.equal(me.round, 2);
  // 3 minutes at 3 points (9) + 1 minute paid before the change at 1 point (1) = 10.
  assert.equal(me.weekPoints, 10); assert.equal(me.weekMinutes, 4.1);
  assert.equal(me.days['2026-12-10'].points, 9); assert.equal(me.days['2026-12-08'].points, 1);
  assert.equal(out.pointsPerMinute, 3); assert.equal(out.maxMinutesPerDay, 20); assert.equal(out.maxPointsPerDay, 60);
  assert.equal(out.students.other_boy.cycleSize, 0); assert.equal(out.students.other_boy.weekPoints, 0);
});

test('live and staging server copies are the same and route the new actions', () => {
  const root = path.join(__dirname, '..');
  const live = fs.readFileSync(path.join(root, 'backend/functions/chazara-live-core.cjs'), 'utf8');
  assert.equal(fs.readFileSync(path.join(root, 'backend/functions-staging/chazara-live-core.cjs'), 'utf8'), live);
  for (const f of ['backend/functions/student-rewards-auto-award.js', 'backend/functions-staging/student-rewards-auto-award.js']) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    assert.match(src, /action==="chazara-live-start"\|\|action==="chazara-live-report"/, f);
    assert.match(src, /requirePracticeStudent\(req,chazaraLive\.SOURCE\)/, f);
    assert.match(src, /'chazara-live-class-week'/, f);
    assert.match(src, /chazaraLivePointsEnabled/, f);
  }
});

test('teacher report: pesukim reviewed this week and all-time, and how many times each pasuk (from the boy\'s cycle log)', async () => {
  const T = Date.UTC(2026, 11, 10, 18); // Thursday 10 Dec 2026, New York afternoon
  const db = {
    'posukPractice/chazara/students/boy1/cycle': {
      items: { Bereishis_1_1: { reviews: 2 }, Bereishis_1_2: {} },
      log: { counts: { Bereishis_1_1: 5, Bereishis_1_3: 2, bad_key: 9 }, days: { '2026-12-07': 3, '2026-12-10': 4, '2026-12-01': 6 }, total: 13 }
    },
    // Before the log existed: counts saved only on the pasuk.
    'posukPractice/chazara/students/boy2/cycle': { items: { Bereishis_2_1: { reviews: 3 } } }
  };
  const out = await core.classWeek({ get: async p => db[p] || null, students: { boy1: { name: 'A' }, boy2: { name: 'B' }, boy3: { name: 'C' } }, nowMs: T });
  const a = out.students.boy1;
  assert.equal(a.reviewsWeek, 7, 'Sun 6 Dec to Sat 12 Dec only');
  assert.equal(a.reviewsTotal, 13);
  assert.deepEqual(a.reviewCounts, { Bereishis_1_1: 5, Bereishis_1_3: 2 }, 'kept after a pasuk left his cycle; bad keys dropped');
  assert.deepEqual(out.students.boy2.reviewCounts, { Bereishis_2_1: 3 });
  assert.equal(out.students.boy2.reviewsTotal, 3);
  assert.equal(out.students.boy3.reviewsTotal, 0);
  assert.equal(out.students.boy3.reviewsWeek, 0);
});

// ---- 3 points a minute (owner, 27 Dec 2026) ----
async function speak(store, paid, amounts, sessionId, seconds, startMs) {
  await core.start({ store, studentId: SID, sessionId, nowMs: startMs });
  let r; for (let t = 20; t <= seconds; t += 20) r = await core.report({ store, award: awarder(paid, { amounts }), studentId: SID, sessionId, reportedSeconds: t, nowMs: startMs + t * S });
  return r;
}

test('3 points a minute: 1 minute of reading aloud = 3 points, 5 minutes = 15', async () => {
  let store = memoryStore(), paid = [], amounts = [];
  let r = await speak(store, paid, amounts, 'sessionONE01', 60, T0);
  assert.equal(r.sessionPoints, 3); assert.equal(r.dayPoints, 3); assert.equal(r.pointsPerMinute, 3);
  assert.deepEqual(amounts, [3]);
  store = memoryStore(); paid = []; amounts = [];
  r = await speak(store, paid, amounts, 'sessionFIVE5', 300, T0);
  assert.equal(r.sessionPoints, 15); assert.equal(r.dayPoints, 15); assert.equal(r.sessionMinutesPaid, 5);
  assert.deepEqual(amounts, [3, 3, 3, 3, 3], 'one payment of 3 per minute, never one big payment');
  assert.deepEqual(paid, [1, 2, 3, 4, 5].map(m => core.requestIdFor(SID, '2026-12-10', 'sessionFIVE5', m)), 'the same request ids as before: one per minute');
  // 4 min 59 s is still 4 minutes: 12 points, nothing for the part minute.
  store = memoryStore(); paid = []; amounts = [];
  await core.start({ store, studentId: SID, sessionId: 'sessionPART1', nowMs: T0 });
  for (let t = 20; t <= 280; t += 20) await core.report({ store, award: awarder(paid, { amounts }), studentId: SID, sessionId: 'sessionPART1', reportedSeconds: t, nowMs: T0 + t * S });
  r = await core.report({ store, award: awarder(paid, { amounts }), studentId: SID, sessionId: 'sessionPART1', reportedSeconds: 299, nowMs: T0 + 299 * S });
  assert.equal(r.sessionPoints, 12);
});

test('3 points a minute: silence or clicking pays nothing; a replay pays nothing more', async () => {
  const store = memoryStore(), paid = [], amounts = [];
  await core.start({ store, studentId: SID, sessionId: SES, nowMs: T0 });
  // Silent for 5 minutes: the page reports 0 counted seconds, again and again.
  let r; for (let t = 20; t <= 300; t += 20) r = await core.report({ store, award: awarder(paid, { amounts }), studentId: SID, sessionId: SES, reportedSeconds: 0, nowMs: T0 + t * S });
  assert.equal(r.sessionPoints, 0); assert.deepEqual(amounts, []);
  // A made-up report of 10 minutes 20 seconds after start pays for at most the real time (0 minutes).
  const store2 = memoryStore();
  await core.start({ store: store2, studentId: SID, sessionId: SES, nowMs: T0 });
  r = await core.report({ store: store2, award: awarder(paid, { amounts }), studentId: SID, sessionId: SES, reportedSeconds: 600, nowMs: T0 + 20 * S });
  assert.equal(r.sessionPoints, 0);
  r = await core.report({ store: store2, award: awarder(paid, { amounts }), studentId: SID, sessionId: SES, reportedSeconds: 600, nowMs: T0 + 20 * S });
  assert.equal(r.sessionPoints, 0);
});

test('3 points a minute: minutes paid before the change keep 1 point; nothing is paid again or topped up', async () => {
  const store = memoryStore(), paid = [], amounts = [];
  const path = `studentRewards/chazaraLive/${SID}/2026-12-10`;
  // Earlier today, before the change: one finished session of 10 paid minutes (10 points), and one still going with 2.
  store.data[path] = { countedSeconds: 720, lastAt: T0 - 3600 * S, sessions: {
    old10: { startedAt: T0 - 7200 * S, countedSeconds: 600, awardedMinutes: 10, lastAt: T0 - 6600 * S },
    sessionGOING: { startedAt: T0 - 150 * S, countedSeconds: 125, awardedMinutes: 2, lastAt: T0 - 5 * S } } };
  let r = await core.report({ store, award: awarder(paid, { amounts }), studentId: SID, sessionId: 'sessionGOING', reportedSeconds: 125, nowMs: T0 });
  assert.equal(r.sessionPoints, 2, 'his 2 old minutes stay 2 points'); assert.equal(r.dayPoints, 12); assert.deepEqual(amounts, []);
  r = await core.report({ store, award: awarder(paid, { amounts }), studentId: SID, sessionId: 'sessionGOING', reportedSeconds: 185, nowMs: T0 + 60 * S });
  assert.equal(r.sessionPoints, 5, 'minute 3 pays 3: 2 + 3'); assert.equal(r.dayPoints, 15); assert.deepEqual(amounts, [3]);
  assert.deepEqual(paid, [core.requestIdFor(SID, '2026-12-10', 'sessionGOING', 3)], 'minutes 1 and 2 are never paid again');
  // The day limit still counts minutes: 10 + 3 paid, so 7 more minutes, then nothing.
  let now = T0 + 60 * S;
  for (let t = 200; t <= 1230; t += 20) { now += 20 * S; r = await core.report({ store, award: awarder(paid, { amounts }), studentId: SID, sessionId: 'sessionGOING', reportedSeconds: t, nowMs: now }); }
  assert.equal(r.dayMinutesPaid, 20); assert.equal(r.capped, true);
  assert.equal(r.dayPoints, 10 + 2 + 8 * 3, 'old minutes at 1, new minutes at 3');
});

test('both server copies pay the core\'s points per minute, not a fixed 1', () => {
  for (const f of ['backend/functions/student-rewards-auto-award.js', 'backend/functions-staging/student-rewards-auto-award.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const handler = src.slice(src.indexOf('async function chazaraLivePoints'), src.indexOf('async function chazaraLivePoints') + 2000);
    assert.match(handler, /award:\(\{requestId,minute,points,day\}\)=>awardMilestoneImmediately\(\{/, f);
    assert.match(handler, /amount:points,/, f);
    assert.doesNotMatch(handler, /amount:1,/, f);
  }
  assert.equal(fs.readFileSync(path.join(__dirname, '../backend/functions/chazara-live-core.cjs'), 'utf8'), fs.readFileSync(path.join(__dirname, '../backend/functions-staging/chazara-live-core.cjs'), 'utf8'));
});
