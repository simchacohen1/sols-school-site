/* Class times (class-schedule.html): the days and times each class meets. One screen: the classes on the left (the ones with no
   times yet are named first), the chosen class's week on the right.
   Who sees which classes: a teacher or principal sees the classes of their own account, the owner and admins see every class. The
   database rules decide who may really save. Class names only: no student is ever read here.
   These times ARE the class's schedule: closed during them, open in the breaks and after (class-day.js). Saved in one place per class:
   B3 ET / WT in b3Games/siteSettings classAccess/<et|wt>/lockWindows (up to 6 a day, through B3SiteSettings.updateClassLockWindows),
   every other class in multiplayerCenter/workspaces/<w>/classes/<c>/schedule (class-schedule.js, up to 6 a day too). */
(function () {
  'use strict';
  var S = window.B3ClassSchedule, D = window.B3ClassDay, M = window.B3MasterSchedule;
  var params = new URLSearchParams(location.search);
  var embedded = params.get('embedded') === '1';
  if (embedded) document.body.classList.add('embedded');
  var $ = function (id) { return document.getElementById(id); };
  var say = function (text, bad) { var s = $('status'); s.textContent = text; s.className = bad ? 'bad' : ''; };
  var VALID = /^[A-Za-z0-9_-]{1,100}$/;
  var db = null, wid = params.get('workspace') || 'b3-2026', cid = '', draft = { days: {} };
  var classes = [];            // [{ id, name, state: 'loading'|'times'|'none'|'hidden', schedule }]
  var tab = 'all', dirty = false, ready = false, saving = false;
  var ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  var perDay = function () { return S.MAX_PER_DAY; };   // 6 a day for every class
  // B3's times come from the site settings, in the same { days } shape as every other class.
  var timesFrom = function (id, value) { if (!D.isB3(id)) return value; var access = {}; access[id] = value; return { days: D.timesOf(id, { settings: { classAccess: access } }) }; };
  var path = function (id) { return D.isB3(id) ? 'b3Games/siteSettings/classAccess/' + id : 'multiplayerCenter/workspaces/' + wid + '/classes/' + id + '/schedule'; };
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
    explain();
    $('masterRow').hidden = D.isB3(id);   // B3 ET and B3 WT keep their own times (owner, 16 Dec 2026)
    masterFor(c); show(c, true); drawList();
  }
  // This page only sets WHEN the class meets. While the new lock is on, what is open in those times is on the Weekly schedule
  // (one-lock.html), so the old words about "Keep to schedule" would be wrong then (shared/one-lock-door.js).
  var door = window.B3OneLockDoor && window.B3OneLockClient ? window.B3OneLockDoor.create({ token: function () { var u = firebase.auth().currentUser; return u ? u.getIdToken() : ''; }, onChange: function () { explain(); } }) : null;
  var newLock = function () { return door && cid ? door.mode(cid) : 'off'; };
  function explain() {
    var id = cid, mode = newLock();
    $('lockPageLine').hidden = mode !== 'on';
    $('lockPageLink').href = 'one-lock.html?class=' + encodeURIComponent(id) + '&page=plan';
    if (embedded) $('lockPageLink').target = '_top';
    if (mode !== 'off') { $('explain').textContent = 'When this class meets, New York time, up to ' + perDay(id) + ' times a day.' + (mode === 'on' ? ' This page sets only the times.' : ''); return; }
    $('explain').textContent = 'When this class is in class, New York time, up to ' + perDay(id) + ' times a day. On “Keep to schedule” its boys’ games are closed during these times and open again at recess. In the evening, before school and on days off everything is open unless you close it. A boy in two classes follows the one that is in class.';
  }
  // What is saved for the chosen class, unless something is being typed.
  function show(c, force) {
    if (!force && (dirty || saving)) return;
    ready = c.state === 'times' || c.state === 'none';
    draft = S.toDraft(c.schedule, perDay(c.id));
    render();
    if (c.state === 'hidden') say('This class’s times can’t be shown yet, so they can’t be changed here. Ask the owner.', true);
    else if (c.state === 'loading') say('Loading…');
    else if ($('status').textContent === 'Loading…') say('');
  }

  // ---------- the Master Schedule (master-schedule.js): fills in the week below; nothing is saved before "Save times" ----------
  function option(value, text) { var o = document.createElement('option'); o.value = value; o.textContent = text; return o; }
  function masterFor(c) {
    var found = M.suggest(c.name), pick = $('masterClass');
    pick.textContent = '';
    pick.appendChild(option('', 'Pick one'));
    Object.keys(M.CLASSES).forEach(function (key) { pick.appendChild(option(key, M.CLASSES[key].name)); });
    pick.value = found ? found.key : '';
    masterParts(found && found.part);
  }
  function masterParts(wanted) {
    var parts = M.partsOf($('masterClass').value, perDay(cid)), pick = $('masterPart');
    pick.textContent = '';
    parts.forEach(function (p) { pick.appendChild(option(p.id, p.name)); });
    pick.value = (parts.filter(function (p) { return p.id === wanted; })[0] || parts[0] || { id: '' }).id;
    masterState();
  }
  function plain(days) { return JSON.stringify(ORDER.map(function (d) { return (days[d] || []).map(function (w) { return w.start + '-' + w.end; }); })); }
  function masterState() {
    var key = $('masterClass').value, times = M.timesOf(key, $('masterPart').value), same = !!key && plain(times) === plain(draft.days);
    $('masterPart').hidden = !key;
    $('masterFill').disabled = !ready || saving || !key || same;
    $('masterFill').textContent = same ? '✓ Filled in' : 'Fill in these times';
  }
  $('masterClass').addEventListener('change', function () { masterParts($('masterPart').value); });
  $('masterPart').addEventListener('change', masterState);
  $('masterFill').addEventListener('click', function () {
    if (!ready || saving || !$('masterClass').value) return;
    draft.days = M.timesOf($('masterClass').value, $('masterPart').value);
    changed(); render(); say('Not saved yet. Check the times, then press “Save times”.');
  });

  // ---------- the week ----------
  function render() {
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
      if (list.length < perDay(cid)) {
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
    var bad = S.problem(draft, perDay(cid)), line = $('now');
    line.className = bad ? 'bad' : '';
    line.textContent = bad || S.summary(draft, perDay(cid));
    masterState();
  }
  // Saves one class's times where that class keeps them; no times at all = nothing to keep. Gives back what is saved now.
  function store(id) {
    if (!D.isB3(id)) { var now = classOf(id), value = S.toRecord(draft, D.follows(id, now && now.schedule)); return (value ? db.ref(path(id)).set(value) : db.ref(path(id)).remove()).then(function () { return value; }); }
    var week = {};
    S.DAYS.forEach(function (day) { week[day] = (draft.days[day] || []).map(function (w) { return { start: w.start, end: w.end }; }); });
    return signedIn().then(function () { return window.B3SiteSettings.updateClassLockWindows(id, week); }).then(function () { return { days: week }; });
  }
  // site-settings.js works out by itself who is signed in; a save waits for that.
  function signedIn() {
    return new Promise(function (ok, no) {
      var tries = 0;
      (function look() { if (window.B3SiteSettings && window.B3SiteSettings.getCurrentAccess().authorized) ok(); else if (++tries > 40) no(new Error('permission')); else setTimeout(look, 250); })();
    });
  }
  $('save').addEventListener('click', function () {
    if (!ready || saving) { say('One moment, still finding your class.', true); return; }
    var bad = S.problem(draft, perDay(cid)), id = cid, saved;
    if (bad) { say(bad, true); return; }
    if (!VALID.test(id)) { say('Choose a class first.', true); return; }
    saving = true; $('save').disabled = true; say('Saving…');
    // What is typed while it saves stays unsaved: "dirty" is cleared now and set again by the next change.
    dirty = false;
    try { saved = store(id); } catch (e) { saved = Promise.reject(e); }
    saved.then(function (value) {
      saving = false;
      var c = classOf(id); if (c) { c.schedule = value; c.state = hasTimes(value) ? 'times' : 'none'; }
      drawList();
      if (id === cid) { $('save').disabled = !dirty; masterState(); say('Saved.' + (newLock() === 'off' && value && !D.isB3(id) && !D.follows(id, value) ? ' Not in use yet: choose Keep to schedule on Teacher Home.' : '')); }
    }, function (e) {
      saving = false;
      if (id !== cid) return;
      dirty = true; $('save').disabled = false; masterState();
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
          c.schedule = timesFrom(c.id, snap.val()); c.state = hasTimes(c.schedule) ? 'times' : 'none';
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
