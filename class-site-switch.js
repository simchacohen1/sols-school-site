/* Teacher Home: the big "Boys can use the site: ON / OFF" switch on the class bar.
   One tap locks or unlocks the selected class right away (no pop-up). It shows the class's real state live (green ON / red OFF)
   from the SAME data the 🔒 "What can the boys use?" lock banner and Class Access use, so they always agree:
   - B3 ET / B3 WT: b3Games/siteSettings classAccess/<id> (mode auto/open/locked, openUntil, lockWindows), saved through
     B3SiteSettings.updateClassMode (teachers go through the class access server function, like the lock banner).
   - Every other class: b3Games/workspaces/<w>/classes/<id> access/mode, siteEnabled, access/openUntil (the class lock the boys'
     gate checks), saved with the server's "platform" action for teachers (the owner writes it directly, like Class Access).
   The pure parts (state(), etwtModeFor()) have no page or network, so tests can run them. */
(function (root) {
  'use strict';
  // The school's clock (school-clock.js, the server's time), never this computer's own clock.
  function schoolNow() { return root.B3SchoolClock ? root.B3SchoolClock.now() : Date.now(); }
  var VALID = /^[A-Za-z0-9_-]{1,100}$/;
  function isEtWt(id) { return id === 'et' || id === 'wt'; }

  // The state of one class right now: { open, reason, until }.
  // reason: 'site-off' (school-wide emergency lock), 'locked-manual', 'locked-schedule', 'timed-open', 'open', 'open-schedule',
  // 'closed-schedule' (outside its class schedule), 'unknown'.
  // input: { classId, settings (site settings), access, siteEnabled (the class record's own leaves), schedule (optional) }.
  function state(input, now) {
    now = now || schoolNow();
    var id = input && input.classId, settings = (input && input.settings) || null;
    var out;
    if (isEtWt(id)) {
      var core = root.B3ClassLockBar;
      if (!settings || !core) return { open: false, reason: 'unknown', until: 0 };
      var s = core.summarize(settings, id, now);
      out = { open: !!s.open, reason: s.state === 'locked-schedule' || s.state === 'locked-manual' || s.state === 'timed-open' || s.state === 'open' || s.state === 'open-schedule' || s.state === 'site-off' ? s.state : 'unknown', until: Number(s.until) || 0 };
      if (s.state === 'unknown') out.open = false;
    } else {
      if (settings && settings.siteEnabled === false) return { open: false, reason: 'site-off', until: 0 };
      var access = (input && input.access) || {};
      var until = Number(access.openUntil) || 0;
      if (until > now) out = { open: true, reason: 'timed-open', until: until };
      else if ((input && input.siteEnabled) === false || access.mode === 'locked') out = { open: false, reason: 'locked-manual', until: 0 };
      else out = { open: true, reason: 'open', until: 0 };
    }
    // A class schedule (class-schedule.js) closes the class outside its meeting times, whatever the lock says.
    var sched = root.B3ClassSchedule;
    if (out.open && input && input.schedule && sched && typeof sched.closedNow === 'function') {
      try {
        if (sched.closedNow(input.schedule, now)) out = { open: false, reason: 'closed-schedule', until: 0, text: (sched.status(input.schedule, now) || {}).text || '' };
      } catch (e) { /* a broken schedule is the gate's business */ }
    }
    return out;
  }

  // ET/WT: which mode makes the class open (ON) or locked (OFF) right now. ON prefers following the schedule ('auto') when the
  // schedule has the class open now, so the scheduled locks keep working; otherwise it keeps it open until a teacher locks it.
  function etwtModeFor(on, settings, classId, now) {
    if (!on) return 'locked';
    var core = root.B3ClassLockBar;
    if (!core || !settings || !settings.classAccess || !settings.classAccess[classId]) return 'open';
    var copy = JSON.parse(JSON.stringify(settings));
    copy.classAccess[classId].mode = 'auto'; delete copy.classAccess[classId].openUntil;
    return core.summarize(copy, classId, now || schoolNow()).open ? 'auto' : 'open';
  }

  function words(st) {
    if (st.reason === 'site-off') return 'The whole school is locked by the owner (emergency lock). Only the owner can lift it.';
    if (st.reason === 'closed-schedule') return 'OFF by the class schedule (outside this class’s class times)' + (st.text ? ': ' + st.text : '') + '. Change the times in Class schedule.';
    if (st.reason === 'locked-schedule') return 'OFF by the lock schedule. Tap to turn it ON now.';
    if (st.reason === 'locked-manual') return 'OFF: the boys of this class cannot use the site. Tap to turn it ON.';
    if (st.reason === 'timed-open') return 'ON for a while (a timed unlock). Tap to turn it OFF now.';
    if (st.reason === 'unknown') return 'Checking…';
    return 'ON: the boys can use what is switched on for them. Tap to turn it OFF.';
  }

  // The small line under "Boys can use the site" (so a teacher on a Chromebook sees why without hovering).
  function short(st, on) {
    var clock = function (ms) { return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).format(new Date(ms)).toLowerCase(); };
    if (st.reason === 'site-off') return 'School emergency lock';
    if (st.reason === 'closed-schedule') return 'Outside class time';
    if (st.reason === 'unknown') return '';
    if (on !== st.open) return 'Saving\u2026';
    if (st.reason === 'timed-open' && st.until) return 'Until ' + clock(st.until);
    if (st.reason === 'locked-schedule') return 'Lock schedule' + (st.until ? ' until ' + clock(st.until) : '');
    return on ? 'Tap to lock' : 'Tap to unlock';
  }

  function loadScript(src, ready, cb) {
    if (ready()) return cb();
    var s = document.createElement('script'); s.src = src;
    s.onload = cb; s.onerror = cb;
    document.head.appendChild(s);
  }

  // Builds the switch inside `host`. opts.classId(): the selected class ('' or 'all' = no switch). Returns { el, refresh, destroy }.
  function mount(host, opts) {
    opts = opts || {};
    var btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'classSiteSwitch'; btn.className = 'csw';
    btn.setAttribute('role', 'switch'); btn.setAttribute('aria-checked', 'false');
    var label = document.createElement('span'); label.className = 'csw-label';
    var title = document.createElement('b'); var rest = document.createElement('span'); rest.className = 'csw-long'; rest.textContent = ' can use the site';
    title.append('Boys', rest);   // narrow screens show just "Boys [ON]"
    var sub = document.createElement('small'); sub.className = 'csw-sub'; sub.id = 'classSiteSwitchSub';
    label.append(title, sub);
    var pill = document.createElement('span'); pill.className = 'csw-pill';
    var knob = document.createElement('span'); knob.className = 'csw-knob'; knob.setAttribute('aria-hidden', 'true');
    var word = document.createElement('span'); word.className = 'csw-word'; word.id = 'classSiteSwitchWord';
    pill.append(knob, word);
    btn.append(label, pill);
    host.appendChild(btn);

    var classId = '', settings = null, rec = { access: null, siteEnabled: null }, schedule = null, recAnswered = false;
    var stops = [], busy = false, pending = null, failUntil = 0, failText = '', timer = 0, alive = true, lastState = null;

    function stopWatching() { stops.splice(0).forEach(function (f) { try { f(); } catch (e) { /* already gone */ } }); }
    function ready() { return !!(root.firebase && root.firebase.auth && root.firebase.auth().currentUser && root.B3SiteSettings); }
    function ws() { return (root.B3SiteSettings && root.B3SiteSettings.workspaceId) || 'b3-2026'; }
    function listen(path, apply) {
      var ref = root.firebase.database().ref(path);
      var fn = ref.on('value', function (snap) { apply(snap.val()); paint(); }, function () { apply(undefined); paint(); });
      stops.push(function () { ref.off('value', fn); });
    }
    function watch(id) {
      stopWatching();
      settings = null; rec = { access: null, siteEnabled: null }; schedule = null; recAnswered = isEtWt(id); pending = null;
      if (!id) { paint(); return; }
      stops.push(root.B3SiteSettings.subscribe(function (s) { settings = s; paint(); }));
      if (!isEtWt(id)) {
        var base = 'b3Games/workspaces/' + ws() + '/classes/' + id;
        var got = { a: false, s: false };
        listen(base + '/access', function (v) { rec.access = v || null; got.a = true; recAnswered = got.a && got.s; });
        listen(base + '/siteEnabled', function (v) { rec.siteEnabled = v; got.s = true; recAnswered = got.a && got.s; });
      }
      // The class schedule (when this site has class schedules): read like the boys' pages read it.
      if (root.B3ClassSchedule) listen('multiplayerCenter/workspaces/' + ws() + '/classes/' + id + '/schedule', function (v) { schedule = v || null; });
    }
    function current() {
      if (!settings || !recAnswered) return { open: false, reason: 'unknown', until: 0 };
      return state({ classId: classId, settings: settings, access: rec.access, siteEnabled: rec.siteEnabled, schedule: schedule }, schoolNow());
    }
    function paint() {
      if (!alive) return;
      var show = !!classId;
      host.hidden = !show; host.classList.toggle('hidden', !show);
      if (!show) return;
      var st = current(); lastState = st;
      var on = pending !== null ? pending : st.open;
      var known = st.reason !== 'unknown';
      btn.setAttribute('aria-checked', String(!!on));
      btn.setAttribute('data-state', known ? (on ? 'on' : 'off') : 'loading');
      btn.setAttribute('data-reason', st.reason);
      var locked = st.reason === 'site-off' || st.reason === 'closed-schedule';
      btn.disabled = busy || !known || locked;
      btn.setAttribute('aria-disabled', String(btn.disabled));
      if (schoolNow() < failUntil) word.textContent = failText;
      else word.textContent = !known ? '…' : busy ? (on ? 'ON' : 'OFF') : on ? 'ON' : 'OFF';
      sub.textContent = short(st, on);
      btn.title = schoolNow() < failUntil ? 'That did not save. Please try again.' : words(st);
      btn.setAttribute('aria-label', 'Boys can use the site: ' + (known ? (on ? 'ON' : 'OFF') : 'checking') + '. ' + words(st));
    }
    function save(on) {
      var api = root.B3SiteSettings, id = classId;
      if (isEtWt(id)) return api.updateClassMode(id, etwtModeFor(on, settings, id, schoolNow()));
      var role = api.getCurrentAccess ? api.getCurrentAccess().role : '';
      var p;
      if (role === 'teacher') p = api.manageClassAccessAction(id, 'platform', { mode: on ? 'open' : 'locked' });
      else {
        var base = 'b3Games/workspaces/' + ws() + '/classes/' + id, u = {};
        u[base + '/access/mode'] = on ? 'open' : 'locked'; u[base + '/siteEnabled'] = !!on; u[base + '/access/openUntil'] = null;
        if (on) u[base + '/access/stars'] = null;
        p = root.firebase.database().ref().update(u);
      }
      // ON also clears per-feature locks left by a Class Access LOCK, or the boys would still be shut out while the switch says ON.
      return on ? p.then(function () { return api.manageStudentLocks ? api.manageStudentLocks(id, { action: 'setAll', locked: false }).catch(function (e) { console.warn('Could not clear feature locks', e); }) : null; }) : p;
    }
    btn.addEventListener('click', function () {
      if (busy || !classId) return;
      var st = current();
      if (st.reason === 'unknown' || st.reason === 'site-off' || st.reason === 'closed-schedule') return;
      var want = !st.open, id = classId;
      busy = true; pending = want; failUntil = 0; paint();
      save(want).then(function () {
        if (id !== classId) return;
        busy = false;
        // Keep showing the new state until the live data says so (a moment later), then follow the live data again.
        setTimeout(function () { if (id === classId) { pending = null; paint(); } }, 2500);
        paint();
      }, function (e) {
        console.warn('Boys can use the site: did not save', e);
        busy = false; pending = null; failText = 'Not saved'; failUntil = schoolNow() + 4000; paint();
        setTimeout(paint, 4100);
      });
    });

    function pick() { var id = ''; try { id = String((opts.classId && opts.classId()) || ''); } catch (e) { id = ''; } return VALID.test(id) && id !== 'all' ? id : ''; }
    function sync() {
      if (!alive) return;
      var id = ready() ? pick() : '';
      if (id !== classId) { classId = id; watch(id); }
      paint();
    }
    // The lock banner's rules. Class schedules count when the page loads class-schedule.js (B3ClassSchedule) before this file.
    loadScript('class-lock-bar-core.js?v=20261214-site-switch', function () { return !!root.B3ClassLockBar; }, sync);
    root.addEventListener('b3-class-changed', function () { setTimeout(sync, 0); });
    timer = setInterval(sync, 1000);   // sign-in finishing, the class picker, and timed unlocks ending all show up within a second
    sync();
    return {
      el: btn, refresh: sync,
      destroy: function () { alive = false; clearInterval(timer); stopWatching(); btn.remove(); },
      lastState: function () { return lastState; }
    };
  }

  var api = { state: state, etwtModeFor: etwtModeFor, words: words, short: short, mount: mount };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.B3ClassSiteSwitch = api;
})(typeof window !== 'undefined' ? window : globalThis);
