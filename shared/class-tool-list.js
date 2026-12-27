/*
 * "Tools this class has" while the new lock is on (admin.html, part=tools): the words beside each tool.
 * The owner's plan (17 Dec 2026): a class's tool switches are "no longer a lock. They become the owner's list of what appears on a
 * teacher's page." So a tool that is off here can still be OPEN for the boys, and "Disabled" would say the opposite. The page says
 * "On the list" / "Not on the list" and, beside it, what the boys really have right now (the server's answer, oneLockStatus).
 * Words only: nothing here opens, closes or saves anything.
 *
 * SERVER_NEEDS: tools whose server or database still refuses the boys' work when the class's switch is off, whatever is open.
 * tests/class-tool-list.test.cjs checks each of them against the server code.
 */
(function (root) {
  'use strict';
  var SERVER_NEEDS = ['homework', 'weekly-quiz', 'halacha', 'student-rewards', 'class-pointer', 'multiplayer-center',
    'posuk-practice-scroll', 'shorashim', 'rashi-letters', 'chayus-meter', 'chazara'];
  var GALLERY = ['gallery', 'tag', 'class-gallery'];
  function own(m, k) { return !!m && Object.prototype.hasOwnProperty.call(m, k) && m[k] === true; }
  function isOn(grants, tool) { return (GALLERY.indexOf(tool) >= 0 ? GALLERY : [tool]).some(function (id) { return own(grants, id); }); }
  // The lock's items that go with this switch (all Arcade games go with "multiplayer-center"). [] = the lock does not know this tool.
  function itemsOf(tool, policy, switches) {
    if (tool === 'class-pointer') return ['class-pointer'];
    return policy.ITEMS.filter(function (i) { return !policy.isTeacherOnly(i.id) && switches.switchesOf(i.id, policy).indexOf(tool) >= 0; }).map(function (i) { return i.id; });
  }
  // o = { tool, on (this row's own switch), grants, state (oneLockStatus, or null while it is not known), policy, switches }
  // -> { button, boys, warn }.
  function words(o) {
    if (o.state && o.state.ready && o.state.on !== true) return { button: o.on ? '✅ Enabled' : '⛔ Disabled', boys: '', warn: false };   // the old lock: there the switch does close the tool
    var out = { button: o.on ? '✅ On the list' : '➖ Not on the list', boys: '', warn: false };
    if (!o.state || !o.state.ready) return out;
    var items = itemsOf(o.tool, o.policy, o.switches), open = items.filter(function (id) { return id === 'class-pointer' || (o.state.open || []).indexOf(id) >= 0; });
    if (!items.length) return out;
    var part = open.length && open.length < items.length ? ' (' + open.length + ' of ' + items.length + ')' : '';
    out.boys = open.length ? 'Boys: open right now' + part : 'Boys: closed right now';
    if (open.length && !isOn(o.grants, o.tool)) {
      if (SERVER_NEEDS.indexOf(o.tool) >= 0) { out.warn = true; out.boys += ', but it may not work or save for them until it is on the list'; }
      else out.boys += '. This list does not close it';
    }
    return out;
  }
  var api = { words: words, itemsOf: itemsOf, isOn: isOn, SERVER_NEEDS: SERVER_NEEDS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.B3ClassToolList = api;
})(typeof window !== 'undefined' ? window : globalThis);
