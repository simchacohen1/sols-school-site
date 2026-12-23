/* Class Activities: how long the activity is on a boy's screen, and whether he finished it (for Class Reports).
 *
 * Seconds count only while this page is showing (not in a hidden tab). They are sent once a minute, and when he leaves, hides the
 * tab or finishes. The server never counts more time than really passed.
 *   activity -> page   { type: "sols-done" }   "he finished the whole activity" (may be sent again, it counts once)
 * Only messages from THIS activity's own frame are heard. An activity that never sends it works as before.
 * The same file runs in the browser (window.ClassActivitiesUse) and in the unit tests (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClassActivitiesUse = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var EVERY_MS = 60000;

  /* attach({ frame, win, send({ secs, done }) -> Promise, now, setTimer, clearTimer }) -> { flush(), detach() } */
  function attach(o) {
    var win = o.win, doc = win.document, now = o.now || Date.now, setT = o.setTimer || setInterval, clearT = o.clearTimer || clearInterval;
    var ms = 0, since = null, done = false, sentDone = false, closed = false, chain = Promise.resolve();
    function showing() { return doc.visibilityState !== 'hidden'; }
    function count() { var t = now(); if (since !== null) ms += Math.max(0, t - since); since = !closed && showing() ? t : null; }
    function flush() {
      count();
      var secs = Math.floor(ms / 1000), tellDone = done && !sentDone;
      if (secs < 1 && !tellDone) return chain;
      ms -= secs * 1000;
      if (tellDone) sentDone = true;
      // Sent at once (not after an earlier one), because the page may be closing.
      var sent = Promise.resolve(o.send(tellDone ? { secs: secs, done: true } : { secs: secs })).catch(function () { ms += secs * 1000; if (tellDone) sentDone = false; });
      chain = Promise.all([chain, sent]).then(function () {});
      return chain;
    }
    function onMessage(e) {
      if (closed || !e || !o.frame.contentWindow || e.source !== o.frame.contentWindow || !e.data || e.data.type !== 'sols-done' || done) return;
      done = true; flush();
    }
    function onShow() { if (showing()) count(); else flush(); }
    count();
    var timer = setT(flush, EVERY_MS);
    win.addEventListener('message', onMessage);
    win.addEventListener('pagehide', flush);
    doc.addEventListener('visibilitychange', onShow);
    return {
      flush: flush,
      detach: function () {
        if (closed) return chain;
        var last = flush(); closed = true; since = null; clearT(timer);
        win.removeEventListener('message', onMessage); win.removeEventListener('pagehide', flush); doc.removeEventListener('visibilitychange', onShow);
        return last;
      }
    };
  }
  return { attach: attach, EVERY_MS: EVERY_MS };
});
