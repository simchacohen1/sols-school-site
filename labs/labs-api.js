/* Teacher Labs: shared helpers for the lab pages. Everything goes through the teacherLabs server function (it checks the
 * sign-in, the builder, the class and the 🔒 panel). Text from the server is always shown as text, never as HTML. */
(function () {
  'use strict';
  var URL_ = 'https://us-central1-b3-games.cloudfunctions.net/teacherLabs';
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
  function call(body) {
    return waitForUser().then(function (user) {
      if (!user) { var e = new Error('Please sign in first.'); e.status = 401; throw e; }
      return user.getIdToken();
    }).then(function (token) {
      return fetch(URL_, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) })
        .catch(function () { throw new Error('No internet connection. Please try again.'); });
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        if (!response.ok) { var err = new Error(data.error || 'Lab tools could not be opened.'); err.status = response.status; throw err; }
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
  var LAB = /^[a-z0-9][a-z0-9-]{0,23}$/, TOOL = /^lb_[a-z0-9]{16}$/;
  // The lab's address: sols.tools/labs/<lab> (the 404 page sends that here as ?lab=<lab>).
  function labUrl(lab) { return '/labs/?lab=' + encodeURIComponent(lab); }
  window.B3Labs = { call: call, el: el, waitForUser: waitForUser, LAB: LAB, TOOL: TOOL, labUrl: labUrl };
})();
