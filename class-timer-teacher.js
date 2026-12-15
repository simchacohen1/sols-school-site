/* Class timer, the teacher's side: the ⏱ button in the teacher quick bar (teacher-global-controls.js), which sits in Class
   Pointer's dark top bar and in the reserved strip at the top of the other teacher pages. A click always opens the same
   menu, whatever the timer is doing (none, running, paused or time's up): an optional label ("Finish page 7"), then 1, 2, 3,
   5 or 10 min (starts at once, in place of any timer there is) or Custom minutes. While there is a timer the button shows the
   time left and the menu also has Pause / Resume, +1 min and Stop. "Time's up" (0:00) clears by itself after 1 minute.
   Every boy of the class sees the countdown at the top of his page (class-timer-student.js). The rules of the countdown are in class-timer-core.js.
   Writes classTimer/<workspace>/<class> (only that class's teachers, the owner and admins may: database rule). */
(function (root) {
  'use strict';
  if (root.FTTClassTimerTeacher) return;
  var core = null, ctx = null, db = null, offset = 0, followed = '', ref = null, timer = null;
  var btn = null, panel = null, els = {}, tick = 0;

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function now() { return Date.now() + offset; }
  function cid() { var c = ctx && ctx.currentClass(); return /^[A-Za-z0-9_-]{1,100}$/.test(String(c || '')) ? String(c) : ''; }
  function path(c) { return 'classTimer/' + ((ctx && ctx.workspace && ctx.workspace()) || 'b3-2026') + '/' + c; }

  function style() {
    if (document.getElementById('fttClassTimerStyle')) return;
    var s = el('style'); s.id = 'fttClassTimerStyle';
    s.textContent = [
      '#fttTeacherQuickBar button#fttTeacherQuickTimer{width:auto;min-width:34px;padding:0 9px;gap:5px;display:inline-flex;align-items:center;font-variant-numeric:tabular-nums}',
      '#fttTeacherQuickBar.docked button#fttTeacherQuickTimer{min-width:30px;padding:0 7px;font-size:15px}',
      '#fttTeacherQuickBar button#fttTeacherQuickTimer[data-state=running]{background:#1e3a8a;color:#fff}',
      '#fttTeacherQuickBar button#fttTeacherQuickTimer[data-state=paused]{background:#475569;color:#fff}',
      '#fttTeacherQuickBar button#fttTeacherQuickTimer[data-state=done]{background:#b91c1c;color:#fff}',
      '#fttTeacherQuickTimer .ftt-timer-left{font:800 14px Arial,sans-serif}',
      // In Class Pointer's own top bar (teacher view hides the quick bar there): a top-bar button like Poll and Lock.
      '.cp-topbar #fttTeacherQuickTimer.cp-topbar-btn .cp-lbl{font-variant-numeric:tabular-nums}',
      '.cp-topbar #fttTeacherQuickTimer.cp-topbar-btn[data-state=running]{background:#2563eb;color:#fff}',
      '.cp-topbar #fttTeacherQuickTimer.cp-topbar-btn[data-state=paused]{background:#64748b;color:#fff}',
      '.cp-topbar #fttTeacherQuickTimer.cp-topbar-btn[data-state=done]{background:#dc2626;color:#fff}',
      '#fttClassTimerPanel{position:fixed;z-index:100500;width:min(320px,calc(100vw - 16px));box-sizing:border-box;background:#fff;color:#1e293b;border-radius:16px;',
      'overflow:auto;box-shadow:0 14px 40px #0f172a4d;padding:12px 14px 14px;font:400 14px Arial,sans-serif;display:flex;flex-direction:column;gap:10px}',
      '#fttClassTimerPanel[hidden],#fttClassTimerPanel [hidden]{display:none!important}',
      '#fttClassTimerPanel .ct-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font:900 16px Arial,sans-serif}',
      '#fttClassTimerPanel .ct-x{border:0;background:#f1f5f9;border-radius:9px;width:30px;height:30px;font:700 15px Arial;cursor:pointer;color:#1e293b}',
      '#fttClassTimerPanel label{font:800 13px Arial,sans-serif;color:#334155;display:flex;flex-direction:column;gap:4px}',
      '#fttClassTimerPanel input{box-sizing:border-box;width:100%;border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;font:600 15px Arial,sans-serif;color:#1e293b}',
      '#fttClassTimerPanel .ct-presets{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}',
      '#fttClassTimerPanel button.ct-btn{border:0;border-radius:10px;padding:9px 6px;font:800 15px Arial,sans-serif;cursor:pointer;background:#e0e7ff;color:#1e3a8a}',
      '#fttClassTimerPanel button.ct-btn:hover,#fttClassTimerPanel button.ct-btn:focus-visible{background:#1e3a8a;color:#fff;outline:none}',
      '#fttClassTimerPanel button.ct-btn:disabled{opacity:.5;cursor:default}',
      '#fttClassTimerPanel .ct-custom{display:flex;gap:6px;align-items:center}#fttClassTimerPanel .ct-custom input{width:80px;flex:none}',
      '#fttClassTimerPanel .ct-custom .ct-btn{flex:1}',
      '#fttClassTimerPanel .ct-msg{min-height:16px;font:700 13px Arial,sans-serif;color:#b91c1c}',
      '#fttClassTimerPanel .ct-msg:empty{min-height:0}',
      '#fttClassTimerPanel .ct-big{font:900 44px/1 Arial,sans-serif;text-align:center;font-variant-numeric:tabular-nums;color:#1e3a8a}',
      '#fttClassTimerPanel .ct-big[data-state=paused]{color:#475569}#fttClassTimerPanel .ct-big[data-state=done]{color:#b91c1c}',
      '#fttClassTimerPanel .ct-label{text-align:center;font:700 15px Arial,sans-serif;overflow-wrap:anywhere}',
      '#fttClassTimerPanel .ct-actions{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}',
      '#fttClassTimerPanel .ct-stop{background:#fee2e2!important;color:#991b1b!important}',
      '#fttClassTimerPanel .ct-setup.ct-again{border-top:1px solid #e2e8f0;padding-top:10px}',
      '#fttClassTimerPanel .ct-note{font:400 12px Arial,sans-serif;color:#64748b;text-align:center}'
    ].join('\n');
    document.head.appendChild(s);
  }

  // ---------- the panel ----------
  function buildPanel() {
    if (panel) return;
    panel = el('div'); panel.id = 'fttClassTimerPanel'; panel.hidden = true;
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Class timer');
    panel.setAttribute('data-overlap-ok', 'menu: opens only when the teacher clicks the timer button, closes with ✕, Esc or a click outside');
    var head = el('div', 'ct-head'); els.title = el('span', '', '⏱ Class timer');
    var x = el('button', 'ct-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Close the class timer'); x.addEventListener('click', close);
    head.append(els.title, x);

    els.setup = el('div', 'ct-setup'); els.setup.style.cssText = 'display:flex;flex-direction:column;gap:10px';
    var lab = el('label', '', 'Label for the boys (optional)');
    els.label = el('input'); els.label.type = 'text'; els.label.id = 'fttClassTimerLabel'; els.label.maxLength = core.LABEL_MAX; els.label.placeholder = 'e.g. Finish page 7'; els.label.autocomplete = 'off';
    lab.appendChild(els.label);
    var how = els.how = el('div', 'ct-how', 'Start a countdown:'); how.style.cssText = 'font:800 13px Arial,sans-serif;color:#334155';
    var presets = el('div', 'ct-presets');
    core.PRESETS.forEach(function (m) {
      var b = el('button', 'ct-btn', m + ' min'); b.type = 'button'; b.setAttribute('data-minutes', String(m));
      b.setAttribute('aria-label', 'Start a ' + m + ' minute timer');
      b.addEventListener('click', function () { startTimer(m); });
      presets.appendChild(b);
    });
    var custom = el('div', 'ct-custom');
    els.custom = el('input'); els.custom.type = 'number'; els.custom.min = '1'; els.custom.max = String(core.MAX_CUSTOM_MIN); els.custom.step = '1';
    els.custom.id = 'fttClassTimerCustom'; els.custom.placeholder = 'min'; els.custom.setAttribute('aria-label', 'Custom minutes (1 to ' + core.MAX_CUSTOM_MIN + ')');
    var go = el('button', 'ct-btn', 'Start custom'); go.type = 'button'; go.id = 'fttClassTimerCustomStart';
    go.addEventListener('click', function () { var p = core.parseMinutes(els.custom.value); if (p.error) say(p.error); else startTimer(p.minutes); });
    els.custom.addEventListener('keydown', function (e) { if (e.key === 'Enter') go.click(); });
    custom.append(els.custom, go);
    els.setup.append(how, presets, custom, lab);

    els.live = el('div'); els.live.style.cssText = 'display:flex;flex-direction:column;gap:8px';
    els.big = el('div', 'ct-big'); els.big.setAttribute('role', 'timer');
    els.liveLabel = el('div', 'ct-label');
    var acts = el('div', 'ct-actions');
    els.pause = el('button', 'ct-btn', '⏸ Pause'); els.pause.type = 'button'; els.pause.id = 'fttClassTimerPause';
    els.pause.addEventListener('click', function () { if (timer && timer.state === 'paused') write(core.resume(timer, now())); else write(core.pause(timer, now())); });
    els.plus = el('button', 'ct-btn', '+1 min'); els.plus.type = 'button'; els.plus.id = 'fttClassTimerPlus';
    els.plus.addEventListener('click', function () { write(core.addMinute(timer, now())); });
    els.stop = el('button', 'ct-btn ct-stop', '■ Stop'); els.stop.type = 'button'; els.stop.id = 'fttClassTimerStop';
    els.stop.addEventListener('click', stopTimer);
    acts.append(els.pause, els.plus, els.stop);
    els.note = el('div', 'ct-note');
    els.live.append(els.big, els.liveLabel, acts, els.note);

    els.msg = el('div', 'ct-msg'); els.msg.setAttribute('role', 'status');
    panel.append(head, els.live, els.setup, els.msg);
    document.body.appendChild(panel);
    // composedPath, not contains(): it is where the click really was, also when that piece of the button was redrawn meanwhile.
    document.addEventListener('click', function (e) { var p = e.composedPath(); if (!panel.hidden && p.indexOf(panel) < 0 && p.indexOf(btn) < 0) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) { close(); btn.focus(); } });
    addEventListener('resize', position);
  }
  function position() {
    if (!panel || panel.hidden || !btn) return;
    var r = btn.getBoundingClientRect(), w = panel.offsetWidth;
    panel.style.top = Math.round(r.bottom + 8) + 'px';
    panel.style.maxHeight = Math.max(160, Math.round(innerHeight - r.bottom - 16)) + 'px';   // a low window: the menu scrolls inside itself
    panel.style.left = Math.round(Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))) + 'px';
  }
  function open() {
    if (!cid()) { if (ctx && ctx.askClass) ctx.askClass(); return; }
    buildPanel(); say('');
    panel.hidden = false; btn.setAttribute('aria-expanded', 'true');
    paint(); position();
    setTimeout(function () { (els.live.hidden ? els.label : els.pause.disabled ? els.plus : els.pause).focus(); }, 0);
  }
  function close() { if (!panel) return; panel.hidden = true; if (btn) btn.setAttribute('aria-expanded', 'false'); }
  function say(text) { if (els.msg) els.msg.textContent = text || ''; }

  function write(record) {
    var c = cid();
    if (!record || !c || !db) return Promise.resolve();
    say('');
    record.at = root.firebase.database.ServerValue.TIMESTAMP;
    record.by = (root.firebase.auth().currentUser || {}).uid || record.by;
    return db.ref(path(c)).set(record).catch(function (e) {
      console.warn('Class timer could not be saved', e);
      say("Couldn't change the timer. Check the internet and try again.");
    });
  }
  // Starts at once, also in place of a timer that is running, paused or at time's up.
  function startTimer(minutes) {
    var uid = (root.firebase.auth().currentUser || {}).uid || '';
    write(core.start(minutes, els.label.value, now(), uid));
    els.label.value = ''; els.custom.value = '';
  }
  function stopTimer() {
    var c = cid();
    if (!c || !db) return;
    db.ref(path(c)).remove().catch(function () { say("Couldn't stop the timer. Check the internet and try again."); });
  }

  // An old timer is removed by itself, but only that one: never a new timer started meanwhile (here or on another screen).
  function clearFinished(id) {
    var c = cid();
    if (!c || !db) return;
    db.ref(path(c)).transaction(function (t) { return t && t.runId !== id ? undefined : null; }).catch(function () { /* it is no longer shown anyway */ });
  }

  function follow() {
    var c = cid();
    if (c === followed) return;
    if (ref) { try { ref.off(); } catch (e) { /* ignore */ } ref = null; }
    followed = c; timer = null; paint();
    if (!c || !db) return;
    var r = ref = db.ref(path(c));
    r.on('value', function (snap) { if (r !== ref) return; var v = snap.val(); timer = core.isRecord(v) ? v : null; paint(); },
      function () { if (r !== ref) return; ref = null; followed = ''; timer = null; paint(); });
  }
  var cleared = '';
  function paint() {
    if (!btn || !core) return;
    var n = now(), st = core.status(timer, n), left = core.remaining(timer, n), name = (ctx && ctx.className && ctx.className(followed)) || followed;
    btn.setAttribute('data-state', st);
    var icon = st === 'paused' ? '⏸' : '⏱', text = st === 'none' ? '' : st === 'done' ? '0:00' : core.format(left);
    if (btn.classList.contains('cp-topbar-btn')) {
      var label = text || 'Timer', ico = btn.querySelector('.cp-ico'), lbl = btn.querySelector('.cp-lbl');
      if (!ico || !lbl) { ico = el('span', 'cp-ico'); ico.setAttribute('aria-hidden', 'true'); lbl = el('span', 'cp-lbl'); btn.replaceChildren(ico, lbl); }
      if (ico.textContent !== icon) ico.textContent = icon;
      if (lbl.textContent !== label) lbl.textContent = label;
    } else {
      // Changed in place, never rebuilt: rebuilding it under the teacher's finger lost the click (the menu closed at once).
      var i = btn.querySelector('.ftt-timer-icon'), l = btn.querySelector('.ftt-timer-left');
      if (!i || !l) { i = el('span', 'ftt-timer-icon'); i.setAttribute('aria-hidden', 'true'); l = el('span', 'ftt-timer-left'); btn.replaceChildren(i, l); }
      if (i.textContent !== icon) i.textContent = icon;
      if (l.textContent !== text) l.textContent = text;
      l.hidden = !text;
    }
    var tip = st === 'none' ? 'Class timer: start a countdown the boys see' : st === 'done' ? "Class timer: time's up" : 'Class timer: ' + core.spoken(left) + (st === 'paused' ? ' (paused)' : '');
    btn.title = tip; btn.setAttribute('aria-label', tip);
    if (timer && st === 'none' && cleared !== timer.runId) { cleared = timer.runId; clearFinished(timer.runId); }
    if (!panel || panel.hidden) return;
    els.title.textContent = '⏱ Class timer' + (name ? ' · ' + name : '');
    var active = st !== 'none';
    els.live.hidden = !active;
    els.setup.classList.toggle('ct-again', active);
    els.how.textContent = active ? 'Start new:' : 'Start a countdown:';
    if (active) {
      els.big.setAttribute('data-state', st);
      els.big.textContent = st === 'done' ? "Time's up!" : core.format(left);
      els.liveLabel.textContent = timer.label ? core.cleanLabel(timer.label) : '';
      els.liveLabel.hidden = !timer.label;
      els.pause.textContent = timer.state === 'paused' ? '▶ Resume' : '⏸ Pause';
      els.pause.disabled = st === 'done';
      els.plus.disabled = !core.canAddMinute(timer, n);
      els.note.textContent = st === 'paused' ? 'Paused. The boys see it paused.' : 'The boys of ' + (name || 'this class') + ' see this at the top of their page.';
    }
  }

  // Class Pointer's teacher view hides the quick bar and has its own top bar: there the button is one of its buttons, just
  // before Lock, and Class Pointer's own fitting keeps the whole bar on one line. Everywhere else it sits in the quick bar.
  var home = null;
  function place() {
    if (!btn) return;
    var top = document.body && document.body.classList.contains('teacher-view') ? document.querySelector('.cp-topbar') : null;
    if (top) {
      var lock = top.querySelector('[data-top="lock"]') || top.querySelector('.cp-topmenu-wrap') || top.querySelector('.cp-topbar-holder');
      if (lock && lock.parentNode !== top) lock = null;
      if (btn.parentNode !== top || (lock && btn.nextElementSibling !== lock)) {
        if (!btn.classList.contains('cp-topbar-btn')) { btn.classList.add('cp-topbar-btn', 'cp-top-class'); btn.replaceChildren(); }
        top.insertBefore(btn, lock);
        paint(); position();
        // Class Pointer measures its top bar again on resize, so the new button is fitted on the one line with the others.
        setTimeout(function () { try { root.dispatchEvent(new Event('resize')); } catch (e) { /* old browser */ } }, 0);
      }
    } else if (btn.classList.contains('cp-topbar-btn') && home) {
      btn.classList.remove('cp-topbar-btn', 'cp-top-class'); btn.replaceChildren(); home(); paint();
    }
  }
  function attach(bar, before, context) {
    if (btn || !bar) return;
    ctx = context;
    var go = function () {
      core = root.B3ClassTimerCore;
      if (!core || !root.firebase || !root.firebase.database) return;
      db = root.firebase.database();
      try { db.ref('.info/serverTimeOffset').on('value', function (s) { offset = Number(s.val()) || 0; }); } catch (e) { /* own clock */ }
      style();
      btn = el('button'); btn.id = 'fttTeacherQuickTimer'; btn.type = 'button';
      btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false');
      btn.addEventListener('click', function () { if (panel && !panel.hidden) close(); else open(); });
      home = function () { bar.insertBefore(btn, before && before.parentNode === bar ? before : null); };
      home(); place(); paint(); follow();
      tick = setInterval(function () { place(); follow(); paint(); if (btn) btn.hidden = !!(ctx.isPreview && ctx.isPreview()); }, 500);
    };
    if (root.B3ClassTimerCore) go();
    else {
      var s = el('script'); s.src = new URL('class-timer-core.js?v=20261215-timer2', context.base).href;
      s.onload = go; document.head.appendChild(s);
    }
  }

  root.FTTClassTimerTeacher = { attach: attach, state: function () { return { classId: followed, timer: timer }; } };
})(window);
