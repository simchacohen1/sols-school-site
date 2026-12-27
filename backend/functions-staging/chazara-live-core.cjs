'use strict';
// Live Chazara points: POINTS_PER_MINUTE (3) points per completed minute of detected speaking in a session, for at
// most MAX_MINUTES_PER_DAY (20) paid minutes a school day (New York time), so at most MAX_POINTS_PER_DAY (60).
// Owner, 27 Dec 2026: 3 points a minute (5 minutes = 15). Only the rate changed: the minutes that pay, and every
// safeguard below, are as before. Each session keeps the points it was really paid (awardedPoints), so minutes paid
// at 1 point before the change still count as 1 (sessions without awardedPoints are 1 point a minute). Nothing is
// paid again or topped up for earlier minutes.
//
// The boy's own page listens with the Chayus Meter's sound detection and reports ONE number per session: the
// session's counted speaking seconds so far. It never sends sound. The server does not trust that number blindly,
// because anyone can call this function by hand:
//   * a session must be started first ("chazara-live-start"); its start time is the server's clock, and a session
//     can never count more seconds than have really passed since then;
//   * the day's total can only grow by the real time since the last report (from any tab or session), so two tabs
//     cannot count double;
//   * a session counts at most MAX_SESSION_SECONDS, and a day pays at most MAX_MINUTES_PER_DAY minutes;
//   * each minute pays once, under a fixed request id (chazaralive_<student>_<day>_<session>_M<n>), and the minute
//     is claimed in the record before it is paid, so retries, two tabs or a replayed request never pay twice.
// The points go through Student Rewards like the other automatic awards (a pointRequests entry plus rewardBalance),
// so teachers see them and can undo them from the normal history.
const SR = 'studentRewards';
const SOURCE = 'chazara-live';
const POINTS_PER_MINUTE = 3;
const MAX_MINUTES_PER_DAY = 20;
const MAX_POINTS_PER_DAY = MAX_MINUTES_PER_DAY * POINTS_PER_MINUTE;
const MAX_SESSION_SECONDS = 20 * 60 + 30;
const MAX_SESSION_WALL_MS = 3 * 60 * 60 * 1000;
const MAX_SESSIONS_PER_DAY = 40;
const MAX_ELAPSED_SECONDS = 300;
const SLACK_SECONDS = 4;

function nyDay(ms) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
const safeId = value => String(value || '').replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 100);
const validSession = value => typeof value === 'string' && /^[A-Za-z0-9_-]{6,40}$/.test(value);
const requestIdFor = (studentId, day, sessionId, minute) => `chazaralive_${safeId(studentId)}_${day}_${sessionId}_M${minute}`;
const dayPath = (studentId, day) => `${SR}/chazaraLive/${safeId(studentId)}/${day}`;
const round1 = n => Math.round(n * 10) / 10;
const whole = v => Math.max(0, Math.floor(Number(v) || 0));
// Minutes paid today (the daily limit counts these).
const paidToday = record => Object.values((record && record.sessions) || {}).reduce((sum, s) => sum + whole(s && s.awardedMinutes), 0);
// Points a session really paid: awardedPoints, or 1 a minute for sessions paid before 27 Dec 2026.
const sessionPointsOf = s => (s && Number.isFinite(Number(s.awardedPoints)) && s.awardedPoints !== null) ? whole(s.awardedPoints) : whole(s && s.awardedMinutes);
const pointsToday = record => Object.values((record && record.sessions) || {}).reduce((sum, s) => sum + sessionPointsOf(s), 0);

function summary(record, sessionId) {
  const s = sessionId && record && record.sessions ? record.sessions[sessionId] : null;
  return {
    dayCountedSeconds: round1(Math.max(0, Number(record && record.countedSeconds) || 0)),
    dayPoints: pointsToday(record),
    dayMinutesPaid: paidToday(record),
    maxPoints: MAX_POINTS_PER_DAY,
    maxMinutes: MAX_MINUTES_PER_DAY,
    pointsPerMinute: POINTS_PER_MINUTE,
    sessionCountedSeconds: s ? round1(Number(s.countedSeconds) || 0) : 0,
    sessionPoints: sessionPointsOf(s),
    sessionMinutesPaid: s ? whole(s.awardedMinutes) : 0
  };
}

// Registers a new session (idempotent: starting the same session again changes nothing).
async function start({ store, studentId, sessionId, nowMs = Date.now(), enabled = true }) {
  if (!studentId) return { ok: false, status: 400, error: 'Missing student.' };
  if (!validSession(sessionId)) return { ok: false, status: 400, error: 'Invalid session.' };
  const day = nyDay(nowMs);
  if (enabled === false) return { ok: true, paused: true, day, ...summary(null) };
  let refused = '';
  await store.tx(dayPath(studentId, day), cur => {
    const record = cur && typeof cur === 'object' ? cur : {};
    const sessions = record.sessions || {};
    // "No change" returns the value as it is (never undefined): the first pass of a server transaction can see an
    // empty value before the real one arrives, and undefined would end the transaction on that wrong value.
    if (sessions[sessionId]) { refused = ''; return cur; }
    if (Object.keys(sessions).length >= MAX_SESSIONS_PER_DAY) { refused = 'That is enough Chazara sessions for today.'; return cur; }
    refused = '';
    return { ...record, sessions: { ...sessions, [sessionId]: { startedAt: nowMs, countedSeconds: 0, awardedMinutes: 0 } } };
  });
  if (refused) return { ok: false, status: 429, error: refused };
  const record = await store.get(dayPath(studentId, day));
  return { ok: true, day, ...summary(record, sessionId) };
}

