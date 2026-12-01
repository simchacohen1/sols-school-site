/* Shorashim teacher dashboard: one counting method for the student page and the teacher page.
   Pure logic (no DOM, no Firebase) so it can be tested.

   "Learned words" are the student's learned cards that are real, visible words (not hidden, and teacher-approved when the
   word is uncommon), merged when the same Hebrew word with the same meaning is in more than one list. That is exactly the
   rule the student page uses (app.js isStudentAvailable + ShorashimMastery.learnedGroups).

   Some numbers need history that older records do not have, so the student page now keeps a small  rec.stats  block:
     stats.daily   { 'YYYY-MM-DD': { a: answers, r: right answers, s: active seconds } }   (last 60 days)
     stats.miss    { itemKey: wrong answers }      stats.tries { itemKey: all answers }
     stats.masteredAt { itemKey: time the word became mastered }
   Anything built from stats (accuracy, trouble words, time this week, daily chart, mastered this week) only covers the time
   since the student page started keeping it.

   For the Class tab's Today / This week / All time filter the page also keeps, per day:
     stats.daily[day].st = { stageId: times }   the activities he did that day
     stats.daily[day].w  = [ itemKey ]          the words he practised that day (kept for 8 days)
     stats.masteredV2    { itemKey: time }      when the word reached the 5-different-activities rule
   and the whole record carries  rec.presence = { at, act }  so the teacher can see who is in Shorashim right now. */
