'use strict';
/* One small neutral loading state for every page (the "no flash" rule).
   A page must never show an old, default or "still deciding" screen first ("Checking your sign-in…", "No games are on right
   now", the old arcade, a default layout). Until the page knows who you are and what to show it shows only this: a plain
   screen with one small spinner and no words. Then the real screen appears once.

   Use (first script in <head>, before anything is painted):
     <script src="/b3-loading.js"></script>
     <script>B3Loading.hold('page');</script>
   and when the page knows what to show:   B3Loading.release('page');
   or let the page tell us itself:         B3Loading.watch('page', ['#gate', '#app'], function () { return !document.querySelector('#gate .b3-spinner'); });
   Inside a block that loads data later, put  B3Loading.spinnerHTML()  (a ready-made <span class="b3-spinner">).
   The cover never blocks clicks (pointer-events:none): it only hides what is not ready. Safety: a hold never lasts longer than maxMs (default 10 s), so a failed request shows the page's own error instead of
   a spinner for ever. Several holds can be open at once; the cover stays until the last one is released. */
(function (root) {
  var CLASS = 'b3-loading';
  var STYLE_ID = 'b3-loading-style';
  var CSS =
    '.b3-spinner{display:inline-block;width:26px;height:26px;border:3px solid #cbd5e1;border-top-color:#475569;border-radius:50%;animation:b3-spin .8s linear infinite;vertical-align:middle}' +
    '@keyframes b3-spin{to{transform:rotate(360deg)}}' +
    'html.' + CLASS + '::before{content:"";position:fixed;left:0;top:0;right:0;bottom:0;background:#f4f7fb;z-index:2147483000;pointer-events:none}' +
    'html.' + CLASS + '::after{content:"";position:fixed;left:50%;top:42%;width:26px;height:26px;margin:-16px 0 0 -16px;border:3px solid #cbd5e1;border-top-color:#475569;border-radius:50%;animation:b3-spin .8s linear infinite;z-index:2147483001;pointer-events:none}' +
    '@media (prefers-reduced-motion:reduce){.b3-spinner,html.' + CLASS + '::after{animation-duration:2.4s}}';

  // The pure part (unit tested): a set of open holds. count() > 0 means "keep the cover on".
  function createHolds() {
    var open = {};
    return {
      hold: function (key) { open[key || 'page'] = true; },
      release: function (key) { delete open[key || 'page']; },
      count: function () { return Object.keys(open).length; }
    };
  }

  // Words a page shows while it is still working out who you are or what to show. While any of them is on screen the page
  // is not ready: the cover stays. (Unit tested.)
  var DECIDING = [
    /checking (your )?(teacher account|account|sign-?in|teacher access|signed-in google account)/i,
    /\bloading (your )?(classes|class|teacher sign-?in)\b[^.\n]{0,10}(…|\.\.\.)/i,   // not small widgets such as "Loading weather…"
    /opening fun torah tools/i,
    /waiting for (your )?(sign-?in|account)/i
  ];
  function isDeciding(text) { text = String(text || ''); for (var i = 0; i < DECIDING.length; i++) if (DECIDING[i].test(text)) return true; return false; }

  var api = { createHolds: createHolds, isDeciding: isDeciding, CSS: CSS, spinnerHTML: function () { return '<span class="b3-spinner" role="status" aria-label="Loading"></span>'; } };
  if (typeof module === 'object' && module.exports) module.exports = api;
  var doc = root.document;
  if (!doc || !doc.documentElement) return;
  if (root.B3Loading && root.B3Loading.hold) return;

  var html = doc.documentElement;
  var holds = createHolds();
  var timers = {};
  function ensureStyle() {
    if (doc.getElementById(STYLE_ID)) return;
    var style = doc.createElement('style');
    style.id = STYLE_ID; style.textContent = CSS;
    (doc.head || html).appendChild(style);
  }
  function sync() {
    if (holds.count() > 0) { html.classList.add(CLASS); html.setAttribute('aria-busy', 'true'); }
    else { html.classList.remove(CLASS); html.removeAttribute('aria-busy'); }
  }
  api.hold = function (key, maxMs) {
    key = key || 'page'; ensureStyle(); holds.hold(key); sync();
    if (timers[key]) clearTimeout(timers[key]);
    timers[key] = setTimeout(function () { api.release(key); }, maxMs || 10000);
  };
  api.release = function (key) {
    key = key || 'page';
    if (timers[key]) { clearTimeout(timers[key]); delete timers[key]; }
    holds.release(key); sync();
  };
  api.isHeld = function () { return holds.count() > 0; };
  // Releases `key` the first time isDone() is true, checked now and after every change to the watched elements.
  api.watch = function (key, selectors, isDone) {
    function check() { try { if (isDone()) { if (observer) observer.disconnect(); api.release(key); return true; } } catch (e) {} return false; }
    var observer = null;
    function start() {
      if (check()) return;
      if (typeof MutationObserver === 'function') {
        observer = new MutationObserver(check);
        observer.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
      } else setInterval(check, 100);
    }
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
  };
  // The one-line fix for a page with its own "Checking your account…" / "Loading…" text: hold the cover from the first paint
  // until that text is gone from the screen (and has stayed gone for about a third of a second, so text added a moment later
  // is still caught), or maxMs (default 6 s) has passed. Nothing else on the page needs to change.
  api.holdUntilDecided = function (maxMs) {
    api.hold('deciding', maxMs || 6000);
    var quiet = 0;
    function tick() {
      if (!api.isHeld()) return;
      var body = doc.body, text = body ? (body.innerText || '') : '';
      if (!body || isDeciding(text) || doc.readyState === 'loading') quiet = 0; else quiet += 1;
      if (quiet >= 4) { api.release('deciding'); return; }
      setTimeout(tick, 80);
    }
    setTimeout(tick, 80);
  };
  // For a page that shows a sign-in prompt until it knows who you are: releases `key` once the site's sign-in check
  // (B3SiteSettings.onAuthStateChanged) has answered the first time, so a signed-in teacher never sees the prompt first.
  api.releaseOnAuth = function (key) {
    var tries = 0;
    (function wait() {
      var s = root.B3SiteSettings;
      if (s && typeof s.onAuthStateChanged === 'function') {
        var fired = false;
        s.onAuthStateChanged(function () { if (fired) return; fired = true; setTimeout(function () { api.release(key); }, 60); });
      } else if (++tries < 200) setTimeout(wait, 50);
    })();
  };
  ensureStyle();
  root.B3Loading = api;
  // Declarative use (no inline script, so the page's own script order and tests are untouched). On the <script> tag:
  //   data-hold="decided"           hold until the page's own "Checking… / Loading…" wording is gone
  //   data-hold="page" data-until="css selector"   hold until document.querySelector(selector) finds something
  //   data-auth="1"                 also hold until the first sign-in answer (B3SiteSettings.onAuthStateChanged)
  //   data-label="Loading…"         a short word under the spinner (sign-in pages, so a teacher sees it is loading, not stuck)
  var me = doc.currentScript;
  var label = me && me.getAttribute('data-label');
  if (label && /^[\w .,'…-]{1,30}$/.test(label)) {
    var labelStyle = doc.createElement('style');
    labelStyle.id = 'b3-loading-label';
    labelStyle.textContent = 'html.' + CLASS + '::before{content:' + JSON.stringify(label) + ';display:flex;justify-content:center;align-items:flex-start;' +
      'box-sizing:border-box;padding-top:calc(42vh + 22px);font:600 16px/1.2 system-ui,-apple-system,"Segoe UI",Arial,sans-serif;color:#475569}';
    (doc.head || html).appendChild(labelStyle);
  }
  if (me && me.getAttribute('data-hold')) {
    if (me.getAttribute('data-hold') === 'decided') api.holdUntilDecided();
    else {
      api.hold('page');
      var until = me.getAttribute('data-until');
      if (until) api.watch('page', [], function () { try { return !!doc.querySelector(until); } catch (e) { return true; } });   // a browser that cannot read the selector shows the page at once
    }
    if (me.getAttribute('data-auth')) { api.hold('auth'); api.releaseOnAuth('auth'); }
  }
})(typeof window !== 'undefined' ? window : globalThis);
