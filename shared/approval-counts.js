/* Teacher Home Approvals pop-up: how many items wait in each review queue for ONE class.
 * Each queue asks the same place its own teacher page uses, so the numbers match what the teacher finds there:
 *  - Rashi recordings: the Rashi Letters page's server list (rashi-list-pending).
 *  - Chazara and Shorashim recordings: the Chazara page's server list (list-chazara-pending), split by source.
 *  - Posuk recordings: the Posuk marking queue (B3PosukGradingQueue, read-only listeners, stopped after the first count).
 *  - Prize purchases: the Prize Store "pending" list (the same one the red prize badge uses).
 *  - Homework: work waiting for the teacher (teacherList counts.waiting: handed in, or photos/recordings sent on a
 *    simple assignment; older servers only send counts.submitted). Same number as the Assignments page.
 * A count that cannot be loaded is null: the pop-up then shows no number and does not grey the item out.
 * opts.posuk / opts.rewards (promises): Teacher Home already knows these two for the class (shared/teacher-home-waiting.js), so they
 * are used as they are. opts.rewards = prize purchases and refund requests of this class.
 * opts.onHomework(answer): the Homework list as it came, for the unread class messages that are in it.
 * Function addresses come from this page's own Firebase project, so staging talks to staging and live to live. */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.B3ApprovalCounts = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  var TIMEOUT_MS = 20000;
  function queueApi() {
    if (root && root.FunTorahApprovalQueue) return root.FunTorahApprovalQueue;
    if (typeof require === 'function') { try { return require('../approval-queue.js'); } catch (e) { /* browser */ } }
    return null;
  }
  function rules() {
    if (root && root.B3WaitingRules) return root.B3WaitingRules;
    if (typeof require === 'function') { try { return require('./waiting-rules.js'); } catch (e) { /* browser */ } }
    return null;
  }

  // ---- pure counting (unit tested) ----
  // onlyOpen: the teacher ticked "Only show items I have opened for sending" on the Rashi page, so the page hides the others.
  function rashiCount(resp, onlyOpen) { return !resp || !Array.isArray(resp.requests) ? null : onlyOpen ? rules().rashiShown(resp.requests, true).length : resp.requests.length; }
  function chazaraSplit(resp) {
    if (!resp || !Array.isArray(resp.requests)) return { chazara: null, shorashim: null };
    var Q = queueApi(), out = { chazara: 0, shorashim: 0 };
    resp.requests.forEach(function (r) {
      if (!r || String(r.status || 'pending') !== 'pending') return;
      if (Q ? Q.isChazaraApproval(r) : /^chazara/.test(String(r.source || ''))) out.chazara++;
      else if (Q ? Q.isShorashimApproval(r) : /^shorashim/.test(String(r.source || ''))) out.shorashim++;
    });
    return out;
  }
  function homeworkCount(resp) {
    if (!resp || !Array.isArray(resp.assignments)) return null;
    return resp.assignments.reduce(function (n, a) {
      var k = a && a.counts && a.counts.waiting != null ? a.counts.waiting : a && a.counts && a.counts.submitted, c = Number(k);
      return n + (Number.isFinite(c) && c > 0 ? c : 0);
    }, 0);
  }
  function prizeCount(resp) {
    if (!resp || resp.count === undefined) return null;
    var n = Number(resp.count);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  // Prize purchases plus the class's Chazara/Shorashim point requests. Unknown if either part could not be loaded.
  function rewardsCount(prizes, hasPointQueues, split) {
    if (prizes === null || prizes === undefined) return null;
    if (!hasPointQueues) return prizes;
    if (!split || split.chazara === null || split.shorashim === null) return null;
    return prizes + split.chazara + split.shorashim;
  }
  // "Posuk recordings · 3". Loading shows "· …"; an unknown count shows the title alone.
  function label(title, count, loading) {
    if (loading) return title + ' · …';
    return count === null || count === undefined ? title : title + ' · ' + count;
  }

  // ---- browser loading ----
  function withTimeout(p) {
    return new Promise(function (resolve) {
      var t = setTimeout(function () { resolve(null); }, TIMEOUT_MS);
      Promise.resolve(p).then(function (v) { clearTimeout(t); resolve(v); }, function () { clearTimeout(t); resolve(null); });
    });
  }
  function post(base, fn, token, body) {
    return fetch(base + fn, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (data) { if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status)); return data; }); });
  }
  function posukCount(db, workspaceId, classId) {
    var G = root.B3PosukGradingQueue;
    if (!G || !db) return Promise.resolve(null);
    // The marking list hides some recordings (its "only posuk I have opened" box): no number rather than a wrong one.
    var R = rules(); if (R && R.openOnly('posuk')) return Promise.resolve(null);
    return new Promise(function (resolve) {
      var stop = null, done = false;
      var finish = function (v) { if (done) return; done = true; resolve(v); if (stop) setTimeout(stop, 0); };
      try {
        stop = G.watchClassCounts(db, workspaceId, function (summary, error) { finish(error ? null : Number(summary && summary.total) || 0); }, function () { finish(null); }, { classIds: [classId] });
        if (done && stop) stop();
      } catch (e) { finish(null); }
    });
  }
  // grants: the class's toolGrants. Returns {grant: Promise<number|null>} for each review queue the class has.
  function load(opts) {
    var grants = opts.grants || {}, classId = opts.classId, projectId = opts.projectId;
    var base = 'https://us-central1-' + projectId + '.cloudfunctions.net/';
    var tokenP = Promise.resolve().then(opts.getToken);
    var call = function (fn, body) { return tokenP.then(function (t) { return post(base, fn, t, body); }); };
    var out = {};
    if (grants['rashi-letters'] === true) out['rashi-letters'] = withTimeout(call('studentRewardsAutoAward', { action: 'rashi-list-pending', classId: classId }).then(function (d) { var R = rules(); return rashiCount(d, !!R && R.openOnly('rashi')); }));
    var hasPointQueues = grants.chazara === true || grants.shorashim === true;
    var split = hasPointQueues ? withTimeout(call('studentRewardsAutoAward', { action: 'list-chazara-pending', classId: classId }).then(chazaraSplit)) : null;
    if (grants.chazara === true) out.chazara = split.then(function (s) { return s ? s.chazara : null; });
    if (grants.shorashim === true) out.shorashim = split.then(function (s) { return s ? s.shorashim : null; });
    if (grants['posuk-practice-scroll'] === true) out['posuk-practice-scroll'] = withTimeout(opts.posuk || posukCount(opts.db, opts.workspaceId, classId));
    // Student Rewards lists the same Chazara/Shorashim point requests plus prize purchases.
    if (grants['student-rewards'] === true) {
      var prizes = withTimeout(opts.rewards || call('studentRewardsTeacher', { action: 'pending' }).then(prizeCount));
      out['student-rewards'] = Promise.all([prizes, split]).then(function (r) { return rewardsCount(r[0], hasPointQueues, r[1]); });
    }
    if (grants.homework === true) out.homework = withTimeout(call('homeworkPortal', { action: 'teacherList', classId: classId }).then(function (d) { if (opts.onHomework) opts.onHomework(d); return homeworkCount(d); }));
    return out;
  }
  return { rashiCount: rashiCount, chazaraSplit: chazaraSplit, homeworkCount: homeworkCount, prizeCount: prizeCount, rewardsCount: rewardsCount, label: label, load: load };
});
