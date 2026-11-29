'use strict';
/* Marks graded pieces as opened when the student views them in the tool itself (Posuk Practice, Rashi), so the red badge on the
   home page clears. Same storage as grade-alerts.js: posukPractice/students/<id>/gradeAlerts/<key> with this device as a fallback. */
(function () {
  if (window.B3GradeSeen) return;
  function studentId() { try { return sessionStorage.getItem('b3Games_studentId') || ''; } catch (e) { return ''; } }
  // records: [{ key, value }] from B3GradeAlerts.posukSeen / rashiSeen. Writes only what is not already marked opened.
  async function markOpened(id, records) {
    records = (records || []).filter(Boolean);
    if (!id || !records.length) return;
    var lk = 'b3GradeAlerts:' + id, local = {};
    try { local = JSON.parse(localStorage.getItem(lk) || '{}') || {}; } catch (e) {}
    var remote = {}, d = null;
    try { d = window.firebase && firebase.apps.length ? firebase.database() : null; } catch (e) {}
    if (d) { try { remote = (await d.ref('posukPractice/students/' + id + '/gradeAlerts').once('value')).val() || {}; } catch (e) {} }
    records.forEach(function (r) {
      var have = remote[r.key] || local[r.key];
      if (have && have.sig === r.value.sig && have.viewed) return;
      local[r.key] = r.value;
      if (d) d.ref('posukPractice/students/' + id + '/gradeAlerts/' + r.key).set(r.value).catch(function () {});
    });
    try { localStorage.setItem(lk, JSON.stringify(local)); } catch (e) {}
  }
  window.B3GradeSeen = { markOpened: markOpened, studentId: studentId };
})();
