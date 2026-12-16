/* Teacher Home: what is waiting for the teacher in ALL of the teacher's OWN classes, whichever class is picked.
 * Feeds the red count on each tile / menu item (the total of the own classes) and the thin line on top, which names the class:
 * "Waiting for you: Homework ET 7 · WT 2 | Posuk ET 3". "All classes" shows each class's own numbers on its card.
 * Own classes only: the owner's are the classes the owner teaches, a principal's never include a supervised teacher's (ownClasses).
 * The rule: a badge shows exactly what the teacher finds waiting when the tool is opened. So every number comes from the same place as
 * the tool's own page, with the same rules (shared/waiting-rules.js), one number per class:
 *  - Posuk: live listener on the recordings of each class's boys (status "pending"), so it changes by itself at once. When the teacher
 *    ticked "Only posuk I have opened for sending" on the marking list (Rashi has the same box), the hidden ones are not counted here either.
 *  - Homework, Rashi, Chazara, Shorashim: shared/approval-counts.js (the Approvals pop-up's counter), asked per class.
 *  - Rewards: waiting prize purchases of boys in the class, from the same records as the Prize Store page (asked again when the small
 *    list of prize-alerts.js changes), plus, for the owner only, refund requests (live listener; only the owner can approve a refund).
 *  - Bug reports: the Bug Reports list, open ones per class. Messages: unread homework chats and older class messages per class.
 * A boy who is in two of the classes is counted in both class numbers (his work is on both pages) but once in the total.
 * A number that cannot be loaded is null: no badge, and the line says it could not check (never a false "nothing waiting").
 * Asking again: light checks every minute, the bigger lists every 2 minutes, and right away when the teacher comes back
 * to this page. Nothing is asked while the page is in the background, and picking another class asks for nothing new.
 * On Teacher Home this replaces the prize badge of prize-alerts.js. */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.B3TeacherHomeWaiting = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';
  var RULES = root.B3WaitingRules || (typeof require === 'function' ? require('./waiting-rules.js') : null);
  var LIGHT_MS = 60000, HEAVY_MS = 120000, BACK_MS = 5000, ENROLL_MS = 600000, TIMEOUT_MS = 25000;
  // The order of the line. tile / side = where the badge goes. Each item is counted once, so the numbers can be added up.
  var ITEMS = [
    { key: 'homework', grant: 'homework', label: 'Homework', side: 'homework', href: 'assignment-center/teacher.html?view=assignments' },
    { key: 'posuk', grant: 'posuk-practice-scroll', label: 'Posuk', tile: 'posuk-practice-scroll', href: 'record_pesukim/teacher.html' },
    { key: 'rashi', grant: 'rashi-letters', label: 'Rashi', tile: 'rashi-letters', href: 'rashi-letters/teacher.html?tab=recordings' },
    { key: 'chazara', grant: 'chazara', label: 'Chazara', tile: 'chazara', href: 'chazara/teacher.html' },
    { key: 'shorashim', grant: 'shorashim', label: 'Shorashim', tile: 'shorashim', href: 'shorashim/teacher.html?tab=recordings' },
    { key: 'rewards', grant: 'student-rewards', label: 'Rewards', tile: 'student-rewards', href: 'student-rewards/teacher.html?tab=Prize%20Store' },
    { key: 'messages', grant: 'homework', label: 'Messages', side: 'homework', href: 'assignment-center/teacher.html?view=messages' },
    { key: 'bugs', grant: '', label: 'Bug reports', side: 'bug-reports', href: 'bug-reports/index.html?view=waiting' }
  ];
  var ALL = '*'; // the total over the own classes (each boy once)
  var APPROVALS = ['homework', 'posuk', 'rashi', 'chazara', 'shorashim', 'rewards']; // the queues in the Approvals pop-up

  // ---- pure counting (unit tested) ----
  function rows(o) { return o && typeof o === 'object' ? Object.keys(o).map(function (k) { return o[k]; }) : []; }
  function num(v) { var n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; }
  function pendingOf(submissions) { return rows(submissions).filter(function (s) { return s && s.id && s.status === 'pending'; }); }
  function pendingCount(submissions) { return pendingOf(submissions).length; }
  // A teacher handles reports "waiting for teacher"; the owner also the ones sent on to the owner.
  function bugCount(resp, classId, owner) {
    if (!resp || !Array.isArray(resp.reports)) return null;
    return resp.reports.filter(function (r) { return r && r.classId === classId && RULES.bugWaits(r, owner); }).length;
  }
  function messageCount(inbox, classId) {
    if (!inbox || !Array.isArray(inbox.groups)) return null;
    return inbox.groups.filter(function (g) { return g && g.id === classId; }).reduce(function (n, g) {
      return n + (g.contacts || []).reduce(function (m, c) { return m + num(c && c.unread); }, 0);
    }, 0);
  }
  function itemsFor(grants) { return ITEMS.filter(function (i) { return !i.grant || (grants || {})[i.grant] === true; }); }
  // Which of the listed classes are this person's own. A teacher's all are, and the owner's page lists only the classes the owner
  // teaches. A principal's list is made of the supervised teachers' classes: those are theirs, not the principal's.
  function ownClasses(ids, access) {
    var a = access || {}, theirs = {};
    if (a.accountType === 'principal') rows(a.supervisedTeachers).forEach(function (t) { Object.keys((t && t.classIds) || {}).forEach(function (id) { if (t.classIds[id] === true) theirs[id] = true; }); });
    return (ids || []).filter(function (id) { return theirs[id] !== true; });
  }
  // The small tag on the line: "B3 ET" -> "ET".
  function tag(name) { return String(name || '').replace(/^B3\s+(?=\S)/i, ''); }
  // One class: counts {key: number | null (could not load) | undefined (still loading)} -> its own badges.
  function one(grants, counts) {
    var out = { tiles: {}, approvals: 0, total: 0, unknown: [], loading: false };
    itemsFor(grants).forEach(function (i) {
      var n = (counts || {})[i.key];
      if (n === undefined) { out.loading = true; return; }
      if (n === null) { out.unknown.push(i.key); return; }
      if (i.tile && n) out.tiles[i.tile] = n;
      out.total += n;
      if (APPROVALS.indexOf(i.key) >= 0) out.approvals += n;
    });
    return out;
  }
  // classes [{id, name, grants}], counts {classId: {key: n}, '*': {key: total with each boy once}} -> what to draw.
  //  line: one entry per kind of work, with by = the classes it waits in. tiles / side: totals. hosts: the classes behind each badge.
  function view(classes, counts) {
    var out = { classes: classes.length, tiles: {}, side: {}, line: [], unknown: [], loading: false, approvals: 0, hosts: {}, byClass: {} };
    classes.forEach(function (c) { var v = out.byClass[c.id] = one(c.grants, counts[c.id]); if (v.loading) out.loading = true; });
    ITEMS.forEach(function (i) {
      var has = classes.filter(function (c) { return !i.grant || (c.grants || {})[i.grant] === true; });
      var failed = has.filter(function (c) { return (counts[c.id] || {})[i.key] === null; });
      if (failed.length) out.unknown.push(i.label + (failed.length < has.length ? ' (' + failed.map(function (c) { return tag(c.name); }).join(', ') + ')' : ''));
      var by = has.map(function (c) { return { id: c.id, name: c.name, tag: tag(c.name), count: num((counts[c.id] || {})[i.key]) }; }).filter(function (x) { return x.count; });
      if (!by.length) return;
      var sum = by.reduce(function (n, x) { return n + x.count; }, 0), all = num((counts[ALL] || {})[i.key]);
      // The once-per-boy total is used only when it makes sense next to the class numbers (it can answer a moment later).
      var most = by.reduce(function (n, x) { return Math.max(n, x.count); }, 0), n = all >= most && all <= sum ? all : sum;
      out.line.push({ key: i.key, label: i.label, count: n, href: i.href, by: by });
      if (i.tile) out.tiles[i.tile] = n;
      if (i.side) (out.side[i.side] = out.side[i.side] || []).push({ key: i.key, count: n, label: i.label });
      var host = out.hosts[i.tile || i.side] = out.hosts[i.tile || i.side] || [];
      by.forEach(function (x) {
        var r = host.filter(function (h) { return h.id === x.id; })[0];
        if (!r) host.push(r = { id: x.id, name: x.name, count: 0, parts: [] });
        r.count += x.count; r.parts.push({ key: i.key, label: i.label, count: x.count });
      });
      if (APPROVALS.indexOf(i.key) >= 0) out.approvals += n;
    });
    if (out.approvals) out.side.approvals = [{ key: 'approvals', count: out.approvals, label: 'Approvals' }];
    return out;
  }
  // A tap on a badge: the classes to choose from, or null when the link already goes to the right one (work waits only in the class
  // that is picked). The picked class is always one of the choices, so a tap never moves the teacher to another class by surprise.
  function choices(v, host, current) {
    var list = ((v && v.hosts[host]) || []).slice();
    if (!list.length || (list.length === 1 && (!current || list[0].id === current.id))) return null;
    if (current && !list.some(function (x) { return x.id === current.id; })) list.push({ id: current.id, name: current.name, count: 0, parts: [] });
    return list;
  }
  // Where a tile goes while something waits in it: to the list where the work is ("?tab=recordings"). Shorashim's everyday page has no
  // recordings at all (they are only on the older teacher page), so without this the teacher would find nothing waiting there.
  function waitHref(tool, href) {
    var i = ITEMS.filter(function (x) { return x.tile === tool; })[0], h = String(href || ''), q = i && i.href.split('?');
    if (!q || !q[1] || /[?&](tab|view)=/.test(h)) return h;
    var cls = /[?&](class=[^&#]+)/.exec(h);
    return h.split('?')[0] === q[0] ? h + (h.indexOf('?') >= 0 ? '&' : '?') + q[1] : i.href + (cls ? '&' + cls[1] : '');
  }
  function short(n) { return n > 99 ? '99+' : String(n); }

  // ---- browser: loading and keeping up to date ----
  function timed(p) {
    return new Promise(function (resolve) {
      var t = setTimeout(function () { resolve(null); }, TIMEOUT_MS);
      Promise.resolve(p).then(function (v) { clearTimeout(t); resolve(v === undefined ? null : v); }, function () { clearTimeout(t); resolve(null); });
    });
  }
  /* opts: { db, workspaceId, projectId, getToken, owner, openConfig(classId) -> Promise (what is open for sending), onChange(view) } */
  function create(opts) {
    var base = 'https://us-central1-' + opts.projectId + '.cloudfunctions.net/', doc = root.document;
    var classes = [], gen = 0, counts = {}, offs = [], lastLight = 0, lastHeavy = 0, timer = 0, dead = false;
    var prizes = {}, refunds = {}, cache = {}, waiters = {}, chats = {}, old = {}, onlyOpen = false, openConfigs = {}, posukAgain = null;

    function post(fn, body) {
      return Promise.resolve(opts.getToken()).then(function (token) {
        return fetch(base + fn, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
      }).then(function (res) { return res.json().catch(function () { return {}; }).then(function (d) { if (!res.ok) throw new Error(d.error || ('HTTP ' + res.status)); return d; }); });
    }
    function emit() { if (classes.length && !dead) opts.onChange(view(classes, counts)); }
    function set(g, id, key, n) { // a check that fails later keeps the last good number on the screen
      if (g !== gen || dead) return;
      var c = counts[id] = counts[id] || {};
      if (n === null && typeof c[key] === 'number') return;
      if (c[key] === n) return;
      c[key] = n;
      (waiters[id + ':' + key] || []).splice(0).forEach(function (f) { f(n); });
      emit();
    }
    function withGrant(grant) { return classes.filter(function (c) { return c.grants[grant] === true; }).map(function (c) { return c.id; }); }
    function on(ref, value, failed) { ref.on('value', value, failed); offs.push(function () { ref.off('value', value); }); }

    // Posuk: each class's boys, then each boy's recordings (once, also when he is in two classes). A regular teacher may not read the
    // whole class list, so only the own classes are read.
    function watchPosuk(g, ids) {
      var boys = {}, members = {};
      // The recordings the marking list of this class shows: all of them, or (the box ticked) only what is open for sending now.
      var shown = function (b, sid, classIds) {
        if (!b.list || !onlyOpen) return b.list;
        return b.list.filter(function (s) { return classIds.some(function (c) { return RULES.posukShown(openConfigs[c], sid, s); }); });
      };
      var count = function (sids, classesOf) {
        var total = 0, failed = false;
        for (var i = 0; i < sids.length; i++) {
          var b = boys[sids[i]], l = shown(b, sids[i], classesOf(sids[i]));
          if (l === undefined) return undefined;
          if (l === null) failed = true; else total += l.length;
        }
        return !total && failed ? null : total;
      };
      var publish = function () {
        if (onlyOpen && ids.some(function (id) { return openConfigs[id] === undefined; })) return;
        var all = count(Object.keys(boys), function (sid) { return ids.filter(function (id) { return members[id] && members[id].indexOf(sid) >= 0; }); });
        if (all !== undefined) set(g, ALL, 'posuk', all);
        ids.forEach(function (id) {
          if (!members[id]) return;
          var n = count(members[id], function () { return [id]; });
          if (n !== undefined) set(g, id, 'posuk', n);
        });
      };
      posukAgain = publish;
      ids.forEach(function (classId) {
        on(opts.db.ref('b3Games/workspaces/' + opts.workspaceId + '/classes/' + classId + '/members'), function (snap) {
          var m = snap.val() || {}, want = {};
          members[classId] = Object.keys(m).filter(function (id) { return m[id] && m[id].active !== false; });
          rows(members).forEach(function (l) { l.forEach(function (id) { want[id] = true; }); });
          Object.keys(boys).forEach(function (id) { if (!want[id]) { boys[id].off(); delete boys[id]; } });
          var added = Object.keys(want).filter(function (id) { return !boys[id]; });
          added.forEach(function (id) { boys[id] = { list: undefined, off: function () {} }; });
          added.forEach(function (id) {
            var me = boys[id], ref = opts.db.ref('posukPractice/submissions/' + id);
            var value = function (s) { me.list = pendingOf(s.val()); publish(); };
            me.off = function () { ref.off('value', value); };
            ref.on('value', value, function () { me.list = null; publish(); });
          });
          publish();
        }, function () { set(g, classId, 'posuk', null); });
      });
      offs.push(function () { Object.keys(boys).forEach(function (id) { boys[id].off(); }); });
    }

    // The "only what I have opened" box can change on the marking page, and so can what is open: looked at again with every check.
    function checkOpen(g) {
      onlyOpen = RULES.openOnly('posuk');
      var ids = withGrant('posuk-practice-scroll');
      if (!ids.length) return;
      if (!onlyOpen || !opts.openConfig) { onlyOpen = onlyOpen && !!opts.openConfig; if (posukAgain) posukAgain(); return; }
      ids.forEach(function (id) { timed(opts.openConfig(id)).then(function (c) { if (g !== gen) return; if (c || openConfigs[id] === undefined) openConfigs[id] = c; if (posukAgain) posukAgain(); }); });
    }

    // Which reward accounts belong to each class: {classId: {account: true}, '*': all of them}. The owner reads each class's list;
    // a teacher gets them all in one answer from the Student Rewards server.
    function cached(key, ask) {
      var c = cache[key];
      if (c && Date.now() - c.at < ENROLL_MS) return c.p;
      var p = ask();
      cache[key] = { at: Date.now(), p: p };
      p.catch(function () { if (cache[key] && cache[key].p === p) delete cache[key]; });
      return p;
    }
    function once(path) { return opts.db.ref('studentRewards/' + path).once('value').then(function (s) { return s.val(); }); }
    function enrolled(ids) {
      var lists = opts.owner
        ? Promise.all(ids.map(function (id) { return cached(id, function () { return once('enrollments/b3_' + id).then(function (e) { return e || once('enrollments/' + id); }).then(function (e) { return e || {}; }); }); }))
        : record().then(function (r) { return ids.map(function (id) { return RULES.enrolledIn(r.enrollments, id); }); });
      return lists.then(function (l) {
        var out = {}; out[ALL] = {};
        l.forEach(function (e, i) { out[ids[i]] = e; Object.keys(e).forEach(function (sid) { if (e[sid] === true) out[ALL][sid] = true; }); });
        return out;
      });
    }
    // The record the Student Rewards page itself is drawn from (a teacher's: own classes, own prizes).
    function record() { return cached(ALL, function () { return post('studentRewardsTeacher', { action: 'load' }).then(function (d) { return d.root || {}; }); }); }
    function redemptions(e) {
      if (!opts.owner) return record().then(function (r) { return r.redemptionsByStudent || {}; });
      return cached('bought', function () {
        var sids = Object.keys(e[ALL]), out = {};
        return Promise.all(sids.map(function (sid) { return once('redemptionsByStudent/' + sid).then(function (v) { if (v) out[sid] = v; }); })).then(function () { return out; });
      });
    }
    function rewardsChanged(g) {
      if (g !== gen) return;
      [ALL].concat(withGrant('student-rewards')).forEach(function (id) {
        var p = prizes[id], r = opts.owner ? refunds[id] : 0;
        if (p === undefined || r === undefined) return;
        set(g, id, 'rewards', (p === null && !r) || (r === null && !p) ? null : (p || 0) + (r || 0));
      });
    }
    function each(ids, f) { var out = {}; ids.concat(ALL).forEach(function (id) { out[id] = f(id); }); return out; }
    // Keep a {classId: number | null} answer. got = null: it could not be loaded, for any class.
    function keep(g, store, ids, got) {
      if (g !== gen) return;
      ids.concat(ALL).forEach(function (id) { var n = got ? got[id] : null; if (n !== null || store[id] === undefined) store[id] = n; });
      rewardsChanged(g);
    }
    var seen = '';
    function onPrizes(pending) {
      var ids = withGrant('student-rewards'), g = gen;
      if (!ids.length) return;
      // The small list only says that something changed; the numbers come from the page's own records.
      var now = num(pending && pending.count) + ':' + ((pending && pending.items) || []).map(function (i) { return i && i.id || i && i.studentId; }).join();
      if (now !== seen) { seen = now; delete cache[opts.owner ? 'bought' : ALL]; }
      timed(enrolled(ids).then(function (e) { return redemptions(e).then(function (r) { return each(ids, function (id) { return RULES.purchases(r, e[id]).length; }); }); }))
        .then(function (got) { keep(g, prizes, ids, got); });
    }
    function prizeEvent(e) { onPrizes(e.detail); }
    function watchRefunds(g, ids) {
      on(opts.db.ref('studentRewards/refundRequests'), function (snap) {
        var all = snap.val();
        timed(all ? enrolled(ids).then(function (e) { return each(ids, function (id) { return RULES.refunds(all, e[id]).length; }); }) : each(ids, function () { return 0; }))
          .then(function (got) { keep(g, refunds, ids, got); });
      }, function () { keep(g, refunds, ids, null); });
    }

    function light(g) {
      lastLight = Date.now();
      var ids = withGrant('homework');
      if (!ids.length) return;
      // One small number first; the inbox (which says from which class) only when something is unread.
      timed(post('homeworkPortal', { action: 'dmUnread' }).then(function (d) { return num(d.unread) ? post('homeworkPortal', { action: 'dmInbox' }) : { groups: [] }; }))
        .then(function (b) { ids.forEach(function (id) { part(g, chats, id, messageCount(b, id)); }); });
    }
    // Messages = one-on-one chats + older class messages (these come with the Homework list), as on the Messages button.
    function part(g, store, id, n) {
      if (g !== gen) return;
      if (n !== null || store[id] === undefined) store[id] = n;
      var a = chats[id], b = old[id];
      if (a === undefined || b === undefined) return;
      set(g, id, 'messages', (a === null && !b) || (b === null && !a) ? null : (a || 0) + (b || 0));
    }
    function heavy(g) {
      lastHeavy = Date.now();
      var C = root.B3ApprovalCounts;
      checkOpen(g);
      classes.forEach(function (c) {
        var want = {};
        ['homework', 'rashi-letters', 'chazara', 'shorashim'].forEach(function (k) { if (c.grants[k] === true) want[k] = true; });
        var got = C ? C.load({ grants: want, classId: c.id, projectId: opts.projectId, getToken: opts.getToken, onHomework: function (d) { part(g, old, c.id, RULES.oldMessages(d)); } }) : {};
        if (want.homework) Promise.resolve(got.homework).then(function (n) { if (n === null || n === undefined) part(g, old, c.id, null); });
        [['homework', 'homework'], ['rashi-letters', 'rashi'], ['chazara', 'chazara'], ['shorashim', 'shorashim']].forEach(function (p) {
          if (want[p[0]]) Promise.resolve(got[p[0]] === undefined ? null : got[p[0]]).then(function (n) { set(g, c.id, p[1], n); });
        });
      });
      timed(post('bugReport', { action: 'list' })).then(function (d) { if (g === gen) classes.forEach(function (c) { set(g, c.id, 'bugs', bugCount(d, c.id, opts.owner)); }); });
    }
    function refresh() {
      if (!classes.length || dead) return;
      light(gen); heavy(gen);
      if (root.dispatchEvent) root.dispatchEvent(new Event('b3-prize-refresh'));
    }
    function tick() {
      if (!classes.length || (doc && doc.hidden)) return;
      var now = Date.now();
      if (now - lastLight >= LIGHT_MS - 500) light(gen);
      if (now - lastHeavy >= HEAVY_MS - 500) heavy(gen);
    }
    function back() { if (classes.length && !(doc && doc.hidden) && Date.now() - lastHeavy > BACK_MS) refresh(); }
    function shown(e) { if (e.persisted) back(); }
    function stop() {
      gen++; offs.splice(0).forEach(function (f) { f(); });
      Object.keys(waiters).forEach(function (k) { waiters[k].splice(0).forEach(function (f) { f(null); }); });
      classes = []; counts = {}; prizes = {}; refunds = {}; chats = {}; old = {}; openConfigs = {}; posukAgain = null;
    }

    root.addEventListener('b3-prize-pending', prizeEvent);
    root.addEventListener('pageshow', shown);
    root.addEventListener('focus', back);
    doc.addEventListener('visibilitychange', back);
    timer = setInterval(tick, 10000);

    return {
      // list = the own classes [{id, name, grants}] ([] = nothing is counted).
      setClasses: function (list) {
        list = (list || []).map(function (c) { return { id: c.id, name: c.name || c.id, grants: c.grants || {} }; });
        // Picking a class (and the page while it opens) sends the same classes again: draw the numbers again, do not ask again.
        if (list.length && JSON.stringify(list) === JSON.stringify(classes)) { emit(); return; }
        stop();
        if (!list.length || dead) return;
        classes = list;
        var g = gen, posuk = withGrant('posuk-practice-scroll'), rewards = withGrant('student-rewards');
        emit();
        if (posuk.length) watchPosuk(g, posuk);
        if (rewards.length) {
          if (opts.owner) watchRefunds(g, rewards);
          var last = root.B3PrizeAlerts && root.B3PrizeAlerts.last();
          if (last && last.loaded) onPrizes(last);
          // No answer at all (for example the server is down): say it could not be checked instead of "checking" forever.
          setTimeout(function () { if (g === gen && prizes[ALL] === undefined) keep(g, prizes, rewards, null); }, TIMEOUT_MS);
        }
        light(g); heavy(g);
      },
      refresh: refresh,
      // The Approvals pop-up uses the same two numbers, so it can never disagree with the badges. undefined: not one of the own classes.
      when: function (key, classId) {
        if (!classes.some(function (c) { return c.id === classId; })) return undefined;
        var n = (counts[classId] || {})[key], k = classId + ':' + key;
        return n !== undefined ? Promise.resolve(n) : new Promise(function (r) { (waiters[k] = waiters[k] || []).push(r); });
      },
      destroy: function () {
        stop(); dead = true; clearInterval(timer);
        root.removeEventListener('b3-prize-pending', prizeEvent); root.removeEventListener('pageshow', shown); root.removeEventListener('focus', back);
        doc.removeEventListener('visibilitychange', back);
      }
    };
  }
  return { ITEMS: ITEMS, pendingCount: pendingCount, bugCount: bugCount, messageCount: messageCount, waitHref: waitHref, itemsFor: itemsFor, ownClasses: ownClasses, tag: tag, view: view, choices: choices, short: short, create: create };
});
