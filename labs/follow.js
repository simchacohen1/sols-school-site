/* Teacher Labs "Follow me": the decisions, with no database and no page code (labs/view.html plugs those in).
 *
 * Teacher (opened the tool for his class): when Follow me is on, every page his tool reports becomes the class's page
 * (store.setState({ on, page, total })). While on, the state is refreshed every 30 seconds, so a teacher who closed his tab
 * stops holding the class after 90 seconds at most. He sees how many boys who have the tool open are on his page.
 * A tool that never reports a page (SolsLab.page) within 5 seconds does not support Follow me.
 *
 * Boy: while the class's state is on (and fresh), his tool is locked (push 'lock' true) and sent to the teacher's page
 * (push 'goToPage'), also when he joins late, refreshes or reconnects, and again if the tool moves away by itself. When it is
 * off he moves freely again (push 'lock' false). He writes only his own { page } (0 until the tool reports one), so the teacher
 * can count; nothing about other boys is ever read here.
 *
 * Nothing is pushed to a tool before it has reported its first page: until then its own script may not be listening yet.
 * Times are server times (now() must include the database's server time offset).
 * Works in the browser (window.B3LabFollow) and in the unit tests (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.B3LabFollow = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var STALE_MS = 90000;        // a state older than this is treated as off (the teacher went away)
  var HEARTBEAT_MS = 30000;    // the teacher refreshes the state, a boy refreshes his page entry
  var SEEN_FRESH_MS = 75000;   // a boy whose entry is older than this no longer has the tool open
  var SUPPORT_WAIT_MS = 5000;  // a tool that has not reported a page by then does not support Follow me
  var TICK_MS = 5000;

  function timers(o) {
    return {
      every: o.setInterval || function (f, ms) { return setInterval(f, ms); },
      stopEvery: o.clearInterval || function (id) { clearInterval(id); },
      after: o.setTimeout || function (f, ms) { return setTimeout(f, ms); },
      stopAfter: o.clearTimeout || function (id) { clearTimeout(id); }
    };
  }
  function cleanState(s) {
    if (!s || typeof s !== 'object') return null;
    var page = Number(s.page), total = Number(s.total), at = Number(s.at);
    if (!(page >= 1 && page <= 500 && Math.floor(page) === page)) return null;
    return { on: s.on === true, page: page, total: total >= page ? total : page, at: at || 0 };
  }
  function isOn(state, now) { return !!(state && state.on && now - state.at <= STALE_MS); }

  /* student({ push(type, data), store: { watchState(cb) -> off(), writeSeen(page), clearSeen() }, now() }) -> { toolPage(p), stop() } */
  function student(o) {
    var t = timers(o), now = o.now || Date.now;
    var state = null, myPage = null, lastLock = null, lastGoTo = null, lastSeenPage = null, lastSeenAt = -Infinity, stopped = false;
    function seen(force) {
      var p = myPage || 0;
      if (!force && p === lastSeenPage && now() - lastSeenAt < HEARTBEAT_MS) return;
      lastSeenPage = p; lastSeenAt = now();
      try { o.store.writeSeen(p); } catch (e) { /* the next heartbeat tries again */ }
    }
    function apply() {
      if (stopped || myPage == null) return;
      var lock = isOn(state, now());
      if (lock !== lastLock) { lastLock = lock; o.push('lock', { locked: lock }); }
      if (!lock) { lastGoTo = null; return; }
      if (myPage !== state.page && lastGoTo !== state.page + ':' + myPage) {
        lastGoTo = state.page + ':' + myPage;
        o.push('goToPage', { page: state.page });
      }
    }
    var off = o.store.watchState(function (s) { state = cleanState(s); lastGoTo = null; apply(); });
    seen(true);
    var tick = t.every(function () { apply(); seen(false); }, TICK_MS);
    return {
      toolPage: function (p) {
        if (stopped || !p) return;
        myPage = p.page;
        if (state && myPage === state.page) lastGoTo = null;
        apply();
        seen(false);
      },
      locked: function () { return lastLock === true; },
      stop: function () {
        if (stopped) return; stopped = true;
        t.stopEvery(tick);
        try { if (off) off(); } catch (e) { /* already gone */ }
        try { o.store.clearSeen(); } catch (e) { /* already gone */ }
      }
    };
  }

  /* teacher({ push(type, data), store: { watchState(cb) -> off(), setState({ on, page, total }) -> Promise, watchSeen(cb) -> off() },
   *           now(), onView(view) })
   * view: { supported, unsupported, on, page, total, present, following, error }
   * -> { toolPage(p), setOn(on) -> Promise<boolean>, stop(), view() } */
  function teacher(o) {
    var t = timers(o), now = o.now || Date.now;
    var myPage = null, total = null, on = false, waited = false, seenList = {}, sent = null, error = '', stopped = false, adopted = false;
    var remote = null, beat = null;
    function count() {
      var present = 0, following = 0, n = now();
      Object.keys(seenList).forEach(function (id) {
        var e = seenList[id];
        if (!e || n - Number(e.at) > SEEN_FRESH_MS) return;
        present += 1;
        if (on && myPage != null && Number(e.page) === myPage) following += 1;
      });
      return { present: present, following: following };
    }
    function view() {
      var c = count();
      return { supported: myPage != null, unsupported: myPage == null && waited, on: on, page: myPage, total: total, present: c.present, following: c.following, error: error };
    }
    function show() { if (!stopped && o.onView) o.onView(view()); }
    function send(force) {
      if (myPage == null) return Promise.resolve(false);
      var key = (on ? 1 : 0) + ':' + myPage + ':' + total;
      if (!force && key === sent) return Promise.resolve(true);
      sent = key;
      return Promise.resolve().then(function () { return o.store.setState({ on: on, page: myPage, total: total }); })
        .then(function () { error = ''; show(); return true; }, function () {
          sent = null; error = 'Follow me could not be changed. Check your connection and try again.';
          if (on) { on = false; stopBeat(); }
          show(); return false;
        });
    }
    function startBeat() { if (!beat) beat = t.every(function () { if (on) send(true); }, HEARTBEAT_MS); }
    function stopBeat() { if (beat) { t.stopEvery(beat); beat = null; } }
    // A teacher who reloads while his class is still following him picks up where he was: on, on that page.
    function adopt() {
      if (adopted || myPage == null || !remote) return;
      adopted = true;
      if (isOn(remote, now())) {
        on = true; startBeat();
        if (remote.page !== myPage) o.push('goToPage', { page: remote.page }); else send(true);
      }
    }
    var offState = o.store.watchState(function (s) { remote = cleanState(s); adopt(); show(); });
    var offSeen = o.store.watchSeen(function (list) { seenList = list && typeof list === 'object' ? list : {}; show(); });
    var wait = t.after(function () { waited = true; show(); }, SUPPORT_WAIT_MS);
    var tick = t.every(show, TICK_MS);
    show();
    return {
      toolPage: function (p) {
        if (stopped || !p) return;
        myPage = p.page; total = p.total;
        if (!adopted && remote) adopt();
        if (on) send(false);
        show();
      },
      setOn: function (want) {
        if (stopped) return Promise.resolve(false);
        if (want && myPage == null) { show(); return Promise.resolve(false); }
        adopted = true;
        on = !!want;
        if (on) startBeat(); else stopBeat();
        show();
        return send(true);
      },
      view: view,
      stop: function () {
        if (stopped) return;
        // Leaving the tool lets the boys go: never keep a class locked to a teacher who is not there.
        if (on) { on = false; send(true); }
        stopBeat(); t.stopEvery(tick); t.stopAfter(wait);
        try { if (offState) offState(); if (offSeen) offSeen(); } catch (e) { /* already gone */ }
        stopped = true;
      }
    };
  }

  return { student: student, teacher: teacher, isOn: isOn, cleanState: cleanState, STALE_MS: STALE_MS, HEARTBEAT_MS: HEARTBEAT_MS, SEEN_FRESH_MS: SEEN_FRESH_MS, SUPPORT_WAIT_MS: SUPPORT_WAIT_MS };
});
