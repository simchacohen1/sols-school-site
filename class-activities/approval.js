/* Class Activities: Teacher approval. Carries messages between an activity in its locked frame and the server
 * (docs/class-activities-teacher-approval.md has the whole contract; the server decides everything).
 *
 *   activity -> page   { type: "sols-approval-ready" }                      "send me my list"
 *   activity -> page   { type: "sols-approval-submit", requestId, entry }   "this is what I did"
 *   activity -> page   { type: "sols-approval-undo", requestId, id }        the mivtza only: take back an act that is still waiting
 *   page -> activity   { type: "sols-approval-state", ok, ... }             the list, or why it could not be read
 *   page -> activity   { type: "sols-approval-result", requestId, ok, ... } the answer to one submit
 *
 * Only messages from THIS activity's own frame are heard. Not being able to read the list is never sent as an empty list.
 * An activity that sends none of these is not affected and causes no requests.
 * The same file runs in the browser (window.ClassActivitiesApproval) and in the unit tests (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ClassActivitiesApproval = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var V = 1, EVERY_MS = 30000, ANSWER_MS = 20000, MAX_WAITING = 5, MAX_TEXT = 5000;
  var RETRY = { offline: true, server: true, busy: true };
  var KNOWN = ['offline', 'server', 'busy', 'signed_out', 'not_in_class', 'not_available', 'locked', 'not_enabled', 'bad_entry', 'too_many', 'already_approved', 'preview', 'already_marked', 'answered'];

  function problem(code, message) { return { code: code, message: message, retry: RETRY[code] === true }; }
  // What went wrong, from an error of ClassActivitiesApi.call (status = the server's answer, reason = its short code).
  function problemOf(e) {
    var status = e && e.status, text = (e && e.message) || '';
    if (e && KNOWN.indexOf(e.reason) >= 0) return problem(e.reason, text);
    if (status === 401) return problem('signed_out', 'Please sign in again.');
    if (status === 400) return problem('not_enabled', 'This activity cannot send to your teacher.');
    if (status) return problem('server', 'Something went wrong. Please try again.');
    return problem('offline', 'No internet connection. Please try again.');
  }
  function short(v) { return typeof v === 'string' && v.length <= 40 ? v : ''; }

  /* attach({ frame, win, preview, call(body) -> Promise, setTimer, clearTimer }) -> { refresh(), detach() } */
  function attach(o) {
    var win = o.win, doc = win.document, frame = o.frame, setT = o.setTimer || setTimeout, clearT = o.clearTimer || clearTimeout;
    var asked = false, closed = false, waiting = 0, chain = Promise.resolve(), sent = '', has = false, timer = null;

    function post(m) { m.v = V; try { if (!closed && frame.contentWindow) frame.contentWindow.postMessage(m, '*'); } catch (e) { /* the frame went away */ } }
    // One request at a time, so an older list can never arrive after a newer one. No answer in 20 seconds counts as offline.
    function ask(body) {
      var run = chain.then(function () {
        if (closed) throw new Error('closed');
        return new Promise(function (resolve, reject) {
          var t = setT(function () { reject(new Error('The site did not answer. Please try again.')); }, ANSWER_MS);
          Promise.resolve().then(function () { return o.call(body); }).then(function (d) { clearT(t); resolve(d); }, function (e) { clearT(t); reject(e); });
        });
      });
      chain = run.then(function () {}, function () {});
      return run;
    }
    // tell: the activity asked, so it always gets an answer. Otherwise only a real change is sent.
    function refresh(tell) {
      if (o.preview) { post({ type: 'sols-approval-state', ok: true, mode: 'preview', entries: [], counts: { pending: 0, approved: 0, sentBack: 0 } }); return Promise.resolve(); }
      return ask({ action: 'approvalState' }).then(function (d) {
        if (!d || !Array.isArray(d.entries)) throw Object.assign(new Error('bad answer'), { status: 500 });
        var text = JSON.stringify([d.entries, d.mivtza && [d.mivtza.mine, d.mivtza.classTotal, d.mivtza.elsewhere]]);
        has = d.entries.length > 0;
        if (!tell && text === sent) return;
        sent = text;
        var m = { type: 'sols-approval-state', ok: true, mode: 'student', entries: d.entries, counts: d.counts };
        if (d.mivtza) m.mivtza = d.mivtza; // the mivtza only: his own and his class's approved totals, from the server
        post(m);
      }).catch(function (e) { if (tell) post({ type: 'sols-approval-state', ok: false, error: problemOf(e) }); });
    }
    function submit(d) {
      var raw = d.entry && typeof d.entry === 'object' ? d.entry : {}, requestId = short(d.requestId), id = short(raw.id);
      function no(p) { post({ type: 'sols-approval-result', requestId: requestId, id: id, ok: false, error: p }); }
      if (o.preview) { no(problem('preview', 'This is a teacher preview. Nothing is sent.')); return; }
      if (waiting >= MAX_WAITING) { no(problem('busy', 'Please wait a moment, then try again.')); return; }
      // Only these four fields go on; anything else the activity adds stops here (and the server does not read it either).
      var entry = { id: raw.id, date: raw.date, category: raw.category, text: raw.text };
      for (var k in entry) {
        if (entry[k] === undefined) continue;
        if (typeof entry[k] !== 'string' || entry[k].length > MAX_TEXT) { no(problem('bad_entry', 'The ' + k + ' is not usable.')); return; }
      }
      waiting++;
      ask({ action: 'approvalSubmit', entry: entry }).then(function (r) {
        waiting--;
        if (!r || !r.entry) throw Object.assign(new Error('bad answer'), { status: 500 });
        post({ type: 'sols-approval-result', requestId: requestId, id: id, ok: true, entry: r.entry });
        has = true;
        if (!waiting) refresh(false);
      }, function (e) { waiting--; throw e; }).catch(function (e) { no(problemOf(e)); });
    }
    // Take back an act that is still waiting (the server allows it only for the mivtza).
    function undo(d) {
      var requestId = short(d.requestId), id = short(d.id);
      function no(p) { post({ type: 'sols-approval-result', requestId: requestId, id: id, ok: false, error: p }); }
      if (o.preview) { no(problem('preview', 'This is a teacher preview. Nothing is sent.')); return; }
      if (waiting >= MAX_WAITING) { no(problem('busy', 'Please wait a moment, then try again.')); return; }
      waiting++;
      ask({ action: 'approvalUndo', entryId: id }).then(function (r) {
        waiting--;
        if (!r || r.withdrawn !== true) throw Object.assign(new Error('bad answer'), { status: 500 });
        post({ type: 'sols-approval-result', requestId: requestId, id: id, ok: true, undone: true });
        if (!waiting) refresh(false);
      }, function (e) { waiting--; throw e; }).catch(function (e) { no(problemOf(e)); });
    }
    function onMessage(e) {
      if (closed || !e || !frame.contentWindow || e.source !== frame.contentWindow) return;
      var d = e.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'sols-approval-ready') { asked = true; refresh(true); }
      else if (d.type === 'sols-approval-submit') { asked = true; submit(d); }
      else if (d.type === 'sols-approval-undo') { asked = true; undo(d); }
    }
    // While he has something there, look now and then whether his teacher answered (only when the page is showing).
    function look() { if (!closed && asked && has && !o.preview && !waiting && doc.visibilityState !== 'hidden') refresh(false); }
    function again() { timer = setT(function () { look(); if (!closed) again(); }, EVERY_MS); }
    function onShow() { if (doc.visibilityState !== 'hidden') look(); }
    win.addEventListener('message', onMessage);
    doc.addEventListener('visibilitychange', onShow);
    again();
    return {
      refresh: look,
      detach: function () { closed = true; clearT(timer); win.removeEventListener('message', onMessage); doc.removeEventListener('visibilitychange', onShow); }
    };
  }
  return { attach: attach, problemOf: problemOf, EVERY_MS: EVERY_MS, MAX_WAITING: MAX_WAITING };
});
