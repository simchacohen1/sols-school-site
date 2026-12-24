/* Live competitions: the scores and the leaderboard's decisions, with no page code. Used by Class Activities (class-activities/view.html);
 * built so Class Pointer Interactive can use the same pieces later (its boards are named cp_<file>, see boardPath).
 *
 * One board = liveScores/<workspace>/<class>/<board>:
 *   state          { on, running, show, round, startAt, endedAt, at, away? }   written only by the class's teacher
 *   names/<boy>    the boys' names, written once by the teacher's page when a competition opens
 *   scores/<boy>   { s: total, r: round, at }   each boy writes only his own, and only between Start and Stop (database rules)
 *
 * Cost: a boy sends one tiny record at most once a second, and only when his score changed. Boys read the other boys' scores only while
 * the teacher shows them the board. Nothing is sent while nobody scores (no heartbeats).
 *
 * Start is a moment 3.5 seconds ahead on the server's clock, so every boy counts down 3-2-1 and starts together.
 * If the teacher's page goes away for a minute, the boys' activity is released (state.away is set by the database itself).
 * Works in the browser (window.B3LiveScores) and in the unit tests (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.B3LiveScores = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var SEND_GAP_MS = 1000;      // a boy's score is sent at most this often (the first one at once)
  var COUNTDOWN_MS = 3500;
  var AWAY_MS = 60000;
  var MAX_SCORE = 100000, MAX_POINTS = 1000;
  var MAX_TRIES = 3;
  var READ_AGAIN_MS = 2000;    // his saved score could not be read (weak internet): ask again after this long
  var KEEP_WAIT_MS = 5000;     // clearing a board waits at most this long for its scores to be kept
  var HELPER_USED = /SolsLab\s*\.\s*(score|setScore|onStart)\b/;

  function num(v) { v = Number(v); return isFinite(v) ? v : 0; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function noop() {}
  function timersOf(o) {
    return { after: o.setTimeout || function (f, ms) { return setTimeout(f, ms); }, stop: o.clearTimeout || function (id) { clearTimeout(id); } };
  }
  function cleanState(s) {
    if (!s || typeof s !== 'object' || !(num(s.round) >= 1)) return null;
    return { on: s.on === true, running: s.running === true, show: s.show === true, round: num(s.round), startAt: num(s.startAt), endedAt: num(s.endedAt), away: num(s.away) };
  }
  // off (no competition) | ready (waiting for Start) | countdown | running | ended
  function phaseOf(state, now) {
    if (!state || !state.on || (state.away && now - state.away > AWAY_MS)) return 'off';
    if (state.running) return now < state.startAt ? 'countdown' : 'running';
    return state.endedAt ? 'ended' : 'ready';
  }
  // When the phase changes by itself (the countdown's next second, or the teacher being away too long): ms from now, or null.
  function nextChange(state, now) {
    if (!state || !state.on) return null;
    var waits = [];
    if (state.running && now < state.startAt) waits.push((state.startAt - now) % 1000 || 1000);
    if (state.away && now - state.away <= AWAY_MS) waits.push(state.away + AWAY_MS + 1 - now);
    return waits.length ? Math.max(20, Math.min.apply(null, waits)) : null;
  }
  // Highest first; the same score = the same place (whoever got there first is listed first). Medals only for a real score.
  function rank(scores, names, round) {
    var rows = Object.keys(scores || {}).filter(function (id) { return scores[id] && num(scores[id].r) === round; }).map(function (id) {
      return { id: id, name: String((names && names[id]) || 'Student'), score: num(scores[id].s), at: num(scores[id].at) };
    });
    rows.sort(function (a, b) { return b.score - a.score || a.at - b.at || a.name.localeCompare(b.name); });
    rows.forEach(function (r, i) {
      r.place = i && rows[i - 1].score === r.score ? rows[i - 1].place : i + 1;
      r.medal = r.score > 0 ? ['🥇', '🥈', '🥉'][r.place - 1] || '' : '';
    });
    return rows;
  }

  /* A boy's side.
   * student({ me, store: { watchState(cb) -> off, readMine() -> Promise<{s,r}|null>, writeMine(total, round) -> Promise,
   *           watchBoard(cb({ scores, names })) -> off }, now(), onView(view) })
   * view: { phase, seconds, round, score, show, rows, me }  ->  { score(op, points) -> counted?, flush(), stop(), view() } */
  function student(o) {
    var t = timersOf(o), now = o.now || Date.now, onView = o.onView || noop;
    var state = null, round = 0, total = 0, loading = false, early = [], dirty = false, tries = 0, lastSent = -Infinity;
    var sendTimer = null, readTimer = null, tick = null, last = 'off', board = null, offBoard = null, stopped = false;

    function view() {
      var p = phaseOf(state, now());
      return { phase: p, seconds: p === 'countdown' ? Math.ceil((state.startAt - now()) / 1000) : 0, round: round, score: total,
        show: !!(state && state.show && p !== 'off'), rows: board ? rank(board.scores, board.names, round) : [], me: o.me };
    }
    function flush() {
      if (sendTimer) { t.stop(sendTimer); sendTimer = null; }
      if (!dirty || loading) return;
      dirty = false; lastSent = now();
      var r = round;
      Promise.resolve().then(function () { return o.store.writeMine(total, r); }).then(function () { tries = 0; }, function () {
        // Refused or failed: his total is still here, so try again a few times while this round is on.
        if (stopped || r !== round || ++tries > MAX_TRIES) return;
        dirty = true; plan();
      });
    }
    function plan() {
      if (!dirty || sendTimer || loading) return;
      var wait = lastSent + SEND_GAP_MS - now();
      if (wait <= 0) flush(); else sendTimer = t.after(function () { sendTimer = null; flush(); }, wait);
    }
    function apply(op, n) {
      var next = clamp(op === 'set' ? n : total + n, 0, MAX_SCORE);
      if (next === total) return;
      total = next; dirty = true; tries = 0;
    }
    // A new round: his own total starts at 0, or where he was if he only refreshed the page.
    function join() {
      var r = round;
      loading = true; dirty = false; early = []; total = 0; tries = 0; lastSent = -Infinity;
      if (sendTimer) { t.stop(sendTimer); sendTimer = null; }
      if (readTimer) { t.stop(readTimer); readTimer = null; }
      read(r);
    }
    // A failed read is not "no score yet": taking it for 0 wiped a boy's points when his internet blinked (23 Dec 2026). Until the answer
    // comes nothing is sent, and what he earns meanwhile waits in `early` and is added to his saved score.
    function read(r) {
      Promise.resolve().then(function () { return o.store.readMine(); }).then(function (mine) {
        if (stopped || r !== round) return;
        loading = false;
        if (mine && num(mine.r) === r) total = clamp(num(mine.s), 0, MAX_SCORE); else dirty = true; // listed on the board with 0
        early.forEach(function (x) { apply(x[0], x[1]); }); early = [];
        flush(); refresh();
      }, function () {
        if (stopped || r !== round) return;
        readTimer = t.after(function () { readTimer = null; read(r); }, READ_AGAIN_MS);
      });
    }
    function watchBoard() {
      var want = !!(state && state.on && state.show);
      if (want && !offBoard) offBoard = o.store.watchBoard(function (b) { board = b; if (!stopped) onView(view()); });
      if (!want && offBoard) { offBoard(); offBoard = null; board = null; }
    }
    function refresh() {
      if (stopped) return;
      if (tick) { t.stop(tick); tick = null; }
      var p = phaseOf(state, now()), wait = nextChange(state, now());
      if (wait != null) tick = t.after(refresh, wait);
      if (last === 'running' && p !== 'running') flush(); // Stop: what he earned in the last second still goes out (the rules wait 3 seconds)
      last = p;
      watchBoard();
      onView(view());
    }
    var offState = o.store.watchState(function (s) {
      if (stopped) return;
      state = cleanState(s);
      if (state && state.on && state.round !== round) { last = ''; round = state.round; join(); }
      refresh();
    });
    return {
      view: view, flush: flush,
      score: function (op, n) {
        n = Number(n);
        if (stopped || !isFinite(n) || phaseOf(state, now()) !== 'running') return false;
        n = op === 'set' ? n : clamp(n, -MAX_POINTS, MAX_POINTS);
        if (loading) early.push([op, n]); else { apply(op, n); plan(); onView(view()); }
        return true;
      },
      stop: function () {
        if (stopped) return;
        flush(); stopped = true;
        if (tick) t.stop(tick); if (sendTimer) t.stop(sendTimer); if (readTimer) t.stop(readTimer);
        if (offState) offState(); if (offBoard) offBoard();
      }
    };
  }

  /* The teacher's side.
   * teacher({ store: { watchState(cb) -> off, watchBoard(cb) -> off, roster() -> Promise<{boy: name}>,
   *           write(state, { clear, names }) -> Promise, hold(on), keep() -> Promise (optional: save the scores before they are cleared) }, now(), onView(view) })
   * view: { phase, seconds, show, rows, round, busy, error }  ->  { open(), start(), stop(), reset(), show(on), close(), end(), view() } */
  function teacher(o) {
    var t = timersOf(o), now = o.now || Date.now, onView = o.onView || noop;
    var state = null, board = null, offBoard = null, tick = null, busy = false, error = '', ended = false;
    function view() {
      var p = phaseOf(state && Object.assign({}, state, { away: 0 }), now());
      return { phase: p, seconds: p === 'countdown' ? Math.ceil((state.startAt - now()) / 1000) : 0, show: !!(state && state.show), round: state ? state.round : 0,
        rows: board && state ? rank(board.scores, board.names, state.round) : [], busy: busy, error: error };
    }
    function refresh() {
      if (ended) return;
      if (tick) { t.stop(tick); tick = null; }
      var wait = nextChange(state && Object.assign({}, state, { away: 0 }), now());
      if (wait != null) tick = t.after(refresh, wait);
      var on = !!(state && state.on);
      if (on && !offBoard) offBoard = o.store.watchBoard(function (b) { board = b; if (!ended) onView(view()); });
      if (!on && offBoard) { offBoard(); offBoard = null; board = null; }
      onView(view());
    }
    // Best effort: a competition can always be closed or started again, even when its scores could not be kept.
    function keep() {
      if (!o.store.keep) return Promise.resolve();
      return new Promise(function (done) {
        var timer = t.after(done, KEEP_WAIT_MS);
        Promise.resolve().then(o.store.keep).catch(function (e) { try { console.warn('[Live competition] The scores were not kept: ' + (e && e.message || e)); } catch (x) { /* no console */ } }).then(function () { t.stop(timer); done(); });
      });
    }
    function write(change, extra) {
      if (busy || ended) return Promise.resolve(false);
      var next = Object.assign({ on: false, running: false, show: false, round: 1, startAt: 0, endedAt: 0 }, state, change);
      delete next.away;
      var played = extra && extra.clear && state && state.startAt > 0;
      busy = true; error = ''; onView(view());
      return (played ? keep() : Promise.resolve()).then(function () { return o.store.write(next, extra || {}); }).then(function () { busy = false; refresh(); return true; }, function () {
        busy = false; error = 'That did not work. Check your connection and try again.'; refresh(); return false;
      });
    }
    var offState = o.store.watchState(function (s) {
      state = cleanState(s);
      if (o.store.hold) o.store.hold(!!(state && state.on), !!(state && state.away)); // this page is here: keep "away" clear, and set it if we vanish
      refresh();
    });
    return {
      view: view,
      open: function () {
        return Promise.resolve().then(function () { return o.store.roster(); }).catch(function () { return {}; }).then(function (names) {
          return write({ on: true, running: false, round: (state ? state.round : 0) + 1, startAt: 0, endedAt: 0 }, { clear: true, names: names });
        });
      },
      start: function () { return state && state.on && !state.running ? write({ running: true, startAt: Math.round(now()) + COUNTDOWN_MS, endedAt: 0 }) : Promise.resolve(false); },
      stop: function () { return state && state.running ? write({ running: false, endedAt: 'now' }) : Promise.resolve(false); },
      reset: function () { return state && state.on ? write({ running: false, round: state.round + 1, startAt: 0, endedAt: 0 }, { clear: true }) : Promise.resolve(false); },
      show: function (on) { return state && state.on ? write({ show: !!on }) : Promise.resolve(false); },
      close: function () { return state && state.on ? write({ on: false, running: false, startAt: 0, endedAt: 0 }, { clear: true, names: null }) : Promise.resolve(false); },
      end: function () { if (ended) return; ended = true; if (tick) t.stop(tick); if (offState) offState(); if (offBoard) offBoard(); }
    };
  }

  // ---- The Firebase side ----
  function boardPath(ws, classId, boardId) { return 'liveScores/' + ws + '/' + classId + '/' + boardId; }
  function store(firebase, ws, classId, boardId, me) {
    var db = firebase.database(), TS = firebase.database.ServerValue.TIMESTAMP, ref = db.ref(boardPath(ws, classId, boardId)), held = false;
    function on(r, cb, denied) {
      var fn = function (s) { cb(s.val()); };
      r.on('value', fn, denied || noop);
      return function () { r.off('value', fn); };
    }
    return {
      watchState: function (cb) { return on(ref.child('state'), cb, function () { cb(null); }); },
      // The scores live (only what changed comes down); the names once.
      watchBoard: function (cb) {
        var b = { scores: {}, names: {} }, off = false;
        var offNames = on(ref.child('names'), function (v) { b.names = v || {}; if (!off) cb(b); });
        var offScores = on(ref.child('scores'), function (v) { b.scores = v || {}; if (!off) cb(b); });
        return function () { off = true; offNames(); offScores(); };
      },
      readMine: function () { return ref.child('scores/' + me).once('value').then(function (s) { return s.val(); }); },
      writeMine: function (total, round) { return ref.child('scores/' + me).set({ s: total, r: round, at: TS }); },
      write: function (state, extra) {
        var u = { state: { on: state.on, running: state.running, show: state.show, round: state.round, startAt: state.startAt, endedAt: state.endedAt === 'now' ? TS : state.endedAt, at: TS } };
        if (extra.clear) u.scores = null;
        if (extra.names !== undefined) u.names = extra.names;
        return ref.update(u);
      },
      hold: function (on_, away) {
        var a = ref.child('state/away');
        if (on_ && (!held || away)) { held = true; a.onDisconnect().set(TS).catch(noop); if (away) a.remove().catch(noop); }
        if (!on_ && held) { held = false; a.onDisconnect().cancel().catch(noop); }
      },
      roster: function () {
        return db.ref('b3Games/workspaces/' + ws + '/classes/' + classId + '/members').once('value').then(function (s) {
          var members = s.val() || {}, out = {};
          return Promise.all(Object.keys(members).filter(function (id) { return members[id] && members[id].active !== false; }).map(function (id) {
            return db.ref('b3Games/students/' + id + '/profile/name').once('value').then(function (n) { return n.val(); }).catch(function () { return null; })
              .then(function (n) { out[id] = String(n || members[id].name || 'Student').slice(0, 60); });
          })).then(function () { return out; });
        });
      }
    };
  }

  // ---- The activity's side: messages with the helper inside it (shared/live-scores-helper.js) ----
  /* attach({ frame, win, role, onScore(op, points), onReady() }) -> { tell(view), detach() }. Only this activity's own frame is heard. */
  function attach(o) {
    var game = { on: false, running: false, round: 0 };
    function post() { try { o.frame.contentWindow.postMessage({ type: 'sols-game', role: o.role, on: game.on, running: game.running, round: game.round }, '*'); } catch (e) { /* the frame went away */ } }
    function heard(e) {
      if (!o.frame.contentWindow || e.source !== o.frame.contentWindow || !e.data || typeof e.data !== 'object') return;
      if (e.data.type === 'sols-score-ready') { if (o.onReady) o.onReady(); post(); }
      else if (e.data.type === 'sols-score' && (e.data.op === 'add' || e.data.op === 'set') && typeof e.data.points === 'number' && isFinite(e.data.points)) { if (o.onScore) o.onScore(e.data.op, e.data.points); }
    }
    o.win.addEventListener('message', heard);
    return {
      tell: function (v) {
        var g = { on: v.phase !== 'off', running: v.phase === 'running', round: v.round };
        if (g.on === game.on && g.running === game.running && g.round === game.round) return;
        game = g; post();
      },
      detach: function () { o.win.removeEventListener('message', heard); }
    };
  }
  // Put the helper inside an activity that uses it (before upload), first in its head so it is ready before the activity's own scripts.
  function addHelper(html, helper) {
    if (typeof html !== 'string' || !HELPER_USED.test(html)) return html;
    html = html.replace(/<script data-sols-score="1">[\s\S]*?<\/script>/g, '');
    var tag = '<script data-sols-score="1">' + String(helper).replace(/<\/(script)/gi, '<\\/$1') + '</script>';
    var at = /<head(\s[^>]*)?>/i.exec(html) || /<html(\s[^>]*)?>/i.exec(html) || /<!doctype[^>]*>/i.exec(html);
    var i = at ? at.index + at[0].length : 0;
    return html.slice(0, i) + tag + html.slice(i);
  }

  return { student: student, teacher: teacher, store: store, attach: attach, addHelper: addHelper, rank: rank, phaseOf: phaseOf, cleanState: cleanState, boardPath: boardPath,
    SEND_GAP_MS: SEND_GAP_MS, COUNTDOWN_MS: COUNTDOWN_MS, AWAY_MS: AWAY_MS, MAX_SCORE: MAX_SCORE };
});
