/* shakla/index.html: goes on to Rabbi Litvin's separate site once the shared gate (game-gate.js) has let this person in.
 * The gate hides the page with #b3-gate-hide-style until its first answer and covers it with #b3-gate-overlay while it is closed,
 * locked or still checking: neither is there only when the answer is "open". No gate at all means stay here. */
(function (root) {
  'use strict';
  function decide(doc, win) {
    if (!win.B3GameGate || !win.B3HomeToolRegistry) return 'wait';
    if (doc.getElementById('b3-gate-hide-style') || doc.getElementById('b3-gate-overlay')) return 'wait';
    var classId = new URLSearchParams(win.location.search).get('class') || '';
    try { classId = classId || win.sessionStorage.getItem('b3Games_studentClass') || ''; } catch (e) { /* no storage: not his class */ }
    return win.B3HomeToolRegistry.classHasTile('lab-shaklavtarya', classId) ? 'go' : 'other-class';
  }
  if (typeof module === 'object' && module.exports) { module.exports = { decide: decide }; return; }
  var timer = setInterval(function () {
    var answer = decide(document, root);
    if (answer === 'wait') return;
    clearInterval(timer);
    if (answer === 'go') { root.location.replace(root.B3HomeToolRegistry.SHAKLA_SITE); return; }
    document.getElementById('msg').textContent = 'This tool is only for B5 ET Morning.';
    document.getElementById('home').hidden = false;
  }, 100);
})(typeof window !== 'undefined' ? window : globalThis);