// Records the session's counted seconds and pays any newly completed minutes.
//   store.tx(path, fn) -> RTDB-style transaction; store.get(path) -> value
//   award({requestId, minute, points, day, sessionId}) -> {ok, newlyAwarded?}   (pays `points`, idempotent by requestId)
// noRewardRow: no Student Rewards row for this boy yet. His time is saved; the minutes wait unpaid and are paid by a
// later report of the same session once a row exists.
async function report({ store, award, studentId, sessionId, reportedSeconds, nowMs = Date.now(), enabled = true, noRewardRow = false }) {
  if (!studentId) return { ok: false, status: 400, error: 'Missing student.' };
  if (!validSession(sessionId)) return { ok: false, status: 400, error: 'Invalid session.' };
  const claimed = Number(reportedSeconds);
  if (!Number.isFinite(claimed) || claimed < 0) return { ok: false, status: 400, error: 'Invalid Chazara time.' };
  const day = nyDay(nowMs);
  if (enabled === false) return { ok: true, paused: true, day, ...summary(null), newlyAwarded: 0 };
  const path = dayPath(studentId, day);
  let problem = '', accepted = 0;
  await store.tx(path, cur => {
    const record = cur && typeof cur === 'object' ? cur : null;
    const session = record && record.sessions && record.sessions[sessionId];
    if (!session) { problem = 'start'; return cur === undefined ? null : cur; }
    const startedAt = Number(session.startedAt) || nowMs;
    if (nowMs - startedAt > MAX_SESSION_WALL_MS) { problem = 'old'; return cur; }
    problem = '';
    const have = Math.max(0, Number(session.countedSeconds) || 0);
    const target = Math.min(MAX_SESSION_SECONDS, claimed);
    const sinceStart = Math.max(0, (nowMs - startedAt) / 1000) + SLACK_SECONDS - have;
    const sinceLast = Number.isFinite(record.lastAt) ? Math.min(MAX_ELAPSED_SECONDS, Math.max(0, (nowMs - record.lastAt) / 1000)) + SLACK_SECONDS : Infinity;
    const gain = Math.max(0, Math.min(target - have, sinceStart, sinceLast));
    accepted = gain;
    return {
      ...record,
      countedSeconds: round1((Number(record.countedSeconds) || 0) + gain),
      lastAt: gain > 0 ? nowMs : (Number.isFinite(record.lastAt) ? record.lastAt : nowMs),
      sessions: { ...record.sessions, [sessionId]: { ...session, countedSeconds: round1(have + gain), lastAt: nowMs } }
    };
  });
  if (problem === 'start') return { ok: false, status: 409, error: 'This Chazara session was not started. Please start again.' };
  if (problem === 'old') return { ok: false, status: 409, error: 'This Chazara session has ended. Please start a new one.' };
  let newlyAwarded = 0, awardError = null, capped = false;
  if (!noRewardRow) {
    for (let guard = 0; guard < 40; guard++) {
      // Claim the next minute in the record first, so two reports at once can never pay the same minute or pass the cap.
      let minute = 0, why = '';
      await store.tx(path, cur => {
        const s = cur && cur.sessions && cur.sessions[sessionId];
        if (!s) { why = 'none'; return cur === undefined ? null : cur; }
        const paid = Math.max(0, Math.floor(Number(s.awardedMinutes) || 0));
        const done = Math.floor((Number(s.countedSeconds) || 0) / 60);
        if (paid >= done) { why = 'none'; return cur; }
        if (paidToday(cur) >= MAX_MINUTES_PER_DAY) { why = 'cap'; return cur; }
        why = ''; minute = paid + 1;
        return { ...cur, sessions: { ...cur.sessions, [sessionId]: { ...s, awardedMinutes: minute, awardedPoints: sessionPointsOf(s) + POINTS_PER_MINUTE } } };
      });
      if (why === 'cap') { capped = true; break; }
      if (why || !minute) break;
      const result = await award({ requestId: requestIdFor(studentId, day, sessionId, minute), minute, points: POINTS_PER_MINUTE, day, sessionId });
      if (!result || !result.ok) {
        awardError = (result && result.error) || 'Could not add the Chazara point.';
        // Give the minute back so the next report pays it.
        await store.tx(path, cur => {
          const s = cur && cur.sessions && cur.sessions[sessionId];
          if (!s || Number(s.awardedMinutes) !== minute) return cur === undefined ? null : cur;
          return { ...cur, sessions: { ...cur.sessions, [sessionId]: { ...s, awardedMinutes: minute - 1, awardedPoints: Math.max(0, sessionPointsOf(s) - POINTS_PER_MINUTE) } } };
        });
        break;
      }
      if (result.newlyAwarded !== false) newlyAwarded += 1;
    }
  }
  const record = await store.get(path);
  return {
    ok: true, day, ...summary(record, sessionId), newlyAwarded, acceptedGainSeconds: round1(accepted),
    ...(capped ? { capped: true } : {}),
    ...(awardError ? { awardError } : {}),
    ...(noRewardRow ? { pointsNotSetUp: true } : {})
  };
}

