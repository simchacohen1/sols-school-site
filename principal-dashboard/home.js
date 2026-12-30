/* Principal Home: find a class, find a student, open his reports. The school numbers (dashboard.js) are behind "School reports".
   READ ONLY: it reads the class records on the principal's own supervision list (access.classIds), one by one, and a boy's name when the
   class record does not have it. Which class he is on is remembered by the shared class gate (class-confirm-gate.js), like on every teacher page.
   Where he is (class, boy, reports) is in the address, so refresh, Back and Forward keep it. Pure logic: finder-core.js. */
(function () {
  'use strict';
  var F = window.B3PrincipalFinder, SAFE = /^[A-Za-z0-9_-]{1,100}$/;
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); };
  var CSS = '' +
    'body.pf-mode .teacher-bar{display:none!important}body.pf-mode .th-principal{max-height:none;flex:1;min-height:0;overflow:auto;padding:10px 14px;text-align:left}' +
    '.pf{color:#1e293b;font:15px Arial,sans-serif;max-width:1500px;margin:0 auto}.pf *{box-sizing:border-box}.pf h2{margin:0;font-size:20px;color:#172033}.pf h3{margin:0;font-size:17px;color:#172033}' +
    '.pf button,.pf input{font:inherit}.pf button{cursor:pointer}.pf-muted{color:#52607a;font-size:14px}' +
    '.pf-tabs{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 10px}.pf-tabs .sp{flex:1}' +
    '.pf-tabs button,.pf-tabs a,.pf-btn{display:inline-block;border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:9px;padding:8px 14px;font-weight:700;font-size:15px;text-decoration:none}' +
    '.pf-tabs button[aria-current=page]{background:#172033;border-color:#172033;color:#fff}.pf a:focus-visible,.pf button:focus-visible,.pf input:focus-visible,#pfPick button:focus-visible{outline:3px solid #60a5fa;outline-offset:1px}' +
    '.pf-two{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(300px,1fr);gap:14px;align-items:stretch}@media(max-width:900px){.pf-two{grid-template-columns:1fr}}' +
    '.pf-box{background:#fff;border:1px solid #dbe3ee;border-radius:14px;padding:14px;min-width:0;display:flex;flex-direction:column;gap:10px}' +
    '.pf-box>label{font-weight:700}.pf-find{display:block;width:100%;margin-top:5px;padding:10px 12px;border:1px solid #94a3b8;border-radius:10px;font-size:16px;background:#fff;color:#1e293b;font-weight:400}' +
    '@media(min-width:901px){.pf-fit{grid-template-rows:minmax(0,1fr)}.pf-fit>.pf-box{min-height:0}}' +
    '.pf-scroll{min-height:0;overflow:auto;padding-right:3px}' +
    '.pf-grade{display:grid;grid-template-columns:86px minmax(0,1fr);gap:10px;padding:8px 0;border-top:1px solid #e8edf4}.pf-grade:first-child{border-top:0}.pf-grade>b{padding-top:9px;color:#475569;font-size:14px}' +
    '.pf-classes{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px}' +
    '.pf-class{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:1px 8px;text-align:left;border:1px solid #cbd5e1;background:#fff;border-radius:10px;padding:7px 11px;color:#1e293b}.pf-class:hover,.pf-boy:hover{background:#f1f5f9;border-color:#64748b}' +
    '.pf-class b{font-size:16px}.pf-class span{font-size:13px;color:#52607a;white-space:nowrap}.pf-class small{grid-column:1/-1;font-size:13px;color:#52607a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pf-class.last{border-color:#1d4ed8;box-shadow:inset 0 0 0 1px #1d4ed8}' +
    '.pf-boy{display:block;width:100%;text-align:left;border:1px solid #dbe3ee;background:#fff;border-radius:10px;padding:8px 11px;color:#1e293b;margin:0 0 6px}.pf-boy small{display:block;font-size:13px;color:#52607a}' +
    '.pf-crumbs{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:14px;color:#52607a;margin:0 0 8px}.pf-crumbs button{border:0;background:none;color:#1d4ed8;font-weight:700;padding:3px 2px;text-decoration:underline}' +
    '.pf-head{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;margin:0 0 12px}.pf-head h2{font-size:24px}' +
    '.pf-links{display:grid;grid-template-columns:repeat(auto-fill,minmax(185px,1fr));gap:8px}.pf-link{display:flex;gap:9px;align-items:center;border:1px solid #cbd5e1;border-radius:10px;padding:9px 11px;background:#fff;color:#1e293b;text-decoration:none;font-weight:700;min-width:0}' +
    'a.pf-link:hover{background:#f1f5f9;border-color:#64748b}.pf-link span[aria-hidden]{flex:none;width:22px;text-align:center}.pf-link small{display:block;font-weight:400;font-size:12.5px;color:#52607a}.pf-link.main{border:2px solid #1d4ed8;background:#eff6ff}.pf-link.off{color:#64748b;background:#f8fafc}' +
    '.pf-roster{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:6px}.pf-roster .pf-boy{margin:0;padding:8px 10px;font-weight:700}' +
    '.pf-note{background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:10px 12px;color:#475569}.pf-note.bad{background:#fff7ed;border-color:#fdba74;color:#7c2d12}' +
