/*
 * CLASS TIMES, the editing part: check, save and show the days and times a class meets (New York time). What the times DO (closed during
 * class, open in the breaks) is in class-day.js, the one file every page and the server ask.
 *
 * Every class except B3 ET / WT is saved in its Multiplayer Center record (the owner and the class's own teacher may write it):
 *   multiplayerCenter/workspaces/<w>/classes/<c>/schedule = {
 *     enabled: false,    // true = the class keeps to these times. Only choosing "Keep to schedule" turns it on; saving times never does
 *     days: { mon: { a: {start:"13:00", end:"14:00"}, b: {...} }, tue: {...}, ... }   // up to 6 class times a day: a to f
 *   }
 * B3 ET / WT keep theirs in the site settings, up to 6 a day (class-schedule-editor.js). Times are "HH:MM", 24 hour, start before end.
 */
(function (root) {
  'use strict';
  var DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var DAY_NAMES = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
  var SLOTS = ['a', 'b', 'c', 'd', 'e', 'f'];
  // Most class times in one day, for every class (was 3 for classes outside B3 until 17 Dec 2026).
  var MAX_PER_DAY = 6;

  function own(map, key) { return map && typeof map === 'object' && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined; }

  function toMinutes(value) {
    var m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(value == null ? '' : value).trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function toText(minutes) { return pad(Math.floor(minutes / 60)) + ':' + pad(minutes % 60); }
  // "13:00" -> "1:00 pm"
  function formatTime(value) {
    var m = toMinutes(value);
    if (m < 0) return '';
    var h = Math.floor(m / 60), min = m % 60, suffix = h >= 12 ? 'pm' : 'am';
    h = h % 12; if (h === 0) h = 12;
    return h + ':' + pad(min) + ' ' + suffix;
  }

  // The meetings of one day as a sorted list of { start, end } (minutes). Accepts the saved object or an array.
  function windowsOf(dayValue, max) {
    var list = [];
    if (Array.isArray(dayValue)) list = dayValue;
    else if (dayValue && typeof dayValue === 'object') list = SLOTS.map(function (slot) { return own(dayValue, slot); });
    var out = [];
    list.forEach(function (w) {
      if (!w || typeof w !== 'object') return;
      var s = toMinutes(w.start), e = toMinutes(w.end);
      if (s >= 0 && e > s) out.push({ start: s, end: e });
    });
    out.sort(function (x, y) { return x.start - y.start; });
    return out.slice(0, max || MAX_PER_DAY);
  }

  // A plain line for a teacher: "Mon 1:00 pm – 2:00 pm, Wed ..." (or "No times yet").
  function summary(schedule, max) {
    var days = schedule && schedule.days && typeof schedule.days === 'object' ? schedule.days : {};
    var parts = [];
    [1, 2, 3, 4, 5, 6, 0].forEach(function (dow) {
      var list = windowsOf(own(days, DAYS[dow]), max);
      if (list.length) parts.push(DAY_NAMES[DAYS[dow]].slice(0, 3) + ' ' + list.map(function (w) { return formatTime(toText(w.start)) + ' – ' + formatTime(toText(w.end)); }).join(', '));
    });
    return parts.length ? parts.join(' · ') : 'No times yet for this class.';
  }

  // Check a draft before saving: { days:{ mon:[{start,end}] } } -> '' when fine, else a plain sentence.
  function problem(draft, max) {
    if (!draft || typeof draft !== 'object') return 'Nothing to save.';
    var days = draft.days && typeof draft.days === 'object' ? draft.days : {};
    for (var i = 0; i < DAYS.length; i++) {
      var raw = own(days, DAYS[i]);
      var list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? SLOTS.map(function (s) { return own(raw, s); }).filter(Boolean) : [];
      if (list.length > (max || MAX_PER_DAY)) return DAY_NAMES[DAYS[i]] + ' can have at most ' + (max || MAX_PER_DAY) + ' class times.';
      var seen = [];
      for (var j = 0; j < list.length; j++) {
        var s = toMinutes(list[j] && list[j].start), e = toMinutes(list[j] && list[j].end);
        if (s < 0 || e < 0) return 'Fill in a start and an end time for ' + DAY_NAMES[DAYS[i]] + '.';
        if (e <= s) return 'On ' + DAY_NAMES[DAYS[i]] + ' a class time must end after it starts.';
        for (var k = 0; k < seen.length; k++) if (s < seen[k].end && e > seen[k].start) return DAY_NAMES[DAYS[i]] + ' has two class times that overlap.';
        seen.push({ start: s, end: e });
      }
    }
    return '';
  }

  // What to save for a draft: the whole schedule object, or
  // null when there is nothing to keep. Throws on a bad draft. following = the class already keeps to its times (that stays as it is).
  function toRecord(draft, following) {
    if (!draft || typeof draft !== 'object') return null;
    var bad = problem(draft);
    if (bad) throw new Error(bad);
    var out = { enabled: following === true, days: {} };
    DAYS.forEach(function (day) {
      var raw = own(draft.days, day);
      var list = windowsOf(Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? raw : []);
      if (!list.length) return;
      out.days[day] = {};
      list.forEach(function (w, i) { out.days[day][SLOTS[i]] = { start: toText(w.start), end: toText(w.end) }; });
    });
    return Object.keys(out.days).length ? out : null;
  }
  // The saved schedule as an editable draft: { days:{ mon:[{start,end}] } } (times as "HH:MM").
  function toDraft(schedule, max) {
    var draft = { days: {} };
    var days = schedule && typeof schedule === 'object' && schedule.days && typeof schedule.days === 'object' ? schedule.days : {};
    DAYS.forEach(function (day) {
      var list = windowsOf(own(days, day), max);
      if (list.length) draft.days[day] = list.map(function (w) { return { start: toText(w.start), end: toText(w.end) }; });
    });
    return draft;
  }

  var api = {
    DAYS: DAYS, DAY_NAMES: DAY_NAMES, SLOTS: SLOTS, MAX_PER_DAY: MAX_PER_DAY, formatTime: formatTime, windowsOf: windowsOf,
    summary: summary, problem: problem, toRecord: toRecord, toDraft: toDraft
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.B3ClassSchedule = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this);
