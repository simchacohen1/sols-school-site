/* Principal Dashboard: pure logic. READ ONLY, it never saves anything to the database.
   Turns the light usage data of ONE school (its classes, teachers, usage-log events, quizzes) into the dashboard cards,
   the headline sentence and the drill-down lists. Used by principal-dashboard/dashboard.js and tests/principal-dashboard.test.cjs.

   Honesty rule: when something cannot be computed yet (the usage log started on a certain day, boys joining a Class Pointer
   lesson is not recorded) the number is null and the page shows "Not enough data yet", never a made-up zero. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PrincipalDashboardCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DAY = 86400000;
  var obj = function (v) { return v && typeof v === 'object' ? v : {}; };

  /* Teacher actions. 'pointer' (Class Pointer lesson started), 'activities' (teacher opened Class Activities), 'quiz' (Quiz Center given). */
  var TEACHER_TOOLS = [
    { id: 'pointer', label: 'Class Pointer' },
    { id: 'quiz', label: 'Quiz Center' },
    { id: 'activities', label: 'Class Activities' }
  ];
  /* Student side (what the boys do themselves). 'games' comes from the usage log; the rest from the boys' own records. */
  var STUDENT_TOOLS = [
    { id: 'shorashim', label: 'Shorashim', kind: 'count', unit: 'cards learned' },
    { id: 'posuk', label: 'Posuk Practice', kind: 'pct' },
    { id: 'chidon', label: 'Chidon', kind: 'pct' },
    { id: 'quiz', label: 'Quiz Center', kind: 'pct' },
    { id: 'rashi', label: 'Rashi Letters', kind: 'pct' },
    { id: 'chazara', label: 'Chazara', kind: 'count', unit: 'times' },
    { id: 'games', label: 'Games', kind: 'count', unit: 'times' }
  ];
  var TOOL_LABEL = {};
  TEACHER_TOOLS.concat(STUDENT_TOOLS).forEach(function (t) { TOOL_LABEL[t.id] = t.label; });
  TOOL_LABEL.activities = 'Class Activities';
  var isTeacherTool = function (id) { return TEACHER_TOOLS.some(function (t) { return t.id === id; }); };

  /* ---------- Cards, in the default order; `on` = shown until the principal changes it ---------- */
  var CARDS = [
    { id: 'activity', title: 'Teacher activity', on: true },
    { id: 'notStarted', title: 'Not started yet', on: true },
    { id: 'participation', title: 'Class participation', on: true },
    { id: 'trend', title: 'Weekly trend', on: true },
    { id: 'tools', title: 'Most-used tools', on: false },
    { id: 'pointer', title: 'Class Pointer lessons', on: false },
    { id: 'quiz', title: 'Quiz Center and Nigri', on: false },
    { id: 'newTools', title: 'New this period', on: false }
  ];
  var CARD_IDS = CARDS.map(function (c) { return c.id; });
  /* saved = {order:[ids], hidden:[ids], shown:[ids]} (anything unknown is ignored). Always returns every card once. */
  function normalizeLayout(saved) {
    var s = obj(saved), order = [], seen = {};
    (Array.isArray(s.order) ? s.order : []).forEach(function (id) { if (CARD_IDS.indexOf(id) !== -1 && !seen[id]) { seen[id] = 1; order.push(id); } });
    CARD_IDS.forEach(function (id) { if (!seen[id]) order.push(id); });
    var hidden = Array.isArray(s.hidden) ? s.hidden : [], shown = Array.isArray(s.shown) ? s.shown : [];
    return order.map(function (id) {
      var def = CARDS.filter(function (c) { return c.id === id; })[0];
      var on = hidden.indexOf(id) !== -1 ? false : shown.indexOf(id) !== -1 ? true : def.on;
      return { id: id, title: def.title, on: on };
    });
  }
  /* The small record that is saved for the principal. */
  function layoutToSave(layout) {
    return { order: layout.map(function (c) { return c.id; }),
      hidden: layout.filter(function (c) { return !c.on; }).map(function (c) { return c.id; }),
      shown: layout.filter(function (c) { return c.on; }).map(function (c) { return c.id; }) };
  }
  function moveCard(layout, id, delta) {
    var a = layout.slice(), i = a.map(function (c) { return c.id; }).indexOf(id), j = i + delta;
    if (i < 0 || j < 0 || j >= a.length) return a;
    var t = a[i]; a[i] = a[j]; a[j] = t; return a;
  }

  /* ---------- Time picker: this week / last week / last 30 days, each with the period before it ---------- */
  var PERIODS = [
    { id: 'week', label: 'This week' },
    { id: 'lastweek', label: 'Last week' },
    { id: 'last30', label: 'Last 30 days' }
  ];
  function ymd(ms) { var d = new Date(ms); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function shortDate(ms) { return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
  function periodRange(kind, now) {
    var d = new Date(now == null ? Date.now() : now); d.setHours(0, 0, 0, 0);
    var sunday = new Date(d.getTime()); sunday.setDate(sunday.getDate() - sunday.getDay());
    var start, len;
    if (kind === 'lastweek') { start = new Date(sunday.getTime()); start.setDate(start.getDate() - 7); len = 7; }
    else if (kind === 'last30') { start = new Date(d.getTime()); start.setDate(start.getDate() - 29); len = 30; }
    else { start = sunday; len = 7; }
    var end = new Date(start.getTime()); end.setDate(end.getDate() + len);
    var pStart = new Date(start.getTime()); pStart.setDate(pStart.getDate() - len);
    var name = kind === 'lastweek' ? 'last week' : kind === 'last30' ? 'the last 30 days' : 'this week';
    var prevName = kind === 'lastweek' ? 'the week before' : kind === 'last30' ? 'the 30 days before' : 'last week';
    return { kind: kind === 'lastweek' || kind === 'last30' ? kind : 'week', from: start.getTime(), to: end.getTime() - 1, prevFrom: pStart.getTime(), prevTo: start.getTime() - 1,
      name: name, prevName: prevName, text: shortDate(start.getTime()) + ' to ' + shortDate(Math.min(end.getTime() - 1, d.getTime() + DAY - 1)) };
  }
  /* 8 Sunday-start weeks, oldest first, the last one is the week that contains `now`. */
  function weekBuckets(now, n) {
    var d = new Date(now == null ? Date.now() : now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - d.getDay());
    var out = [];
    for (var i = (n || 8) - 1; i >= 0; i--) { var s = new Date(d.getTime()); s.setDate(s.getDate() - 7 * i); var e = new Date(s.getTime()); e.setDate(e.getDate() + 7); out.push({ from: s.getTime(), to: e.getTime() - 1 }); }
    return out;
  }

  /* ---------- Indexing ----------
     data = { classes:[{id,name,grade,teacherIds,studentIds}], teachers:[{id,name,classIds}],
              events:[{classId,tool,when,by,game,session,studentEvent}],   teacher actions have studentEvent false
              quizzes:[{id,classId,when,nigriCount,nigriSent}], completions:[{classId,sid,when}], logSince (ms of first usage-log event, 0 = none) } */
  function teacherActions(data) {
    var byClass = {}, out = [];
    (data.teachers || []).forEach(function (t) { (t.classIds || []).forEach(function (c) { (byClass[c] = byClass[c] || []).push(t.id); }); });
    (data.events || []).forEach(function (e) {
      if (e.studentEvent || !isTeacherToolEvent(e.tool)) return;
      (byClass[e.classId] || []).forEach(function (tid) { out.push({ teacherId: tid, classId: e.classId, tool: e.tool, when: e.when, session: e.session || '' }); });
    });
    (data.quizzes || []).forEach(function (q) {
      (byClass[q.classId] || []).forEach(function (tid) { out.push({ teacherId: tid, classId: q.classId, tool: 'quiz', when: q.when, quizId: q.id }); });
    });
    return out;
  }
  function isTeacherToolEvent(tool) { return tool === 'pointer' || tool === 'activities'; }
  var inRange = function (t, from, to) { return t >= from && t <= to; };

  /* Boys who took part (did something themselves) in the range: games / Class Activities opens by a boy, or a finished Quiz Center. */
  function joinedBoys(data, from, to, classId) {
    var set = {};
    (data.events || []).forEach(function (e) { if (e.studentEvent && e.by && (!classId || e.classId === classId) && inRange(e.when, from, to)) set[e.classId + ':' + e.by] = 1; });
    (data.completions || []).forEach(function (c) { if ((!classId || c.classId === classId) && inRange(c.when, from, to)) set[c.classId + ':' + c.sid] = 1; });
    return set;
  }

  /* Is a whole range before the usage log began? Then a Class Pointer / Class Activities count of 0 would be wrong. */
  function logCovers(data, from, to) { return !!data.logSince && to >= data.logSince; }

  function build(data, range, now) {
    var classes = data.classes || [], teachers = data.teachers || [];
    var acts = teacherActions(data), classById = {};
    classes.forEach(function (c) { classById[c.id] = c; });
    var covered = logCovers(data, range.from, range.to), prevCovered = logCovers(data, range.prevFrom, range.prevTo);
    var joinedNow = joinedBoys(data, range.from, range.to), joinedPrev = joinedBoys(data, range.prevFrom, range.prevTo);
    var boysTotal = function (cids) { var n = 0; cids.forEach(function (c) { n += classById[c] ? (classById[c].studentIds || []).length : 0; }); return n; };
    var joinedIn = function (set, cids) { var n = 0; cids.forEach(function (c) { (classById[c] ? classById[c].studentIds : []).forEach(function (s) { if (set[c + ':' + s]) n++; }); }); return n; };

    var per = teachers.map(function (t) {
      var mine = acts.filter(function (a) { return a.teacherId === t.id; });
      var cur = mine.filter(function (a) { return inRange(a.when, range.from, range.to); }), prev = mine.filter(function (a) { return inRange(a.when, range.prevFrom, range.prevTo); });
      var tools = {}; cur.forEach(function (a) { tools[a.tool] = (tools[a.tool] || 0) + 1; });
      var lessons = (tools.pointer || 0) + (tools.quiz || 0);
      var boys = boysTotal(t.classIds || []), joined = joinedIn(joinedNow, t.classIds || []);
      var last = 0, first = {}; mine.forEach(function (a) { if (a.when > last) last = a.when; if (!first[a.tool] || a.when < first[a.tool]) first[a.tool] = a.when; });
      var perClass = {}, byClassTool = {};
      cur.forEach(function (a) { perClass[a.classId] = (perClass[a.classId] || 0) + 1; var m = byClassTool[a.classId] || (byClassTool[a.classId] = {}); m[a.tool] = (m[a.tool] || 0) + 1; });
      return { id: t.id, name: t.name, classIds: (t.classIds || []).slice(), classNames: (t.classIds || []).map(function (c) { return classById[c] ? classById[c].name : c; }),
        tools: tools, toolCount: Object.keys(tools).length, total: cur.length, lessons: lessons, active: cur.length > 0, prevActive: prev.length > 0, prevTotal: prev.length,
        boys: boys, joined: joined, joinPct: boys ? Math.round(joined / boys * 100) : null, last: last, first: first, perClass: perClass, byClassTool: byClassTool };
    });

    var activeNow = per.filter(function (t) { return t.active; }), activePrev = per.filter(function (t) { return t.prevActive; });
    var headline = {
      teachers: per.length, active: activeNow.length, prevActive: activePrev.length, known: covered || activeNow.length > 0, prevKnown: prevCovered || activePrev.length > 0,
      sentence: ''
    };
    headline.sentence = headlineSentence(headline, range);

    var cls = classes.map(function (c) {
      var boys = (c.studentIds || []).length, joined = joinedIn(joinedNow, [c.id]), prevJoined = joinedIn(joinedPrev, [c.id]);
      return { id: c.id, name: c.name, grade: c.grade || '', teacherNames: (c.teacherNames || []).slice(), boys: boys, joined: joined, pct: boys ? Math.round(joined / boys * 100) : null,
        prevPct: boys ? Math.round(prevJoined / boys * 100) : null };
    });

    /* Most-used tools, this period vs the one before. Class Pointer / Activities / games come from the usage log only. */
    var toolRows = [
      { id: 'pointer', label: 'Class Pointer', log: true }, { id: 'quiz', label: 'Quiz Center', log: false }, { id: 'activities', label: 'Class Activities', log: true }, { id: 'games', label: 'Games', log: true }
    ].map(function (t) {
      var c = 0, p = 0;
      if (t.id === 'games') {
        (data.events || []).forEach(function (e) { if (e.tool === 'games' && inRange(e.when, range.from, range.to)) c++; else if (e.tool === 'games' && inRange(e.when, range.prevFrom, range.prevTo)) p++; });
      } else if (t.id === 'activities') {
        (data.events || []).forEach(function (e) { if (e.tool !== 'activities') return; if (inRange(e.when, range.from, range.to)) c++; else if (inRange(e.when, range.prevFrom, range.prevTo)) p++; });
      } else {
        var seenC = {}, seenP = {};
        acts.forEach(function (a) { if (a.tool !== t.id) return; var k = a.classId + ':' + (a.session || a.quizId || a.when);
          if (inRange(a.when, range.from, range.to)) seenC[k] = 1; else if (inRange(a.when, range.prevFrom, range.prevTo)) seenP[k] = 1; });
        c = Object.keys(seenC).length; p = Object.keys(seenP).length;
      }
      var ok = !t.log || covered, pok = !t.log || prevCovered;
      return { id: t.id, label: t.label, count: ok ? c : null, prev: pok ? p : null };
    }).sort(function (a, b) { return (b.count || 0) - (a.count || 0); });

    /* Weekly trend, last 8 weeks. A week that ended before the usage log began is "no data", not zero. */
    var weeks = weekBuckets(now, 8).map(function (w) {
      var known = !data.logSince ? false : w.to >= data.logSince;
      var act = {}, lessonKeys = {};
      acts.forEach(function (a) { if (!inRange(a.when, w.from, w.to)) return; act[a.teacherId] = 1; if (a.tool === 'pointer' || a.tool === 'quiz') lessonKeys[a.classId + ':' + a.tool + ':' + (a.session || a.quizId || a.when)] = 1; });
      var activeT = Object.keys(act).length, lessons = Object.keys(lessonKeys).length;
      return { from: w.from, to: w.to, label: shortDate(w.from), known: known || activeT > 0, partial: !!data.logSince && w.from < data.logSince && w.to >= data.logSince,
        active: known || activeT > 0 ? activeT : null, lessons: known || activeT > 0 ? lessons : null };
    });

    /* Not started: never used any teacher tool since the log began. */
    var notStarted = per.filter(function (t) { return !t.last; }).map(function (t) { return { id: t.id, name: t.name, daysSince: null, last: 0 }; })
      .concat(per.filter(function (t) { return t.last && !t.active; }).map(function (t) { return { id: t.id, name: t.name, last: t.last, daysSince: Math.floor(((now == null ? Date.now() : now) - t.last) / DAY) }; }))
      .sort(function (a, b) { return (a.last || 0) - (b.last || 0) || a.name.localeCompare(b.name); });

    /* Class Pointer per teacher and Quiz Center per teacher */
    var pointer = per.map(function (t) { return { id: t.id, name: t.name, lessons: covered ? (t.tools.pointer || 0) : null }; }).sort(function (a, b) { return (b.lessons || 0) - (a.lessons || 0) || a.name.localeCompare(b.name); });
    var quizByTeacher = per.map(function (t) {
      var qs = acts.filter(function (a) { return a.teacherId === t.id && a.tool === 'quiz' && inRange(a.when, range.from, range.to); }).map(function (a) { return a.quizId; });
      var sent = (data.quizzes || []).filter(function (q) { return qs.indexOf(q.id) !== -1 && q.nigriSent; }).length;
      return { id: t.id, name: t.name, given: qs.length, sent: sent };
    }).sort(function (a, b) { return b.given - a.given || a.name.localeCompare(b.name); });

    /* New this period: the first time ever a teacher used a tool, inside the period. Needs the log to start before the period. */
    var newKnown = !!data.logSince && data.logSince < range.from;
    var newTools = [];
    if (newKnown) per.forEach(function (t) { Object.keys(t.first).forEach(function (tool) { if (inRange(t.first[tool], range.from, range.to)) newTools.push({ teacherId: t.id, name: t.name, tool: tool, label: TOOL_LABEL[tool] || tool, when: t.first[tool] }); }); });
    newTools.sort(function (a, b) { return a.when - b.when; });

    return { range: range, headline: headline, teachers: per, classes: cls, tools: toolRows, weeks: weeks, notStarted: notStarted, pointer: pointer, quiz: quizByTeacher,
      newTools: newTools, newKnown: newKnown, covered: covered, prevCovered: prevCovered, logSince: data.logSince || 0 };
  }

  function headlineSentence(h, range) {
    var cap = range.name.charAt(0).toUpperCase() + range.name.slice(1);
    if (!h.teachers) return cap + ': no teachers are set up for your school yet.';
    if (!h.known) return cap + ': Not enough data yet to say how many of your ' + h.teachers + ' teachers used sols.tools.';
    var s = cap + ': ' + h.active + ' of ' + h.teachers + ' teacher' + (h.teachers === 1 ? '' : 's') + ' used sols.tools';
    s += h.prevKnown ? ' (' + range.prevName + ' ' + h.prevActive + ').' : ' (' + range.prevName + ': not enough data yet).';
    return s;
  }

  /* ---------- Drill-down (start from a teacher, a class, a tool or a boy) ----------
     filters = {teacher, cls, tool, boy}. Returns the view to show; each view says what it lists. */
  function resolveView(f) {
    f = f || {};
    if (f.boy) return 'boy';
    if (f.tool && !isTeacherTool(f.tool)) return 'studentsByTool';
    if (f.tool) return 'teachersByTool';
    if (f.teacher) return 'teacher';
    if (f.cls) return 'class';
    return 'home';
  }
  /* Teachers who used a tool in the period, narrowed by class if one is set. */
  function teachersForTool(result, tool, cls) {
    return result.teachers.filter(function (t) { return !cls || t.classIds.indexOf(cls) !== -1; })
      .map(function (t) { return { id: t.id, name: t.name, count: cls ? ((t.byClassTool[cls] || {})[tool] || 0) : (t.tools[tool] || 0), last: t.last, classNames: t.classNames }; })
      .filter(function (r) { return r.count > 0; }).sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); });
  }

  /* Per-teacher, per-class, per-tool counts for the full table (the deepest level). */
  function fullTable(data, range) {
    var acts = teacherActions(data), rows = [];
    (data.teachers || []).forEach(function (t) {
      (t.classIds || []).forEach(function (cid) {
        var c = (data.classes || []).filter(function (x) { return x.id === cid; })[0], counts = {};
        acts.forEach(function (a) { if (a.teacherId === t.id && a.classId === cid && inRange(a.when, range.from, range.to)) counts[a.tool] = (counts[a.tool] || 0) + 1; });
        rows.push({ teacherId: t.id, teacher: t.name, classId: cid, className: c ? c.name : cid, pointer: counts.pointer || 0, quiz: counts.quiz || 0, activities: counts.activities || 0, boys: c ? (c.studentIds || []).length : 0 });
      });
    });
    return rows;
  }

  /* ---------- Boys ---------- */
  /* rows: Activity History rows [{sid,classId,tool,when,score,...}] (prepared by SchoolUsageCore). Returns one record per boy. */
  function boySummary(students, rows, range) {
    var by = {};
    rows.forEach(function (r) { if (r.sid) (by[r.sid] = by[r.sid] || []).push(r); });
    return students.map(function (s) {
      var rs = by[s.id] || [], tools = {}, last = 0;
      rs.forEach(function (r) {
        if (r.when > last) last = r.when;
        var t = tools[r.tool] || (tools[r.tool] = { n: 0, scores: [], last: 0 });
        t.n++; if (typeof r.score === 'number') t.scores.push(r.score); if (r.when > t.last) t.last = r.when;
      });
      Object.keys(tools).forEach(function (k) { var sc = tools[k].scores; tools[k].avg = sc.length >= 3 ? Math.round(sc.reduce(function (a, b) { return a + b; }, 0) / sc.length) : null; });
      var inP = rs.filter(function (r) { return range && inRange(r.when, range.from, range.to); }).length;
      return { id: s.id, name: s.name, classId: s.classId, className: s.className, tools: tools, last: last, activities: rs.length, inPeriod: inP };
    });
  }
  /* The level of a boy in one tool: Shorashim = cards learned; scored tools = average % (null with fewer than 3 tries). */
  function levelOf(boy, tool) {
    var t = boy.tools[tool]; if (!t) return { text: 'None yet', value: null };
    if (tool === 'shorashim') return { text: t.n + ' cards learned', value: t.n };
    if (t.avg !== null && t.avg !== undefined) return { text: t.avg + '%', value: t.avg };
    return { text: t.n + (t.n === 1 ? ' try' : ' tries') + ', not enough for an average', value: null };
  }

  return { TEACHER_TOOLS: TEACHER_TOOLS, STUDENT_TOOLS: STUDENT_TOOLS, TOOL_LABEL: TOOL_LABEL, CARDS: CARDS, PERIODS: PERIODS,
    normalizeLayout: normalizeLayout, layoutToSave: layoutToSave, moveCard: moveCard, periodRange: periodRange, weekBuckets: weekBuckets,
    build: build, headlineSentence: headlineSentence, resolveView: resolveView, teachersForTool: teachersForTool, fullTable: fullTable,
    boySummary: boySummary, levelOf: levelOf, isTeacherTool: isTeacherTool, ymd: ymd, shortDate: shortDate };
});
