/* Weekly practice marks for Nigri: pure calculation helpers (no Firebase, no page).
   Used by record_pesukim/weekly-nigri.js and by tests/weekly-practice-marks.test.cjs.

   Three marks per student per week:
     posuk  - Posuk Practice Scroll: average of the teacher's grades (0-10, x10 = %) for psukim graded that week.
              Reading + translation is ONE combined grade. Topic "Chumash".
     chidon - Chumash chidon: average of that week's comprehension scores. Topic "Chumash Comprehension".
     rashi  - Rashi reading: average over all the letters he read that week (0-100): letters read correctly out of letters read. Topic "Chumash-Rashi".
   A tool the student did not use that week gives no mark for that tool. Every mark is type "classwork".

   A week is Sunday 00:00 to Saturday 23:59:59, New York time. The mark is dated the Friday of that week. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WeeklyPracticeMarks = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TZ = 'America/New_York';
  const KINDS = Object.freeze({
    posuk:  { key: 'posuk',  topic: 'Chumash Translation',   label: 'Posuk Practice', mark: 'Posuk Practice' },
    chidon: { key: 'chidon', topic: 'Chumash Comprehension', label: 'Chidon',         mark: 'Chumash Chidon' },
    rashi:  { key: 'rashi',  topic: 'Chumash-Rashi',         label: 'Rashi reading',  mark: 'Rashi Reading' }
  });
  const KIND_ORDER = Object.freeze(['posuk', 'chidon', 'rashi']);
  const TYPE = 'classwork';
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
    return 'Perek ' + p + ' · Posuk ' + x + (y > x ? '–' + y : '');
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

  // ---------- collect one student ----------
  // input: { submissions: {id: sub}, attempts: {posukKey: {attemptId: attempt}}, rashi: [{grade, gradedAt}], rashiPending: n }
  // options: range, chidonScore(attempt) -> 0..100 | null, chidonTime(attempt) -> ms
  function collectStudent(input, range, options) {
    const o = options || {};
    const chidonScore = o.chidonScore || (a => (a && typeof a.comprehensionScore === 'number' ? a.comprehensionScore : null));
    const chidonTime = o.chidonTime || (a => a && a.timestamp);
    const posuk = [], chidon = [];
    const details = { posuk: [], chidon: [], rashi: [] }; // what went into each average: { at, item, score[, weight] }
    let ungraded = 0;
    Object.values((input && input.submissions) || {}).forEach(sub => {
      if (!sub) return;
      const st = String(sub.status || '');
      if (st === 'pending') { if (inWeek(sub.submittedAt, range)) ungraded++; return; }
      const pct = posukPercent(sub);
      if (pct !== null && inWeek(sub.gradedAt, range)) {
        posuk.push(pct);
        details.posuk.push({ at: Number(sub.gradedAt), item: posukItemLabel(sub), score: pct, ref: { type: 'posuk', id: sub.id ? String(sub.id) : '' } });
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
    return {
      posuk: { n: posuk.length, mark: avg(posuk) },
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
  const markName = (kind, range) => KINDS[kind].mark + ' - week of ' + range.start;
  // What the page shows before sending (and the teacher can edit): every field of the mark that will be created on Nigri.
  function defaultFields(kind, range, classSection) {
    return { class_section: classSection, topic: KINDS[kind].topic, type: TYPE, test_name: markName(kind, range), date: range.friday };
  }
  // overrides: { [kind]: partial fields }. A blank value falls back to the default. (Nigri has no subject field, so none is sent.)
  function nigriBodies(rows, range, classSection, nigriNames, overrides) {
    const bodies = [];
    KIND_ORDER.forEach(kind => {
      const students = rows.filter(r => r.result[kind].mark !== null).map(r => ({
        name: nigriNames[r.sid], student_id: r.id || r.sid, mark: r.result[kind].mark, attendance: 'present',
        comment: kind === 'posuk' ? r.result[kind].n + ' graded posuk' + (r.result[kind].n === 1 ? '' : 'im') + ' averaged'
          : r.result[kind].n + ' ' + KINDS[kind].label + ' result' + (r.result[kind].n === 1 ? '' : 's') + ' averaged'
      }));
      if (!students.length) return;
      const f = Object.assign(defaultFields(kind, range, classSection), cleanFields((overrides || {})[kind]));
      const body = { class_section: f.class_section, topic: f.topic, test_name: f.test_name, type: f.type,
        date: f.date, description: KINDS[kind].label + ' average for the week ' + weekLabel(range) + '.', students };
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
  // so the retry is a small extra mark with " (retry)" in its name.
  function retryBody(body, failedNames) {
    const want = new Set(failedNames || []);
    return Object.assign({}, body, { test_name: body.test_name + ' (retry)', students: body.students.filter(s => want.has(s.name)) });
  }

  return { TZ, KINDS, KIND_ORDER, TYPE, TYPES, TOPICS, FIELD_KEYS, cleanFields, defaultFields, niceDate, weekTitle, weekPresets, parseIso, addDays, nyDateIso, nyMidnightMs, sundayOf, weekRange, inWeek, weekLabel,
    posukGrade10, posukPercent, avg, collectStudent, posukItemLabel, posukKeyLabel, perekPosukLabel, detailLink, matchRosterId, markName, nigriBodies, parseSendOutcome, retryBody };
});
