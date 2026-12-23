/* A tool's own page, shown inside Class Reports (class-reports/index.html).
   It does nothing unless the page was opened by Class Reports (?report=1, inside its frame). Then it
     - hides the page's own header, menus and settings, so only the by-boy view is left (html.b3-report), and
     - hands the page the shared filters: window.B3Report.keep(id, name), .inRange(ms), .inDay('YYYY-MM-DD'), .filters() ...
   The tool still loads and draws its own data; nothing here reads or writes the database. */
(function (root) {
  'use strict';
  var q = new URLSearchParams(root.location.search);
  if (q.get('report') !== '1') return;
  var host = null;
  try { host = root.parent !== root && root.parent.B3ClassReports; } catch (e) { host = null; }   // another site's frame: not readable
  if (!host) return;
  var C = host.core, tool = q.get('reportTool') || '', doc = root.document, listeners = [], prepare = null, seen = false;
  doc.documentElement.classList.add('b3-report', 'b3-report-' + tool);

  function f() { return host.filters(); }
  function keep(id, name) {
    var x = f();
    if (!x.boys) return true;
    if (x.roster[id]) return x.boys.indexOf(id) >= 0;
    var n = C.norm(name);   // Student Rewards has its own ids: the name decides
    return !!n && x.boys.some(function (b) { return C.norm(x.roster[b]) === n; });
  }
  function sameName(a, b) { return !!C.norm(a) && C.norm(a) === C.norm(b); }
  function inClass(id) { return !!f().roster[id]; }
  function inDay(day) { var x = f(); return !!day && (!x.from || day >= x.from) && (!x.to || day <= x.to); }
  function hasRange() { var x = f(); return !!(x.from || x.to); }
  function inRange(ms) { return !hasRange() || (Number(ms) > 0 && inDay(C.dayOf(ms))); }
  function msRange() { var x = f(); return [x.from ? C.startMs(x.from) : 0, x.to ? C.startMs(C.addDays(x.to, 1)) : Infinity]; }
  function ref() { return C.pasukRef(f().item); }
  function hasItem(text) { var i = f().item.toLowerCase(); return !i || String(text || '').toLowerCase().indexOf(i) >= 0; }
  function changed() { listeners.forEach(function (fn) { try { fn(f()); } catch (e) { console.error('Class Reports filter', e); } }); }

  var api = root.B3Report = { tool: tool, filters: f, keep: keep, inClass: inClass, sameName: sameName, inDay: inDay, inRange: inRange, hasRange: hasRange, msRange: msRange, ref: ref, hasItem: hasItem,
    text: function () { return C.rangeText(f()); }, shortDay: C.shortDay, onChange: function (fn) { listeners.push(fn); }, changed: changed, prepare: function () { if (prepare) prepare(); } };

  /* ---------- hiding what is not the by-boy view ---------- */
  var HIDE = {
    all: '#b3Back,.b3-back-nav,#b3ToolVersions',
    posuk: '.wdi-modes,.pp-brand,.pp-top h1,.students-panel,.tab-bar,#whoRecordedStrip',
    chidon: '.pp-brand,.pp-top h1,.students-panel,.tab-bar,#whoRecordedStrip,#mainContent>h2,#reportSkillTabs,.report-skill-tabs,body #mainContent#mainContent .report-filters,.report-advanced,#reportGenerateBtn',
    homework: 'body>header,.classbar,.asg-head,#waitingStrip,#listNotice',
    rashi: 'header.top,.rt-tabs,.wr-switch,.wr-pick',
    shorashim: 'body>header,.tswitch,.tlist,.tmissed,.skiprow',
    chazara: 'body>header,#classTabs,#choiceBar',
    quiz: 'body>header,.wrap>header,.top,.tabs,#panelResults .sticky-side,#allTableTools,#notTakenBanner,#markLeftBanner',
    points: '.side,.content>header', attendance: '.side,.content>header',
    checklist: 'body>header,#app>.bar,#mashpiaSync,#mashpiaMsg,#mashpiaSetup,#picPanel,#app>.panel:last-child',
    chayus: 'body>header,#classTabs,.toolbar', gematria: 'body>header,#classTabs',
    mishnayos: '#dashboard header h1,#dashboard header p,#viewSwitch,.students-panel,.tab-bar',
    yiddish: 'body>header,main>h1,#dashboard>*:not(#roster):not(#detail)',
    wordbank: 'body>header,main>section:first-child label,main>section:first-child select,main>section:first-child .hint',
    halacha: 'body>header,#accessBox'
  };
  var GRID = '.report-grid{height:100vh;overflow:auto;background:#fff}.report-grid table{border-collapse:separate;border-spacing:0;min-width:100%;font-size:15px}' +
    '.report-grid th,.report-grid td{padding:7px 12px;border-bottom:1px solid #e2e8f0;text-align:center;white-space:nowrap}.report-grid thead th{position:sticky;top:0;background:#f1f5f9;color:#334155;z-index:1}' +
    '.report-grid tbody th,.report-grid thead th:first-child{position:sticky;left:0;background:#fff;text-align:left}.report-grid thead th:first-child{background:#f1f5f9;z-index:2}' +
    '.rg-ok{color:#166534;font-weight:700}.rg-bad{background:#fee2e2;color:#991b1b;font-weight:700}.rg-none{color:#94a3b8}';
  var EXTRA = {
    posuk: '.pp-top{min-height:0!important;padding:4px 12px!important}',
    chidon: '.pp-top{min-height:0!important;padding:4px 12px!important}',
    points: '.content{margin-left:0!important;padding:0!important}.page{padding:0!important}' + GRID, attendance: '.content{margin-left:0!important;padding:0!important}.page{padding:0!important}' + GRID,
    shorashim: '.tgrid{display:block!important}',
    quiz: '#panelResults .setup-grid{display:block!important}',
    mishnayos: '.layout{display:block!important}',
    yiddish: 'main{padding-top:8px!important}'
  };
  var on = 'html.b3-report ', css = doc.createElement('style');
  css.id = 'b3ReportStyle';
  css.textContent = (HIDE.all + (HIDE[tool] ? ',' + HIDE[tool] : '')).split(',').map(function (s) { return on + s; }).join(',') + '{display:none!important}' +
    (EXTRA[tool] || '').replace(/(^|})(?=[^}])/g, '$1' + on) + on + '[data-report-hidden]{display:none!important}' +
    on + '.b3-report-days{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}' + on + '.b3-report-days[hidden]{display:none}' +
    on + '.b3-report-days button{border:1px solid #cbd5e1;border-radius:8px;padding:6px 11px;background:#f8fafc;color:#64748b;font:600 14px system-ui,Arial,sans-serif;cursor:pointer}' +
    on + '.b3-report-days button.has{background:#fff;color:#0f172a;border-color:#475569}' + on + '.b3-report-days button[aria-pressed=true]{background:#173b62;color:#fff;border-color:#173b62}' +
    on + '.b3-report-empty{padding:18px;text-align:center;color:#475569;font:600 15px system-ui,Arial,sans-serif}';
  (doc.head || doc.documentElement).appendChild(css);
  var $ = function (s) { return doc.querySelector(s); };

  /* ---------- the smaller tools: their own table, with the rows that do not match left out ----------
     rows: one per boy. name/id: who it is. problem: does this row need attention? Only hides rows; the tool draws them. */
  function words(el) { return el ? el.textContent.trim() : ''; }
  var ROWS = {
    checklist: { daysBefore: '#summary', box: '#grid', rows: '#grid tr', name: function (r) { return r.querySelector('td.nm') && words(r.querySelector('td.nm')); }, id: function (r) { var c = r.querySelector('[data-sid]'); return c ? c.dataset.sid : ''; }, problem: function (r) { return !!r.querySelector('td.b'); } },
    chayus: { daysBefore: '#summary', box: '#rows', rows: '#rows tr', name: cell, problem: function (r) { return r.classList.contains('none'); } },
    gematria: { box: '#rows', rows: '#rows tr', name: cell, problem: function (r) { return r.classList.contains('none'); } },
    mishnayos: { box: '#mainContent', rows: 'tr.roster-row', name: function (r) { return words(r.querySelector('.rname')); }, id: function (r) { return r.dataset.id; }, problem: function (r) { var c = r.querySelector('[data-sort]'); return !c || !Number(c.dataset.sort); } },
    yiddish: { box: '#roster', rows: '#roster tr', name: function (r) { return words(r.querySelector('.student-name')); }, problem: function (r) { return words(r.lastElementChild) === 'Not started'; } },
    wordbank: { box: '#roster', rows: '#roster .student', name: function (r) { return words(r.querySelector('strong')); }, id: function (r) { var b = r.querySelector('[data-student]'); return b ? b.dataset.student : ''; }, problem: function (r) { return /^0 collected/.test(words(r.querySelector('.counts'))); } },
    halacha: { box: '#grid', rows: '#grid .card', name: function (r) { return words(r.querySelector('h3')); }, id: function (r) { var b = r.querySelector('[data-open-student]'); return b ? b.dataset.openStudent : ''; }, classOnly: true }
  };
  function cell(r) { return r.cells && r.cells.length > 1 ? words(r.cells[0]) : ''; }
  function filterRows(cfg) {
    var x = f(), shown = 0, total = 0;
    doc.querySelectorAll(cfg.rows).forEach(function (r) {
      var name = cfg.name(r), id = cfg.id ? cfg.id(r) : '';
      if (!name) return;   // a heading or a message, not a boy
      total++;
      var ok = keep(id, name) && (!cfg.classOnly || inClass(id)) && (!x.problems || !cfg.problem || cfg.problem(r));
      if (ok) { shown++; r.removeAttribute('data-report-hidden'); } else r.setAttribute('data-report-hidden', '');
    });
    var box = $(cfg.box), note = doc.getElementById('b3ReportEmpty');
    if (total && !shown && box) {
      if (!note) { note = doc.createElement('div'); note.id = 'b3ReportEmpty'; note.className = 'b3-report-empty'; }
      note.textContent = emptyText();
      var at = box.closest('table') || box;
      if (note.previousElementSibling !== at) at.after(note);
    } else if (note) note.remove();
  }
  function emptyText() { var x = f(); return x.hint || (x.problems ? 'No problems here: nobody matches “only problems” ✓' : 'Nothing matches these filters.'); }
  api.emptyText = emptyText;
  /* Daily Checklist and Chayus Meter show one day at a time. The page tells which days have something saved
     (window.B3ReportDays(from, to) -> {'YYYY-MM-DD': [boy ids]}); the newest such day opens, and the other days are one click away. */
  function startDays(cfg) {
    var key = '', saved = {}, days = [];
    function show(day) {
      var d = $('#day');
      if (d.value !== day) { d.value = day; d.dispatchEvent(new Event('change')); }
      host.day(d.value); draw();   // the page may keep fewer days than were asked for: say the day it really shows
    }
    function draw() {
      var bar = doc.getElementById('b3ReportDays'), now = $('#day').value, x = f();
      if (!bar) { bar = doc.createElement('div'); bar.id = 'b3ReportDays'; bar.className = 'b3-report-days'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Day'); $(cfg.daysBefore).before(bar); }
      bar.hidden = days.length < 2;
      bar.replaceChildren.apply(bar, days.length > 7 ? [picker(now)] : days.map(function (day) {
        var b = doc.createElement('button'), has = (saved[day] || []).some(function (id) { return keep(id, x.roster[id]); });
        b.type = 'button'; b.dataset.reportDay = day; b.textContent = C.shortDay(day); b.className = has ? 'has' : '';
        b.title = has ? 'Something is saved on this day' : 'Nothing saved on this day'; b.setAttribute('aria-pressed', String(day === now));
        b.onclick = function () { show(day); };
        return b;
      }));
    }
    function picker(now) {
      var s = doc.createElement('select'); s.setAttribute('aria-label', 'Day');
      days.slice().reverse().forEach(function (day) { s.add(new Option(C.shortDay(day), day, false, day === now)); });
      s.onchange = function () { show(s.value); };
      return s;
    }
    return async function () {
      var x = f(), d = $('#day'), k = JSON.stringify([x.from, x.to, x.boys]);
      if (!d || !d.value || !root.B3ReportDays || k === key) return;
      key = k;
      var got = {};
      try { got = await root.B3ReportDays(x.from, x.to); } catch (e) { console.warn('Class Reports: the saved days could not be read', e); }
      if (k !== key) return;   // the filters changed while it was reading
      saved = got; days = C.daysToShow(saved, x.from, x.to);
      show(C.pickDay(saved, x.from, x.to, function (id) { return keep(id, x.roster[id]); }));
    };
  }
  function startRows(cfg) {
    var openDay = cfg.daysBefore ? startDays(cfg) : null;
    function apply() {
      filterRows(cfg);
      if (openDay) openDay();
    }
    new MutationObserver(apply).observe($(cfg.box) || doc.body, { childList: true, subtree: true });
    listeners.push(apply); apply();
  }

  /* ---------- Chumash Chidon: Posuk Practice's own Reports, by boy, on the comprehension scores ---------- */
  function startChidon() {
    var baseIds = root.getSelectedStudentIds, baseRows = root.buildReportRows, baseView = root.renderByStudentView;
    root.getSelectedStudentIds = function () { var ids = kept(); return ids.length ? ids : baseIds(); };
    // Only comprehension done in the chosen time counts. A pasuk has one line, dated by its newest work OR grade, so without this
    // a pasuk learned last week and graded (or only read again) this week left last week's report.
    function chidonOnly(all) {
      var out = {};
      Object.keys(all || {}).forEach(function (id) {
        Object.keys(all[id] || {}).forEach(function (pasuk) {
          var tries = all[id][pasuk] || {};
          Object.keys(tries).forEach(function (k) {
            var a = tries[k];
            if (!a || (typeof root.effComprehensionScore(a) !== 'number' && !root.effComprehensionVerdict(a)) || !inRange(a.timestamp)) return;
            var mine = out[id] || (out[id] = {}); (mine[pasuk] || (mine[pasuk] = {}))[k] = a;
          });
        });
      });
      return out;
    }
    root.buildReportRows = function (all) {
      var rows = baseRows.call(this, chidonOnly(all), {}), x = f(), r = ref();   // {}: a teacher's grade is for the recording, not for the Chidon
      if (!r && x.perek) { var last = rows.filter(function (y) { return typeof y.comprehensionScore === 'number' && y.timestamp; }).sort(function (a, b) { return b.timestamp - a.timestamp; })[0]; if (last) r = { perek: last.perekNum, pasuk: 0 }; }
      return r ? rows.filter(function (y) { return y.perekNum === r.perek && (!r.pasuk || (y.isRange ? r.pasuk >= y.rangeStart && r.pasuk <= y.rangeEnd : y.posukNum === r.pasuk)); }) : rows;
    };
    root.renderByStudentView = async function (results) {
      if (f().boys && !kept().length) { results.innerHTML = '<div class="b3-report-empty"></div>'; results.firstChild.textContent = emptyText(); return; }
      await baseView.apply(this, arguments);
      var all = [].slice.call(results.querySelectorAll('.report-student-detail')), x = f();
      var shown = all.filter(function (d) { var hide = x.problems && !!d.querySelector('table'); d.toggleAttribute('data-report-hidden', hide); return !hide; });
      if (shown.length <= 3) shown.forEach(function (d) { d.open = true; });
      if (!shown.length) { var n = doc.createElement('div'); n.className = 'b3-report-empty'; n.textContent = emptyText(); results.appendChild(n); }
    };
    function kept() { return Object.keys(f().roster).filter(function (id) { return known(id) && keep(id); }); }
    function known(id) { return !!doc.querySelector('#reportStudentFilter option[value="' + CSS.escape(id) + '"]'); }
    prepare = function () {
      var x = f();
      $('#reportScoreTypeFilter').value = 'comprehension'; $('#reportViewMode').value = 'byStudent';
      $('#reportDateFrom').value = x.from; $('#reportDateTo').value = x.to;
    };
    listeners.push(function () { if ($('#reportViewMode')) { prepare(); root.renderReportResults(); } });
    if ($('#reportViewMode')) api.changed();
  }

  /* ---------- Quiz Center: its "All students, every quiz" table ---------- */
  function startQuiz() {
    var baseBoys = root.resultsStudentRows, baseQuizzes = root.allStudentsQuizRows, baseResults = root.renderResults;
    function quizzes(students) { return baseQuizzes(students).filter(function (r) { return inRange(r.date) && hasItem(r.title); }); }
    function open(q) { return !!q && !q.counted && !q.partial; }
    root.resultsStudentRows = function () {
      var boys = baseBoys().filter(function (s) { return keep(s.id, s.name); });
      if (!f().problems) return boys;
      var rows = quizzes(boys);
      return boys.filter(function (s) { return rows.some(function (r) { return open(r.cells[s.id]); }); });
    };
    root.allStudentsQuizRows = quizzes;
    var table = function () {
      var cls = $('#resultsClassFilter'), id = f().classId, pick = $('#resultsStudentFilter');
      if (cls && [].some.call(cls.options, function (o) { return o.value === id; })) cls.value = id;
      if (pick && ![].some.call(pick.options, function (o) { return o.value === '__all_table__'; })) baseResults();
      if (pick) pick.value = '__all_table__';
      baseResults();
      var t = $('#resultsTable');
      if (t && !t.querySelector('thead')) { t.innerHTML = '<tr><td class="b3-report-empty"></td></tr>'; t.querySelector('td').textContent = root.B3ReportQuizLoaded && !root.B3ReportQuizLoaded() ? 'Loading…' : emptyText(); }
    };
    var first = true;
    // One boy's marks or one quiz, opened by the teacher, stay as they are; the all-boys table follows the filters.
    root.renderResults = function () { var p = $('#resultsStudentFilter'); if (first || (p && p.value === '__all_table__')) { first = false; table(); } else baseResults(); };
    listeners.push(function () { if (!first) table(); });
  }

  /* ---------- "Back to all boys": when the teacher opened one boy inside the tool ---------- */
  var HOME = { posuk: '#whoDidIt', chidon: '#reportViewMode', homework: '#screenAssignments:not([hidden])', mishnayos: 'tr.roster-row', quiz: '#resultsTable.all-students' };
  function watchHome() {
    if (!HOME[tool]) return;
    setInterval(function () {
      if ($(HOME[tool])) { seen = true; host.away(false); } else if (seen && !$('.loading')) host.away(true);
    }, 600);
  }
  doc.addEventListener('DOMContentLoaded', function () {
    if (ROWS[tool]) startRows(ROWS[tool]);
    if (tool === 'chidon') startChidon();
    if (tool === 'quiz') startQuiz();
    watchHome();
  });
})(window);
