/* Class timer, the boys' side: a slim countdown strip at the very top of whatever student page the boy is on
   ("⏱ 4:32 · Finish page 7"), started by his teacher from the ⏱ button (class-timer-teacher.js). student-lock.js, which every
   student page loads, starts it once it has the database: B3ClassTimerStudent.start(db).

   Layout: the strip sits at the very top of the document (before <body>, position absolute at top 0, so it scrolls away with
   the page and never floats over anything), and the page is given the same room above it (32px top padding on <html>, with
   border-box, so a page sized html,body{height:100%} still fits exactly). A page built from 100vh screens that exactly filled
   the window is shrunk a little while the strip shows, so no scrollbar appears at 1366x768; a bar the page pins to the top is
   moved down below the strip.
   At 0: a soft beep (the 🔔 button mutes it, remembered on this computer) and a flashing "Time's up!"; the strip goes away by
   itself 2 minutes later, or at once when the teacher presses Stop. Data and rules: class-timer-core.js. */
(function (root) {
  'use strict';
  if (root.B3ClassTimerStudent) return;
  var WS = 'b3-2026', ID = /^[A-Za-z0-9_-]{1,100}$/, MUTE_KEY = 'b3ClassTimerMuted', BEEPED_KEY = 'b3ClassTimerBeeped';
  var STRIP_H = 32;
  var core = null, db = null, offset = 0, followed = '', ref = null, timer = null, strip = null, parts = {}, tick = 0;
  var shifted = [], zoomed = false, lastShown = false;

  function loadCore(base) {
    if (root.B3ClassTimerCore) return Promise.resolve(root.B3ClassTimerCore);
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = new URL('class-timer-core.js?v=20261214-timer1', base).href;
      s.onload = function () { resolve(root.B3ClassTimerCore); }; s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  function now() { return Date.now() + offset; }
  function muted() { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { return false; } }

  // ---------- the strip ----------
  function build() {
    if (strip) return strip;
    var style = document.createElement('style');
    style.id = 'b3ClassTimerStyle';
    style.textContent = [
      '#b3ClassTimerStrip{display:flex;align-items:center;justify-content:center;gap:10px;box-sizing:border-box;width:100%;height:' + STRIP_H + 'px;padding:0 48px;margin:0;',
      'background:#1e3a8a;color:#fff;font:800 16px/1 system-ui,Segoe UI,Arial,sans-serif;position:absolute;top:0;left:0;right:0;z-index:2147483000;overflow:hidden}',
      '#b3ClassTimerStrip[hidden]{display:none!important}',
      '#b3ClassTimerStrip[data-state=paused]{background:#475569}',
      '#b3ClassTimerStrip[data-state=done]{background:#b91c1c}',
      '#b3ClassTimerStrip[data-flash]{animation:b3TimerFlash 1s steps(2,start) infinite}',
      '@keyframes b3TimerFlash{50%{background:#fde047;color:#7f1d1d}}',
      '@media (prefers-reduced-motion:reduce){#b3ClassTimerStrip[data-flash]{animation:none}}',
      '#b3ClassTimerStrip .b3t-time{font-variant-numeric:tabular-nums;font-size:19px;white-space:nowrap}',
      '#b3ClassTimerStrip .b3t-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700}',
      '#b3ClassTimerStrip .b3t-label:empty{display:none}',
      '#b3ClassTimerStrip .b3t-mute{position:absolute;right:8px;top:50%;transform:translateY(-50%);width:30px;height:24px;padding:0;border:0;border-radius:8px;',
      'background:#ffffff2e;color:#fff;font:16px/24px system-ui,sans-serif;cursor:pointer}',
      '#b3ClassTimerStrip .b3t-mute:focus-visible{outline:3px solid #fde047;outline-offset:1px}',
      '@media print{#b3ClassTimerStrip{display:none!important}}'
    ].join('');
    (document.head || document.documentElement).appendChild(style);
    strip = document.createElement('div');
    strip.id = 'b3ClassTimerStrip'; strip.hidden = true;
    strip.setAttribute('role', 'timer'); strip.setAttribute('aria-label', 'Class timer from your teacher');
    parts.icon = document.createElement('span'); parts.icon.setAttribute('aria-hidden', 'true'); parts.icon.textContent = '⏱';
    parts.time = document.createElement('span'); parts.time.className = 'b3t-time';
    parts.label = document.createElement('span'); parts.label.className = 'b3t-label';
    parts.live = document.createElement('span'); parts.live.setAttribute('aria-live', 'assertive'); parts.live.setAttribute('data-overlap-ok', 'screen-reader only text, not drawn');
    parts.live.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)';
    parts.mute = document.createElement('button'); parts.mute.type = 'button'; parts.mute.className = 'b3t-mute';
    parts.mute.addEventListener('click', function () {
      try { localStorage.setItem(MUTE_KEY, muted() ? '0' : '1'); } catch (e) { /* private mode: stays as it was */ }
      paintMute();
    });
    strip.append(parts.icon, parts.time, parts.label, parts.live, parts.mute);
    paintMute();
    return strip;
  }
  function paintMute() {
    var m = muted();
    parts.mute.textContent = m ? '🔕' : '🔔';
    parts.mute.title = m ? 'Sound is off. Turn the timer beep on' : 'Turn the timer beep off';
    parts.mute.setAttribute('aria-label', parts.mute.title);
    parts.mute.setAttribute('aria-pressed', m ? 'true' : 'false');
  }
  // At the top of the document, before <body> (the page's own layout never sees it).
  function place() {
    if (!document.body) return;
    var html = document.documentElement;
    if (strip.parentNode !== html || strip.nextSibling !== document.body) html.insertBefore(strip, document.body);
  }
  // The room for it: 32px more top padding on <html>, border-box so html{height:100%} pages keep fitting the window.
  var room = null;
  function makeRoom(on) {
    var h = document.documentElement;
    if (on && room && h.style.boxSizing !== 'border-box') { h.style.paddingTop = room.pad; room = null; }   // the page reset <html>'s style: make room again
    if (on && !room) {
      room = { pad: h.style.paddingTop, box: h.style.boxSizing };
      var pad = parseFloat(getComputedStyle(h).paddingTop) || 0;
      h.style.boxSizing = 'border-box';
      h.style.paddingTop = (pad + STRIP_H) + 'px';
    } else if (!on && room) {
      h.style.paddingTop = room.pad; h.style.boxSizing = room.box; room = null;
    }
  }

  // A bar the page pins to the very top (position fixed, or absolute against the window) moves down below the strip.
  // Measured on screen, so it is right also while the page is shrunk to fit (fit() below).
  function againstWindow(el, cs) {
    if (cs.position === 'fixed') return true;
    if (cs.position !== 'absolute') return false;
    for (var p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      var ps = getComputedStyle(p);
      if (ps.position !== 'static' || ps.transform !== 'none' || ps.filter !== 'none' || ps.contain === 'paint' || ps.contain === 'strict' || ps.contain === 'content') return false;
    }
    return true;
  }
  function shiftPinned(on) {
    if (!on) {
      shifted.forEach(function (s) {
        if (!s.el.isConnected) return;
        s.el.style.top = s.top;
        if (s.tall) { s.el.style.bottom = s.bottom; s.el.style.height = s.height; }
        s.el.removeAttribute('data-b3-timer-shifted');
      });
      shifted = [];
      return;
    }
    var zf = zoomed ? zoomFactor : 1, body = document.body;
    if (!body) return;
    // The body's own children first, always: covers and pinned bars are added there, often at the end of a big page,
    // beyond the cap on the deeper scan.
    var list = Array.prototype.slice.call(body.children), deep = body.getElementsByTagName('*');
    for (var d = 0; d < deep.length && d < 4000; d++) if (deep[d].parentElement !== body) list.push(deep[d]);
    for (var i = 0; i < list.length; i++) {
      var el = list[i], cs = getComputedStyle(el);
      if ((cs.position !== 'fixed' && cs.position !== 'absolute') || cs.display === 'none') continue;
      var r = el.getBoundingClientRect();
      if (r.height <= 0 || r.width <= 0 || r.top >= STRIP_H - 0.5 || r.bottom <= 0) continue;
      // Full-screen covers ("Games are closed", dialogs' backdrops) start below the strip too and lose 32px of height, so
      // neither hides the other. Only fixed ones: an absolute one that tall is the page's own layout.
      var tall = r.height > innerHeight * 0.5;
      if (tall && cs.position !== 'fixed') continue;
      if (cs.position === 'absolute' && (scrollY > 0 || !againstWindow(el, cs))) continue;
      if (cs.position === 'fixed' && !againstWindow(el, cs)) continue;
      var top = parseFloat(cs.top);
      if (!Number.isFinite(top)) continue;
      if (!el.hasAttribute('data-b3-timer-shifted')) {
        shifted.push({ el: el, top: el.style.top, tall: tall, bottom: el.style.bottom, height: el.style.height });
        el.setAttribute('data-b3-timer-shifted', '1');
      }
      el.style.top = (top + (STRIP_H - r.top) / zf) + 'px';
      // A cover sized by height (100vh) instead of top+bottom would now hang off the bottom: it is held to the window's bottom.
      if (tall && el.getBoundingClientRect().bottom > innerHeight + 1) { el.style.height = 'auto'; el.style.bottom = '0px'; }
    }
    shifted = shifted.filter(function (s) { return s.el.isConnected; });
  }
  // A page built from 100vh screens that filled the window exactly would get a scrollbar from the strip's room: it is shrunk just
  // enough to fit (zoom scales vh too). Checked again while the strip shows, since many pages draw their screens after loading.
  var fitBefore = '', zoomFactor = 1;
  function fit(on) {
    var body = document.body, se = document.scrollingElement || document.documentElement;
    if (!body) return;
    if (!on) {
      if (zoomed) { body.style.zoom = fitBefore; zoomed = false; zoomFactor = 1; }
      return;
    }
    var h = se.scrollHeight;
    if (zoomed) {
      // The page grew into a normal scrolling page: shrinking no longer helps, so it goes back to full size.
      if (h > innerHeight + 2 * STRIP_H) { body.style.zoom = fitBefore; zoomed = false; zoomFactor = 1; }
      return;
    }
    // Only when the strip itself is what tipped it over (the page did not scroll without it).
    if (h <= innerHeight + 1 || h - STRIP_H > innerHeight + 1) return;
    fitBefore = body.style.zoom || '';
    zoomFactor = Math.max(0.85, (innerHeight - STRIP_H) / innerHeight);
    body.style.zoom = String(zoomFactor);
    zoomed = true;
  }
  function show(on) {
    if (on === lastShown && (!on || strip.isConnected)) return;
    lastShown = on;
    if (on) { place(); strip.hidden = false; makeRoom(true); fit(true); shiftPinned(true); }
    else { strip.hidden = true; shiftPinned(false); fit(false); makeRoom(false); }
  }

  // ---------- the beep ----------
  function beeped(id) {
    try { var list = JSON.parse(sessionStorage.getItem(BEEPED_KEY) || '[]'); return list.indexOf(id) >= 0; } catch (e) { return false; }
  }
  function markBeeped(id) {
    try { var list = JSON.parse(sessionStorage.getItem(BEEPED_KEY) || '[]'); list.push(id); sessionStorage.setItem(BEEPED_KEY, JSON.stringify(list.slice(-20))); } catch (e) { /* ignore */ }
  }
  // Three soft, short tones (not an alarm). Browsers may block sound until the boy has touched the page: then it is silent.
  function beep() {
    if (muted()) return;
    try {
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return;
      var ctx = new AC(), t0 = ctx.currentTime + 0.05;
      [0, 0.45, 0.9].forEach(function (d) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = 660;
        g.gain.setValueAtTime(0.0001, t0 + d);
        g.gain.exponentialRampToValueAtTime(0.12, t0 + d + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.32);
        o.connect(g); g.connect(ctx.destination); o.start(t0 + d); o.stop(t0 + d + 0.35);
      });
      setTimeout(function () { try { ctx.close(); } catch (e) { /* ignore */ } }, 2000);
      root.__b3ClassTimerBeeps = (root.__b3ClassTimerBeeps || 0) + 1;   // for tests
    } catch (e) { /* no sound on this device */ }
  }

  // ---------- painting every half second ----------
  var lastState = '', lastSpoken = 0;
  function paint() {
    if (!core) return;
    var t = timer, n = now(), st = core.status(t, n);
    if (st === 'none') { show(false); lastState = st; return; }
    build();
    var left = core.remaining(t, n);
    strip.setAttribute('data-state', st);
    strip.toggleAttribute('data-flash', core.flashing(t, n));
    parts.time.textContent = st === 'done' ? "Time's up!" : core.format(left) + (st === 'paused' ? ' (paused)' : '');
    parts.label.textContent = t.label ? core.cleanLabel(t.label) : '';
    parts.label.title = parts.label.textContent;
    if (st === 'done' && lastState !== 'done') {
      parts.live.textContent = "Time's up!";
      if (t.state === 'running' && t.runId && !beeped(t.runId)) {
        markBeeped(t.runId);
        // Only right at 0 (a boy who opens a page a minute later is not beeped at).
        if (n - Number(t.endsAt) < 15000) beep();
      }
    } else if (st !== 'done' && (lastState !== st || n - lastSpoken > 60000)) {
      lastSpoken = n; parts.live.textContent = (t.label ? core.cleanLabel(t.label) + ': ' : '') + core.spoken(left) + (st === 'paused' ? ', paused' : '');
    }
    lastState = st;
    show(true);
  }

  // ---------- following the class ----------
  // A boy may read only the timer of the class he is signed in to (his sign-in names it), so that is the class followed.
  function tokenClass() {
    try {
      var u = root.firebase && root.firebase.auth && root.firebase.auth().currentUser;
      if (!u || typeof u.getIdTokenResult !== 'function') return Promise.resolve('');
      return u.getIdTokenResult().then(function (r) { var c = r && r.claims && r.claims.b3ClassId; return ID.test(String(c || '')) ? String(c) : ''; }, function () { return ''; });
    } catch (e) { return Promise.resolve(''); }
  }
  function follow(cid) {
    if (cid === followed) return;
    if (ref) { try { ref.off(); } catch (e) { /* ignore */ } ref = null; }
    followed = cid; timer = null; paint();
    if (!cid || !db) return;
    var r = ref = db.ref('classTimer/' + WS + '/' + cid);
    r.on('value', function (snap) {
      if (r !== ref) return;
      var v = snap.val();
      timer = core.isRecord(v) ? v : null;
      paint();
    }, function () {
      // Refused (a class without the timer, or a sign-in that changed): no strip, try again shortly.
      if (r !== ref) return;
      ref = null; followed = ''; timer = null; paint();
    });
  }
  function refresh() { tokenClass().then(function (cid) { follow(cid); }); }

  function start(database, opts) {
    if (db || !database || root.top !== root) return;
    db = database;
    var base = (opts && opts.base) || new URL('./', location.href);
    loadCore(base).then(function (c) {
      core = c;
      if (!core) return;
      try { db.ref('.info/serverTimeOffset').on('value', function (s) { offset = Number(s.val()) || 0; }); } catch (e) { /* own clock */ }
      refresh();
      setInterval(refresh, 15000);   // a new sign-in (another class) is picked up by itself
      root.addEventListener('b3:current-class', refresh);
      root.addEventListener('fttStudentSignedIn', refresh);
      var n = 0;
      tick = setInterval(function () { paint(); if (lastShown) { place(); makeRoom(true); if (++n % 2 === 0) fit(true); if (n % 6 === 0 || added) { added = false; shiftPinned(true); } } }, 500);
      // Something new on the page (a "closed" cover, a top bar): it is moved below the strip at the next tick, not seconds later.
      var added = false;
      try { new MutationObserver(function () { added = true; }).observe(document.body || document.documentElement, { childList: true }); } catch (e) { /* the regular check still runs */ }
    }).catch(function () { /* no timer on this page */ });
  }

  root.B3ClassTimerStudent = {
    start: start,
    // For tests: what the strip shows right now.
    state: function () { return { classId: followed, shown: lastShown, timer: timer, zoomed: zoomed }; }
  };
})(window);
