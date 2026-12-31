/* Teacher approval: the teacher's list (class-activities/approvals.html). The server checks every click; text is shown as text only. */
(function () {
  'use strict';
  var api = window.ClassActivitiesApi, el = api.el, PAGE = 25, EVERY_MS = 30000;
  var $ = function (id) { return document.getElementById(id); };
  var classes = [], acts = null, tab = 'pending', limit = PAGE, busy = false, noteFor = '', asked = 0, statusTimer = null;
  var EMPTY = { pending: 'Nothing is waiting for you.', approved: 'Nothing approved yet.', sent_back: 'Nothing was sent back.' };

  function say(text, bad) { var s = $('status'); s.textContent = text || ''; s.className = bad ? 'bad' : ''; clearTimeout(statusTimer); if (text) statusTimer = setTimeout(function () { s.textContent = ''; }, 6000); }
  function day(text) { var p = String(text).split('-'); return p.length === 3 ? new Date(+p[0], p[1] - 1, +p[2]).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : ''; }
  function rows() {
    var out = [], only = $('act').value;
    (acts || []).forEach(function (a) {
      if (only && a.id !== only) return;
      a.students.forEach(function (s) { s.entries.forEach(function (e) { out.push({ a: a, s: s, e: e, key: a.id + '/' + s.studentId + '/' + e.id }); }); });
    });
    return out;
  }

  function decide(r, decision, note) {
    if (busy) return;
    busy = true; asked++; draw(); // a refresh already on its way is older than this click, so it is dropped
    var cls = $('cls').value;
    api.call({ action: 'approvalDecide', classId: cls, id: r.a.id, studentId: r.s.studentId, entryId: r.e.id, rev: r.e.rev, decision: decision, note: note || '' }).then(function (d) {
      noteFor = '';
      say((r.s.name || 'Entry') + ': ' + { approve: 'approved.', sendBack: 'sent back.', undo: 'waiting again.' }[decision]);
      for (var i = 0; i < r.s.entries.length; i++) if (r.s.entries[i].id === d.entry.id) r.s.entries[i] = d.entry;
      busy = false; draw();
    }, function (e) {
      busy = false; say(e.message || 'That did not work. Please try again.', true); draw();
      if (e.status === 409 || e.status === 404) { noteFor = ''; load(true); }
    });
  }
  function button(text, cls, fn) { var b = el('button', { 'class': 'b' + (cls ? ' ' + cls : ''), type: 'button' }, text); b.disabled = busy; b.addEventListener('click', fn); return b; }

  function item(r) {
    var box = el('div', { 'class': 'item', 'data-entry': r.key }), who = el('div'), when = el('div'), what = el('div', { 'class': 'words' }), act = el('div', { 'class': 'do' });
    who.appendChild(el('b', null, r.s.name || 'A boy who left the class'));
    if (!$('act').value) who.appendChild(el('small', null, r.a.name));
    when.appendChild(el('span', null, day(r.e.date)));
    if (r.e.category) when.appendChild(el('small', null, r.e.category));
    what.appendChild(el('span', { dir: 'auto' }, r.e.text));
    if (r.e.rev > 1 && r.e.status === 'pending') what.appendChild(el('small', null, 'He changed this one'));
    if (r.e.note) what.appendChild(el('small', { dir: 'auto' }, 'Your note: ' + r.e.note));
    if (!r.a.live) act.appendChild(el('small', null, 'Record only: not in this class now'));
    else if (!r.s.inClass) act.appendChild(el('small', null, 'Record only: he left the class'));
    else if (r.e.status !== 'pending') act.appendChild(button('Undo', '', function () { decide(r, 'undo'); }));
    else {
      act.appendChild(button('✓ Approve', 'yes', function () { decide(r, 'approve'); }));
      if (noteFor !== r.key) act.appendChild(button('Send back', '', function () { noteFor = r.key; draw(); var i = document.querySelector('.back input'); if (i) i.focus(); }));
    }
    [who, when, what, act].forEach(function (n) { box.appendChild(n); });
    if (noteFor === r.key && r.e.status === 'pending') {
      var line = el('div', { 'class': 'back' }), input = el('input', { type: 'text', maxlength: '300', placeholder: 'Note for the boy (optional)', 'aria-label': 'Note for the boy' });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') decide(r, 'sendBack', input.value); });
      line.appendChild(input);
      line.appendChild(button('Send back', '', function () { decide(r, 'sendBack', input.value); }));
      line.appendChild(button('Cancel', '', function () { noteFor = ''; draw(); }));
      box.appendChild(line);
    }
    return box;
  }

  function draw() {
    var all = rows(), box = $('list'), kept = box.querySelector('.back input'), words = kept ? kept.value : '';
    Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function (b) {
      var n = all.filter(function (r) { return r.e.status === b.getAttribute('data-tab'); }).length;
      b.setAttribute('aria-pressed', String(b.getAttribute('data-tab') === tab));
      b.textContent = { pending: 'Waiting', approved: 'Approved', sent_back: 'Sent back' }[b.getAttribute('data-tab')] + ' (' + n + ')';
    });
    var list = all.filter(function (r) { return r.e.status === tab; });
    // Waiting: the oldest first. Answered: the last answer first.
    list.sort(tab === 'pending' ? function (a, b) { return a.e.submittedAt - b.e.submittedAt; } : function (a, b) { return b.e.decidedAt - a.e.decidedAt; });
    box.textContent = '';
    if (!list.length) box.appendChild(el('p', { 'class': 'none' }, acts.length ? EMPTY[tab] : 'No activity in this class uses Teacher approval.'));
    list.slice(0, limit).forEach(function (r) { box.appendChild(item(r)); });
    if (list.length > limit) { var m = el('div', { 'class': 'more' }); m.appendChild(button('Show more (' + (list.length - limit) + ')', '', function () { limit += PAGE; draw(); })); box.appendChild(m); }
    var now = box.querySelector('.back input'); if (now && words) now.value = words;
  }

  function drawActs() {
    var pick = $('act'), keep = pick.value;
    pick.textContent = '';
    pick.appendChild(el('option', { value: '' }, 'All activities'));
    acts.forEach(function (a) { pick.appendChild(el('option', { value: a.id }, a.name + (a.live ? '' : ' (record only)'))); });
    pick.value = acts.some(function (a) { return a.id === keep; }) ? keep : '';
  }
  function show(text) { $('msg').textContent = text; $('msg').hidden = false; $('app').hidden = true; }

  // quiet: a refresh of what is already on the screen; if it fails the list stays and the teacher is told.
  function load(quiet) {
    var cls = $('cls').value, mine = ++asked;
    if (!cls) { show('You have no classes yet.'); return Promise.resolve(); }
    if (!quiet) { acts = null; show('Loading…'); }
    return api.call({ action: 'approvals', classId: cls }).then(function (d) {
      if (mine !== asked || cls !== $('cls').value) return;
      if (!d || !Array.isArray(d.activities)) throw new Error('The list could not be read.');
      acts = d.activities; drawActs(); draw();
      $('msg').hidden = true; $('app').hidden = false;
    }).catch(function (e) {
      if (mine !== asked) return;
      // Not being able to read the list is never shown as "nothing is waiting".
      if (quiet && acts) { say('Could not refresh. Showing the last list.', true); return; }
      show('This list could not be loaded. ' + (e.message || ''));
      var again = button('Try again', '', function () { load(); }); $('msg').appendChild(el('br')); $('msg').appendChild(again);
    });
  }

  $('cls').addEventListener('change', function () { noteFor = ''; limit = PAGE; $('act').value = ''; load(); });
  $('act').addEventListener('change', function () { noteFor = ''; limit = PAGE; draw(); });
  Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function (b) { b.addEventListener('click', function () { tab = b.getAttribute('data-tab'); noteFor = ''; limit = PAGE; draw(); }); });
  setInterval(function () { if (acts && !busy && !noteFor && !document.hidden) load(true); }, EVERY_MS);

  function start() {
    show('Loading…');
    api.call({ action: 'mine' }).then(function (d) {
      classes = d.classes || [];
      var want = new URLSearchParams(location.search).get('class') || (window.B3SiteClass && B3SiteClass.get()) || '';
      classes.forEach(function (c) { $('cls').appendChild(el('option', { value: c.id }, c.name)); });
      if (classes.some(function (c) { return c.id === want; })) $('cls').value = want;
      return load();
    }).catch(function (e) { show(e.message || 'Could not load.'); var b = button('Try again', '', start); $('msg').appendChild(el('br')); $('msg').appendChild(b); });
  }
  start();
})();
