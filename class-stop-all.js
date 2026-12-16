/* Stop everything for this class (owner, 15 Dec 2026: B5 ET Morning could not get out of an Interactive the teacher had deleted).
 * Ends, for ONE class, whatever is holding its boys: every open Class Pointer lesson (with its Interactive, whiteboard, PDF, screen),
 * Follow the Teacher, and Follow me in a lab tool. Locks and "What can the boys use?" are never touched.
 *
 * How, with the permissions a class's teacher already has (no rule and no server change):
 *   1. every lesson record of the class gets createdAt 1, so it is "over 4 hours old": every boy's page, and the server, stop
 *      counting it as a lesson at once. The record is not deleted, because a lesson page that is still open somewhere writes a missing
 *      record back (see restoreSession in dashboard-session.js); an expired one it leaves alone.
 *   2. Follow the Teacher is set to "independent" (its own off state).
 *   3. access/stopAll gets the time. Open teacher pages of the class, on any computer, watch it (watch) and end what they run.
 * Works in the browser (window.B3StopAll) and in the unit tests (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(null);
  else root.B3StopAll = factory(root);
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  var ID = /^[A-Za-z0-9_-]{1,100}$/;
  function base(ws, classId) {
    if (!ID.test(String(ws || '')) || !ID.test(String(classId || ''))) throw new Error('Choose a class first.');
    return 'b3Games/workspaces/' + ws + '/classes/' + classId;
  }
  // -> { lessons, follow }: how many lesson records were ended, and whether Follow the Teacher was on. Each part is tried even when
  // another one is refused (a class without Class Pointer refuses its lesson list); the first refusal is then reported.
  async function run(db, ws, classId, timestamp) {
    var at = base(ws, classId), done = { lessons: 0, follow: false }, failed = null;
    async function part(fn) { try { await fn(); } catch (e) { failed = failed || e; } }
    await part(async function () {
      var rows = (await db.ref(at + '/classPointerSessions').once('value')).val() || {};
      await Promise.all(Object.keys(rows).map(async function (key) {
        var row = rows[key], ref = db.ref(at + '/classPointerSessions/' + key);
        // A leftover that is not a whole lesson record cannot be updated (the rules refuse it): remove it.
        if (!row || typeof row !== 'object' || row.roomId !== key) await ref.remove(); else await ref.update({ createdAt: 1 });
        done.lessons += 1;
      }));
    });
    await part(async function () {
      var ref = db.ref(at + '/access/followTeacher'), row = (await ref.once('value')).val();
      if (!row || row.mode === 'independent') return;
      await ref.update({ mode: 'independent', destination: null, subdestination: null, revision: 'stop-' + Date.now() });
      done.follow = true;
    });
    await part(function () { return db.ref(at + '/access/stopAll').set(timestamp); });
    if (failed) throw failed;
    return done;
  }
  // Calls back each time Stop everything is pressed for the class while this page is open. The value found first is old news.
  function watch(db, ws, classId, cb) {
    var ref = db.ref(base(ws, classId) + '/access/stopAll'), first = true, last = null;
    var fn = function (snap) {
      var v = snap.val(), news = !first && v != null && v !== last;
      first = false; last = v;
      if (news) cb();
    };
    ref.on('value', fn, function () { /* not allowed here: the expired lesson record still frees the boys */ });
    return function () { ref.off('value', fn); };
  }
  // The button: ask, stop, say what happened.
  async function press(classId, className) {
    var firebase = root.firebase, ws = (root.B3_APP_CONTEXT && root.B3_APP_CONTEXT.workspaceId) || 'b3-2026', name = className || classId;
    if (!root.confirm('Stop everything for ' + name + '?\n\nThis ends the Class Pointer lesson and anything the boys are being shown or kept on, also from another computer. Locks stay as they are.')) return false;
    try {
      await run(firebase.database(), ws, classId, firebase.database.ServerValue.TIMESTAMP);
      root.alert('Stopped. The boys in ' + name + ' are free.\n\nIf a boy still sees it, he should refresh his page.');
      return true;
    } catch (e) {
      root.alert('Not everything could be stopped for ' + name + '. Check your connection and sign-in, then try again.');
      return false;
    }
  }
  return { run: run, watch: watch, press: press };
});
