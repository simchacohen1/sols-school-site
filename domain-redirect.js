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
    s.src = "/report-bug.js?v=20261207-1";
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
