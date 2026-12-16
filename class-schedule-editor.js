/* Class times (class-schedule.html): the days and times each class meets. One screen: the classes on the left (the ones with no
   times yet are named first), the chosen class's week on the right.
   Who sees which classes: a teacher or principal sees the classes of their own account, the owner and admins see every class. The
   database rules decide who may really save. Class names only: no student is ever read here.
   Saves multiplayerCenter/workspaces/<w>/classes/<c>/schedule (class-schedule.js has the shape and the rules it follows):
   days = when the class meets; enabled = "also close the class outside these times". */
(function () {
  'use strict';
  var S = window.B3ClassSchedule;
  var params = new URLSearchParams(location.search);
  var embedded = params.get('embedded') === '1';
  if (embedded) document.body.classList.add('embedded');
  var $ = function (id) { return document.getElementById(id); };
  var say = function (text, bad) { var s = $('status'); s.textContent = text; s.className = bad ? 'bad' : ''; };
  var VALID = /^[A-Za-z0-9_-]{1,100}$/;
  var db = null, wid = params.get('workspace') || 'b3-2026', cid = '', draft = { enabled: false, days: {} };
  var classes = [];            // [{ id, name, state: 'loading'|'times'|'none'|'hidden', schedule }]
  var tab = 'all', dirty = false, ready = false, saving = false;
  var ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  var path = function (id) { return 'multiplayerCenter/workspaces/' + wid + '/classes/' + id + '/schedule'; };
  var hasTimes = function (schedule) { return Object.keys(S.toDraft(schedule).days).length > 0; };
  var classOf = function (id) { return classes.filter(function (c) { return c.id === id; })[0] || null; };
  var label = function (id, name) { return id === 'et' ? 'B3 ET' : id === 'wt' ? 'B3 WT' : String(name || id).slice(0, 60); };

  // ---------- the classes ----------
  function shortDays(schedule) {
    var days = S.toDraft(schedule).days;
    return ORDER.filter(function (d) { return days[d]; }).map(function (d) { return S.DAY_NAMES[d].slice(0, 3); }).join(', ');
  }
  function drawList() {
    var none = classes.filter(function (c) { return c.state === 'none'; }), box = $('list'), find = $('find').value.trim().toLowerCase();
    var loading = classes.some(function (c) { return c.state === 'loading'; });
    $('tabMissing').textContent = 'No times yet (' + none.length + ')';
    $('tabAll').textContent = 'All classes (' + classes.length + ')';
    $('tabMissing').setAttribute('aria-pressed', String(tab === 'missing')); $('tabAll').setAttribute('aria-pressed', String(tab === 'all'));
    $('find').hidden = classes.length < 10;
    $('missing').textContent = loading || !classes.length ? '' : none.length ? 'No times yet: ' + none.map(function (c) { return c.name; }).join(', ') : 'Every class you can see has its times.';
    $('missing').title = $('missing').textContent;
    var rows = (tab === 'missing' ? none : classes).filter(function (c) { return !find || c.name.toLowerCase().indexOf(find) >= 0; });
    box.textContent = '';
    rows.forEach(function (c) {
      var b = document.createElement('button'), name = document.createElement('b'), sub = document.createElement('small');
      b.type = 'button'; b.dataset.classId = c.id; b.className = c.state;
      if (c.id === cid) b.setAttribute('aria-current', 'true');
      name.textContent = c.name;
      sub.textContent = c.state === 'loading' ? 'Checking…' : c.state === 'hidden' ? 'Not available yet' : c.state === 'none' ? 'No times yet' : shortDays(c.schedule);
      b.append(name, sub);
      b.addEventListener('click', function () { if (c.id !== cid && (!dirty || confirm('Leave without saving the changes to this class?'))) choose(c.id); });
      box.appendChild(b);
    });
    if (!rows.length) { var p = document.createElement('p'); p.textContent = loading ? 'Loading…' : tab === 'missing' && !find ? 'All of your classes have their times.' : 'No class found.'; box.appendChild(p); }
  }
  $('tabMissing').addEventListener('click', function () { tab = 'missing'; drawList(); });
  $('tabAll').addEventListener('click', function () { tab = 'all'; drawList(); });
  $('find').addEventListener('input', drawList);

  function choose(id) {
    var c = classOf(id);
    if (!c) return;
    cid = id; dirty = false; say('');
    $('title').textContent = 'Class times · ' + c.name;
    show(c, true); drawList();
  }
  // What is saved for the chosen class, unless something is being typed.
  function show(c, force) {
    if (!force && (dirty || saving)) return;
    ready = c.state === 'times' || c.state === 'none';
    draft = S.toDraft(c.schedule);
    render();
    if (c.state === 'hidden') say('This class’s times can’t be shown yet, so they can’t be changed here. Ask the owner.', true);
    else if (c.state === 'loading') say('Loading…');
    else if ($('status').textContent === 'Loading…') say('');
  }

  // ---------- the week ----------
  function render() {
    $('enabled').checked = draft.enabled === true;
    $('enabled').disabled = !ready;
    $('save').disabled = !ready || !dirty || saving;
    var rows = $('rows');
    rows.textContent = '';
    ORDER.forEach(function (day) {
      var tr = document.createElement('tr'), name = document.createElement('td'), cell = document.createElement('td');
      name.className = 'day'; name.textContent = S.DAY_NAMES[day];
      var list = draft.days[day] || [];
      list.forEach(function (w, i) {
        var slot = document.createElement('span'); slot.className = 'slot';
        var from = document.createElement('input'), to = document.createElement('input'), del = document.createElement('button');
        from.type = to.type = 'time'; from.value = w.start || ''; to.value = w.end || '';
        from.setAttribute('aria-label', S.DAY_NAMES[day] + ' meeting ' + (i + 1) + ' starts'); to.setAttribute('aria-label', S.DAY_NAMES[day] + ' meeting ' + (i + 1) + ' ends');
        from.addEventListener('input', function () { w.start = from.value; changed(); });
        to.addEventListener('input', function () { w.end = to.value; changed(); });
        del.type = 'button'; del.className = 'small grey'; del.textContent = '✕'; del.setAttribute('aria-label', 'Remove this meeting');
        del.addEventListener('click', function () { list.splice(i, 1); if (!list.length) delete draft.days[day]; changed(); render(); });
        slot.append(from, document.createTextNode(' to '), to, del);
        cell.appendChild(slot);
      });
      if (list.length < 3) {
        var add = document.createElement('button'); add.type = 'button'; add.className = 'small' + (list.length ? ' light' : ''); add.textContent = list.length ? '＋ Another' : '＋ Add a time';
        add.disabled = !ready;
        add.setAttribute('aria-label', 'Add a meeting on ' + S.DAY_NAMES[day]);
        add.addEventListener('click', function () { (draft.days[day] = draft.days[day] || []).push(list.length ? { start: '', end: '' } : { start: '13:00', end: '14:00' }); changed(); render(); });
        cell.appendChild(add);
      }
      if (day === 'mon' && list.length) {
        var copy = document.createElement('button'); copy.type = 'button'; copy.id = 'copyMonday'; copy.className = 'small light'; copy.style.marginLeft = '8px'; copy.textContent = 'Same for Tue, Wed, Thu';
        copy.addEventListener('click', function () { ['tue', 'wed', 'thu'].forEach(function (d) { draft.days[d] = list.map(function (w) { return { start: w.start, end: w.end }; }); }); changed(); render(); });
        cell.appendChild(copy);
      }
      tr.append(name, cell); rows.appendChild(tr);
    });
    preview();
  }
  function changed() { dirty = true; $('save').disabled = !ready || saving; say(''); preview(); }
  function preview() {
    var bad = S.problem(draft), line = $('now'), any = Object.keys(draft.days).length > 0;
    line.className = bad ? 'bad' : '';
    line.textContent = bad || (!any ? 'No times yet for this class.' : S.summary({ enabled: true, days: draft.days }));
  }
  // No times at all = nothing to keep (never a class that is "closed all week" because the box was ticked with no times).
  function record() { return Object.keys(draft.days).length ? S.toRecord(draft) : null; }
  $('enabled').addEventListener('change', function () { draft.enabled = $('enabled').checked; changed(); });
  $('save').addEventListener('click', function () {
    if (!ready || saving) { say('One moment, still finding your class.', true); return; }
    var bad = S.problem(draft), id = cid, value;
    if (bad) { say(bad, true); return; }
    try { value = record(); } catch (e) { say(e.message, true); return; }
    if (!VALID.test(id)) { say('Choose a class first.', true); return; }
    saving = true; $('save').disabled = true; say('Saving…');
    // What is typed while it saves stays unsaved: "dirty" is cleared now and set again by the next change.
    dirty = false;
    (value ? db.ref(path(id)).set(value) : db.ref(path(id)).remove()).then(function () {
      saving = false;
      var c = classOf(id); if (c) { c.schedule = value; c.state = value ? 'times' : 'none'; }
      drawList();
      if (id === cid) { $('save').disabled = !dirty; say('Saved.'); }
    }, function (e) {
      saving = false;
      if (id !== cid) return;
      dirty = true; $('save').disabled = false;
      say('Could not save. ' + (/permission/i.test(String(e && (e.code || e.message))) ? 'Your account cannot change this class’s times yet.' : 'Try again.'), true);
    });
  });
  window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- who is here and which classes ----------
  function value(p) { return db.ref(p).once('value').then(function (s) { return s.val(); }); }
  // Only the ids, never the whole class records (those hold the students).
  function allClassIds(user) {
    return user.getIdToken().then(function (token) {
      return fetch(String(window.B3_FIREBASE_CONFIG.databaseURL).replace(/\/$/, '') + '/b3Games/workspaces/' + encodeURIComponent(wid) + '/classes.json?shallow=true&auth=' + encodeURIComponent(token));
    }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (ids) { return Object.keys(ids || {}); });
  }
  // The class picked for the whole site (class-confirm-gate.js), else the first class with no times, else the first one.
  function siteClass(uid) { try { return sessionStorage.getItem('b3PeekClass') || localStorage.getItem('b3TeacherClass:' + uid) || localStorage.getItem('b3TeacherClass:*') || ''; } catch (e) { return ''; } }

  async function start(user) {
    var token = await user.getIdTokenResult(), claims = token && token.claims || {};
    if (claims.b3StudentId) { say('Only teachers can change class times.', true); $('list').textContent = ''; return; }
    var rows = await Promise.all([value('b3Games/workspaces/' + wid + '/teachers/' + user.uid), value('b3Games/admins/' + user.uid).catch(function () { return null; })]);
    var teacher = rows[0], admin = rows[1], everyClass = !!(admin && admin.active !== false), ids;
    if (everyClass) ids = await allClassIds(user);
    else if (teacher && teacher.active === true) ids = Object.keys(teacher.classIds || {}).filter(function (id) { return teacher.classIds[id] === true; });
    else { say('Please sign in with your teacher account.', true); $('list').textContent = ''; return; }
    var asked = params.get('class') || params.get('classId') || '';
    ids = ids.filter(function (id) { return VALID.test(id) && (!embedded || id === asked); });
    var found = await Promise.all(ids.map(function (id) {
      var base = 'b3Games/workspaces/' + wid + '/classes/' + id;
      return Promise.all([value(base + '/name'), value(base + '/active')]).then(function (r) { return r[1] === false ? null : { id: id, name: label(id, r[0]), state: 'loading', schedule: null }; }, function () { return null; });
    }));
    classes = found.filter(Boolean).sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); });
    if (!classes.length) { $('list').textContent = ''; say('No class was found for this account.', true); return; }
    drawList();
    await Promise.all(classes.map(function (c) {
      return new Promise(function (done) {
        db.ref(path(c.id)).on('value', function (snap) {
          c.schedule = snap.val(); c.state = hasTimes(c.schedule) ? 'times' : 'none';
          drawList(); if (c.id === cid) show(c); done();
        }, function () { c.state = 'hidden'; drawList(); if (c.id === cid) show(c); done(); });
      });
    }));
    if (cid) return;
    var none = classes.filter(function (c) { return c.state === 'none'; });
    if (none.length && classes.length > 10) tab = 'missing';
    var wanted = [asked, siteClass(user.uid), (none[0] || classes[0]).id].filter(classOf)[0];
    choose(wanted);
  }

  if (!window.firebase || !window.B3_FIREBASE_CONFIG) { say('Sign in on Fun Torah Tools first.', true); return; }
  if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
  db = firebase.database();
  render();
  var begun = false;
  firebase.auth().onAuthStateChanged(function (user) {
    if (!user) { say('Please sign in on Fun Torah Tools first.', true); $('list').textContent = ''; return; }
    if (begun) return; begun = true;
    start(user).catch(function () { begun = false; say('Could not load your classes. Check your internet and open this page again.', true); $('list').textContent = ''; });
  });
})();
