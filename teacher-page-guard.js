'use strict';
/* Teacher page guard (security fix, 2026-12-09).
   A teacher page used to trust a link flag (?dashboard=teacher, ?teacher=1). A signed-in STUDENT who typed that
   into the address bar got the teacher screen. This guard makes the page wait for the server-checked answer from
   B3SiteSettings (it reads the teacher/admin records under the database rules) and:
     - signed-in teacher or admin  -> show the page
     - nobody signed in            -> show the page only if data-signed-out="show" (the dashboard, which just offers the
                                      teacher sign-in button); otherwise send them home
     - a student's browser tab (the student sign-in marker is present) or any other signed-in account
       (a teacher acting as a student, an unassigned account) -> send them home.
   Add to a page's <head> as: <script src="../teacher-page-guard.js" data-when="dashboard=teacher"></script>
   data-when (optional) = a query "name=value" that makes this page a teacher page; without it the guard always runs.
   Fail closed: if the answer never arrives the page stays hidden, then the visitor is sent home. */
(function (root) {
  // 'allow' | 'signin' | 'deny'
  function decide(user, authorized, access, opts) {
    opts = opts || {};
    if (opts.studentTab) return 'deny';
    if (!user) return opts.signedOutShow ? 'signin' : 'deny';
    if (authorized === true && access && (access.role === 'admin' || access.role === 'teacher')) return 'allow';
    return 'deny';
  }
  // Firebase-direct mode (data-mode="firebase") for pages that do not load B3SiteSettings. The answer comes from the
  // signed-in account's own token and the same database records B3SiteSettings reads (readable by any signed-in user):
  // allow the owner (verified email), an active admin record, or an active teacher record of the workspace.
  var OWNER_EMAIL = 'simcha5770@gmail.com';   // same constant as site-settings.js (BOOTSTRAP_ADMIN_EMAIL)
  function decideFirebase(user, claims, adminRecord, teacherRecord, opts) {
    opts = opts || {};
    if (opts.studentTab) return 'deny';
    if (!user) return opts.signedOutShow ? 'signin' : 'deny';
    claims = claims || {};
    if (claims.b3StudentId || claims.b3ClassId) return 'deny';                      // a student's sign-in token
    if (claims.email_verified === true && String(claims.email || '').toLowerCase() === OWNER_EMAIL) return 'allow';
    if (adminRecord && adminRecord.active !== false) return 'allow';
    if (teacherRecord && teacherRecord.active === true) return 'allow';
    return 'deny';
  }
  if (typeof module === 'object' && module.exports) module.exports = { decide: decide, decideFirebase: decideFirebase };
  if (!root.document || !root.location) return;
  var script = root.document.currentScript;
  var when = script && script.getAttribute('data-when');
  if (when) {
    var pair = when.split('=');
    if (new URL(root.location.href).searchParams.get(pair[0]) !== pair[1]) return;
  }
  var home = new URL(script && script.getAttribute('data-home') || '../index.html', script && script.src || root.location.href).href;
  var html = root.document.documentElement;
  var style = root.document.createElement('style');
  style.id = 'b3TeacherGuardStyle';
  style.textContent = 'html.b3-teacher-pending body{visibility:hidden!important}';
  (root.document.head || html).appendChild(style);
  html.classList.add('b3-teacher-pending');
  var signedOutShow = script && script.getAttribute('data-signed-out') === 'show';
  function studentTab() {
    try {
      var ss = root.sessionStorage;
      return !!(ss.getItem('b3Games_studentId') || ss.getItem('b3ActingAsStudent') || ss.getItem('b3Games_classPin'));
    } catch (_) { return false; }
  }
  root.B3TeacherGuard = { state: 'pending' };
  var done = false;
  function finish(result) {
    if (done && result !== 'deny') return;
    if (result === 'deny') {
      done = true;
      root.B3TeacherGuard.state = 'denied';
      try { root.stop(); } catch (_) {}
      root.location.replace(home);
      return;
    }
    done = true;
    root.B3TeacherGuard.state = result;
    html.classList.remove('b3-teacher-pending');
    root.document.dispatchEvent(new Event('b3-teacher-guard-' + result));
  }
  var wired = false;
  var firebaseMode = script && script.getAttribute('data-mode') === 'firebase';
  var frameId = script && script.getAttribute('data-frame') || '';
  function wireFirebase() {
    if (wired) return true;
    var fb = root.firebase;
    if (!fb || !fb.apps || !fb.apps.length || typeof fb.auth !== 'function' || typeof fb.database !== 'function') return false;
    wired = true;
    var ws = (root.B3_APP_CONTEXT && root.B3_APP_CONTEXT.workspaceId) || 'b3-2026';
    fb.auth().onAuthStateChanged(function (user) {
      var opts = { studentTab: studentTab(), signedOutShow: signedOutShow };
      if (!user || opts.studentTab) { var r0 = decideFirebase(user, null, null, null, opts); if (r0 === 'deny') finish('deny'); else if (!done) finish(r0); return; }
      Promise.all([
        user.getIdTokenResult().then(function (t) { return t.claims; }),
        fb.database().ref('b3Games/admins/' + user.uid).once('value').then(function (x) { return x.val(); }, function () { return null; }),
        fb.database().ref('b3Games/workspaces/' + ws + '/teachers/' + user.uid).once('value').then(function (x) { return x.val(); }, function () { return null; })
      ]).then(function (v) {
        var result = decideFirebase(user, v[0], v[1], v[2], opts);
        if (result === 'deny') finish('deny'); else finish(result);
      }, function () { finish('deny'); });
    });
    return true;
  }
  function wire() {
    if (firebaseMode) return wireFirebase();
    if (wired) return true;
    var api = root.B3SiteSettings;
    // admin.html keeps B3SiteSettings in its content frame (data-frame="adminFrame"), not in its own window.
    if ((!api || typeof api.onAuthStateChanged !== 'function') && frameId) {
      try { var fr = root.document.getElementById(frameId); api = fr && fr.contentWindow && fr.contentWindow.B3SiteSettings; } catch (_) { api = null; }
    }
    if (!api || typeof api.onAuthStateChanged !== 'function') return false;
    wired = true;
    // Every change of who is signed in is checked, so a student signing in later (or another tab swapping
    // the account) is sent home too. Teachers are only ever let in; the page stays hidden until the first answer.
    api.onAuthStateChanged(function (user, authorized, access) {
      var result = decide(user, authorized, access, { studentTab: studentTab(), signedOutShow: signedOutShow });
      if (result === 'deny') finish('deny');
      else if (result === 'allow' || !done) finish(result);
    });
    return true;
  }
  if (studentTab()) { finish('deny'); return; }   // a student's tab never waits for the server answer
  var tries = 0;
  var timer = root.setInterval(function () {
    tries++;
    if (wire()) { root.clearInterval(timer); return; }
    if (tries > 200) { root.clearInterval(timer); finish('deny'); } // ~20 s and still no answer: fail closed
  }, 100);
})(typeof window !== 'undefined' ? window : globalThis);
