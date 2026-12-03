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
  // What he has already seen: { store: {<key>: {sig, shown, viewed, at}}, since: ms }. Same storage as the home page (newest note wins).
  async function readStore(id) {
    var local = {}, remote = {}, d = null;
    try { local = JSON.parse(localStorage.getItem('b3GradeAlerts:' + id) || '{}') || {}; } catch (e) {}
    try { d = window.firebase && firebase.apps.length ? firebase.database() : null; } catch (e) {}
    if (d) { try { remote = (await d.ref('posukPractice/students/' + id + '/gradeAlerts').once('value')).val() || {}; } catch (e) {} }
    var store = {};
    Object.keys(local).concat(Object.keys(remote)).forEach(function (k) {
      if (k === '_since') return;
      var a = local[k], b = remote[k];
      store[k] = !a ? b : !b ? a : (Number(b.at) || 0) >= (Number(a.at) || 0) ? b : a;
    });
    var since = Number(remote._since) || Number(local._since) || 0;
    return { store: store, since: since };
  }
  window.B3GradeSeen = { markOpened: markOpened, studentId: studentId, readStore: readStore };
})();
