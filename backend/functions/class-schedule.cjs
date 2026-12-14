/*
 * CLASS SCHEDULES: each class can have the days and times it meets (New York time). Outside them the class is fully CLOSED to
 * its boys (they cannot use any of its tools, even ones set "open by default"). Inside them the normal open/close rules apply.
 * Exceptions (decided by the page gate, game-gate.js): homework links while assigned, and an activity the class's own teacher
 * has open in Class Pointer.
 *
 * Saved in the class's Multiplayer Center record, next to itemAccess (the same people may write it: the owner in Admin, and the
 * class's own teacher):
 *   multiplayerCenter/workspaces/<w>/classes/<c>/schedule = {
 *     enabled: true,                       // false or missing = no schedule, the class is never closed by time
 *     days: { mon: { a: {start:"13:00", end:"14:00"}, b: {...} }, tue: {...}, ... }   // up to 3 meetings a day: a, b, c
 *   }
 * Times are "HH:MM", 24 hour, start before end (a meeting never crosses midnight). A schedule with enabled true and no meeting
 * at all keeps the class closed. Unreadable data means "no schedule" ONLY when nothing was saved; a saved but broken schedule
 * is treated as enabled with no meetings (closed), never as open.
 *
 * backend/functions/class-schedule.cjs is a copy of this file; tests/class-schedule.test.cjs keeps them equal.
 */
