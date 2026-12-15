/* Teacher Home: what is waiting for the teacher in the SELECTED class.
 * Feeds the red count on each tile / menu item and the thin "Waiting for you: Homework 7 · Posuk 3" line.
 * Every number comes from the same place the tool's own page uses, and only for the selected class:
 *  - Posuk: live listener on the recordings of this class's boys (status "pending"), so it changes by itself at once.
 *  - Homework, Rashi, Chazara, Shorashim: shared/approval-counts.js (the Approvals pop-up's counter).
 *  - Rewards: prize purchases (the list prize-alerts.js already asks for every minute) of boys in this class, plus,
 *    for the owner only, refund requests (live listener; only the owner can approve a refund).
 *  - Bug reports: the Bug Reports list, this class's open ones. Messages: unread homework messages from this class.
 * A number that cannot be loaded is null: no badge, and the line says it could not check (never a false "nothing waiting").
 * Asking again: light checks every minute, the bigger lists every 2 minutes, and right away when the teacher comes back
 * to this page. Nothing is asked while the page is in the background.
 * On Teacher Home this replaces the prize badge of prize-alerts.js (that counted all classes together). */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.B3TeacherHomeWaiting = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';
  var LIGHT_MS = 60000, HEAVY_MS = 120000, BACK_MS = 5000, ENROLL_MS = 600000, TIMEOUT_MS = 25000;
  // The order of the line. tile / side = where the badge goes. Each item is counted once, so the numbers can be added up.
  var ITEMS = [
    { key: 'homework', grant: 'homework', label: 'Homework', side: 'homework', href: 'assignment-center/teacher.html?view=assignments' },
    { key: 'posuk', grant: 'posuk-practice-scroll', label: 'Posuk', tile: 'posuk-practice-scroll', href: 'record_pesukim/teacher.html' },
    { key: 'rashi', grant: 'rashi-letters', label: 'Rashi', tile: 'rashi-letters', href: 'rashi-letters/teacher.html?tab=recordings' },
    { key: 'chazara', grant: 'chazara', label: 'Chazara', tile: 'chazara', href: 'chazara/teacher.html' },
    { key: 'shorashim', grant: 'shorashim', label: 'Shorashim', tile: 'shorashim', href: 'shorashim/teacher.html' },
    { key: 'rewards', grant: 'student-rewards', label: 'Rewards', tile: 'student-rewards', href: 'student-rewards/teacher.html?tab=Prize%20Store' },
    { key: 'messages', grant: 'homework', label: 'Messages', side: 'homework', href: 'assignment-center/teacher.html?view=messages' },
    { key: 'bugs', grant: '', label: 'Bug reports', side: 'bug-reports', href: 'bug-reports/index.html' }
  ];
  var APPROVALS = ['homework', 'posuk', 'rashi', 'chazara', 'shorashim', 'rewards']; // the queues in the Approvals pop-up

  // ---- pure counting (unit tested) ----
  function rows(o) { return o && typeof o === 'object' ? Object.keys(o).map(function (k) { return o[k]; }) : []; }
  function num(v) { var n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; }
  function pendingCount(submissions) { return rows(submissions).filter(function (s) { return s && s.id && s.status === 'pending'; }).length; }
  // A teacher handles reports "waiting for teacher"; the owner also the ones sent on to the owner.
  function bugCount(resp, classId, owner) {
    if (!resp || !Array.isArray(resp.reports)) return null;
    return resp.reports.filter(function (r) { return r && r.classId === classId && (r.status === 'pending_teacher' || (owner && r.status === 'forwarded')); }).length;
  }
  function messageCount(inbox, classId) {
    if (!inbox || !Array.isArray(inbox.groups)) return null;
    return inbox.groups.filter(function (g) { return g && g.id === classId; }).reduce(function (n, g) {
      return n + (g.contacts || []).reduce(function (m, c) { return m + num(c && c.unread); }, 0);
    }, 0);
  }
  // Prize purchases of boys enrolled in this class. The server sends at most 20 rows; null = not enough to tell.
  function prizeCount(pending, enrolled) {
    if (!pending || pending.count === undefined) return null;
    if (!num(pending.count)) return 0;
    if (!enrolled || !Array.isArray(pending.items) || pending.items.length < num(pending.count)) return null;
    return pending.items.filter(function (i) { return i && enrolled[i.studentId] === true; }).length;
  }
  function purchasesIn(redemptions, enrolled) {
    return Object.keys(enrolled || {}).reduce(function (n, sid) {
      return enrolled[sid] !== true ? n : n + rows(redemptions && redemptions[sid]).filter(function (r) { return r && String(r.status || 'pending') === 'pending'; }).length;
    }, 0);
  }
  function refundCount(requests, enrolled) {
    if (!enrolled) return null;
    return Object.keys(requests || {}).filter(function (sid) { return enrolled[sid] === true; }).reduce(function (n, sid) {
      return n + rows(requests[sid]).filter(function (r) { return r && (r.status === 'pending' || r.status === 'processing'); }).length;
    }, 0);
  }
  function itemsFor(grants) { return ITEMS.filter(function (i) { return !i.grant || (grants || {})[i.grant] === true; }); }
  // counts {key: number | null (could not load) | undefined (still loading)} -> what to draw.
  function view(grants, counts) {
    var out = { tiles: {}, side: {}, line: [], unknown: [], loading: false, approvals: 0 };
    itemsFor(grants).forEach(function (i) {
      var n = counts[i.key];
      if (n === undefined) { out.loading = true; return; }
      if (n === null) { out.unknown.push(i.label); return; }
      if (!n) return;
      out.line.push({ key: i.key, label: i.label, count: n, href: i.href });
      if (i.tile) out.tiles[i.tile] = n;
      if (i.side) (out.side[i.side] = out.side[i.side] || []).push({ key: i.key, count: n, label: i.label });
      if (APPROVALS.indexOf(i.key) >= 0) out.approvals += n;
    });
    if (out.approvals) out.side.approvals = [{ key: 'approvals', count: out.approvals, label: 'Approvals' }];
    return out;
  }
  function short(n) { return n > 99 ? '99+' : String(n); }

  // ---- browser: loading and keeping up to date ----
  function timed(p) {
    return new Promise(function (resolve) {
      var t = setTimeout(function () { resolve(null); }, TIMEOUT_MS);
      Promise.resolve(p).then(function (v) { clearTimeout(t); resolve(v === undefined ? null : v); }, function () { clearTimeout(t); resolve(null); });
    });
  }
  /* opts: { db, workspaceId, projectId, getToken, owner, onChange(view, classId) } */
  function create(opts) {
    var base = 'https://us-central1-' + opts.projectId + '.cloudfunctions.net/', doc = root.document;
    var cls = null, gen = 0, counts = {}, offs = [], lastLight = 0, lastHeavy = 0, timer = 0, dead = false;
    var prizes = { n: undefined, refunds: opts.owner ? undefined : 0 }, enrollCache = {}, waiters = {};

    function post(fn, body) {
      return Promise.resolve(opts.getToken()).then(function (token) {
        return fetch(base + fn, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
      }).then(function (res) { return res.json().catch(function () { return {}; }).then(function (d) { if (!res.ok) throw new Error(d.error || ('HTTP ' + res.status)); return d; }); });
    }
    function emit() { if (cls && !dead) opts.onChange(view(cls.grants, counts), cls.id); }
    function set(g, key, n) { // a check that fails later keeps the last good number on the screen
      if (g !== gen || dead) return;
      if (n === null && typeof counts[key] === 'number') return;
      if (counts[key] === n) return;
      counts[key] = n;
      (waiters[key] || []).splice(0).forEach(function (f) { f(n); });
      emit();
    }
    function has(grant) { return !!cls && cls.grants[grant] === true; }
    function on(ref, value, failed) { ref.on('value', value, failed); offs.push(function () { ref.off('value', value); }); }

    // Posuk: this class's boys, then each boy's recordings. A regular teacher may not read the whole class list, so only this class is read.
    function watchPosuk(g) {
      var boys = {};
      var publish = function () {
        var all = rows(boys);
        if (all.some(function (b) { return b.n === undefined; })) return;
        var total = all.reduce(function (a, b) { return a + (b.n || 0); }, 0);
        set(g, 'posuk', !total && all.some(function (b) { return b.n === null; }) ? null : total);
      };
      on(opts.db.ref('b3Games/workspaces/' + opts.workspaceId + '/classes/' + cls.id + '/members'), function (snap) {
        var members = snap.val() || {}, want = Object.keys(members).filter(function (id) { return members[id] && members[id].active !== false; });
        Object.keys(boys).forEach(function (id) { if (want.indexOf(id) < 0) { boys[id].off(); delete boys[id]; } });
        var added = want.filter(function (id) { return !boys[id]; });
        added.forEach(function (id) { boys[id] = { n: undefined, off: function () {} }; });
        added.forEach(function (id) {
          var me = boys[id], ref = opts.db.ref('posukPractice/submissions/' + id);
          var value = function (s) { me.n = pendingCount(s.val()); publish(); };
          me.off = function () { ref.off('value', value); };
          ref.on('value', value, function () { me.n = null; publish(); });
        });
        publish();
      }, function () { set(g, 'posuk', null); });
      offs.push(function () { Object.keys(boys).forEach(function (id) { boys[id].off(); }); });
    }

    // Which reward accounts belong to this class (the owner reads the list; a teacher gets it from the Student Rewards server).
    function enrolledIn(classId) {
      var c = enrollCache[classId];
      if (c && Date.now() - c.at < ENROLL_MS) return c.p;
      var p = opts.owner
        ? opts.db.ref('studentRewards/enrollments/b3_' + classId).once('value').then(function (s) { return { ids: s.val() || {} }; })
        : post('studentRewardsTeacher', { action: 'load' }).then(function (d) { return { ids: ((d.root || {}).enrollments || {})['b3_' + classId] || {} }; });
      enrollCache[classId] = { at: Date.now(), p: p };
      p.catch(function () { delete enrollCache[classId]; });
      return p;
    }
    function rewardsChanged(g) {
      if (g !== gen) return;
      var n = prizes.n === undefined || prizes.refunds === undefined ? undefined : prizes.n === null && !prizes.refunds ? null : prizes.refunds === null && !prizes.n ? null : (prizes.n || 0) + (prizes.refunds || 0);
      if (n !== undefined) set(g, 'rewards', n);
    }
    function onPrizes(pending) {
      if (!cls || !has('student-rewards')) return;
      var g = gen, classId = cls.id;
      var done = function (n) { if (g !== gen) return; if (n !== null || prizes.n === undefined) prizes.n = n; rewardsChanged(g); };
      if (!num(pending && pending.count)) { done(prizeCount(pending, null)); return; }
      if (cls.only && !opts.owner) { done(num(pending.count)); return; } // a teacher's only class: every purchase is from it
      timed(enrolledIn(classId).then(function (e) {
        var n = prizeCount(pending, e.ids);
        // More than the server lists at once: count them from the full Student Rewards record instead.
        return n !== null ? n : post('studentRewardsTeacher', { action: 'load' }).then(function (d) { return purchasesIn((d.root || {}).redemptionsByStudent, e.ids); });
      })).then(done);
    }
    function prizeEvent(e) { onPrizes(e.detail); }
    function watchRefunds(g) {
      var classId = cls.id;
      on(opts.db.ref('studentRewards/refundRequests'), function (snap) {
        var all = snap.val();
        timed(all ? enrolledIn(classId).then(function (e) { return refundCount(all, e.ids); }) : 0).then(function (n) { if (g !== gen) return; prizes.refunds = n; rewardsChanged(g); });
      }, function () { if (g === gen) { prizes.refunds = null; rewardsChanged(g); } });
    }

    function light(g) {
      lastLight = Date.now();
      var classId = cls.id;
      // One small number first; the inbox (which says from which class) only when something is unread.
      if (has('homework')) timed(post('homeworkPortal', { action: 'dmUnread' }).then(function (d) {
        return num(d.unread) ? post('homeworkPortal', { action: 'dmInbox' }).then(function (b) { return messageCount(b, classId); }) : 0;
      })).then(function (n) { set(g, 'messages', n); });
    }
    function heavy(g) {
      lastHeavy = Date.now();
      var classId = cls.id, C = root.B3ApprovalCounts, want = {};
      ['homework', 'rashi-letters', 'chazara', 'shorashim'].forEach(function (k) { if (has(k)) want[k] = true; });
      var got = C ? C.load({ grants: want, classId: classId, projectId: opts.projectId, getToken: opts.getToken }) : {};
      [['homework', 'homework'], ['rashi-letters', 'rashi'], ['chazara', 'chazara'], ['shorashim', 'shorashim']].forEach(function (p) {
        if (want[p[0]]) Promise.resolve(got[p[0]] === undefined ? null : got[p[0]]).then(function (n) { set(g, p[1], n); });
      });
      timed(post('bugReport', { action: 'list' }).then(function (d) { return bugCount(d, classId, opts.owner); })).then(function (n) { set(g, 'bugs', n); });
    }
    function refresh() {
      if (!cls || dead) return;
      light(gen); heavy(gen);
      if (root.dispatchEvent) root.dispatchEvent(new Event('b3-prize-refresh'));
    }
    function tick() {
      if (!cls || (doc && doc.hidden)) return;
      var now = Date.now();
      if (now - lastLight >= LIGHT_MS - 500) light(gen);
      if (now - lastHeavy >= HEAVY_MS - 500) heavy(gen);
    }
    function back() { if (cls && !(doc && doc.hidden) && Date.now() - lastHeavy > BACK_MS) refresh(); }
    function shown(e) { if (e.persisted) back(); }
    function stop() { gen++; offs.splice(0).forEach(function (f) { f(); }); Object.keys(waiters).forEach(function (k) { waiters[k].splice(0).forEach(function (f) { f(null); }); }); cls = null; counts = {}; }

    root.addEventListener('b3-prize-pending', prizeEvent);
    root.addEventListener('pageshow', shown);
    root.addEventListener('focus', back);
    doc.addEventListener('visibilitychange', back);
    timer = setInterval(tick, 10000);

    return {
      // c = {id, grants, only: the teacher has just this class} or null (All classes: nothing is counted).
      setClass: function (c) {
        // The page sets the same class again while it opens: draw the numbers again, do not ask for everything again.
        if (c && cls && c.id === cls.id && JSON.stringify(c.grants || {}) === JSON.stringify(cls.grants)) { emit(); return; }
        stop();
        if (!c || dead) return;
        cls = { id: c.id, grants: c.grants || {}, only: c.only === true };
        prizes = { n: undefined, refunds: opts.owner ? undefined : 0 };
        var g = gen;
        emit();
        if (has('posuk-practice-scroll')) watchPosuk(g);
        if (has('student-rewards')) {
          if (opts.owner) watchRefunds(g);
          var last = root.B3PrizeAlerts && root.B3PrizeAlerts.last();
          if (last && last.loaded) onPrizes(last);
          // No answer at all (for example the server is down): say it could not be checked instead of "checking" forever.
          setTimeout(function () { if (g === gen && prizes.n === undefined) { prizes.n = null; rewardsChanged(g); } }, TIMEOUT_MS);
        }
        light(g); heavy(g);
      },
      refresh: refresh,
      // The Approvals pop-up uses the same two numbers, so it can never disagree with the badges.
      when: function (key) { return counts[key] !== undefined ? Promise.resolve(counts[key]) : new Promise(function (r) { (waiters[key] = waiters[key] || []).push(r); }); },
      destroy: function () {
        stop(); dead = true; clearInterval(timer);
        root.removeEventListener('b3-prize-pending', prizeEvent); root.removeEventListener('pageshow', shown); root.removeEventListener('focus', back);
        doc.removeEventListener('visibilitychange', back);
      }
    };
  }
  return { ITEMS: ITEMS, pendingCount: pendingCount, bugCount: bugCount, messageCount: messageCount, prizeCount: prizeCount, purchasesIn: purchasesIn, refundCount: refundCount, itemsFor: itemsFor, view: view, short: short, create: create };
});
