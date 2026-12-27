/* Weekly practice marks for Nigri: pure calculation helpers (no Firebase, no page).
   Used by record_pesukim/weekly-nigri.js and by tests/weekly-practice-marks.test.cjs.

   Three marks per student per week:
     posuk  - Posuk Practice Scroll: average of the teacher's grades (0-10, x10 = %) for psukim RECORDED that week, plus a 0 for
              each pasuk missed on a day he was marked present, and each redo never recorded again (see missedPesukim).
              Reading + translation is ONE combined grade. Topic "Chumash".
     chidon - Chumash chidon: average of that week's comprehension scores. Topic "Chumash Comprehension".
     rashi  - Rashi reading: average over all the letters he read that week (0-100): letters read correctly out of letters read. Topic "Chumash-Rashi".
   Posuk Practice also counts a 0 for each pasuk the class recorded on a day he was present and he did not, and for each
   recording sent back for a redo that he never recorded again (see missedPesukim and collectStudent).
   A tool the student did not use that week gives no mark for that tool. Posuk Practice is sent as type "quiz", Chidon and Rashi as
   "classwork". Mark names are short and use the parsha ("Posuk Practice Vayechi"; the Hebrew dates are in the description) because Nigri keeps only 30 characters.

   A week is Sunday 00:00 to Saturday 23:59:59, New York time. The mark is dated the Friday of that week. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WeeklyPracticeMarks = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TZ = 'America/New_York';
  const KINDS = Object.freeze({
    // type: the Nigri mark type sent by default (the owner, 20 Dec 2026: Posuk Practice is a Quiz; Chidon and Rashi stay Classwork).
    posuk:  { key: 'posuk',  topic: 'Chumash Translation',   label: 'Posuk Practice', mark: 'Posuk Practice', short: 'Posuk', type: 'quiz' },
    chidon: { key: 'chidon', topic: 'Chumash Comprehension', label: 'Chidon',         mark: 'Chumash Chidon', short: 'Chidon', type: 'classwork' },
    rashi:  { key: 'rashi',  topic: 'Chumash-Rashi',         label: 'Rashi reading',  mark: 'Rashi Reading',  short: 'Rashi', type: 'classwork' }
  });
  const KIND_ORDER = Object.freeze(['posuk', 'chidon', 'rashi']);
  const TYPE = 'classwork';            // the old single default; each kind now has its own (KINDS[kind].type)
  // Nigri cuts a mark name at 30 characters ("Posuk Practice - week of 2026-12-13" became "Posuk Practice - week of 2026-").
  const NAME_MAX = 30;
  // Nigri's mark types (label, value sent). The page uses these lists as the fallback when Nigri's own lists are not available.
  const TYPES = Object.freeze([['Quiz', 'quiz'], ['Test / Project', 'test'], ['Classwork', 'classwork'], ['Homework', 'homework']]);
  const TOPICS = Object.freeze(['Shoroshim', 'Chumash Comprehension', 'Chumash Translation', 'Chumash', 'Chumash-Rashi', 'Halacha-Yahadus', 'Parsha']);

  // ---------- dates (all in New York time) ----------
  const pad = n => String(n).padStart(2, '0');
  function parseIso(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    const t = new Date(Date.UTC(y, mo - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? { y, mo, d } : null;
  }
  const isoOf = (y, mo, d) => y + '-' + pad(mo) + '-' + pad(d);
  function addDays(iso, n) {
    const p = parseIso(iso); if (!p) return null;
    const t = new Date(Date.UTC(p.y, p.mo - 1, p.d + n));
    return isoOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  function nyParts(ms) {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const o = {}; f.formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; });
    return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second };
  }
  function nyDateIso(ms) { const p = nyParts(ms); return isoOf(p.y, p.mo, p.d); }
  // The instant (ms) when the given New York calendar day starts.
  function nyMidnightMs(iso) {
    const p = parseIso(iso); if (!p) return NaN;
    let guess = Date.UTC(p.y, p.mo - 1, p.d);
    for (let i = 0; i < 3; i++) {
      const g = nyParts(guess);
      const asUtc = Date.UTC(g.y, g.mo - 1, g.d, g.h, g.mi, g.s);
      const wanted = Date.UTC(p.y, p.mo - 1, p.d);
      guess += wanted - asUtc;
    }
    return guess;
  }
  function dayOfWeek(iso) { const p = parseIso(iso); return new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay(); } // 0 = Sunday
  function sundayOf(iso) { return addDays(iso, -dayOfWeek(iso)); }
  // {start (Sunday), end (Saturday), friday, from (ms, inclusive), to (ms, exclusive)} for the week containing `iso`.
  function weekRange(iso) {
    if (!parseIso(iso)) return null;
    const start = sundayOf(iso);
    return { start, end: addDays(start, 6), friday: addDays(start, 5), from: nyMidnightMs(start), to: nyMidnightMs(addDays(start, 7)) };
  }
  const inWeek = (ms, range) => Number.isFinite(Number(ms)) && Number(ms) >= range.from && Number(ms) < range.to;
  function weekLabel(range) { return range.start + ' to ' + range.end; }
  // "Sun Nov 22 – Sat Nov 28": the week as a teacher reads it.
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function niceDate(iso) { const p = parseIso(iso); return p ? DAY[dayOfWeek(iso)] + ' ' + MON[p.mo - 1] + ' ' + p.d : String(iso || ''); }
  function weekTitle(range) { return niceDate(range.start) + ' – ' + niceDate(range.end); }
  // The three quick choices: this week, last week, the week before. `date` is any day inside that week.
  function weekPresets(todayIso) {
    const sun = sundayOf(todayIso);
    return [{ key: 'this', label: 'This week', date: sun }, { key: 'last', label: 'Last week', date: addDays(sun, -7) }, { key: 'before', label: 'Week before', date: addDays(sun, -14) }];
  }

  // ---------- grades ----------
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  // One graded Posuk Practice submission -> teacher grade 0-10, or null when it has no grade yet (waiting, deleted, ...).
  // The new 0-10 row stores `score`. Older gold/retry grades map the same way: gold = 10 minus the mistakes, retry = 0.
  function posukGrade10(sub) {
    if (!sub || typeof sub !== 'object') return null;
    const status = String(sub.status || '');
    if (status === 'pending' || status === 'deleted' || !status) return null;
    if (typeof sub.score === 'number' && Number.isFinite(sub.score)) return clamp(sub.score, 0, 10);
    if (status === 'gold') return clamp(10 - (Number(sub.mistakes) || 0), 0, 10);
    if (status === 'retry') return 0;
    if (status === 'scored' && Number.isFinite(Number(sub.pointsAwarded))) return clamp(Number(sub.pointsAwarded) - (Number(sub.bonus) || 0), 0, 10);
    return null;
  }
  const posukPercent = sub => { const g = posukGrade10(sub); return g === null ? null : Math.round(g * 10); };
  const avg = list => { const v = list.filter(n => typeof n === 'number' && Number.isFinite(n)); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };

  // ---------- what each line of a breakdown says ----------
  // "Perek 24 · Posuk 3–5" from the numbers on a Posuk Practice recording (a range when it covers several pesukim).
  function perekPosukLabel(perek, a, b) {
    const p = Number(perek), x = Number(a), y = Number(b == null ? a : b);
    if (!(p > 0) || !(x > 0)) return '';
    return 'Perek ' + p + ' · Pasuk ' + x + (y > x ? '–' + y : '');
  }
  // A posuk key is "<ParshaSlug>_<perek>_<posuk>" or "<ParshaSlug>_<perek>_<from>-<to>"; the slug has no spaces ("ChayeiSarah").
  function parsePosukKey(key) {
    const parts = String(key || '').split('_');
    if (parts.length < 3) return null;
    const last = parts.pop(), perek = parseInt(parts.pop(), 10), slug = parts.join('');
    const m = /^(\d+)(?:-(\d+))?$/.exec(last);
    if (!m || !(perek > 0)) return null;
    return { slug, perek, from: Number(m[1]), to: Number(m[2] || m[1]) };
  }
  const slugWords = slug => String(slug || '').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  function posukKeyLabel(key) {
    const k = parsePosukKey(key);
    if (!k) return String(key || '').replace(/_/g, ' ');
    return (k.slug ? slugWords(k.slug) + ' · ' : '') + perekPosukLabel(k.perek, k.from, k.to);
  }
  // The line for one graded Posuk Practice recording: which perek and posuk (the sefer when it is known).
  function posukItemLabel(sub) {
    const ref = perekPosukLabel(sub.perek, sub.startPosuk, sub.endPosuk);
    if (ref) return (sub.sefer ? sub.sefer + ' · ' : '') + ref;
    const keys = Array.isArray(sub.posukKeys) && sub.posukKeys.length ? sub.posukKeys : [];
    if (keys.length) return posukKeyLabel(keys[0]) + (keys.length > 1 ? ' – ' + (parsePosukKey(keys[keys.length - 1]) || {}).to : '');
    if (sub.selectionKey) return posukKeyLabel(sub.selectionKey);
    return String(sub.posukLabel || sub.title || sub.name || sub.posuk || sub.ref || 'Posuk Practice recording (which posuk is not recorded)');
  }

  // ---------- missed pesukim and redos (from the site's attendance) ----------
  // The owner, 20 Dec 2026: go by PASUK, not by count. A pasuk the class recorded on a day the boy was marked present, which he
  // never recorded, is missed and counts as 0. Extra pesukim he did never make up for a missed one. "The class recorded pasuk P on
  // day D" = at least half of the boys present on D recorded P for the first time on D. A day he was absent, or a day with no
  // attendance, never counts. A pasuk he recorded on another day (catching up, or ahead) is not missed.
  // The pesukim one recording covers ("ChayeiSarah_23_2"), so the same pasuk is recognised across recordings and boys.
  function pasukKeys(sub) {
    if (!sub) return [];
    if (Array.isArray(sub.posukKeys) && sub.posukKeys.length) return sub.posukKeys.map(String);
    if (sub.selectionKey) return [String(sub.selectionKey)];
    const ref = perekPosukLabel(sub.perek, sub.startPosuk, sub.endPosuk);
    return ref ? [(sub.sefer || '') + ' ' + ref] : [];
  }
  const liveSub = s => !!s && String(s.status || '') !== 'deleted' && Number.isFinite(Number(s.submittedAt)) && Number(s.submittedAt) > 0;
  const keyOrder = (a, b) => { const x = parsePosukKey(a), y = parsePosukKey(b); return x && y ? (x.perek - y.perek) || (x.from - y.from) : String(a).localeCompare(String(b)); };
  // subsByBoy: { boy: {id: sub} } (all his recordings, any week), presence: { boy: {day: 'present'|'absent'} }
  // -> { classPesukim: { day: [{ key, label }] }, byBoy: { boy: [{ day, key, label }] } }
  // excusedDays (optional): { boy: { day: 'absent'|'excused' } }, days the teacher marked him Absent / Excused. He does not count
  // toward "the class recorded it" that day (so he cannot pull the half up or down), but what he missed is still listed, so the
  // breakdown can show it as Absent / Excused (collectStudent leaves those out of the mark).
  function missedPesukim(subsByBoy, presence, range, excusedDays) {
    const boys = Array.from(new Set(Object.keys(subsByBoy || {}).concat(Object.keys(presence || {}))));
    const offDay = (b, day) => !!(((excusedDays || {})[b] || {})[day]);
    const first = {}, labels = {};
    boys.forEach(b => {
      first[b] = {};
      Object.values((subsByBoy || {})[b] || {}).forEach(sub => {
        if (!liveSub(sub)) return;
        const keys = pasukKeys(sub), t = Number(sub.submittedAt);
        keys.forEach(k => { if (!(k in first[b]) || t < first[b][k]) first[b][k] = t; });
        if (keys.length === 1 && !labels[keys[0]]) labels[keys[0]] = posukItemLabel(sub);
      });
    });
    const labelOf = k => labels[k] || posukKeyLabel(k);
    const classPesukim = {}, byBoy = {};
    for (let i = 0; i < 7; i++) {
      const day = addDays(range.start, i);
      const here = boys.filter(b => ((presence || {})[b] || {})[day] === 'present');
      const counted = here.filter(b => !offDay(b, day));
      if (!counted.length) continue;
      const count = {};
      counted.forEach(b => Object.entries(first[b]).forEach(([k, t]) => { if (nyDateIso(t) === day) count[k] = (count[k] || 0) + 1; }));
      const keys = Object.keys(count).filter(k => count[k] * 2 >= counted.length).sort(keyOrder);
      if (!keys.length) continue;
      classPesukim[day] = keys.map(key => ({ key, label: labelOf(key) }));
      here.forEach(b => keys.forEach(key => { if (!(key in first[b])) (byBoy[b] = byBoy[b] || []).push({ day, key, label: labelOf(key) }); }));
    }
    return { classPesukim, byBoy };
  }
  // One boy's attendance for the week from Student Rewards: dailyAttendance/<rewardsId>/<classId>/<date> = {status} and
  // dailyAwards/<rewardsId>/<classId>/<date> (a saved day with no attendance record shows as Present on the site).
  // `att` and `awards` are the records of his Student Rewards ids, `classIds` the Student Rewards classes that are this class
  // (empty = any). Absent anywhere wins over present. -> { 'YYYY-MM-DD': 'present' | 'absent' }
  function presenceFrom(att, awards, classIds, range) {
    const out = {}, ok = cid => !classIds || !classIds.length || classIds.includes(cid);
    const inRange = d => parseIso(d) && d >= range.start && d <= range.end;
    (Array.isArray(awards) ? awards : [awards]).forEach(byClass => Object.entries(byClass || {}).forEach(([cid, days]) => {
      if (ok(cid)) Object.keys(days || {}).forEach(d => { if (inRange(d) && !out[d]) out[d] = 'present'; });
    }));
    (Array.isArray(att) ? att : [att]).forEach(byClass => Object.entries(byClass || {}).forEach(([cid, days]) => {
      if (!ok(cid)) return;
      Object.entries(days || {}).forEach(([d, rec]) => {
        if (!inRange(d)) return;
        const st = String((rec && rec.status) || 'present');
        if (st === 'absent') out[d] = 'absent'; else if (out[d] !== 'absent') out[d] = 'present';
      });
    }));
    return out;
  }
  const MISSED_TEXT = 'Missed (present, didn\'t record)';
  const REDO_ZERO_TEXT = 'Sent back for a redo, not redone';

  // ---------- Absent / Excused (the owner, 21 Dec 2026) ----------
  // The teacher can mark one recording, one missed pasuk, or a whole day as Absent or Excused. Such an item is NOT a 0: it does
  // not count at all. A whole day leaves out that day's 0s (missed pesukim, redos not redone); a recording he really made and
  // was graded on still counts. Shown in the breakdown and the parents' PDF as "Absent" / "Excused".
  const WHY_TEXT = Object.freeze({ absent: 'Absent', excused: 'Excused' });
  const excusedOf = sub => (sub && sub.excused && WHY_TEXT[sub.excused.why] ? sub.excused.why : '');
  // excusals (from the server): { 'YYYY-MM-DD': { day: 'absent'|'excused'|'', pesukim: { posukKey: 'absent'|'excused' } } }
  const dayWhyOf = (ex, day) => { const w = ((ex || {})[day] || {}).day; return WHY_TEXT[w] ? w : ''; };
  const pasukWhyOf = (ex, day, key) => { const w = (((ex || {})[day] || {}).pesukim || {})[key]; return WHY_TEXT[w] ? w : ''; };
  // { boy: { day: why } } for missedPesukim, from each boy's excusals.
  function excusedDaysOf(excusalsByBoy) {
    const out = {};
    Object.entries(excusalsByBoy || {}).forEach(([b, ex]) => Object.keys(ex || {}).forEach(d => { const w = dayWhyOf(ex, d); if (w) (out[b] = out[b] || {})[d] = w; }));
    return out;
  }

  // ---------- collect one student ----------
  // input: { submissions: {id: sub}, attempts: {posukKey: {attemptId: attempt}}, rashi: [{grade, gradedAt}], rashiPending: n,
  //          missed: [{ day, key, label }] (from missedPesukim), excusals: (see dayWhyOf) }
  // options: range, chidonScore(attempt) -> 0..100 | null, chidonTime(attempt) -> ms
  // A Posuk Practice breakdown line that was left out carries excused: 'absent'|'excused' (and score null); every line the
  // teacher can mark carries excuse: { sub: id } (a recording) or { day, key } (a missed pasuk) or { day } (a whole day).
  function collectStudent(input, range, options) {
    const o = options || {};
    const chidonScore = o.chidonScore || (a => (a && typeof a.comprehensionScore === 'number' ? a.comprehensionScore : null));
    const chidonTime = o.chidonTime || (a => a && a.timestamp);
    const posuk = [], chidon = [];
    const details = { posuk: [], chidon: [], rashi: [] }; // what went into each average: { at, item, score[, weight] }
    const ex = (input && input.excusals) || {};
    let ungraded = 0, excused = 0;
    const excusedRow = (why, row) => { excused++; details.posuk.push(Object.assign(row, { score: null, scoreText: WHY_TEXT[why], excused: why, info: true })); };
    Object.values((input && input.submissions) || {}).forEach(sub => {
      if (!sub) return;
      const st = String(sub.status || '');
      if (st === 'pending') { if (inWeek(sub.submittedAt, range) && !excusedOf(sub)) ungraded++; return; }
      if (st === 'redo') return;            // recordings sent back for a redo: below
      if (st === 'deleted') return;
      // A graded recording counts in the week he RECORDED it (the same days the missed recordings are counted on), even when
      // the teacher grades it later. Older records with no recording time use the grading time.
      const pct = posukPercent(sub), when = Number.isFinite(Number(sub.submittedAt)) && Number(sub.submittedAt) > 0 ? Number(sub.submittedAt) : Number(sub.gradedAt);
      if (pct !== null && inWeek(when, range)) {
        const ref = { type: 'posuk', id: sub.id ? String(sub.id) : '' }, excuse = sub.id ? { sub: String(sub.id) } : null;
        if (excusedOf(sub)) { excusedRow(excusedOf(sub), { at: when, item: posukItemLabel(sub), ref, excuse }); return; }
        posuk.push(pct);
        details.posuk.push({ at: when, item: posukItemLabel(sub), score: pct, ref, excuse });
      }
    });
    Object.entries((input && input.attempts) || {}).forEach(([posukKey, byAttempt]) => {
      Object.values(byAttempt || {}).forEach(a => {
        const s = chidonScore(a);
        if (typeof s === 'number' && Number.isFinite(s) && inWeek(chidonTime(a), range)) {
          chidon.push(clamp(Math.round(s), 0, 100));
          details.chidon.push({ at: Number(chidonTime(a)), item: 'Chidon · ' + posukKeyLabel(posukKey), score: clamp(Math.round(s), 0, 100), ref: { type: 'chidon', posukKey: String(posukKey) } });
        }
      });
    });
    // Rashi reading: each graded reading is the percent of its letters read correctly, weighted by how many letters it had
    // (so the mark is the average over all the letters he read that week). Older readings have a grade and no weight.
    const rashi = [];
    let rashiWeightSum = 0, rashiWeighted = 0;
    ((input && input.rashi) || []).forEach(r => {
      if (r && typeof r.grade === 'number' && Number.isFinite(r.grade) && inWeek(r.gradedAt, range)) {
        const g = clamp(Math.round(r.grade), 0, 100), w = Number(r.weight) > 0 ? Number(r.weight) : 1;
        rashi.push(g); rashiWeightSum += w; rashiWeighted += g * w;
        details.rashi.push({ at: Number(r.gradedAt), item: 'Rashi reading · ' + (r.sectionLabel ? String(r.sectionLabel) : 'which section is not recorded') + (Number(r.weight) > 0 ? ' (' + Number(r.weight) + ' letters)' : ''), score: g, weight: w,
          ref: { type: 'rashi', id: r.requestId ? String(r.requestId) : '' } });
      }
    });
    ungraded += Number(input && input.rashiPending) || 0;
    // Recordings sent back for a redo (the owner, 20 Dec 2026): each shows with its pasuk.
    //  - he recorded that pasuk again later and it was graded: the new recording counts (in the week he recorded it), not this one
    //  - he recorded it again and that waits for a grade: this one's grade counts if it has one, otherwise nothing yet
    //  - he never recorded it again (a deleted re-recording does not count): its grade if it was given one, otherwise 0
    const allSubs = Object.values((input && input.submissions) || {}).filter(Boolean);
    let redoZero = 0;
    allSubs.forEach(sub => {
      if (String(sub.status || '') !== 'redo') return;
      const g = posukPercent(sub), at = Number(sub.submittedAt) > 0 ? Number(sub.submittedAt) : Number(sub.gradedAt);
      if (!inWeek(at, range)) return;
      const keys = pasukKeys(sub), label = posukItemLabel(sub), ref = { type: 'posuk', id: sub.id ? String(sub.id) : '' };
      const later = allSubs.filter(o => o !== sub && liveSub(o) && Number(o.submittedAt) > at && pasukKeys(o).some(k => keys.includes(k)))
        .sort((a, b) => Number(a.submittedAt) - Number(b.submittedAt));
      const done = later.find(o => String(o.status || '') !== 'redo' && String(o.status || '') !== 'pending' && posukPercent(o) !== null);
      const excuse = sub.id ? { sub: String(sub.id) } : null;
      const row = (text, extra) => details.posuk.push(Object.assign({ at, item: label + ': ' + text, ref, excuse }, extra));
      const subWhy = excusedOf(sub);
      if (subWhy && !done) excusedRow(subWhy, { at, item: label + ': Sent back for a redo', ref, excuse });
      else if (done) row('Sent back for a redo, recorded again', { score: null, scoreText: 'Not counted: the new recording counts (' + posukPercent(done) + '%, ' + niceDate(nyDateIso(Number(done.submittedAt))) + ')', info: true });
      else if (later.length && g === null) row('Sent back for a redo, recorded again', { score: null, scoreText: 'Not counted yet: the new recording is waiting for a grade', info: true });
      else if (g !== null) { posuk.push(g); row('Sent back for a redo (graded)', { score: g }); }
      else if (dayWhyOf(ex, nyDateIso(at))) excusedRow(dayWhyOf(ex, nyDateIso(at)), { at, item: label + ': ' + REDO_ZERO_TEXT + ' (whole day)', ref, excuse, byDay: true });
      else { redoZero++; row(REDO_ZERO_TEXT, { score: 0, scoreText: '0', redoZero: true }); }
    });
    // Missed pesukim: each one is a 0, unless the teacher marked that pasuk (or the whole day) Absent / Excused.
    let missed = 0;
    ((input && input.missed) || []).forEach((m, j) => {
      if (!m || !parseIso(m.day)) return;
      // listed after that day's recordings
      const at = nyMidnightMs(m.day) + 20 * 3600000 + j, item = String(m.label || posukKeyLabel(m.key)) + ': ' + MISSED_TEXT;
      const excuse = { day: m.day, key: String(m.key || '') }, byDay = dayWhyOf(ex, m.day), why = byDay || pasukWhyOf(ex, m.day, m.key);
      if (why) { excusedRow(why, { at, item: byDay ? item + ' (whole day)' : item, ref: null, excuse, byDay: !!byDay }); return; }
      missed++;
      details.posuk.push({ at, item, score: 0, scoreText: '0', missed: true, ref: null, excuse });
    });
    // A whole day marked Absent / Excused shows as its own line (so it can be seen, and undone, even when nothing was missed).
    for (let i = 0; i < 7; i++) {
      const day = addDays(range.start, i), why = dayWhyOf(ex, day);
      if (why) details.posuk.push({ at: nyMidnightMs(day) + 6 * 3600000, item: 'Whole day', score: null, scoreText: WHY_TEXT[why], excused: why, info: true, dayRow: true, ref: null, excuse: { day } });
    }
    const doneMark = avg(posuk), zeros = missed + redoZero;
    return {
      posuk: { n: posuk.length + zeros, mark: zeros ? avg(posuk.concat(new Array(zeros).fill(0))) : doneMark, done: posuk.length, missed, redoZero, doneMark, ...(excused ? { excused } : {}) },
      chidon: { n: chidon.length, mark: avg(chidon) },
      rashi: { n: rashi.length, mark: rashiWeightSum ? Math.round(rashiWeighted / rashiWeightSum) : null },
      ungraded, details
    };
  }


  // Where a breakdown line opens (a path relative to the site root + query), or '' when there is nothing to open.
  // `classId` is the class the page is showing (the teacher pages need it to open on the right class).
  function detailLink(kind, ref, sid, classId) {
    if (!ref || !sid) return '';
    const q = o => Object.keys(o).filter(k => o[k]).map(k => k + '=' + encodeURIComponent(o[k])).join('&');
    if (ref.type === 'posuk' && ref.id) return 'record_pesukim/teacher.html?' + q({ view: 'marking', open: sid + '|' + ref.id });
    if (ref.type === 'chidon' && ref.posukKey) return 'record_pesukim/teacher.html?' + q({ class: classId, student: sid, posuk: ref.posukKey, tab: 'comprehension' });
    if (ref.type === 'rashi' && ref.id) return 'rashi-letters/teacher.html?' + q({ class: classId, open: ref.id });
    return '';
  }

  // ---------- matching practice students to Nigri names ----------
  const words = s => String(s || '').toLowerCase().replace(/[^a-z֐-׿ ]+/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
  // practice student id (+ name) -> roster slug of the chosen class, or null. Same slug wins; otherwise the same set of name words.
  function matchRosterId(id, name, roster, nigriNames) {
    if (roster.includes(id)) return id;
    const w = words(name);
    if (!w) return null;
    const hit = roster.filter(sid => words(nigriNames[sid]) === w || words(String(sid).replace(/_/g, ' ')) === w);
    return hit.length === 1 ? hit[0] : null;
  }

  // ---------- Nigri request bodies ----------
  const FIELD_KEYS = ['class_section', 'topic', 'type', 'test_name', 'date'];
  function cleanFields(o) {
    const out = {};
    FIELD_KEYS.forEach(k => { const v = o && typeof o[k] === 'string' ? o[k].trim() : ''; if (v) out[k] = v.slice(0, 200); });
    return out;
  }
  // "Dec 13-19", or "Dec 27-Jan 2" when the week crosses a month: the week (Sunday to Saturday) in few letters.
  function shortWeek(range) {
    const a = parseIso(range.start), b = parseIso(range.end);
    return MON[a.mo - 1] + ' ' + a.d + '-' + (b.mo === a.mo ? '' : MON[b.mo - 1] + ' ') + b.d;
  }
  // The same week in Hebrew dates: "י׳–ט״ז טבת", or "כ״ד טבת–א׳ שבט" when it crosses a month (the owner, 25 Dec 2026: names and
  // descriptions in Nigri use Hebrew dates). Each is the Hebrew date of the daytime. Only the text: the week, the Date field and
  // the record of what was sent keep the ordinary dates.
  const HEB_MONTHS = { Tishri: 'תשרי', Heshvan: 'חשון', Kislev: 'כסלו', Tevet: 'טבת', Shevat: 'שבט', Adar: 'אדר', 'Adar I': 'אדר א׳', 'Adar II': 'אדר ב׳',
    Nisan: 'ניסן', Iyar: 'אייר', Sivan: 'סיון', Tamuz: 'תמוז', Av: 'אב', Elul: 'אלול' };
  function hebrewNumber(n) {
    const ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
    const s = n === 15 ? 'טו' : n === 16 ? 'טז' : ['', 'י', 'כ', 'ל'][Math.floor(n / 10)] + ones[n % 10];
    return s.length === 1 ? s + '׳' : s.slice(0, -1) + '״' + s.slice(-1);
  }
  // { day: 'י׳', month: 'טבת' }, or null in a browser without the Hebrew calendar.
  function hebrewDay(iso) {
    try {
      const p = parseIso(iso), f = new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long', timeZone: 'UTC' }), out = {};
      if (f.resolvedOptions().calendar !== 'hebrew') return null;
      f.formatToParts(new Date(Date.UTC(p.y, p.mo - 1, p.d, 12))).forEach(x => { out[x.type] = x.value; });
      const day = Number(out.day), month = HEB_MONTHS[out.month];
      return day >= 1 && day <= 30 && month ? { day: hebrewNumber(day), month } : null;
    } catch (e) { return null; }
  }
  function hebrewWeek(range) {
    const a = hebrewDay(range.start), b = hebrewDay(range.end);
    if (!a || !b) return '';   // no Hebrew calendar in this browser: the description uses the parsha instead (range.parsha), never ordinary dates
    return a.day + (a.month === b.month ? '' : ' ' + a.month) + '–' + b.day + ' ' + b.month;
  }
  // The name is the parsha the page looked up (range.parsha): "Posuk Practice Vayechi", or with the tool's short name when that is too
  // long: "Posuk Achrei Mos-Kedoshim". At most 27 characters, so it fits Nigri's 30 even with " #2" for a retry. The owner chose the
  // parsha (26 Dec 2026) because every Hebrew-date name is over 30 bytes, and Nigri may count bytes. No parsha that week (Yom Tov) or
  // none found: '' and the teacher types a name. An ordinary date is never made up for him.
  function markName(kind, range) {
    const week = range.parsha || '';
    if (!week) return '';
    return [KINDS[kind].mark, KINDS[kind].short].map(n => n + ' ' + week).find(n => n.length <= NAME_MAX - 3) || '';
  }
  // The description of the mark: Hebrew dates, else the parsha, else just "the week".
  function markDescription(kind, range) {
    const week = hebrewWeek(range);
    return KINDS[kind].label + ' average for ' + (week ? 'the week ' + week : range.parsha ? 'Parshas ' + range.parsha : 'the week') + '.';
  }
  // The parsha of the week's Shabbos in Hebcal's answer, with plain apostrophes: "Vayechi". '' when that Shabbos has none (Yom Tov).
  function parshaFrom(answer, range) {
    const it = ((answer && Array.isArray(answer.items) && answer.items) || []).find(x => x && x.category === 'parashat' && String(x.date || '').slice(0, 10) === range.end);
    const name = String((it && it.title) || '').replace(/^\s*(Parashat|Parshas)\s+/i, '').replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u2010-\u2015]/g, '-').trim();
    return /^[A-Za-z][A-Za-z' -]{1,30}$/.test(name) ? name : '';
  }
  // What the page shows before sending (and the teacher can edit): every field of the mark that will be created on Nigri.
  function defaultFields(kind, range, classSection) {
    return { class_section: classSection, topic: KINDS[kind].topic, type: KINDS[kind].type, test_name: markName(kind, range), date: range.friday };
  }
  // The comment on a boy's Nigri mark, with missed pesukim or redos not redone:
  // "Did 2 of 5 recordings, which averaged 85%. The 3 missed recordings count as 0, so this week's mark is 34%."
  const zerosOf = res => (Number(res.missed) || 0) + (Number(res.redoZero) || 0);
  function missedSentences(res) {
    const zeros = zerosOf(res), total = res.done + zeros;
    const did = 'Did ' + res.done + ' of ' + total + ' recording' + (total === 1 ? '' : 's') +
      (res.done && res.doneMark !== null ? (res.done === 1 ? ', which scored ' : ', which averaged ') + res.doneMark + '%' : '') + '.';
    const parts = [];
    if (res.missed) parts.push('the ' + res.missed + ' missed recording' + (res.missed === 1 ? '' : 's'));
    if (res.redoZero) parts.push('the ' + res.redoZero + ' recording' + (res.redoZero === 1 ? '' : 's') + ' sent back for a redo and not redone');
    const list = parts.join(' and ');
    const zero = list.charAt(0).toUpperCase() + list.slice(1) + (zeros === 1 ? ' counts' : ' count') + ' as 0, so this week\'s mark is ' + res.mark + '%.';
    return [did, zero];
  }
  // "2 items marked Absent or Excused do not count." ('' when none)
  function excusedSentence(res) {
    const e = Number(res && res.excused) || 0;
    return e ? e + ' item' + (e === 1 ? '' : 's') + ' marked Absent or Excused ' + (e === 1 ? 'does' : 'do') + ' not count.' : '';
  }
  function markComment(kind, res) {
    const n = res.n, s = x => (x === 1 ? '' : 's');
    const extra = kind === 'posuk' && excusedSentence(res) ? ' ' + excusedSentence(res) : '';
    if (kind === 'posuk' && zerosOf(res) > 0) return missedSentences(res).join(' ') + extra;
    return (kind === 'posuk' ? n + ' graded posuk' + (n === 1 ? '' : 'im') + ' averaged' : n + ' ' + KINDS[kind].label + ' result' + s(n) + ' averaged') + (extra ? '.' + extra : '');
  }
  // ---------- the parents' PDF (what it says; shared/weekly-marks-report-pdf.js draws it) ----------
  // One short page per boy per mark, in plain words: each pasuk (or Chidon, or Rashi reading) with its score, and every missed
  // recording as "0 (present, didn't record)".
  const ABOUT = {
    posuk: 'In Posuk Practice your son records himself reading and translating a pasuk. The teacher listens and gives each recording a score out of 10 (shown here as a percent).',
    chidon: 'In the Chidon your son answers questions on the pesukim he learned. Each score is the percent of questions he got right.',
    rashi: 'Your son reads Rashi aloud and the teacher marks each letter he reads. Each score is the percent of letters read correctly; a longer reading counts more.'
  };
  function parentReport(opts) {
    const o = opts || {}, kind = o.kind, res = o.result || {}, range = o.range;
    const items = ((o.details || []).slice()).sort((a, b) => a.at - b.at);
    const rows = items.map(d => ({ date: nyDateIso(d.at) ? niceDate(nyDateIso(d.at)) : '',
      item: String(d.item || '').replace(/^(Chidon|Rashi reading) · /, ''),
      score: d.scoreText || d.score + '%', missed: !!(d.missed || d.redoZero), info: !!d.info, excused: d.excused || '' }));
    const lines = [];
    if (kind === 'posuk') {
      if (zerosOf(res) > 0) {
        // Same words as the comment on his mark in Nigri, with "He" in front; then what a missed pasuk and a redo mean.
        const [did, zero] = missedSentences(res);
        lines.push('He d' + did.slice(1), zero);
        if (res.missed) lines.push('A missed pasuk is one the class recorded on a day he was in class, but he did not. Extra pesukim do not make up for it.');
        if (res.redoZero) lines.push('A recording sent back for a redo that he did not record again counts as 0.');
      } else lines.push('His ' + res.n + ' recording' + (res.n === 1 ? '' : 's') + ' averaged ' + res.mark + '%. He did not miss any pesukim on days he was in class.');
      lines.push('Days he was absent do not count.');
      if (excusedSentence(res)) lines.push(excusedSentence(res) + ' The teacher marked ' + ((Number(res.excused) || 0) === 1 ? 'it' : 'them') + ' Absent or Excused, so ' + ((Number(res.excused) || 0) === 1 ? 'it is' : 'they are') + ' not a 0 and ' + ((Number(res.excused) || 0) === 1 ? 'is' : 'are') + ' left out of the mark.');
    } else lines.push('His mark is the average of ' + (kind === 'rashi' ? 'these readings' : 'these scores') + ': ' + res.mark + '%.');
    return {
      title: KINDS[kind].mark + ' - weekly report',
      week: range ? weekTitle(range) : '',
      student: String(o.name || ''), classTitle: String(o.classTitle || ''), mark: res.mark,
      about: ABOUT[kind] || '', columns: ['Date', kind === 'posuk' ? 'Pasuk' : kind === 'chidon' ? 'Chidon on' : 'Rashi', 'Score'],
      rows, summary: lines,
      filename: (String(o.name || 'student').replace(/[^A-Za-z0-9 _-]/g, '').trim() || 'student') + ' - ' + KINDS[kind].mark + ' week of ' + (range ? range.start : '') + '.pdf'
    };
  }
  // overrides: { [kind]: partial fields }. A blank value falls back to the default. (Nigri has no subject field, so none is sent.)
  function nigriBodies(rows, range, classSection, nigriNames, overrides) {
    const bodies = [];
    KIND_ORDER.forEach(kind => {
      const students = rows.filter(r => r.result[kind].mark !== null).map(r => ({
        name: nigriNames[r.sid], student_id: r.id || r.sid, mark: r.result[kind].mark, attendance: 'present',
        comment: markComment(kind, r.result[kind])
      }));
      if (!students.length) return;
      const f = Object.assign(defaultFields(kind, range, classSection), cleanFields((overrides || {})[kind]));
      const body = { class_section: f.class_section, topic: f.topic, test_name: f.test_name, type: f.type,
        date: f.date, description: markDescription(kind, range), students };
      bodies.push({ kind, body });
    });
    return bodies;
  }

  // ---------- reading what the sync server said ----------
  // The server (NigriSync /sync-marks) creates the mark first, then fills one row per boy ("<name>: filled ..." or
  // "<name>: FAILED - why"), then clicks the final Save. On success it answers { status:'success', test_id, results:[...] };
  // when it stops it answers a 500 { status:'error', detail, completed_before_failure:[...] }, and the mark may already exist.
  // `names` = the boys' names as they were sent. Returns:
  //   created  - a real Nigri mark exists (so the week must stay locked, even if the save failed)
  //   testId   - its number
  //   failed   - names of boys whose row did NOT save (retry these)
  //   reasons  - { name: why }
  //   warnings - other lines worth showing (e.g. "Marking done" not set)
  //   complete - every boy saved: only then is the week finished
  function parseSendOutcome(httpOk, data, names) {
    const d = data && typeof data === 'object' ? data : {};
    const ok = !!httpOk && d.status === 'success';
    const lines = (ok ? d.results : d.completed_before_failure);
    const list = Array.isArray(lines) ? lines.map(String) : [];
    let testId = ok && d.test_id ? String(d.test_id) : '';
    const filled = new Set(), failedBy = {}, warnings = [];
    list.forEach(line => {
      let m = /testID=(\d+)/.exec(line); if (m && !testId) testId = m[1];
      m = /^(.*?): filled\b/.exec(line); if (m) { filled.add(m[1]); return; }
      m = /^(.*?): FAILED\b\s*-?\s*(.*)$/.exec(line); if (m) { failedBy[m[1]] = m[2] || 'failed'; return; }
      if (/^Could not|FAILED/i.test(line)) warnings.push(line);
    });
    const detail = String(d.detail || d.error || '');
    const finalSaveFailed = !ok && /final Save/i.test(detail);
    const created = ok || !!testId;
    const all = Array.isArray(names) ? names : [];
    let failed = [];
    if (created) {
      // A boy is saved only if his row was filled, it did not fail, and the final Save went through.
      failed = all.filter(n => finalSaveFailed || failedBy[n] !== undefined || !filled.has(n));
    }
    const reasons = {};
    failed.forEach(n => { reasons[n] = failedBy[n] || (finalSaveFailed ? 'the final Save failed' : 'row was not filled'); });
    return { ok, created, testId, failed, reasons, warnings, detail, complete: ok && failed.length === 0 };
  }

  // The retry body: the same mark, only the boys that did not save. Nigri's sync cannot add rows to an existing mark,
  // so the retry is a small extra mark with " #2" at the end of its name (within Nigri's 30 letters).
  // The retry mark's name: the same name + " #2", shortened first if needed so the whole name fits in 30 characters.
  function retryName(name) { return String(name || '').slice(0, NAME_MAX - 3).trimEnd() + ' #2'; }
  function retryBody(body, failedNames) {
    const want = new Set(failedNames || []);
    return Object.assign({}, body, { test_name: retryName(body.test_name), students: body.students.filter(s => want.has(s.name)) });
  }

  return { TZ, KINDS, KIND_ORDER, TYPE, TYPES, TOPICS, FIELD_KEYS, cleanFields, defaultFields, NAME_MAX, shortWeek, hebrewWeek, hebrewNumber, markDescription, parshaFrom, retryName, niceDate, weekTitle, weekPresets, parseIso, addDays, nyDateIso, nyMidnightMs, sundayOf, weekRange, inWeek, weekLabel,
    posukGrade10, posukPercent, avg, collectStudent, WHY_TEXT, excusedDaysOf, excusedSentence, pasukKeys, presenceFrom, missedPesukim, MISSED_TEXT, REDO_ZERO_TEXT, markComment, parentReport, posukItemLabel, posukKeyLabel, perekPosukLabel, detailLink, matchRosterId, markName, nigriBodies, parseSendOutcome, retryBody };
});
