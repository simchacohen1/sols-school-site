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
  if (typeof module === 'object' && module.exports) module.exports = { decide: decide };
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
  function wire() {
    if (wired) return true;
    var api = root.B3SiteSettings;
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
