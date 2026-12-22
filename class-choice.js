/* Teacher Home: one simple choice for the chosen class: Keep to schedule / Locked / Open (class-day.js says what each one means).
   The choice in force is marked, each has one line under it, and a line below says what the class is doing right now and until when.
   It reads the same data the boys' pages read, live, so a change made anywhere else shows here by itself:
   - B3 ET / B3 WT: b3Games/siteSettings classAccess/<id> (their own times are in it too).
   - every other class: b3Games/workspaces/<w>/classes/<id> access + siteEnabled, and its class times (multiplayerCenter .../schedule).
   Saved through B3SiteSettings.setClassChoice (teachers go through the class access server function). */
(function (root) {
  'use strict';
  function schoolNow() { return root.B3SchoolClock ? root.B3SchoolClock.now() : Date.now(); }
  var VALID = /^[A-Za-z0-9_-]{1,100}$/;

  // Builds the three choices inside `host`. opts.classId(): the chosen class ('' or 'all' = nothing shown).
  // opts.readOnly: the owner's "View as teacher" shows the teacher's lock controls exactly as he sees them, but nothing can be pressed.
  function mount(host, opts) {
    opts = opts || {};
    var D = root.B3ClassDay, buttons = {}, doc = root.document;
    var group = doc.createElement('div'); group.className = 'cch'; group.setAttribute('role', 'radiogroup'); group.setAttribute('aria-label', 'When can the boys use the site?');
    D.CHOICES.forEach(function (c) {
      var b = doc.createElement('button'), name = doc.createElement('b'), line = doc.createElement('small');
      b.type = 'button'; b.className = 'cch-one'; b.setAttribute('data-choice', c.id); b.setAttribute('role', 'radio');
      name.textContent = c.icon + ' ' + c.name; line.textContent = c.line;
      b.append(name, line);
      b.addEventListener('click', function () { choose(c.id); });
      buttons[c.id] = b; group.appendChild(b);
    });
    var foot = doc.createElement('p'); foot.className = 'cch-now';
    var now = doc.createElement('span'); now.id = 'classChoiceNow'; now.setAttribute('role', 'status'); now.setAttribute('aria-live', 'polite');
    var times = doc.createElement('a'); times.id = 'classChoiceTimes'; times.textContent = 'Class times';
    // The class's one switch (during class: only the games, or the whole site), and "Close until recess".
    var whole = doc.createElement('label'), wholeBox = doc.createElement('input'), recess = doc.createElement('button');
    whole.className = 'cch-whole'; wholeBox.type = 'checkbox'; wholeBox.id = 'classWholeSite';
    whole.append(wholeBox, 'During class, close the whole site (not just games)');
    recess.type = 'button'; recess.id = 'classUntilRecess'; recess.className = 'cch-recess'; recess.textContent = '🔒 Close until recess';
    wholeBox.addEventListener('change', function () {
      var on = wholeBox.checked; if (!usable()) { paint(); return; }
      store('whole', function (id) { return root.B3SiteSettings.setClassWholeSite(id, on); }, on);
    });
    recess.addEventListener('click', function () { if (usable()) store('locked', function (id) { return root.B3SiteSettings.setClassChoice(id, 'locked', 'recess'); }); });
    foot.append(now, recess, whole, times);
    host.append(group, foot);
    // While the new lock is on, these do nothing for the boys: one line says what is open instead (shared/open-now-line.js).
    var openNow = root.B3OpenNowLine && opts.openNowHref ? root.B3OpenNowLine.mount(host, opts.openNowHref) : null, replaced = false;

    var classId = '', settings = null, rec = {}, got = {}, stops = [], busy = '', wanted = false, alive = true, failedUntil = 0;

    function ws() { return root.B3SiteSettings.workspaceId || 'b3-2026'; }
    function ready() { return !!(root.firebase && root.firebase.auth && root.firebase.auth().currentUser && root.B3SiteSettings); }
    function listen(leaf, path) {
      var ref = root.firebase.database().ref(path);
      var answer = function (value) { rec[leaf] = value; got[leaf] = true; paint(); };
      var fn = ref.on('value', function (snap) { answer(snap.val()); }, function () { answer(null); });
      stops.push(function () { ref.off('value', fn); });
    }
    function watch(id) {
      stops.splice(0).forEach(function (stop) { try { stop(); } catch (e) { /* already gone */ } });
      settings = null; rec = {}; got = {}; busy = ''; failedUntil = 0;
      if (!id) return;
      stops.push(root.B3SiteSettings.subscribe(function (s) { settings = s; paint(); }));
      if (D.isB3(id)) return;
      listen('access', 'b3Games/workspaces/' + ws() + '/classes/' + id + '/access');
      listen('siteEnabled', 'b3Games/workspaces/' + ws() + '/classes/' + id + '/siteEnabled');
      listen('schedule', 'multiplayerCenter/workspaces/' + ws() + '/classes/' + id + '/schedule');
    }
    function known() { return !!settings && (D.isB3(classId) || (got.access && got.siteEnabled && got.schedule)); }
    function current() { return D.status({ classId: classId, settings: settings, access: rec.access, siteEnabled: rec.siteEnabled, schedule: rec.schedule }, schoolNow()); }
    function paint() {
      if (!alive) return;
      host.hidden = !classId; host.classList.toggle('hidden', !classId);
      replaced = !!openNow && openNow.paint(classId);
      group.hidden = foot.hidden = replaced;
      if (!classId) return;
      if (replaced) { host.removeAttribute('data-state'); host.removeAttribute('title'); return; }
      var st = known() ? current() : null, at = schoolNow(), shown = (busy !== 'whole' && busy) || (st ? st.choice : '');
      D.CHOICES.forEach(function (c) {
        var b = buttons[c.id], on = shown === c.id;
        b.setAttribute('aria-checked', String(on)); b.disabled = opts.readOnly || !st || !!busy || st.reason === 'emergency';
        b.tabIndex = on || !shown ? 0 : -1;
      });
      host.setAttribute('data-state', !st ? 'loading' : st.open ? 'open' : 'closed');
      var text = !st ? 'Checking…' : busy ? 'Saving…' : at < failedUntil ? 'That did not save. Please try again.' : D.words(st, at);
      if (now.textContent !== text) now.textContent = text;
      now.className = at < failedUntil && !busy ? 'bad' : '';
      whole.hidden = recess.hidden = !st || !st.times;   // without class times there is no class and no recess
      wholeBox.disabled = recess.disabled = opts.readOnly || !st || !!busy || st.reason === 'emergency';
      if (opts.readOnly) host.title = 'View only: this is what the teacher sees. Only he can change it.';
      wholeBox.checked = busy === 'whole' ? wanted : !!st && st.wholeSite;
      times.href = opts.timesHref ? opts.timesHref(classId) : 'class-schedule.html?class=' + encodeURIComponent(classId);
      times.textContent = st && !st.times && !st.unused ? 'Set class times' : 'Class times';
    }
    function usable() { return !opts.readOnly && !busy && !!classId && known() && !replaced; }
    function store(what, write, value) {
      var id = classId;
      busy = what; wanted = value === true; failedUntil = 0; paint();
      write(id).then(function () { if (id === classId) { busy = ''; paint(); } }, function (e) {
        console.warn('The class choice did not save', e);
        if (id === classId) { busy = ''; failedUntil = schoolNow() + 6000; paint(); }
      });
    }
    function choose(choice) {
      if (!usable()) return;
      var st = current();
      // Pressing the choice that is already on again renews it ("Locked" until the next class time from now), except for the schedule.
      if (choice === 'auto' && st.choice === 'auto' && st.reason !== 'timed') return;
      store(choice, function (id) { return root.B3SiteSettings.setClassChoice(id, choice); });
    }
    // Arrow keys move between the three, as in any radio group; Space or Enter chooses.
    group.addEventListener('keydown', function (e) {
      var step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      var ids = D.CHOICES.map(function (c) { return c.id; }), i = ids.indexOf(String(doc.activeElement && doc.activeElement.getAttribute('data-choice')));
      if (i < 0) return;
      e.preventDefault(); buttons[ids[(i + step + ids.length) % ids.length]].focus();
    });

    function sync() {
      if (!alive) return;
      var id = '';
      try { id = ready() ? String((opts.classId && opts.classId()) || '') : ''; } catch (e) { id = ''; }
      if (!VALID.test(id) || id === 'all') id = '';
      if (id !== classId) { classId = id; watch(id); }
      paint();
    }
    function later() { setTimeout(sync, 0); }
    root.addEventListener('b3-class-changed', later);
    root.addEventListener('b3-teacher-one-lock', later);
    var timer = setInterval(sync, 1000);   // sign-in finishing, the class picker, and a class time starting or ending show within a second
    sync();
    return { readOnly: !!opts.readOnly, refresh: sync, destroy: function () { alive = false; clearInterval(timer); root.removeEventListener('b3-class-changed', later); root.removeEventListener('b3-teacher-one-lock', later); watch(''); host.replaceChildren(); } };
  }

  var api = { mount: mount };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.B3ClassChoice = api;
})(typeof window !== 'undefined' ? window : globalThis);
