/*
 * sols.tools is the only address the site runs on. If a page is ever opened on the
 * old funtorahtools.com address, send the browser to the same path on sols.tools.
 * Runs before the page does anything else. It does nothing on sols.tools, on staging
 * or on localhost. The permanent (301) redirect itself is a Cloudflare rule; this is
 * the fallback for any request that reaches the old host's GitHub Pages copy.
 */
(function () {
  var host = String(location.hostname || '').toLowerCase();
  if (host !== 'funtorahtools.com' && host !== 'www.funtorahtools.com') return;
  location.replace('https://sols.tools' + location.pathname + location.search + location.hash);
})();

/*
 * Sign-in relay (21 Dec 2026): some home internet filters block identitytoolkit.googleapis.com and
 * securetoken.googleapis.com, so a boy whose passcode is right still cannot finish signing in. Firebase sends those
 * calls through the page's fetch; this wraps fetch for exactly three of them (signInWithCustomToken, lookup, token
 * refresh). It always tries Google first. Only when Google cannot be reached (network error, or no answer in 10 s)
 * is the same request sent to our own function funTorahSignInRelay, which passes it on to Google
 * (backend/functions/signin-relay-core.cjs). After one relay success the tab uses the relay first for 12 hours.
 * Every other request, and every other address, is left exactly as it was. Runs first, before Firebase loads.
 */
