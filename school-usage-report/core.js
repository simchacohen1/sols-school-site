/* School usage report: pure logic. READ ONLY, it never saves anything.
   Takes the activity rows that Activity History builds (activity-history/core.js) and turns them into
   the report tabs: Class Pointer (first; no student names), Boys & games (no student names), Progress, Student detail, Lesson list. Also builds the CSV downloads.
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
    { id: 'quiz', label: 'Quiz Center', kind: 'pct' },
    { id: 'rashi', label: 'Rashi Letters', kind: 'pct' },
    { id: 'shorashim', label: 'Shorashim (cards learned)', kind: 'count' },
    { id: 'chazara', label: 'Chazara', kind: 'count' },
    { id: 'chayus', label: 'Chayus Meter', kind: 'count' },
    { id: 'prize', label: 'Prize Store', kind: 'count' },
    { id: 'daily', label: 'Daily Points', kind: 'count', teacherPosted: true },
    { id: 'points', label: 'Teacher Points', kind: 'count', teacherPosted: true },
    { id: 'pointer', label: 'Class Pointer opened', kind: 'count', teacherPosted: true, classLevel: true },
    /* From the usage log (usage-log.js, database node b3UsageLog: who / when / which class only). Opens by a teacher or a student
       count for the class; they never make a boy "active". Games are a student action and are counted per boy. */
    { id: 'activities', label: 'Class Activities opens', kind: 'count', teacherPosted: true, classLevel: true },
    { id: 'games', label: 'Games played', kind: 'count' }
  ];
  var TOOL_BY_ID = {};
  TOOLS.forEach(function (t) { TOOL_BY_ID[t.id] = t; });
  var isStudentTool = function (id) { var t = TOOL_BY_ID[id]; return !!t && !t.teacherPosted; };
  var SCORED = TOOLS.filter(function (t) { return t.kind === 'pct'; }).map(function (t) { return t.id; });
  /* The tools panel groups the tools, so games and rewards never drown out the learning tools. Every tool is in exactly one group. */
  var TOOL_GROUPS = [
    { id: 'teaching', label: 'Teaching', tools: ['pointer', 'activities', 'quiz'] },
    { id: 'learning', label: 'Learning', tools: ['shorashim', 'posuk', 'chidon', 'rashi', 'chazara', 'chayus'] },
    { id: 'rewards', label: 'Games & rewards', tools: ['games', 'daily', 'prize', 'points'] }
  ];
  /* A row is a teacher's own action: a lesson, Daily Points or Teacher Points, or Class Activities opened by someone who is not a boy of the class. */
  function isTeacherRow(r) {
    r = obj(r);
    if (r.tool === 'pointer' || r.tool === 'daily' || r.tool === 'points') return true;
    if (r.tool === 'activities') return r.byTeacher !== false;
    return false;
  }
  var setOf = function (a) { var o = {}; (a || []).forEach(function (x) { if (x) o[x] = 1; }); return o; };
  /* Who did a teacher action, one teacher at a time. A class lists its teachers by sign-in id (teacherIds).
     - A row with a sign-in id (usage log `by`, a saved lesson's teacherUid) counts for the teacher with that sign-in id, only when
       the class lists that sign-in id and the teacher is assigned to the class.
     - A row with only an email (Daily Points, Teacher Points) counts for the teacher with that email who is assigned to the class.
     - A teacher whose sign-in id is not known is never guessed from the class lists (that credited the owner's lessons to another teacher).
     - A Class Pointer lesson, or Class Activities opened by staff, whose sign-in id belongs to a known staff member (people: the owner, an
       admin, a principal, a teacher who covered the class or has since moved) counts for that person, also when the class is not his:
       the log only accepts a person's own sign-in id, so it says who really taught.
     Anything that cannot be matched is left out: it never counts for every teacher of the class.
     input: teachers [{id, uid?, email?, classIds}], classes [{id, teacherIds:[uid]}], people? [{id, uid, name}] (staffPeople).
     Returns fn(row) -> teacher id, people id, or ''. */
  /* A sign-in id (or email) saved for two different people says nothing about which of them it was: it is matched to neither, never to the last one. */
  function teacherMatcher(teachers, classes, people) {
    var staff = {}, twice = {};
    var put = function (map, key, id) { if (Object.prototype.hasOwnProperty.call(map, key) && map[key] !== id) twice[key] = 1; else map[key] = id; };
    (people || []).forEach(function (p) { if (p && p.uid) put(staff, p.uid, p.id); });
    var classMap = {}, byUid = {}, byEmail = {};
    (classes || []).forEach(function (c) { classMap[c.id] = setOf(c.teacherIds); });
    var assigned = {};
    (teachers || []).forEach(function (t) {
      assigned[t.id] = setOf((t.classIds || []).filter(function (c) { return classMap[c]; }));
      if (t.uid) put(byUid, t.uid, t.id);
      if (t.email) put(byEmail, String(t.email).trim().toLowerCase(), t.id);
    });
    return function (r) {
      r = obj(r);
      if (!isTeacherRow(r) || !classMap[r.classId]) return '';
      var id = '';
      if (twice[r.teacherUid || String(r.teacherEmail || '').trim().toLowerCase()]) return '';
      if (r.teacherUid) {
        id = classMap[r.classId][r.teacherUid] ? byUid[r.teacherUid] || '' : '';
        if (!(id && assigned[id] && assigned[id][r.classId])) return staff[r.teacherUid] || '';
      }
      else if (r.teacherEmail) id = byEmail[String(r.teacherEmail).trim().toLowerCase()] || '';
      return id && assigned[id] && assigned[id][r.classId] ? id : '';
    };
  }

  /* Every staff sign-in the owner's page knows, so a lesson can be named whoever taught it. The owner and the admins never go through the
     teacher sign-in step that links an invitation to a sign-in id, so their own invitation (found by email) is linked here.
     input: invites {id: record}, records {uid: teacher record}, admins {uid: record}, me {uid, email, displayName}, nameOf(id, name).
     Returns [{id, uid, name}]: id = the invitation's id when there is one (the same id the teacher list uses), else 'staff:' + uid. */
  function staffPeople(o) {
    var invites = obj(o.invites), records = obj(o.records), admins = Object.assign({}, obj(o.admins)), me = obj(o.me), out = {}, byMail = {};
    var nameOf = o.nameOf || function (id, name) { return String(name || id || ''); };
    var mail = function (v) { return String(v == null ? '' : v).trim().toLowerCase(); };
    var add = function (uid, id, name) { if (uid && !out[uid]) out[uid] = { id: id, uid: uid, name: name }; };
    Object.keys(invites).forEach(function (id) {
      var v = obj(invites[id]), e = mail(v.email);
      if (e && (!byMail[e] || (v.active !== false && obj(invites[byMail[e]]).active === false))) byMail[e] = id;
    });
    if (me.uid && !admins[me.uid]) admins[me.uid] = { email: me.email, displayName: me.displayName };
    Object.keys(admins).forEach(function (uid) {
      var a = obj(admins[uid]), e = mail(a.email), id = e && byMail[e], v = id ? obj(invites[id]) : {};
      if (id && (!v.claimedUid || v.claimedUid === uid)) add(uid, id, nameOf(id, v.name || a.displayName || a.name));
      else add(uid, 'staff:' + uid, nameOf('', a.displayName || a.name || a.email));
    });
    Object.keys(invites).forEach(function (id) { var v = obj(invites[id]); if (typeof v.claimedUid === 'string') add(v.claimedUid, id, nameOf(id, v.name || v.email)); });
    Object.keys(records).forEach(function (uid) { var t = obj(records[uid]); add(uid, 'staff:' + uid, nameOf('', t.displayName || t.name || t.email)); });
    return Object.keys(out).map(function (uid) { return out[uid]; }).filter(function (p) { return p.name; });
  }
  /* The principal's version: signIns {invitation id: sign-in id} from the principal's own invitation (principal-scope.js signIns), names {id: name}. */
  function staffFromSignIns(signIns, nameOf) {
    signIns = obj(signIns);
    return Object.keys(signIns).filter(function (id) { return typeof signIns[id] === 'string' && signIns[id]; })
      .map(function (id) { return { id: id, uid: signIns[id], name: nameOf(id) }; }).filter(function (p) { return p.name; });
  }
  /* id -> name for everyone a lesson can be matched to. */
  function staffNames(teachers, people) {
    var n = {};
    (people || []).forEach(function (p) { n[p.id] = p.name; });
    (teachers || []).forEach(function (t) { n[t.id] = t.name; });
    return n;
  }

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

  /* ---------- Test classes and test teachers (hidden from every tab) ----------
     "test" must start a word ("Testing", "TEST-ALEF", "Principal Test Class"), so "Contest" never counts (same rule as
     test-login-link.js). YGoodman is the owner's own practice account. */
  var TEST_WORD = /\btest/i, TEST_NAMES = /ygoodman/i;
  function looksTest(text) { var t = String(text == null ? '' : text); return TEST_WORD.test(t) || TEST_NAMES.test(t); }
  function isTestClass(c) { c = obj(c); return looksTest(c.id) || looksTest(c.name) || looksTest(c.className); }
  function isTestTeacher(t) { t = obj(t); return looksTest(t.name) || looksTest(t.id); }
  /* Staging browser tests run on their own temporary TEST-... class, which is hidden like every test class. They may show
     test classes with ?showTestClasses=1, but ONLY on the staging site's own addresses: on the live site the switch does nothing. */
  var STAGING_HOST = /^fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/;
  function showTestClasses(hostname, search) {
    if (!STAGING_HOST.test(String(hostname || ''))) return false;
    try { return new URLSearchParams(String(search || '')).get('showTestClasses') === '1'; } catch (e) { return false; }
  }

  /* What a Class Pointer lesson used. Code = what usage-log.js saves in the lesson's end record (field f, comma separated). */
  var LESSON_FEATURES = [
    { code: 'wb', label: 'Whiteboard' },
    { code: 'sl', label: 'Slides' },
    { code: 'sc', label: 'Student Screens' },
    { code: 'sp', label: 'Spotlight' },
    { code: 'po', label: 'Poll' },
    { code: 'gr', label: 'Groups' },
    { code: 'lk', label: 'Lock' }
  ];
  var FEATURE_BY_CODE = {};
  LESSON_FEATURES.forEach(function (f) { FEATURE_BY_CODE[f.code] = f; });
  var GAME_LABELS = { 'game-show': 'Game Show', 'multiplayer-center': 'Multiplayer Center', 'kodesh-construct': 'Kodesh Construct', 'gematria': 'Gematria' };
  var gameLabel = function (id) { return GAME_LABELS[id] || String(id || 'Unknown game'); };

  /* ---------- Periods (weeks run Sunday to Saturday, like Activity History) ---------- */
  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function periodRange(kind, now, custom) {
    var d = new Date(now || Date.now()); d.setHours(12, 0, 0, 0);
    var add = function (n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; };
    if (kind === 'today') return { from: ymd(d), to: ymd(d) };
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
    var events = o.events, studentIds = {}, sessionRows = o.sessionRows || [], out = [], ends = {}, started = {};
    (o.studentIds || []).forEach(function (id) { studentIds[id] = 1; });
    var keys = Object.keys(obj(events));
    /* The end record of a lesson (tool class-pointer-end: who, when it ended, s = lesson id, st = start, n = boys joined,
       f = features used) belongs to the start record with the same s. */
    keys.forEach(function (k) {
      var e = obj(events[k]), at = Number(e.at);
      if (e.tool === 'class-pointer-end' && at > 0 && e.s) ends[e.s] = { at: at, st: Number(e.st) > 0 ? Number(e.st) : 0, n: typeof e.n === 'number' ? e.n : null, f: String(e.f == null ? '' : e.f), by: e.by };
    });
    var codes = function (f) { return f.split(',').filter(function (c) { return FEATURE_BY_CODE[c]; }); };
    var lessonOf = function (by, start, s) {
      var en = s ? ends[s] : null;
      if (en) started[s] = 1;
      return { by: by || '', start: start, minutes: en && en.at >= start ? Math.max(1, Math.round((en.at - start) / 60000)) : null,
        joined: en ? en.n : null, features: en ? codes(en.f) : null, ended: !!en };
    };
    keys.forEach(function (k) {
      var e = obj(events[k]), at = Number(e.at);
      if (!(at > 0) || !e.tool) return;
      var tool = e.tool === 'class-pointer' ? 'pointer' : e.tool === 'class-activities' ? 'activities' : e.tool === 'game' ? 'games' : '';
      if (!tool) return;
      if (tool === 'games' && !studentIds[e.by]) return;
      var row = { id: 'usage:' + o.classId + ':' + k, sid: tool === 'games' ? e.by : '', student: '', classId: o.classId, className: o.className, tool: tool, when: at,
        what: tool === 'pointer' ? 'Class Pointer lesson' : tool === 'activities' ? 'Class Activities opened' : 'Game opened' + (e.game ? ': ' + e.game : ''), result: '', status: '' };
      if (tool === 'games') row.game = String(e.game || '');
      else { row.byTeacher = !studentIds[e.by]; if (row.byTeacher && e.by) row.teacherUid = String(e.by); }
      if (tool === 'pointer') row.lesson = lessonOf(e.by, at, e.s);
      out.push(row);
    });
    /* A lesson whose start record was never saved but whose end record was: still a lesson. */
    Object.keys(ends).forEach(function (s) {
      if (started[s]) return;
      var en = ends[s], start = en.st || en.at;
      out.push({ id: 'usage:' + o.classId + ':end:' + s, sid: '', student: '', classId: o.classId, className: o.className, tool: 'pointer', when: start, what: 'Class Pointer lesson', result: '', status: '', byTeacher: true, teacherUid: en.by ? String(en.by) : '',
        lesson: { by: en.by || '', start: start, minutes: en.at >= start ? Math.max(1, Math.round((en.at - start) / 60000)) : null, joined: en.n, features: codes(en.f), ended: true } });
    });
    var firstPointer = 0;
    out.forEach(function (r) { if (r.tool === 'pointer' && (!firstPointer || r.when < firstPointer)) firstPointer = r.when; });
    var kept = sessionRows.filter(function (r) { return !firstPointer || r.when < firstPointer; });
    return kept.concat(out);
  }

  /* ---------- Class Pointer lessons and games tab ----------
     input: { rows (prepared), classes:[{id,name,teacherNames}], range } */
  /* With input.teachers, each lesson also gets taughtBy: the one teacher it is matched to (teacherMatcher), or '' when it cannot be matched. */
  function lessonList(input) {
    var b = bounds(input.range), classMap = {}, whoDid = input.teachers ? teacherMatcher(input.teachers, input.classes, input.people) : null, tName = staffNames(input.teachers, input.people);
    (input.classes || []).forEach(function (c) { classMap[c.id] = c; });
    return inRange(input.rows, b).filter(function (r) { return r.tool === 'pointer' && classMap[r.classId]; }).map(function (r) {
      var c = classMap[r.classId], l = r.lesson || {}, tid = whoDid ? whoDid(r) : '';
      return { classId: r.classId, className: c.name, teacher: (c.teacherNames || []).join(', '), taughtBy: tid ? (tName[tid] || tid) : '', taughtById: tid || '', when: r.when, minutes: l.minutes == null ? null : l.minutes,
        joined: l.joined == null ? null : l.joined, kind: joinedKind(l), features: l.features ? l.features.map(function (code) { return FEATURE_BY_CODE[code].label; }) : null, detailed: !!l.ended };
    }).sort(function (a, b2) { return b2.when - a.when; });
  }
  function gameBreakdown(input) {
    var b = bounds(input.range), games = {};
    inRange(input.rows, b).filter(function (r) { return r.tool === 'games'; }).forEach(function (r) {
      var id = r.game || 'unknown', g = games[id] || (games[id] = { id: id, label: gameLabel(id), plays: 0, boys: {}, classes: {} });
      g.plays++; if (r.sid) g.boys[r.sid] = 1;
      g.classes[r.className] = (g.classes[r.className] || 0) + 1;
    });
    return Object.keys(games).map(function (id) {
      var g = games[id];
      return { id: id, label: g.label, plays: g.plays, boys: Object.keys(g.boys).length,
        classes: Object.keys(g.classes).map(function (n) { return { name: n, count: g.classes[n] }; }).sort(function (a, b2) { return b2.count - a.count || a.name.localeCompare(b2.name); }) };
    }).sort(function (a, b2) { return b2.plays - a.plays || a.label.localeCompare(b2.label); });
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

  /* Tools whose records belong to the boy, not to one class: a boy in two classes has the very same record in both. */
  var SHARED_TOOLS = { posuk: 1, chidon: 1, chazara: 1, rashi: 1 };
  function sharedKey(r) { return SHARED_TOOLS[r.tool] && r.sid ? [r.tool, r.sid, r.when, r.what].join('|') : ''; }

  /* When recording began. Before these days the numbers are not complete, so the report says so instead of showing a low number. */
  var RECORDING = { log: '2026-12-06', detail: '2026-12-08' };
  /* 'full' = the whole period was recorded, 'part' = recording began during it, 'none' = the whole period is before it. */
  function coverage(range, since) {
    var start = dayStart(since), b = bounds(range || {});
    return b.from >= start ? 'full' : b.to < start ? 'none' : 'part';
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
    input.classes.forEach(function (c) { perClass[c.id] = { activities: 0, tools: {}, active: {}, teacherActs: 0, byTeacher: {}, prev: {} }; });
    var whoDid = teacherMatcher(input.teachers, input.classes, input.people), teacherActs = {}, teacherName = staffNames(input.teachers, input.people);
    var toolTotals = {}; TOOLS.forEach(function (t) { toolTotals[t.id] = 0; });
    var seenShared = {};
    rows.forEach(function (r) {
      var pc = perClass[r.classId]; if (!pc) return;
      pc.tools[r.tool] = (pc.tools[r.tool] || 0) + 1;
      /* The same try of a boy who is in two classes is listed in both of them; the school total counts it once. */
      var shared = sharedKey(r);
      if (!shared || !seenShared[shared]) toolTotals[r.tool]++;
      if (shared) seenShared[shared] = 1;
      if (isStudentTool(r.tool)) { pc.activities++; pc.active[r.sid] = 1; }
      var tid = whoDid(r);
      if (tid) { pc.teacherActs++; pc.byTeacher[tid] = (pc.byTeacher[tid] || 0) + 1; teacherActs[tid] = (teacherActs[tid] || 0) + 1; }
    });
    /* The same span one week earlier (or the period before, for longer periods): boys active then, for the ▲ / ▼ on each card. */
    var cmp = input.compare || null;
    if (cmp) inRange(input.rows, cmp).forEach(function (r) { var pc = perClass[r.classId]; if (pc && isStudentTool(r.tool)) pc.prev[r.sid] = 1; });
    /* Each boy ONCE for the school and once per grade, also when he is in a morning and an afternoon class. */
    var members = {}, gradeBoys = {}, count = function (o) { return Object.keys(o).length; };
    input.students.forEach(function (s) { (members[s.classId] = members[s.classId] || {})[s.id] = 1; });
    var allBoys = { total: {}, active: {}, prev: {} };
    input.classes.forEach(function (c) {
      var pc = perClass[c.id], k = (c.schoolId || '_none') + '|' + (c.grade || gradeOf(c));
      var g = gradeBoys[k] = gradeBoys[k] || { total: {}, active: {}, prev: {} };
      [g, allBoys].forEach(function (x) { Object.assign(x.total, members[c.id]); Object.assign(x.active, pc.active); Object.assign(x.prev, pc.prev); });
    });
    var boysOf = function (x) { return { total: count(x.total), active: count(x.active), prevActive: cmp ? count(x.prev) : null }; };
    var schools = {};
    input.classes.forEach(function (c) {
      var sid = c.schoolId || '_none', sch = schools[sid] || (schools[sid] = { id: sid, name: c.schoolName || 'No school set', grades: {} });
      var g = c.grade || gradeOf(c), gr = sch.grades[g] || (sch.grades[g] = { grade: g, classes: [], boys: boysOf(gradeBoys[sid + '|' + g]) });
      var pc = perClass[c.id], total = totalByClass[c.id];
      var toolCount = Object.keys(pc.tools).filter(function (t) { return pc.tools[t] > 0; }).length;
      var activeN = Object.keys(pc.active).length;
      gr.classes.push({
        id: c.id, name: c.name, total: total, active: activeN, activities: pc.activities,
        tools: pc.tools, toolCount: toolCount, teachers: (c.teacherNames || []).slice(), noActivity: pc.activities === 0 && toolCount === 0,
        teacherUsed: pc.teacherActs > 0, teacherActs: pc.teacherActs,
        teachersUsed: Object.keys(pc.byTeacher).map(function (id) { return { id: id, name: teacherName[id] || id, count: pc.byTeacher[id] }; }).sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); }),
        prevActive: cmp ? Object.keys(pc.prev).length : null, change: cmp ? activeN - Object.keys(pc.prev).length : null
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
      var used = (teacherActs[t.id] || 0) > 0;
      return { teacherActs: teacherActs[t.id] || 0, id: t.id, name: t.name, schoolName: t.schoolName || '', classNames: (t.classIds || []).map(function (c) { return classMap[c] ? classMap[c].name : c; }), tools: tools, total: total, noActivity: total === 0, teacherActive: used };
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    var ranked = TOOLS.map(function (t) { return { id: t.id, label: t.label, count: toolTotals[t.id] }; });
    var used = ranked.filter(function (t) { return t.count > 0; }).sort(function (a, b) { return b.count - a.count; });
    var unused = ranked.filter(function (t) { return t.count === 0; });
    return {
      schools: schoolList, teachers: teachers, toolTotals: ranked, boys: boysOf(allBoys),
      most: used.slice(0, 3), least: unused.length ? unused : used.slice(-3).reverse(), leastIsUnused: unused.length > 0,
      noActivityClasses: [].concat.apply([], schoolList.map(function (s) { return [].concat.apply([], s.grades.map(function (g) { return g.classes.filter(function (c) { return c.noActivity; }).map(function (c) { return { school: s.name, name: c.name }; }); })); })),
      noActivityTeachers: teachers.filter(function (t) { return t.noActivity; })
    };
  }

  /* ---------- Class Pointer tab (the first tab: what the principal mostly asks about) ----------
     input: { rows (prepared), classes:[{id,name,schoolId,schoolName,grade,teacherNames,teacherIds}], teachers:[{id,name,uid?,email?,classIds}],
              people? (staffPeople), range, compare? ({from,to} ms: the same span one week earlier) }
     Someone who is not a teacher of this school's classes but taught a lesson here (a cover, the owner, a principal) is added to the teachers.
     Each lesson counts for the class. It counts for a teacher only when it can be matched to that one teacher (teacherMatcher);
     a lesson that cannot be matched still counts for the class and the total, under "teacher not recorded". No student names.
     Opening Class Pointer is not proof of a lesson, so "lessons" (every time it was opened) is split by the end record of each one:
     withBoys = at least one boy joined, noBoys = it says 0 boys joined, notKnown = no end record or no number of boys. The three always
     add up to lessons. minutes is the sum of the timed ones only, and timed says how many of them that is. */
  function joinedKind(l) { var n = l ? l.joined : null; return typeof n !== 'number' || !isFinite(n) ? 'notKnown' : n > 0 ? 'withBoys' : 'noBoys'; }
  function pointerUsage(input) {
    var b = bounds(input.range), whoDid = teacherMatcher(input.teachers, input.classes, input.people), teacherName = staffNames(input.teachers, input.people);
    var per = {};
    (input.classes || []).forEach(function (c) { per[c.id] = { lessons: 0, withBoys: 0, noBoys: 0, notKnown: 0, minutes: 0, timed: 0, byTeacher: {}, unmatched: 0, prev: 0 }; });
    var lessonsBy = {};
    inRange(input.rows || [], b).forEach(function (r) {
      var pc = per[r.classId]; if (!pc || r.tool !== 'pointer') return;
      pc.lessons++; pc[joinedKind(r.lesson)]++;
      if (r.lesson && typeof r.lesson.minutes === 'number') { pc.minutes += r.lesson.minutes; pc.timed++; }
      var tid = whoDid(r);
      if (tid) { pc.byTeacher[tid] = (pc.byTeacher[tid] || 0) + 1; lessonsBy[tid] = (lessonsBy[tid] || 0) + 1; } else pc.unmatched++;
    });
    var cmp = input.compare || null;
    if (cmp) inRange(input.rows || [], cmp).forEach(function (r) { var pc = per[r.classId]; if (pc && r.tool === 'pointer') pc.prev++; });
    var schools = {}, list = [];
    (input.classes || []).forEach(function (c) {
      var sid = c.schoolId || '_none', sch = schools[sid] || (schools[sid] = { id: sid, name: c.schoolName || 'No school set', grades: {} });
      var g = c.grade || gradeOf(c), gr = sch.grades[g] || (sch.grades[g] = { grade: g, classes: [] });
      var pc = per[c.id];
      var card = { id: c.id, name: c.name, grade: g, schoolName: sch.name, teachers: (c.teacherNames || []).slice(), lessons: pc.lessons, withBoys: pc.withBoys, noBoys: pc.noBoys, notKnown: pc.notKnown, minutes: pc.minutes, timed: pc.timed, unmatched: pc.unmatched,
        taughtBy: Object.keys(pc.byTeacher).map(function (id) { return { id: id, name: teacherName[id] || id, count: pc.byTeacher[id] }; }).sort(function (x, y) { return y.count - x.count || x.name.localeCompare(y.name); }),
        prevLessons: cmp ? pc.prev : null, change: cmp ? pc.lessons - pc.prev : null };
      gr.classes.push(card); list.push(card);
    });
    var schoolList = Object.keys(schools).map(function (k) {
      var s = schools[k];
      s.grades = Object.keys(s.grades).map(function (g) { s.grades[g].classes.sort(function (x, y) { return x.name.localeCompare(y.name); }); return s.grades[g]; })
        .sort(function (x, y) { return gradeOrder(x.grade) - gradeOrder(y.grade) || x.grade.localeCompare(y.grade); });
      return s;
    }).sort(function (x, y) { return x.name.localeCompare(y.name); });
    var classMap = {}; (input.classes || []).forEach(function (c) { classMap[c.id] = c; });
    var teachers = (input.teachers || []).map(function (t) {
      return { id: t.id, name: t.name, lessons: lessonsBy[t.id] || 0, classNames: (t.classIds || []).filter(function (c) { return classMap[c]; }).map(function (c) { return classMap[c].name; }) };
    });
    var listed = {}; teachers.forEach(function (t) { listed[t.id] = 1; });
    Object.keys(lessonsBy).forEach(function (id) { if (!listed[id]) teachers.push({ id: id, name: teacherName[id] || id, lessons: lessonsBy[id], classNames: [] }); });
    teachers.sort(function (x, y) { return y.lessons - x.lessons || x.name.localeCompare(y.name); });
    var total = function (k) { return list.reduce(function (n, c) { return n + c[k]; }, 0); }, lessons = total('lessons');
    return {
      schools: schoolList, classes: list, teachers: teachers,
      used: teachers.filter(function (t) { return t.lessons > 0; }), notUsed: teachers.filter(function (t) { return !t.lessons; }).sort(function (x, y) { return x.name.localeCompare(y.name); }),
      summary: { teachersUsed: teachers.filter(function (t) { return t.lessons > 0; }).length, teachersTotal: teachers.length, lessons: lessons, withBoys: total('withBoys'), noBoys: total('noBoys'), notKnown: total('notKnown'), minutes: total('minutes'), timed: total('timed'),
        classesJoined: list.filter(function (c) { return c.withBoys > 0; }).length,
        classesWith: list.filter(function (c) { return c.lessons > 0; }).length, classesTotal: list.length,
        unmatched: list.reduce(function (n, c) { return n + c.unmatched; }, 0), prevLessons: cmp ? list.reduce(function (n, c) { return n + c.prevLessons; }, 0) : null }
    };
  }
  /* Colour of a Class Pointer card: green = 2 or more lessons in the period, yellow = 1 lesson, red = no lesson. */
  function pointerStatus(c) { var n = Number(obj(c).lessons) || 0; return n >= 2 ? 'green' : n === 1 ? 'yellow' : 'red'; }
  /* Which class cards the Class Pointer tab shows: 'with' (had a lesson), 'none' (no lesson), 'matched' (a known teacher taught one), anything else = all. */
  function filterPointer(list, f) {
    if (f === 'with') return list.filter(function (c) { return c.lessons > 0; });
    if (f === 'none') return list.filter(function (c) { return !c.lessons; });
    if (f === 'matched') return list.filter(function (c) { return c.taughtBy.length > 0; });
    return list;
  }
  function pointerCsv(p) {
    var lines = [];
    p.schools.forEach(function (s) { s.grades.forEach(function (g) { g.classes.forEach(function (c) {
      lines.push([s.name, g.grade, c.name, c.teachers.join('; '), c.lessons, c.withBoys, c.noBoys, c.notKnown, c.timed ? c.minutes : '', c.timed, c.taughtBy.map(function (t) { return t.name + ' (' + t.count + ')'; }).join('; '), c.unmatched || '']);
    }); }); });
    lines.push([]);
    lines.push(['Teacher', 'Class Pointer opened', 'Classes']);
    p.teachers.forEach(function (t) { lines.push([t.name, t.lessons, t.classNames.join('; ')]); });
    return toCsv(['School', 'Grade', 'Class', 'Teacher(s)', 'Class Pointer opened', 'With boys', 'No boys joined', 'Not known', 'Minutes recorded', 'Times with a length', 'Opened by', 'Teacher not recorded'], lines);
  }

  /* ---------- Usage tab: cards, top numbers, tool ranking, one class's side panel ---------- */
  /* Colour of a class card, by the boys only (one rule): green = half or more of the boys active, yellow = some boys,
     red = no boys. What the teacher did is shown apart on the card (teacherUsed), it never changes the colour. */
  var GREEN_SHARE = 0.5;
  function classStatus(c) {
    c = obj(c);
    var active = Number(c.active) || 0, total = Number(c.total) || 0;
    if (active <= 0) return 'red';
    if (total > 0 && active / total >= GREEN_SHARE) return 'green';
    return 'yellow';
  }
  /* The span to compare a period with: one week earlier for a period of up to 7 days, otherwise the period just before it,
     of the same length. Both end at "now" (a week that is not over yet is compared with the same days of last week).
     Returns {from, to} in ms, or null for an open period. */
  function compareRange(range, now) {
    var b = bounds(range || {});
    if (!b.from || b.to === Infinity) return null;
    var end = Math.min(b.to, now || Date.now());
    if (end < b.from) return null;
    var days = Math.round((dayEnd(range.to) + 1 - b.from) / DAY);
    var shift = days <= 7 ? 7 * DAY : days * DAY;
    return { from: b.from - shift, to: end - shift, weekly: days <= 7 };
  }
  /* Which classes the grid shows for a filter: 'active' (any boy active), 'attention' (red), 'teachers' (a teacher used it),
     'tool:<id>' (the class used that tool), anything else = all. */
  function filterClasses(list, f) {
    f = String(f || '');
    if (f === 'active') return list.filter(function (c) { return classStatus(c) !== 'red'; });
    if (f === 'attention') return list.filter(function (c) { return classStatus(c) === 'red'; });
    if (f === 'teachers') return list.filter(function (c) { return c.teacherUsed; });
    if (f.indexOf('tool:') === 0) { var id = f.slice(5); return list.filter(function (c) { return (obj(c.tools)[id] || 0) > 0; }); }
    return list;
  }
  function allUsageClasses(u) {
    return [].concat.apply([], (obj(u).schools || []).map(function (s) { return [].concat.apply([], s.grades.map(function (g) { return g.classes; })); }));
  }
  /* The four numbers at the top. */
  function usageSummary(u) {
    var list = allUsageClasses(u), each = obj(obj(u).boys), live = 0, red = 0;
    list.forEach(function (c) { if (classStatus(c) === 'red') red++; else live++; });
    var top = (obj(u).toolTotals || []).filter(function (t) { return t.count > 0; }).sort(function (a, b) { return b.count - a.count || a.label.localeCompare(b.label); })[0] || null;
    var ts = obj(u).teachers || [];
    return { boysActive: each.active || 0, boysTotal: each.total || 0, classesActive: live, classesTotal: list.length, mostUsed: top, attention: red,
      teachersActive: ts.filter(function (t) { return t.teacherActive; }).length, teachersTotal: ts.length };
  }
  /* Tools ranked by use, with each one's share of all use. Unused tools are listed apart. */
  function toolRanking(toolTotals) {
    var list = (toolTotals || []).slice(), sum = 0;
    list.forEach(function (t) { sum += t.count; });
    var used = list.filter(function (t) { return t.count > 0; }).sort(function (a, b) { return b.count - a.count || a.label.localeCompare(b.label); })
      .map(function (t, i) { return { id: t.id, label: t.label, count: t.count, rank: i + 1, pct: sum ? Math.round(t.count / sum * 100) : 0 }; });
    return { used: used, unused: list.filter(function (t) { return t.count === 0; }).map(function (t) { return { id: t.id, label: t.label }; }), total: sum };
  }
  /* The tools panel: three groups (Teaching, Learning, Games & rewards), each with its used tools (most first) and its unused ones. */
  function toolGroups(toolTotals) {
    var byId = {}; (toolTotals || []).forEach(function (t) { byId[t.id] = t; });
    var max = 0; (toolTotals || []).forEach(function (t) { if (t.count > max) max = t.count; });
    return TOOL_GROUPS.map(function (g) {
      var list = g.tools.map(function (id) { var t = byId[id] || { id: id, label: TOOL_BY_ID[id].label, count: 0 }; return { id: id, label: t.label, count: t.count }; });
      var used = list.filter(function (t) { return t.count > 0; }).sort(function (a, b) { return b.count - a.count || a.label.localeCompare(b.label); });
      var total = used.reduce(function (n, t) { return n + t.count; }, 0);
      return { id: g.id, label: g.label, total: total, max: max, used: used, unused: list.filter(function (t) { return t.count === 0; }).map(function (t) { return { id: t.id, label: t.label }; }) };
    });
  }
  /* Which classes used one tool in the period, most first. Counts only, no names of boys. */
  function toolClasses(u, toolId) {
    return allUsageClasses(u).filter(function (c) { return (obj(c.tools)[toolId] || 0) > 0; })
      .map(function (c) { return { id: c.id, name: c.name, count: c.tools[toolId] }; })
      .sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); });
  }
  /* One class's side panel: tools with counts, and activity per day (per week when the period is longer than 31 days).
     No student names: only counts. input: { rows (prepared), classId, range, now } */
  function classDetail(input) {
    var b = bounds(input.range), now = input.now || Date.now();
    var rows = inRange(input.rows || [], b).filter(function (r) { return r.classId === input.classId; });
    var tools = {}, last = 0, boys = {};
    rows.forEach(function (r) {
      tools[r.tool] = (tools[r.tool] || 0) + 1;
      if (r.when > last) last = r.when;
      if (isStudentTool(r.tool) && r.sid) boys[r.sid] = 1;
    });
    var toolList = Object.keys(tools).filter(function (id) { return TOOL_BY_ID[id]; }).map(function (id) { return { id: id, label: TOOL_BY_ID[id].label, count: tools[id] }; })
      .sort(function (a, c) { return c.count - a.count || a.label.localeCompare(c.label); });
    /* The days to draw: the chosen period, never past today; an open period starts at its first activity. */
    var start = b.from || (rows.length ? Math.min.apply(null, rows.map(function (r) { return r.when; })) : now);
    var endCap = new Date(now); endCap.setHours(23, 59, 59, 999);
    var end = Math.min(b.to, endCap.getTime());
    var d0 = new Date(start); d0.setHours(0, 0, 0, 0);
    var days = [];
    for (var d = new Date(d0.getTime()); d.getTime() <= end && days.length < 400; d.setDate(d.getDate() + 1)) {
      var s = d.getTime(), e = new Date(s); e.setDate(e.getDate() + 1);
      days.push({ start: s, end: e.getTime() - 1, date: ymd(d), weekday: d.getDay(), count: 0 });
    }
    if (!days.length) days.push({ start: d0.getTime(), end: d0.getTime() + DAY - 1, date: ymd(d0), weekday: d0.getDay(), count: 0 });
    rows.forEach(function (r) { for (var i = 0; i < days.length; i++) { if (r.when >= days[i].start && r.when <= days[i].end) { days[i].count++; return; } } });
    var byWeek = days.length > 31, buckets = days;
    if (byWeek) {
      var weeks = {};
      buckets = [];
      days.forEach(function (x) {
        var w = new Date(x.start); w.setDate(w.getDate() - w.getDay());
        var k = ymd(w);
        if (!weeks[k]) { weeks[k] = { start: x.start, end: x.end, date: k, weekday: 0, count: 0, week: true }; buckets.push(weeks[k]); }
        weeks[k].end = x.end; weeks[k].count += x.count;
      });
    }
    return { classId: input.classId, tools: toolList, days: buckets, byWeek: byWeek, lastActive: last, activities: rows.length, boysActive: Object.keys(boys).length };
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

  /* One class's boys: what each did in THIS class in the period, and when he was last active anywhere. */
  function classStudents(input) {
    var b = bounds(input.range), by = {};
    var list = (input.students || []).filter(function (s) { return s.classId === input.classId; });
    list.forEach(function (s) { by[s.id] = { id: s.id, name: s.name, activities: 0, tools: {}, lastActive: 0 }; });
    (input.rows || []).forEach(function (r) {
      var s = by[r.sid]; if (!s || !isStudentTool(r.tool) || !r.when) return;
      if (r.when > s.lastActive) s.lastActive = r.when;
      if (r.classId === input.classId && r.when >= b.from && r.when <= b.to) { s.activities++; s.tools[r.tool] = (s.tools[r.tool] || 0) + 1; }
    });
    return Object.keys(by).map(function (id) { var s = by[id]; s.toolNames = Object.keys(s.tools).map(function (t) { return TOOL_BY_ID[t].label; }); return s; })
      .sort(function (x, y) { return x.name.localeCompare(y.name); });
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
  function lessonsCsv(list, games) {
    var h = ['Teacher', 'Class', 'Date', 'Start time', 'Length (minutes)', 'Boys joined'].concat(LESSON_FEATURES.map(function (f) { return f.label; }));
    var pad = function (n) { return ('0' + n).slice(-2); };
    var lines = list.map(function (l) {
      var d = new Date(l.when);
      return [l.teacher, l.className, ymd(d), pad(d.getHours()) + ':' + pad(d.getMinutes()), l.minutes == null ? '' : l.minutes, l.joined == null ? '' : l.joined]
        .concat(LESSON_FEATURES.map(function (f) { return l.features && l.features.indexOf(f.label) !== -1 ? 'Yes' : ''; }));
    });
    lines.push([]); lines.push(['Games']); lines.push(['Game', 'Times played', 'Boys', 'Classes (times)']);
    (games || []).forEach(function (g) { lines.push([g.label, g.plays, g.boys, g.classes.map(function (c) { return c.name + ' (' + c.count + ')'; }).join('; ')]); });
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

  return { joinedKind: joinedKind, RECORDING: RECORDING, coverage: coverage, classStudents: classStudents, pointerUsage: pointerUsage, pointerStatus: pointerStatus, filterPointer: filterPointer, pointerCsv: pointerCsv,
    TOOLS: TOOLS, TOOL_BY_ID: TOOL_BY_ID, RULES: RULES, SCORED: SCORED, isStudentTool: isStudentTool, periodRange: periodRange, gradeOf: gradeOf, gradeOrder: gradeOrder,
    classStatus: classStatus, usageSummary: usageSummary, compareRange: compareRange, filterClasses: filterClasses, toolGroups: toolGroups, toolClasses: toolClasses,
    TOOL_GROUPS: TOOL_GROUPS, isTeacherRow: isTeacherRow, teacherMatcher: teacherMatcher, staffPeople: staffPeople, staffFromSignIns: staffFromSignIns, toolRanking: toolRanking, classDetail: classDetail, allUsageClasses: allUsageClasses,
    prepare: prepare, usageLogRows: usageLogRows, inRange: inRange, bounds: bounds, weekBuckets: weekBuckets, trendOf: trendOf, usage: usage, progress: progress, studentDetail: studentDetail,
    toCsv: toCsv, usageCsv: usageCsv, lessonsCsv: lessonsCsv, lessonList: lessonList, gameBreakdown: gameBreakdown, isTestClass: isTestClass, isTestTeacher: isTestTeacher, showTestClasses: showTestClasses, looksTest: looksTest, LESSON_FEATURES: LESSON_FEATURES, gameLabel: gameLabel, progressCsv: progressCsv, studentsCsv: studentsCsv, dayStart: dayStart, dayEnd: dayEnd };
});
