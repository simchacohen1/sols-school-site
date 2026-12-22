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
    s.src = "/report-bug.js?v=20261215-2";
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
    s.src = "/firebase-recover.js?v=20261207-1";
    s.async = true;
    (document.head || document.documentElement).appendChild(s);
  } catch (e) {}
})();
