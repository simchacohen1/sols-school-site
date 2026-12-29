/* Class Reports: which tools there are, what each filter can do in each tool, and what the filters mean.
   Plain functions only (no page, no database), so tests/class-reports-core.test.cjs can check them.
   The page is class-reports/index.html; the tools read the answer through shared/report-view.js. */
(function (root) {
  'use strict';
  var TIMES = [['today', 'Today'], ['week', 'This week'], ['lastweek', 'Last week'], ['perek', 'This perek'], ['custom', 'Dates'], ['any', 'Any time']];
  var DATES = ['today', 'week', 'lastweek', 'custom', 'any'];
  var TOTALS = 'It keeps running totals, so dates do not apply.';
  var NO_PEREK = 'Only Posuk Practice, Chumash Chidon and Chazara go by perek.';

  /* grants: the class needs one of these (none = every class has it). page: the tool's own page, opened on its by-boy view.
     times: what the tool can do; fallback: what it shows when the chosen time is not one of them; noTime: why.
     problems: what "Only problems" means there ('' = cannot, see noProblems). item: what the search box finds besides a boy ('' = only boys). */
  var TOOLS = [
    { id: 'posuk', title: 'Posuk Practice', view: 'Who did it?', icon: '📜', grants: ['posuk-practice-scroll'], page: 'record_pesukim/teacher.html', times: DATES.concat('perek'), problems: 'missing pesukim', item: 'pasuk' },
    { id: 'homework', title: 'Assignments', view: 'By boy', icon: '📝', grants: ['homework'], page: 'assignment-center/teacher.html?view=assignments', times: DATES, noTime: NO_PEREK, problems: 'past due, missing or sent back', item: 'assignment' },
    { id: 'rashi', title: 'Rashi Quest', view: 'Boys', icon: 'אב', grants: ['rashi-letters'], page: 'rashi-letters/teacher.html?tab=boys', times: DATES, noTime: NO_PEREK, problems: 'did not record', item: '' },
    { id: 'shorashim', title: 'Shorashim', view: 'Boys', icon: '🌳', grants: ['shorashim'], page: 'shorashim/revamp/teacher.html', times: DATES, noTime: NO_PEREK, problems: 'needs work, not tested or did not practice', item: '' },
    { id: 'chazara', title: 'Chazara', view: 'Class Report', icon: '🔁', grants: ['chazara'], page: 'chazara-cycle/teacher.html', times: ['week', 'perek', 'any'], fallback: 'week', noTime: 'Chazara only sends this week and all-time counts.', problems: 'nothing reviewed this week', item: 'pasuk' },
    { id: 'quiz', title: 'Quiz Center', view: 'All boys, every quiz', icon: '🧠', grants: ['weekly-quiz'], page: 'weekly-quiz/teacher.html', times: DATES, noTime: NO_PEREK, problems: 'not taken or not started', item: 'quiz' },
    { id: 'chidon', title: 'Chumash Chidon', view: 'By boy', icon: '🏆', grants: ['posuk-practice-scroll'], page: 'record_pesukim/teacher.html', times: DATES.concat('perek'), problems: 'not started', item: 'pasuk' },
    { id: 'activities', title: 'Class Activities', view: 'Every boy in each activity', icon: '🧩', grants: ['class-activities'], firstClasses: true, page: 'class-activities/report.html', times: DATES, noTime: NO_PEREK, problems: 'did not open it, or did not finish', item: 'activity' },
    { id: 'points', title: 'Daily points', view: 'Day by day', icon: '⭐', grants: ['daily-points', 'student-rewards'], page: 'student-rewards/teacher.html?tab=Reports', times: DATES, noTime: NO_PEREK, problems: 'absent, or 0 points or less saved', item: '' },
    { id: 'attendance', title: 'Attendance', view: 'Day by day', icon: '🗓️', grants: ['daily-points', 'student-rewards'], page: 'student-rewards/teacher.html?tab=Reports', times: DATES, noTime: NO_PEREK, problems: 'absent', item: '' },
    { id: 'checklist', title: 'Daily Checklist', view: 'One day', icon: '☑️', more: true, grants: ['daily-checklist'], page: 'daily-checklist/teacher.html', times: ['today', 'week', 'lastweek', 'custom'], fallback: 'today', oneDay: true, noTime: 'It shows one day at a time.', problems: 'something not answered', item: '' },
    { id: 'chayus', title: 'Chayus Meter', view: 'One day', icon: '🔥', more: true, grants: ['chayus-meter'], page: 'chayus-meter/teacher.html', times: ['today', 'week', 'lastweek', 'custom'], fallback: 'today', oneDay: true, noTime: 'It shows one day at a time.', problems: 'no result that day', item: '' },
    { id: 'mishnayos', title: 'Mishnayos Practice', view: 'Roster', icon: '📖', more: true, grants: ['posuk-practice-scroll'], page: 'record-mishnayos/teacher.html', times: ['any'], noTime: TOTALS, problems: 'not started', item: '' },
    { id: 'gematria', title: 'Gematria', view: 'Boys', icon: '🔢', more: true, grants: ['gematria'], page: 'gematria/teacher.html', times: ['any'], noTime: TOTALS, problems: 'not started', item: '' },
    { id: 'yiddish', title: 'Yiddish', view: 'Boys', icon: '🗣️', more: true, grants: ['yiddish'], page: 'yiddish/teacher.html', times: ['any'], noTime: TOTALS, problems: 'not started', item: '' },
    { id: 'wordbank', title: 'Word Bank', view: 'Boys', icon: '📚', more: true, grants: [], page: 'word-bank/teacher.html', times: ['any'], noTime: TOTALS, problems: 'no words collected', item: '' },
    { id: 'halacha', title: 'Halacha', view: 'Scrapbooks', icon: '📔', more: true, grants: ['halacha'], page: 'halacha/teacher.html', times: ['any'], noTime: TOTALS, problems: '', noProblems: 'It lists only boys who saved work.', item: '' }
  ];
  function tool(id) { for (var i = 0; i < TOOLS.length; i++) if (TOOLS[i].id === id) return TOOLS[i]; return null; }
  // firstClasses: the two original classes (et, wt) have this tool without a grant, as on the server.
  function toolsFor(row, classId) {
    var g = (row && row.toolGrants) || {};
    return TOOLS.filter(function (t) { return !t.grants.length || (t.firstClasses && (classId === 'et' || classId === 'wt')) || t.grants.some(function (k) { return g[k] === true; }); });
  }

  /* ---------- days (always New York school days, 'YYYY-MM-DD') ---------- */
  var nyFormat = null;
  function dayOf(ms) {
    if (!nyFormat) nyFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
    return nyFormat.format(new Date(Number(ms)));
  }
  function isDay(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
  function addDays(day, n) { var p = day.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)).toISOString().slice(0, 10); }
  function weekDay(day) { var p = day.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay(); }
  // The moment a New York day starts, in milliseconds (the clock changes twice a year, so it is found, not assumed).
  function startMs(day) {
    var p = day.split('-'), noon = Date.UTC(+p[0], +p[1] - 1, +p[2], 5);
    for (var h = -2; h <= 2; h++) { var t = noon + h * 3600000; if (dayOf(t) === day && dayOf(t - 1) !== day) return t; }
    return noon;
  }
  // -> {from, to} (both days included; '' = open)
  function range(time, today, from, to) {
    var sunday = addDays(today, -weekDay(today));
    if (time === 'today') return { from: today, to: today };
    if (time === 'week') return { from: sunday, to: addDays(sunday, 6) };
    if (time === 'lastweek') return { from: addDays(sunday, -7), to: addDays(sunday, -1) };
    if (time === 'custom') {
      var a = isDay(from) ? from : '', b = isDay(to) ? to : '';
      return a && b && a > b ? { from: b, to: a } : { from: a, to: b };
    }
    return { from: '', to: '' };
  }
  function shortDay(day) { var p = day.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); }
  function rangeText(r) {
    if (r.from && r.from === r.to) return shortDay(r.from);
    if (r.from && r.to) return shortDay(r.from) + ' – ' + shortDay(r.to);
    return r.from ? 'since ' + shortDay(r.from) : r.to ? 'until ' + shortDay(r.to) : 'any time';
  }

  /* ---------- the search box ---------- */
  var LETTERS = { 'א': 1, 'ב': 2, 'ג': 3, 'ד': 4, 'ה': 5, 'ו': 6, 'ז': 7, 'ח': 8, 'ט': 9, 'י': 10, 'כ': 20, 'ל': 30, 'מ': 40, 'נ': 50, 'ס': 60, 'ע': 70, 'פ': 80, 'צ': 90, 'ק': 100 };
  function num(s) {
    if (/^\d{1,3}$/.test(s)) return Number(s);
    var n = 0; s = s.replace(/["'׳״]/g, '');
    for (var i = 0; i < s.length; i++) { if (!LETTERS[s[i]]) return 0; n += LETTERS[s[i]]; }
    return n;
  }
  // "41:3", "41", "מא:ג", "perek 41" -> {perek, pasuk (0 = the whole perek)}; anything else -> null
  function pasukRef(text) {
    var m = /^(?:perek\s+|פרק\s+)?([\dא-ת"'׳״]{1,5})(?:\s*[:.,]\s*|\s+)?([\dא-ת"'׳״]{1,5})?$/i.exec(String(text || '').trim());
    if (!m) return null;
    var perek = num(m[1]), pasuk = m[2] ? num(m[2]) : 0;
    return perek && (!m[2] || pasuk) ? { perek: perek, pasuk: pasuk } : null;
  }
  function norm(name) { return String(name || '').toLowerCase().replace(/[^a-z0-9א-ת]+/g, ' ').trim(); }
  // A boy matches when every word he typed starts one of the boy's names ("mo la" finds Moshe Lapine).
  function matchBoys(text, roster) {
    var words = norm(text).split(' ').filter(Boolean);
    if (!words.length) return [];
    return Object.keys(roster || {}).filter(function (id) {
      var parts = norm(roster[id]).split(' ');
      return words.every(function (w) { return parts.some(function (p) { return p.indexOf(w) === 0; }); });
    });
  }

  /* ---------- filters + tool + class -> what the tool must show ----------
     state: {time, from, to, problems, text, boys: {classId: [ids]}}. Nothing here changes the state, so a filter a tool cannot
     use is only skipped for that tool and is still there for the next one. */
  function resolve(state, toolId, classId, roster, today) {
    var t = tool(toolId), text = String(state.text || '').trim();
    var time = t.times.indexOf(state.time) >= 0 ? state.time : (t.fallback || 'any');
    var r = range(time, today, state.from, state.to);
    var picked = ((state.boys || {})[classId] || []).filter(function (id) { return roster[id]; });
    var boys = picked.length ? picked : null, item = '', hint = '';
    if (text) {
      var hits = matchBoys(text, roster);
      if (t.item === 'pasuk' && pasukRef(text)) item = text;
      else if (hits.length) boys = boys ? boys.filter(function (id) { return hits.indexOf(id) >= 0; }) : hits;
      else if (t.item && t.item !== 'pasuk') item = text;
      else { boys = []; hint = 'No boy is named “' + text + '”.' + (t.item === 'pasuk' ? ' For a pasuk type 41:3.' : ''); }
      if (boys && !boys.length && !hint) hint = 'None of the boys you picked is named “' + text + '”.';
    }
    // One day at a time: the whole range goes to the page, which opens the newest day in it that has something saved. Never a day still to come.
    if (t.oneDay) { var d = r.to && r.to < today ? r.to : today; if (r.from && r.from > d) d = r.from; r = { from: r.from, to: d }; }
    return { tool: toolId, classId: classId, time: time, from: r.from, to: r.to, perek: time === 'perek', problems: !!state.problems && !!t.problems, item: item, boys: boys, roster: roster, hint: hint, today: today };
  }
  /* Which day a one-day tool opens: the newest day from..to on which one of these boys has something saved; if none of them has,
     the newest day any boy has; if nobody has, the last day of the range. saved: {'YYYY-MM-DD': [boy ids]}. */
  function pickDay(saved, from, to, wanted) {
    var days = Object.keys(saved || {}).filter(function (d) { return isDay(d) && saved[d].length && (!from || d >= from) && d <= to; }).sort().reverse();
    return days.filter(function (d) { return saved[d].some(wanted); })[0] || days[0] || to;
  }
  // The days to choose from: every day of a week or less; for a longer time only the days with something saved (and the last day).
  function daysToShow(saved, from, to) {
    var out = [], d;
    if (from && addDays(from, 6) >= to) { for (d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; }
    out = Object.keys(saved || {}).filter(function (x) { return isDay(x) && saved[x].length && (!from || x >= from) && x < to; }).sort();
    return out.concat(to);
  }
  // One plain line under the filters: what is on the screen now, and why a filter is not used here.
  function describe(f, state) {
    var t = tool(f.tool), out = [];
    out.push(f.boys ? (f.boys.length === 1 ? f.roster[f.boys[0]] : f.boys.length + ' boys') : 'All boys');
    if (t.oneDay) out.push(shortDay(f.day && f.day <= f.to && (!f.from || f.day >= f.from) ? f.day : f.to));
    else if (f.perek) out.push('this perek');
    else if (t.times.length > 1) out.push(f.time === 'today' || f.time === 'week' || f.time === 'lastweek' ? TIMES.filter(function (x) { return x[0] === f.time; })[0][1].toLowerCase() + ' (' + rangeText(f) + ')' : rangeText(f));
    if (f.problems) out.push('only: ' + t.problems);
    if (f.item) out.push('“' + f.item + '”');
    var skipped = state.time !== f.time && !(state.time === 'any') ? (t.noTime || '') : '';
    return { text: out.join(' · '), skipped: skipped };
  }
  function pageUrl(toolId, classId) {
    var p = tool(toolId).page;
    return '../' + p + (p.indexOf('?') < 0 ? '?' : '&') + 'class=' + encodeURIComponent(classId) + '&report=1&reportTool=' + toolId;
  }
  var DEFAULTS = { tool: '', time: 'week', from: '', to: '', problems: false, text: '', boys: {} };
  function clean(saved) {
    var s = saved && typeof saved === 'object' ? saved : {}, boys = {};
    Object.keys(s.boys && typeof s.boys === 'object' ? s.boys : {}).forEach(function (c) { if (Array.isArray(s.boys[c])) boys[c] = s.boys[c].filter(function (x) { return typeof x === 'string'; }); });
    return { tool: tool(s.tool) ? s.tool : '', time: TIMES.some(function (x) { return x[0] === s.time; }) ? s.time : 'week', from: isDay(s.from) ? s.from : '', to: isDay(s.to) ? s.to : '',
      problems: s.problems === true, text: String(s.text || '').slice(0, 80), boys: boys };
  }
  var api = { TOOLS: TOOLS, TIMES: TIMES, DEFAULTS: DEFAULTS, tool: tool, toolsFor: toolsFor, dayOf: dayOf, startMs: startMs, addDays: addDays, range: range, rangeText: rangeText, shortDay: shortDay,
    pasukRef: pasukRef, matchBoys: matchBoys, norm: norm, resolve: resolve, pickDay: pickDay, daysToShow: daysToShow, describe: describe, pageUrl: pageUrl, clean: clean };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.B3ReportsCore = api;
})(typeof self !== 'undefined' ? self : this);
