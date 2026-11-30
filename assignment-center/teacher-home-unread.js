/* Teacher Home: a small count of unread student messages on the Homework & Assignments card.
 * Reads only the unread number from the Homework Portal (dmUnread). Does nothing when signed out,
 * when the portal is not reachable, or on any site other than the live and staging sites. */
(function () {
  'use strict';
  var host = location.hostname.toLowerCase();
  var projectId = window.B3_FIREBASE_CONFIG && window.B3_FIREBASE_CONFIG.projectId;
  // The project always comes from this page's own Firebase config, so staging pages talk to staging and live pages to live.
  var knownHost = ['sols.tools', 'www.sols.tools', 'simchacohen1.github.io'].indexOf(host) !== -1 || /^fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(host);
  if (!knownHost || !projectId) return;
  var API = 'https://us-central1-' + projectId + '.cloudfunctions.net/homeworkPortal';
  var POLL_MS = 60000, last = 0, timer = 0;

  function paint(n) {
    last = n;
    var cards = document.querySelectorAll('#homeworkCenterCard, a[href*="assignment-center/teacher.html"].teacher-tool-card');
    Array.prototype.forEach.call(cards, function (card) {
      var b = card.querySelector(':scope > .b3-hw-unread');
      if (!n) { if (b) b.remove(); return; }
      if (!b) {
        b = document.createElement('span'); b.className = 'b3-hw-unread';
        b.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:22px;padding:0 7px;margin-left:8px;border-radius:999px;background:#25a55f;color:#fff;font:800 13px Arial,sans-serif';
        card.appendChild(b);
      }
      b.textContent = String(n);
      b.setAttribute('aria-label', n + ' unread student ' + (n === 1 ? 'message' : 'messages'));
      b.title = n + ' unread student ' + (n === 1 ? 'message' : 'messages');
    });
  }
  async function check(user) {
    try {
      var token = await user.getIdToken();
      var res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ action: 'dmUnread' }) });
      var data = await res.json().catch(function () { return {}; });
      if (res.ok) paint(Math.max(0, Number(data.unread) || 0));
    } catch (e) { /* the card simply shows no count */ }
  }
  function start() {
    if (!window.firebase || !firebase.apps || !firebase.apps.length) return setTimeout(start, 500);
    firebase.auth().onAuthStateChanged(function (user) {
      clearInterval(timer);
      if (!user) { paint(0); return; }
      check(user);
      timer = setInterval(function () { if (!document.hidden) check(user); }, POLL_MS);
      // The tool cards are drawn after sign-in: repaint the last count whenever they appear.
      new MutationObserver(function () { if (last && !document.querySelector('.b3-hw-unread')) paint(last); }).observe(document.body, { childList: true, subtree: true });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
