/* Nigri Sync attendance page: what each boy's row shows after a refresh (pure code, no page, no network).
   Two sources for one class + date:
   - the saved day in Student Rewards (whole-day status "absent" / "present", and the Daily Points ratings), and
   - this browser's draft (every period, late minutes, ratings), kept per class + date in localStorage.
   A boy's draft wins only while it holds a change made after his last save ("unsaved"). Otherwise the saved day wins:
   a boy saved as absent shows Absent in every period, and a boy saved as present is never shown all-absent.
   Used by sync-to-nigri/index.html and tests/nigri-attendance-restore.test.cjs. Fake data only in tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NigriAttendanceRestore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PERIOD_KEYS = ['davening', 'class1', 'class2', 'class3'];
  const NON_ATTENDING = ['absent', 'excused'];

  // When this boy's draft entry was last changed on screen. Drafts made before this field existed count their
  // whole draft's time. 0 = nothing unsaved.
  function changedAtOf(entry, draft) {
    if (!entry) return 0;
    if (typeof entry.changedAt === 'number') return entry.changedAt;
    return (draft && Number(draft.savedAt)) || 0;
  }

  // Unsaved = changed on screen after the saved day was written (or nothing is saved yet).
  function isUnsaved(changedAt, savedAtIso) {
    if (!changedAt) return false;
    const t = Date.parse(savedAtIso || '');
    return !t || changedAt > t;
  }

  function allAbsent(att) { return PERIOD_KEYS.every(k => NON_ATTENDING.includes(att[k])); }

  // The periods to show: the saved whole-day status wins over an older draft; the draft's detail (late, which period)
  // is kept wherever it agrees with what was saved.
  function mergeAttendance(att, savedStatus, unsaved) {
    const out = Object.assign({}, att);
    if (unsaved || !savedStatus) return out;
    if (savedStatus === 'absent' && !allAbsent(out)) PERIOD_KEYS.forEach(k => { out[k] = 'absent'; });
    else if (savedStatus === 'present' && allAbsent(out)) PERIOD_KEYS.forEach(k => { out[k] = 'present'; });
    return out;
  }

  // The ratings to show, by category name: unsaved draft ratings over saved ones; saved ones over an older draft.
  function mergeRatings(cats, savedRatings, draftRatings, unsaved, allowed) {
    const ok = v => !allowed || allowed.includes(v);
    const out = {};
    (cats || []).forEach(name => {
      const s = savedRatings && savedRatings[name], d = draftRatings && draftRatings[name];
      if (unsaved && ok(d)) out[name] = d;
      else if (s && ok(s)) out[name] = s;
      else if (!savedRatings && ok(d) && d) out[name] = d; // nothing saved for this boy: his draft
    });
    return out;
  }

  // One boy: { att, ratings, unsaved } from his current row, his draft time and his saved day.
  //   saved: null, or { status: 'absent'|'present'|null, savedAt: ISO, ratings: { [category]: rating } | null }
  function restoreRow(row, changedAt, saved, cats, allowed) {
    const savedAt = saved && saved.savedAt;
    const unsaved = saved ? isUnsaved(changedAt, savedAt) : !!changedAt;
    return {
      unsaved,
      att: mergeAttendance(row.att || {}, saved && saved.status, unsaved),
      ratings: mergeRatings(cats, saved ? (saved.ratings || {}) : null, row.draftRating, unsaved, allowed)
    };
  }

  return { PERIOD_KEYS, changedAtOf, isUnsaved, mergeAttendance, mergeRatings, restoreRow };
});