(function (root) {
  'use strict';
  var TZ = 'America/New_York';
  var DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var DAY_NAMES = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
  var SLOTS = ['a', 'b', 'c'];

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
  function windowsOf(dayValue) {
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
    return out.slice(0, 3);
  }

  // true when a schedule is saved AND switched on. Missing or { enabled:false } = the class has no schedule.
  function isActive(schedule) {
    return !!schedule && typeof schedule === 'object' && schedule.enabled === true;
  }
  // A saved schedule that is not a readable object (a string, a number...) is treated as active with no meetings (closed).
  function isBroken(schedule) {
    return schedule !== null && schedule !== undefined && typeof schedule !== 'object';
  }

  function nyParts(ms) {
    var f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
    var p = {};
    f.formatToParts(new Date(ms)).forEach(function (x) { if (x.type !== 'literal') p[x.type] = x.value; });
    var map = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return { dow: map[p.weekday] == null ? 0 : map[p.weekday], minutes: (Number(p.hour) || 0) * 60 + (Number(p.minute) || 0) };
  }

  /*
   * status(schedule, now) ->
   *   { restricted:false }                                       no schedule: nothing is closed by time
   *   { restricted:true, inSession:true,  until:"14:00" }        meeting now
   *   { restricted:true, inSession:false, next:{ day, start }, today:bool, text }   not meeting now; next = the next meeting
   *   { restricted:true, inSession:false, next:null, text }      no meeting time set at all
   */
  function status(schedule, now) {
    now = Number(now) || Date.now();
    if (isBroken(schedule)) schedule = { enabled: true };
    if (!isActive(schedule)) return { restricted: false, inSession: true };
    var days = schedule.days && typeof schedule.days === 'object' ? schedule.days : {};
    var p = nyParts(now);
    var today = windowsOf(own(days, DAYS[p.dow]));
    for (var i = 0; i < today.length; i++) {
      if (p.minutes >= today[i].start && p.minutes < today[i].end) {
        return { restricted: true, inSession: true, until: toText(today[i].end), start: toText(today[i].start), day: DAYS[p.dow] };
      }
    }
    // Next meeting: later today first, then the following days (up to a week ahead, which can be this same weekday).
    for (var offset = 0; offset <= 7; offset++) {
      var dow = (p.dow + offset) % 7, list = windowsOf(own(days, DAYS[dow]));
      for (var j = 0; j < list.length; j++) {
        if (offset === 0 && list[j].start <= p.minutes) continue;
        var next = { day: DAYS[dow], start: toText(list[j].start), end: toText(list[j].end) };
        var isToday = offset === 0, isTomorrow = offset === 1;
        return { restricted: true, inSession: false, next: next, today: isToday, tomorrow: isTomorrow,
          text: isToday ? 'This class meets at ' + formatTime(next.start)
            : isTomorrow ? 'This class meets tomorrow at ' + formatTime(next.start)
            : 'This class meets ' + DAY_NAMES[next.day] + ' at ' + formatTime(next.start) };
      }
    }
    return { restricted: true, inSession: false, next: null, text: 'This class has no meeting time set right now' };
  }

  // Closed by the schedule right now? (the only question the gate and the server ask)
  function closedNow(schedule, now) {
    var s = status(schedule, now);
    return s.restricted === true && s.inSession === false;
  }

  // A plain line for a teacher: "Mon 1:00 pm – 2:00 pm, Wed ..." (or "No schedule").
  function summary(schedule) {
    if (isBroken(schedule)) schedule = { enabled: true };
    if (!isActive(schedule)) return 'No schedule (open all day, normal rules)';
    var days = schedule.days && typeof schedule.days === 'object' ? schedule.days : {};
    var parts = [];
    [1, 2, 3, 4, 5, 6, 0].forEach(function (dow) {
      var list = windowsOf(own(days, DAYS[dow]));
      if (list.length) parts.push(DAY_NAMES[DAYS[dow]].slice(0, 3) + ' ' + list.map(function (w) { return formatTime(toText(w.start)) + ' – ' + formatTime(toText(w.end)); }).join(', '));
    });
    return parts.length ? parts.join(' · ') : 'No meeting times set (the class stays closed)';
  }

  // Check a draft before saving: { enabled, days:{ mon:[{start,end}] } } -> '' when fine, else a plain sentence.
  function problem(draft) {
    if (!draft || typeof draft !== 'object') return 'Nothing to save.';
    var days = draft.days && typeof draft.days === 'object' ? draft.days : {};
    for (var i = 0; i < DAYS.length; i++) {
      var raw = own(days, DAYS[i]);
      var list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? SLOTS.map(function (s) { return own(raw, s); }).filter(Boolean) : [];
      if (list.length > 3) return DAY_NAMES[DAYS[i]] + ' can have at most 3 meetings.';
      var seen = [];
      for (var j = 0; j < list.length; j++) {
        var s = toMinutes(list[j] && list[j].start), e = toMinutes(list[j] && list[j].end);
        if (s < 0 || e < 0) return 'Fill in a start and an end time for ' + DAY_NAMES[DAYS[i]] + '.';
        if (e <= s) return 'On ' + DAY_NAMES[DAYS[i]] + ' the meeting must end after it starts.';
        for (var k = 0; k < seen.length; k++) if (s < seen[k].end && e > seen[k].start) return DAY_NAMES[DAYS[i]] + ' has two meetings that overlap.';
        seen.push({ start: s, end: e });
      }
    }
    return '';
  }

  // What to save for a draft: a whole schedule object ({enabled:false,...} keeps the times but switches the schedule off), or
  // null when there is nothing to keep. Throws on a bad draft.
  function toRecord(draft) {
    if (!draft || typeof draft !== 'object') return null;
    var bad = problem(draft);
    if (bad) throw new Error(bad);
    var out = { enabled: draft.enabled === true, days: {} };
    DAYS.forEach(function (day) {
      var raw = own(draft.days, day);
      var list = windowsOf(Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? raw : []);
      if (!list.length) return;
      out.days[day] = {};
      list.forEach(function (w, i) { out.days[day][SLOTS[i]] = { start: toText(w.start), end: toText(w.end) }; });
    });
    if (!Object.keys(out.days).length) { if (!out.enabled) return null; delete out.days; }
    return out;
  }
  // The saved schedule as an editable draft: { enabled, days:{ mon:[{start,end}] } } (times as "HH:MM").
  function toDraft(schedule) {
    var draft = { enabled: isActive(schedule), days: {} };
    var days = schedule && typeof schedule === 'object' && schedule.days && typeof schedule.days === 'object' ? schedule.days : {};
    DAYS.forEach(function (day) {
      var list = windowsOf(own(days, day));
      if (list.length) draft.days[day] = list.map(function (w) { return { start: toText(w.start), end: toText(w.end) }; });
    });
    return draft;
  }

  var api = {
    DAYS: DAYS, DAY_NAMES: DAY_NAMES, SLOTS: SLOTS, formatTime: formatTime, windowsOf: windowsOf, isActive: isActive,
    status: status, closedNow: closedNow, summary: summary, problem: problem, toRecord: toRecord, toDraft: toDraft
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.B3ClassSchedule = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this);
