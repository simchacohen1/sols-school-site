/* Teacher Labs: the SOLS page's side of the tool helper (labs/sols-lab.js).
 * The tool runs in a sandboxed frame on the separate add-ons address, with no origin, no network and no database. It sends
 * this page { solsLab: 1, id, op, args }; this page answers { solsLab: 1, id, ok, result | error } using the signed-in
 * person's own permissions (the database rules decide every read and write; see labs/view.html).
 *   • Only messages from THIS tool's frame are accepted (event.source must be the frame's window).
 *   • Only the five known requests; keys and sizes are checked here before anything is read or written.
 *   • Saves are limited per boy per tool ON THE SERVER (one every 2 seconds, 500 a day, 100 KB each; teacher-labs-core.cjs).
 *     This page checks the same gap and size first so it does not ask in vain. A save over a limit answers false (the tool keeps
 *     running) and the page shows "Saving paused, try again soon".
 * Works in the browser (window.B3LabBridge) and in the unit tests (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.B3LabBridge = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var OPS = ['me', 'save', 'load', 'classList', 'allWork'];
  var KEY = /^[A-Za-z0-9_-]{1,40}$/;
  var MAX_BYTES = 100 * 1024;
  var SAVE_GAP_MS = 2000;

  function byteLength(text) {
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(text).length;
    return unescape(encodeURIComponent(text)).length;
  }
  // The text that is stored for a value. Returns { json, size } or { error }.
  function serialize(value) {
    var json;
    try { json = JSON.stringify(value); } catch (e) { return { error: 'That value cannot be saved (it is not plain data).' }; }
    if (typeof json !== 'string') return { error: 'There is nothing to save.' };
    var size = byteLength(json);
    if (size > MAX_BYTES) return { error: 'That is ' + Math.ceil(size / 1024) + ' KB; the limit is 100 KB.', tooBig: true };
    return { json: json, size: size };
  }
  function parse(text) {
    if (typeof text !== 'string') return null;
    try { var v = JSON.parse(text); return v === undefined ? null : v; } catch (e) { return null; }
  }

  // Run fn and always get a Promise back (a function that throws becomes a rejected Promise, never an uncaught error).
  function later(fn) { return new Promise(function (resolve) { resolve(fn()); }); }

  /* attach({ frame, win, ops: { me(), save(key, json) -> true | false (paused), load(key) -> json text | null, classList(),
   *         allWork(), paused(reason) }, now })
   * -> { detach() } */
  function attach(o) {
    var win = o.win, frame = o.frame, ops = o.ops, now = o.now || Date.now;
    var lastSave = -Infinity, closed = false;
    function reply(id, ok, payload) {
      if (closed) return;
      var msg = ok ? { solsLab: 1, id: id, ok: true, result: payload } : { solsLab: 1, id: id, ok: false, error: String(payload || 'That did not work.') };
      try { if (frame.contentWindow) frame.contentWindow.postMessage(msg, '*'); } catch (e) { /* the frame went away */ }
    }
    function run(op, args) {
      args = args && typeof args === 'object' ? args : {};
      if (op === 'save' || op === 'load') {
        if (typeof args.key !== 'string' || !KEY.test(args.key)) return Promise.reject(new Error('A key is 1 to 40 letters, digits, - or _.'));
      }
      if (op === 'save') {
        var t = now();
        var s = serialize(args.value);
        if (s.error && !s.tooBig) return Promise.reject(new Error(s.error));
        // Over a limit: not an error (a tool that does not catch it must keep running); the answer is false.
        var reason = s.tooBig ? 'size' : (t - lastSave < SAVE_GAP_MS ? 'often' : '');
        if (reason) return later(function () { if (ops.paused) ops.paused(reason); }).then(function () { return false; }, function () { return false; });
        lastSave = t;
        return later(function () { return ops.save(args.key, s.json); }).then(function (r) { return r !== false; });
      }
      if (op === 'load') return later(function () { return ops.load(args.key); }).then(parse);
      return later(function () { return ops[op](); });
    }
    function onMessage(event) {
      if (closed || !event || !frame.contentWindow || event.source !== frame.contentWindow) return;
      var d = event.data;
      if (!d || typeof d !== 'object' || d.solsLab !== 1 || typeof d.id !== 'number') return;
      if (OPS.indexOf(d.op) < 0) { reply(d.id, false, 'Unknown request.'); return; }
      run(d.op, d.args).then(function (r) { reply(d.id, true, r === undefined ? null : r); }, function (e) { reply(d.id, false, e && e.message || e); });
    }
    win.addEventListener('message', onMessage);
    return { detach: function () { closed = true; win.removeEventListener('message', onMessage); } };
  }

  return { attach: attach, serialize: serialize, parse: parse, KEY: KEY, MAX_BYTES: MAX_BYTES, SAVE_GAP_MS: SAVE_GAP_MS, OPS: OPS };
});
