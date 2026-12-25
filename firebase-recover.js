/*
 * Firebase recovery: if a page asked for Firebase's scripts and, after loading, some are still missing (gstatic.com was
 * blocked or slow and our own copy did not arrive either), the page cannot work. Instead of leaving a boy on a dead page it
 * reloads once or twice by itself (the usual fix: a second try gets the scripts), and after that shows a plain bar with a
 * "Try again" button. Loaded for every page by domain-redirect.js, so no page needs its own edit.
 *
 * The scripts themselves already fall back to our own copy (vendor/firebase/...) on each page; this is the safety net.
 * It never runs in frames, never touches a page that does not load Firebase, and the bar takes its own row (nothing is covered).
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && root.document) api.start();
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  var KEY = 'b3FirebaseRecoverTries', MAX_AUTO = 2, WINDOW_MS = 10 * 60 * 1000, CHECK_AFTER_MS = 2500;
  var MODULE = /\/firebase-(app|auth|database|storage|functions)(?:-compat)?\.js(?:[?#]|$)/;

  // Which Firebase parts the page's own script tags asked for.
  function wanted(srcs) {
    var out = {};
    (srcs || []).forEach(function (src) { var m = MODULE.exec(String(src || '')); if (m && /firebasejs|vendor\/firebase/.test(src)) out[m[1]] = true; });
    return Object.keys(out);
  }
  // Which of them are still not there.
  function missing(mods, fb) {
    return (mods || []).filter(function (m) { return m === 'app' ? !fb : !(fb && fb[m]); });
  }
  // How many automatic reloads were already used lately (kept per tab, forgotten after ten minutes).
  function readTries(storage, now) {
    try { var o = JSON.parse(storage.getItem(KEY) || 'null'); if (o && now - o.at < WINDOW_MS) return o.n | 0; } catch (e) { /* none */ }
    return 0;
  }
  function writeTries(storage, n, now) { try { storage.setItem(KEY, JSON.stringify({ n: n, at: now })); } catch (e) { /* ignore */ } }
  // The decision, pure: 'ok' (nothing missing), 'reload' (try again by itself) or 'bar' (ask the boy to press Try again).
  function decide(missingMods, tries) {
    if (!missingMods.length) return 'ok';
    return tries < MAX_AUTO ? 'reload' : 'bar';
  }

  function showBar(doc, text, withButton) {
    var old = doc.getElementById('b3-firebase-recover'); if (old) old.remove();
    var bar = doc.createElement('div');
    bar.id = 'b3-firebase-recover'; bar.setAttribute('role', 'alert');
    bar.style.cssText = 'display:block;position:static;box-sizing:border-box;margin:0;padding:10px 14px;background:#fff7ed;border-bottom:2px solid #ea580c;color:#7c2d12;font:700 15px/1.4 Arial,sans-serif;text-align:center';
    bar.appendChild(doc.createTextNode(text + ' '));
    if (withButton) {
      var b = doc.createElement('button'); b.type = 'button'; b.textContent = 'Try again';
      b.style.cssText = 'font:700 15px Arial,sans-serif;padding:6px 14px;border-radius:8px;border:2px solid #ea580c;background:#fff;color:#7c2d12;cursor:pointer';
      b.addEventListener('click', function () { b.disabled = true; try { root.sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ } root.location.reload(); });
      bar.appendChild(b);
    }
    var host = doc.body || doc.documentElement;
    host.insertBefore(bar, host.firstChild);
  }

  function check() {
    var doc = root.document;
    var srcs = Array.prototype.map.call(doc.querySelectorAll('script[src]'), function (s) { return s.getAttribute('src'); });
    var miss = missing(wanted(srcs), root.firebase);
    var now = Date.now(), tries = readTries(root.sessionStorage, now);
    var verdict = decide(miss, tries);
    if (verdict === 'ok') return verdict;
    if (verdict === 'reload') {
      writeTries(root.sessionStorage, tries + 1, now);
      showBar(doc, 'Part of this page did not load. Trying again…', false);
      // Never while he is recording or has unsaved work (B3UnsavedWork in domain-redirect.js): it waits until he is done.
      root.setTimeout(function () { var again = function () { root.location.reload(); }; if (root.B3UnsavedWork) root.B3UnsavedWork.whenFree(again); else again(); }, 1500);
    } else {
      showBar(doc, 'Part of this page did not load (the internet may be slow).', true);
    }
    return verdict;
  }

  function start() {
    try {
      if (root.top !== root.self || root.__b3FirebaseRecoverStarted || root.__b3NoFirebaseRecover) return; // __b3NoFirebaseRecover: tests that deliberately run a page without Firebase
      root.__b3FirebaseRecoverStarted = true;
      var run = function () { root.setTimeout(function () { try { check(); } catch (e) { /* never break a page */ } }, CHECK_AFTER_MS); };
      if (root.document.readyState === 'complete') run(); else root.addEventListener('load', run, { once: true });
    } catch (e) { /* harmless */ }
  }
  return { wanted: wanted, missing: missing, decide: decide, readTries: readTries, writeTries: writeTries, check: check, start: start, KEY: KEY, MAX_AUTO: MAX_AUTO };
});
