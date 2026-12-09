/* The whole-class lock bar at the top of the 🔒 "What can the boys use?" panel (multiplayer/center.js puts it above the items).
   Shows the class state ("Locked by the schedule until 2:47 pm" / "Open") and: Unlock now (for 15/30/45/60 min), Lock now,
   Follow the schedule. Same data and same teacher function as Class Access (B3SiteSettings.updateClassTimedOpen / updateClassMode),
   so the boys' pages obey it as before. Only B3 ET / B3 WT have these site-wide settings; other classes get no bar. */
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
    wrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 16px;border-bottom:1px solid #e2e8f0;background:#f8fafc';
    var state = document.createElement('strong');
    state.id = 'classLockState'; state.setAttribute('role', 'status'); state.setAttribute('aria-live', 'polite');
    state.style.cssText = 'font-size:15px;margin-right:6px';
    state.textContent = 'Checking the class lock…';
    var btns = document.createElement('span');
    btns.style.cssText = 'display:inline-flex;flex-wrap:wrap;gap:6px;align-items:center';
    function button(id, text, bg, fn) {
      var b = document.createElement('button');
      b.id = id; b.type = 'button'; b.className = 'btn'; b.textContent = text; b.disabled = true;
      b.style.cssText = 'font-size:14px;padding:6px 12px;border-radius:16px;background:' + bg + ';color:#fff';
      b.addEventListener('click', fn); btns.appendChild(b); return b;
    }
    var unlock = button('classLockUnlock', '🔓 Unlock now', '#16803c', function () {
      var m = Number(minutes.value); run(root.B3SiteSettings.updateClassTimedOpen(classId, m), 'Unlocked for ' + m + ' minutes.');
    });
    var minutes = document.createElement('select');
    minutes.id = 'classLockMinutes'; minutes.setAttribute('aria-label', 'How long to unlock for');
    minutes.style.cssText = 'font-size:14px;padding:6px 8px;border-radius:10px;border:1px solid #94a3b8';
    [['15', 'for 15 min'], ['30', 'for 30 min'], ['45', 'for 45 min'], ['60', 'for 60 min']].forEach(function (o) {
      var opt = document.createElement('option'); opt.value = o[0]; opt.textContent = o[1]; minutes.appendChild(opt);
    });
    btns.appendChild(minutes);
    var lockNow = button('classLockNow', '🔒 Lock now', '#dc2626', function () { run(root.B3SiteSettings.updateClassMode(classId, 'locked'), 'Locked now.'); });
    var follow = button('classLockFollow', '📅 Follow the schedule', '#1d4ed8', function () { run(root.B3SiteSettings.updateClassMode(classId, 'auto'), 'Back on the schedule.'); });
    var msg = document.createElement('span');
    msg.id = 'classLockMsg'; msg.setAttribute('role', 'status'); msg.style.cssText = 'font-size:13px;color:#475569';
    wrap.append(state, btns, msg);

    var settings = null, busy = false, timer = 0;
    function render() {
      if (!settings) return;
      var s = core.summarize(settings, classId, Date.now());
      state.textContent = s.headline + (s.detail && s.state === 'open-schedule' ? ' · ' + s.detail : '');
      state.style.color = s.open ? '#14532d' : '#7f1d1d';
      wrap.setAttribute('data-state', s.state);
      unlock.hidden = minutes.hidden = s.state === 'site-off';
      unlock.textContent = s.hasTimedOpen ? '🔓 Unlock again' : '🔓 Unlock now';
      lockNow.hidden = s.state === 'locked-manual' || s.state === 'site-off';
      follow.hidden = (s.mode === 'auto' && !s.hasTimedOpen) || s.state === 'site-off';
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
      timer = setInterval(render, 15000); // "open until" and the schedule move on by themselves
    });
    wrap.destroy = function () { clearInterval(timer); };
    return wrap;
  }
  root.B3ClassLockBarUI = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