'.pf-top{display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center;justify-content:space-between;margin:0 0 10px}.pf-top h1{margin:0;font:700 24px/1.15 Arial,sans-serif;color:#172033}.pf-top p{margin:2px 0 0;font-size:15px;color:#475569}' +
    '.pf-quick{display:flex;flex-wrap:wrap;gap:7px;align-items:center}.pf-quick>b{font-size:14px;color:#475569}.pf-quick button{display:inline-flex;gap:7px;align-items:center;border:1px solid #cbd5e1;border-radius:9px;background:#fff;color:#1e293b;padding:8px 12px;font-weight:700;font-size:15px;white-space:nowrap}.pf-quick button:hover{background:#f1f5f9}.pf-quick button[aria-pressed=true]{background:#1d4ed8;border-color:#1d4ed8;color:#fff}' +
    'a.pf-class,a.pf-boy{text-decoration:none}.pf-class.off,.pf-boy.off{background:#f8fafc;border-style:dashed;color:#64748b}.pf-class.off:hover,.pf-boy.off:hover{background:#f8fafc;border-color:#cbd5e1}' +
    '#pfPick{position:relative;min-width:0}#pfPickBtn{display:inline-flex;align-items:center;gap:10px;max-width:100%;border:0;border-radius:12px;background:#fff;color:#0b2a5b;padding:7px 14px;font:700 17px Arial,sans-serif;cursor:pointer}#pfPickBtn small{font:700 12px Arial,sans-serif;color:#52607a}#pfPickBtn span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '#pfPickMenu{position:absolute;top:calc(100% + 8px);left:50%;transform:translateX(-50%);z-index:100500;background:#fff;border:1px solid #cbd5e1;border-radius:14px;box-shadow:0 14px 34px rgba(15,23,42,.3)}#pfPickMenu[hidden]{display:none}' +
    '@media print{#pfPick{display:none}}';

  function mount(o) {
    var el = o.el, db = o.db, access = o.access || {}, WSP = 'b3Games/workspaces/' + o.WS, readOnly = !!o.readOnly, S = window.B3SchoolScope;
    var G = function () { return readOnly ? null : window.B3ClassGate || null; };   // view-as never changes the owner's own class
    if (el.__ph) el.__ph.destroy();
    if (!document.getElementById('pfStyle')) { var st = document.createElement('style'); st.id = 'pfStyle'; st.textContent = CSS; document.head.appendChild(st); }
    var ids = F.safeIds(access.classIds), classes = null, dead = false, dash = null, linkNodes = o.links || [], qClass = '', qBoy = '', names = {}, namesState = '';
    var nameOf = function (id, n) { return S && S.teacherDisplayName ? S.teacherDisplayName(id, n) : String(n || id); };
    var get = function (p) { return db.ref(p).once('value').then(function (s) { return s.val(); }, function () { return undefined; }); };
    var find = function (id) { return (classes || []).filter(function (c) { return c.id === id; })[0] || null; };

    /* ---------- where he is ---------- */
    function readPlace() { var p = new URLSearchParams(location.search), ok = function (k) { var v = p.get(k) || ''; return SAFE.test(v) ? v : ''; }; return { reports: p.get('pv') === 'reports', cls: ok('pc'), boy: ok('ps'), quick: !readOnly && !p.get('pc') && p.get('pv') !== 'reports' && F.quick(p.get('pq')) ? p.get('pq') : '' }; }
    var at = readPlace();
    function go(next, replace) {
      at = { reports: !!next.reports, cls: next.cls || '', boy: next.boy || '', quick: next.quick || '' };
      var u = new URL(location.href), set = function (k, v) { if (v) u.searchParams.set(k, v); else u.searchParams.delete(k); };
      set('pv', at.reports ? 'reports' : ''); set('pc', at.cls); set('ps', at.boy); set('pq', at.quick);
      if (u.href !== location.href) history[replace ? 'replaceState' : 'pushState'](null, '', u.href);
      if (at.cls && find(at.cls) && G() && G().setSite && G().getSite() !== at.cls) G().setSite(at.cls);
      draw();
    }
    function onPop() { at = readPlace(); draw(); }
    /* The header picker: on a boy's page he stays only when he is in the new class too; School reports keep their tool and dates. */
    function pickClass(id) {
      menu(false);
      if (id === 'all') return go({ reports: at.reports });
      var c = find(id); if (!c) return;
      if (at.quick && hasTool(c, at.quick)) { location.href = F.reportHref(c.id, at.quick, ''); return; }
      go({ reports: at.reports, cls: id, boy: !at.reports && at.boy && c.boys.some(function (b) { return b.id === at.boy; }) ? at.boy : '' });
    }

    /* ---------- header picker ---------- */
    var host = o.pickHost, pick = document.createElement('div'); pick.id = 'pfPick';
    pick.innerHTML = '<button type="button" id="pfPickBtn" aria-haspopup="menu" aria-expanded="false"></button><div id="pfPickMenu" role="menu" aria-label="Choose a class" hidden data-overlap-ok="menu: only open while choosing a class"></div>';
    if (host) host.appendChild(pick);
    var pickBtn = pick.firstChild, pickMenu = pick.lastChild;
    function menu(open) {
      if (open && classes) { var f = window.B3PrincipalClassPicker.fill(pickMenu, { classes: classes, current: at.cls || 'all', all: 'All my classes', pick: pickClass }); pickMenu.hidden = false; f.focus(); }
      else pickMenu.hidden = true;
      pickBtn.setAttribute('aria-expanded', String(!pickMenu.hidden));
    }
    pickBtn.onclick = function () { menu(pickMenu.hidden); };
    function onDocClick(e) { if (!pickMenu.hidden && !pick.contains(e.target)) menu(false); }
    function onKey(e) { if (e.key === 'Escape' && !pickMenu.hidden) { menu(false); pickBtn.focus(); } }
    function drawPick() { var c = find(at.cls); pickBtn.innerHTML = '<small>' + esc(c ? c.grade : 'Class') + '</small><span>' + esc(c ? c.name : 'All my classes') + '</span><small aria-hidden="true">▼</small>'; pickBtn.setAttribute('aria-label', 'Class: ' + (c ? c.name : 'all my classes') + '. Choose a class.'); }

    /* ---------- pieces ---------- */
    var teacherText = function (c) { return c.teachers.join(', ') || 'No teacher listed'; };
    var countText = function (c) { return c.count === null ? 'boys not known' : c.count + (c.count === 1 ? ' boy' : ' boys'); };
    var boyName = function (b) { return b.name || names[b.id] || b.id; };
    function link(href, icon, title, sub, main) {
      var inside = '<span aria-hidden="true">' + icon + '</span><div>' + esc(title) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>';
      return href ? '<a class="pf-link' + (main ? ' main' : '') + '" href="' + esc(href) + '">' + inside + '</a>' : '<span class="pf-link off" aria-disabled="true">' + inside + '</span>';
    }
    var closed = function (href) { return readOnly ? '' : href; };   // these pages have no view-as: they would open with the owner's own access
    function studentReport(c, boy) { return readOnly ? (o.previewHref && !boy ? o.previewHref('student-report', c.id) : '') : 'student-report/index.html?class=' + encodeURIComponent(c.id) + (boy ? '&student=' + encodeURIComponent(boy) : ''); }
    function toolLinks(c, boy) {
      var R = window.B3ReportsCore, list = R ? R.toolsFor(c.row, c.id) : [], posuk = list.some(function (t) { return t.id === 'posuk'; }), out = '';
      if (!c.read) return '<div class="pf-note bad">This class could not be read, so its tools are not known. Refresh to try again.</div>';
      if (posuk) out += link(closed(F.reportHref(c.id, 'posuk', boy)), '📜', 'Posuk Practice', boy ? 'What he recorded' : 'Who recorded what', true) + link(closed(F.posukHref(c.id, boy)), '🎙️', boy ? 'His recordings' : 'Progress and recordings', 'Posuk Practice', true);
      out += list.filter(function (t) { return t.id !== 'posuk'; }).map(function (t) { return link(closed(F.reportHref(c.id, t.id, boy)), t.icon, t.title, ''); }).join('');
      out += link(studentReport(c, boy), '📈', 'Student Report', boy ? 'Everything he did' : 'Everything, boy by boy');
      return (posuk ? '' : '<div class="pf-note">Posuk Practice is not turned on for ' + esc(c.name) + '.</div>') + '<div class="pf-links">' + out + '</div>' + (readOnly ? '<div class="pf-muted">Read-only view: these pages open only from the principal’s own sign-in.</div>' : '');
    }
    /* A report shortcut is on: the same class list and the same boy search now open that one report. A class without the tool cannot be opened. */
    function hasTool(c, id) { var R = window.B3ReportsCore; return !!R && c.read && R.toolsFor(c.row, c.id).some(function (t) { return t.id === id; }); }
    function whyNot(c) { return c.read ? F.quick(at.quick).title + ' is not turned on' : 'Could not be read'; }
    function classCards(list) {
      var last = G() && G().current ? G().current() : '';
      if (!list.length) return '<div class="pf-note">None of your classes matches that.</div>';
      return F.groups(list).map(function (g) {
        return '<div class="pf-grade"><b>' + esc(g.grade) + '</b><div class="pf-classes">' + g.classes.map(function (c) {
          if (at.quick) {
            var on = hasTool(c, at.quick), inside = '<b>' + esc(c.name) + '</b><span>' + esc(countText(c)) + '</span><small>' + esc(on ? teacherText(c) : whyNot(c)) + '</small>';
            return on ? '<a class="pf-class" href="' + esc(F.reportHref(c.id, at.quick, '')) + '">' + inside + '</a>' : '<div class="pf-class off" aria-disabled="true">' + inside + '</div>';
          }
          return '<button type="button" class="pf-class' + (c.id === last ? ' last' : '') + '" data-class="' + esc(c.id) + '"' + (c.id === last ? ' title="The class you were on last"' : '') + '><b>' + esc(c.name) + '</b><span>' + esc(countText(c)) + '</span><small>' + esc(teacherText(c)) + '</small></button>';
        }).join('') + '</div></div>';
      }).join('');
    }
    function boyResults() {
      var unread = classes.filter(function (c) { return !c.read; }).map(function (c) { return c.name; }), warn = unread.length ? '<div class="pf-note bad">Not searched, could not be read: ' + esc(unread.join(', ')) + '.</div>' : '';
      if (!F.norm(qBoy)) return warn + '<div class="pf-muted">Searches the boys of all ' + classes.length + ' of your classes.</div>';
      if (namesState === 'loading') return '<div class="pf-muted">Loading names…</div>';
      var hits = F.searchBoys(classes, qBoy), max = 30;
      return warn + (hits.length ? '' : '<div class="pf-note">No boy in your classes is named “' + esc(qBoy.trim()) + '”.</div>') + hits.slice(0, max).map(function (b) {
        if (at.quick) return b.classes.map(function (c) {
          var on = hasTool(c, at.quick), inside = '<b>' + esc(b.name) + '</b><small>' + esc(c.name + ' · ' + (on ? teacherText(c) : whyNot(c))) + (b.sameName ? '<br>Another boy has the same name' : '') + '</small>';
          return on ? '<a class="pf-boy" href="' + esc(F.reportHref(c.id, at.quick, b.id)) + '">' + inside + '</a>' : '<div class="pf-boy off" aria-disabled="true">' + inside + '</div>';
        }).join('');
        return '<button type="button" class="pf-boy" data-boy="' + esc(b.id) + '" data-in="' + esc(b.classes[0].id) + '"><b>' + esc(b.name) + '</b><small>' + b.classes.map(function (c) { return esc(c.name + ' · ' + teacherText(c)); }).join('<br>') + (b.sameName ? '<br>Another boy has the same name' : '') + '</small></button>';
      }).join('') + (hits.length > max ? '<div class="pf-muted">' + (hits.length - max) + ' more. Type more of the name.</div>' : '');
    }
    function crumbs(parts) { return '<nav class="pf-crumbs" aria-label="Where you are"><button type="button" data-go="home">Principal Home</button>' + parts.map(function (p) { return '<span aria-hidden="true">›</span>' + p; }).join('') + '</nav>'; }

    /* ---------- views ---------- */
    function homeTop() {
      var q = F.quick(at.quick);
      return '<div class="pf-top"><div><h1>Principal Home</h1><p id="pfLead" role="status">' + (q ? esc(q.title) + ': choose a class or find a student' : 'Choose a class or find a student') + '</p></div>' +
        (readOnly ? '' : '<div class="pf-quick" role="group" aria-label="Go to a report"><b>Go to a report:</b>' + F.QUICK.map(function (x) { return '<button type="button" data-quick="' + x.id + '" aria-pressed="' + (x.id === at.quick) + '"><span aria-hidden="true">' + (x.id === at.quick ? '✕' : x.icon) + '</span>' + esc(x.title) + '</button>'; }).join('') + '</div>') + '</div>';
    }
    function viewHome() {
      var q = F.quick(at.quick), to = q ? ' to open ' + esc(q.title) : '';
      return homeTop() + '<div class="pf-two pf-fit"><section class="pf-box" aria-label="Find a class"><label>' + (q ? 'Choose a class' + to : 'Find a class') + '<input class="pf-find" id="pfClassQ" type="search" autocomplete="off" placeholder="Class, grade or teacher" value="' + esc(qClass) + '"></label><div class="pf-scroll" id="pfClasses">' + classCards(F.searchClasses(classes, qClass)) + '</div></section>' +
        '<section class="pf-box" aria-label="Find a student"><label>Find a student' + to + '<input class="pf-find" id="pfBoyQ" type="search" autocomplete="off" placeholder="Type his name" value="' + esc(qBoy) + '"></label><div class="pf-scroll" id="pfBoys" aria-live="polite">' + boyResults() + '</div></section></div>';
    }
    function viewClass(c) {
      var boys = c.boys.slice().sort(function (a, b) { return boyName(a).localeCompare(boyName(b)); });
      return crumbs(['<span>' + esc(c.grade) + '</span>', '<span aria-current="page">' + esc(c.name) + '</span>']) +
        '<div class="pf-head"><h2>' + esc(c.name) + '</h2><span class="pf-muted">' + esc(teacherText(c)) + ' · ' + esc(countText(c)) + '</span></div>' +
        '<div class="pf-two pf-fit"><section class="pf-box"><h3>Reports</h3><div class="pf-scroll">' + toolLinks(c, '') + '</div></section><section class="pf-box"><h3>Students</h3><div class="pf-scroll">' +
        (!c.read ? '<div class="pf-note bad">The class list could not be read, so the boys are not known. Refresh to try again.</div>' : boys.length ? '<div class="pf-roster">' + boys.map(function (b) { return '<button type="button" class="pf-boy" data-boy="' + esc(b.id) + '" data-in="' + esc(c.id) + '">' + esc(boyName(b)) + '</button>'; }).join('') + '</div>' : '<div class="pf-note">No boys are in this class yet.</div>') + '</div></section></div>';
    }
    function viewBoy(c, b) {
      var others = classes.filter(function (x) { return x.id !== c.id && x.boys.some(function (y) { return y.id === b.id; }); });
      return crumbs(['<span>' + esc(c.grade) + '</span>', '<button type="button" data-class="' + esc(c.id) + '">' + esc(c.name) + '</button>', '<span aria-current="page">' + esc(boyName(b)) + '</span>']) +
        '<div class="pf-head"><h2>' + esc(boyName(b)) + '</h2><span class="pf-muted">' + esc(c.name + ' · ' + teacherText(c)) + '</span>' + others.map(function (x) { return '<button type="button" class="pf-btn" data-boy="' + esc(b.id) + '" data-in="' + esc(x.id) + '">Also in ' + esc(x.name) + '</button>'; }).join('') + '</div>' +
        '<section class="pf-box"><h3>His reports in ' + esc(c.name) + '</h3>' + toolLinks(c, b.id) + '</section>';
    }
    function missing(text) { return crumbs([]) + '<div class="pf-note bad" role="alert">' + esc(text) + '</div>'; }

    /* ---------- paint ---------- */
    function tabs() {
      return '<div class="pf-tabs"><button type="button" data-go="home"' + (at.reports ? '' : ' aria-current="page"') + '>Classes and students</button><button type="button" id="pfReports" data-go="reports"' + (at.reports ? ' aria-current="page"' : '') + '>School reports</button><span class="sp"></span>' +
        (readOnly || at.reports ? '' : '<a href="principal-watch/index.html" id="pfWatch">Live classes</a><a href="teacher-home.html?classes=1" id="pfTools">Class teacher tools</a>') + '</div>';
    }
    function closeDash() { if (dash) { dash.destroy(); dash = null; } }
    function draw() {
      if (dead) return;
      document.body.classList.add('pf-mode'); drawPick();
      if (!classes) { el.innerHTML = '<div class="pf"><div class="pf-muted" role="status">Loading your classes…</div></div>'; return; }
      if (at.reports) {
        var c0 = find(at.cls);
        if (!dash) {
          el.innerHTML = '<div class="pf">' + tabs() + '<div id="pfDash"></div></div>';
          dash = window.B3PrincipalDashboard.mount({ el: el.querySelector('#pfDash'), db: db, WS: o.WS, user: o.user, access: access, readOnly: readOnly, preview: o.preview, links: linkNodes, cls: c0 ? c0.id : '',
            onClass: function (id) { if (at.reports && (id || '') !== at.cls && (!id || find(id))) { var k = new URL(location.href); at.cls = id || ''; if (id) k.searchParams.set('pc', id); else k.searchParams.delete('pc'); history.replaceState(null, '', k.href); if (id && G() && G().setSite) G().setSite(id); drawPick(); } } });
        } else if (dash.setClass) dash.setClass(c0 ? c0.id : '');
        return;
      }
      closeDash();
      if (find(at.cls)) loadNames(find(at.cls));
      var c = find(at.cls), b = c && at.boy && c.boys.filter(function (x) { return x.id === at.boy; })[0], body;
      if (at.cls && !c) body = missing('That class is not one of your classes.');
      else if (at.boy && !b) body = missing(c && !c.read ? 'The class list of ' + c.name + ' could not be read. Refresh to try again.' : 'That boy is not in ' + (c ? c.name : 'your classes') + '.');
      else body = b ? viewBoy(c, b) : c ? viewClass(c) : viewHome();
      el.innerHTML = '<div class="pf">' + tabs() + (classes.length ? body : '<div class="pf-note">No classes are assigned to you yet.</div>') + '</div>';
      fit();
    }
    function fit() {   // the lists scroll inside their own box, never the page; the strip below is for "Report a bug"
      el.querySelectorAll('.pf-fit').forEach(function (n) { n.style.height = ''; if (window.innerWidth <= 900) return; n.style.height = Math.max(300, window.innerHeight - n.getBoundingClientRect().top - 62) + 'px'; });
    }
    function onClick(e) {
      var t = e.target.closest && e.target.closest('[data-go],[data-class],[data-boy],[data-quick]'); if (!t || !el.contains(t) || t.closest('#pfDash')) return;
      if (t.dataset.go) return go(t.dataset.go === 'reports' ? { reports: true, cls: at.cls } : {});
      if (t.dataset.quick) { go({ quick: t.dataset.quick === at.quick ? '' : t.dataset.quick }); var back = el.querySelector('[data-quick="' + t.dataset.quick + '"]'); if (back) back.focus(); return; }
      if (t.dataset.boy) return go({ cls: t.dataset.in, boy: t.dataset.boy });
      go({ cls: t.dataset.class });
    }
    function onInput(e) {
      if (e.target.id === 'pfClassQ') { qClass = e.target.value; el.querySelector('#pfClasses').innerHTML = classCards(F.searchClasses(classes, qClass)); }
      if (e.target.id === 'pfBoyQ') { qBoy = e.target.value; loadNames(); el.querySelector('#pfBoys').innerHTML = boyResults(); }
    }
    /* A boy whose name is not in the class record: read it once, a few at a time. */
    function loadNames(only) {
      var need = {}, queue;
      (only ? [only] : classes).forEach(function (c) { c.boys.forEach(function (b) { if (!b.name && names[b.id] === undefined) need[b.id] = 1; }); });
      queue = Object.keys(need); if (!queue.length) return;
      queue.forEach(function (id) { names[id] = ''; }); if (!only) namesState = 'loading';
      Promise.all([0, 1, 2, 3, 4, 5].map(function next() { var id = queue.shift(); return id ? get('b3Games/students/' + id + '/profile/name').then(function (n) { names[id] = String(n || '').trim(); return next(); }) : null; })).then(function () {
        namesState = ''; classes.forEach(function (c) { c.boys.forEach(function (b) { if (!b.name && names[b.id]) b.name = names[b.id]; }); });
        if (dead) return;
        var box = el.querySelector('#pfBoys'); if (box) box.innerHTML = boyResults(); else if (!at.reports) draw();
      });
    }
    el.addEventListener('click', onClick); el.addEventListener('input', onInput);
    window.addEventListener('popstate', onPop); window.addEventListener('resize', fit); document.addEventListener('click', onDocClick); document.addEventListener('keydown', onKey);
    var api = {
      destroy: function () { dead = true; closeDash(); pick.remove(); document.body.classList.remove('pf-mode'); el.removeEventListener('click', onClick); el.removeEventListener('input', onInput); window.removeEventListener('popstate', onPop); window.removeEventListener('resize', fit); document.removeEventListener('click', onDocClick); document.removeEventListener('keydown', onKey); el.replaceChildren(); el.__ph = null; },
      setLinks: function (n) { linkNodes = n || []; if (dash) dash.setLinks(linkNodes); }
    };
    el.__ph = api; draw();
    Promise.all(ids.map(function (id) { return get(WSP + '/classes/' + id).then(function (row) { return F.classInfo(id, row, access.supervisedTeachers, nameOf); }); })).then(function (all) {
      if (dead) return;
      classes = all.filter(Boolean); draw();
    });
    return api;
  }
  window.B3PrincipalHome = { mount: mount };
})();
