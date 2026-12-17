/*
 * The small status next to the "What can the boys use?" button ("3 open" / "All closed").
 * Shared by the teacher quick bar (every teacher page, Teacher Home, Class Pointer). The open/closed rule itself is
 * arcade-open-policy.js (the same rule the student gate and the server use); this file only counts and listens.
 */
(function (root) {
  'use strict';
  // The school's clock (school-clock.js, the server's time), never this computer's own clock.
  function schoolNow() { return root.B3SchoolClock ? root.B3SchoolClock.now() : new Date().getTime(); }
  // Teacher Labs tools are not in ITEMS (each class has its own): they are the lab-… ids the 🔒 switch wrote for this class.
  // Deleting a tool clears its entries (server), so only tools that still exist are counted.
  function labIds(policy, state) {
    if (!policy || typeof policy.isLabItem !== 'function') return [];
    var access = (state && state.itemAccess) || {}, seen = {};
    ['openUntil', 'closedUntil', 'defaultOn'].forEach(function (k) {
      var m = access[k];
      if (m && typeof m === 'object') Object.keys(m).forEach(function (id) { if (policy.isLabItem(id)) seen[id] = true; });
    });
    return Object.keys(seen);
  }
  // The items a teacher sees: all of them, except tools the owner hid from everyone (siteSettings.games.<id> = false).
  function shownItems(policy, state) {
    var games = (state && state.schoolTools) || {};
    return ((policy && policy.ITEMS) || []).filter(function (item) { return !item.exempt && games[item.id] !== false; });
  }
  // state: { gamesLocked, itemAccess, school, schoolTools } as stored for the class. Returns { open, total, text }.
  function summarize(policy, state, now) {
    var ids = shownItems(policy, state).map(function (item) { return item.id; });
    ids = ids.concat(labIds(policy, state));
    var open = ids.filter(function (id) { return policy.evaluate(state || {}, id, now || schoolNow()).open; }).length;
    var text = open ? open + ' open' : 'All closed';
    return { open: open, total: ids.length, text: text };
  }
  // Every tool and game with its open/closed answer, for the read-only view in a teacher preview ("View as teacher").
  function describe(policy, state, now) {
    return shownItems(policy, state).map(function (item) {
      var tool = item.group !== 'game' && !item.category;
      var section = tool ? 'tool' : policy.groupOf(item.id, (state || {}).groups || {}, ((state || {}).itemAccess || {}).group);
      return { id: item.id, name: item.name || item.id, section: section, open: !!policy.evaluate(state || {}, item.id, now || schoolNow()).open };
    });
  }
  // Listens to the class's lock state (the same three places the Multiplayer Center panel reads) and calls cb(summary).
  // Returns a function that stops listening. A failed read leaves the last status in place.
  // Nothing is reported until ALL the places have answered once (a failed read counts as answered), so a half-loaded state
  // can never flash "All closed" before the real count (no-flash rule).
  function watch(db, policy, workspace, classId, cb) {
    var state = {}, refs = [], timer = 0, any = false, waiting = 5;   // one per listen() below
    var classPath = 'multiplayerCenter/workspaces/' + workspace + '/classes/' + classId;
    function emit() { if (any) cb(summarize(policy, state, schoolNow()), describe(policy, state, schoolNow())); }
    function listen(path, apply) {
      var ref = db.ref(path);
      var answered = false;
      function answer() { if (!answered) { answered = true; waiting -= 1; if (waiting <= 0) any = true; } }
      var fn = ref.on('value', function (snap) { apply(snap.val()); answer(); emit(); }, function () { answer(); emit(); });
      refs.push(function () { ref.off('value', fn); });
    }
    listen(classPath + '/gamesLocked', function (v) { state.gamesLocked = v; });
    listen(classPath + '/itemAccess', function (v) { state.itemAccess = v; });
    listen('multiplayerCenter/workspaces/' + workspace + '/gameGroups', function (v) { state.groups = v || {}; });
    listen('multiplayerCenter/workspaces/' + workspace + '/schoolDefaults', function (v) { state.school = v || {}; });
    listen('b3Games/siteSettings/games', function (v) { state.schoolTools = v || {}; });
    timer = setInterval(emit, 15000); // a timed opening ends by itself
    return function () { refs.forEach(function (stop) { stop(); }); clearInterval(timer); };
  }
  var api = { summarize: summarize, describe: describe, watch: watch, labIds: labIds };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.B3BoysPanelStatus = api;
})(typeof window !== 'undefined' ? window : globalThis);
