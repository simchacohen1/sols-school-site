/* Assignments report: which days the teacher is looking at (#347, comment 8129428168 item 3).
   Plain functions only (no page, no database), so tests/assignment-report-range.test.cjs can check them.
   Days are New York school days, worked out by class-reports/core.js (the same helper Class Reports uses).
   A filter is { time: 'all' | 'week' | 'lastweek' | 'custom', from: 'YYYY-MM-DD', to: 'YYYY-MM-DD', basis: 'open' | 'given' | 'due' }.
   'all' is the default and leaves every assignment in, exactly as the page did before. Nothing here changes a record. */
(function (root) {
  'use strict';
  var TIMES = [['all', 'All assignments'], ['week', 'This week'], ['lastweek', 'Last week'], ['custom', 'Choose days']];
  // Which date puts an assignment in the chosen days. 'open' is what Class Reports already uses for Homework.
  var BASIS = [['open', 'Open on any of these days'], ['given', 'Given on these days'], ['due', 'Due on these days']];
  var BASIS_TEXT = { open: 'open on any of these days (from the day it was given until it was due)', given: 'given on these days', due: 'due on these days' };
  function pick(list, v, fallback) { return list.some(function (x) { return x[0] === v; }) ? v : fallback; }
  function clean(f) {
    f = f || {};
    return { time: pick(TIMES, f.time, 'all'), from: String(f.from || ''), to: String(f.to || ''), basis: pick(BASIS, f.basis, 'open') };
  }
  // -> null when every assignment is shown, otherwise { from, to, start, end } (start included, end not; ms).
  function window_(f, core, now) {
    f = clean(f);
    if (f.time === 'all') return null;
    var today = core.dayOf(now == null ? Date.now() : now), r = core.range(f.time, today, f.from, f.to);
    if (!r.from && !r.to) return null;   // custom with no days chosen yet: nothing is left out
    return { from: r.from, to: r.to, start: r.from ? core.startMs(r.from) : 0, end: r.to ? core.startMs(core.addDays(r.to, 1)) : Infinity };
  }
  // given: when the boys got it (ms). Drafts are never asked (the page keeps them in their own tab).
  function keeps(a, given, f, w) {
    if (!w) return true;
    var basis = clean(f).basis, g = Number(given) || 0, due = a && a.dueAt != null ? Number(a.dueAt) : null;
    if (basis === 'given') return g >= w.start && g < w.end;
    if (basis === 'due') return due != null && due >= w.start && due < w.end;
    var end = due != null ? Math.max(due, g) : Infinity;   // same rule as the page's Class Reports filter
    return g < w.end && end >= w.start;
  }
  // The line above the list, so the teacher always sees which days and which date are used.
  function label(f, core, now) {
    f = clean(f);
    var w = window_(f, core, now);
    if (!w) return f.time === 'custom' ? 'All assignments · choose a first and last day to narrow it' : 'All assignments (any date)';
    var name = f.time === 'week' ? 'This week' : f.time === 'lastweek' ? 'Last week' : 'Chosen days';
    return name + ' (' + core.rangeText({ from: w.from, to: w.to }) + ') · assignments ' + BASIS_TEXT[f.basis];
  }
  var api = { TIMES: TIMES, BASIS: BASIS, BASIS_TEXT: BASIS_TEXT, clean: clean, window: window_, keeps: keeps, label: label };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.HomeworkReportRange = api;
})(typeof window !== 'undefined' ? window : this);
