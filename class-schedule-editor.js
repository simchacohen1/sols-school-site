/* Class schedule editor (class-schedule.html). One class: the owner (any class, from Admin) or the class's own teacher.
   Saves multiplayerCenter/workspaces/<w>/classes/<c>/schedule, see class-schedule.js for the data and the rules it follows. */
(function () {
  'use strict';
  var S = window.B3ClassSchedule;
  var params = new URLSearchParams(location.search);
  if (params.get('embedded') === '1') document.body.classList.add('embedded');
  var $ = function (id) { return document.getElementById(id); };
  var say = function (text, bad) { var s = $('status'); s.textContent = text; s.className = bad ? 'bad' : ''; };
  var db = null, wid = params.get('workspace') || 'b3-2026', cid = '', className = '', draft = { enabled: false, days: {} };
  var ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  var path = function () { return 'multiplayerCenter/workspaces/' + wid + '/classes/' + cid + '/schedule'; };

  function render() {
    $('enabled').checked = draft.enabled === true;
    $('box').classList.toggle('off', draft.enabled !== true);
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
        del.addEventListener('click', function () { list.splice(i, 1); if (!list.length) delete draft.days[day]; render(); changed(); });
        slot.append(from, document.createTextNode(' to '), to, del);
        cell.appendChild(slot);
      });
      if (list.length < 3) {
        var add = document.createElement('button'); add.type = 'button'; add.className = 'small'; add.textContent = list.length ? '＋ Another time' : '＋ Add a time';
        add.setAttribute('aria-label', 'Add a meeting on ' + S.DAY_NAMES[day]);
        add.addEventListener('click', function () { (draft.days[day] = draft.days[day] || []).push({ start: '13:00', end: '14:00' }); render(); changed(); });
        cell.appendChild(add);
      }
      tr.append(name, cell); rows.appendChild(tr);
    });
    preview();
  }
  var dirty = false, ready = false; // Save works only once the class is known (the page can be edited a moment before that)
  function changed() { dirty = true; $('save').disabled = !ready; say(''); preview(); }
  function preview() {
    var bad = S.problem(draft), line = $('now');
    if (bad) { line.textContent = bad; return; }
    var record = S.toRecord(draft);
    line.textContent = (record ? S.summary(record) : S.summary(null)) + (draft.enabled ? '' : (record ? ' (saved but switched off)' : ''));
  }
  $('enabled').addEventListener('change', function () { draft.enabled = $('enabled').checked; render(); changed(); });
  $('save').addEventListener('click', function () {
    if (!ready) { say('One moment, still finding your class.', true); return; }
    var bad = S.problem(draft);
    if (bad) { say(bad, true); return; }
    var record;
    try { record = S.toRecord(draft); } catch (e) { say(e.message, true); return; }
    $('save').disabled = true; say('Saving…');
    var op = record ? db.ref(path()).set(record) : db.ref(path()).remove();
    op.then(function () { dirty = false; say('Saved. Boys see it within a few seconds.'); })
      .catch(function (e) { $('save').disabled = false; say('Could not save. ' + (e && e.code === 'PERMISSION_DENIED' ? 'You do not have permission to change this class.' : 'Try again.'), true); });
  });

  function start(user) {
    var sessionId = '';
    try { sessionId = String(sessionStorage.getItem('b3Games_studentId') || '').trim(); } catch (e) {}
    window.B3MultiplayerIdentity.resolve(db, user, params.get('class') || params.get('classId') || '', sessionId).then(function (info) {
      if (info.role !== 'teacher') { say('Only teachers can change a class schedule.', true); return; }
      wid = info.workspaceId || wid; cid = String(info.classId || params.get('class') || params.get('classId') || ''); className = info.className || '';
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(cid)) { say('Could not tell which class this is. Open this page from your teacher home.', true); return; }
      ready = true; if (dirty) $('save').disabled = false;
      $('title').textContent = 'Class schedule · ' + (className || cid);
      $('back').href = 'multiplayer/index.html?classId=' + encodeURIComponent(cid);
      db.ref(path()).on('value', function (snap) {
        if (dirty) return; // never overwrite what is being typed
        draft = S.toDraft(snap.val()); render();
        $('save').disabled = true;
      }, function () { say('Could not read this class’s schedule.', true); });
    }).catch(function () { say('Could not find your class. Open this page from your teacher home.', true); });
  }

  if (!window.firebase || !window.B3_FIREBASE_CONFIG) { say('Sign in on Fun Torah Tools first.', true); return; }
  if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
  db = firebase.database();
  render();
  firebase.auth().onAuthStateChanged(function (user) { if (!user) { say('Please sign in on Fun Torah Tools first.', true); return; } start(user); });
})();
