/* Teacher Labs on the home pages.
 *   • Student home (index.html): a "🧪 Lab tools" group with one tile per lab tool given to the boy's class. A tool the teacher
 *     has not opened in 🔒 What can the boys use? shows as "Closed right now" (every tool is closed by default).
 *     The server (teacherLabs forClass) decides which tools and whether each is open; it is asked again every 30 seconds.
 *   • Teacher Home: a builder teacher gets a "🧪 My lab" button in the top bar.
 * Text from the server is shown as text only. Nothing here can open a tool by itself: the tile goes to labs/view.html,
 * which asks the server again. */
(function () {
  'use strict';
  var REFRESH_MS = 30000;
  var page = document.documentElement.getAttribute('data-lab-home') || (document.getElementById('islandMap') ? 'student' : document.getElementById('thActions') ? 'teacher' : '');
  if (!page || !window.B3Labs) return;
  var api = window.B3Labs, el = api.el;

  function claims() {
    return api.waitForUser().then(function (u) { return u ? u.getIdTokenResult().then(function (t) { return t.claims || {}; }) : null; });
  }

  // ---- Student home ----
  var lastKey = '';
  function drawStudent(tools) {
    var map = document.getElementById('islandMap');
    if (!map) return;
    var key = JSON.stringify(tools.map(function (t) { return [t.id, t.name, t.icon, t.open, t.lab]; }));
    var group = document.getElementById('labToolsGroup');
    if (key === lastKey && group) return;
    lastKey = key;
    if (!tools.length) { if (group) group.remove(); return; }
    if (!group) {
      group = el('section', { 'class': 'game-group island-place', id: 'labToolsGroup', 'data-game-group': 'labs' });
      var head = el('div', { 'class': 'game-group-head' });
      head.appendChild(el('span', { 'class': 'game-group-icon', 'aria-hidden': 'true' }, '🧪'));
      var words = el('div');
      words.appendChild(el('div', { 'class': 'game-group-title' }, 'Lab tools'));
      words.appendChild(el('div', { 'class': 'game-group-subtitle' }, 'Made by your teacher'));
      head.appendChild(words);
      group.appendChild(head);
      group.appendChild(el('div', { 'class': 'game-group-grid', id: 'labToolsGrid' }));
      map.appendChild(group);
    }
    var grid = group.querySelector('#labToolsGrid');
    grid.textContent = '';
    tools.forEach(function (t) {
      var closed = t.open !== true;
      var a = el('a', { 'class': 'game-card lab-tool-card' + (closed ? ' activity-closed' : ''), 'data-lab-tool': t.id, href: closed ? '#' : '/labs/view.html?id=' + encodeURIComponent(t.id) + '&lab=' + encodeURIComponent(t.lab) });
      a.appendChild(el('span', { 'class': 'card-icon', 'aria-hidden': 'true' }, t.icon || '🧪'));
      a.appendChild(el('span', { 'class': 'card-title' }, t.name));
      if (closed) {
        a.setAttribute('aria-disabled', 'true');
        a.appendChild(el('span', { 'class': 'activity-closed-badge' }, 'Closed right now'));
        a.addEventListener('click', function (e) { e.preventDefault(); });
      }
      grid.appendChild(a);
    });
    group.classList.remove('hidden');
  }
  function student() {
    var area = document.getElementById('gamesArea');
    if (!area || area.classList.contains('hidden') || document.hidden) return;
    claims().then(function (c) {
      if (!c || c.b3StudentRole !== 'student') return null;
      return api.call({ action: 'forClass' });
    }).then(function (d) { if (d) drawStudent(d.tools || []); }).catch(function () { /* no lab tools for this boy: nothing to show */ });
  }

  // ---- Teacher Home: the builder's "My lab" button ----
  function teacher() {
    var bar = document.getElementById('thActions');
    if (!bar || document.getElementById('thMyLab')) return;
    claims().then(function (c) {
      if (!c || c.b3StudentRole) return null;
      return api.call({ action: 'me' });
    }).then(function (me) {
      if (!me || !me.builder || document.getElementById('thMyLab')) return;
      var a = el('a', { 'class': 'th-btn', id: 'thMyLab', href: 'labs/manage.html' });
      a.appendChild(el('span', { 'aria-hidden': 'true' }, '🧪'));
      a.appendChild(document.createTextNode(' My lab'));
      var signOut = document.getElementById('signOut');
      if (signOut && signOut.parentNode === bar) bar.insertBefore(a, signOut); else bar.appendChild(a);
    }).catch(function () { /* not a builder, or not signed in */ });
  }

  if (page === 'student') {
    // The home page decides when the boy is signed in and his tiles are shown: start once they are, then keep it fresh.
    var started = false;
    setInterval(function () {
      var area = document.getElementById('gamesArea');
      if (!started && area && !area.classList.contains('hidden')) { started = true; student(); setInterval(student, REFRESH_MS); }
    }, 1500);
    document.addEventListener('visibilitychange', function () { if (started && !document.hidden) student(); });
  } else {
    try { firebase.auth().onAuthStateChanged(function (u) { if (u) teacher(); }); } catch (e) { teacher(); }
  }
})();
