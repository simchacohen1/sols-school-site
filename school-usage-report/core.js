/* School usage report: pure logic. READ ONLY, it never saves anything.
   Takes the activity rows that Activity History builds (activity-history/core.js) and turns them into
   the three report tabs: Usage (no student names), Progress, Student detail. Also builds the CSV downloads.
   Used by school-usage-report/index.html and by tests/school-usage-report.test.cjs. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SchoolUsageCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DAY = 86400000;
  /* Tools in the report. kind: 'pct' = has a % score, 'count' = counted only.
     teacherPosted = the teacher records it (not a student action), so it does not make a student "active". */
  var TOOLS = [
    { id: 'posuk', label: 'Posuk Practice', kind: 'pct' },
    { id: 'chidon', label: 'Chidon', kind: 'pct' },
    { id: 'quiz', label: 'Weekly Quiz', kind: 'pct' },
    { id: 'rashi', label: 'Rashi Letters', kind: 'pct' },
    { id: 'shorashim', label: 'Shorashim (cards learned)', kind: 'count' },
    { id: 'chazara', label: 'Chazara', kind: 'count' },
    { id: 'chayus', label: 'Chayus Meter', kind: 'count' },
    { id: 'prize', label: 'Prize Store', kind: 'count' },
    { id: 'daily', label: 'Daily Points', kind: 'count', teacherPosted: true },
    { id: 'points', label: 'Teacher Points', kind: 'count', teacherPosted: true },
    { id: 'pointer', label: 'Class Pointer lessons', kind: 'count', teacherPosted: true, classLevel: true },
    /* From the usage log (usage-log.js, database node b3UsageLog: who / when / which class only). Opens by a teacher or a student
       count for the class; they never make a boy "active". Games are a student action and are counted per boy. */
    { id: 'activities', label: 'Class Activities opens', kind: 'count', teacherPosted: true, classLevel: true },
    { id: 'games', label: 'Games played', kind: 'count' }
  ];
  var TOOL_BY_ID = {};
  TOOLS.forEach(function (t) { TOOL_BY_ID[t.id] = t; });
  var isStudentTool = function (id) { var t = TOOL_BY_ID[id]; return !!t && !t.teacherPosted; };
  var SCORED = TOOLS.filter(function (t) { return t.kind === 'pct'; }).map(function (t) { return t.id; });

  /* Thresholds, kept in one place so the page can explain them. */
  var RULES = {
    minScoredPerTool: 3,       /* fewer scored tries than this: no average for that tool */
    minClassScored: 8,         /* fewer scored tries in the whole class: "too little data to judge" */
    minActiveShare: 0.5,       /* fewer than this share of the boys active: "too little data to judge" */
    trendWeeks: 4,             /* weeks (ending with the chosen period) used for the trend */
    trendDelta: 5,             /* points of change that count as improving / dropping */
    lowScore: 60,              /* a boy average under this is "low" */
    lowMinScored: 5,           /* ...but only with at least this many scored tries */
    strongScore: 85,
    inactiveDays: 14           /* no activity for this long, while the class itself is active */
  };

  var obj = function (v) { return v && typeof v === 'object' ? v : {}; };
  var avg = function (a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; };
  var round = function (n) { return n === null || n === undefined ? null : Math.round(n); };

  /* ---------- Periods (weeks run Sunday to Saturday, like Activity History) ---------- */
  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function periodRange(kind, now, custom) {
    var d = new Date(now || Date.now()); d.setHours(12, 0, 0, 0);
    var add = function (n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; };
    if (kind === 'lastweek') return { from: ymd(add(-d.getDay() - 7)), to: ymd(add(-d.getDay() - 1)) };
    if (kind === 'month') return { from: ymd(new Date(d.getFullYear(), d.getMonth(), 1, 12)), to: ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12)) };
    if (kind === 'custom') return { from: (custom && custom.from) || '', to: (custom && custom.to) || '' };
    return { from: ymd(add(-d.getDay())), to: ymd(add(6 - d.getDay())) }; /* this week */
  }
  function dayStart(s) { if (!s) return 0; var t = new Date(s + 'T00:00:00').getTime(); return isFinite(t) ? t : 0; }
  function dayEnd(s) { if (!s) return Infinity; var t = new Date(s + 'T23:59:59.999').getTime(); return isFinite(t) ? t : Infinity; }
  function bounds(range) { return { from: dayStart(range.from), to: dayEnd(range.to) }; }

  /* ---------- Grade of a class ---------- */
  function gradeOf(cls) {
    var g = String(obj(cls).grade == null ? '' : cls.grade).trim();
    if (g) return /^\d+$/.test(g) ? 'Grade ' + Number(g) : g;
    /* Our class names start with B and the grade number: "B3 ET" is grade 3, "B5 ET Morning" grade 5, "B8 ET2" grade 8.
       This is checked first, so a number later in the name (the "2" in "ET2") is never taken for the grade. */
    var bn = String(obj(cls).name || '').match(/^\s*b\s*(\d{1,2})(?!\d)/i);
    if (bn && Number(bn[1]) >= 1 && Number(bn[1]) <= 12) return 'Grade ' + Number(bn[1]);
    var m = String(obj(cls).name || '').match(/(\d{1,2})\s*(?:st|nd|rd|th)?\b/i);
    if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return 'Grade ' + Number(m[1]);
    return 'Grade not set';
  }
  function gradeOrder(g) { var m = /(\d+)/.exec(g); return m ? Number(m[1]) : 99; }

  /* ---------- Rows ---------- */
  /* Usage log events of ONE class [{tool, by, at, game?}] -> report rows. Lessons that are still saved as Class Pointer sessions
     (sessionRows) are used only for the time before this class's first logged lesson, so a lesson is never counted twice.
     A game counts for a boy only when the log's student id is a member of the class. */
  function usageLogRows(o) {
    var events = o.events, studentIds = {}, sessionRows = o.sessionRows || [], out = [];
    (o.studentIds || []).forEach(function (id) { studentIds[id] = 1; });
    Object.keys(obj(events)).forEach(function (k) {
      var e = obj(events[k]), at = Number(e.at);
      if (!(at > 0) || !e.tool) return;
      var tool = e.tool === 'class-pointer' ? 'pointer' : e.tool === 'class-activities' ? 'activities' : e.tool === 'game' ? 'games' : '';
      if (!tool) return;
      if (tool === 'games' && !studentIds[e.by]) return;
      out.push({ id: 'usage:' + o.classId + ':' + k, sid: tool === 'games' ? e.by : '', student: '', classId: o.classId, className: o.className, tool: tool, when: at,
        what: tool === 'pointer' ? 'Class Pointer lesson' : tool === 'activities' ? 'Class Activities opened' : 'Game opened' + (e.game ? ': ' + e.game : ''), result: '', status: '' });
    });
    var firstPointer = 0;
    out.forEach(function (r) { if (r.tool === 'pointer' && (!firstPointer || r.when < firstPointer)) firstPointer = r.when; });
    var kept = sessionRows.filter(function (r) { return !firstPointer || r.when < firstPointer; });
    return kept.concat(out);
  }

  /* Adds the derived Chidon rows (the Questions part of a Posuk Practice try) and gives every row a numeric score or null. */
  function prepare(rows) {
    var out = [];
    (rows || []).forEach(function (r) {
      if (!r || !TOOL_BY_ID[r.tool]) return;
      if (r.tool === 'posuk') {
        var sc = obj(r.scores);
        var read = typeof sc.read === 'number' ? sc.read : (typeof sc.trans === 'number' ? sc.trans : null);
        out.push(Object.assign({}, r, { score: read }));
        if (typeof sc.comp === 'number') out.push(Object.assign({}, r, { tool: 'chidon', id: r.id + '#chidon', score: sc.comp }));
        return;
      }
      out.push(Object.assign({}, r, { score: typeof r.score === 'number' ? r.score : null }));
    });
    return out;
  }
  function inRange(rows, b) { return rows.filter(function (r) { return r.when && r.when >= b.from && r.when <= b.to; }); }

  /* Weekly buckets (Sunday-start) ending with the week that contains `endMs`. Returns [{start,end}] oldest first. */
  function weekBuckets(endMs, n) {
    var d = new Date(Math.min(endMs, Date.now() + 7 * DAY)); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - d.getDay());
    var out = [];
    for (var i = n - 1; i >= 0; i--) { var s = new Date(d.getTime()); s.setDate(s.getDate() - 7 * i); var e = new Date(s.getTime()); e.setDate(e.getDate() + 7); out.push({ start: s.getTime(), end: e.getTime() - 1 }); }
    return out;
  }
  /* improving / flat / dropping / unknown, from the weekly averages of one set of scored rows. */
  function trendOf(scoredRows, endMs) {
    var buckets = weekBuckets(endMs, RULES.trendWeeks).map(function (b) {
      var s = scoredRows.filter(function (r) { return r.when >= b.start && r.when <= b.end; }).map(function (r) { return r.score; });
      return { start: b.start, n: s.length, avg: s.length ? avg(s) : null };
    });
    var usable = buckets.filter(function (b) { return b.n >= 2; });
    var trend = 'unknown';
    if (usable.length >= 2) {
      var half = Math.floor(usable.length / 2);
      var first = avg(usable.slice(0, half).map(function (b) { return b.avg; })), last = avg(usable.slice(usable.length - half).map(function (b) { return b.avg; }));
      var delta = last - first;
      trend = delta >= RULES.trendDelta ? 'improving' : delta <= -RULES.trendDelta ? 'dropping' : 'flat';
    }
    return { trend: trend, weeks: buckets.map(function (b) { return { start: b.start, n: b.n, avg: round(b.avg) }; }) };
  }

  /* ---------- Usage tab ----------
     input: { rows (prepared), classes:[{id,name,schoolId,schoolName,grade,teacherIds}], students:[{id,classId}],
              teachers:[{id,name,schoolId,classIds}], range:{from,to} }  */
  function usage(input) {
    var b = bounds(input.range), rows = inRange(input.rows, b);
    var classMap = {}, totalByClass = {};
    input.classes.forEach(function (c) { classMap[c.id] = c; totalByClass[c.id] = 0; });
    input.students.forEach(function (s) { if (totalByClass[s.classId] !== undefined) totalByClass[s.classId]++; });
    var perClass = {};
    input.classes.forEach(function (c) { perClass[c.id] = { activities: 0, tools: {}, active: {} }; });
    var toolTotals = {}; TOOLS.forEach(function (t) { toolTotals[t.id] = 0; });
    rows.forEach(function (r) {
      var pc = perClass[r.classId]; if (!pc) return;
      pc.tools[r.tool] = (pc.tools[r.tool] || 0) + 1;
      toolTotals[r.tool]++;
      if (isStudentTool(r.tool)) { pc.activities++; pc.active[r.sid] = 1; }
    });
    var schools = {};
    input.classes.forEach(function (c) {
      var sid = c.schoolId || '_none', sch = schools[sid] || (schools[sid] = { id: sid, name: c.schoolName || 'No school set', grades: {} });
      var g = c.grade || gradeOf(c), gr = sch.grades[g] || (sch.grades[g] = { grade: g, classes: [] });
      var pc = perClass[c.id], total = totalByClass[c.id];
      var toolCount = Object.keys(pc.tools).filter(function (t) { return pc.tools[t] > 0; }).length;
      gr.classes.push({
        id: c.id, name: c.name, total: total, active: Object.keys(pc.active).length, activities: pc.activities,
        tools: pc.tools, toolCount: toolCount, teachers: (c.teacherNames || []).slice(), noActivity: pc.activities === 0 && toolCount === 0
      });
    });
    var schoolList = Object.keys(schools).map(function (k) {
      var s = schools[k];
      s.grades = Object.keys(s.grades).map(function (g) { s.grades[g].classes.sort(function (a, b) { return a.name.localeCompare(b.name); }); return s.grades[g]; })
        .sort(function (a, b) { return gradeOrder(a.grade) - gradeOrder(b.grade) || a.grade.localeCompare(b.grade); });
      return s;
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    var teachers = input.teachers.map(function (t) {
      var tools = {}, total = 0;
      (t.classIds || []).forEach(function (cid) { var pc = perClass[cid]; if (!pc) return; Object.keys(pc.tools).forEach(function (k) { tools[k] = (tools[k] || 0) + pc.tools[k]; total += pc.tools[k]; }); });
      return { id: t.id, name: t.name, schoolName: t.schoolName || '', classNames: (t.classIds || []).map(function (c) { return classMap[c] ? classMap[c].name : c; }), tools: tools, total: total, noActivity: total === 0 };
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    var ranked = TOOLS.map(function (t) { return { id: t.id, label: t.label, count: toolTotals[t.id] }; });
    var used = ranked.filter(function (t) { return t.count > 0; }).sort(function (a, b) { return b.count - a.count; });
    var unused = ranked.filter(function (t) { return t.count === 0; });
    return {
      schools: schoolList, teachers: teachers, toolTotals: ranked,
      most: used.slice(0, 3), least: unused.length ? unused : used.slice(-3).reverse(), leastIsUnused: unused.length > 0,
      noActivityClasses: [].concat.apply([], schoolList.map(function (s) { return [].concat.apply([], s.grades.map(function (g) { return g.classes.filter(function (c) { return c.noActivity; }).map(function (c) { return { school: s.name, name: c.name }; }); })); })),
      noActivityTeachers: teachers.filter(function (t) { return t.noActivity; })
    };
  }

  /* ---------- Progress tab ----------
     input: { rows (prepared), classes, students:[{id,name,classId}], range, now } */
  function toolAverages(rows) {
    var out = {};
    SCORED.forEach(function (id) {
      var s = rows.filter(function (r) { return r.tool === id && typeof r.score === 'number'; }).map(function (r) { return r.score; });
      out[id] = { n: s.length, avg: s.length >= RULES.minScoredPerTool ? round(avg(s)) : null };
    });
    return out;
  }
  function progress(input) {
    var now = input.now || Date.now(), b = bounds(input.range);
    var endMs = b.to === Infinity ? now : b.to;
    var inPeriod = inRange(input.rows, b);
    var lastSeen = {};
    input.rows.forEach(function (r) { if (isStudentTool(r.tool) && r.when && (!lastSeen[r.sid] || r.when > lastSeen[r.sid])) lastSeen[r.sid] = r.when; });
    var classes = input.classes.map(function (c) {
      var studs = input.students.filter(function (s) { return s.classId === c.id; });
      var cRows = inPeriod.filter(function (r) { return r.classId === c.id; });
      var cAll = input.rows.filter(function (r) { return r.classId === c.id; });
      var activeIds = {}; cRows.forEach(function (r) { if (isStudentTool(r.tool)) activeIds[r.sid] = 1; });
      var scored = cRows.filter(function (r) { return typeof r.score === 'number'; });
      var activeShare = studs.length ? Object.keys(activeIds).length / studs.length : 0;
      var enough = scored.length >= RULES.minClassScored && activeShare >= RULES.minActiveShare;
      var reason = enough ? '' : scored.length < RULES.minClassScored
        ? 'Only ' + scored.length + ' scored ' + (scored.length === 1 ? 'try' : 'tries') + ' in this period (needs ' + RULES.minClassScored + ').'
        : 'Only ' + Object.keys(activeIds).length + ' of ' + studs.length + ' boys were active (needs at least half).';
      var tools = {};
      var perTool = toolAverages(cRows);
      SCORED.forEach(function (id) {
        var t = trendOf(cAll.filter(function (r) { return r.tool === id && typeof r.score === 'number'; }), endMs);
        tools[id] = { avg: perTool[id].avg, n: perTool[id].n, trend: perTool[id].avg === null ? 'unknown' : t.trend, weeks: t.weeks };
      });
      var cards = cRows.filter(function (r) { return r.tool === 'shorashim'; }).length;
      var classActive14 = cAll.some(function (r) { return isStudentTool(r.tool) && r.when && r.when >= endMs - RULES.inactiveDays * DAY && r.when <= endMs + DAY; });
      var students = studs.map(function (s) {
        var sr = cRows.filter(function (r) { return r.sid === s.id; });
        var avgs = toolAverages(sr);
        var scoredAll = sr.filter(function (r) { return typeof r.score === 'number'; }).map(function (r) { return r.score; });
        var overall = scoredAll.length ? round(avg(scoredAll)) : null;
        var strengths = [], weak = [];
        SCORED.forEach(function (id) { var a = avgs[id].avg; if (a === null) return; if (a >= RULES.strongScore) strengths.push(TOOL_BY_ID[id].label + ' ' + a + '%'); else if (a < RULES.lowScore) weak.push(TOOL_BY_ID[id].label + ' ' + a + '%'); });
        var last = lastSeen[s.id] || 0, idleDays = last ? Math.floor((endMs - last) / DAY) : null;
        var flags = [];
        if (enough && overall !== null && scoredAll.length >= RULES.lowMinScored && overall < RULES.lowScore) flags.push('Low scores');
        if (classActive14 && (!last || idleDays >= RULES.inactiveDays)) flags.push(last ? 'No activity for ' + idleDays + ' days' : 'No activity at all');
        return { id: s.id, name: s.name, avgs: avgs, overall: overall, scored: scoredAll.length, cards: sr.filter(function (r) { return r.tool === 'shorashim'; }).length,
          strengths: strengths, weak: weak, flags: flags, lastActive: last, activities: sr.filter(function (r) { return isStudentTool(r.tool); }).length };
      }).sort(function (a, b) { return b.flags.length - a.flags.length || a.name.localeCompare(b.name); });
      var overallClass = scored.length ? round(avg(scored.map(function (r) { return r.score; }))) : null;
      return { id: c.id, name: c.name, schoolName: c.schoolName || '', grade: c.grade || gradeOf(c), enough: enough, reason: reason, total: studs.length,
        active: Object.keys(activeIds).length, scored: scored.length, overall: overallClass, tools: tools, cards: cards, students: students };
    });
    var grades = {};
    classes.forEach(function (c) { (grades[c.schoolName + '|' + c.grade] = grades[c.schoolName + '|' + c.grade] || { schoolName: c.schoolName, grade: c.grade, classes: [] }).classes.push(c); });
    return { classes: classes, grades: Object.keys(grades).map(function (k) { return grades[k]; }).sort(function (a, b) { return a.schoolName.localeCompare(b.schoolName) || gradeOrder(a.grade) - gradeOrder(b.grade); }) };
  }

  /* ---------- Student detail tab ---------- */
  function studentDetail(input) {
    var b = bounds(input.range), inPeriod = inRange(input.rows, b);
    return input.students.map(function (s) {
      var sr = inPeriod.filter(function (r) { return r.sid === s.id && isStudentTool(r.tool); });
      var tools = {}; sr.forEach(function (r) { tools[r.tool] = (tools[r.tool] || 0) + 1; });
      var last = 0; input.rows.forEach(function (r) { if (r.sid === s.id && isStudentTool(r.tool) && r.when > last) last = r.when; });
      return { id: s.id, name: s.name, className: s.className || '', schoolName: s.schoolName || '', tools: tools, toolNames: Object.keys(tools).map(function (t) { return TOOL_BY_ID[t].label; }), activities: sr.length, lastActive: last };
    }).sort(function (a, b) { return a.className.localeCompare(b.className) || a.name.localeCompare(b.name); });
  }

  /* ---------- CSV ---------- */
  function cell(v) {
    var s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; /* spreadsheets must not run text as a formula */
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCsv(header, lines) {
    return '﻿' + [header].concat(lines).map(function (l) { return l.map(cell).join(','); }).join('\r\n') + '\r\n';
  }
  var toolLabel = function (id) { return TOOL_BY_ID[id].label; };
  function usageCsv(u) {
    var h = ['School', 'Grade', 'Class', 'Teacher(s)', 'Students', 'Active students', 'Activities', 'Tools used'].concat(TOOLS.map(function (t) { return t.label; }));
    var lines = [];
    u.schools.forEach(function (s) { s.grades.forEach(function (g) { g.classes.forEach(function (c) {
      lines.push([s.name, g.grade, c.name, c.teachers.join('; '), c.total, c.active, c.activities, c.toolCount].concat(TOOLS.map(function (t) { return c.tools[t.id] || 0; })));
    }); }); });
    lines.push([]);
    lines.push(['Teacher usage (activity in the teacher\'s classes)']);
    lines.push(['School', 'Teacher', 'Classes', 'Total'].concat(TOOLS.map(function (t) { return t.label; })));
    u.teachers.forEach(function (t) { lines.push([t.schoolName, t.name, t.classNames.join('; '), t.total].concat(TOOLS.map(function (x) { return t.tools[x.id] || 0; }))); });
    return toCsv(h, lines);
  }
  function progressCsv(p) {
    var h = ['School', 'Grade', 'Class', 'Boy', 'Enough data', 'Overall %'].concat([].concat.apply([], SCORED.map(function (id) { return [toolLabel(id) + ' %', toolLabel(id) + ' tries']; })), ['Shorashim cards learned', 'Strengths', 'Weak spots', 'Flags', 'Last active']);
    var lines = [];
    p.classes.forEach(function (c) {
      lines.push([c.schoolName, c.grade, c.name, '(whole class)', c.enough ? 'Yes' : 'No: ' + c.reason, c.overall].concat([].concat.apply([], SCORED.map(function (id) { return [c.tools[id].avg, c.tools[id].n + ' (' + c.tools[id].trend + ')']; })), [c.cards, '', '', '', '']));
      c.students.forEach(function (s) {
        lines.push([c.schoolName, c.grade, c.name, s.name, '', s.overall].concat([].concat.apply([], SCORED.map(function (id) { return [s.avgs[id].avg, s.avgs[id].n]; })), [s.cards, s.strengths.join('; '), s.weak.join('; '), s.flags.join('; '), s.lastActive ? new Date(s.lastActive).toISOString().slice(0, 10) : '']));
      });
    });
    return toCsv(h, lines);
  }
  function studentsCsv(list) {
    var h = ['School', 'Class', 'Student', 'Activities', 'Tools used', 'Last active'];
    return toCsv(h, list.map(function (s) { return [s.schoolName, s.className, s.name, s.activities, s.toolNames.join('; '), s.lastActive ? new Date(s.lastActive).toISOString().slice(0, 10) : 'Never']; }));
  }

  return { TOOLS: TOOLS, TOOL_BY_ID: TOOL_BY_ID, RULES: RULES, SCORED: SCORED, isStudentTool: isStudentTool, periodRange: periodRange, gradeOf: gradeOf, gradeOrder: gradeOrder,
    prepare: prepare, usageLogRows: usageLogRows, inRange: inRange, bounds: bounds, weekBuckets: weekBuckets, trendOf: trendOf, usage: usage, progress: progress, studentDetail: studentDetail,
    toCsv: toCsv, usageCsv: usageCsv, progressCsv: progressCsv, studentsCsv: studentsCsv, dayStart: dayStart, dayEnd: dayEnd };
});