// The school week (Sunday to Saturday, New York) holding nowMs, as YYYY-MM-DD keys, Sunday first.
function weekDays(nowMs) {
  const [y, m, d] = nyDay(nowMs).split('-').map(Number);
  const today = new Date(Date.UTC(y, m - 1, d));
  const sunday = new Date(Date.UTC(y, m - 1, d - today.getUTCDay()));
  return Array.from({ length: 7 }, (_, i) => new Date(sunday.getTime() + i * 86400000).toISOString().slice(0, 10));
}

// Read only, for the teacher: each boy's cycle (size, place, round) and this week's minutes and points.
async function classWeek({ get, students, nowMs = Date.now() }) {
  const days = weekDays(nowMs);
  const ids = Object.keys(students || {}).filter(id => /^[A-Za-z0-9_-]{1,100}$/.test(id)).slice(0, 300);
  const out = {};
  await Promise.all(ids.map(async id => {
    const [rows, cycle] = await Promise.all([get(`${SR}/chazaraLive/${safeId(id)}`), get(`posukPractice/chazara/students/${id}/cycle`)]);
    let seconds = 0, points = 0, sessions = 0;
    const byDay = {};
    for (const day of days) {
      const r = rows && rows[day];
      if (!r || typeof r !== 'object') continue;
      const s = Math.max(0, Number(r.countedSeconds) || 0), p = pointsToday(r), n = Object.keys(r.sessions || {}).length;
      seconds += s; points += p; sessions += n;
      byDay[day] = { minutes: Math.round(s / 6) / 10, points: p, sessions: n };
    }
    const items = (cycle && cycle.items) || {};
    const keys = Object.keys(items).sort((a, b) => order(a) - order(b));
    // Pesukim reviewed (ticked after his sessions: cycle and extra practice), from his own cycle record's log.
    const log = (cycle && cycle.log && typeof cycle.log === 'object') ? cycle.log : {};
    const count = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);
    const counts = {};
    for (const [key, n] of Object.entries(log.counts || {})) if (Number.isFinite(order(key)) && count(n)) counts[key] = count(n);
    for (const key of keys) if (count(items[key] && items[key].reviews) > (counts[key] || 0)) counts[key] = count(items[key].reviews);
    const countKeys = Object.keys(counts).sort((a, b) => order(a) - order(b)).slice(0, 600);
    const reviewsWeek = days.reduce((sum, d) => sum + count(log.days && log.days[d]), 0);
    const reviewsTotal = Math.max(count(log.total), Object.values(counts).reduce((a, b) => a + b, 0));
    const next = cycle && typeof cycle.next === 'string' && items[cycle.next] ? cycle.next : (keys[0] || null);
    out[id] = {
      name: String((students[id] && students[id].name) || id),
      cycleSize: keys.length, place: next ? keys.indexOf(next) : 0, next, round: Math.max(1, Math.floor(Number(cycle && cycle.round) || 1)),
      weekMinutes: Math.round(seconds / 6) / 10, weekPoints: points, weekSessions: sessions, days: byDay,
      reviewsWeek, reviewsTotal, reviewCounts: Object.fromEntries(countKeys.map(k => [k, counts[k]]))
    };
  }));
  return { days, maxPointsPerDay: MAX_POINTS_PER_DAY, maxMinutesPerDay: MAX_MINUTES_PER_DAY, pointsPerMinute: POINTS_PER_MINUTE, students: out };
}
const SEFER_ORDER = ['Bereishis', 'Shemos', 'Vayikra', 'Bamidbar', 'Devarim'];
function order(key) {
  const m = /^([A-Za-z]+)_(\d+)_(\d+)$/.exec(String(key));
  return m ? SEFER_ORDER.indexOf(m[1]) * 1000000 + Number(m[2]) * 1000 + Number(m[3]) : Infinity;
}

module.exports = { start, report, classWeek, weekDays, nyDay, requestIdFor, validSession, paidToday, pointsToday, sessionPointsOf, SOURCE, POINTS_PER_MINUTE, MAX_MINUTES_PER_DAY, MAX_POINTS_PER_DAY, MAX_SESSION_SECONDS, MAX_SESSIONS_PER_DAY, SLACK_SECONDS };
