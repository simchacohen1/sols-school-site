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
   since the student page started keeping it. */
(function (root, factory) {
  const M = typeof module === 'object' && module.exports ? require('./mastery-core.js') : root.ShorashimMastery;
  const api = factory(M);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimClass = api;
})(typeof window !== 'undefined' ? window : globalThis, function (M) {
  'use strict';
  const DAY = 86400000, INACTIVE_DAYS = 3, TROUBLE_MIN_MISSES = 2, MAX_DAILY_DAYS = 60;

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

  const masteredAtOf = (rec, g) => { const m = statsOf(rec).masteredAt || {}; const ts = g.keys.map(k => Number(m[k]) || 0).filter(Boolean); return ts.length ? Math.min(...ts) : 0; };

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
    (st.masteredAt = st.masteredAt || {})[group.keys[0]] = now; return true;
  }
  function prune(st, now) {
    const keys = Object.keys(st.daily || {}); if (keys.length <= MAX_DAILY_DAYS) return;
    const from = startOfDay(now) - MAX_DAILY_DAYS * DAY;
    keys.forEach(k => { if (new Date(k + 'T12:00:00').getTime() < from) delete st.daily[k]; });
  }

  return { INACTIVE_DAYS, commonnessOf, isTeacherApproved, isAvailable, groupsOf, dayKey, startOfDay, startOfWeek, daysSince, categorize, weekTotals, accuracy, troubleWords, masteredAtOf, dailyActivity, pathInfo, boyMetrics, classSummary, recordAnswer, recordSeconds, markMastered, hasStats };
});
