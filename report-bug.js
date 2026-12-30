/* "Report a bug" button for every sols.tools page (students and teachers).
 *
 * ONE shared file. Pages do not edit anything: domain-redirect.js (already on almost every page) loads this file.
 *
 * What the person sees: one small button, parked in a free corner of the page (it moves when something would sit under
 * it, so it never covers text or controls). One tap opens a small box: "Didn't work", "Stuck", "Looks wrong" (tap one
 * to send), an optional voice note, or "Send". No typing at all.
 *
 * What it captures by itself when the button is tapped: a screenshot (taken in the browser, see report-bug-shot.js),
 * the page address (no query string), the class, the last minute of taps and clicks (only the element's kind, id and type,
 * never its text or label, so no names; never what was typed), browser errors and failed requests. Who is signed in is decided by the server from the sign-in, not from this
 * file. NEVER captured: passwords or any password/passcode field, typed text, key presses, sign-in tokens.
 *
 * Light on purpose: it only keeps small lists in memory (60 seconds of taps, 20 errors, 20 failed requests), adds
 * passive listeners, and does nothing else until the button is tapped. The screenshot code is downloaded only then.
 * Never runs in frames, in print, in Guest Mode, or on a page that sets <html data-no-report-bug>.
 *
 * Boys also get "Suggest an idea" next to it (suggest-idea.js, downloaded only when tapped). It shares this file's corner,
 * screenshot and sign-in check, and the same server function.
 *
 * Saved by the server function bugReport (no database rules involved). Failures here are harmless and silent.
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (root) root.B3ReportBug = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  var FUNCTION_URL = 'https://us-central1-b3-games.cloudfunctions.net/bugReport';
  var KEEP_MS = 60 * 1000;
  var MAX_CLICKS = 40, MAX_ERRORS = 20, MAX_REQUESTS = 20;
  var SENSITIVE = /pass|passcode|\bpin\b|secret|token|otp|one-time|\bcode\b/i;
  var REASONS = [
    { id: 'didnt-work', label: "Didn't work" },
    { id: 'stuck', label: 'Stuck' },
    { id: 'looks-wrong', label: 'Looks wrong' }
  ];

  // ---------------------------------------------------------------- pure helpers (tested in node)
  function clip(text, max) { return String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, max); }

  // An address without its query string or hash (they can carry tickets and codes).
  function cleanUrl(value, max) {
    var text = String(value == null ? '' : value);
    try { var u = new URL(text, 'https://sols.tools'); text = (u.origin === 'https://sols.tools' || (root && root.location && u.origin === root.location.origin)) ? u.pathname : u.origin + u.pathname; }
    catch (e) { text = text.split(/[?#]/)[0]; }
    return clip(text.split(/[?#]/)[0], max || 160);
  }

  // A field whose content must never be captured: any password field, or one named like a password or passcode.
  function isSensitiveField(el) {
    if (!el || !el.tagName) return false;
    var tag = String(el.tagName).toLowerCase();
    if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') return false;
    var attr = function (n) { return (el.getAttribute && el.getAttribute(n)) || ''; };
    var type = String(el.type || attr('type') || '').toLowerCase();
    if (type === 'password') return true;
    if (el.hasAttribute && el.hasAttribute('data-private')) return true;
    return SENSITIVE.test([attr('name'), attr('id'), attr('placeholder'), attr('aria-label'), attr('autocomplete')].join(' '));
  }

  // What was tapped: ONLY the kind of element, its id and its type/role, e.g. button#go, input#name[text], div[role=tab].
  // NEVER its visible text, aria-label or title: those carry boys' and teachers' names ("Ask <name> to share",
  // "Hi, <name>!", a checklist heading). Never the value of a field, never what was typed.
  var SAFE_ID = /^[A-Za-z][A-Za-z0-9_-]{0,29}$/; // a code-style id is kept; anything else (spaces, quotes, long) is dropped
  function describeTarget(el) {
    if (!el || !el.tagName) return '';
    var node = el, hops = 0;
    while (node && hops < 4 && node.tagName && !/^(a|button|input|select|textarea|summary|label|option)$/i.test(node.tagName) &&
      !(node.getAttribute && /^(button|tab|link|switch|checkbox|menuitem)$/.test(node.getAttribute('role') || ''))) { node = node.parentElement; hops += 1; }
    if (!node || !node.tagName) node = el;
    var tag = String(node.tagName).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20);
    var id = SAFE_ID.test(String(node.id || '')) ? String(node.id) : '';
    var out = tag + (id ? '#' + id : '');
    var typed = tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button';
    var t = typed ? String(node.type || (node.getAttribute && node.getAttribute('type')) || '').toLowerCase().replace(/[^a-z-]/g, '').slice(0, 20) : '';
    if (t && tag !== 'button') out += '[' + t + ']';
    var role = String((node.getAttribute && node.getAttribute('role')) || '').toLowerCase().replace(/[^a-z-]/g, '').slice(0, 20);
    if (role) out += '[role=' + role + ']';
    if (tag !== 'button' && typed && isSensitiveField(node)) return out + ' (private field)';
    return out;
  }

  // Keep only the entries from the last `ms` milliseconds, newest last, and never more than `max`.
  function recent(list, now, ms, max) {
    var out = [];
    for (var i = 0; i < list.length; i++) if (now - list[i].at <= ms) out.push(list[i]);
    return out.slice(-max);
  }
  function push(list, item, max) { list.push(item); if (list.length > max * 2) list.splice(0, list.length - max); }

  // The report body (pure). `now` and the lists come from the page.
  function buildReport(o) {
    var now = o.now;
    var age = function (e) { return Math.max(0, Math.round((now - e.at) / 1000)); };
    return {
      reason: o.reason || '',
      page: { path: cleanUrl(o.href, 200), title: clip(o.title, 100) },
      classHint: /^[A-Za-z0-9_-]{1,100}$/.test(o.classHint || '') ? o.classHint : '',
      viewport: { w: o.w || 0, h: o.h || 0, dpr: o.dpr || 1 },
      ua: clip(o.ua, 200), lang: clip(o.lang, 20),
      clicks: recent(o.clicks, now, KEEP_MS, MAX_CLICKS).map(function (e) { return { t: age(e), what: e.what, path: e.path }; }),
      errors: recent(o.errors, now, 10 * KEEP_MS, MAX_ERRORS).map(function (e) { return { t: age(e), msg: e.msg, src: e.src, line: e.line }; }),
      requests: recent(o.requests, now, 10 * KEEP_MS, MAX_REQUESTS).map(function (e) { return { t: age(e), method: e.method, url: e.url, status: e.status, ms: e.ms }; }),
      screenshotMissing: !o.hasShot
    };
  }

  // Finds a free spot: the first candidate for which isFree(x, y, w, h) is true. Returns {x, y, w, h, compact} or null.
  function pickSpot(vw, vh, sizes, isFree) {
    var m = 8;
    for (var s = 0; s < sizes.length; s++) {
      var w = sizes[s].w, h = sizes[s].h, spots = [];
      spots.push([m, vh - h - m], [vw - w - m, vh - h - m], [vw - w - m, m], [m, m]);
      var x;
      for (x = m + 40; x < vw - w - m; x += 48) spots.push([x, vh - h - m]);
      var y;
      for (y = vh - h - m - 40; y > m; y -= 40) { spots.push([vw - w - m, y]); spots.push([m, y]); }
      for (x = m + 40; x < vw - w - m; x += 64) spots.push([x, m]);
      for (var i = 0; i < spots.length && i < 60; i++) {
        var sp = spots[i];
        if (sp[0] < 0 || sp[1] < 0) continue;
        if (isFree(sp[0], sp[1], w, h)) return { x: sp[0], y: sp[1], w: w, h: h, compact: !!sizes[s].compact };
      }
    }
    return null;
  }

  var api = { cleanUrl: cleanUrl, isSensitiveField: isSensitiveField, describeTarget: describeTarget, recent: recent, push: push, buildReport: buildReport, pickSpot: pickSpot, REASONS: REASONS, FUNCTION_URL: FUNCTION_URL };

  // ---------------------------------------------------------------- the page part (browser only)
  var win = root && root.window === root ? root : null;
  if (!win || !win.document) return api;
  var doc = win.document;
  if (win.B3ReportBugStarted) return api;
  try { if (win.top !== win.self) return api; } catch (e) { return api; }
  win.B3ReportBugStarted = true;
  var started = Date.now();

  var clicks = [], errors = [], requests = [];
  function cleanText(t, max) { return String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, max); }

  // ---- what happened lately (cheap, passive, memory only)
  function onClick(ev) {
    try {
      var el = ev.target && ev.target.nodeType === 1 ? ev.target : (ev.target && ev.target.parentElement);
      if (!el || (el.closest && el.closest('#b3-report-bug-root'))) return;
      push(clicks, { at: Date.now(), what: describeTarget(el), path: cleanUrl(win.location.href, 120) }, MAX_CLICKS);
    } catch (e) { /* never get in the way */ }
  }
  doc.addEventListener('click', onClick, { capture: true, passive: true });
  win.addEventListener('error', function (ev) {
    try {
      if (ev.target && ev.target !== win && ev.target.tagName) { // a picture, script or style that did not load
        var u = ev.target.src || ev.target.href || '';
        if (u) push(errors, { at: Date.now(), msg: 'Could not load ' + String(ev.target.tagName).toLowerCase(), src: cleanUrl(u, 120), line: 0 }, MAX_ERRORS);
        return;
      }
      push(errors, { at: Date.now(), msg: cleanText(ev.message, 240), src: cleanUrl(ev.filename || '', 120), line: ev.lineno || 0 }, MAX_ERRORS);
    } catch (e) { /* ignore */ }
  }, true);
  win.addEventListener('unhandledrejection', function (ev) {
    try { var r = ev.reason; push(errors, { at: Date.now(), msg: 'Unhandled: ' + cleanText(r && r.message ? r.message : r, 230), src: '', line: 0 }, MAX_ERRORS); } catch (e) { /* ignore */ }
  });
  try {
    var origFetch = win.fetch;
    if (typeof origFetch === 'function') {
      win.fetch = function (input, init) {
        var t0 = Date.now(), method = (init && init.method) || (input && input.method) || 'GET', url = (input && input.url) || input;
        var p = origFetch.apply(this, arguments);
        try { p.then(function (res) { if (res && !res.ok) push(requests, { at: Date.now(), method: method, url: cleanUrl(url, 160), status: res.status, ms: Date.now() - t0 }, MAX_REQUESTS); }, function () { push(requests, { at: Date.now(), method: method, url: cleanUrl(url, 160), status: 0, ms: Date.now() - t0 }, MAX_REQUESTS); }); } catch (e) { /* ignore */ }
        return p;
      };
    }
    var XHR = win.XMLHttpRequest && win.XMLHttpRequest.prototype;
    if (XHR && XHR.open && XHR.send) {
      var origOpen = XHR.open, origSend = XHR.send;
      XHR.open = function (method, url) { try { this.__b3rb = { method: method, url: url }; } catch (e) { /* ignore */ } return origOpen.apply(this, arguments); };
      XHR.send = function () {
        try {
          var info = this.__b3rb, t0 = Date.now(), xhr = this;
          if (info) xhr.addEventListener('loadend', function () { if (!xhr.status || xhr.status >= 400) push(requests, { at: Date.now(), method: info.method, url: cleanUrl(info.url, 160), status: xhr.status || 0, ms: Date.now() - t0 }, MAX_REQUESTS); });
        } catch (e) { /* ignore */ }
        return origSend.apply(this, arguments);
      };
    }
  } catch (e) { /* ignore */ }

  // ---- should the button exist on this page?
  function guest() { try { return win.sessionStorage.getItem('b3Games_guest') === '1' || (win.B3Guest && win.B3Guest.active && win.B3Guest.active()); } catch (e) { return false; } }
  function allowed() {
    var h = doc.documentElement;
    if (!h || h.hasAttribute('data-no-report-bug') || guest()) return false;
    return true;
  }

  // ---- the button, parked in a free spot
  var root_, btn, ideaBtn, student = false, seenUser = null, spot = null, dialogOpen = false, placeTimer = 0;
  var SIZES = [{ w: 120, h: 26 }, { w: 30, h: 30, compact: true }];
  // For a boy: both buttons side by side, then both as icons, then only the bug button (its box also leads to "Suggest an idea").
  var PAIR = 264, PAIR_COMPACT = 66;
  var STUDENT_SIZES = [{ w: PAIR, h: 26 }, { w: PAIR_COMPACT, h: 30, compact: true }].concat(SIZES);

  function el(tag, attrs, text) {
    var n = doc.createElement(tag);
    for (var k in attrs) if (attrs.hasOwnProperty(k)) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    return n;
  }
  function inside(node) { return node && node.closest && node.closest('#b3-report-bug-root'); }

  // Does this element, at this point, hold something that must not be covered (text, a control, a picture)?
  var textRectCache;
  function textRects(node) {
    var list = textRectCache.get(node);
    if (list) return list;
    list = [];
    var range = doc.createRange();
    for (var c = node.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3 && c.nodeValue && c.nodeValue.trim()) {
        range.selectNodeContents(c);
        var rs = range.getClientRects();
        for (var i = 0; i < rs.length; i++) list.push(rs[i]);
      }
    }
    textRectCache.set(node, list);
    return list;
  }
  var CONTROL = 'button,a[href],input,select,textarea,summary,[role=button],[role=tab],[role=link],[role=switch],[role=checkbox],img,video,option,label';
  function holdsContent(node, x, y) {
    if (!node || node === doc.documentElement || node === doc.body || inside(node)) return false;
    var tag = node.tagName;
    if (tag === 'CANVAS' || tag === 'IFRAME') return false; // drawing surfaces, like the site's overlap rule
    if (node.hasAttribute && node.hasAttribute('data-bug-avoid')) return true; // a whole bar (like the new-version bar) to keep clear of
    if (node.matches && node.matches(CONTROL)) return true;
    if (tag === 'svg' || (node.ownerSVGElement && !node.closest('svg').hasAttribute('data-bug-ignore'))) {
      var s = tag === 'svg' ? node : node.closest('svg'), r = s.getBoundingClientRect();
      if (r.width * r.height <= win.innerWidth * win.innerHeight * 0.4 && s.querySelector('path,circle,rect,line,polyline,polygon,ellipse,text,use,image')) return true;
      return false;
    }
    var rects = textRects(node);
    for (var i = 0; i < rects.length; i++) {
      var q = rects[i];
      if (x >= q.left - 3 && x <= q.right + 3 && y >= q.top - 3 && y <= q.bottom + 3) return true;
    }
    return false;
  }
  // The boy's permanent line at the bottom (#cpMirrorNote, activity-share.js) lets clicks through, so elementsFromPoint never
  // returns it: it is measured here instead.
  function noticeBox() { var n = doc.getElementById('cpMirrorNote'); return n ? n.getBoundingClientRect() : null; }
  function touches(b, x, y, w, h) { return !!b && x < b.right + 3 && x + w > b.left - 3 && y < b.bottom + 2 && y + h > b.top - 2; }
  // In a window too narrow for the buttons beside the line, "the bottom" is just above it.
  function floorFor(b, vh, w) { return b && b.left < 8 + w + 6 ? Math.floor(b.top) - 2 : vh; }
  function isFree(x, y, w, h) {
    if (touches(noticeBox(), x, y, w, h)) return false;
    var m = 6, x0 = x - m, y0 = y - m, x1 = x + w + m, y1 = y + h + m, vw = win.innerWidth, vh = win.innerHeight;
    for (var py = y0; py <= y1 + 11; py += 12) {
      for (var px = x0; px <= x1 + 11; px += 12) {
        var cx = Math.min(Math.max(px, 0), vw - 1), cy = Math.min(Math.max(py, 0), vh - 1);
        var stack = doc.elementsFromPoint(cx, cy);
        for (var i = 0; i < stack.length; i++) if (holdsContent(stack[i], cx, cy)) return false;
      }
    }
    return true;
  }

  // Is a boy signed in here? Only decides whether the idea button shows; the server checks again who is sending.
  // It only LOOKS at who is signed in (while the page settles and when it changes). It never subscribes to the page's sign-in,
  // so it cannot get in the way of it. The page's own Firebase may load after this file.
  function watchSignIn() {
    try {
      var fb = win.firebase;
      if (!fb || !fb.auth || !fb.apps || !fb.apps.length) return;
      var user = fb.auth().currentUser || null;
      if (user === seenUser) return;
      seenUser = user;
      var set = function (is) { if (user !== seenUser || is === student) return; student = is; spot = null; schedulePlace(0); };
      if (!user || !user.getIdTokenResult) { set(false); return; }
      user.getIdTokenResult().then(function (r) { set(!!(r.claims && r.claims.b3StudentRole === 'student')); }, function () { set(false); });
    } catch (e) { /* not ready yet */ }
  }

  function place() {
    placeTimer = 0;
    if (!root_ || dialogOpen || !allowed()) return;
    // The page is hidden while the access check runs (game-gate.js): nothing can be found at any spot then, so every spot looks free
    // and the button landed on the page's own home button. Choose a spot when the page is really shown.
    if (win.getComputedStyle(doc.documentElement).visibility === 'hidden') { schedulePlace(100); return; }
    textRectCache = new WeakMap();
    var vw = win.innerWidth, vh = floorFor(noticeBox(), win.innerHeight, PAIR);
    // Stay where we are while that spot is still free.
    var keep = null;
    if (spot) {
      root_.style.visibility = 'hidden'; // our own box must not count as "something in the way"
      if (isFree(spot.x, spot.y, spot.w, spot.h) && spot.x + spot.w <= vw && spot.y + spot.h <= vh) keep = spot;
    } else root_.style.visibility = 'hidden';
    var next = keep || pickSpot(vw, vh, student ? STUDENT_SIZES : SIZES, isFree);
    textRectCache = null;
    if (!next) { spot = null; root_.style.display = 'none'; root_.style.visibility = ''; return; }
    spot = next;
    root_.style.display = 'flex';
    root_.style.left = next.x + 'px'; root_.style.top = next.y + 'px';
    root_.style.width = next.w + 'px'; root_.style.height = next.h + 'px';
    btn.className = 'b3rb-btn b3rb-bug' + (next.compact ? ' b3rb-compact' : '');
    ideaBtn.className = 'b3rb-btn b3rb-idea' + (next.compact ? ' b3rb-compact' : '');
    ideaBtn.textContent = next.compact ? '💡' : '💡 Suggest an idea';
    ideaBtn.style.display = student && (next.w === PAIR || next.w === PAIR_COMPACT) ? 'block' : 'none';
    btn.textContent = next.compact ? '🐞' : '🐞 Report a bug';
    root_.style.visibility = '';
  }
  var SETTLE_EVERY_MS = 200, SETTLE_MS = 8000;
  var placeDue = 0;
  // A check that is due sooner is never pushed back: other changes on the page must not leave the button
  // sitting on something after the window was resized.
  function schedulePlace(delay) {
    var due = Date.now() + delay;
    if (placeTimer) { if (placeDue <= due) return; win.clearTimeout(placeTimer); }
    placeDue = due;
    placeTimer = win.setTimeout(place, delay);
  }

  var CSS = '#b3-report-bug-root{all:initial;position:fixed;z-index:2147483000;display:none;gap:6px;box-sizing:border-box;font-family:Arial,Helvetica,sans-serif}' +
    '#b3-report-bug-root *{box-sizing:border-box;font-family:Arial,Helvetica,sans-serif}' +
    '#b3-report-bug-root .b3rb-btn{display:block;flex:1 1 auto;min-width:0;height:100%;margin:0;padding:0 8px;border:1px solid rgba(100,116,139,.55);border-radius:999px;background:rgba(255,255,255,.88);color:#334155;font-size:12px;font-weight:700;line-height:1;cursor:pointer;white-space:nowrap;opacity:.7}' +
    '#b3-report-bug-root .b3rb-btn:hover,#b3-report-bug-root .b3rb-btn:focus-visible{opacity:1;outline:2px solid #2563eb;outline-offset:1px}' +
    '#b3-report-bug-root .b3rb-compact{padding:0;font-size:15px}' +
    '#b3-report-bug-dialog{all:initial;position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483001;display:flex;align-items:center;justify-content:center;background:rgba(15,23,42,.45);font-family:Arial,Helvetica,sans-serif}' +
    '#b3-report-bug-dialog *{box-sizing:border-box;font-family:Arial,Helvetica,sans-serif}' +
    '#b3-report-bug-dialog .b3rb-card{width:min(360px,calc(100vw - 24px));background:#fff;color:#1f2937;border-radius:16px;padding:16px 16px 14px;box-shadow:0 18px 50px rgba(15,23,42,.35)}' +
    '#b3-report-bug-dialog h2{margin:0 0 4px;font-size:18px}' +
    '#b3-report-bug-dialog p{margin:0 0 12px;font-size:13px;color:#475569;line-height:1.35}' +
    '#b3-report-bug-dialog .b3rb-row{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px}' +
    '#b3-report-bug-dialog button{border:1px solid #cbd5e1;background:#f8fafc;color:#1f2937;border-radius:12px;padding:10px 12px;font-size:14px;font-weight:700;cursor:pointer;min-height:40px}' +
    '#b3-report-bug-dialog button:hover,#b3-report-bug-dialog button:focus-visible{background:#e0f2fe;border-color:#38bdf8;outline:none}' +
    '#b3-report-bug-dialog .b3rb-reason{flex:1 1 90px}' +
    '#b3-report-bug-dialog .b3rb-go{background:#166534;border-color:#166534;color:#fff}' +
    '#b3-report-bug-dialog .b3rb-go:hover,#b3-report-bug-dialog .b3rb-go:focus-visible{background:#14532d;border-color:#14532d}' +
    '#b3-report-bug-dialog .b3rb-rec{background:#fee2e2;border-color:#fca5a5;color:#991b1b}' +
    '#b3-report-bug-dialog .b3rb-status{min-height:18px;margin:6px 0 0;font-size:13px;color:#475569}' +
    '#b3-report-bug-dialog .b3rb-err{color:#b91c1c;font-weight:700}' +
    '@media print{#b3-report-bug-root,#b3-report-bug-dialog{display:none!important}}';

  var dialog = null, shotPromise = null, shotValue = '', audioValue = '', recorder = null, recTimer = 0, closeTimer = 0, sending = false;

  function setStatus(text, isError) {
    var s = dialog && dialog.querySelector('.b3rb-status');
    if (!s) return;
    s.textContent = text || '';
    s.className = 'b3rb-status' + (isError ? ' b3rb-err' : '');
  }
  function closeDialog() {
    stopRecording(true);
    if (closeTimer) { win.clearTimeout(closeTimer); closeTimer = 0; }
    if (dialog && dialog.parentNode) dialog.parentNode.removeChild(dialog);
    dialog = null; dialogOpen = false; shotPromise = null; shotValue = ''; audioValue = '';
    if (btn) try { btn.focus(); } catch (e) { /* ignore */ }
    schedulePlace(50);
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = doc.createElement('script');
      s.src = src; s.async = true;
      s.onload = resolve; s.onerror = function () { reject(new Error('load')); };
      (doc.head || doc.documentElement).appendChild(s);
    });
  }
  // The screenshot, taken in the browser. Resolves '' (never rejects) when it cannot be taken.
  function takeShot() {
    var done = function (v) { return typeof v === 'string' && v.indexOf('data:image/jpeg') === 0 ? v : ''; };
    var run = function () { return Promise.resolve(win.B3ReportBugShot.capture({ ignore: '#b3-report-bug-root,#b3-report-bug-dialog,#b3-idea-dialog' })).then(done, function () { return ''; }); };
    if (win.B3ReportBugShot) return run();
    return loadScript(scriptBase() + 'report-bug-shot.js?v=20261206-1').then(run, function () { return ''; });
  }
  function scriptBase() {
    var cs = doc.currentScript, src = (cs && cs.src) || '';
    var mine = doc.querySelector('script[src*="report-bug.js"]');
    src = src || (mine && mine.src) || '';
    return src ? src.slice(0, src.lastIndexOf('/') + 1) : '/';
  }

  // The sign-in: the server decides who this is from the token. Signed out is fine (the report goes to the owner).
  function getToken() {
    return new Promise(function (resolve) {
      try {
        var fb = win.firebase;
        if (!fb || !fb.auth || !fb.apps || !fb.apps.length) return resolve({ token: '', student: false });
        var auth = fb.auth(), finish = function (user) {
          if (!user) return resolve({ token: '', student: false });
          user.getIdTokenResult().then(function (r) { resolve({ token: r.token, student: !!(r.claims && r.claims.b3StudentRole === 'student') }); }, function () { resolve({ token: '', student: false }); });
        };
        if (auth.currentUser) return finish(auth.currentUser);
        var timer = win.setTimeout(function () { off(); resolve({ token: '', student: false }); }, 2500);
        var off = auth.onAuthStateChanged(function (u) { win.clearTimeout(timer); off(); finish(u); });
      } catch (e) { resolve({ token: '', student: false }); }
    });
  }
  function classHint() {
    try {
      var q = new URLSearchParams(win.location.search).get('class') || win.sessionStorage.getItem('b3Games_studentClass') || '';
      return q;
    } catch (e) { return ''; }
  }

  function stopRecording(discard) {
    if (recTimer) { win.clearTimeout(recTimer); recTimer = 0; }
    var r = recorder; recorder = null;
    if (!r) return;
    try { r.__discard = !!discard; if (r.state !== 'inactive') r.stop(); else (r.__stream || { getTracks: function () { return []; } }).getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ }
  }
  function toggleRecording(button) {
    if (recorder) { stopRecording(false); return; }
    if (audioValue) { audioValue = ''; button.textContent = '🎤 Add a voice note'; button.classList.remove('b3rb-rec'); setStatus(''); return; }
    var md = win.navigator && win.navigator.mediaDevices;
    if (!md || !md.getUserMedia || !win.MediaRecorder) { setStatus('This computer cannot record a voice note.', true); return; }
    md.getUserMedia({ audio: true }).then(function (stream) {
      var mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].filter(function (m) { return win.MediaRecorder.isTypeSupported && win.MediaRecorder.isTypeSupported(m); })[0] || '';
      var rec = new win.MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 }), chunks = [];
      rec.__stream = stream;
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        stream.getTracks().forEach(function (t) { t.stop(); });
        if (rec.__discard || !dialog) return;
        var blob = new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' }), fr = new win.FileReader();
        fr.onload = function () {
          var url = String(fr.result || '');
          if (url.length > 600000) { setStatus('That voice note was too long. Try a shorter one.', true); return; }
          audioValue = url;
          button.textContent = '🎤 Voice note added (tap to remove)'; button.classList.remove('b3rb-rec');
          setStatus('Voice note added.');
        };
        fr.readAsDataURL(blob);
      };
      recorder = rec; rec.start();
      button.textContent = '⏹ Recording… tap to stop'; button.classList.add('b3rb-rec');
      setStatus('Talk now. It stops by itself after 20 seconds.');
      recTimer = win.setTimeout(function () { stopRecording(false); }, 20000);
    }, function () { setStatus('The microphone is not allowed on this computer.', true); });
  }

  function send(reason) {
    if (sending || !dialog) return;
    sending = true;
    setStatus('Sending…');
    stopRecording(false);
    // A voice note that is still being finished is picked up here.
    win.setTimeout(function () {
      Promise.all([shotPromise || Promise.resolve(''), getToken()]).then(function (got) {
        var shot = got[0] || shotValue, auth = got[1];
        var now = Date.now();
        var report = buildReport({
          now: now, reason: reason, href: win.location.href, title: doc.title, classHint: classHint(),
          w: win.innerWidth, h: win.innerHeight, dpr: win.devicePixelRatio, ua: win.navigator.userAgent, lang: win.navigator.language,
          clicks: clicks, errors: errors, requests: requests, hasShot: !!shot
        });
        var headers = { 'Content-Type': 'application/json' };
        if (auth.token) headers.Authorization = 'Bearer ' + auth.token;
        return win.fetch(FUNCTION_URL, { method: 'POST', headers: headers, body: JSON.stringify({ action: 'submit', report: report, screenshot: shot || '', audio: auth.token ? audioValue : '' }), cache: 'no-store' })
          .then(function (res) { return res.json().then(function (data) { return { ok: res.ok, data: data, student: auth.student }; }, function () { return { ok: res.ok, data: {}, student: auth.student }; }); });
      }).then(function (res) {
        sending = false;
        if (!dialog) return;
        // The server answers 429 + already:true when this boy sent one a moment ago (or 3 this hour): a friendly thank-you, not an error.
        var already = !res.ok && !!(res.data && res.data.already);
        if (!res.ok && !already) { setStatus((res.data && res.data.error) || 'It could not be sent. Check the internet and try again.', true); return; }
        var card = dialog.querySelector('.b3rb-card');
        card.innerHTML = '';
        card.appendChild(el('h2', {}, 'Thank you!'));
        card.appendChild(el('p', {}, already ? (res.data.error || 'We already got your report, thank you.') : res.data && res.data.routedTo === 'teacher' ? 'Your report went to your teacher.' : 'Your report was sent.'));
        var ok = el('button', { type: 'button', class: 'b3rb-go' }, 'Close');
        ok.addEventListener('click', closeDialog);
        card.appendChild(ok);
        closeTimer = win.setTimeout(closeDialog, 3500);
        try { ok.focus(); } catch (e) { /* ignore */ }
      }, function () { sending = false; setStatus('It could not be sent. Check the internet and try again.', true); });
    }, recorder ? 400 : 0);
  }

  // "Suggest an idea": its box is in suggest-idea.js, downloaded only when a boy taps it.
  function openIdea() {
    if (dialogOpen || !allowed()) return;
    dialogOpen = true;
    var closed = function () { dialogOpen = false; try { ideaBtn.focus(); } catch (e) { /* ignore */ } schedulePlace(50); };
    (win.B3SuggestIdea ? Promise.resolve() : loadScript(scriptBase() + 'suggest-idea.js?v=20261224-1')).then(function () {
      win.B3SuggestIdea.open({ el: el, takeShot: takeShot, getToken: getToken, url: FUNCTION_URL, page: { path: cleanUrl(win.location.href, 200), title: clip(doc.title, 100) }, onClose: closed });
    }).catch(closed);
  }

  function openDialog() {
    if (dialog || dialogOpen || !allowed()) return;
    dialogOpen = true; sending = false; audioValue = ''; shotValue = '';
    // The screenshot is taken now, of the page as it is (our own box is left out of it).
    shotPromise = takeShot().then(function (v) { shotValue = v; return v; });
    dialog = el('div', { id: 'b3-report-bug-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'b3rb-title', 'data-overlap-ok': 'a box the person opened on purpose' });
    var card = el('div', { class: 'b3rb-card' });
    card.appendChild(el('h2', { id: 'b3rb-title' }, 'Report a bug'));
    card.appendChild(el('p', {}, 'We already grabbed the screen and what just happened. You do not need to type anything.'));
    var row = el('div', { class: 'b3rb-row', role: 'group', 'aria-label': 'What went wrong?' });
    REASONS.forEach(function (r) {
      var b = el('button', { type: 'button', class: 'b3rb-reason', 'data-reason': r.id }, r.label);
      b.addEventListener('click', function () { send(r.id); });
      row.appendChild(b);
    });
    card.appendChild(row);
    var row2 = el('div', { class: 'b3rb-row' });
    var mic = el('button', { type: 'button', class: 'b3rb-mic' }, '🎤 Add a voice note');
    mic.addEventListener('click', function () { toggleRecording(mic); });
    var go = el('button', { type: 'button', class: 'b3rb-go b3rb-send' }, 'Send');
    go.addEventListener('click', function () { send(''); });
    var cancel = el('button', { type: 'button', class: 'b3rb-cancel' }, 'Cancel');
    cancel.addEventListener('click', closeDialog);
    row2.appendChild(mic); row2.appendChild(go); row2.appendChild(cancel);
    card.appendChild(row2);
    if (student) {
      var idea = el('button', { type: 'button', class: 'b3rb-to-idea' }, '💡 Suggest an idea instead');
      idea.addEventListener('click', function () { if (sending) return; closeDialog(); openIdea(); });
      card.appendChild(idea);
    }
    card.appendChild(el('div', { class: 'b3rb-status', 'aria-live': 'polite' }));
    dialog.appendChild(card);
    dialog.addEventListener('click', function (ev) { if (ev.target === dialog && !sending) closeDialog(); });
    dialog.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !sending) closeDialog(); });
    doc.body.appendChild(dialog);
    try { card.querySelector('.b3rb-reason').focus(); } catch (e) { /* ignore */ }
  }

  function start() {
    if (root_ || !doc.body || !allowed()) return;
    var style = el('style', { id: 'b3-report-bug-style' });
    style.textContent = CSS;
    (doc.head || doc.documentElement).appendChild(style);
    root_ = el('div', { id: 'b3-report-bug-root' });
    btn = el('button', { type: 'button', class: 'b3rb-btn b3rb-bug', 'aria-label': 'Report a bug', title: 'Report a bug' }, '🐞 Report a bug');
    btn.addEventListener('click', openDialog);
    root_.appendChild(btn);
    ideaBtn = el('button', { type: 'button', class: 'b3rb-btn b3rb-idea', 'aria-label': 'Suggest an idea', title: 'Suggest an idea', style: 'display:none' }, '💡 Suggest an idea');
    ideaBtn.addEventListener('click', openIdea);
    root_.appendChild(ideaBtn);
    doc.body.appendChild(root_);
    watchSignIn();
    place();
    // Keep out of the way when the page changes: resize, scroll, content changes (all debounced, all cheap).
    win.addEventListener('resize', function () { schedulePlace(100); });
    doc.addEventListener('scroll', function () { schedulePlace(40); }, { capture: true, passive: true });
    try { new win.MutationObserver(function (list) { watchSignIn(); for (var i = 0; i < list.length; i++) if (!inside(list[i].target)) { schedulePlace(300); return; } }).observe(doc.body, { childList: true, subtree: true, characterData: true }); } catch (e) { /* ignore */ }
    // While a page is settling, things move without being added (a font arrives, a row opens): look again often, then stop.
    // Game Show, 23 Dec 2026: the button sat on the home button until the check at 5 seconds.
    for (var at = SETTLE_EVERY_MS; at <= SETTLE_MS; at += SETTLE_EVERY_MS) win.setTimeout(place, at);
    for (at = 0; at <= SETTLE_MS; at += 2 * SETTLE_EVERY_MS) win.setTimeout(watchSignIn, at); // the page's Firebase may still be loading
    try { new win.ResizeObserver(function () { schedulePlace(60); }).observe(doc.body); } catch (e) { /* older browser: the checks above */ }
    try { doc.fonts.addEventListener('loadingdone', function () { schedulePlace(30); }); } catch (e) { /* ignore */ }
    // A keyboard way in for a page where there is no free corner: Alt+Shift+B.
    doc.addEventListener('keydown', function (ev) { if (ev.altKey && ev.shiftKey && (ev.key === 'B' || ev.key === 'b')) { ev.preventDefault(); openDialog(); } });
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
  win.addEventListener('load', function () { schedulePlace(300); });
  api.open = openDialog;
  return api;
});
