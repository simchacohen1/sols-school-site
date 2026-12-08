/* Usage log: one tiny, append-only record each time a teacher starts a Class Pointer lesson, a teacher or student opens
   Class Activities, or a student opens a game. It saves ONLY who, when and which class: {tool, by, at, game?, s?}.
   No names, no content. Used by the owner-only School usage report (school-usage/).
   Path: b3UsageLog/<workspace>/<classId>/<pushId>   (rules: firebase-rules*.json, block "b3UsageLog").

   BEST EFFORT: record() never throws, never returns a rejected promise, never waits for anything the page needs,
   shows nothing to anyone, and gives up after 8 seconds. A failed write is simply not counted. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.B3UsageLog = factory(root);
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (root) {
  'use strict';

  var TOOLS = ['class-pointer', 'class-pointer-end', 'class-activities', 'game'];
  /* What a lesson can have used (codes saved in the lesson's end record, field f). Must match school-usage-report/core.js. */
  var FEATURES = ['wb', 'sl', 'sc', 'sp', 'po', 'gr', 'lk'];
  /* Student tools that count as "games" for the report (data-game-id of the page). Everything else a student opens is
     counted by Activity History or is not a game. */
  var GAME_IDS = ['game-show', 'multiplayer-center', 'kodesh-construct', 'gematria'];
  var THROTTLE_MS = 5 * 60 * 1000; /* the same person opening the same thing again within 5 minutes counts once */
  var TIMEOUT_MS = 8000;
  var seen = {};

  function validId(v) { return typeof v === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(v); }
  function isGame(gameId) { return GAME_IDS.indexOf(String(gameId || '')) !== -1; }

  /* The record that is saved (pure; tested). Returns null when something is missing, so nothing is written. */
  function buildEvent(o) {
    if (!o || TOOLS.indexOf(o.tool) === -1 || !validId(o.classId) || !validId(o.by)) return null;
    var ev = { tool: o.tool, by: o.by, at: { '.sv': 'timestamp' } };
    if (o.tool === 'game') {
      if (!validId(o.game) || String(o.game).length > 40) return null;
      ev.game = o.game;
    }
    if (o.tool === 'class-pointer-end') {
      /* The summary of ONE lesson, saved when it ends: s = lesson id (same as its start record), st = start time (ms),
         n = how many different boys joined (a number only, never who), f = features used (codes only). */
      if (o.session == null || !(Number(o.start) > 0)) return null;
      ev.st = Math.round(Number(o.start));
      ev.n = Math.max(0, Math.min(999, Math.round(Number(o.joined) || 0)));
      ev.f = (Array.isArray(o.features) ? o.features : []).filter(function (c, i, a) { return FEATURES.indexOf(c) !== -1 && a.indexOf(c) === i; }).join(',');
    }
    if (o.session != null) {
      if (!validId(String(o.session)) || String(o.session).length > 24) return null;
      ev.s = String(o.session);
    }
    return ev;
  }

  function databaseUrl(o) {
    var w = root.window || root, loc = root.location || {};
    var cfg = w.B3_STAGING_FIREBASE_CONFIG || {};
    var staging = loc.hostname === 'fun-torah-tools-staging.web.app' || loc.hostname === 'fun-torah-tools-staging.firebaseapp.com' || cfg.projectId === 'fun-torah-tools-staging';
    var base = staging
      ? String(cfg.databaseURL || (w.B3_FIREBASE_CONFIG && w.B3_FIREBASE_CONFIG.databaseURL) || 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com')
      : String((w.B3_FIREBASE_CONFIG && w.B3_FIREBASE_CONFIG.databaseURL) || 'https://b3-games-default-rtdb.firebaseio.com');
    var ns = '';
    try { var u = new URL(base); ns = u.searchParams.get('ns') || ''; u.search = ''; base = u.href; } catch (e) { /* keep base */ }
    return { base: base.replace(/\/+$/, ''), ns: (o && o.ns) || ns };
  }

  function workspaceId(o) {
    if (o && validId(o.workspaceId)) return o.workspaceId;
    var w = root.window || root, id = '';
    try { id = (w.B3_APP_CONTEXT && w.B3_APP_CONTEXT.workspaceId) || w.B3_WORKSPACE_ID || (root.sessionStorage && root.sessionStorage.getItem('b3Games_workspaceId')) || ''; } catch (e) { /* storage blocked */ }
    return validId(id) ? id : 'b3-2026';
  }

  function throttled(key) {
    var now = Date.now();
    if (seen[key] && now - seen[key] < THROTTLE_MS) return true;
    try {
      var s = root.sessionStorage, raw = s && s.getItem('b3UsageLog:' + key);
      if (raw && now - Number(raw) < THROTTLE_MS) { seen[key] = now; return true; }
      if (s) s.setItem('b3UsageLog:' + key, String(now));
    } catch (e) { /* storage blocked: the in-memory check above still applies */ }
    seen[key] = now;
    return false;
  }

  /* o: {tool, classId, by, game?, session?, workspaceId?, ns?}. Fire and forget. */
  function record(o) {
    try {
      var ev = buildEvent(o);
      if (!ev) return Promise.resolve(false);
      if (throttled([o.tool, o.classId, o.by, o.game || '', o.session || ''].join(':'))) return Promise.resolve(false);
      var w = root.window || root;
      var auth = w.firebase && w.firebase.auth && w.firebase.auth();
      var user = auth && auth.currentUser;
      if (!user || typeof user.getIdToken !== 'function' || typeof root.fetch !== 'function') return Promise.resolve(false);
      return Promise.resolve(user.getIdToken()).then(function (token) {
        var db = databaseUrl(o);
        var url = db.base + '/b3UsageLog/' + encodeURIComponent(workspaceId(o)) + '/' + encodeURIComponent(o.classId) + '.json?auth=' + encodeURIComponent(token) + (db.ns ? '&ns=' + encodeURIComponent(db.ns) : '');
        var ctl = typeof AbortController === 'function' ? new AbortController() : null;
        var timer = setTimeout(function () { try { if (ctl) ctl.abort(); } catch (e) { /* nothing to do */ } }, TIMEOUT_MS);
        return root.fetch(url, { method: 'POST', body: JSON.stringify(ev), keepalive: true, signal: ctl ? ctl.signal : undefined })
          .then(function (res) { clearTimeout(timer); return !!(res && res.ok); }, function () { clearTimeout(timer); return false; });
      }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  /* One lesson's summary, collected while it runs and sent once when it ends. Everything is best effort and in memory only.
     begin({classId, by, session, workspaceId}) at the start, mark('po') the first time a feature is used, join(id) for each boy who
     connects (only the COUNT is saved), finish() when the lesson ends (also safe to call twice: only the first sends). */
  var lesson = null;
  function begin(o) {
    try {
      if (!o || !validId(o.classId) || !validId(o.by) || o.session == null) { lesson = null; return; }
      lesson = { o: o, start: Date.now(), features: {}, boys: {}, sent: false };
    } catch (e) { lesson = null; }
  }
  function mark(code) { try { if (lesson && FEATURES.indexOf(code) !== -1) lesson.features[code] = 1; } catch (e) { /* ignore */ } }
  function join(id) { try { if (lesson && id != null && String(id)) lesson.boys[String(id)] = 1; } catch (e) { /* ignore */ } }
  function summary() { return lesson ? { start: lesson.start, joined: Object.keys(lesson.boys).length, features: FEATURES.filter(function (c) { return lesson.features[c]; }) } : null; }
  function finish() {
    try {
      var l = lesson; if (!l || l.sent) return Promise.resolve(false);
      l.sent = true; lesson = null;
      return record({ tool: 'class-pointer-end', classId: l.o.classId, by: l.o.by, session: l.o.session, workspaceId: l.o.workspaceId, ns: l.o.ns, start: l.start,
        joined: Object.keys(l.boys).length, features: FEATURES.filter(function (c) { return l.features[c]; }) });
    } catch (e) { return Promise.resolve(false); }
  }

  return { begin: begin, mark: mark, join: join, finish: finish, summary: summary, FEATURES: FEATURES, record: record, buildEvent: buildEvent, isGame: isGame, GAME_IDS: GAME_IDS, TOOLS: TOOLS, validId: validId };
});
