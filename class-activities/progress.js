/* Class Activities: save each boy's progress inside a teacher's HTML activity.
 *
 * The activity runs in a locked, sandboxed frame with no network, so it cannot save anything itself. Instead it sends this
 * page two kinds of message, and this page does the saving for it. Nothing about the sandbox changes (no new permissions).
 *
 *   activity -> page   { type: "sols-ready" }            "I have started; send me my saved progress"
 *   page -> activity   { type: "sols-load", state: ... } the saved state, or null if there is none
 *   activity -> page   { type: "sols-save", state: ... } "save this" (any JSON-friendly value, up to 100 KB when written as JSON)
 *
 * Only messages from THIS activity's own frame are accepted (event.source must be the frame's window). An activity that
 * sends nothing is not affected at all. Saves are batched (the last one wins, about 1.5 seconds after the last change) and
 * are written once more when the boy leaves the page.
 *
 * The same file runs in the browser (window.ClassActivitiesProgress) and in the unit tests (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClassActivitiesProgress = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MAX_BYTES = 100 * 1024;
  var DEBOUNCE_MS = 1500;

  function byteLength(text) {
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(text).length;
    return unescape(encodeURIComponent(text)).length;
  }

  // Turn a state into the text that is stored. Returns { json } or { error } (never throws).
  function serialize(state) {
    var json;
    try { json = JSON.stringify(state); } catch (e) { return { error: 'it could not be turned into JSON' }; }
    if (typeof json !== 'string' || state === null) return { error: 'there was nothing to save (state must be an object, array, string, number or boolean)' };
    var size = byteLength(json);
    if (size > MAX_BYTES) return { error: Math.ceil(size / 1024) + ' KB is over the ' + (MAX_BYTES / 1024) + ' KB limit', tooBig: true };
    return { json: json, size: size };
  }

  function parseStored(text) {
    if (typeof text !== 'string' || !text) return null;
    try { var v = JSON.parse(text); return v === undefined ? null : v; } catch (e) { return null; }
  }

  /* attach({
   *   frame: the activity's <iframe>,
   *   win: the page's window (where messages arrive),
   *   load: () => Promise<string|null>        the stored JSON text for this boy, class and activity
   *   save: (json, size) => Promise           store it
   *   readOnly: true for a teacher's preview (nothing is loaded or saved)
   *   warn: (text) => void                    console warning
   *   setTimer / clearTimer: for tests
   * }) -> { flush(), detach() } */
  function attach(o) {
    var win = o.win, frame = o.frame, warn = o.warn || function () {};
    var setT = o.setTimer || setTimeout, clearT = o.clearTimer || clearTimeout;
    var pending = null, timer = null, lastSaved = null, chain = Promise.resolve(), loading = 0, closed = false;

    function flush() {
      if (timer) { clearT(timer); timer = null; }
      if (pending && pending.json !== lastSaved) {
        var p = pending; pending = null;
        chain = chain.then(function () { lastSaved = p.json; return o.save(p.json, p.size); }).catch(function (e) {
          lastSaved = null;
          warn('[Class Activities] Your progress could not be saved: ' + (e && e.message || e));
        });
      } else pending = null;
      return chain;
    }

    function queue(state) {
      var s = serialize(state);
      if (s.error) { warn('[Class Activities] Save ignored: ' + s.error + '.'); return; }
      if (o.readOnly) return; // a teacher previewing the activity never writes a boy's progress
      if (loading > 0) { warn('[Class Activities] Save ignored: it arrived before "sols-load" was sent back. Wait for "sols-load", then save.'); return; }
      pending = s;
      if (timer) clearT(timer);
      timer = setT(flush, DEBOUNCE_MS);
    }

    function sendLoad() {
      loading++;
      var read = o.readOnly ? Promise.resolve(null) : Promise.resolve().then(o.load);
      return read.catch(function (e) { warn('[Class Activities] Saved progress could not be loaded: ' + (e && e.message || e)); return null; })
        .then(function (text) {
          var state = parseStored(text);
          if (text) lastSaved = typeof text === 'string' ? text : lastSaved;
          loading--;
          if (closed) return;
          try { if (frame.contentWindow) frame.contentWindow.postMessage({ type: 'sols-load', state: state }, '*'); } catch (e) { /* the frame went away */ }
        });
    }

    function onMessage(event) {
      if (closed || !event || !frame.contentWindow || event.source !== frame.contentWindow) return;
      var d = event.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'sols-ready') sendLoad();
      else if (d.type === 'sols-save') queue(d.state);
    }
    win.addEventListener('message', onMessage);
    function onHide() { if (win.document && win.document.visibilityState === 'hidden') flush(); }
    win.addEventListener('pagehide', flush);
    if (win.document && win.document.addEventListener) win.document.addEventListener('visibilitychange', onHide);

    return {
      flush: flush,
      detach: function () {
        var done = flush(); closed = true;
        win.removeEventListener('message', onMessage); win.removeEventListener('pagehide', flush);
        if (win.document && win.document.removeEventListener) win.document.removeEventListener('visibilitychange', onHide);
        return done;
      }
    };
  }

  return { attach: attach, serialize: serialize, parseStored: parseStored, MAX_BYTES: MAX_BYTES, DEBOUNCE_MS: DEBOUNCE_MS };
});
