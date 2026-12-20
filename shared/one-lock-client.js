/*
 * THE ONE LOCK in the browser (docs/ONE-LOCK-PLAN.md, step 6). The boys' pages (game-gate.js, student-lock.js, the home page, the
 * Arcade) and the teacher bar ask the server what is open right now (oneLockStatus), so a page always shows exactly what the server
 * checks: both answers come from shared/one-lock.js on the server.
 *
 *   var w = B3OneLockClient.watch({ token: function () { return user.getIdToken(); }, items: ['lab-x'], classId: 'grade3',
 *                                   listen: function (path, cb) { ...firebase ref.on('value')...; return off; },
 *                                   onChange: function (state) { ... } });
 *   state = { ready, on, emergency, open: [ids], closes: { id: ms }, next, classIds, failed }
 *   B3OneLockClient.isOpen(state, 'record-mishnayos')  -> true / false (a page's own name is mapped to its item)
 *
 * The switch is read on every check: when the owner turns the new lock off, the next check (at most POLL_MS) says { on: false } and
 * the page goes back to the old locks. A teacher's change reaches the page at once when `listen` is given (it watches the
 * "changed" mark of each of the boy's classes), else within POLL_MS.
 * If the server cannot be reached: the last answer is kept; with none, `failed` is set and the caller keeps the page covered
 * ("Checking…") while it tries again. Nothing here opens anything by itself.
 */
(function (root) {
  'use strict';
  var URL_ = 'https://us-central1-b3-games.cloudfunctions.net/oneLockStatus';
  var POLL_MS = 30000, RETRY_MS = 5000, CACHE_MS = 60000, WS = 'b3-2026';
  // Page names that are not item ids: the item that decides them (the Chumash and Mishnayos tiles are one item, "Chumash and Mishnayos practice").
  var ALIAS = { 'chumash-quiz': 'posuk-practice-scroll', 'record-mishnayos': 'posuk-practice-scroll', 'record-mishnayos-quiz': 'posuk-practice-scroll' };
  function itemOf(id) { id = String(id || ''); return Object.prototype.hasOwnProperty.call(ALIAS, id) ? ALIAS[id] : id; }
  function isOpen(state, id) {
    if (!state || state.on !== true) return false;
    var item = itemOf(id);
    return item === 'class-pointer' || (state.open || []).indexOf(item) !== -1;
  }
  function closesAt(state, id) { return state && state.closes ? Number(state.closes[itemOf(id)]) || 0 : 0; }

  function cacheKey(who) { return 'b3OneLockState:' + who; }
  function readCache(who) {
    try { var c = JSON.parse(sessionStorage.getItem(cacheKey(who)) || 'null'); return c && Date.now() - c.saved < CACHE_MS ? c.state : null; } catch (e) { return null; }
  }
  function writeCache(who, state) { try { sessionStorage.setItem(cacheKey(who), JSON.stringify({ saved: Date.now(), state: state })); } catch (e) { /* private mode */ } }

  function watch(opts) {
    opts = opts || {};
    var who = String(opts.classId || 'me'), stopped = false, timer = null, inFlight = null, offs = [], watched = '';
    var state = readCache(who) || { ready: false, on: false, open: [], closes: {}, next: 0, classIds: [] };
    if (state.ready) setTimeout(function () { if (!stopped) emit(); }, 0);

    function emit() { try { opts.onChange && opts.onChange(state); } catch (e) { if (root.console) console.error(e); } }
    function schedule(ms) { clearTimeout(timer); timer = setTimeout(check, Math.max(1000, ms)); }
    function follow(classIds) {
      if (typeof opts.listen !== 'function') return;
      var key = (classIds || []).slice().sort().join(',');
      if (key === watched) return;
      offs.forEach(function (off) { try { off(); } catch (e) {} });
      offs = []; watched = key;
      (classIds || []).forEach(function (c) {
        var first = true;
        try {
          offs.push(opts.listen('b3Games/workspaces/' + WS + '/oneLock/' + c + '/changed', function () { if (first) { first = false; return; } schedule(300); }));
        } catch (e) { /* the poll still runs */ }
      });
    }
    function check() {
      if (stopped) return Promise.resolve(state);
      if (inFlight) return inFlight;
      inFlight = Promise.resolve().then(function () { return opts.token(); }).then(function (token) {
        if (!token) throw new Error('not signed in');
        var body = { items: (opts.items || []).map(itemOf) };
        if (opts.classId) body.classId = opts.classId;
        return fetch(URL_, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body), cache: 'no-store' });
      }).then(function (res) {
        return res.json().then(function (j) { if (!res.ok) throw new Error(j && j.error || 'status ' + res.status); return j; });
      }).then(function (j) {
        var shift = Date.now() - (Number(j.now) || Date.now());
        state = { ready: true, failed: false, on: j.on === true, emergency: j.emergency === true, open: j.open || [], closes: j.closes || {},
          next: Number(j.next) ? Number(j.next) + shift : 0, classIds: j.classIds || [], owner: j.owner === true, switch: j.switch || null };
        writeCache(who, state);
        follow(state.on ? state.classIds : []);
        var wait = POLL_MS;
        if (state.on && state.next) wait = Math.min(wait, state.next - Date.now() + 1500);
        schedule(wait);
        emit();
        return state;
      }).catch(function () {
        if (!state.ready) { state = Object.assign({}, state, { failed: true }); emit(); }
        schedule(RETRY_MS);
        return state;
      }).then(function (s) { inFlight = null; return s; });
      return inFlight;
    }
    function onShow() { if (document.visibilityState !== 'hidden') check(); }
    document.addEventListener('visibilitychange', onShow);
    check();
    return {
      refresh: check,
      state: function () { return state; },
      stop: function () { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onShow); offs.forEach(function (off) { try { off(); } catch (e) {} }); }
    };
  }

  // "until 10:15 am" for a time (ms), New York.
  function untilText(ms) {
    if (!ms) return '';
    try { return 'until ' + new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).toLowerCase(); } catch (e) { return ''; }
  }

  var api = { watch: watch, isOpen: isOpen, closesAt: closesAt, itemOf: itemOf, untilText: untilText, URL: URL_ };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.B3OneLockClient = api;
})(typeof window !== 'undefined' ? window : globalThis);