(function (root) {
  'use strict';
  var RELAY_ROUTES = [
    [/^https:\/\/identitytoolkit\.googleapis\.com\/v1\/(accounts:(?:signInWithCustomToken|lookup))(\?[^#]*)?$/, 'it/v1/'],
    [/^https:\/\/securetoken\.googleapis\.com\/v1\/(token)(\?[^#]*)?$/, 'st/v1/']
  ];
  var LIVE = 'https://us-central1-b3-games.cloudfunctions.net/funTorahSignInRelay/';
  var STAGING = 'https://us-central1-fun-torah-tools-staging.cloudfunctions.net/funTorahSignInRelay/';
  var KEY = 'b3SignInRelayUntil', REMEMBER_MS = 12 * 60 * 60 * 1000, DIRECT_TIMEOUT_MS = 10000;

  // Which relay this site may use ('' = none: other sites, localhost, file pages).
  function relayBase(hostname) {
    var host = String(hostname || '').toLowerCase();
    if (host === 'sols.tools' || host === 'www.sols.tools' || host === 'simchacohen1.github.io') return LIVE;
    if (host === 'fun-torah-tools-staging.web.app' || /^fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/.test(host)) return STAGING;
    return '';
  }
  // The relay address for one of the three Google sign-in calls, or '' for anything else.
  function relayUrl(url, base) {
    if (!base) return '';
    for (var i = 0; i < RELAY_ROUTES.length; i++) {
      var m = RELAY_ROUTES[i][0].exec(String(url || ''));
      if (m) return base + RELAY_ROUTES[i][1] + m[1] + (m[2] || '');
    }
    return '';
  }
  var api = { relayBase: relayBase, relayUrl: relayUrl, KEY: KEY };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (!root || root.B3SignInRelay || typeof root.fetch !== 'function') return;
  root.B3SignInRelay = api;

  var original = root.fetch;
  function store() { try { return root.sessionStorage; } catch (e) { return null; } }
  function relayFirst() { var s = store(); try { return !!s && Number(s.getItem(KEY) || 0) > Date.now(); } catch (e) { return false; } }
  function remember() { var s = store(); try { if (s) s.setItem(KEY, String(Date.now() + REMEMBER_MS)); } catch (e) { /* private mode */ } }
  function send(url, init) { return original.call(root, url, init); }
  // Google directly, but give up after DIRECT_TIMEOUT_MS so a filter that silently drops the request does not
  // leave the boy waiting for Firebase's own 30-second limit.
  function direct(url, init) {
    if (typeof root.AbortController !== 'function' || (init && init.signal)) return send(url, init);
    var controller = new root.AbortController();
    var timer = setTimeout(function () { controller.abort(); }, DIRECT_TIMEOUT_MS);
    var opts = {}; for (var k in (init || {})) opts[k] = init[k];
    opts.signal = controller.signal;
    return send(url, opts).then(function (res) { clearTimeout(timer); return res; }, function (err) { clearTimeout(timer); throw err; });
  }

  root.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && typeof input.href === 'string' ? input.href : '');
    var target = url ? relayUrl(url, relayBase(root.location && root.location.hostname)) : '';
    // Not one of the three calls, or a body that cannot be sent twice: leave it alone.
    if (!target || (init && init.body != null && typeof init.body !== 'string')) return original.apply(this, arguments);
    if (relayFirst()) return send(target, init).catch(function () { return send(url, init); });
    return direct(url, init).catch(function (err) {
      return send(target, init).then(function (res) { remember(); return res; }, function () { throw err; });
    });
  };
})(typeof window !== 'undefined' ? window : null);

/*
 * "Is he in the middle of something?" (24 Dec 2026): one answer for every script that loads a page again or moves a boy to another
 * page by itself (class change, new version, sols.tools view change, slow-load retry, Firebase retry, Follow Teacher, the lesson card).
 * While B3UnsavedWork.busy() is true they wait and look again later; none of them may skip this.
 * Busy = a microphone recording is running or ended a moment ago (its upload is starting), something on the page is marked
 * data-ftt-unsaved="true", or the page itself says no to the event ftt:before-follow-navigation (its own unsaved work).
 * If something OUTSIDE the site refreshes the browser during a recording, the browser asks first (beforeunload).
 */
(function (root) {
  'use strict';
  var AFTER_MS = 5000, MARKS = '.record-bar.recording, .rec-panel, [data-ftt-unsaved="true"], [data-follow-unsaved="true"]';
  if (!root || !root.document || root.B3UnsavedWork) return;
  var live = [], endedAt = 0;
  function recording() {
    var before = live.length;
    live = live.filter(function (r) { return r.state !== 'inactive'; });
    if (live.length < before) endedAt = Date.now();
    return live.length > 0;
  }
  function busy() {
    try {
      if (recording() || Date.now() - endedAt < AFTER_MS) return true;
      if (root.document.querySelector && root.document.querySelector(MARKS)) return true;
      if (typeof root.CustomEvent !== 'function' || typeof root.dispatchEvent !== 'function') return false;
      return root.dispatchEvent(new root.CustomEvent('ftt:before-follow-navigation', { cancelable: true, detail: { check: true } })) === false;
    } catch (e) { return false; }
  }
  // Runs go() now, or as soon as he is done.
  function whenFree(go) {
    if (!busy()) { go(); return; }
    var timer = root.setInterval(function () { if (!busy()) { root.clearInterval(timer); go(); } }, 2000);
  }
  var proto = root.MediaRecorder && root.MediaRecorder.prototype, start = proto && proto.start;
  if (typeof start === 'function') proto.start = function () {
    var rec = this, out = start.apply(rec, arguments);
    try {   // keeping track must never get in the way of the recording itself
      if (live.indexOf(rec) < 0) {
        live.push(rec);
        rec.addEventListener('stop', function () { live = live.filter(function (r) { return r !== rec; }); endedAt = Date.now(); }, { once: true });
      }
    } catch (e) {}
    return out;
  };
  if (root.addEventListener) root.addEventListener('beforeunload', function (e) { if (recording()) { e.preventDefault(); e.returnValue = ''; } });
  root.B3UnsavedWork = { recording: recording, busy: busy, whenFree: whenFree };
})(typeof window !== 'undefined' ? window : null);

/*
 * Slow internet (23 Dec 2026): boys saw a plain white page while a game page downloaded, and while the open/closed check
 * (game-gate.js hides the page until it knows) was waiting. It lives in this file because this is the first script on every
 * page, so it needs no extra download. While the page is blank it shows a "Loading…" screen, then says the internet is slow,
 * then offers "Try again". If one of the page's own scripts never arrived, or nothing came for a long time, it tries again by
 * itself (at most twice in ten minutes). Every retry first downloads the page's files fresh (what Ctrl+F5 does).
 * It only covers: it never opens anything. A page asks for it at once with B3SlowLoad.show() as the first thing in <body>.
 */
(function (root) {
  'use strict';
  var WORDS_MS = 800, SLOW_MS = 6000, BUTTON_MS = 12000, STUCK_MS = 45000, REFRESH_MAX_MS = 12000;
  var KEY = 'b3SlowLoadTries', MAX_AUTO = 2, WINDOW_MS = 10 * 60 * 1000;
  // What the screen says after `ms` (pure, tested): '' = the spinner only, so a fast page never flashes words.
  function stage(ms) { return ms < WORDS_MS ? '' : ms < SLOW_MS ? 'loading' : ms < BUTTON_MS ? 'slow' : 'button'; }
  function mayRetry(saved, now) { return !(saved && now - saved.at < WINDOW_MS && saved.n >= MAX_AUTO); }
  // Only a script written in the page's own HTML counts: one with its own fallback (onerror), Firebase (firebase-recover.js looks
  // after it) or another website's script does not.
  function countsAsMissing(el, origin) {
    if (!el || String(el.tagName).toUpperCase() !== 'SCRIPT' || !el.src || el.async || el.getAttribute('onerror')) return false;
    return el.src.indexOf(origin + '/') === 0 && !/\/vendor\/firebase\//.test(el.src);
  }
  var api = { stage: stage, mayRetry: mayRetry, countsAsMissing: countsAsMissing, KEY: KEY };
  if (typeof module === 'object' && module.exports) module.exports.slowLoad = api;
  var doc = root && root.document;
  if (!doc || !doc.documentElement || !doc.addEventListener || root.B3SlowLoad) return;
  root.B3SlowLoad = api;
  var html = doc.documentElement, started = Date.now(), box = null, timer = null, missing = false, retrying = false;

  function blank() {
    return doc.readyState === 'loading' && api.asked || !!doc.getElementById('b3-gate-hide-style') || (html.classList.contains('b3-loading') && api.asked);
  }
  // Downloads the page's own scripts and styles again, past the browser's saved copies, so the reload cannot use an old or broken one.
  api.refreshFiles = function (urls) {
    var list = urls || Array.prototype.map.call(doc.querySelectorAll('script[src],link[rel="stylesheet"][href]'), function (e) { return e.src || e.href; });
    list = list.filter(function (u, i) { return u.indexOf(root.location.origin + '/') === 0 && !/\/vendor\//.test(u) && list.indexOf(u) === i; });
    var all = Promise.all(list.map(function (u) { return root.fetch(u, { cache: 'reload', credentials: 'same-origin' }).then(function (r) { return r.text(); }).catch(function () { /* the reload asks again */ }); }));
    return Promise.race([all, new Promise(function (ok) { setTimeout(ok, REFRESH_MAX_MS); })]);
  };
  api.retry = function (byHand) {
    if (retrying) return;
    var saved = null, now = Date.now();
    try { saved = JSON.parse(root.sessionStorage.getItem(KEY) || 'null'); } catch (e) { /* none */ }
    if (!byHand && (!mayRetry(saved, now) || (root.B3UnsavedWork && root.B3UnsavedWork.busy()))) return;
    retrying = true;
    try { root.sessionStorage.setItem(KEY, JSON.stringify(byHand ? { n: 0, at: now } : { n: (saved && now - saved.at < WINDOW_MS ? saved.n : 0) + 1, at: now })); } catch (e) { if (!byHand) { retrying = false; return; } }
    api.asked = true; draw();
    api.refreshFiles().then(function () { root.location.reload(); });
  };
  function draw() {
    if (!box) {
      box = doc.createElement('div');
      box.id = 'b3-slow-load'; box.setAttribute('role', 'status'); box.setAttribute('data-overlap-ok', 'the loading screen; the page behind it is not shown yet');
      box.style.cssText = 'visibility:visible;position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483600;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:20px;box-sizing:border-box;background:#f4f7fb;color:#334155;font:600 20px/1.4 system-ui,"Segoe UI",Arial,sans-serif;text-align:center';
      box.innerHTML = '<style>@keyframes b3-slow{to{transform:rotate(360deg)}}</style><span aria-hidden="true" style="width:34px;height:34px;box-sizing:border-box;border:4px solid #cbd5e1;border-top-color:#2359a8;border-radius:50%;animation:b3-slow .8s linear infinite"></span>' +
        '<span data-words style="min-height:56px"></span><button type="button" hidden style="font:700 18px system-ui,Arial,sans-serif;padding:12px 26px;border:0;border-radius:12px;background:#2359a8;color:#fff;cursor:pointer">Try again</button>';
      box.querySelector('button').addEventListener('click', function () { api.retry(true); });
      html.appendChild(box);
    }
    var s = retrying ? 'retry' : stage(Date.now() - started), words = box.querySelector('[data-words]'), button = box.querySelector('button');
    var text = { '': '', loading: 'Loading…', slow: 'Loading… Your internet is slow, please wait.', button: 'Still loading… Your internet is slow. It keeps trying by itself.', retry: 'Trying again…' }[s];
    if (words.textContent !== text) words.textContent = text;
    button.hidden = s !== 'button'; button.style.display = button.hidden ? 'none' : '';
  }
  function hide() { if (box) { box.remove(); box = null; } }
  function tick() {
    if (retrying) return;
    if (blank()) {
      draw();
      if (Date.now() - started > STUCK_MS && doc.readyState === 'loading') { api.retry(); if (retrying) return; }
    } else {
      hide();
      if (missing && doc.readyState === 'complete') { missing = false; api.retry(); return; }
      if (doc.readyState === 'complete' && !missing) { clearInterval(timer); return; }
    }
  }
  api.show = function () { api.asked = true; tick(); };
  try { if (root.top !== root.self) { api.show = function () {}; return; } } catch (e) { return; }
  doc.addEventListener('error', function (e) { if (doc.readyState !== 'complete' && countsAsMissing(e.target, root.location.origin)) missing = true; }, true);
  timer = setInterval(tick, 150);
})(typeof window !== 'undefined' ? window : null);

/*
 * Seasonal Chanukah theme: one shared file, loaded from here so no page needs its own edit. It switches itself on
 * and off by the Hebrew date and does nothing on excluded pages (see chanukah-theme.js). Failures are harmless.
 */
(function () {
  try {
    if (window.top !== window.self || window.B3ChanukahTheme) return;
    var s = document.createElement('script');
    s.src = '/chanukah-theme.js?v=20261205-1';
    s.async = true;
    (document.head || document.documentElement).appendChild(s);
  } catch (e) {}
})();

/*
 * "Report a bug" button: one shared file, loaded from here so no page needs its own edit (see report-bug.js).
 * It is quiet until tapped, skips frames, Guest Mode and any page that sets <html data-no-report-bug>. Failures are harmless.
 */
(function () {
  try {
    if (window.top !== window.self || window.B3ReportBug || window.B3ReportBugStarted) return;
    var s = document.createElement("script");
    s.src = "/report-bug.js?v=20261223-settle1";
    s.async = true;
    (document.head || document.documentElement).appendChild(s);
  } catch (e) {}
})();

/*
 * Firebase safety net: if a page's Firebase scripts are still missing after loading (even after the fallback to our own
 * copy), it reloads by itself once or twice, then shows a "Try again" bar. See firebase-recover.js. Failures are harmless.
 */
(function () {
  try {
    if (window.top !== window.self || window.__b3FirebaseRecoverStarted) return;
    var s = document.createElement("script");
    s.src = "/firebase-recover.js?v=20261224-hold1";
    s.async = true;
    (document.head || document.documentElement).appendChild(s);
  } catch (e) {}
})();
