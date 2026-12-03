/*
 * The class the teacher picked for the whole site, readable by any teacher page
 * before the class gate has loaded (class-confirm-gate.js writes it: one choice,
 * remembered for the account on this browser). 'all' is not one class, so a page
 * that works on a single class gets the most recent single class instead.
 */
(function (root) {
  'use strict';
  var OK = /^[A-Za-z0-9_-]{1,100}$/;
  function read(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function get() {
    var uid = '';
    try { uid = root.firebase && root.firebase.auth && root.firebase.auth().currentUser && root.firebase.auth().currentUser.uid || ''; } catch (e) {}
    var v = (uid && read('b3TeacherClass:' + uid)) || read('b3TeacherClass:*');
    if (v === 'all') v = (uid && read('b3TeacherClassLast:' + uid)) || read('b3TeacherClassLast:*');
    return OK.test(v) ? v : '';
  }
  root.B3SiteClass = { get: get };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.B3SiteClass;
})(typeof window === 'undefined' ? globalThis : window);
