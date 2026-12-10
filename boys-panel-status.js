/*
 * The small status next to the "What can the boys use?" button ("3 open" / "All closed").
 * Shared by the teacher quick bar (every teacher page, Teacher Home, Class Pointer). The open/closed rule itself is
 * arcade-open-policy.js (the same rule the student gate and the server use); this file only counts and listens.
 */
(function (root) {
  'use strict';
  // state: { gamesLocked, itemAccess, school } as stored for the class. Returns { open, total, text }.
  function summarize(policy, state, now) {
    var ids = ((policy && policy.ITEMS) || []).filter(function (item) { return !item.exempt; }).map(function (item) { return item.id; });
    var open = ids.filter(function (id) { return policy.evaluate(state || {}, id, now || Date.now()).open; }).length;
    var text = open ? open + ' open' : 'All closed';
    return { open: open, total: ids.length, text: text };
  }
  // Every tool and game with its open/closed answer, for the read-only view in a teacher preview ("View as teacher").
  function describe(policy, state, now) {
    return ((policy && policy.ITEMS) || []).filter(function (item) { return !item.exempt; }).map(function (item) {
      var tool = item.group !== 'game' && !item.category;
      var section = tool ? 'tool' : policy.groupOf(item.id, (state || {}).groups || {}, ((state || {}).itemAccess || {}).group);
      return { id: item.id, name: item.name || item.id, section: section, open: !!policy.evaluate(state || {}, item.id, now || Date.now()).open };
    });
  }
  // Listens to the class's lock state (the same three places the Multiplayer Center panel reads) and calls cb(summary).
  // Returns a function that stops listening. A failed read leaves the last status in place.
  function watch(db, policy, workspace, classId, cb) {
    var state = {}, refs = [], timer = 0, any = false;
    var classPath = 'multiplayerCenter/workspaces/' + workspace + '/classes/' + classId;
    function emit() { if (any) cb(summarize(policy, state, Date.now()), describe(policy, state, Date.now())); }
    function listen(path, apply) {
      var ref = db.ref(path);
      var fn = ref.on('value', function (snap) { apply(snap.val()); any = true; emit(); }, function () {});
      refs.push(function () { ref.off('value', fn); });
    }
    listen(classPath + '/gamesLocked', function (v) { state.gamesLocked = v; });
    listen(classPath + '/itemAccess', function (v) { state.itemAccess = v; });
    listen('multiplayerCenter/workspaces/' + workspace + '/gameGroups', function (v) { state.groups = v || {}; });
    listen('multiplayerCenter/workspaces/' + workspace + '/schoolDefaults', function (v) { state.school = v || {}; });
    timer = setInterval(emit, 15000); // a timed opening ends by itself
    return function () { refs.forEach(function (stop) { stop(); }); clearInterval(timer); };
  }
  var api = { summarize: summarize, describe: describe, watch: watch };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.B3BoysPanelStatus = api;
})(typeof window !== 'undefined' ? window : globalThis);