(function (root, factory) {
  const M = typeof module === 'object' && module.exports ? require('./mastery-core.js') : root.ShorashimMastery;
  const api = factory(M);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimClass = api;
})(typeof window !== 'undefined' ? window : globalThis, function (M) {
  'use strict';
  const DAY = 86400000, INACTIVE_DAYS = 3, TROUBLE_MIN_MISSES = 2, MAX_DAILY_DAYS = 60, WORD_DAYS = 8, PRESENCE_MS = 3 * 60000;

  /* Test and demo accounts never show on the teacher's class page or in its totals. */
  const TEST_ACCOUNTS = ['moshe', 'simcha cohen', 'simcha cohen demo', 'shazak'];
  const nameKey = s => String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  const isTestAccount = (id, rec) => TEST_ACCOUNTS.includes(nameKey(rec && rec.name)) || TEST_ACCOUNTS.includes(nameKey(id));

  /* ---------- the one rule for "a word that counts" ---------- */
  const commonnessOf = item => { const n = Number(item && (item.commonness != null ? item.commonness : item.commonnessScore != null ? item.commonnessScore : item.frequency)); return Number.isFinite(n) ? Math.max(1, Math.min(10, Math.round(n))) : null; };
  const isTeacherApproved = item => { const score = commonnessOf(item); return !score || score >= 6 || (item && item.teacherApproved === true) || (item && item.approved === true); };
  const isAvailable = item => !!item && !item.hidden && isTeacherApproved(item);

  function groupsOf(rec, resolve, track) {
    return M.learnedGroups(rec || {}, k => { const it = resolve(k); return isAvailable(it) ? it : null; }, track || 'shorashim');
  }

  /* ---------- dates ---------- */
  const pad = n => String(n).padStart(2, '0');
  const dayKey = ts => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const startOfDay = ts => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
  // The school week starts on Sunday.
  const startOfWeek = ts => { const d = new Date(startOfDay(ts)); d.setDate(d.getDate() - d.getDay()); return d.getTime(); };
  const daysSince = (ts, now) => ts ? Math.max(0, Math.floor((startOfDay(now) - startOfDay(ts)) / DAY)) : null;

  const statsOf = rec => (rec && rec.stats && typeof rec.stats === 'object') ? rec.stats : {};
  const dailyOf = rec => statsOf(rec).daily || {};
  const hasStats = rec => Object.keys(dailyOf(rec)).length > 0;

  /* ---------- one boy ---------- */
  function categorize(rec, groups) {
    const rows = groups.map(g => ({ g, p: M.groupProgress(rec, g), front: g.front || '', english: g.english || '' }));
    return {
      rows,
      mastered: rows.filter(r => r.p.mastered).sort((a, b) => b.p.last - a.p.last),
      almost: rows.filter(r => !r.p.mastered && r.p.started).sort((a, b) => b.p.done - a.p.done || b.p.last - a.p.last),
      fresh: rows.filter(r => !r.p.mastered && !r.p.started).sort((a, b) => b.p.learnedAt - a.p.learnedAt)
    };
  }

  function weekTotals(rec, now) {
    const from = startOfWeek(now), d = dailyOf(rec); let seconds = 0, answers = 0;
    Object.keys(d).forEach(k => { const t = new Date(k + 'T12:00:00').getTime(); if (t >= from) { seconds += Number(d[k].s) || 0; answers += Number(d[k].a) || 0; } });
    return { seconds, answers };
  }

  /* Accuracy over the last 14 days of recorded answers (null when there are none). */
  function accuracy(rec, now) {
    const from = startOfDay(now) - 13 * DAY, d = dailyOf(rec); let a = 0, r = 0;
    Object.keys(d).forEach(k => { const t = new Date(k + 'T12:00:00').getTime(); if (t >= from) { a += Number(d[k].a) || 0; r += Number(d[k].r) || 0; } });
    return a ? { percent: Math.round(r / a * 100), answers: a } : null;
  }

  /* Words missed most: summed over the keys of a word group. */
  function troubleWords(rec, groups) {
    const st = statsOf(rec), miss = st.miss || {}, tries = st.tries || {}, out = [];
    groups.forEach(g => {
      const m = g.keys.reduce((t, k) => t + (Number(miss[k]) || 0), 0), n = g.keys.reduce((t, k) => t + (Number(tries[k]) || 0), 0);
      if (m >= TROUBLE_MIN_MISSES) out.push({ g, front: g.front || '', english: g.english || '', misses: m, tries: n, rate: n ? Math.round(m / n * 100) : 0 });
    });
    return out.sort((a, b) => b.misses - a.misses || b.rate - a.rate);
  }

  // "Mastered" changed to the 5-different-activities rule, so only the new field counts (old masteredAt dates were for the old rule).
  const masteredAtOf = (rec, g) => { const m = statsOf(rec).masteredV2 || {}; const ts = g.keys.map(k => Number(m[k]) || 0).filter(Boolean); return ts.length ? Math.min(...ts) : 0; };

  function dailyActivity(rec, now, days) {
    days = days || 14; const d = dailyOf(rec), out = [], today = startOfDay(now);
    for (let i = days - 1; i >= 0; i--) {
      const t = today - i * DAY, k = dayKey(t), x = d[k] || {};
      out.push({ key: k, ts: t, seconds: Number(x.s) || 0, answers: Number(x.a) || 0, right: Number(x.r) || 0 });
    }
    return out;
  }

  function pathInfo(rec) {
    const s = rec && rec.path && rec.path.summary;
    return s ? { batch: s.batch, size: s.size, wordsDone: s.wordsDone, percent: s.percent, step: s.step || '', batchesDone: s.batchesDone || 0, weak: s.weak || 0, at: s.at || 0 } : null;
  }

  /* Everything the class table needs for one boy. */
  function boyMetrics(id, rec, resolve, now) {
    const groups = groupsOf(rec, resolve), cat = categorize(rec || {}, groups), trouble = troubleWords(rec, groups);
    const last = Number(rec && rec.lastActive) || 0, since = daysSince(last, now), week = weekTotals(rec || {}, now), acc = accuracy(rec || {}, now);
    return {
      id, name: (rec && rec.name) || id, rec, groups, cat, trouble,
      learned: groups.length, mastered: cat.mastered.length, almost: cat.almost.length, fresh: cat.fresh.length,
      path: pathInfo(rec), troubleCount: trouble.length,
      weekSeconds: week.seconds, weekKnown: hasStats(rec || {}), accuracy: acc ? acc.percent : null, accuracyAnswers: acc ? acc.answers : 0,
      lastActive: last, daysSince: since, inactive: since === null || since >= INACTIVE_DAYS
    };
  }

  /* Class summary: mastered this week, the hardest words, and the boys who need a nudge. */
  function classSummary(boys, now) {
    const from = startOfWeek(now); let masteredThisWeek = 0; const masteredWords = [];
    const hard = new Map();
    boys.forEach(b => {
      b.groups.forEach(g => { const at = masteredAtOf(b.rec, g); if (at >= from && M.isMasteredGroup(b.rec, g)) { masteredThisWeek++; masteredWords.push({ boy: b.name, front: g.front, english: g.english }); } });
      b.groups.forEach(g => {
        const st = statsOf(b.rec), miss = st.miss || {}, tries = st.tries || {};
        const m = g.keys.reduce((t, k) => t + (Number(miss[k]) || 0), 0), n = g.keys.reduce((t, k) => t + (Number(tries[k]) || 0), 0);
        if (!n) return;
        const key = String(g.front || '').normalize('NFC') + '|' + String(g.english || '').toLowerCase();
        const x = hard.get(key) || { front: g.front, english: g.english, misses: 0, tries: 0, boys: 0 };
        x.misses += m; x.tries += n; if (m) x.boys++; hard.set(key, x);
      });
    });
    const hardest = [...hard.values()].filter(x => x.misses >= TROUBLE_MIN_MISSES).map(x => ({ ...x, rate: Math.round(x.misses / x.tries * 100) }))
      .sort((a, b) => b.misses - a.misses || b.rate - a.rate).slice(0, 10);
    const inactive = boys.filter(b => b.inactive).sort((a, b) => (b.daysSince == null ? 1e9 : b.daysSince) - (a.daysSince == null ? 1e9 : a.daysSince));
    return { masteredThisWeek, masteredWords, hardest, inactive, anyStats: boys.some(b => b.weekKnown) };
  }

  /* ---------- the student page records these as the boy practises ---------- */
  function recordAnswer(rec, key, ok, now) {
    if (!rec || !key) return;
    const st = rec.stats = rec.stats && typeof rec.stats === 'object' ? rec.stats : {};
    const day = dayKey(now), daily = st.daily = st.daily || {}, x = daily[day] = daily[day] || { a: 0, r: 0, s: 0 };
    x.a = (Number(x.a) || 0) + 1; if (ok) x.r = (Number(x.r) || 0) + 1;
    st.tries = st.tries || {}; st.tries[key] = (Number(st.tries[key]) || 0) + 1;
    st.miss = st.miss || {}; if (!ok) st.miss[key] = (Number(st.miss[key]) || 0) + 1;
    prune(st, now);
  }
  function recordSeconds(rec, seconds, now) {
    if (!rec || !(seconds > 0)) return;
    const st = rec.stats = rec.stats && typeof rec.stats === 'object' ? rec.stats : {};
    const day = dayKey(now), daily = st.daily = st.daily || {}, x = daily[day] = daily[day] || { a: 0, r: 0, s: 0 };
    x.s = (Number(x.s) || 0) + seconds; prune(st, now);
  }
  function markMastered(rec, group, now) {
    if (!rec || !group || !M.isMasteredGroup(rec, group) || masteredAtOf(rec, group)) return false;
    const st = rec.stats = rec.stats && typeof rec.stats === 'object' ? rec.stats : {};
    (st.masteredV2 = st.masteredV2 || {})[group.keys[0]] = now; return true;
  }
  /* One right answer / finished trace / matched pair: which activity, which word, on which day. */
  function recordActivity(rec, key, stage, now) {
    if (!rec || !key || !stage) return;
    const st = rec.stats = rec.stats && typeof rec.stats === 'object' ? rec.stats : {};
    const day = dayKey(now), daily = st.daily = st.daily || {}, x = daily[day] = daily[day] || { a: 0, r: 0, s: 0 };
    x.st = x.st && typeof x.st === 'object' ? x.st : {};
    x.st[stage] = (Number(x.st[stage]) || 0) + 1;
    if (stage !== 'learned') { x.w = Array.isArray(x.w) ? x.w : []; if (!x.w.includes(key)) x.w.push(key); }
    prune(st, now);
  }
  const setPresence = (rec, act, now) => { if (rec) rec.presence = { at: now, act: act || '' }; };

  /* ---------- the Class tab: Today / This week / All time ---------- */
  const PERIODS = [['today', 'Today'], ['week', 'This week'], ['all', 'All time']];
  const periodStart = (period, now) => period === 'week' ? startOfWeek(now) : period === 'all' ? 0 : startOfDay(now);
  const PRACTICE_STAGES = M.STAGE_IDS.filter(id => id !== 'learned' && id !== 'review');
  const ACTIVITY_LABELS = { trace: 'Tracing', mc: 'Multiple Choice', match: 'Matching', shoresh: 'Find the Shoresh', spot: 'Spot the Words', g_match: 'Match', g_shoot: 'Target Shoot', g_whack: 'Whack-a-Word', g_race: 'Word Race' };

  const rangeDays = (rec, from) => Object.keys(dailyOf(rec)).filter(k => new Date(k + 'T12:00:00').getTime() >= from).map(k => dailyOf(rec)[k]);
  const practisedSince = (rec, k, from) => { const p = (rec.practice && rec.practice[k]) || {}; return Number(p.last) >= from && PRACTICE_STAGES.some(id => M.countFor(rec, k, id) > 0); };

  /* Everything one boy did in the chosen period. groups = his learned words (groupsOf). */
  function periodMetrics(rec, groups, period, now) {
    rec = rec || {};
    const from = periodStart(period, now), out = { activities: {}, activityTotal: 0, words: 0, newlyMastered: 0, seconds: 0, answers: 0, right: 0, accuracy: null, lastActive: Number(rec.lastActive) || 0 };
    if (period === 'all') {
      Object.keys(rec.practice || {}).forEach(k => PRACTICE_STAGES.forEach(id => { const n = M.countFor(rec, k, id); if (n > 0) out.activities[id] = (out.activities[id] || 0) + n; }));
      groups.forEach(g => { if (g.keys.some(k => PRACTICE_STAGES.some(id => M.countFor(rec, k, id) > 0))) out.words++; });
      out.seconds = Number(rec.totalActiveSeconds) || 0;
      const st = statsOf(rec); let tries = 0, miss = 0;
      Object.keys(st.tries || {}).forEach(k => { tries += Number(st.tries[k]) || 0; });
      Object.keys(st.miss || {}).forEach(k => { miss += Number(st.miss[k]) || 0; });
      out.answers = tries; out.right = Math.max(0, tries - miss);
      out.newlyMastered = groups.filter(g => M.isMasteredGroup(rec, g)).length;
    } else {
      const days = rangeDays(rec, from), seen = new Set();
      days.forEach(x => {
        out.seconds += Number(x.s) || 0; out.answers += Number(x.a) || 0; out.right += Number(x.r) || 0;
        Object.keys(x.st || {}).forEach(id => { if (id === 'learned' || id === 'review') return; out.activities[id] = (out.activities[id] || 0) + (Number(x.st[id]) || 0); });
        (x.w || []).forEach(k => seen.add(k));
      });
      // Older records have no per-day word list: fall back to "last practised since" for the words themselves.
      groups.forEach(g => { if (g.keys.some(k => seen.has(k) || practisedSince(rec, k, from))) out.words++; });
      out.newlyMastered = groups.filter(g => { const at = masteredAtOf(rec, g); return at >= from && M.isMasteredGroup(rec, g); }).length;
    }
    out.activityTotal = Object.keys(out.activities).reduce((n, id) => n + out.activities[id], 0);
    out.accuracy = out.answers ? Math.round(out.right / out.answers * 100) : null;
    out.active = out.activityTotal > 0 || out.words > 0 || out.seconds > 0 || out.answers > 0;
    return out;
  }

  /* Class totals for the period, from the per-boy periodMetrics. */
  function periodTotals(rows) {
    let activities = 0, mastered = 0, seconds = 0, answers = 0, right = 0, words = 0, practised = 0;
    rows.forEach(r => { const m = r.period; if (m.active) practised++; activities += m.activityTotal; mastered += m.newlyMastered; seconds += m.seconds; answers += m.answers; right += m.right; words += m.words; });
    return { boys: rows.length, practised, activities, mastered, seconds, words, accuracy: answers ? Math.round(right / answers * 100) : null };
  }

  /* Who is in Shorashim right now, and in which activity. */
  function whoIsHere(boys, now) {
    return boys.filter(b => b.rec && b.rec.presence && Number(b.rec.presence.at) > now - PRESENCE_MS)
      .map(b => ({ id: b.id, name: b.name, act: b.rec.presence.act || '', at: Number(b.rec.presence.at) }))
      .sort((a, c) => c.at - a.at);
  }

  /* "Review complete today": every learned word was reviewed OR practised in any of the seven activities today. */
  function reviewToday(rec, groups, now) {
    rec = rec || {}; const from = startOfDay(now), seen = (rec.dailyReview && rec.dailyReview.date === dayKey(now) && rec.dailyReview.seen) || {};
    const wToday = new Set((dailyOf(rec)[dayKey(now)] || {}).w || []);
    let touched = 0;
    groups.forEach(g => {
      if (g.keys.some(k => seen[k] || wToday.has(k) || Number(rec.cards && rec.cards[k] && rec.cards[k].lastReviewedAt) >= from || practisedSince(rec, k, from))) touched++;
    });
    return { total: groups.length, seen: touched, complete: groups.length > 0 && touched >= groups.length };
  }

  function prune(st, now) {
    const wFrom = startOfDay(now) - WORD_DAYS * DAY;
    Object.keys(st.daily || {}).forEach(k => { const x = st.daily[k]; if (x && x.w && new Date(k + 'T12:00:00').getTime() < wFrom) delete x.w; });
    const keys = Object.keys(st.daily || {}); if (keys.length <= MAX_DAILY_DAYS) return;
    const from = startOfDay(now) - MAX_DAILY_DAYS * DAY;
    keys.forEach(k => { if (new Date(k + 'T12:00:00').getTime() < from) delete st.daily[k]; });
  }

  return { INACTIVE_DAYS, PRESENCE_MS, TEST_ACCOUNTS, isTestAccount, PERIODS, ACTIVITY_LABELS, periodStart, periodMetrics, periodTotals, whoIsHere, reviewToday, recordActivity, setPresence, commonnessOf, isTeacherApproved, isAvailable, groupsOf, dayKey, startOfDay, startOfWeek, daysSince, categorize, weekTotals, accuracy, troubleWords, masteredAtOf, dailyActivity, pathInfo, boyMetrics, classSummary, recordAnswer, recordSeconds, markMastered, hasStats };
});
