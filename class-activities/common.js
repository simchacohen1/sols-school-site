/* Class Activities: shared helpers for the student, viewer and teacher pages.
 * Everything goes through the classActivities server function (it checks the sign-in, the class and the locks).
 * Text from the server is always shown as text (textContent), never as HTML. */
(function () {
  'use strict';
  var URL_ = 'https://us-central1-b3-games.cloudfunctions.net/classActivities';

  // Pages that did not start Firebase themselves (the teacher page) start it with the site's settings.
  try { if (window.firebase && !firebase.apps.length && window.B3_FIREBASE_CONFIG) firebase.initializeApp(window.B3_FIREBASE_CONFIG); } catch (e) { /* the call below reports it */ }

  function waitForUser() {
    return new Promise(function (resolve) {
      var auth = window.firebase && firebase.auth && firebase.auth();
      if (!auth) { resolve(null); return; }
      if (auth.currentUser) { resolve(auth.currentUser); return; }
      var done = false;
      var off = auth.onAuthStateChanged(function (u) { if (u && !done) { done = true; off(); resolve(u); } });
      setTimeout(function () { if (!done) { done = true; off(); resolve(auth.currentUser || null); } }, 6000);
    });
  }

  // leaving: the page may be closing, so the browser must finish sending even after it is gone (small messages only).
  function call(body, leaving) {
    return waitForUser().then(function (user) {
      if (!user) throw Object.assign(new Error('Please sign in first.'), { reason: 'signed_out' });
      return user.getIdToken();
    }).then(function (token) {
      return fetch(URL_, { method: 'POST', cache: 'no-store', keepalive: leaving === true, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) })
        .catch(function () { throw new Error('No internet connection. Please try again.'); });
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (!response.ok) { var err = new Error(data.error || 'Class Activities could not be opened.'); err.status = response.status; if (typeof data.reason === 'string') err.reason = data.reason; throw err; }
        return data;
      });
    });
  }

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'class') node.className = attrs[k]; else node.setAttribute(k, attrs[k]); });
    if (text != null) node.textContent = text;
    return node;
  }

  window.ClassActivitiesApi = { call: call, el: el, waitForUser: waitForUser };
})();
