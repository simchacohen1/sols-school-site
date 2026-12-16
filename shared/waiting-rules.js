/* What counts as "waiting for the teacher". One set of rules for the red numbers on Teacher Home and for the tool's own page,
 * so a badge can never show a number the teacher does not find when the tool is opened (the rule: badge = page).
 * Used by shared/teacher-home-waiting.js, shared/approval-counts.js and the Posuk, Rashi, Shorashim, Student Rewards and Bug Reports pages.
 * Only looks at data it is given; tests/teacher-home-badge-matches-page.test.cjs has one test for each badge. */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.B3WaitingRules = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';
  function rows(o) { return o && typeof o === 'object' ? Object.keys(o).map(function (k) { return o[k]; }) : []; }
  // The "Only show items I have opened for sending" box of the Rashi and Posuk marking lists, remembered in this browser.
  var OPEN_ONLY = { rashi: 'b3RashiGradeOpenOnly', posuk: 'b3PosukGradeOpenOnly' };
  function openOnly(tool) { try { return root.localStorage.getItem(OPEN_ONLY[tool]) === '1'; } catch (e) { return false; } }

  // ---- Rashi: the server says for each reading if its item is open for sending now ----
  function rashiShown(list, onlyOpen) { return (list || []).filter(function (r) { return r && (!onlyOpen || r.sendOpen !== false); }); }

  // ---- Posuk ----
  function posukKeys(s) {
    if (Array.isArray(s.posukKeys) && s.posukKeys.length) return s.posukKeys;
    var parts = String(s.selectionKey || '').split('_');
    if (parts.length < 3) return [];
    var last = parts.pop(), perek = parts.pop(), prefix = parts.join('_'), m = /^(\d+)(?:-(\d+))?$/.exec(last), out = [];
    if (!m) return [];
    for (var n = Number(m[1]); n <= Number(m[2] || m[1]); n++) out.push(prefix + '_' + perek + '_' + n);
    return out;
  }
  // What is open for sending in one class. null = could not be read; then nothing is hidden.
  function loadPosukOpen(site, classId) {
    if (!classId || !site || !site.manageClassAccessAction || !root.B3SubmissionOpenCore) return Promise.resolve(null);
    var one = function (st) { var items = {}; ((st && st.rules) || []).forEach(function (r) { items[r.rule] = true; }); return { all: !!(st && st.all), items: items }; };
    return Promise.resolve().then(function () { return site.manageClassAccessAction(classId, 'submissionOpenRead'); })
      .catch(function () { return site.manageClassAccessAction(classId, 'submissionOpenRead', { actorMode: 'admin' }); })
      .then(function (out) {
        var config = one(out); config.students = {};
        Object.keys((out && out.students) || {}).forEach(function (id) { config.students[id] = one(out.students[id]); });
        return config;
      }).catch(function () { return null; });
  }
  function posukShown(config, sid, s) { return !config || !root.B3SubmissionOpenCore || root.B3SubmissionOpenCore.isPosukOpen(config, sid, posukKeys(s)); }

  // ---- Shorashim: the page lists every recording ever sent; the server's list says which still wait in this class ----
  var SHORASHIM = ['shorashim-recording', 'shorashim-no-hints'];
  function shorashimWaiting(requests) { return (requests || []).filter(function (r) { return r && String(r.status || 'pending') === 'pending' && SHORASHIM.indexOf(String(r.source || '')) >= 0; }); }
  function isShorashimWaiting(r) { return String(r.pointRequestStatus || r.status || 'pending') === 'pending' && !!r.pointRequestId; }
  // recordings: [{studentId, eventId, pointRequestId, pointRequestStatus, ...}] -> the same list, waiting exactly where the server says so, waiting first.
  function mergeShorashim(recordings, requests) {
    var open = {}, out = recordings.map(function (r) { return Object.assign({}, r); });
    shorashimWaiting(requests).forEach(function (q) { open[q.id] = q; });
    out.forEach(function (r) {
      var id = r.pointRequestId || Object.keys(open).filter(function (k) { return open[k].practiceStudentId === r.studentId && open[k].eventId && open[k].eventId === r.eventId; })[0];
      if (id && open[id]) { r.pointRequestId = id; r.pointRequestStatus = 'pending'; delete open[id]; }
      else if (isShorashimWaiting(r)) r.pointRequestStatus = 'elsewhere';
    });
    Object.keys(open).forEach(function (id) {
      var q = open[id];
      out.push({ studentId: q.practiceStudentId, eventId: q.eventId || '', studentName: q.studentName || q.practiceStudentName || '', pointRequestId: id, pointRequestStatus: 'pending',
        points: q.amount, noHints: q.source === 'shorashim-no-hints', createdAt: q.createdAt, audioURL: q.audioURL || '' });
    });
    return out.sort(function (a, b) { return isShorashimWaiting(b) - isShorashimWaiting(a) || Number(b.createdAt || 0) - Number(a.createdAt || 0); });
  }

  // ---- Student Rewards: prize purchases and refund requests of the boys in one class ----
  // The boys of a site class ("et" -> b3_et; older classes keep the list under their own name).
  function enrolledIn(enrollments, classId) { var e = enrollments || {}, id = String(classId || ''); return e['b3_' + id] || e[id] || {}; }
  function inClass(byStudent, enrolled, ok) {
    var out = [];
    Object.keys(byStudent || {}).forEach(function (sid) {
      if (enrolled && enrolled[sid] !== true) return;
      Object.keys(byStudent[sid] || {}).forEach(function (key) { var item = byStudent[sid][key]; if (item && ok(item)) out.push({ sid: sid, key: key, item: item }); });
    });
    return out;
  }
  function purchases(redemptions, enrolled) { return inClass(redemptions, enrolled, function (r) { return r.status === 'pending'; }); }
  function refunds(requests, enrolled) { return inClass(requests, enrolled, function (r) { return r.status === 'pending' || r.status === 'processing'; }); }

  // ---- Homework messages ----
  // Older class messages that are not read yet (next to the one-on-one chats). threads: {studentId: [message]}
  function oldMessages(resp) {
    if (!resp || !resp.messages) return 0;
    return Object.keys(resp.students || {}).reduce(function (n, id) { return n + (resp.messages[id] || []).filter(function (m) { return m && m.unread && m.role !== 'teacher'; }).length; }, 0);
  }

  // ---- Bug reports: a teacher handles "waiting for teacher"; the owner also the ones sent on ----
  function bugWaits(r, owner) { return !!r && (r.status === 'pending_teacher' || (!!owner && r.status === 'forwarded')); }

  // "?own=et,wt" on a page the owner opens from Teacher Home: only the owner's own classes, as the badge counts. [] = not asked.
  function ownFrom(search) {
    return String(new URLSearchParams(search || '').get('own') || '').split(',').filter(function (id) { return /^[A-Za-z0-9_-]{1,100}$/.test(id); });
  }
  return { rows: rows, OPEN_ONLY: OPEN_ONLY, openOnly: openOnly, rashiShown: rashiShown, posukKeys: posukKeys, loadPosukOpen: loadPosukOpen, posukShown: posukShown,
    SHORASHIM: SHORASHIM, shorashimWaiting: shorashimWaiting, isShorashimWaiting: isShorashimWaiting, mergeShorashim: mergeShorashim,
    enrolledIn: enrolledIn, purchases: purchases, refunds: refunds, oldMessages: oldMessages, bugWaits: bugWaits, ownFrom: ownFrom };
});
