/* SOLS Lab helper: put this one line in your tool's HTML, before your own script:
 *     <script src="sols-lab.js"></script>
 * (When you upload, the site puts this helper inside your tool for you.)
 *
 * Your tool runs in a locked box on the SOLS site: no internet, no database. This helper asks the SOLS page around it, and
 * the SOLS page answers with the signed-in person's own permissions. Everything returns a Promise.
 *
 *   SolsLab.me()                 -> { role: "student" | "teacher", firstName, className, classId, test }
 *   SolsLab.save(key, value)     -> saves this boy's work for this tool (key: letters, digits, - or _, up to 40;
 *                                   value: anything JSON can hold, up to 100 KB). Answers true when saved, false when saving
 *                                   is paused (limits per boy per tool: one save every 2 seconds, 500 a day, 100 KB each;
 *                                   the SOLS page then shows "Saving paused, try again soon"). A teacher's saves are only kept
 *                                   until he closes the tool (teachers are trying it out, not doing the work).
 *   SolsLab.load(key)            -> the value saved under that key for this boy, or null
 *   SolsLab.classList()          -> teachers only: [{ id, name, students: [{ id, name }] }] (only your own classes)
 *   SolsLab.allWork()            -> teachers only: every saved value of this tool in your classes:
 *                                   [{ classId, className, studentId, name, key, value, at }]
 *
 * Opened by itself (for example straight from your computer), the helper answers with pretend data and saves in this browser
 * only, so you can try your tool before uploading it (me().test is true then). */
(function () {
  'use strict';
  if (window.SolsLab) return;
  var framed = false;
  try { framed = window.parent && window.parent !== window; } catch (e) { framed = true; }
  var seq = 0, waiting = {};
  var TIMEOUT_MS = 15000;

  function ask(op, args) {
    return new Promise(function (resolve, reject) {
      var id = ++seq;
      var timer = setTimeout(function () {
        delete waiting[id];
        reject(new Error('SOLS did not answer. Open this tool from the SOLS site and try again.'));
      }, TIMEOUT_MS);
      waiting[id] = { resolve: resolve, reject: reject, timer: timer };
      window.parent.postMessage({ solsLab: 1, id: id, op: op, args: args || {} }, '*');
    });
  }
  window.addEventListener('message', function (event) {
    if (event.source !== window.parent) return;
    var d = event.data;
    if (!d || d.solsLab !== 1 || !waiting[d.id]) return;
    var w = waiting[d.id];
    delete waiting[d.id];
    clearTimeout(w.timer);
    if (d.ok) w.resolve(d.result); else w.reject(new Error(d.error || 'That did not work.'));
  });

  // ---- Pretend answers when the tool is opened by itself (trying it on your own computer) ----
  var KEY = /^[A-Za-z0-9_-]{1,40}$/;
  function local(op, args) {
    var store = {};
    try { store = JSON.parse(localStorage.getItem('sols-lab-test') || '{}') || {}; } catch (e) { store = {}; }
    if (op === 'me') return Promise.resolve({ role: 'teacher', firstName: 'Test', className: 'Test class', classId: 'test', test: true });
    if (op === 'classList') return Promise.resolve([{ id: 'test', name: 'Test class', students: [{ id: 'boy1', name: 'Test Boy One' }, { id: 'boy2', name: 'Test Boy Two' }] }]);
    if (op === 'load') return Promise.resolve(Object.prototype.hasOwnProperty.call(store, args.key) ? store[args.key] : null);
    if (op === 'save') {
      store[args.key] = args.value;
      try { localStorage.setItem('sols-lab-test', JSON.stringify(store)); } catch (e) { /* private window */ }
      return Promise.resolve(true);
    }
    if (op === 'allWork') return Promise.resolve(Object.keys(store).map(function (k) { return { classId: 'test', className: 'Test class', studentId: 'boy1', name: 'Test Boy One', key: k, value: store[k], at: Date.now() }; }));
    return Promise.reject(new Error('Unknown request.'));
  }
  function call(op, args) {
    if ((op === 'save' || op === 'load') && !KEY.test(String(args.key))) return Promise.reject(new Error('A key is 1 to 40 letters, digits, - or _.'));
    return framed ? ask(op, args) : local(op, args);
  }

  window.SolsLab = {
    inSols: framed,
    me: function () { return call('me', {}); },
    save: function (key, value) { return call('save', { key: String(key), value: value }); },
    load: function (key) { return call('load', { key: String(key) }); },
    classList: function () { return call('classList', {}); },
    allWork: function () { return call('allWork', {}); }
  };
})();
