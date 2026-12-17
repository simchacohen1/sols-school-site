/* The whole-class lock banner at the top of the 🔒 "What can the boys use?" panel (multiplayer/center.js puts it above the items).
   Red when the class is locked ("Class is locked — boys can't use anything right now (schedule until 2:47 pm)") with a green
   "Unlock class for [15 min ▾]" button (Until I lock it, Rest of today, 15/30/45/60 min or Custom minutes); green when it is open, with "Lock class now". "Follow the schedule" appears when a teacher
   has overridden the schedule. Same data and same teacher function as Class Access (B3SiteSettings.updateClassTimedOpen /
   updateClassMode), so the boys' pages obey it as before. Only B3 ET / B3 WT have these site-wide settings: other classes get no banner. */
(function (root) {
  'use strict';
  // The school's clock (school-clock.js, the server's time), never this computer's own clock.
  function schoolNow() { return root.B3SchoolClock ? root.B3SchoolClock.now() : new Date().getTime(); }
  var core = root.B3ClassLockBar;
  var MAX_MINUTES = 1440; // a timed unlock can last up to a day (the server allows the same)
  var UNLOCK_OPTIONS = [['keep', 'Until I lock it'], ['today', 'Rest of today'], ['15', '15 min'], ['30', '30 min'], ['45', '45 min'], ['60', '60 min'], ['custom', 'Custom…']];

  // What the chosen "Unlock class for" option means right now: {keep} = stay open until a teacher locks it,
  // {minutes, today} = a timed unlock, {error} = Custom without a whole number of minutes (1 to a day).
  function unlockChoice(value, customText, now) {
    if (value === 'keep') return { keep: true };
    if (value === 'today') {
      // Midnight in New York (school time), wherever the teacher's computer thinks it is.
      var ny = {};
      new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .formatToParts(new Date(now)).forEach(function (p) { ny[p.type] = Number(p.value); });
      return { minutes: Math.min(MAX_MINUTES, Math.max(1, 1440 - (ny.hour * 60 + ny.minute))), today: true };
    }
    if (value === 'custom') {
      var t = String(customText == null ? '' : customText).trim(), m = Number(t);
      if (t === '' || !Number.isFinite(m) || Math.round(m) < 1) return { error: 'Type how many minutes (Custom) first.' };
      if (Math.round(m) > MAX_MINUTES) return { error: 'Custom can be at most ' + MAX_MINUTES + ' minutes (a whole day). For longer, pick Until I lock it.' };
      return { minutes: Math.round(m) };
    }
    var n = Number(value);
    return n >= 1 && n <= MAX_MINUTES ? { minutes: Math.round(n) } : { error: 'Choose how long to unlock for.' };
  }

  function loadSiteSettings(cb) {
    if (root.B3SiteSettings) return cb();
    var s = document.createElement('script');
    s.src = '../site-settings.js?v=20261216-keep-classes';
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
    // Until I lock it = kept open (mode "open"); Rest of today = until midnight; Custom = the teacher types any number of minutes.
    var minutes = document.createElement('select');
    var custom = document.createElement('span');
    var customInput = document.createElement('input');
    var unlock = pill('classLockUnlock', '#16a34a', function (e) {
      if (e.target === minutes) return;
      var choice = unlockChoice(minutes.value, customInput.value, schoolNow());
      if (choice.error) { msg.textContent = choice.error; msg.style.color = '#b91c1c'; customInput.focus(); return; }
      if (choice.keep) run(root.B3SiteSettings.updateClassMode(classId, 'open'), 'Unlocked until you lock it.');
      else run(root.B3SiteSettings.updateClassTimedOpen(classId, choice.minutes), choice.today ? 'Unlocked for the rest of today.' : 'Unlocked for ' + choice.minutes + ' minutes.');
    });
    var unlockText = document.createElement('span'); unlockText.textContent = 'Unlock class for ';
    minutes.id = 'classLockMinutes'; minutes.setAttribute('aria-label', 'How long to unlock for');
    minutes.style.cssText = 'font-size:19px;font-weight:800;border:0;background:transparent;color:#fff;cursor:pointer';
    UNLOCK_OPTIONS.forEach(function (o) {
      var opt = document.createElement('option'); opt.value = o[0]; opt.textContent = o[1]; opt.style.color = '#0f172a'; minutes.appendChild(opt);
    });
    minutes.value = '15';
    unlock.append(unlockText, minutes);
    // Custom: a minutes box beside the green pill (not inside it: a box inside a button cannot be typed in properly).
    custom.id = 'classLockCustom';
    custom.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-weight:800;font-size:17px;color:#14532d';
    customInput.id = 'classLockCustomMinutes'; customInput.type = 'number'; customInput.min = '1'; customInput.max = String(MAX_MINUTES); customInput.step = '1';
    customInput.inputMode = 'numeric'; customInput.placeholder = 'e.g. 90'; customInput.setAttribute('aria-label', 'Minutes to unlock for');
    customInput.style.cssText = 'width:5.5em;font-size:18px;padding:6px 8px;border-radius:10px;border:2px solid #16a34a';
    var customUnit = document.createElement('span'); customUnit.textContent = 'min';
    custom.append(customInput, customUnit);
    btns.appendChild(custom);
    customInput.addEventListener('input', function () { msg.textContent = ''; });
    customInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); unlock.click(); } });
    minutes.addEventListener('change', function () { msg.textContent = ''; render(); if (minutes.value === 'custom') customInput.focus(); });
    var lockNow = pill('classLockNow', '#dc2626', function () { run(root.B3SiteSettings.updateClassMode(classId, 'locked'), 'Locked now.'); });
    lockNow.textContent = '🔒 Lock class now';
    var follow = pill('classLockFollow', '#1d4ed8', function () { run(root.B3SiteSettings.updateClassMode(classId, 'auto'), 'Back on the schedule.'); });
    follow.textContent = '📅 Follow the schedule';
    follow.style.fontSize = '15px';
    // The box has its own display style, so hide it with display (the hidden attribute alone would not win).
    function showCustom(on) { custom.hidden = !on; custom.style.display = on ? 'inline-flex' : 'none'; }
    showCustom(false);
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
      var s = core.summarize(settings, classId, schoolNow());
      paint(s.open);
      wrap.setAttribute('data-state', s.state);
      var until = s.until ? core.clock(s.until) : '';
      if (s.state === 'site-off') { state.textContent = 'The whole school is locked right now'; sub.textContent = 'Only the owner can lift this.'; }
      else if (s.state === 'locked-schedule') { state.textContent = "Class is locked — boys can't use anything right now"; sub.textContent = '(schedule until ' + (s.headline.indexOf('midnight') > -1 ? 'midnight' : until) + ')'; }
      else if (s.state === 'locked-manual') { state.textContent = "Class is locked — boys can't use anything right now"; sub.textContent = '(locked by a teacher)'; }
      else if (s.state === 'timed-open') { state.textContent = 'Class is open until ' + (/^12:00\sam$/.test(until) ? 'midnight' : until); sub.textContent = 'Boys can use what is switched on below.'; }
      else if (s.state === 'open') { state.textContent = 'Class is open'; sub.textContent = '(kept open by a teacher)'; }
      else { state.textContent = 'Class is open'; sub.textContent = s.detail || ''; }
      var off = s.state === 'site-off';
      unlock.hidden = s.open || off;
      lockNow.hidden = !s.open || off;
      follow.hidden = off || (s.mode === 'auto' && !s.hasTimedOpen);
      [unlock, lockNow, follow].forEach(function (b) { b.disabled = busy; });
      minutes.disabled = busy;
      showCustom(!unlock.hidden && minutes.value === 'custom');
      customInput.disabled = busy;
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
  root.B3ClassLockBarUI = { create: create, unlockChoice: unlockChoice, UNLOCK_OPTIONS: UNLOCK_OPTIONS, MAX_MINUTES: MAX_MINUTES };
})(typeof window !== 'undefined' ? window : globalThis);
