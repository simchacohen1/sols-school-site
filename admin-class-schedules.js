/* Admin > Activities: the owner sets each class's meeting days and times (New York time). Pick a class, then the same editor the
   class's teacher uses (class-schedule.html) opens below it. During its times a class is closed to its boys, in the breaks it is open (class-day.js).
   Owner only: the database rules decide who may write multiplayerCenter/workspaces/<w>/classes/<c>/schedule. */
(function (root) {
  'use strict';
  function mount(doc, db, workspaceId) {
    var host = doc && doc.getElementById('admin-section-activities');
    if (!host || doc.getElementById('classSchedulesCard')) return;
    var wid = workspaceId || 'b3-2026';
    var card = doc.createElement('div');
    card.id = 'classSchedulesCard';
    card.style.cssText = 'margin:14px 0;padding:10px 12px;border:1px solid #cbd5e1;border-radius:14px;background:#f8fafc';
    var h = doc.createElement('h3');
    h.textContent = 'Class times';
    h.style.margin = '0 0 4px';
    var help = doc.createElement('p');
    help.className = 'admin-message';
    help.textContent = 'Set the days and times each class is in class (New York time): closed during class, open in the breaks. Each teacher can also set their own classes’ times from Teacher Home. To see which classes have no times yet, ';
    var all = doc.createElement('a');
    all.href = 'class-schedule.html'; all.target = '_top'; all.textContent = 'open Class times';
    help.appendChild(all);
    var select = doc.createElement('select');
    select.id = 'classSchedulesPick';
    select.setAttribute('aria-label', 'Class');
    var first = doc.createElement('option'); first.value = ''; first.textContent = 'Choose a class…'; select.appendChild(first);
    var frame = doc.createElement('iframe');
    frame.id = 'classSchedulesFrame';
    frame.title = 'Class schedule';
    frame.style.cssText = 'display:none;width:100%;height:min(420px,56vh);margin-top:8px;border:1px solid #cbd5e1;border-radius:10px;background:#f1f5f9';
    select.addEventListener('change', function () {
      if (!select.value) { frame.style.display = 'none'; frame.removeAttribute('src'); return; }
      frame.src = 'class-schedule.html?embedded=1&workspace=' + encodeURIComponent(wid) + '&class=' + encodeURIComponent(select.value);
      frame.style.display = 'block';
    });
    card.append(h, help, select, frame);
    host.insertBefore(card, host.firstChild);
    db.ref('b3Games/workspaces/' + wid + '/classes').once('value').then(function (snap) {
      var classes = snap.val() || {};
      Object.keys(classes).filter(function (id) { return classes[id] && classes[id].active !== false; })
        .sort(function (a, b) { return String(classes[a].name || a).localeCompare(String(classes[b].name || b)); })
        .forEach(function (id) {
          var o = doc.createElement('option'); o.value = id;
          o.textContent = id === 'et' ? 'B3 ET' : id === 'wt' ? 'B3 WT' : String(classes[id].name || id).slice(0, 60);
          select.appendChild(o);
        });
    }).catch(function () { help.textContent += ' (Could not load the class list.)'; });
  }
  root.B3AdminClassSchedules = { mount: mount };
})(typeof window !== 'undefined' ? window : this);
