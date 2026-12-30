/* Principal Dashboard: the page part. READ ONLY (it only reads the database; the only thing saved is the principal's card layout,
   in this browser, never in the database). Mounts into #principalDashboard on Principal Home (teacher-home.html).
   Own school only: it reads exactly the classes in `access.classIds` (the principal's supervised classes), one by one, the same
   way the School usage report does. View-as (owner looking as a principal) is read only and saves nothing.
   Pure logic: principal-dashboard/core.js. */
(function () {
  'use strict';
  var C = window.PrincipalDashboardCore;
  var BASE = (function () { try { var s = document.currentScript && document.currentScript.src; return s ? s.replace(/principal-dashboard\/dashboard\.js.*$/, '') : ''; } catch (e) { return ''; } })();
  var LEGACY = ['et', 'wt'];
  var obj = function (v) { return v && typeof v === 'object' ? v : {}; };
  /* "Me" in Owner Admin is the owner himself: show his real name (school-scope.js). */
  var teacherName = function (id, name) { var S = typeof window !== 'undefined' && window.B3SchoolScope; return S && S.teacherDisplayName ? S.teacherDisplayName(id, name) : String(name || id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); };
  var NOT_ENOUGH = 'Not enough data yet', NOT_KNOWN = 'Not known';
  /* A number to show. unread = part of it could not be read: what was found is "at least" (3+), and nothing found is not known, never 0. */
  function val(n, unread, covered) { return unread ? (n ? '<span title="At least ' + n + ': some classes could not be read">' + n + '+</span>' : '<span class="pd-meta">' + NOT_KNOWN + '</span>') : covered === false ? '—' : (n || 0); }
  var fmtDay = function (t) { return t ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'never'; };
  var ago = function (t, now) { if (!t) return 'never used'; var d = Math.floor(((now || Date.now()) - t) / 86400000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };

  var CSS = '' +
    '.pd{margin:0 auto 22px;max-width:1240px;padding:30px 16px 0;text-align:left;color:#1f2937}.pd *{box-sizing:border-box}' +
    '.pd-top{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start;justify-content:space-between;margin-bottom:12px}' +
    '.pd-head{flex:1 1 420px;min-width:0}.pd-kicker{font-size:13px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.05em}' +
    '.pd-sentence{margin:4px 0 0;font-size:26px;line-height:1.25;font-weight:800;color:#172033}' +
    '.pd-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center}' +
    '.pd-seg{display:flex;flex-wrap:wrap;gap:6px}' +
    '.pd button{font:inherit;cursor:pointer}' +
    '.pd-seg button,.pd-btn{border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:999px;padding:9px 16px;font-weight:700;font-size:15px}' +
    '.pd-seg button[aria-pressed=true]{background:#172033;color:#fff;border-color:#172033}' +
    '.pd-btn.dark{background:#172033;color:#fff;border-color:#172033}.pd-btn:disabled{opacity:.5;cursor:default}' +
    '.pd-filters{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:12px 14px;margin-bottom:14px}' +
    '.pd-filters label{display:block;font-size:12px;font-weight:700;color:#475569}' +
    '.pd-filters select,.pd-filters input{display:block;margin-top:3px;font:inherit;font-size:15px;padding:8px 10px;border-radius:9px;border:1px solid #cbd5e1;background:#fff;min-width:150px;max-width:230px}' +
    '.pd-crumbs{font-size:14px;color:#64748b;margin:0 0 10px;display:flex;flex-wrap:wrap;gap:8px;align-items:center}' +
    '.pd-grid{align-items:start;display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px}' +
    '.pd-card{background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:18px 20px;box-shadow:0 6px 20px rgba(15,23,42,.06);display:flex;flex-direction:column;min-width:0}' +
    '.pd-card h3{margin:0;font-size:19px;color:#172033}.pd-card .pd-sub{margin:3px 0 12px;font-size:13px;color:#64748b}' +
    '.pd-card .pd-open{margin-top:auto;padding-top:12px;align-self:flex-start;border:0;background:none;color:#2563eb;font-weight:700;font-size:15px;padding-left:0}' +
    '.pd-row{display:grid;grid-template-columns:minmax(110px,200px) 1fr auto;gap:10px;align-items:center;margin:7px 0;font-size:15px}' +
    '.pd-row .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}.pd-row .nm button,.pd-link{border:0;background:none;padding:0;color:#1e40af;font-weight:700;font-size:inherit;text-align:left;text-decoration:underline;text-decoration-color:#bfdbfe}' +
    '.pd-track{display:block;background:#e5e7eb;border-radius:1px;height:4px;overflow:hidden;pointer-events:none}.pd-fill{display:block;height:100%;border-radius:0;background:#64748b}.pd-fill.alt{background:#94a3b8}.pd-fill.good{background:#16a34a}' +
    '.pd-val{font-weight:800;font-size:15px;min-width:40px;text-align:right;white-space:nowrap}' +
    '.pd-meta{font-size:13px;color:#64748b;font-weight:400}' +
    '.pd-none{background:#f8fafc;border:1px dashed #94a3b8;border-radius:12px;padding:12px 14px;color:#475569;font-size:15px}' +
    '.pd-list{list-style:none;margin:0;padding:0}.pd-list li{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid #eef2f7;font-size:15px}.pd-list li:last-child{border:0}' +
    '.pd-cols{display:flex;align-items:flex-end;gap:8px;height:150px;margin-top:6px}.pd-col{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;min-width:0}' +
    '.pd-col b{font-size:14px;margin-bottom:3px}.pd-col span.bar{display:block;width:100%;max-width:44px;background:#2563eb;border-radius:6px 6px 0 0;min-height:3px}.pd-col.na span.bar{background:#e2e8f0}' +
    '.pd-labels{display:flex;gap:8px;margin-top:4px}.pd-labels span{flex:1;text-align:center;font-size:11px;color:#64748b;min-width:0}' +
    '.pd-sechead{font-size:15px;font-weight:700;color:#334155;margin:14px 0 4px}' +
    '.pd-table{width:100%;border-collapse:collapse;font-size:15px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden}' +
    '.pd-tablebox{overflow-x:auto;border-radius:14px}.pd-table th,.pd-table td{padding:10px 12px;text-align:left;border-bottom:1px solid #eef2f7;vertical-align:top}' +
    '.pd-table th{background:#f8fafc;font-size:12px;text-transform:uppercase;letter-spacing:.03em;color:#64748b;white-space:nowrap}.pd-table td.n,.pd-table th.n{text-align:center}' +
    '.pd-pill{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700;background:#dbeafe;color:#1e40af;white-space:nowrap}.pd-pill.r{background:#fee2e2;color:#991b1b}.pd-pill.g{background:#dcfce7;color:#166534}' +
    '.pd-panel{background:#fff;border:1px solid #cbd5e1;border-radius:16px;padding:16px 18px;margin-bottom:14px}.pd-panel h3{margin:0 0 4px;font-size:18px}' +
    '.pd-cust{list-style:none;margin:10px 0;padding:0;display:grid;gap:8px}.pd-cust li{display:flex;align-items:center;gap:12px;border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;background:#f8fafc;font-size:16px}' +
    '.pd-cust li.drag{opacity:.5}.pd-cust li.over{border-color:#2563eb;background:#eff6ff}.pd-cust .grip{cursor:grab;color:#94a3b8;font-size:20px;user-select:none}.pd-cust label{flex:1;display:flex;gap:10px;align-items:center;cursor:pointer;font-weight:700}' +
    '.pd-cust input[type=checkbox]{width:20px;height:20px}.pd-cust .mv{border:1px solid #cbd5e1;background:#fff;border-radius:8px;width:34px;height:34px;font-size:15px;color:#334155}' +
    '.pd-note{font-size:13px;color:#64748b;margin:6px 0}.pd-status{font-size:14px;color:#64748b;min-height:20px;margin:0 0 8px}' +
    '.pd-bigrow{display:flex;flex-wrap:wrap;gap:12px;margin:8px 0 14px}.pd-stat{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:12px 18px;min-width:150px}.pd-stat b{display:block;font-size:28px;color:#172033}.pd-stat span{font-size:13px;color:#64748b}' +
    '@media(max-width:700px){.pd-sentence{font-size:21px}.pd-grid{grid-template-columns:1fr}.pd-row{grid-template-columns:minmax(70px,110px) 1fr auto}}';

  CSS += '' +
    'body.pd-mode{padding:0 !important;overflow-x:hidden}' +
    'body.pd-mode > h1#homeTitle{margin:0 calc(50% - 50vw) 0 !important;padding:7px 130px 7px 22px !important;font-size:22px !important;text-align:left;text-shadow:none !important;letter-spacing:0;line-height:1.25}' +
    'body.pd-mode > .subtitle,body.pd-mode .teacher-bar{display:none !important}' +
    'body.pd-mode #app{max-width:none;margin:0}' +
    '.pd{max-width:none;margin:0 auto;padding:8px 14px 0}.pd-kicker{display:none}.pd-sentence{font-size:20px;margin:0;line-height:1.3}' +
    '.pd-bar1{margin:0 0 6px}.pd-bar2{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px}.pd-bar2 .sp{flex:1 1 20px}' +
    '.pd-links{display:contents}.pd-links .ph-tiles{display:flex;flex-wrap:wrap;gap:8px;margin:0;max-width:none}' +
    '.pd-links .ph-tile{flex-direction:row;align-items:center;gap:5px;padding:6px 11px;border-width:2px;border-radius:999px;box-shadow:none;background:#fff}' +
    '.pd-links .ph-tile b{font:700 13px Arial,sans-serif;white-space:nowrap;color:#1e293b}.pd-links .ph-tile small{display:none}.pd-links .ph-tile span.ph-icon{font-size:16px}' +
    '.pd-links a#phClassTools{border:2px solid #cbd5e1;border-radius:999px;padding:6px 11px;font-weight:700;font-size:13px;color:#334155;background:#fff;text-decoration:none;white-space:nowrap}' +
    '.pd-seg button,.pd-btn{padding:7px 14px;font-size:14px}' +
    '.pd-filters{padding:6px 10px;gap:8px;margin-bottom:8px;align-items:center}.pd-filters label{display:flex;align-items:center;gap:6px;font-size:13px}' +
    '.pd-filters select,.pd-filters input{margin:0;padding:5px 8px;font-size:14px;min-width:110px;max-width:200px}.pd-filters .pd-btn{padding:6px 14px}' +
    '.pd-status{min-height:0;margin:0 0 4px;font-size:13px}.pd-status:empty{display:none}' +
    '.pd-grid{grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;align-items:stretch}' +
    '.pd-card{padding:12px 14px;overflow:hidden}.pd-card .pd-sub{margin:2px 0 8px}.pd-cbody{flex:1;min-height:0;overflow-y:auto;padding-right:4px}.pd-card .pd-open{padding-top:6px;margin-top:0}' +
    '.pd-fit{height:420px}.pd-view{overflow:auto;border:1px solid #e2e8f0;border-radius:14px;background:#fff;padding:10px 12px}' +
    '.pd-view .pd-tablebox{overflow:visible}.pd-view .pd-table{border:0}.pd-view .pd-table th{position:sticky;top:-10px;z-index:1}' +
    '.pd-group{border:1px solid #e2e8f0;border-radius:10px;margin:0 0 8px;background:#fff}.pd-group>summary{padding:8px 12px;font-weight:800;color:#172033;background:#f1f5f9;border-radius:10px;cursor:pointer;margin:0}.pd-group[open]>summary{border-radius:10px 10px 0 0}' +
    '.pd-crumbs{margin:0 0 8px}.pd-crumbs .sp{flex:1}.pd-crumbs input{font:inherit;font-size:14px;padding:6px 10px;border:1px solid #cbd5e1;border-radius:9px;min-width:210px}' +
    '.pd-side{position:fixed;top:0;right:0;bottom:0;width:min(400px,92vw);background:#fff;z-index:100600;box-shadow:-12px 0 32px rgba(15,23,42,.28);padding:14px 16px;overflow:auto;border-left:1px solid #cbd5e1}' +
    '.pd-side h3{margin:0 0 4px;font-size:18px}.pd-cust li{padding:7px 10px;font-size:15px}.pd-side .pd-list li{padding:6px 0}' +
    '.pd-trend{display:flex;align-items:flex-end;gap:6px;height:100%;min-height:120px}.pd-tcol{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;min-width:0}' +
    '.pd-tcol b{font-size:13px}.pd-tcol .bar{display:block;width:100%;max-width:34px;background:#2563eb;border-radius:5px 5px 0 0;min-height:3px}.pd-tcol.na .bar{background:#e2e8f0}.pd-tcol small{font-size:10px;color:#64748b;margin-top:3px}.pd-tcol .t{white-space:nowrap;font-size:10px;font-weight:700;color:#166534;background:#dcfce7;border-radius:999px;padding:0 6px;margin-top:2px}' +
    '@media(max-width:700px){body.pd-mode > h1#homeTitle{padding-right:110px !important}}';

  function mount(o) {
    var el = o.el, db = o.db, WS = o.WS, user = o.user || {}, access = o.access || {}, readOnly = !!o.readOnly;
    if (!el || !C || !db) return null;
    if (!document.getElementById('pdStyle')) { var st = document.createElement('style'); st.id = 'pdStyle'; st.textContent = CSS; document.head.appendChild(st); }
    if (el.__pd) { el.__pd.destroy(); }
    var WSP = 'b3Games/workspaces/' + WS, KEY = 'b3PrincipalDash:v1:' + (user.uid || 'unknown');
    var destroyed = false;
    var state = { period: 'week', f: { view: o.cls ? 'class' : 'home', teacher: '', cls: o.cls || '', tool: '', boy: '', q: '', sort: 'most' }, stack: [], customizing: false };
    var layout = C.normalizeLayout(readOnly ? null : readSaved());
    var data = null, loadingMsg = '', loadError = '', boys = { loaded: {}, list: [], rows: [], loading: false, error: '' };

    function readSaved() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } }
    function save() { if (readOnly) return; try { localStorage.setItem(KEY, JSON.stringify(C.layoutToSave(layout))); } catch (e) { /* storage blocked: the layout lasts for this visit */ } }
    var get = function (p) { return db.ref(p).once('value').then(function (s) { return s.val(); }, function () { return undefined; }); };

    /* Whose sign-in is whose: ids saved on the principal's OWN invitation (staffSignIns, principal-scope.js), the same place the School usage
       report reads. No other staff record is read. In view-as it is the viewed principal's invitation. */
    function staffSignIns() {
      var S = window.B3SchoolScope, sup = obj(access.supervisedTeachers), viewId = '';
      try { viewId = readOnly && o.preview ? new URLSearchParams(String(o.preview).replace(/^\?/, '')).get('previewTeacher') || '' : ''; } catch (e) { viewId = ''; }
      /* A preview id is an invitation, or a sign-in id when no invitation is claimed: then his invitation is found by his email, as when he signs in himself. */
      var ownId = readOnly ? (viewId ? get(WSP + '/teachers/' + viewId).then(function (r) { return obj(r).inviteId || (obj(r).email && S && S.inviteKey ? S.inviteKey(r.email) : viewId); }) : Promise.resolve('')) : get(WSP + '/teachers/' + user.uid).then(function (r) { return obj(r).inviteId || (S && S.inviteKey ? S.inviteKey(user.email) : ''); });
      return ownId.then(function (inviteId) {
        if (!inviteId) return { ids: {}, unread: true, nameOf: function () { return ''; } };
        return get(WSP + '/teacherInvites/' + inviteId + '/staffSignIns').then(function (v) {
          var ownerId = S && S.OWNER_EMAIL ? S.inviteKey(S.OWNER_EMAIL) : '';
          return { ids: obj(v), unread: !Object.keys(obj(v)).length, nameOf: function (id) { return sup[id] ? teacherName(id, sup[id].name) : id === ownerId ? S.OWNER_NAME : id === inviteId ? (readOnly ? 'The principal' : String(user.displayName || user.email || 'The principal')) : ''; } };
        });
      });
    }

    /* ---------- Load: only what the cards need (usage log, quizzes, class lists). Boys' own data loads only when asked. ---------- */
    function loadLight() {
      var cids = (access.classIds || []).filter(function (id) { return id && id !== '*'; });
      var teachers = Object.keys(obj(access.supervisedTeachers)).map(function (id) {
        var t = access.supervisedTeachers[id]; return { id: id, uid: '', name: teacherName(id, t.name), classIds: Object.keys(obj(t.classIds)).filter(function (c) { return t.classIds[c] === true && cids.indexOf(c) !== -1; }) };
      });
      var out = { classes: [], teachers: teachers, people: [], events: [], quizzes: [], completions: [], logSince: 0, notes: [] };
      var queue = cids.slice(), done = 0;
      function one(id) {
        var legacy = LEGACY.indexOf(id) !== -1, qroot = legacy ? 'b3Quiz' : 'b3Quiz/classes/' + id;
        return Promise.all([get(WSP + '/classes/' + id), get('b3UsageLog/' + WS + '/' + id), get(qroot + '/launches'), get(qroot + '/completions')]).then(function (r) {
          /* undefined = the read failed; null = read, and there is nothing. The class stays in the list either way, with what is not known marked. */
          var src = { roster: r[0] !== undefined, log: r[1] !== undefined, quizzes: r[2] !== undefined, completions: r[3] !== undefined };
          var rec = src.roster ? r[0] : {}; if (!rec || rec.active === false) return;
          var members = obj(rec.members), ids = Object.keys(members).filter(function (m) { return /^[A-Za-z0-9_-]{1,100}$/.test(m) && (!members[m] || members[m].active !== false); });
          var set = {}; ids.forEach(function (m) { set[m] = 1; });
          out.classes.push({ id: id, src: src, name: String(rec.name || id.toUpperCase()), grade: rec.grade, teacherIds: Object.keys(obj(rec.teacherIds)).filter(function (u) { return rec.teacherIds[u] === true; }), studentIds: ids, members: members, teacherNames: teachers.filter(function (t) { return t.classIds.indexOf(id) !== -1; }).map(function (t) { return t.name; }) });
          Object.keys(obj(r[1])).forEach(function (k) {
            var e = obj(r[1][k]), at = Number(e.at); if (!(at > 0)) return;
            var tool = e.tool === 'class-pointer' ? 'pointer' : e.tool === 'class-activities' ? 'activities' : e.tool === 'game' ? 'games' : ''; if (!tool) return;
            var student = tool === 'games' || (tool === 'activities' && !!set[e.by]);
            if (tool === 'games' && !set[e.by]) return;
            if (!out.logSince || at < out.logSince) out.logSince = at;
            out.events.push({ classId: id, tool: tool, when: at, by: e.by, game: e.game, session: e.s || '', studentEvent: student });
          });
          Object.keys(obj(r[2])).forEach(function (k) {
            var l = obj(r[2][k]); if (!l || typeof l !== 'object') return;
            var when = Number(l.startedAt) || Number(l.createdAt) || 0; if (!when) return;
            if (legacy && l.classId !== id) return; /* ET and WT share one old quiz space: count a quiz only for the class it names */
            var nm = Object.keys(obj(l.nigriMarks)).length;
            out.quizzes.push({ id: id + ':' + k, classId: id, when: when, nigriCount: nm, nigriSent: nm > 0 || !!l.nigriMarksEntry });
          });
          Object.keys(obj(r[3])).forEach(function (lid) { Object.keys(obj(r[3][lid])).forEach(function (sid) { var c = obj(r[3][lid][sid]), w = Number(c.completedAt) || 0; if (w) out.completions.push({ classId: id, sid: sid, when: w }); }); });
        });
      }
      /* A class that broke half way: nothing of it is counted, and all of it is not known. */
      function unreadClass(id) {
        ['events', 'quizzes', 'completions'].forEach(function (k) { out[k] = out[k].filter(function (x) { return x.classId !== id; }); });
        out.classes = out.classes.filter(function (c) { return c.id !== id; });
        out.classes.push({ id: id, src: { roster: false, log: false, quizzes: false, completions: false }, name: id.toUpperCase(), teacherIds: [], studentIds: [], members: {}, teacherNames: teachers.filter(function (t) { return t.classIds.indexOf(id) !== -1; }).map(function (t) { return t.name; }) });
      }
      return Promise.all([loadScript(USAGE_CORE), staffSignIns()]).then(function (x) {
        if (!window.SchoolUsageCore) throw new Error('part of the page did not load. Please refresh.');
        out.people = window.SchoolUsageCore.staffFromSignIns(x[1].ids, x[1].nameOf);
        teachers.forEach(function (t) { t.uid = typeof x[1].ids[t.id] === 'string' ? x[1].ids[t.id] : ''; });
        if (x[1].unread) out.notes.push('The teachers\' sign-ins are not linked to this page yet, so it cannot say who used each tool.');
        var byUid = {}; out.people.forEach(function (p) { (byUid[p.uid] = byUid[p.uid] || []).push(p.name); });
        Object.keys(byUid).forEach(function (u) { if (byUid[u].length > 1) out.notes.push('One sign-in is linked to ' + byUid[u].join(' and ') + ', so what it did is not counted for either.'); });
      }).then(function () { return Promise.all([0, 1, 2].map(function () {
        return (function next() { if (!queue.length) return Promise.resolve(); var id = queue.shift(); return one(id).catch(function () { unreadClass(id); }).then(function () { done++; loadingMsg = 'Loaded ' + done + ' of ' + cids.length + ' classes…'; paintStatus(); return next(); }); })();
      })); }).then(function () {
        out.classes.sort(function (a, b) { return a.name.localeCompare(b.name); });
        return out;
      });
    }

    /* ---------- Boys (loaded when a drill-down needs them) ---------- */
    var SCRIPTS = ['weekly-quiz/question-types.js', 'student-report/quiz-history.js', 'shorashim/booklet-3rd-grade.js', 'shorashim/chumash-vocab.js', 'activity-history/core.js'], USAGE_CORE = 'school-usage-report/core.js?v=20261227-opened2';
    var scriptsP = null, scriptP = {};
    function loadScript(src) { return scriptP[src] || (scriptP[src] = new Promise(function (res) { var s = document.createElement('script'); s.src = BASE + src + (src.indexOf('?') < 0 ? '?v=pd1' : ''); s.onload = res; s.onerror = function () { delete scriptP[src]; res(); }; document.head.appendChild(s); })); }
    function loadScripts() {
      if (scriptsP) return scriptsP;
      scriptsP = SCRIPTS.concat(USAGE_CORE).reduce(function (p, src) { return p.then(function () { return loadScript(src); }); }, Promise.resolve());
      return scriptsP;
    }
    function ensureBoys(cids) {
      var need = cids.filter(function (c) { return !boys.loaded[c]; });
      if (!need.length) return Promise.resolve();
      boys.loading = true; boys.error = ''; draw();
      return loadScripts().then(function () {
        var H = window.ActivityHistoryCore, U = window.SchoolUsageCore;
        if (!H || !U) throw new Error('The student data tools did not load.');
        var queue = need.slice();
        function classJob(cid) {
          var cl = data.classes.filter(function (x) { return x.id === cid; })[0]; if (!cl) return Promise.resolve();
          var legacy = LEGACY.indexOf(cid) !== -1, shRoot = legacy ? 'posukPractice/shorashimLearning/students/' : 'posukPractice/shorashimLearning/classes/' + cid + '/students/';
          var qroot = legacy ? 'b3Quiz' : 'b3Quiz/classes/' + cid;
          return Promise.all([get(shRoot.replace(/students\/$/, 'catalog')), get(qroot + '/launches'), get(qroot + '/responses'), get(qroot + '/completions')]).then(function (c) {
            var lookup = H.shorashimLookup(c[0], [window.FTT_BOOKLET_SHORASHIM, window.FTT_CHUMASH_VOCAB]), root = { launches: c[1], responses: c[2], completions: c[3] };
            return Promise.all(cl.studentIds.map(function (sid) {
              var m = obj(cl.members[sid]);
              return Promise.all([m.name ? null : get('b3Games/students/' + sid + '/profile'), get('posukPractice/attempts/' + sid), get('posukPractice/chazara/events/' + sid), get(shRoot + sid), get('rashiLetters/progress/' + sid)]).then(function (r) {
                var name = String(m.name || (r[0] && r[0].name) || sid), who = { sid: sid, name: name, classId: cid, className: cl.name }, rows = [];
                boys.list.push({ id: sid, name: name, classId: cid, className: cl.name });
                try { rows.push.apply(rows, H.posukRows(who, r[1]).concat(H.chazaraRows(who, r[2]), H.shorashimRows(who, r[3], lookup), H.rashiProgressRows(who, r[4]))); } catch (e) { /* one boy's odd record never stops the rest */ }
                try { if (window.B3QuizHistory) rows.push.apply(rows, H.quizRows(who, window.B3QuizHistory.buildHistory({ root: root, studentId: sid, classId: cid, joinedAt: 0, since: 0 }))); } catch (e) { /* skip */ }
                data.events.forEach(function (ev) { if (ev.classId === cid && ev.tool === 'games' && ev.by === sid) rows.push({ id: 'g:' + cid + ':' + sid + ':' + ev.when, sid: sid, student: name, classId: cid, className: cl.name, tool: 'games', when: ev.when, what: 'Game opened' + (ev.game ? ': ' + ev.game : ''), result: '', status: '' }); });
                boys.rows.push.apply(boys.rows, rows);
              });
            })).then(function () { boys.loaded[cid] = true; });
          });
        }
        return Promise.all([0, 1, 2].map(function () { return (function next() { if (!queue.length) return Promise.resolve(); return classJob(queue.shift()).then(next); })(); }));
      }).then(function () { boys.rows = window.SchoolUsageCore.prepare(window.ActivityHistoryCore.dedupe(boys.rows)); }, function (e) { boys.error = 'Could not load the boys: ' + (e && e.message || e); })
        .then(function () { boys.loading = false; draw(); });
    }
    function boysFor(cids) { return C.boySummary(boys.list.filter(function (b) { return cids.indexOf(b.classId) !== -1; }), boys.rows.filter(function (r) { return cids.indexOf(r.classId) !== -1; }), result().range); }

    /* ---------- State, navigation ---------- */
    var cached = null;
    function result() { if (!cached || cached.key !== state.period + ':' + (data && data.events.length)) cached = { key: state.period + ':' + (data && data.events.length), r: C.build(data, C.periodRange(state.period, Date.now()), Date.now()) }; return cached.r; }
    function go(patch, replace) {
      if (!replace) state.stack.push(JSON.parse(JSON.stringify(state.f)));
      state.f = Object.assign({ view: 'home', teacher: '', cls: '', tool: '', boy: '', q: '', sort: 'most' }, patch);
      state.customizing = false; state.teachersPanel = false; state.search = ''; draw(); focusTop();
    }
    function back() { if (state.stack.length) { state.f = state.stack.pop(); } else { state.f = { view: 'home', teacher: '', cls: '', tool: '', boy: '', q: '', sort: 'most' }; } draw(); focusTop(); }
    function focusTop() { try { el.scrollIntoView({ block: 'start' }); } catch (e) { /* ignore */ } }
    function viewFromFilters(f) {
      var v = C.resolveView(f); if (v === 'home' && f.q) return 'boySearch'; return v;
    }

    /* ---------- Small drawing helpers ---------- */
    var bar = function (pct, cls) { return '<span class="pd-track" aria-hidden="true"><span class="pd-fill ' + (cls || '') + '" style="width:' + Math.max(0, Math.min(100, Math.round(pct))) + '%"></span></span>'; };
    function nameBtn(act, id, label) { return '<button type="button" class="pd-link" data-act="' + act + '" data-id="' + esc(id) + '">' + esc(label) + '</button>'; }
    function noData(extra) { return '<div class="pd-none"><b>' + NOT_ENOUGH + '.</b>' + (extra ? ' ' + esc(extra) : '') + '</div>'; }
    function unreadNames(r, k) { var n = r.unread[k].map(function (c) { return c.name; }); return n.slice(0, 2).join(', ') + (n.length > 2 ? ' and ' + (n.length - 2) + ' more' : ''); }
    /* What could not be read, for which classes. */
    function readNote(r) {
      var part = [['log', 'Class Pointer, Class Activities and games'], ['quizzes', 'quizzes'], ['completions', 'finished quizzes'], ['roster', 'class list']].filter(function (k) { return r.unread[k[0]].length; }).map(function (k) { return k[1] + ' (' + unreadNames(r, k[0]) + ')'; });
      return part.length ? 'Could not be read: ' + part.join('; ') + '. This is “' + NOT_KNOWN + '”, not zero; 3+ means at least 3. Refresh to try again.' : '';
    }
    function rosterNote(r, cids) { var n = r.classes.filter(function (c) { return !c.known.roster && cids.indexOf(c.id) !== -1; }).map(function (c) { return c.name; }); return n.length ? '<div class="pd-none">The boys of ' + esc(n.join(', ')) + ' are not listed: the class list could not be read.</div>' : ''; }
    function logNote(r) { return !r.logSince && r.unread.log.length ? 'The usage log could not be read (' + unreadNames(r, 'log') + ').' : r.logSince ? 'Class Pointer, Class Activities and games are counted from ' + fmtDay(r.logSince) + ' (when the usage log started).' : 'The usage log has no records yet.'; }

    var NOT_REC = 'Teacher not recorded';
    /* Someone who taught here but is not on this principal's teacher list has no page of his own, so his name is not a link. */
    function whoBtn(t) { return t.outside ? esc(t.name) : nameBtn('teacher', t.id, t.name); }
    function unknownNote(r) {
      var u = r.unknown, part = [[u.pointer, 'Class Pointer open', 'Class Pointer opens'], [u.activities, 'Class Activities open', 'Class Activities opens'], [u.quiz, 'quiz', 'quizzes']].filter(function (x) { return x[0]; }).map(function (x) { return x[0] + ' ' + x[x[0] === 1 ? 1 : 2]; });
      return part.length ? 'No teacher recorded for ' + part.join(', ') + ': counted for the class only.' : '';
    }

    /* ---------- Cards ---------- */
    function cardShell(id, title, sub, body, openLabel) { return '<section class="pd-card pd-fit" data-card="' + id + '"><h3>' + esc(title) + '</h3><p class="pd-sub">' + sub + '</p><div class="pd-cbody">' + body + '</div>' + (openLabel ? '<button type="button" class="pd-open" data-act="card-open" data-id="' + id + '">' + esc(openLabel) + ' →</button>' : '') + '</section>'; }
    function cardBody(id, r) {
      var T = r.teachers, none = !T.length;
      if (id === 'activity') {
        if (none) return cardShell(id, 'Teacher activity', '', noData('No teachers are set up for your school yet.'));
        var rows = T.slice().sort(function (a, b) { return b.total - a.total || a.name.localeCompare(b.name); }), mx = Math.max(1, rows[0].total);
        var show = rows.map(function (t) { return '<div class="pd-row"><span class="nm" title="' + esc(t.name) + '">' + nameBtn('teacher', t.id, t.name) + '</span>' + bar(t.total / mx * 100, t.total ? '' : 'alt') + '<span class="pd-val">' + (t.active === null ? '—' : val(t.total, t.partial)) + '</span></div><div class="pd-meta" style="margin:-4px 0 4px 0">' + (t.total ? t.toolCount + ' tool' + (t.toolCount === 1 ? '' : 's') + ' · Class Pointer ' + (t.lessons === null ? 'not known' : 'opened ' + val(t.lessons, t.partial) + (t.lessons === 1 && !t.partial ? ' time' : ' times')) + ' · ' + (!t.joinKnown ? 'class part not known' : t.joinPct === null ? NOT_ENOUGH.toLowerCase() : t.joinPct + '% of his class took part') : t.active === null ? NOT_KNOWN + ': ' + esc(t.unreadNames.join(', ')) + ' could not be read' : (r.covered ? (t.unknownInClasses ? 'None in his name; ' + t.unknownInClasses + ' in his classes with no teacher recorded' : 'No recorded activity ' + esc(r.range.name)) : NOT_ENOUGH.toLowerCase())) + '</div>'; }).join('');
        return cardShell(id, 'Teacher activity', 'Teacher actions ' + esc(r.range.name) + ' (' + esc(r.range.text) + ')', show + (false ? '<div class="pd-note">+ ' + (rows.length - 8) + ' more</div>' : ''), 'See every teacher');
      }
      if (id === 'notStarted') {
        var ns = r.notStarted; if (none) return cardShell(id, 'No named activity', '', noData());
        var nk = r.notKnown.map(function (t) { return '<li><span>' + nameBtn('teacher', t.id, t.name) + '</span><span class="pd-meta">not known: ' + esc(t.unreadNames.join(', ')) + ' could not be read</span></li>'; }).join('');
        var body = !r.logSince && !nk ? noData(logNote(r)) : ns.length || nk ? '<ul class="pd-list">' + (r.logSince ? ns : []).map(function (t) { return '<li><span>' + nameBtn('teacher', t.id, t.name) + '</span><span class="pd-meta">' + (t.unknownInClasses ? 'not sure: ' + t.unknownInClasses + ' with no teacher recorded' : t.last ? 'last recorded ' + ago(t.last) : 'none recorded since ' + fmtDay(r.logSince)) + '</span></li>'; }).join('') + nk + '</ul>' + (false ? '<div class="pd-note">+ ' + (ns.length - 8) + ' more</div>' : '') : '<div class="pd-none" style="background:#f0fdf4;border-color:#86efac">Every teacher used it ' + esc(r.range.name) + '. 🎉</div>';
        return cardShell(id, 'No named activity', 'Nothing recorded in their name ' + esc(r.range.name) + '; may need follow-up', body, ns.length || nk ? 'See them all' : '');
      }
      if (id === 'participation') {
        if (!r.classes.length) return cardShell(id, 'Class participation', '', noData());
        var cl = r.classes.slice().sort(function (a, b) { return (b.pct || 0) - (a.pct || 0) || a.name.localeCompare(b.name); });
        return cardShell(id, 'Class participation', 'Boys who joined in ' + esc(r.range.name) + ': games, Class Activities or a finished quiz', cl.map(function (c) { return '<div class="pd-row"><span class="nm" title="' + esc(c.name) + '">' + nameBtn('class', c.id, c.name) + '</span>' + (!c.known.joined ? '<span class="pd-meta">not known</span>' : c.pct === null ? '<span class="pd-meta">no boys</span>' : bar(c.pct, 'good')) + '<span class="pd-val">' + (c.pct === null ? '—' : c.pct + '%') + '</span></div>'; }).join('') + (false ? '<div class="pd-note">+ ' + (cl.length - 10) + ' more</div>' : ''), 'See every class');
      }
      if (id === 'trend') {
        var w = r.weeks, known = w.filter(function (x) { return x.lessons !== null; });
        if (!known.length) return cardShell(id, 'Weekly trend', '', noData(logNote(r)));
        var mxL = Math.max(1, Math.max.apply(null, known.map(function (x) { return x.lessons; })));
        var chart = '<div class="pd-trend" style="height:calc(100% - 4px)">' + w.map(function (x) { return '<div class="pd-tcol' + (x.lessons === null ? ' na' : '') + '" title="' + esc(fmtDay(x.from) + ': ' + (x.lessons === null ? (x.unread ? NOT_KNOWN : NOT_ENOUGH) : (x.unread ? 'at least ' : '') + x.lessons + ' opens and quizzes, ' + (x.active === null ? (x.activeUnread ? 'teachers not known' : 'teacher not recorded') : (x.activeUnread ? 'at least ' : '') + x.active + ' teachers'))) + '"><b>' + (x.lessons === null ? (x.unread && x.known ? '?' : '·') : x.lessons + (x.unread ? '+' : '')) + '</b><span class="bar" style="height:' + (x.lessons === null ? 3 : Math.max(3, Math.round(x.lessons / mxL * 72))) + '%"></span><small>' + esc(fmtDay(x.from)) + '</small>' + (x.active === null ? '' : '<span class="t">' + x.active + (x.activeUnread ? '+' : '') + ' 👤</span>') + '</div>'; }).join('') + '</div>';
        return cardShell(id, 'Weekly trend', 'Last 8 weeks. Bars = Class Pointer opens and quizzes; green = active teachers', '<div style="height:calc(100% - 44px);min-height:150px">' + chart + '</div><div class="pd-note">' + esc(logNote(r)) + ' Grey weeks: ' + NOT_ENOUGH.toLowerCase() + '.' + (r.unread.log.length || r.unread.quizzes.length ? ' + = at least, some classes could not be read.' : '') + '</div>', 'See the numbers');
      }
      if (id === 'tools') {
        var tl = r.tools, mxT = Math.max(1, Math.max.apply(null, tl.map(function (t) { return Math.max(t.count || 0, t.prev || 0); })));
        return cardShell(id, 'Most-used tools', esc(r.range.name.charAt(0).toUpperCase() + r.range.name.slice(1)) + ' compared with ' + esc(r.range.prevName), tl.map(function (t) {
          return '<div class="pd-row"><span class="nm">' + nameBtn('tool', t.id, t.label) + '</span><span>' + (t.count === null ? '<span class="pd-meta">' + (t.partial ? NOT_KNOWN : NOT_ENOUGH) + '</span>' : bar(t.count / mxT * 100) + '<span style="display:block;height:4px"></span>' + (t.prev === null ? '' : bar(t.prev / mxT * 100, 'alt'))) + '</span><span class="pd-val">' + (t.count === null ? '—' : val(t.count, t.partial)) + '<span class="pd-meta"> / ' + (t.prev === null ? '—' : val(t.prev, t.partial)) + '</span></span></div>';
        }).join('') + '<div class="pd-note">Blue = ' + esc(r.range.name) + ', grey = ' + esc(r.range.prevName) + '. ' + esc(logNote(r)) + '</div>', 'See all tools');
      }
      if (id === 'pointer') {
        var p = r.pointer; if (!r.covered) return cardShell(id, 'Class Pointer opened', '', noData(logNote(r)));
        var mxP = Math.max(1, p[0] ? p[0].lessons || 0 : 1);
        return cardShell(id, 'Class Pointer opened', 'Times opened ' + esc(r.range.name) + ', per teacher', (p.length ? p.map(function (t) { return '<div class="pd-row"><span class="nm">' + whoBtn(t) + '</span>' + bar((t.lessons || 0) / mxP * 100) + '<span class="pd-val">' + (t.lessons === null ? '—' : val(t.lessons, t.partial)) + '</span>' + '</div>'; }).join('') + (false ? '<div class="pd-note">+ ' + (p.length - 10) + ' more</div>' : '') : noData()) + (r.unknown.pointer ? '<div class="pd-note">+ ' + r.unknown.pointer + ' with no teacher recorded</div>' : '') + '<div class="pd-note">Whether boys joined is in the School usage report, Class Pointer.</div>', 'See who used it');
      }
      if (id === 'quiz') {
        var q = r.quiz, tot = q.reduce(function (a, x) { return a + x.given; }, 0), sent = q.reduce(function (a, x) { return a + x.sent; }, 0), mxQ = Math.max(1, q[0] ? q[0].given || 0 : 1), qGap = r.unread.quizzes.length;
        return cardShell(id, 'Quiz Center and Nigri', 'Quizzes given ' + esc(r.range.name) + ', per class, and whether marks went to Nigri', '<div class="pd-meta" style="margin-bottom:6px"><b style="color:#172033;font-size:16px">' + (qGap && !tot ? NOT_KNOWN : sent + (qGap ? '+' : '') + ' of ' + tot + (qGap ? '+' : '')) + '</b> quizzes had marks sent to Nigri</div>' + (q.length ? q.map(function (t) { return '<div class="pd-row"><span class="nm" title="' + esc(t.name + ': ' + t.teacherNames.join(', ')) + '">' + nameBtn('class', t.id, t.name) + '</span>' + bar((t.given || 0) / mxQ * 100) + '<span class="pd-val">' + (t.known ? t.given + '<span class="pd-meta"> · ' + t.sent + ' sent</span>' : '<span class="pd-meta">not known</span>') + '</span></div>'; }).join('') + (false ? '<div class="pd-note">+ ' + (q.length - 10) + ' more</div>' : '') : noData()), 'See the classes');
      }
      if (id === 'newTools') {
        if (!r.newKnown) return cardShell(id, 'New this period', '', noData('The usage log started on ' + fmtDay(r.logSince) + ', so first-time use cannot be told for this period.'));
        return cardShell(id, 'New this period', 'Teachers who used a tool for the first time ' + esc(r.range.name), r.newTools.length ? '<ul class="pd-list">' + r.newTools.map(function (n) { return '<li><span>' + nameBtn('teacher', n.teacherId, n.name) + '</span><span class="pd-meta">' + esc(n.label) + ' · ' + fmtDay(n.when) + '</span></li>'; }).join('') + '</ul>' : '<div class="pd-none">No first-time use ' + esc(r.range.name) + (r.unread.log.length ? ' in the classes that could be read' : '') + '.</div>', r.newTools.length ? 'See all' : '');
      }
      return '';
    }

    /* ---------- Drill-down views ---------- */
    function tbl(head, rows, empty) { return '<div class="pd-tablebox"><table class="pd-table"><thead><tr>' + head.map(function (h) { return '<th' + (h.n ? ' class="n"' : '') + '>' + esc(h.t) + '</th>'; }).join('') + '</tr></thead><tbody>' + (rows.length ? rows.join('') : '<tr><td colspan="' + head.length + '">' + esc(empty || 'Nothing to show.') + '</td></tr>') + '</tbody></table></div>'; }
    function scopeClasses() {
      var f = state.f; if (f.cls) return [f.cls];
      if (f.teacher) { var t = data.teachers.filter(function (x) { return x.id === f.teacher; })[0]; return t ? t.classIds : []; }
      return data.classes.map(function (c) { return c.id; });
    }
    function viewTeachersAll(r) {
      var f = state.f, list = r.teachers.slice();
      if (f.sort === 'inactive') list = list.filter(function (t) { return !t.active; }); /* also those not known, each marked */
      list.sort(function (a, b) { return f.sort === 'least' || f.sort === 'inactive' ? a.total - b.total || a.name.localeCompare(b.name) : b.total - a.total || a.name.localeCompare(b.name); });
      return '<h3 class="pd-sechead" style="font-size:20px">Every teacher · ' + esc(r.range.name) + '</h3><div class="pd-controls" style="margin-bottom:10px"><div class="pd-seg">' + [['most', 'Most active'], ['least', 'Least active'], ['inactive', 'No named activity']].map(function (s) { return '<button type="button" data-act="sort" data-id="' + s[0] + '" aria-pressed="' + (f.sort === s[0]) + '">' + s[1] + '</button>'; }).join('') + '</div></div>' +
        tbl([{ t: 'Teacher' }, { t: 'Tools used' }, { t: 'Class Pointer', n: 1 }, { t: 'Class Activities', n: 1 }, { t: 'Quizzes in his classes', n: 1 }, { t: 'Class took part', n: 1 }, { t: 'Last used' }], list.map(function (t) {
          return '<tr><td><b>' + nameBtn('teacher', t.id, t.name) + '</b><div class="pd-meta">' + esc(t.classNames.join(', ')) + '</div></td><td>' + (t.active === null ? '<span class="pd-pill">' + NOT_KNOWN + '</span><div class="pd-meta">' + esc(t.unreadNames.join(', ')) + ' could not be read</div>' : t.toolCount ? t.toolCount + (t.partial ? '+' : '') + ' of 2' : '<span class="pd-pill r">' + (t.unknownInClasses ? 'None in his name' : 'None recorded') + '</span>' + (t.unknownInClasses ? '<div class="pd-meta">' + t.unknownInClasses + ' in his classes with no teacher recorded</div>' : '')) + '</td><td class="n">' + val(t.tools.pointer, t.partial, r.covered) + '</td><td class="n">' + val(t.tools.activities, t.partial, r.covered) + '</td><td class="n">' + val(t.classQuizzes, t.classIds.some(function (c) { return r.unread.quizzes.some(function (u) { return u.id === c; }); })) + '</td><td class="n">' + (!t.joinKnown ? val(0, true) : t.joinPct === null ? '—' : t.joinPct + '%') + '</td><td>' + esc(t.last ? ago(t.last) : t.partial ? NOT_KNOWN : 'none recorded since ' + fmtDay(r.logSince)) + '</td></tr>';
        }), 'No teachers.') + '<div class="pd-note">' + esc(logNote(r)) + ' A quiz does not record who gave it, so it is counted for the class. “Class took part” = boys of his classes who joined in (games, Class Activities or a finished quiz).</div>';
    }
    function viewClassesAll(r) {
      return '<h3 class="pd-sechead" style="font-size:20px">Every class · ' + esc(r.range.name) + '</h3>' + tbl([{ t: 'Class' }, { t: 'Teacher' }, { t: 'Boys joined in', n: 1 }, { t: '%', n: 1 }, { t: 'Before', n: 1 }], r.classes.map(function (c) {
        return '<tr><td><b>' + nameBtn('class', c.id, c.name) + '</b></td><td>' + esc(c.teacherNames.join(', ') || '—') + '</td><td class="n">' + (c.known.joined ? c.joined + ' / ' + c.boys : val(0, true)) + '</td><td class="n"><b>' + (c.pct === null ? '—' : c.pct + '%') + '</b></td><td class="n">' + (c.prevPct === null ? '—' : c.prevPct + '%') + '</td></tr>';
      }), 'No classes.');
    }
    function viewToolsAll(r) {
      var st = C.STUDENT_TOOLS.filter(function (t) { return t.id !== 'quiz'; });
      return '<h3 class="pd-sechead" style="font-size:20px">Tools</h3><div class="pd-sechead">What teachers do</div>' + tbl([{ t: 'Tool' }, { t: r.range.name, n: 1 }, { t: r.range.prevName, n: 1 }], r.tools.filter(function (t) { return t.id !== 'games'; }).map(function (t) { return '<tr><td><b>' + nameBtn('tool', t.id, t.label) + '</b></td><td class="n">' + (t.count === null ? (t.partial ? NOT_KNOWN : NOT_ENOUGH) : val(t.count, t.partial)) + '</td><td class="n">' + (t.prev === null ? (t.partial ? NOT_KNOWN : NOT_ENOUGH) : val(t.prev, t.partial)) + '</td></tr>'; })) +
        '<div class="pd-sechead">What the boys do (pick one to see every boy with his level)</div><ul class="pd-list">' + st.map(function (t) { return '<li>' + nameBtn('tool', t.id, t.label) + '<span class="pd-meta">' + (t.kind === 'pct' ? 'average score' : t.unit || '') + '</span></li>'; }).join('') + '</ul>';
    }
    function viewTrend(r) {
      return '<h3 class="pd-sechead" style="font-size:20px">Weekly trend, last 8 weeks</h3>' + tbl([{ t: 'Week starting' }, { t: 'Active teachers', n: 1 }, { t: 'Class Pointer opens and quizzes', n: 1 }], r.weeks.map(function (w) { return '<tr><td>' + esc(fmtDay(w.from)) + (w.partial ? ' <span class="pd-meta">(usage log started this week)</span>' : '') + '</td><td class="n">' + (w.active === null ? (w.activeUnread ? NOT_KNOWN : w.nameless ? NOT_REC : NOT_ENOUGH) : val(w.active, w.activeUnread)) + '</td><td class="n">' + (w.lessons === null ? (w.unread ? NOT_KNOWN : NOT_ENOUGH) : val(w.lessons, w.unread)) + '</td></tr>'; })) + '<div class="pd-note">' + esc(logNote(r)) + '</div>';
    }
    function viewNewAll(r) {
      if (!r.newKnown) return noData('The usage log started on ' + fmtDay(r.logSince) + '.');
      return '<h3 class="pd-sechead" style="font-size:20px">New this period · ' + esc(r.range.name) + '</h3>' + tbl([{ t: 'Teacher' }, { t: 'Tool' }, { t: 'First used' }], r.newTools.map(function (n) { return '<tr><td>' + nameBtn('teacher', n.teacherId, n.name) + '</td><td>' + esc(n.label) + '</td><td>' + esc(fmtDay(n.when)) + '</td></tr>'; }), 'No first-time use in this period.');
    }
    function viewTeachersByTool(r) {
      var f = state.f, his = f.teacher ? r.teachers.filter(function (t) { return t.id === f.teacher; })[0] : null, inHis = function (c) { return !his || his.classIds.indexOf(c.id) !== -1; };
      var list = C.teachersForTool(r, f.tool, f.cls).filter(function (t) { return !his || t.id === his.id; }), none = C.unknownForTool(r, f.tool, f.cls).filter(inHis), gap = C.unreadForTool(r, f.tool, f.cls).filter(inHis), label = C.TOOL_LABEL[f.tool] || f.tool;
      if ((f.tool === 'pointer' || f.tool === 'activities') && !r.covered) return '<h3 class="pd-sechead" style="font-size:20px">' + esc(label) + '</h3>' + noData(logNote(r));
      return '<h3 class="pd-sechead" style="font-size:20px">' + (f.tool === 'quiz' ? (his ? 'Quizzes in the classes of ' + esc(his.name) : 'Classes that were given a quiz') : his ? esc(his.name) + ': ' + esc(label) : 'Every teacher who used ' + esc(label)) + ' · ' + esc(r.range.name) + (f.cls ? ' · ' + esc(className(f.cls)) : '') + '</h3>' + tbl([{ t: 'Teacher' }, { t: 'Classes' }, { t: 'Times', n: 1 }, { t: 'Last used' }], list.map(function (t) { return '<tr><td><b>' + whoBtn(t) + '</b></td><td>' + esc(t.classNames.join(', ')) + '</td><td class="n"><b>' + t.count + '</b></td><td>' + esc(ago(t.last)) + '</td></tr>'; }).concat(none.map(function (c) { return '<tr><td class="pd-meta">' + NOT_REC + '</td><td>' + nameBtn('class', c.id, c.name) + '</td><td class="n"><b>' + c.count + '</b></td><td>—</td></tr>'; })).concat(gap.map(function (c) { return '<tr><td class="pd-meta">Could not be read</td><td>' + nameBtn('class', c.id, c.name) + '</td><td class="n">' + val(0, true) + '</td><td>—</td></tr>'; })), (his ? his.name + ' has nothing recorded for ' : 'No teacher used ') + label + ' in this period.') + '<div class="pd-note">' + (f.tool === 'quiz' ? 'A quiz does not record which teacher gave it. Quiz Center scores for the boys are on each boy\'s page.' : esc(logNote(r))) + '</div>';
    }
    var className = function (id) { var c = data.classes.filter(function (x) { return x.id === id; })[0]; return c ? c.name : id; };
    function viewTeacher(r) {
      var f = state.f, t = r.teachers.filter(function (x) { return x.id === f.teacher; })[0]; if (!t) return noData('That teacher is not in your school.');
      var cids = f.cls ? [f.cls] : Object.keys(t.byClassTool), tools = {}; /* also a class he covered that is not on his list */
      var quizzes = (f.cls ? [f.cls] : t.classIds).reduce(function (n, c) { var k = r.classes.filter(function (x) { return x.id === c; })[0]; return n + (k && k.tools.quiz || 0); }, 0);
      var gapIn = function (k) { return (f.cls ? [f.cls] : t.classIds).some(function (c) { return r.unread[k].some(function (u) { return u.id === c; }); }); }, logGap = gapIn('log'), nTools;
      cids.forEach(function (c) { var m = t.byClassTool[c] || {}; Object.keys(m).forEach(function (k) { tools[k] = (tools[k] || 0) + m[k]; }); });
      var tt = C.TEACHER_TOOLS; nTools = Object.keys(tools).length;
      return '<h3 class="pd-sechead" style="font-size:22px">' + esc(t.name) + '</h3><div class="pd-bigrow"><div class="pd-stat"><b>' + (logGap && !nTools ? NOT_KNOWN : nTools + (logGap ? '+' : '') + ' of 2') + '</b><span>tools used ' + esc(r.range.name) + '</span></div><div class="pd-stat"><b>' + (logGap && !tools.pointer ? NOT_KNOWN : val(tools.pointer, logGap, r.covered)) + '</b><span>Class Pointer opened</span></div><div class="pd-stat"><b>' + (!t.joinKnown ? NOT_KNOWN : t.joinPct === null ? '—' : t.joinPct + '%') + '</b><span>of his class took part</span></div><div class="pd-stat"><b>' + esc(t.last ? ago(t.last) : t.partial ? NOT_KNOWN : '—') + '</b><span>last used</span></div></div>' +
        '<div class="pd-sechead">Every tool ' + esc(t.name) + ' used</div>' + tbl([{ t: 'Tool' }, { t: 'Times', n: 1 }], tt.map(function (x) { var n = x.id === 'quiz' ? quizzes : tools[x.id] || 0, gap = gapIn(x.id === 'quiz' ? 'quizzes' : 'log'), unk = (x.id !== 'quiz') && !r.covered && !gap; return '<tr><td>' + nameBtn('tool', x.id, x.label) + (x.id === 'quiz' ? ' <span class="pd-meta">(in his classes; who gave it is not recorded)</span>' : '') + '</td><td class="n">' + (unk ? NOT_ENOUGH : val(n, gap)) + '</td></tr>'; })) +
        '<div class="pd-sechead">Classes</div>' + tbl([{ t: 'Class' }, { t: 'Boys joined in', n: 1 }], t.classIds.map(function (c) { var k = r.classes.filter(function (x) { return x.id === c; })[0] || {}; return '<tr><td>' + nameBtn('class', c, className(c)) + '</td><td class="n">' + (k.known && !k.known.joined ? val(0, true) : (k.joined || 0) + ' / ' + (k.boys || 0)) + '</td></tr>'; })) +
        '<p style="margin-top:12px"><button type="button" class="pd-btn" data-act="fulltable" data-id="' + esc(t.id) + '">Open the full table for ' + esc(t.name) + '</button></p>';
    }
    function viewClass(r) {
      var f = state.f, c = r.classes.filter(function (x) { return x.id === f.cls; })[0]; if (!c) return noData('That class is not in your school.');
      var by = function (tool) { return (c.by[tool] || []).map(function (w) { return (w.id ? w.name : NOT_REC) + ' (' + w.count + ')'; }).join(', '); };
      var html = '<h3 class="pd-sechead" style="font-size:22px">' + esc(c.name) + '</h3><div class="pd-bigrow"><div class="pd-stat"><b>' + (!c.known.joined ? NOT_KNOWN : c.pct === null ? '—' : c.pct + '%') + '</b><span>of ' + (c.boys === null ? 'the' : c.boys) + ' boys joined in ' + esc(r.range.name) + '</span></div><div class="pd-stat"><b>' + esc(c.teacherNames.join(', ') || '—') + '</b><span>teacher</span></div></div>' +
        '<div class="pd-sechead">What was used in this class</div>' + tbl([{ t: 'Tool' }, { t: 'By' }, { t: 'Times', n: 1 }], C.TEACHER_TOOLS.map(function (x) { return '<tr><td>' + nameBtn('tool', x.id, x.label) + '</td><td>' + esc(by(x.id) || '—') + '</td><td class="n">' + ((x.id !== 'quiz' && !r.covered && c.known[x.id]) ? NOT_ENOUGH : val(c.tools[x.id], !c.known[x.id])) + '</td></tr>'; })) + '<div class="pd-sechead">Boys</div>';
      if (!c.known.roster) return html + rosterNote(r, [c.id]);
      if (boys.error) return html + '<div class="pd-none">' + esc(boys.error) + '</div>'; /* say so once; trying again on every redraw never ended */
      if (boys.loading) return html + '<div class="pd-none">Loading the boys…</div>';
      if (!boys.loaded[c.id]) { ensureBoys([c.id]); return html + '<div class="pd-none">Loading the boys…</div>'; }
      var list = boysFor([c.id]).sort(function (a, b) { return a.name.localeCompare(b.name); });
      return html + tbl([{ t: 'Boy' }, { t: 'Shorashim', n: 1 }, { t: 'Posuk', n: 1 }, { t: 'Quiz', n: 1 }, { t: 'Last active' }], list.map(function (b) { return '<tr><td><b>' + nameBtn('boy', b.id, b.name) + '</b></td><td class="n">' + esc(C.levelOf(b, 'shorashim').text) + '</td><td class="n">' + esc(C.levelOf(b, 'posuk').text) + '</td><td class="n">' + esc(C.levelOf(b, 'quiz').text) + '</td><td>' + esc(b.last ? fmtDay(b.last) : 'never') + '</td></tr>'; }), 'No boys in this class.') +
        '<p style="margin-top:12px"><button type="button" class="pd-btn" data-act="fulltable" data-id="' + esc(c.id) + '">Open the full table for this class</button></p>';
    }
    function groupedBoys(items, head, rowFn, empty) {
      var groups = {}; items.forEach(function (i) { (groups[i.b.className] = groups[i.b.className] || []).push(i); });
      var names = Object.keys(groups).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
      if (!names.length) return '<div class="pd-none">' + esc(empty) + '</div>';
      return '<div class="pd-controls" style="margin-bottom:8px"><button type="button" class="pd-btn" data-act="expand">Expand all</button><button type="button" class="pd-btn" data-act="collapse">Collapse all</button><span class="pd-meta">' + items.length + ' boys in ' + names.length + ' classes</span></div>' +
        names.map(function (n) { return '<details class="pd-group" open><summary>' + esc(n) + ' <span class="pd-meta">· ' + groups[n].length + ' boys</span></summary>' + tbl(head, groups[n].map(rowFn), empty) + '</details>'; }).join('');
    }
    function gamesGap(r, cid) { return r.unread.log.some(function (u) { return u.id === cid; }); }
    function viewStudentsByTool(r) {
      var f = state.f, cids = scopeClasses(), tool = f.tool, label = C.TOOL_LABEL[tool] || tool;
      var head = '<h3 class="pd-sechead" style="font-size:20px;margin-top:0">' + esc(label) + ': every boy' + (f.cls ? ' in ' + esc(className(f.cls)) : f.teacher ? ' of ' + esc((r.teachers.filter(function (t) { return t.id === f.teacher; })[0] || {}).name) : ' in the school') + ' <span class="pd-meta">all time</span></h3>';
      if (cids.length > 1) return '<h3 class="pd-sechead" style="font-size:20px;margin-top:0">' + esc(label) + ': choose a class</h3><p class="pd-note">Then you see every boy of that class with his level.</p>' + tbl([{ t: 'Class' }, { t: 'Teacher' }, { t: 'Boys', n: 1 }], data.classes.filter(function (c) { return cids.indexOf(c.id) !== -1; }).map(function (c) { return '<tr><td><b>' + nameBtn('class', c.id, c.name) + '</b></td><td>' + esc(c.teacherNames.join(', ') || '—') + '</td><td class="n">' + (c.src && c.src.roster === false ? NOT_KNOWN : c.studentIds.length) + '</td></tr>'; }), 'No classes.');
      var pending = cids.filter(function (c) { return !boys.loaded[c]; });
      if (boys.error) return head + '<div class="pd-none">' + esc(boys.error) + '</div>';
      if (pending.length) { if (!boys.loading) ensureBoys(pending); return head + '<div class="pd-none">Loading the boys… (' + (cids.length - pending.length) + ' of ' + cids.length + ' classes ready)</div>'; }
      var list = boysFor(cids).map(function (b) { return { b: b, lv: tool === 'games' && !b.tools.games && gamesGap(r, b.classId) ? { text: NOT_KNOWN, value: null } : C.levelOf(b, tool) }; }).sort(function (a, b2) { return (b2.lv.value === null ? -1 : b2.lv.value) - (a.lv.value === null ? -1 : a.lv.value) || a.b.name.localeCompare(b2.b.name); });
      return head + rosterNote(r, cids) + groupedBoys(list, [{ t: 'Boy' }, { t: 'Level' }, { t: 'Last used' }], function (x) { var tl = x.b.tools[tool]; return '<tr><td><b>' + nameBtn('boy', x.b.id, x.b.name) + '</b></td><td><b>' + esc(x.lv.text) + '</b></td><td>' + esc(tl ? fmtDay(tl.last) : '—') + '</td></tr>'; }, 'No boys.') +
        '<div class="pd-note">' + (tool === 'shorashim' ? 'Level = cards learned.' : C.STUDENT_TOOLS.filter(function (t) { return t.id === tool; })[0].kind === 'pct' ? 'Level = average score; with fewer than 3 tries there is no average yet.' : 'Level = number of times used.') + (tool === 'games' ? ' ' + esc(logNote(r)) : '') + '</div>';
    }
    function viewBoySearch(r) {
      var q = state.f.q.trim().toLowerCase(), cids = scopeClasses(), pending = cids.filter(function (c) { return !boys.loaded[c]; });
      if (boys.error) return '<div class="pd-none">' + esc(boys.error) + '</div>';
      if (pending.length) { if (!boys.loading) ensureBoys(pending); return '<div class="pd-none">Loading the boys…</div>'; }
      var list = boysFor(cids).filter(function (b) { return b.name.toLowerCase().indexOf(q) !== -1; }).sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (b) { return { b: b }; });
      return '<h3 class="pd-sechead" style="font-size:20px;margin-top:0">Boys matching “' + esc(state.f.q) + '”</h3>' + rosterNote(r, cids) + groupedBoys(list, [{ t: 'Boy' }, { t: 'Last active' }], function (x) { return '<tr><td><b>' + nameBtn('boy', x.b.id, x.b.name) + '</b></td><td>' + esc(x.b.last ? fmtDay(x.b.last) : 'never') + '</td></tr>'; }, 'No boy found.');
    }
    function viewBoy(r) {
      var cids = data.classes.map(function (c) { return c.id; }), pending = cids.filter(function (c) { return !boys.loaded[c]; });
      var rec = boys.list.filter(function (b) { return b.id === state.f.boy; })[0];
      if (!rec && boys.error) return '<div class="pd-none">' + esc(boys.error) + '</div>';
      if (!rec) { var guess = data.classes.filter(function (c) { return c.studentIds.indexOf(state.f.boy) !== -1; })[0]; if (guess && !boys.loaded[guess.id]) { if (!boys.loading) ensureBoys([guess.id]); return '<div class="pd-none">Loading…</div>'; } return noData('This boy was not found in your school.'); }
      var b = boysFor([rec.classId]).filter(function (x) { return x.id === rec.id; })[0];
      var rows = boys.rows.filter(function (x) { return x.sid === rec.id; }).sort(function (a, c) { return c.when - a.when; });
      var only = state.f.tool && !C.isTeacherTool(state.f.tool) ? state.f.tool : '', onlyLabel = C.TOOL_LABEL[only] || only;
      if (only) rows = rows.filter(function (x) { return x.tool === only; });
      return '<h3 class="pd-sechead" style="font-size:22px">' + esc(rec.name) + ' <span class="pd-meta">' + nameBtn('class', rec.classId, rec.className) + '</span></h3>' + (only ? '<div class="pd-controls" style="margin-bottom:8px"><span class="pd-pill">Showing ' + esc(onlyLabel) + ' only</span><button type="button" class="pd-btn" data-act="anytool">Show every subject</button></div>' : '') +
        tbl([{ t: 'Subject' }, { t: 'Level' }, { t: 'Times', n: 1 }, { t: 'Last used' }], C.STUDENT_TOOLS.filter(function (t) { return !only || t.id === only; }).map(function (t) { var tl = b.tools[t.id], gap = t.id === 'games' && !tl && gamesGap(r, rec.classId), lv = gap ? { text: NOT_KNOWN } : C.levelOf(b, t.id); return '<tr><td><b>' + esc(t.label) + '</b></td><td>' + esc(lv.text) + '</td><td class="n">' + (gap ? '—' : tl ? tl.n : 0) + '</td><td>' + esc(tl ? fmtDay(tl.last) : '—') + '</td></tr>'; })) +
        '<div class="pd-sechead">Latest activity, all time</div>' + tbl([{ t: 'When' }, { t: 'What' }, { t: 'Result' }], rows.slice(0, 15).map(function (x) { return '<tr><td>' + esc(fmtDay(x.when)) + '</td><td>' + esc(x.what || (C.TOOL_LABEL[x.tool] || x.tool)) + '</td><td>' + esc(x.result || (typeof x.score === 'number' ? x.score + '%' : '')) + '</td></tr>'; }), only ? 'Nothing recorded in ' + onlyLabel + ' yet.' : 'No activity yet.') +
        '<div class="pd-note">Daily Points, Prize Store and Chayus Meter are in the full Student Report.</div>';
    }
    function viewFullTable(r) {
      var f = state.f, rows = C.fullTable(data, r.range).filter(function (x) { return (!f.teacher || x.teacherId === f.teacher) && (!f.cls || x.classId === f.cls); });
      var pv = o.preview ? o.preview : '';
      return '<h3 class="pd-sechead" style="font-size:20px">Full table · ' + esc(r.range.name) + '</h3>' + tbl([{ t: 'Teacher' }, { t: 'Class' }, { t: 'Boys', n: 1 }, { t: 'Class Pointer', n: 1 }, { t: 'Quiz Center', n: 1 }, { t: 'Class Activities', n: 1 }], rows.map(function (x) { return '<tr><td>' + (x.listed ? nameBtn('teacher', x.teacherId, x.teacher) : x.teacherId ? esc(x.teacher) : '<span class="pd-meta">' + NOT_REC + '</span>') + '</td><td>' + nameBtn('class', x.classId, x.className) + '</td><td class="n">' + val(x.boys, x.boys === null) + '</td><td class="n">' + val(x.pointer, x.pointer === null, r.covered) + '</td><td class="n">' + (x.teacherId ? '—' : val(x.quiz, x.quiz === null)) + '</td><td class="n">' + val(x.activities, x.activities === null, r.covered) + '</td></tr>'; }), 'No rows.') +
        '<p style="margin-top:12px;display:flex;flex-wrap:wrap;gap:10px"><a class="pd-btn" style="text-decoration:none" href="school-usage-report/index.html' + esc(pv) + '">School usage report (every tool, every boy)</a><a class="pd-btn" style="text-decoration:none" href="' + (o.readOnly ? '#' : 'student-report/index.html') + '">Student Report</a></p>';
    }

    /* ---------- Filters bar ---------- */
    function filtersBar(r) {
      var f = state.f, opt = function (v, l, cur) { return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(l) + '</option>'; };
      var tools = '<option value="">Any tool or subject</option>' + '<optgroup label="Teachers use">' + C.TEACHER_TOOLS.map(function (t) { return opt(t.id, t.label, f.tool); }).join('') + '</optgroup><optgroup label="Boys use">' + C.STUDENT_TOOLS.filter(function (t) { return t.id !== 'quiz'; }).map(function (t) { return opt(t.id, t.label, f.tool); }).join('') + '</optgroup>';
      return '<div class="pd-filters" role="group" aria-label="Look at the data from any angle"><label>Teacher<select id="pdFTeacher"><option value="">Any teacher</option>' + r.teachers.map(function (t) { return opt(t.id, t.name, f.teacher); }).join('') + '</select></label>' +
        (o.onClass ? '' : '<label>Class<select id="pdFClass"><option value="">Any class</option>' + data.classes.map(function (c) { return opt(c.id, c.name, f.cls); }).join('') + '</select></label>') +
        '<label>Tool or subject<select id="pdFTool">' + tools + '</select></label>' +
        '<label>Find a boy<input id="pdFBoy" type="search" placeholder="Type a name" value="' + esc(f.q) + '"></label>' +
        '<button type="button" class="pd-btn" id="pdFGo">Find</button>' +
        (f.view !== 'home' ? '<button type="button" class="pd-btn" data-act="clear">Clear filters</button>' : '') + '</div>';
    }

    /* ---------- Paint ---------- */
    function paintStatus() { var s = el.querySelector('.pd-status'); if (s && !data) s.textContent = loadingMsg; }
    function customizePanel() {
      return '<aside class="pd-side" id="pdCustomize" role="dialog" aria-label="Customize your dashboard" data-overlap-ok="side panel opens over the page by design"><h3>Customize your dashboard</h3><p class="pd-note" style="margin:0">Tick the cards you want and drag (or use the arrows) to change the order. ' + (readOnly ? 'This is a read-only view, so changes are not saved.' : 'Your choices are saved for you on this computer.') + '</p><ul class="pd-cust" id="pdCustList">' +
        layout.map(function (c, i) { return '<li draggable="true" data-id="' + c.id + '"><span class="grip" aria-hidden="true" title="Drag to move">⠿</span><label><input type="checkbox" data-act="toggle" data-id="' + c.id + '"' + (c.on ? ' checked' : '') + '> ' + esc(c.title) + '</label><button type="button" class="mv" data-act="up" data-id="' + c.id + '" aria-label="Move ' + esc(c.title) + ' up"' + (i === 0 ? ' disabled' : '') + '>▲</button><button type="button" class="mv" data-act="down" data-id="' + c.id + '" aria-label="Move ' + esc(c.title) + ' down"' + (i === layout.length - 1 ? ' disabled' : '') + '>▼</button></li>'; }).join('') +
        '</ul><div class="pd-controls"><button type="button" class="pd-btn dark" data-act="custdone">Done</button><button type="button" class="pd-btn" data-act="custreset">Back to the standard cards</button></div></aside>';
    }
    function teachersPanel() {
      var list = Object.keys(obj(access.supervisedTeachers)).map(function (id) { return { id: id, name: teacherName(id, access.supervisedTeachers[id].name), n: Object.keys(obj(access.supervisedTeachers[id].classIds)).length }; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
      return '<aside class="pd-side" id="pdTeachersPanel" role="dialog" aria-label="Teachers" data-overlap-ok="side panel opens over the page by design"><h3>Teachers (' + list.length + ')</h3><p class="pd-note" style="margin:0">The teachers you supervise. Click a name to see everything that teacher used.</p><ul class="pd-list">' + (list.length ? list.map(function (t) { return '<li><span>' + (data ? nameBtn('teacher', t.id, t.name) : esc(t.name)) + '</span><span class="pd-meta">' + t.n + ' class' + (t.n === 1 ? '' : 'es') + '</span></li>'; }).join('') : '<li>No teachers assigned.</li>') + '</ul><div class="pd-controls"><button type="button" class="pd-btn dark" data-act="custdone">Close</button></div></aside>';
    }
    var searchable = { teachersAll: 1, classesAll: 1, teachersByTool: 1, studentsByTool: 1, boySearch: 1, class: 1, fullTable: 1, newAll: 1 };
    function nTeachers() { return Object.keys(obj(access.supervisedTeachers)).length; }
    function draw() {
      if (destroyed) return;
      document.body.classList.add('pd-mode');
      var keepFocus = document.activeElement && document.activeElement.id, selStart = null;
      if (keepFocus === 'pdFBoy' || keepFocus === 'pdSearch') selStart = document.activeElement.selectionStart;
      if (o.onClass && data) o.onClass(state.f.cls);
      var head = '<div class="pd-bar1"><p class="pd-sentence" id="pdSentence" role="status">' + (data ? esc(result().headline.sentence) : 'Loading your school…') + '</p></div>' +
        '<div class="pd-bar2"><div class="pd-seg" role="group" aria-label="Time period">' + C.PERIODS.map(function (p) { return '<button type="button" data-act="period" data-id="' + p.id + '" aria-pressed="' + (state.period === p.id) + '">' + p.label + '</button>'; }).join('') + '</div><div class="pd-links" id="pdLinks"></div><span class="sp"></span>' +
        '<button type="button" class="pd-btn" id="pdTeachersBtn" data-act="teachers">Teachers (' + nTeachers() + ')</button><button type="button" class="pd-btn" id="pdCustBtn" data-act="customize" aria-expanded="' + state.customizing + '">⚙ Customize</button></div>';
      var panel = state.customizing ? customizePanel() : state.teachersPanel ? teachersPanel() : '';
      if (!data) { el.innerHTML = '<div class="pd">' + head + '<div class="pd-status" role="status">' + esc(loadError || loadingMsg || 'Loading…') + '</div></div>'; placeLinks(); return; }
      var r = result(), v = state.f.view, body = '';
      if (v === 'home') {
        var on = layout.filter(function (c) { return c.on; });
        body = on.length ? '<div class="pd-grid" id="pdGrid">' + on.map(function (c) { return cardBody(c.id, r); }).join('') + '</div>' : '<div class="pd-none">All cards are hidden. Press “Customize” to turn some on.</div>';
      } else {
        var map = { teachersAll: viewTeachersAll, classesAll: viewClassesAll, toolsAll: viewToolsAll, trendTable: viewTrend, newAll: viewNewAll, teachersByTool: viewTeachersByTool, studentsByTool: viewStudentsByTool, teacher: viewTeacher, class: viewClass, boy: viewBoy, boySearch: viewBoySearch, fullTable: viewFullTable };
        body = '<div class="pd-crumbs pd-controls"><button type="button" class="pd-btn dark" data-act="back" id="pdBack">← Back</button>' + (state.stack.length ? '<button type="button" class="pd-btn" data-act="home">Dashboard</button>' : '') + '<span class="sp"></span>' + (searchable[v] ? '<input id="pdSearch" type="search" placeholder="Search this list" value="' + esc(state.search || '') + '" aria-label="Search this list">' : '') + '</div><div class="pd-view pd-fit" id="pdView">' + (map[v] ? map[v](r) : '') + '</div>';
      }
      el.innerHTML = '<div class="pd">' + head + panel + filtersBar(r) + '<div class="pd-status" role="status">' + esc([].concat(readNote(r) || [], data.notes, unknownNote(r) || []).join(' ')) + '</div>' + body + '</div>';
      placeLinks(); applySearch(); fit();
      if (keepFocus) { var n = el.querySelector('#' + keepFocus); if (n) { n.focus(); if (selStart !== null && n.setSelectionRange) try { n.setSelectionRange(selStart, selStart); } catch (e) { /* not a text box */ } } }
      wireDrag();
    }
    /* The three report buttons (and the class tools link) come from teacher-home.html and are moved into the top row. */
    var linkNodes = o.links || [];
    function placeLinks() { var slot = el.querySelector('#pdLinks'); if (slot) linkNodes.forEach(function (n) { if (n) { if (n.id === 'phClassTools') n.textContent = 'Class tools'; slot.appendChild(n); } }); }
    /* Every box that must fit the screen gets the height that is left below it (no page scrolling at 1366x768). */
    function fit() {
      var nodes = el.querySelectorAll('.pd-fit'); if (!nodes.length) return;
      nodes.forEach(function (n) { n.style.height = 'auto'; });
      var narrow = window.innerWidth < 700;
      nodes.forEach(function (n) { var top = n.getBoundingClientRect().top + window.scrollY; n.style.height = (narrow ? 360 : Math.max(280, window.innerHeight - top - 12)) + 'px'; });
    }
    function applySearch() {
      var v = el.querySelector('#pdView'), q = String(state.search || '').trim().toLowerCase(); if (!v) return;
      v.querySelectorAll('tbody tr').forEach(function (tr) { tr.style.display = !q || tr.textContent.toLowerCase().indexOf(q) !== -1 ? '' : 'none'; });
      v.querySelectorAll('details.pd-group').forEach(function (d) { var any = Array.prototype.some.call(d.querySelectorAll('tbody tr'), function (tr) { return tr.style.display !== 'none'; }); d.style.display = any ? '' : 'none'; if (q && any) d.open = true; });
    }
    function wireDrag() {
      var list = el.querySelector('#pdCustList'); if (!list) return; var dragId = '';
      list.addEventListener('dragstart', function (e) { var li = e.target.closest && e.target.closest('li'); if (!li) return; dragId = li.dataset.id; li.classList.add('drag'); try { e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; } catch (x) { /* ignore */ } });
      list.addEventListener('dragend', function () { dragId = ''; draw(); });
      list.addEventListener('dragover', function (e) { var li = e.target.closest && e.target.closest('li'); if (!li || !dragId) return; e.preventDefault(); list.querySelectorAll('li').forEach(function (x) { x.classList.toggle('over', x === li); }); });
      list.addEventListener('drop', function (e) {
        var li = e.target.closest && e.target.closest('li'); if (!li || !dragId) return; e.preventDefault();
        var ids = layout.map(function (c) { return c.id; }), from = ids.indexOf(dragId), to = ids.indexOf(li.dataset.id); if (from < 0 || to < 0 || from === to) return;
        var item = layout.splice(from, 1)[0]; layout.splice(to, 0, item); save(); draw();
      });
    }

    /* ---------- Events ---------- */
    function onClick(e) {
      var b = e.target.closest && e.target.closest('[data-act]'); if (!b || !el.contains(b)) return;
      var act = b.dataset.act, id = b.dataset.id, f = state.f;
      if (act === 'period') { state.period = id; draw(); }
      else if (act === 'teachers') { state.teachersPanel = !state.teachersPanel; state.customizing = false; draw(); }
      else if (act === 'expand' || act === 'collapse') { el.querySelectorAll('details.pd-group').forEach(function (d) { d.open = act === 'expand'; }); }
      else if (act === 'customize') { state.customizing = !state.customizing; state.teachersPanel = false; draw(); }
      else if (act === 'custdone') { state.customizing = false; state.teachersPanel = false; draw(); }
      else if (act === 'custreset') { layout = C.normalizeLayout(null); save(); draw(); }
      else if (act === 'toggle') { var c = layout.filter(function (x) { return x.id === id; })[0]; if (c) { c.on = b.checked; save(); } }
      else if (act === 'up' || act === 'down') { layout = C.moveCard(layout, id, act === 'up' ? -1 : 1); save(); draw(); var nb = el.querySelector('[data-act="' + act + '"][data-id="' + id + '"]'); if (nb && !nb.disabled) nb.focus(); }
      else if (act === 'back') back();
      else if (act === 'home' || act === 'clear') { state.stack = []; state.f = { view: 'home', teacher: '', cls: '', tool: '', boy: '', q: '', sort: 'most' }; draw(); }
      else if (act === 'sort') { f.sort = id; draw(); }
      else if (act === 'teacher') go({ view: 'teacher', teacher: id, cls: '' });
      else if (act === 'class') go(f.tool && f.view === 'studentsByTool' ? { view: 'studentsByTool', cls: id, tool: f.tool } : { view: 'class', cls: id });
      else if (act === 'boy') go({ view: 'boy', boy: id, cls: f.cls, teacher: f.teacher, tool: C.isTeacherTool(f.tool) ? '' : f.tool });
      else if (act === 'anytool') { f.tool = ''; draw(); }
      else if (act === 'tool') go({ view: C.isTeacherTool(id) ? 'teachersByTool' : 'studentsByTool', tool: id, cls: f.cls, teacher: C.isTeacherTool(id) ? '' : f.teacher });
      else if (act === 'fulltable') go({ view: 'fullTable', teacher: f.view === 'teacher' ? id : '', cls: f.view === 'class' ? id : '' });
      else if (act === 'card-open') {
        var m = { activity: { view: 'teachersAll', sort: 'most' }, notStarted: { view: 'teachersAll', sort: 'inactive' }, participation: { view: 'classesAll' }, trend: { view: 'trendTable' }, tools: { view: 'toolsAll' }, pointer: { view: 'teachersByTool', tool: 'pointer' }, quiz: { view: 'teachersByTool', tool: 'quiz' }, newTools: { view: 'newAll' } }[id];
        if (m) go(m);
      }
    }
    function teaches(tid, cid) { return data.teachers.some(function (t) { return t.id === tid && t.classIds.indexOf(cid) !== -1; }); }
    /* The class picked in the page header. The tool and the dates stay; a boy or a teacher who is not in the new class is let go. */
    function setClass(id) {
      if ((id || '') === state.f.cls) return;
      if (!data) { state.f = Object.assign({}, state.f, { cls: id || '', view: id ? 'class' : 'home' }); return; }
      var f = Object.assign({}, state.f, { cls: id || '', q: '' }), c = data.classes.filter(function (x) { return x.id === id; })[0];
      if (f.boy && !(c && c.studentIds.indexOf(f.boy) !== -1)) f.boy = '';
      if (f.teacher && id && !teaches(f.teacher, id)) f.teacher = '';
      f.view = viewFromFilters(f); go(f);
    }
    function onChange(e) {
      var t = e.target; if (!t || !t.id) return;
      var f = Object.assign({}, state.f);
      if (t.id === 'pdFTeacher') f.teacher = t.value; else if (t.id === 'pdFClass') f.cls = t.value; else if (t.id === 'pdFTool') f.tool = t.value; else return;
      if (!(t.id === 'pdFTool' && f.boy && !C.isTeacherTool(f.tool))) f.boy = '';   /* a boys' tool chosen on a boy's page shows that tool for him */
      if (t.id === 'pdFTeacher' && f.cls && f.teacher && !teaches(f.teacher, f.cls)) f.cls = '';
      if (t.id === 'pdFClass' && f.cls && f.teacher && !teaches(f.teacher, f.cls)) f.teacher = '';
      f.q = ''; f.view = viewFromFilters(f); go(f);
    }
    function findBoy() { var q = (el.querySelector('#pdFBoy') || {}).value || ''; if (!q.trim()) return; var f = Object.assign({}, state.f, { q: q, boy: '', tool: '' }); f.view = 'boySearch'; go(f); }
    function onKey(e) { if (e.key === 'Enter' && e.target && e.target.id === 'pdFBoy') { e.preventDefault(); findBoy(); } }
    function onGo(e) { if (e.target && e.target.id === 'pdFGo') findBoy(); }
    function onInput(e) { if (e.target && e.target.id === 'pdSearch') { state.search = e.target.value; applySearch(); } }
    function onEsc(e) { if (e.key === 'Escape' && (state.customizing || state.teachersPanel)) { state.customizing = false; state.teachersPanel = false; draw(); } }
    function onResize() { fit(); }
    el.addEventListener('input', onInput); document.addEventListener('keydown', onEsc); window.addEventListener('resize', onResize);
    el.addEventListener('click', onClick); el.addEventListener('change', onChange); el.addEventListener('keydown', onKey); el.addEventListener('click', onGo);

    function destroy() { destroyed = true; document.body.classList.remove('pd-mode'); el.removeEventListener('input', onInput); document.removeEventListener('keydown', onEsc); window.removeEventListener('resize', onResize); el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); el.removeEventListener('keydown', onKey); el.removeEventListener('click', onGo); }
    var api = { destroy: destroy, state: state, setClass: setClass, reload: start, setLinks: function (n) { linkNodes.forEach(function (x) { if (x && x.parentNode) x.parentNode.removeChild(x); }); linkNodes = n || []; placeLinks(); } };
    el.__pd = api;
    function start() {
      data = null; loadError = ''; loadingMsg = 'Loading your school…'; draw();
      return loadLight().then(function (d) { if (destroyed) return; data = d; cached = null; draw(); }, function (err) { loadError = 'Could not load the dashboard: ' + (err && err.message || err); draw(); });
    }
    start();
    return api;
  }

  window.B3PrincipalDashboard = { mount: mount };
})();
