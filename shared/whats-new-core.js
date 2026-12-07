/* "What's new" for teachers: the small pure logic shared by the page, the teacher-home link and the tests.
 * The text lives in shared/whats-new.json (one file, newest week first). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.B3WhatsNew = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var SEEN_KEY = 'b3-whats-new-seen';

  function weeks(data) {
    return data && Array.isArray(data.weeks) ? data.weeks.filter(function (w) { return w && Array.isArray(w.groups); }) : [];
  }
  // A short fingerprint of the newest week. It changes when the newest week is replaced or a line is added to it,
  // so a teacher who already read this week sees the dot again when something new is added.
  function signature(data) {
    var w = weeks(data)[0];
    if (!w) return '';
    var n = 0, chars = 0;
    w.groups.forEach(function (g) {
      (g.items || []).forEach(function (t) { n++; chars += String(t).length; });
    });
    return [w.id, n, chars].join(':');
  }
  function hasUnseen(data, seen) {
    var sig = signature(data);
    return !!sig && seen !== sig;
  }
  function readSeen(storage) {
    try { return (storage || localStorage).getItem(SEEN_KEY) || ''; } catch (e) { return ''; }
  }
  function markSeen(data, storage) {
    try { (storage || localStorage).setItem(SEEN_KEY, signature(data)); } catch (e) { /* private mode: the dot just stays */ }
  }
  // Problems with the file (used by the tests so a bad edit cannot ship): [] means fine.
  function problems(data) {
    var out = [], ws = data && data.weeks;
    if (!Array.isArray(ws) || !ws.length) return ['no weeks'];
    var seenIds = {};
    ws.forEach(function (w, i) {
      if (!w || !/^\d{4}-\d{2}-\d{2}$/.test(w.id || '')) out.push('week ' + i + ': id must be a date (YYYY-MM-DD)');
      if (w && seenIds[w.id]) out.push('duplicate week ' + w.id);
      if (w) seenIds[w.id] = true;
      if (i > 0 && ws[i - 1] && w && String(w.id) >= String(ws[i - 1].id)) out.push('week ' + (w && w.id) + ' is not older than the one above it (newest first)');
      if (!w || !String(w.label || '').trim()) out.push('week ' + i + ': needs a label');
      if (!w || !Array.isArray(w.groups) || !w.groups.length) { out.push('week ' + i + ': needs groups'); return; }
      w.groups.forEach(function (g, j) {
        if (!g || !String(g.title || '').trim()) out.push('week ' + i + ' group ' + j + ': needs a title');
        if (!g || !Array.isArray(g.items) || !g.items.length) out.push('week ' + i + ' group ' + j + ': needs at least one line');
        else g.items.forEach(function (t, k) { if (typeof t !== 'string' || !t.trim()) out.push('week ' + i + ' group ' + j + ' line ' + k + ': empty'); });
      });
    });
    return out;
  }
  return { SEEN_KEY: SEEN_KEY, weeks: weeks, signature: signature, hasUnseen: hasUnseen, readSeen: readSeen, markSeen: markSeen, problems: problems };
});
