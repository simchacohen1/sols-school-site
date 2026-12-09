/* The whole-class lock banner at the top of the 🔒 "What can the boys use?" panel (multiplayer/center.js puts it above the items).
   Red when the class is locked ("Class is locked — boys can't use anything right now (schedule until 2:47 pm)") with a green
   "Unlock class for 15 min" button; green when it is open, with "Lock class now". "Follow the schedule" appears when a teacher
   has overridden the schedule. Same data and same teacher function as Class Access (B3SiteSettings.updateClassTimedOpen /
   updateClassMode), so the boys' pages obey it as before. Only B3 ET / B3 WT have these site-wide settings: other classes get no banner. */
(function (root) {
  'use strict';
  var core = root.B3ClassLockBar;

  function loadSiteSettings(cb) {
    if (root.B3SiteSettings) return cb();
    var s = document.createElement('script');
    s.src = '../site-settings.js?v=20261206-keep-class-names';
    s.onload = cb; s.onerror = function () {};
    document.head.appendChild(s);
  }

  // Returns a persistent element (the caller re-attaches it each time the panel redraws), or null for a class without site-wide settings.
  function create(classId) {
    if (!core || ['et', 'wt'].indexOf(classId) < 0) return null;
    var wrap = document.createElement('div');
    wrap.id = 'classLockBar';
    wrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px 14px;align-items:center;margin:4px 16px 0;padding:10px 14px;border-radius:16px;border:2px solid #fca5a5;background:#fee2e2';
    var icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true'); icon.style.cssText = 'font-size:38px;line-height:1;flex:none';
    var text = document.createElement('div');
    text.style.cssText = 'flex:1 1 260px;min-width:0';
    var state = document.createElement('strong');
    state.id = 'classLockState'; state.setAttribute('role', 'status'); state.setAttribute('aria-live', 'polite');
    state.style.cssText = 'display:block;font-size:20px;line-height:1.2';
    var sub = document.createElement('span');
    sub.id = 'classLockSub'; sub.style.cssText = 'display:block;font-weight:700;font-size:15px';
    var msg = document.createElement('span');
    msg.id = 'classLockMsg'; msg.setAttribute('role', 'status'); msg.style.cssText = 'display:block;font-size:13px;color:#475569';
    text.append(state, sub, msg);
    var btns = document.createElement('span');
    btns.style.cssText = 'display:inline-flex;flex-wrap:wrap;gap:8px;align-items:center';

    function pill(id, bg, fn) {
      var b = document.createElement('button');
      b.id = id; b.type = 'button'; b.disabled = true;
      b.style.cssText = 'border:0;border-radius:14px;font-size:19px;font-weight:800;padding:10px 18px;color:#fff;cursor:pointer;background:' + bg;
      b.addEventListener('click', fn); btns.appendChild(b); return b;
    }
    // "Unlock class for [15 min ▾]": the whole green pill unlocks; the little list inside it sets how long.
    var minutes = document.createElement('select');
    var unlock = pill('classLockUnlock', '#16a34a', function (e) {
      if (e.target === minutes) return;
      var m = Number(minutes.value); run(root.B3SiteSettings.updateClassTimedOpen(classId, m), 'Unlocked for ' + m + ' minutes.');
    });
    var unlockText = document.createElement('span'); unlockText.textContent = 'Unlock class for ';
    minutes.id = 'classLockMinutes'; minutes.setAttribute('aria-label', 'How long to unlock for');
    minutes.style.cssText = 'font-size:19px;font-weight:800;border:0;background:transparent;color:#fff;cursor:pointer';
    [['15', '15 min'], ['30', '30 min'], ['45', '45 min'], ['60', '60 min']].forEach(function (o) {
      var opt = document.createElement('option'); opt.value = o[0]; opt.textContent = o[1]; opt.style.color = '#0f172a'; minutes.appendChild(opt);
    });
    unlock.append(unlockText, minutes);
    var lockNow = pill('classLockNow', '#dc2626', function () { run(root.B3SiteSettings.updateClassMode(classId, 'locked'), 'Locked now.'); });
    lockNow.textContent = '🔒 Lock class now';
    var follow = pill('classLockFollow', '#1d4ed8', function () { run(root.B3SiteSettings.updateClassMode(classId, 'auto'), 'Back on the schedule.'); });
    follow.textContent = '📅 Follow the schedule';
    follow.style.fontSize = '15px';
    wrap.append(icon, text, btns);

    var settings = null, busy = false, timer = 0;
    function paint(open) {
      wrap.style.background = open ? '#dcfce7' : '#fee2e2';
      wrap.style.borderColor = open ? '#86efac' : '#fca5a5';
      state.style.color = open ? '#14532d' : '#991b1b';
      sub.style.color = open ? '#166534' : '#991b1b';
      icon.textContent = open ? '🔓' : '🔒';
    }
    function render() {
      if (!settings) return;
      var s = core.summarize(settings, classId, Date.now());
      paint(s.open);
      wrap.setAttribute('data-state', s.state);
      var until = s.until ? core.clock(s.until) : '';
      if (s.state === 'site-off') { state.textContent = 'The whole school is locked right now'; sub.textContent = 'Only the owner can lift this.'; }
      else if (s.state === 'locked-schedule') { state.textContent = "Class is locked — boys can't use anything right now"; sub.textContent = '(schedule until ' + (s.headline.indexOf('midnight') > -1 ? 'midnight' : until) + ')'; }
      else if (s.state === 'locked-manual') { state.textContent = "Class is locked — boys can't use anything right now"; sub.textContent = '(locked by a teacher)'; }
      else if (s.state === 'timed-open') { state.textContent = 'Class is open until ' + until; sub.textContent = 'Boys can use what is switched on below.'; }
      else if (s.state === 'open') { state.textContent = 'Class is open'; sub.textContent = '(kept open by a teacher)'; }
      else { state.textContent = 'Class is open'; sub.textContent = s.detail || ''; }
      var off = s.state === 'site-off';
      unlock.hidden = s.open || off;
      lockNow.hidden = !s.open || off;
      follow.hidden = off || (s.mode === 'auto' && !s.hasTimedOpen);
      [unlock, lockNow, follow].forEach(function (b) { b.disabled = busy; });
      minutes.disabled = busy;
    }
    function run(promise, ok) {
      if (busy) return; busy = true; render(); msg.textContent = '';
      promise.then(function () { msg.textContent = ok; msg.style.color = '#166534'; }, function (e) { msg.textContent = (e && e.message) || 'That did not save. Please try again.'; msg.style.color = '#b91c1c'; })
        .then(function () { return root.B3SiteSettings.readOnce(); })
        .then(function (s) { settings = s; busy = false; render(); }, function () { busy = false; render(); });
    }
    loadSiteSettings(function () {
      root.B3SiteSettings.subscribe(function (s) { settings = s; render(); });
      timer = setInterval(render, 15000); // "until" and the schedule move on by themselves
    });
    wrap.destroy = function () { clearInterval(timer); };
    return wrap;
  }
  root.B3ClassLockBarUI = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
