/* School usage report: the six pages (Overview, Class usage, Class Pointer, Learning progress, Students, Activity log), the class
   panel and the notes panel. READ ONLY. Pure: data + state in, {title, sub, html, csv} out, so tests/school-usage-pages.test.cjs can
   check them without a browser. Numbers come only from core.js. index.html loads the data and handles the clicks (data-act / data-arg).
   Rule: a number that could not be loaded, or was not recorded yet, is shown as "Not enough data", never as 0 or a low number. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.SchoolUsagePages = factory(root.SchoolUsageCore);
})(typeof self !== 'undefined' ? self : this, function (U) {
  'use strict';
  var NED = 'Not enough data';
  var NAV = [['overview', '▦', 'Overview'], ['classes', '▤', 'Class usage'], ['teaching', '▣', 'Class Pointer'], ['progress', '↗', 'Learning progress'], ['students', '◎', 'Students'], ['activity', '≡', 'Activity log']];
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); };
  var num = function (n) { return Number(n || 0).toLocaleString('en-US'); };
  var pct = function (a, b) { return b ? Math.round(a / b * 100) : 0; };
  var plural = function (n, one, many) { return num(n) + ' ' + (n === 1 ? one : many || one + 's'); };
  var day = function (t) { return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
  var dayYear = function (t) { return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
  var time = function (t) { return new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
  var act = function (name, arg) { return ' data-act="' + name + '"' + (arg === undefined ? '' : ' data-arg="' + esc(JSON.stringify(arg)) + '"'); };

  function newState() {
    return { page: 'overview', grade: 'all', status: 'all', query: '', sort: {}, studentClass: '', studentStatus: 'all', activityTab: 'lessons', activityClass: 'all', activityKind: 'all', activityTeacher: 'all', gameOpen: '', teacherList: 'used', scores: 'all' };
  }

  /* "Dec 20 – 26, 2026" */
  function rangeText(r) {
    if (!r || (!r.from && !r.to)) return 'All dates';
    if (!r.from) return 'Until ' + dayYear(U.dayStart(r.to));
    if (!r.to) return 'From ' + dayYear(U.dayStart(r.from));
    var a = new Date(U.dayStart(r.from)), b = new Date(U.dayStart(r.to));
    if (r.from === r.to) return dayYear(a);
    if (a.getFullYear() !== b.getFullYear()) return dayYear(a) + ' – ' + dayYear(b);
    return day(a) + ' – ' + (a.getMonth() === b.getMonth() ? b.getDate() : day(b)) + ', ' + b.getFullYear();
  }

  /* ---------- Everything the pages need, worked out once per period ----------
     d: { classes, students, unread:[{id,name,classId}], rows, teachers, people, range, now, failed:{classId:{log,boys}}, rewardsFailed, notes:[text] } */
  function model(d) {
    var failed = d.failed || {}, compare = U.compareRange(d.range, d.now), cov = U.coverage(d.range, U.RECORDING.log);
    var input = { rows: d.rows, classes: d.classes, students: d.students, teachers: d.teachers, people: d.people, range: d.range, compare: compare };
    var u = U.usage(input), p = U.pointerUsage(input), cards = {}, cache = {};
    U.allUsageClasses(u).forEach(function (c) { cards[c.id] = c; });
    var logSince = U.dayStart(U.RECORDING.log);
    var list = p.classes.map(function (c) {
      var x = cards[c.id], f = failed[c.id] || {};
      return { id: c.id, name: c.name, grade: c.grade, gradeNo: U.gradeOrder(c.grade), teacher: c.teachers.join(' / ') || 'No teacher set', active: x.active, total: x.total,
        change: compare ? x.change : null, tools: x.tools, lessons: c.lessons, withBoys: c.withBoys, noBoys: c.noBoys, notKnown: c.notKnown, minutes: c.minutes, timed: c.timed, taughtBy: c.taughtBy, unmatched: c.unmatched,
        boysKnown: !f.boys, lessonsKnown: !f.log && cov !== 'none' };
    }).sort(function (a, b) { return a.gradeNo - b.gradeNo || a.name.localeCompare(b.name, undefined, { numeric: true }); });
    var m = {
      d: d, u: u, p: p, list: list, byId: {}, cov: cov, sum: U.usageSummary(u), cmpWord: compare ? (compare.weekly ? 'last week' : 'the period before') : '',
      boysKnown: list.every(function (c) { return c.boysKnown; }), lessonsKnown: list.every(function (c) { return c.lessonsKnown; }), logOk: !Object.keys(failed).some(function (k) { return failed[k].log; }),
      lessonsCompare: !!compare && compare.from >= logSince,
      grades: list.reduce(function (a, c) { if (a.indexOf(c.grade) < 0) a.push(c.grade); return a; }, [])
    };
    list.forEach(function (c) { m.byId[c.id] = c; });
    m.pointerTeachersKnown = m.lessonsKnown && d.teachers.length > 0; /* no teachers linked: "0 of 0" would look like nobody taught */
    m.teachersKnown = m.pointerTeachersKnown && !d.rewardsFailed;
    m.toolKnown = function (id) {
      if (id === 'daily' || id === 'points' || id === 'prize') return !d.rewardsFailed;
      if (id === 'pointer' || id === 'activities' || id === 'games') return m.logOk && cov !== 'none';
      return m.boysKnown;
    };
    m.progress = function () { return cache.progress || (cache.progress = U.progress({ rows: d.rows, classes: d.classes, students: d.students, range: d.range, now: d.now })); };
    m.notes = (d.notes || []).slice();
    if (d.unread && d.unread.length) m.notes.push(plural(d.unread.length, 'boy') + ' could not be read and ' + (d.unread.length === 1 ? 'is' : 'are') + ' left out of the numbers.');
    if (cov === 'none') m.notes.push('Class Pointer, Class Activities opens and games were not recorded before ' + dayYear(logSince) + '.');
    if (cov === 'part') m.notes.push('Class Pointer, Class Activities opens and games are counted from ' + dayYear(logSince) + ', when recording began. Earlier days in this period are not complete.');
    if (U.bounds(d.range).from < d.now - 120 * 86400000) m.notes.push('Chayus Meter goes back 120 days only.');
    if (!d.teachers.length) m.notes.push('No teachers are linked to this school yet, so teachers cannot be counted.');
    return m;
  }

  /* ---------- Small pieces ---------- */
  function meter(v, cls) { return '<div class="track ' + (cls || '') + '"><i style="width:' + Math.max(0, Math.min(100, v)) + '%"></i></div>'; }
  function badge(s, cls) { return '<span class="badge ' + (cls || '') + '"><i class="dot"></i>' + esc(s) + '</span>'; }
  var ned = function () { return '<span class="ned">' + NED + '</span>'; };
  function statusOf(c) {
    if (!c.boysKnown) return [NED, 'amber'];
    if (!c.total) return ['No enrollment', ''];
    if (!c.active) return ['No activity', 'red'];
    return c.active / c.total < 0.5 ? ['Low activity', 'amber'] : ['Active', 'green'];
  }
  /* o: {id, label, value, den, hint, icon, act, arg, known} */
  function stat(o) {
    var tag = o.act ? 'button type="button"' : 'div', known = o.known !== false;
    return '<' + tag + ' class="stat' + (o.act ? ' click' : '') + '" id="' + o.id + '"' + (o.act ? act(o.act, o.arg) : '') + '><span class="stathead">' + esc(o.label) + '<span class="stat-icon" aria-hidden="true">' + o.icon + '</span></span>'
      + '<span class="statvalue' + (known ? '' : ' none') + '">' + (known ? num(o.value) + (o.den != null ? ' <small>/ ' + num(o.den) + '</small>' : '') : NED) + '</span><span class="stathint">' + (known ? o.hint || '' : esc(o.why || 'See the notes about this data')) + '</span></' + (o.act ? 'button' : 'div') + '>';
  }
  var stats = function (a) { return '<div class="stats">' + a.map(stat).join('') + '</div>'; };
  function head(h, sub, extra) { return '<div class="cardhead"><div><h2>' + esc(h) + '</h2>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div>' + (extra || '') + '</div>'; }
  var select = function (id, label, value, options) {
    return '<select class="input" id="set-' + id + '" aria-label="' + esc(label) + '" data-set="' + id + '">' + options.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(value) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
  };
  var search = function (s, ph) { return '<input id="search" type="search" class="input search" aria-label="' + esc(ph) + '" placeholder="' + esc(ph) + '" value="' + esc(s.query) + '" autocomplete="off">'; };
  var toolbar = function (filters, count) { return '<div class="toolbar"><div class="filters">' + filters + '</div><span class="countlabel" id="countLabel">' + esc(count) + '</span></div>'; };
  var empty = function (h, t) { return '<div class="empty"><strong>' + esc(h) + '</strong>' + esc(t || '') + '</div>'; };
  var matches = function (text, q) { return !q || String(text).toLowerCase().indexOf(String(q).trim().toLowerCase()) >= 0; };

  /* A table that sorts, and its CSV. cols: [{h: heading, k: sort key, v(row): sort value (null = unknown, always last), c(row): html, x(row): CSV value, n: number}].
     A column without c is only in the CSV, one without x only on the screen. */
  function sorted(id, cols, rows, state) {
    var s = state.sort[id]; if (!s) return rows.slice();
    var col = cols.filter(function (c) { return c.k === s.k; })[0]; if (!col) return rows.slice();
    return rows.map(function (r, i) { return { r: r, i: i, v: col.v(r) }; }).sort(function (a, b) {
      if (a.v == null || b.v == null) return (a.v == null) - (b.v == null) || a.i - b.i;
      return (typeof a.v === 'string' ? a.v.localeCompare(b.v, undefined, { numeric: true }) : a.v - b.v) * s.d || a.i - b.i;
    }).map(function (x) { return x.r; });
  }
  function table(id, cols, rows, state, o) {
    o = o || {};
    var shown = cols.filter(function (c) { return c.c; }), s = state.sort[id] || {}, list = sorted(id, cols, rows, state);
    var html = '<div class="tablewrap" id="table-' + id + '"><table><thead><tr>' + shown.map(function (c) {
      var on = c.k && s.k === c.k;
      return '<th' + (c.n ? ' class="tnum"' : '') + (c.k ? ' aria-sort="' + (on ? (s.d > 0 ? 'ascending' : 'descending') : 'none') + '"' : '') + '>' + (c.k ? '<button type="button" class="thsort"' + act('sort', [id, c.k]) + '>' + esc(c.h) + '<span aria-hidden="true">' + (on ? (s.d > 0 ? ' ↑' : ' ↓') : '') + '</span></button>' : esc(c.h)) + '</th>';
    }).join('') + '</tr></thead><tbody>' + list.map(function (r) {
      return '<tr' + (o.row ? ' class="clickrow"' + o.row(r) : '') + '>' + shown.map(function (c) { return '<td' + (c.n ? ' class="tnum"' : c.wrap ? ' class="wrap"' : '') + '>' + c.c(r) + '</td>'; }).join('') + '</tr>' + (o.after ? o.after(r, shown.length) : '');
    }).join('') + '</tbody></table>' + (list.length ? '' : empty(o.none || 'Nothing to show', o.noneText || 'Try changing the filters.')) + '</div>';
    var x = cols.filter(function (c) { return c.x; });
    return { html: html, csv: { header: x.map(function (c) { return c.h; }), lines: list.map(function (r) { return x.map(function (c) { return c.x(r); }); }) } };
  }

  /* Opened, split by what is known about each time: "1 with boys · 1 no boys · 1 not known". */
  function kinds(o) { return [[o.withBoys, 'with boys'], [o.noBoys, 'no boys'], [o.notKnown, 'not known']].filter(function (x) { return x[0]; }).map(function (x) { return num(x[0]) + ' ' + x[1]; }).join(' · '); }
  /* Only what was measured, and out of how many: "31 min (2 of 3 timed)". */
  function minutesText(o) { return !o.lessons ? '' : !o.timed ? 'Length not recorded' : num(o.minutes) + ' min' + (o.timed < o.lessons ? ' (' + num(o.timed) + ' of ' + num(o.lessons) + ' timed)' : ''); }

  /* ---------- Overview ---------- */
  function lessonsHint(m) {
    var s = m.p.summary;
    if (m.cov === 'part') return 'Counted from ' + esc(day(U.dayStart(U.RECORDING.log)));
    if (!m.lessonsCompare || s.prevLessons == null) return 'In ' + plural(s.classesWith, 'class', 'classes');
    var n = s.lessons - s.prevLessons;
    return n ? '<span class="' + (n > 0 ? 'good' : 'warn') + '">' + num(Math.abs(n)) + (n > 0 ? ' more' : ' fewer') + ' than ' + esc(m.cmpWord) + '</span>' : 'Same as ' + esc(m.cmpWord);
  }
  var statBoys = function (m, link) { return { id: 'stBoys', label: 'Boys active', value: m.sum.boysActive, den: m.sum.boysTotal, hint: '<strong class="good">' + pct(m.sum.boysActive, m.sum.boysTotal) + '%</strong>&nbsp;of enrolled boys', icon: '◎', act: link && 'go', arg: link && { page: 'classes' }, known: m.boysKnown }; };
  var statClasses = function (m) { return { id: 'stClasses', label: 'Classes active', value: m.sum.classesActive, den: m.sum.classesTotal, hint: '<strong class="good">' + pct(m.sum.classesActive, m.sum.classesTotal) + '%</strong>&nbsp;of classes', icon: '▤', act: 'go', arg: { page: 'classes', status: 'active' }, known: m.boysKnown }; };
  var statLessons = function (m, link) { return { id: 'stLessons', label: 'Class Pointer opened', value: m.p.summary.lessons, hint: link ? lessonsHint(m) : esc(kinds(m.p.summary)), icon: '▣', act: link && 'go', arg: link && { page: 'teaching' }, known: m.lessonsKnown }; };

  function toolsCard(m) {
    var groups = U.toolGroups(m.u.toolTotals);
    return '<section class="card toolscard" id="toolsCard">' + head('What was used', 'Activity counts, not unique students', '<button type="button" class="linkbtn" id="allTools"' + act('tools') + '>All tools →</button>') + '<div class="toolgrid">' + groups.map(function (g) {
      var known = g.used.filter(function (t) { return m.toolKnown(t.id); }), all = g.used.concat(g.unused), missing = all.filter(function (t) { return !m.toolKnown(t.id); });
      var total = known.reduce(function (n, t) { return n + t.count; }, 0);
      return '<div class="toolgroup ' + g.id + '"><h3>' + esc(g.label) + '<span>' + (missing.length && !total ? NED : plural(total, 'event')) + '</span></h3>'
        + (known.length ? known.slice(0, 3).map(function (t) { return '<div class="toolitem"><span>' + esc(t.label) + '</span><b>' + num(t.count) + '</b></div>' + meter(t.count / total * 100, g.id); }).join('') : missing.length ? '' : '<div class="toolitem"><span>Nothing used</span></div>')
        + (missing.length && missing.length < all.length ? '<div class="toolitem"><span>' + plural(missing.length, 'tool') + '</span>' + ned() + '</div>' : '') + '</div>';
    }).join('') + '</div></section>';
  }

  function overview(m) {
    var s = m.sum, p = m.p.summary, none = m.list.filter(function (c) { return !c.active; }), noEnroll = none.filter(function (c) { return !c.total; }).length;
    var gradeCards = {};
    m.u.schools.forEach(function (x) { x.grades.forEach(function (g) { gradeCards[g.grade] = g; }); });
    var grades = m.grades.map(function (g) {
      var cl = m.list.filter(function (c) { return c.grade === g; }), b = gradeCards[g].boys;
      return { grade: g, classes: cl.length, live: cl.filter(function (c) { return c.active; }).length, boys: b, lessons: cl.reduce(function (n, c) { return n + c.lessons; }, 0),
        boysKnown: cl.every(function (c) { return c.boysKnown; }), lessonsKnown: cl.every(function (c) { return c.lessonsKnown; }) };
    });
    var ready = m.progress().classes.filter(function (c) { return c.enough && m.byId[c.id].boysKnown; }).length;
    var row = function (id, cls, icon, h, sub, n, arg) { return '<button type="button" class="actionrow" id="' + id + '"' + act('go', arg) + '><span class="actiondot ' + cls + '" aria-hidden="true">' + icon + '</span><span class="actioncopy"><strong>' + esc(h) + '</strong><span>' + esc(sub) + '</span></span><span class="actioncount">' + (n == null ? '—' : num(n)) + '</span><span class="chev" aria-hidden="true">›</span></button>'; };
    var html = stats([statBoys(m, true), statClasses(m),
      { id: 'stTeachers', label: 'Teachers active', value: s.teachersActive, den: s.teachersTotal, hint: pct(s.teachersActive, s.teachersTotal) + '% used at least one tool', icon: '♙', known: m.teachersKnown }, statLessons(m, true)])
      + '<div class="overviewgrid"><section class="card gradecard">' + head('Engagement by grade', 'Click a grade to view its classes.', '<button type="button" class="linkbtn"' + act('go', { page: 'classes' }) + '>All ' + plural(m.list.length, 'class', 'classes') + ' →</button>')
      + '<div class="gradehead"><span>Grade</span><span>Boys active</span><span>Classes</span><span title="Times Class Pointer was opened">Pointer</span></div><div class="graderows">' + grades.map(function (g) {
        var r = pct(g.boys.active, g.boys.total);
        return '<button type="button" class="graderow"' + act('go', { page: 'classes', grade: g.grade }) + '><span class="grade-title">' + esc(g.grade) + '</span><span class="meterwrap">' + (g.boysKnown ? meter(r, r < 50 ? 'amber' : 'green') + '<span class="count">' + g.boys.active + '/' + g.boys.total + '</span>' : ned()) + '</span><span class="num">' + (g.boysKnown ? g.live : '—') + ' <small>/' + g.classes + '</small></span><span class="num">' + (g.lessonsKnown ? num(g.lessons) : '—') + '</span></button>';
      }).join('') + '</div></section><section class="card attcard">' + head('Needs attention', 'Low usage does not mean poor learning.') + '<div class="attention">'
      + row('atNoActivity', 'r', '!', 'Classes with no student activity', noEnroll ? 'Includes ' + plural(noEnroll, 'class', 'classes') + ' with no enrollment' : 'No boy used any tool', m.boysKnown ? none.length : null, { page: 'classes', status: 'none' })
      + row('atNoLesson', '', '!', 'Classes that did not open Class Pointer', 'Teaching tool use only', m.lessonsKnown ? p.classesTotal - p.classesWith : null, { page: 'teaching', status: 'nolessons' })
      + row('atTeachers', 'b', '♙', 'Teachers without Class Pointer use', m.pointerTeachersKnown ? p.teachersUsed + ' of ' + p.teachersTotal + ' used Class Pointer' : NED, m.pointerTeachersKnown ? p.teachersTotal - p.teachersUsed : null, { page: 'teaching', teacherList: 'not' })
      + row('atProgress', 'b', '↗', 'Classes without enough scores yet', ready + ' of ' + m.list.length + ' have enough data to judge', m.list.length - ready, { page: 'progress' })
      + '</div></section></div>' + toolsCard(m);
    var K = function (ok, v) { return ok ? v : NED; };
    var lines = [['Boys active', K(m.boysKnown, s.boysActive), s.boysTotal], ['Classes active', K(m.boysKnown, s.classesActive), s.classesTotal], ['Teachers active', K(m.teachersKnown, s.teachersActive), s.teachersTotal], ['Class Pointer opened', K(m.lessonsKnown, p.lessons), ''], ['Class Pointer with boys', K(m.lessonsKnown, p.withBoys), p.lessons], ['Class Pointer, no boys joined', K(m.lessonsKnown, p.noBoys), p.lessons], ['Class Pointer, not known if boys joined', K(m.lessonsKnown, p.notKnown), p.lessons],
      ['Class Pointer minutes recorded', K(m.lessonsKnown && p.timed > 0, p.minutes), ''], ['Class Pointer times with a recorded length', K(m.lessonsKnown, p.timed), p.lessons],
      ['Classes with no student activity', K(m.boysKnown, none.length), s.classesTotal], ['Classes that did not open Class Pointer', K(m.lessonsKnown, p.classesTotal - p.classesWith), p.classesTotal], [], ['Grade', 'Boys active', 'Enrolled', 'Classes active', 'Classes', 'Class Pointer opened']]
      .concat(grades.map(function (g) { return [g.grade, K(g.boysKnown, g.boys.active), g.boys.total, K(g.boysKnown, g.live), g.classes, K(g.lessonsKnown, g.lessons)]; }), [[], ['Tool', 'Times used']], m.u.toolTotals.map(function (t) { return [t.label, K(m.toolKnown(t.id), t.count)]; }));
    return { title: 'School usage report', sub: 'A clear view of how the school is using SOLS Tools.', html: html, fit: 'overview', csv: { header: ['Metric', 'Value', 'Total'], lines: lines } };
  }

  /* ---------- Class usage and Class Pointer ---------- */
  function filterList(m, s) {
    return m.list.filter(function (c) {
      if (s.grade !== 'all' && c.grade !== s.grade) return false;
      if (s.status === 'none' && !(c.boysKnown && !c.active)) return false;
      if (s.status === 'low' && !(c.boysKnown && c.active && c.active / c.total < 0.5)) return false;
      if (s.status === 'active' && !(c.boysKnown && c.active)) return false;
      if (s.status === 'lessons' && !(c.lessonsKnown && c.lessons)) return false;
      if (s.status === 'joined' && !(c.lessonsKnown && c.withBoys)) return false;
      if (s.status === 'nojoined' && !(c.lessonsKnown && c.lessons && !c.withBoys)) return false;
      if (s.status === 'nolessons' && !(c.lessonsKnown && !c.lessons)) return false;
      return matches(c.name + ' ' + c.teacher + ' ' + c.taughtBy.map(function (t) { return t.name; }).join(' '), s.query);
    });
  }
  var gradeSelect = function (m, s) { return select('grade', 'Grade', s.grade, [['all', 'All grades']].concat(m.grades.map(function (g) { return [g, g]; }))); };
  function classTable(m, s, teaching) {
    var rows = filterList(m, s), change = function (c) { return c.change ? ' <span class="chg ' + (c.change > 0 ? 'good' : 'warn') + '" title="' + esc('Boys active compared with ' + m.cmpWord) + '">' + (c.change > 0 ? '▲' : '▼') + Math.abs(c.change) + '</span>' : ''; };
    var taught = function (c) { return c.taughtBy.map(function (t) { return t.name + ' (' + t.count + ')'; }).concat(c.unmatched ? ['Not recorded (' + c.unmatched + ')'] : []).join(', '); };
    var cols = [
      { h: 'Class', k: 'name', v: function (c) { return c.name; }, x: function (c) { return c.name; }, c: function (c) { return '<button type="button" class="rowbtn"' + act('class', c.id) + '>' + esc(c.name) + '</button><div class="cellsub">' + esc(c.grade) + '</div>'; } },
      { h: 'Grade', x: function (c) { return c.grade; } },
      { h: 'Teacher(s)', k: 'teacher', v: function (c) { return c.teacher; }, x: function (c) { return c.teacher; }, c: function (c) { return '<div class="clip" title="' + esc(c.teacher) + '">' + esc(c.teacher) + '</div>'; } }];
    var lessonsCol = { h: teaching ? 'Opened' : 'Class Pointer opened', k: 'lessons', n: true, v: function (c) { return c.lessonsKnown ? c.lessons : null; }, x: function (c) { return c.lessonsKnown ? c.lessons : NED; }, c: function (c) { return c.lessonsKnown ? '<b>' + num(c.lessons) + '</b>' + (teaching && c.lessons ? '<div class="cellsub">' + esc(minutesText(c)) + '</div>' : '') : ned(); } };
    var only = function (k) { return function (c) { return c.lessonsKnown ? c[k] : NED; }; };
    if (teaching) cols.push(lessonsCol,
      { h: 'With boys', k: 'withBoys', n: true, v: function (c) { return c.lessonsKnown && c.lessons ? c.withBoys : null; }, x: only('withBoys'), c: function (c) { return c.lessonsKnown && c.lessons ? (c.withBoys || !c.notKnown ? '<b>' + num(c.withBoys) + '</b>' : '<span class="muted">Not known</span>') + (c.noBoys || (c.notKnown && c.withBoys) ? '<div class="cellsub">' + esc(kinds({ noBoys: c.noBoys, notKnown: c.notKnown })) + '</div>' : '') : '<span class="muted">—</span>'; } },
      { h: 'No boys joined', x: only('noBoys') }, { h: 'Not known', x: only('notKnown') },
      { h: 'Minutes recorded', x: function (c) { return c.lessonsKnown && c.timed ? c.minutes : ''; } }, { h: 'Times with a length', x: only('timed') },
      { h: 'Opened by', k: 'taught', v: function (c) { return c.lessonsKnown && taught(c) || null; }, x: function (c) { return c.lessonsKnown ? taught(c) : NED; }, c: function (c) { return c.lessonsKnown && c.lessons ? '<div class="clip" title="' + esc(taught(c)) + '">' + esc(taught(c)) + '</div>' : '<span class="muted">—</span>'; } });
    else cols.push(
      { h: 'Boys active', k: 'rate', v: function (c) { return c.boysKnown && c.total ? c.active / c.total : null; }, x: function (c) { return c.boysKnown ? c.active : NED; }, c: function (c) { return !c.boysKnown ? ned() : '<div class="activitycell">' + (c.total ? meter(pct(c.active, c.total), c.active / c.total >= 0.5 ? 'green' : 'amber') : '') + '<b>' + c.active + ' / ' + c.total + '</b><span class="muted">' + (c.total ? pct(c.active, c.total) + '%' : '—') + '</span>' + change(c) + '</div>'; } },
      { h: 'Enrolled', x: function (c) { return c.total; } }, lessonsCol);
    var st = teaching ? function (c) { return !c.lessonsKnown ? [NED, 'amber'] : !c.lessons ? ['Not opened', 'amber'] : c.withBoys ? ['Boys joined', 'green'] : c.notKnown ? ['Not known', ''] : ['No boys joined', 'amber']; } : statusOf;
    /* On the Class Pointer page the two number columns already say it, so Status is only in the CSV and the table fits its box. */
    cols.push({ h: 'Status', k: 'status', v: function (c) { return st(c)[0]; }, x: function (c) { return st(c)[0]; }, c: !teaching && function (c) { return badge.apply(null, st(c)); } });
    var t = table(teaching ? 'teaching' : 'classes', cols, rows, s, { row: function (c) { return act('class', c.id); }, none: 'No matching classes' });
    var opts = teaching ? [['all', 'All classes'], ['joined', 'Boys joined'], ['nojoined', 'Opened, no boys known'], ['lessons', 'Opened'], ['nolessons', 'Not opened']] : [['all', 'All activity'], ['none', 'No student activity'], ['low', 'Under 50% active'], ['active', 'Any student activity']];
    return { html: toolbar(search(s, 'Search class or teacher…') + gradeSelect(m, s) + select('status', 'Show', s.status, opts), rows.length + ' of ' + plural(m.list.length, 'class', 'classes')) + t.html, csv: t.csv };
  }
  function classes(m, s) {
    var none = m.list.filter(function (c) { return !c.active; }).length, p = m.p.summary, t = classTable(m, s, false);
    return { title: 'Class usage', sub: 'Compare student participation and teaching activity by class.', csv: t.csv, html: stats([statClasses(m), statBoys(m),
      { id: 'stNone', label: 'No student activity', value: none, den: m.list.length, hint: 'Click to show them', icon: '!', act: 'go', arg: { page: 'classes', status: 'none' }, known: m.boysKnown },
      { id: 'stUsed', label: 'Class Pointer used', value: p.classesWith, den: p.classesTotal, hint: 'Classes that opened it', icon: '▣', known: m.lessonsKnown }])
      + '<div class="card fill">' + t.html + '<div class="smallnote">A class is active when at least one boy used a tool himself. A boy in two classes is listed in both, but counts once in the school totals.</div></div>' };
  }
  function teaching(m, s) {
    var p = m.p, x = p.summary, t = classTable(m, s, true), not = s.teacherList === 'not', max = p.used.length ? p.used[0].lessons : 1;
    var side = !m.lessonsKnown ? empty(NED, 'Class Pointer could not be counted for every class in this period.')
      : not ? (p.notUsed.length ? '<div class="muted small" id="noNamedNote">' + (x.unmatched ? 'Not sure: ' + plural(x.unmatched, 'time') + ' had no teacher recorded, so one of these may have opened it.' : 'Nothing is recorded in their name in this period.') + '</div>' : '') + (p.notUsed.map(function (y) { return '<div class="plainrow"><b>' + esc(y.name) + '</b><span class="clip" title="' + esc(y.classNames.join(', ')) + '">' + esc(y.classNames.join(', ')) + '</span></div>'; }).join('') || empty('Every teacher has a recorded use'))
        : (p.used.map(function (y, i) { return '<div class="leaderrow"><span class="rank">' + (i + 1) + '</span><div><div class="leadname"><button type="button" class="rowbtn"' + act('go', { page: 'activity', activityTab: 'lessons', activityTeacher: y.id }) + '>' + esc(y.name) + '</button></div>' + meter(y.lessons / max * 100) + '</div><div class="leadnum">' + num(y.lessons) + '</div></div>'; }).join('') || empty(x.unmatched ? 'No teacher names recorded' : 'Not opened in this period')) + (x.unmatched ? '<div class="muted small">Plus ' + plural(x.unmatched, 'time') + ' where the teacher was not recorded.</div>' : '');
    var seg = '<div class="seg" role="group" aria-label="Teachers"><button type="button" class="' + (not ? '' : 'active') + '" aria-pressed="' + !not + '"' + act('teachers', 'used') + '>Used it</button><button type="button" class="' + (not ? 'active' : '') + '" aria-pressed="' + not + '"' + act('teachers', 'not') + '>No named use' + (m.lessonsKnown ? ' · ' + p.notUsed.length : '') + '</button></div>';
    return { title: 'Class Pointer', sub: 'How often Class Pointer was opened, and whether boys joined.', csv: t.csv, html: stats([statLessons(m),
      { id: 'stCpTeachers', label: 'Teachers using Class Pointer', value: x.teachersUsed, den: x.teachersTotal, hint: pct(x.teachersUsed, x.teachersTotal) + '% of teachers', icon: '♙', act: 'teachers', arg: 'used', known: m.pointerTeachersKnown },
      { id: 'stWith', label: 'Classes where boys joined', value: x.classesJoined, den: x.classesTotal, hint: 'Opened in ' + plural(x.classesWith, 'class', 'classes'), icon: '▤', act: 'go', arg: { page: 'teaching', status: 'joined' }, known: m.lessonsKnown },
      { id: 'stWithout', label: 'Classes that did not open it', value: x.classesTotal - x.classesWith, den: x.classesTotal, hint: 'Click to filter', icon: '!', act: 'go', arg: { page: 'teaching', status: 'nolessons' }, known: m.lessonsKnown }])
      + '<div class="two fill"><div class="card fill">' + t.html + '</div><div class="card fill sidecard">' + head('Opened by teacher', '', seg) + '<div class="leader" id="teacherList">' + side + '</div><button type="button" class="btn sidebtn"' + act('go', { page: 'activity', activityTab: 'lessons' }) + '>View Class Pointer history →</button></div></div>' };
  }

  /* ---------- Learning progress ---------- */
  var trend = function (t) { return { improving: ' <span class="good" title="Improving over the last weeks">▲</span>', dropping: ' <span class="warn" title="Dropping over the last weeks">▼</span>', flat: ' <span class="muted" title="Steady over the last weeks">►</span>' }[t] || ''; };
  var tries = function (n) { return '<span class="muted">' + plural(n, 'try', 'tries') + '</span>'; };
  function progress(m, s) {
    var R = U.RULES, all = m.progress().classes.map(function (c) { var x = m.byId[c.id]; return Object.assign({}, c, { boysKnown: x.boysKnown, ok: c.enough && x.boysKnown, gradeNo: x.gradeNo, flagged: c.students.filter(function (b) { return b.flags.length; }).length }); })
      .sort(function (a, b) { return a.gradeNo - b.gradeNo || a.name.localeCompare(b.name, undefined, { numeric: true }); });
    var rows = all.filter(function (c) { return (s.grade === 'all' || c.grade === s.grade) && (s.scores === 'all' || (s.scores === 'yes') === c.ok) && matches(c.name, s.query); });
    var cols = [
      { h: 'Class', k: 'name', v: function (c) { return c.name; }, x: function (c) { return c.name; }, c: function (c) { return '<button type="button" class="rowbtn"' + act('progress', c.id) + '>' + esc(c.name) + '</button><div class="cellsub">' + esc(c.grade) + '</div>'; } },
      { h: 'Boys active', k: 'rate', v: function (c) { return c.boysKnown && c.total ? c.active / c.total : null; }, x: function (c) { return c.boysKnown ? c.active + ' of ' + c.total : NED; }, c: function (c) { return c.boysKnown ? '<b>' + c.active + ' / ' + c.total + '</b>' : ned(); } },
      { h: 'Overall', k: 'overall', v: function (c) { return c.ok ? c.overall : null; }, x: function (c) { return c.ok ? c.overall + '%' : NED; }, c: function (c) { return c.ok ? badge(c.overall + '%', c.overall >= R.lowScore ? 'green' : 'red') : '<span title="' + esc(c.boysKnown ? c.reason : 'The boys\' work could not be loaded.') + '">' + badge(NED, 'amber') + '</span>'; } }]
      .concat([].concat.apply([], U.SCORED.map(function (id) {
        return [{ h: U.TOOL_BY_ID[id].label, k: id, v: function (c) { return c.ok ? c.tools[id].avg : null; }, x: function (c) { return c.ok && c.tools[id].avg != null ? c.tools[id].avg + '%' : ''; },
          c: function (c) { var t = c.tools[id]; return !c.boysKnown ? '—' : c.ok && t.avg != null ? '<b>' + t.avg + '%</b>' + trend(t.trend) + '<div class="cellsub">' + plural(t.n, 'try', 'tries') + '</div>' : tries(t.n); } },
        { h: U.TOOL_BY_ID[id].label + ' tries', x: function (c) { return c.boysKnown ? c.tools[id].n : NED; } }];
      })), [
        { h: 'Shorashim cards', k: 'cards', n: true, v: function (c) { return c.boysKnown ? c.cards : null; }, x: function (c) { return c.boysKnown ? c.cards : NED; }, c: function (c) { return c.boysKnown ? num(c.cards) : '—'; } },
        { h: 'Flagged boys', k: 'flagged', n: true, v: function (c) { return c.boysKnown ? c.flagged : null; }, x: function (c) { return c.boysKnown ? c.flagged : NED; }, c: function (c) { return !c.boysKnown ? '—' : c.flagged ? '<b class="warn">' + c.flagged + '</b>' : '<span class="muted">0</span>'; } }]);
    var t = table('progress', cols, rows, s, { row: function (c) { return act('progress', c.id); }, none: 'No matching classes' }), ready = all.filter(function (c) { return c.ok; }).length;
    return { title: 'Learning progress', sub: 'Scores and completed learning, not just website use.', csv: t.csv, html: '<div class="card howto"><b>How to read progress</b><span>' + badge('Score available', 'green') + ' At least ' + R.minClassScored + ' scored tries and half the boys active</span><span>' + badge(NED, 'amber') + ' A missing score is not a zero</span><span class="countlabel" id="readyCount">' + ready + ' of ' + plural(all.length, 'class', 'classes') + ' have scores</span></div>'
      + '<div class="card fill">' + toolbar(search(s, 'Search class…') + gradeSelect(m, s) + select('scores', 'Scores', s.scores, [['all', 'All classes'], ['yes', 'Score available'], ['no', NED]]), rows.length + ' of ' + plural(all.length, 'class', 'classes')) + t.html
      + '<div class="smallnote">Click a class to see each boy. A boy is flagged for scores under ' + R.lowScore + '% (with ' + R.lowMinScored + ' or more scored tries), or for no activity for ' + R.inactiveDays + ' days while his class is active. Rashi Letters practice keeps only each boy\'s latest practice.</div></div>' };
  }

  /* ---------- Students ---------- */
  var toolBadges = function (names) { return names.slice(0, 3).map(function (n) { return '<span class="badge blue">' + esc(n) + '</span>'; }).join(' ') + (names.length > 3 ? ' <span class="badge" title="' + esc(names.slice(3).join(', ')) + '">+' + (names.length - 3) + '</span>' : ''); };
  function pickedClass(m, s) { return m.byId[s.studentClass] || m.list.filter(function (c) { return c.total; })[0] || m.list[0]; }
  function students(m, s) {
    var c = pickedClass(m, s), all = U.classStudents({ rows: m.d.rows, classId: c.id, students: m.d.students, range: m.d.range });
    (m.d.unread || []).forEach(function (b) { if (b.classId === c.id) all.push({ id: b.id, name: b.name, unread: true, activities: null, toolNames: [], lastActive: null }); });
    if (!c.boysKnown) all.forEach(function (b) { b.unread = true; });
    var rows = all.filter(function (b) { return matches(b.name, s.query) && (s.studentStatus === 'all' || !b.unread && (s.studentStatus === 'active') === b.activities > 0); });
    var st = function (b) { return b.unread ? [NED, 'amber'] : b.activities ? ['Active', 'green'] : ['No activity', '']; };
    var t = table('students', [
      { h: 'Student', k: 'name', v: function (b) { return b.name; }, x: function (b) { return b.name; }, c: function (b) { return '<b>' + esc(b.name) + '</b>'; } },
      { h: 'Class', x: function () { return c.name; } },
      { h: 'Status', k: 'status', v: function (b) { return st(b)[0]; }, x: function (b) { return st(b)[0]; }, c: function (b) { return badge.apply(null, st(b)); } },
      { h: 'Tools used', wrap: true, x: function (b) { return b.unread ? NED : b.toolNames.join('; ') || 'None'; }, c: function (b) { return b.unread ? '—' : toolBadges(b.toolNames) || '<span class="muted">None</span>'; } },
      { h: 'Activities', k: 'n', n: true, v: function (b) { return b.unread ? null : b.activities; }, x: function (b) { return b.unread ? NED : b.activities; }, c: function (b) { return b.unread ? '—' : '<b>' + num(b.activities) + '</b>'; } },
      { h: 'Last active', k: 'last', v: function (b) { return b.unread ? null : b.lastActive; }, x: function (b) { return b.unread ? NED : b.lastActive ? dayYear(b.lastActive) : 'Never'; }, c: function (b) { return b.unread ? '—' : b.lastActive ? dayYear(b.lastActive) : '<span class="muted">Never</span>'; } }
    ], rows, s, { none: c.total ? 'No matching students' : 'No students in this class', noneText: c.total ? 'Try changing the filters.' : ' ' });
    return { title: 'Students', sub: 'Find individual students within a class instead of scrolling the whole school.', csv: t.csv, html: stats([
      { id: 'stEnrolled', label: 'Enrolled', value: c.total, hint: esc(c.name), icon: '▤' },
      { id: 'stActive', label: 'Active students', value: c.active, den: c.total, hint: c.total ? pct(c.active, c.total) + '% active' : 'No enrollment', icon: '◎', known: c.boysKnown },
      { id: 'stIdle', label: 'No activity', value: Math.max(0, c.total - c.active), hint: 'In this period', icon: '!', known: c.boysKnown },
      { id: 'stClassLessons', label: 'Class Pointer opened', value: c.lessons, hint: esc(kinds(c)) || 'In this period', icon: '▣', known: c.lessonsKnown }])
      + '<div class="card fill">' + toolbar(select('studentClass', 'Class', c.id, m.list.map(function (x) { return [x.id, x.name]; })) + search(s, 'Search student…') + select('studentStatus', 'Show', s.studentStatus, [['all', 'All students'], ['active', 'Active'], ['inactive', 'No activity']]), plural(rows.length, 'student') + ' shown') + t.html
      + '<div class="smallnote">“Last active” is the most recent recorded activity, not only in this period. “Never” means nothing was recorded.</div></div>' };
  }

  /* ---------- Activity log ---------- */
  function activity(m, s) {
    var lessons = U.lessonList({ rows: m.d.rows, classes: m.d.classes, teachers: m.d.teachers, people: m.d.people, range: m.d.range }), games = U.gameBreakdown({ rows: m.d.rows, range: m.d.range });
    var isGames = s.activityTab === 'games', plays = games.reduce(function (n, g) { return n + g.plays; }, 0), known = m.logOk && m.cov !== 'none';
    var tab = function (id, label) { return '<button type="button" id="tab-' + id + '" class="' + (s.activityTab === id ? 'active' : '') + '" aria-pressed="' + (s.activityTab === id) + '"' + act('tab', id) + '>' + esc(label) + '</button>'; };
    var seg = '<div class="seg" role="group" aria-label="Activity">' + tab('lessons', 'Class Pointer opened' + (known ? ' · ' + num(lessons.length) : '')) + tab('games', 'Games' + (known ? ' · ' + plural(plays, 'open') : '')) + '</div>';
    var filters = seg, count = '', t, note, dash = '<span class="muted">—</span>', notRec = '<span class="muted">Not known</span>', partial = known ? '' : '<div class="partial">' + NED + ' for a full list: ' + (m.cov === 'none' ? 'recording began ' + esc(dayYear(U.dayStart(U.RECORDING.log))) + '.' : 'some classes could not be loaded.') + '</div>';
    if (isGames) {
      t = table('games', [
        { h: 'Game', k: 'name', v: function (g) { return g.label; }, x: function (g) { return g.label; }, c: function (g) { return '<button type="button" class="rowbtn" aria-expanded="' + (s.gameOpen === g.id) + '"' + act('game', g.id) + '>' + esc(g.label) + '</button>'; } },
        { h: 'Times opened', k: 'plays', n: true, v: function (g) { return g.plays; }, x: function (g) { return g.plays; }, c: function (g) { return '<b>' + num(g.plays) + '</b>'; } },
        { h: 'Unique boys', k: 'boys', n: true, v: function (g) { return g.boys; }, x: function (g) { return g.boys; }, c: function (g) { return num(g.boys); } },
        { h: 'Classes (times opened)', x: function (g) { return g.classes.map(function (c) { return c.name + ' (' + c.count + ')'; }).join('; '); } }
      ], games, s, { row: function (g) { return act('game', g.id); }, none: known ? 'No games opened in this period' : NED, noneText: ' ', after: function (g, n) { return s.gameOpen !== g.id ? '' : '<tr class="gamerow"><td colspan="' + n + '"><b>Classes that opened it</b><div class="gamegrid">' + g.classes.map(function (c) { return '<span>' + esc(c.name) + '<b>' + num(c.count) + '</b></span>'; }).join('') + '</div></td></tr>'; } });
      note = 'Opens count recorded game starts, not minutes of play. Click a game to see its classes.';
    } else {
      /* By the person recorded as opening it, never by the teachers assigned to the class: a time with nobody recorded is not his. */
      var by = {}; lessons.forEach(function (l) { if (l.taughtById) by[l.taughtById] = l.taughtBy; });
      if (s.activityTeacher !== 'all' && s.activityTeacher !== 'none' && !by[s.activityTeacher]) by[s.activityTeacher] = ((m.d.teachers || []).concat(m.d.people || []).filter(function (t) { return t.id === s.activityTeacher; })[0] || {}).name || 'This teacher';
      var byList = Object.keys(by).map(function (id) { return [id, by[id]]; }).sort(function (a, b) { return a[1].localeCompare(b[1]); });
      var rows = lessons.filter(function (l) { return (s.activityTeacher === 'all' || (l.taughtById || 'none') === s.activityTeacher) && (s.activityClass === 'all' || l.classId === s.activityClass) && (s.activityKind === 'all' || l.kind === s.activityKind) && matches([l.taughtBy || 'Not recorded', l.className, day(l.when), (l.features || []).join(' ')].join(' '), s.query); });
      filters += search(s, 'Search teacher or class…') + select('activityTeacher', 'Opened by', s.activityTeacher, [['all', 'All teachers']].concat(byList, [['none', 'Not recorded']])) + select('activityClass', 'Class', s.activityClass, [['all', 'All classes']].concat(m.list.map(function (c) { return [c.id, c.name]; }))) + select('activityKind', 'Boys joined', s.activityKind, [['all', 'All times'], ['withBoys', 'With boys'], ['noBoys', 'No boys joined'], ['notKnown', 'Not known']]);
      count = rows.length + ' of ' + num(lessons.length);
      var pad = function (n) { return ('0' + n).slice(-2); }, iso = function (t0) { var x = new Date(t0); return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()); };
      t = table('lessons', [
        { h: 'Teacher', k: 'teacher', v: function (l) { return l.taughtBy || null; }, x: function (l) { return l.taughtBy || 'Not recorded'; }, c: function (l) { return l.taughtBy ? '<b>' + esc(l.taughtBy) + '</b>' : '<span class="muted" title="' + esc('Teachers of this class: ' + (l.teacher || 'none set')) + '">Not recorded</span>'; } },
        { h: 'Class', k: 'class', v: function (l) { return l.className; }, x: function (l) { return l.className; }, c: function (l) { return esc(l.className); } },
        { h: 'Date', k: 'when', v: function (l) { return l.when; }, x: function (l) { return iso(l.when); }, c: function (l) { return esc(new Date(l.when).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })); } },
        { h: 'Start', x: function (l) { return time(l.when); }, c: function (l) { return esc(time(l.when)); } },
        { h: 'Length', k: 'minutes', n: true, v: function (l) { return l.minutes; }, x: function (l) { return l.minutes == null ? '' : l.minutes; }, c: function (l) { return l.minutes == null ? notRec : num(l.minutes) + ' min'; } },
        { h: 'Boys joined', k: 'boys', n: true, v: function (l) { return l.joined; }, x: function (l) { return l.joined == null ? '' : l.joined; }, c: function (l) { return l.joined == null ? notRec : l.joined ? '<b>' + num(l.joined) + '</b>' : '0'; } },
        { h: 'Features used', wrap: true, x: function (l) { return l.features === null ? '' : l.features.join('; ') || 'None'; }, c: function (l) { return l.features === null ? dash : toolBadges(l.features) || '<span class="muted">None</span>'; } }
      ], rows, s, { none: known ? (lessons.length ? 'Nothing matches' : 'Class Pointer was not opened in this period') : NED, noneText: lessons.length ? 'Try changing the filters.' : ' ' });
      note = '“Not known” means it was not recorded, not that nobody came. Length is from opening Class Pointer to ending it, not teaching time.';
    }
    return { title: 'Activity log', sub: 'Teaching sessions and game usage, without mixing the two.', csv: t.csv, html: '<div class="card fill">' + toolbar(filters, count) + partial + t.html + '<div class="smallnote">' + note + '</div></div>' };
  }

  var PAGES = { overview: overview, classes: classes, teaching: teaching, progress: progress, students: students, activity: activity };
  function view(m, s) { return (PAGES[s.page] || overview)(m, s); }

  /* ---------- The panel on the right ---------- */
  var drawHead = function (h, sub) { return '<div class="drawhead"><div><h2 id="drawerTitle">' + esc(h) + '</h2><p>' + esc(sub || '') + '</p></div><button type="button" class="close" id="drawerClose" aria-label="Close"' + act('close') + '>×</button></div>'; };
  function chart(days) {
    var max = Math.max.apply(null, [1].concat(days.map(function (x) { return x.count; }))), few = days.length <= 7;
    var label = function (x) { var t = new Date(x.start); return x.week ? day(t) : few ? t.toLocaleDateString('en-US', { weekday: 'short' }) : String(t.getDate()); };
    return '<div class="dchart" role="img" aria-label="' + esc(days.map(function (x) { return label(x) + ' ' + x.count; }).join(', ')) + '">' + days.map(function (x) {
      return '<div class="dcol' + (x.count ? '' : ' z') + '" title="' + esc(day(x.start) + ': ' + x.count) + '">' + (days.length <= 16 && x.count ? '<b>' + x.count + '</b>' : '') + '<span style="height:' + Math.round(x.count / max * 64) + 'px"></span><small>' + esc(days.length <= 16 || x.weekday === 0 ? label(x) : '') + '</small></div>';
    }).join('') + '</div>';
  }
  function classPanel(m, id) {
    var c = m.byId[id], d = U.classDetail({ rows: m.d.rows, classId: id, range: m.d.range, now: m.d.now }), tools = d.tools.filter(function (t) { return m.toolKnown(t.id); });
    var html = drawHead(c.name, c.teacher) + badge.apply(null, statusOf(c)) + stats([
      { id: 'dwBoys', label: 'Boys active', value: c.active, den: c.total, hint: c.total ? pct(c.active, c.total) + '%' + (c.change ? ' · ' + (c.change > 0 ? '▲' : '▼') + Math.abs(c.change) + ' vs ' + esc(m.cmpWord) : '') : 'No enrollment', icon: '◎', known: c.boysKnown },
      { id: 'dwLessons', label: 'Class Pointer opened', value: c.lessons, hint: esc(minutesText(c)) || 'In this period', icon: '▣', known: c.lessonsKnown }]);
    if (c.boysKnown && c.total) html += '<h3>Student participation</h3>' + meter(pct(c.active, c.total), 'green') + '<div class="split"><span>' + c.active + ' active</span><span>' + Math.max(0, c.total - c.active) + ' not active</span></div>';
    if (c.lessonsKnown && c.lessons) html += '<h3>Class Pointer: did boys join?</h3>' + [['With boys', c.withBoys], ['No boys joined', c.noBoys], ['Not known', c.notKnown]].map(function (k) { return '<div class="toolitem"><span>' + k[0] + '</span><b>' + num(k[1]) + '</b></div>'; }).join('') + '<h3>Class Pointer opened by</h3>' + c.taughtBy.map(function (t) { return '<div class="toolitem"><span>' + esc(t.name) + '</span><b>' + t.count + '</b></div>'; }).join('') + (c.unmatched ? '<div class="toolitem"><span>Teacher not recorded</span><b>' + c.unmatched + '</b></div>' : '');
    html += '<h3>Tools used</h3>' + (tools.map(function (t) { return '<div class="toolitem"><span>' + esc(t.label) + '</span><b>' + num(t.count) + '</b></div>'; }).join('') || '<div class="muted small">' + (c.boysKnown && c.lessonsKnown ? 'No tools used in this period.' : NED) + '</div>');
    if (d.activities && c.boysKnown && c.lessonsKnown) html += '<h3>' + (d.byWeek ? 'Activity by week' : 'Activity by day') + '</h3>' + chart(d.days);
    html += '<div class="drawbtns"><button type="button" class="btn primary"' + act('go', { page: 'students', studentClass: id }) + '>View student activity →</button><button type="button" class="btn"' + act('go', { page: 'activity', activityTab: 'lessons', activityClass: id }) + '>View Class Pointer history →</button><button type="button" class="btn"' + act('progress', id) + '>View learning progress →</button></div>';
    return { html: html };
  }
  function progressPanel(m, id) {
    var c = m.progress().classes.filter(function (x) { return x.id === id; })[0], k = m.byId[id], few = U.RULES.minScoredPerTool;
    if (!k.boysKnown) return { html: drawHead(c.name, k.teacher) + empty(NED, 'The boys\' work in this class could not be loaded.') };
    var score = function (a, n) { return n >= few && a != null ? '<b>' + a + '%</b>' : n ? tries(n) : '<span class="muted">—</span>'; }, val = function (a, n) { return n >= few && a != null ? a + '%' : ''; };
    var cols = [{ h: 'Boy', x: function (b) { return b.name; }, c: function (b) { return '<b>' + esc(b.name) + '</b>'; } }, { h: 'Overall', x: function (b) { return val(b.overall, b.scored); }, c: function (b) { return score(b.overall, b.scored); } }]
      .concat(U.SCORED.map(function (t) { return { h: U.TOOL_BY_ID[t].label, x: function (b) { return val(b.avgs[t].avg, b.avgs[t].n); }, c: function (b) { return score(b.avgs[t].avg, b.avgs[t].n); } }; }), [
        { h: 'Shorashim cards', x: function (b) { return b.cards; }, c: function (b) { return num(b.cards); } },
        { h: 'Strengths', x: function (b) { return b.strengths.join('; '); } }, { h: 'Weak spots', x: function (b) { return b.weak.join('; '); } },
        { h: 'Flag', x: function (b) { return b.flags.join('; '); }, c: function (b) { return b.flags.map(function (f) { return badge(f, 'red'); }).join(' ') || '<span class="muted">—</span>'; } }]);
    var t = table('boys', cols, c.students, { sort: {} }, { none: 'No students in this class', noneText: ' ' });
    return { wide: true, name: 'progress-boys', csv: t.csv, html: drawHead(c.name + ' · Learning progress', k.teacher) + (c.enough ? badge('Overall ' + c.overall + '%', c.overall >= U.RULES.lowScore ? 'green' : 'red') : '<div class="partial"><b>' + NED + ' to judge this class.</b> ' + esc(c.reason) + '</div>') + t.html + '<div class="muted small">A score needs at least ' + few + ' scored tries.</div><div class="drawbtns"><button type="button" class="btn"' + act('export-panel') + '>↓ Export these boys (CSV)</button></div>' };
  }
  function toolsPanel(m) {
    return { html: drawHead('All tools', 'How many times each was used, and in which classes') + U.toolGroups(m.u.toolTotals).map(function (g) {
      return '<h3>' + esc(g.label) + '</h3>' + g.used.concat(g.unused.map(function (t) { return { id: t.id, label: t.label, count: 0 }; })).map(function (t) {
        if (!m.toolKnown(t.id)) return '<div class="toolitem"><span>' + esc(t.label) + '</span>' + ned() + '</div>';
        if (!t.count) return '<div class="toolitem"><span>' + esc(t.label) + '</span><span class="muted">Not used</span></div>';
        return '<details class="tooldetail"><summary><span>' + esc(t.label) + '</span><b>' + num(t.count) + '</b></summary><div class="gamegrid">' + U.toolClasses(m.u, t.id).map(function (c) { return '<span>' + esc(c.name) + '<b>' + num(c.count) + '</b></span>'; }).join('') + '</div></details>';
      }).join('');
    }).join('') };
  }
  function notesPanel(m) { return { html: drawHead('About this data', '') + '<ul class="notes">' + m.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' }; }
  function panel(m, kind, id) { return kind === 'class' ? classPanel(m, id) : kind === 'progress' ? progressPanel(m, id) : kind === 'tools' ? toolsPanel(m) : notesPanel(m); }

  return { NAV: NAV, NOT_ENOUGH: NED, newState: newState, model: model, view: view, panel: panel, rangeText: rangeText, esc: esc };
});
