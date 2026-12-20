/* What's open, when (one-lock.html): the teacher's ONE settings page for the new lock (docs/ONE-LOCK-PLAN.md).
   The site follows it once the owner's switch is on (oneLockSwitch); the tag at the top says which. It saves to
   b3Games/workspaces/<w>/oneLock/<class> through the server (oneLockSave); the database rules let nobody write there from a browser.
   Set once, repeats every day: School days (Monday to Friday), Friday (same / its own / no class), After school, Days off.
   In each time a whole group opens with one tap (Davening, Tools, Learning games, Recess games), and Exceptions open or lock one item.
   Open now: chosen items for the whole class or some boys; it ends with the time that is running.
   OPEN TO EVERY TEACHER (owner, 20 Dec 2026), for his own classes; the owner and admins see every class. Boys never.
   The owner also gets the switch for the whole site ("Turn off the new lock": one tap back to the old locks).
   The staging build swaps the owner's e-mail for the staging owner's. */
(function () {
  'use strict';
  var L = window.B3OneLock, P = window.B3ArcadeOpen;
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var wid = params.get('workspace') || 'b3-2026', VALID = /^[A-Za-z0-9_-]{1,100}$/;
  var SAVE_URL = 'https://us-central1-b3-games.cloudfunctions.net/oneLockSave';
  var STATUS_URL = 'https://us-central1-b3-games.cloudfunctions.net/oneLockStatus';
  var liveOn = null, switchOn = null, isOwner = false;   // is the new lock in charge for this class / the whole site? null = not known yet
  var OWNER_EMAIL = 'simcha5770@gmail.com';
  var TABS = {
    every: { part: 'class', day: 'every', text: 'Class time, Monday to Friday. The times come from the Class times page; tap what is open in each one. Set it once: it repeats every day. Nothing ticked = locked.' },
    fri: { part: 'class', day: 'fri', text: 'Friday\'s times come from the Class times page. Its choices can follow the other school days or be its own.' },
    free: { part: 'free', day: 'every', text: 'After all of a boy\'s classes are over, for example Homework in the evening. Set it once: it repeats every day. Nothing ticked = locked.' },
    off: { part: 'free', day: 'off', text: 'Days with no school. Nothing ticked = locked all day.' },
    now: { text: 'Open one or a few items right away, for the whole class or some boys. It ends by itself when the time that is running ends.' }
  };
  var KEYS = ['every', 'fri', 'free', 'off'];
  var db = null, user = null, classes = [], cid = '', rec = null, seen = 0, tab = ({ every: 1, fri: 1, free: 1, off: 1, now: 1 })[params.get('tab')] ? params.get('tab') : 'every', times = null;
  var D = window.B3ClassDay;
  var drafts = {}, dirty = {}, saving = false, stopWatch = null, boys = null;
  var nowPick = {}, nowWho = 'class', nowBoys = {}, nowCat = 'tools', exRow = null, exCat = 'tools';

  function say(text, bad) { var s = $('status'); s.textContent = text || ''; s.className = bad ? 'bad' : ''; }
  // Heads-up after a save: boys an Open now does not reach (another class's time), and clashes with another class's free time.
  function notes(list) {
    var seenLine = {}, lines = (list || []).filter(function (l) { if (!l || seenLine[l]) return false; seenLine[l] = true; return true; });
    var ul = $('notesList'); ul.textContent = '';
    lines.forEach(function (l) { var li = document.createElement('li'); li.textContent = l; ul.appendChild(li); });
    $('notes').hidden = !lines.length;
  }
  $('notesClose').addEventListener('click', function () { notes([]); });
  function el(tag, props, kids) {
    var e = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) { if (k === 'text') e.textContent = props[k]; else if (k in e) e[k] = props[k]; else e.setAttribute(k, props[k]); });
    (kids || []).forEach(function (k) { if (k) e.appendChild(k); });
    return e;
  }
  var isDirty = function () { return KEYS.some(function (k) { return dirty[k]; }); };
  var label = function (id, name) { return id === 'et' ? 'B3 ET' : id === 'wt' ? 'B3 WT' : String(name || id).slice(0, 60); };
  var minute = function (t) { var m = /^(\d\d):(\d\d)$/.exec(t || ''); return t === '24:00' ? 1440 : m ? Number(m[1]) * 60 + Number(m[2]) : -1; };
  var show12 = function (t) { var m = minute(t); if (m < 0) return t; if (m === 1440) return 'midnight'; var h = Math.floor(m / 60), mm = m % 60; return ((h + 11) % 12 + 1) + ':' + String(mm).padStart(2, '0') + (h < 12 ? ' am' : ' pm'); };
  // New York time. Midnight is said as midnight ("midnight tonight"), never "Sat 12:00 AM".
  var when = function (ms) {
    var day = function (x) { return new Date(x).toLocaleDateString('en-US', { timeZone: 'America/New_York' }); };
    var clock = new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
    if (clock === '12:00 AM') return day(ms - 60000) === day(Date.now()) ? 'midnight tonight' : 'midnight, ' + new Date(ms - 60000).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' }) + ' night';
    return (day(ms) === day(Date.now()) ? '' : new Date(ms).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' }) + ' ') + clock;
  };
  var itemsOf = function (cat) { return P.ITEMS.filter(function (i) { return L.categoryOf(i.id, rec, null) === cat; }); };
  var nameOf = function (id) { var i = P.ITEMS.filter(function (x) { return x.id === id; })[0]; return i ? i.name : id; };

  // ---------- record <-> draft ----------
  function rowsOf(slots) {
    if (!slots || typeof slots !== 'object') return [];
    return Object.keys(slots).map(function (id) {
      var s = slots[id] || {}, open = {}, items = {};
      Object.keys(s.open || {}).forEach(function (c) { if (s.open[c] && s.open[c].on === true) open[c] = true; });
      Object.keys(s.items || {}).forEach(function (i) { if (s.items[i] && typeof s.items[i].on === 'boolean') items[i] = s.items[i].on; });
      return { id: id, start: s.start || '', end: s.end === '24:00' ? '23:59' : s.end || '', open: open, items: items, early: s.early === true };
    }).sort(function (a, b) { return minute(a.start) - minute(b.start); });
  }
  // Class time (step 5): ONE place for times, the Class times page. Each class time is a row (p1, p2 ...) and each gap between two
  // of them a break (b1 = the break after class time 1). The teacher only chooses what is open in each.
  function dayWindows(day) {
    var v = times && times[day], list = Array.isArray(v) ? v : v && typeof v === 'object' ? Object.keys(v).map(function (k) { return v[k]; }) : [];
    return list.filter(function (w) { return w && minute(w.start) >= 0 && minute(w.end) > minute(w.start); })
      .sort(function (a, b) { return minute(a.start) - minute(b.start); });
  }
  // The weekday whose times the School days tab shows: the first of Monday to Thursday that has class.
  function schoolDay() { return ['mon', 'tue', 'wed', 'thu'].filter(function (d) { return dayWindows(d).length; })[0] || 'mon'; }
  function linkedRows(day, saved) {
    var out = [], list = dayWindows(day);
    function row(id, start, end, name) {
      var s = (saved && saved[id]) || {}, open = {}, items = {};
      Object.keys(s.open || {}).forEach(function (c) { if (s.open[c] && s.open[c].on === true) open[c] = true; });
      Object.keys(s.items || {}).forEach(function (i) { if (s.items[i] && typeof s.items[i].on === 'boolean') items[i] = s.items[i].on; });
      return { id: id, start: start, end: end, name: name, open: open, items: items, linked: true };
    }
    list.forEach(function (w, i) {
      out.push(row('p' + (i + 1), w.start, w.end, 'Class time ' + (i + 1)));
      var next = list[i + 1];
      if (next && minute(next.start) > minute(w.end)) out.push(row('b' + (i + 1), w.end, next.start, 'Break'));
    });
    return out;
  }
  function draftOf(key) {
    var t = TABS[key], part = rec && rec[t.part], v = part ? part[t.day] : null;
    if (key === 'every') return { rows: linkedRows(schoolDay(), v) };
    if (key === 'fri') {
      var own = !!v && typeof v === 'object';
      return { mode: own ? 'own' : 'same', rows: linkedRows('fri', own ? v : part && part.every) };
    }
    return { rows: rowsOf(v) };
  }
  function slotsOf(rows) {
    var out = {};
    rows.forEach(function (r) {
      if (r.linked) {
        var c = {};
        if (Object.keys(r.open).length) c.open = r.open;
        if (Object.keys(r.items).length) c.items = r.items;
        if (c.open || c.items) out[r.id] = c;
        return;
      }
      var s = { start: r.start, end: r.end === '23:59' ? '24:00' : r.end };
      if (Object.keys(r.open).length) s.open = r.open;
      if (Object.keys(r.items).length) s.items = r.items;
      if (r.early) s.early = true;
      out[r.id] = s;
    });
    return out;
  }
  function problem(rows) {
    if (rows.some(function (r) { return r.linked; })) return '';
    var sorted = rows.slice().sort(function (a, b) { return minute(a.start) - minute(b.start); });
    for (var i = 0; i < sorted.length; i++) {
      var r = sorted[i];
      if (minute(r.start) < 0 || minute(r.end) < 0) return 'Fill in both times of every row.';
      if (minute(r.end) <= minute(r.start)) return 'A time must end after it starts (' + show12(r.start) + ').';
      if (i && minute(r.start) < minute(sorted[i - 1].end)) return 'Two times overlap (' + show12(sorted[i - 1].start) + ' and ' + show12(r.start) + ').';
    }
    return '';
  }
  function loadDrafts(force) { KEYS.forEach(function (k) { if (force || !dirty[k]) { drafts[k] = draftOf(k); dirty[k] = false; } }); }
  function touch(key) { dirty[key] = true; $('save').disabled = saving; say(''); notes([]); }

  // ---------- drawing ----------
  function drawTabs() {
    document.querySelectorAll('.tabs button').forEach(function (b) {
      var k = b.dataset.tab;
      b.setAttribute('aria-selected', String(k === tab));
      b.textContent = b.textContent.replace(/ •$/, '') + (dirty[k] ? ' •' : '');
    });
    $('explain').textContent = TABS[tab].text;
  }
  function draw() {
    drawTabs();
    var pane = $('pane'); pane.textContent = '';
    $('save').hidden = tab === 'now';
    $('save').disabled = saving || !isDirty();
    if (!cid) return;
    if (tab === 'now') return drawNow(pane);
    var d = drafts[tab];
    if (tab === 'fri') {
      var box = el('div', { className: 'choice', role: 'radiogroup', 'aria-label': 'Friday' });
      if (times && !dayWindows('fri').length) { pane.appendChild(el('p', { className: 'empty', text: 'No class on Friday on the Class times page, so Friday is a day off.' })); pane.appendChild(timesLink()); return; }
      [['same', 'Same choices as other school days'], ['own', 'Its own choices']].forEach(function (o) {
        var r = el('input', { type: 'radio', name: 'fri', value: o[0], checked: d.mode === o[0] });
        r.addEventListener('change', function () { d.mode = o[0]; d.rows = linkedRows('fri', o[0] === 'own' ? rowsToSaved(d.rows) : rec && rec.class && rec.class.every); touch('fri'); draw(); });
        box.appendChild(el('label', {}, [r, document.createTextNode(o[1])]));
      });
      pane.appendChild(box);
      if (d.mode !== 'own') return;
    }
    drawGrid(pane, d, tab);
  }
  // Saved shape of linked rows, to start Friday's own choices from what the tab shows.
  function rowsToSaved(rows) {
    var out = {};
    rows.forEach(function (r) {
      var c = { open: {}, items: {} };
      Object.keys(r.open).forEach(function (k) { c.open[k] = { on: true }; });
      Object.keys(r.items).forEach(function (k) { c.items[k] = { on: r.items[k] }; });
      out[r.id] = c;
    });
    return out;
  }
  function timesLink() {
    var a = el('a', { href: 'class-schedule.html?class=' + encodeURIComponent(cid), className: 'small light timesLink', text: 'Change the times on the Class times page' });
    a.style.display = 'inline-block'; a.style.marginTop = '8px';
    return a;
  }
  function drawGrid(pane, d, key) {
    var linked = key === 'every' || key === 'fri';
    if (linked && !times) { pane.appendChild(el('p', { className: 'empty', text: 'Loading the class times…' })); return; }
    if (linked && !d.rows.length) { pane.appendChild(el('p', { className: 'empty', text: 'This class has no class times yet. Set them on the Class times page, then choose what is open in each one here.' })); pane.appendChild(timesLink()); return; }
    if (!d.rows.length) pane.appendChild(el('p', { className: 'empty', text: 'No times yet, so everything is locked. Add a time below.' }));
    else {
      var head = el('tr', {}, [el('th', { text: 'From – to' })].concat(L.CATEGORIES.map(function (c) { return el('th', { text: c.name }); })).concat([el('th', { text: 'Exceptions' }), el('th', {})]));
      var body = el('tbody');
      d.rows.forEach(function (r, i) {
        var cells;
        if (r.linked) cells = [el('td', { className: r.id.charAt(0) === 'b' ? 'when brk' : 'when' }, [el('b', { text: r.name }), document.createTextNode(' ' + show12(r.start) + ' – ' + show12(r.end))])];
        else {
          var from = el('input', { type: 'time', value: r.start, 'aria-label': 'Starts' }), to = el('input', { type: 'time', value: r.end, 'aria-label': 'Ends' });
          from.addEventListener('change', function () { r.start = from.value; touch(key); drawTabs(); });
          to.addEventListener('change', function () { r.end = to.value; touch(key); drawTabs(); });
          cells = [el('td', {}, [from, document.createTextNode(' – '), to])];
        }
        L.CATEGORIES.forEach(function (c) {
          var b = el('button', { type: 'button', className: 'cat', text: r.open[c.id] ? 'Open' : '—', 'aria-pressed': String(!!r.open[c.id]), 'aria-label': c.name + ' ' + (i + 1) });
          b.addEventListener('click', function () { if (r.open[c.id]) delete r.open[c.id]; else r.open[c.id] = true; touch(key); draw(); });
          cells.push(el('td', {}, [b]));
        });
        // The exceptions are named on the button, so they show at a glance: "Homework ✓", "Checkers ✕".
        var names = Object.keys(r.items).map(function (id) { return nameOf(id) + (r.items[id] ? ' ✓' : ' ✕'); });
        var ex = el('button', { type: 'button', className: 'small light', text: names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '') : 'Exceptions', title: names.join(', '), 'aria-label': 'Exceptions ' + (i + 1) });
        ex.addEventListener('click', function () { openExceptions(r, key); });
        var del = el('button', { type: 'button', className: 'small grey', text: '✕', title: 'Remove this time', 'aria-label': 'Remove time ' + (i + 1) });
        del.addEventListener('click', function () { d.rows.splice(i, 1); touch(key); draw(); });
        cells.push(el('td', {}, [ex]), el('td', {}, r.linked ? [] : [del]));
        body.appendChild(el('tr', {}, cells));
      });
      pane.appendChild(el('table', { 'aria-label': 'Times' }, [el('thead', {}, [head]), body]));
    }
    if (linked) { pane.appendChild(timesLink()); return; }
    var add = el('button', { type: 'button', className: 'small light', text: '+ Add a time' });
    add.style.marginTop = '8px';
    add.addEventListener('click', function () {
      var last = d.rows[d.rows.length - 1], start = last && minute(last.end) > 0 && minute(last.end) < 1410 ? last.end : (key === 'free' ? '17:00' : '09:00');
      var m = minute(start) + 30, end = m >= 1440 ? '23:59' : String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
      var used = d.rows.map(function (x) { return x.id; }), id = 's1';
      for (var k = 1; used.indexOf(id) >= 0; k++) id = 's' + k;
      d.rows.push({ id: id, start: start, end: end, open: {}, items: {}, early: false });
      touch(key); draw();
    });
    pane.appendChild(add);
  }

  // ---------- exceptions ----------
  function subtabs(box, current, pick) {
    box.textContent = '';
    L.CATEGORIES.forEach(function (c) {
      var b = el('button', { type: 'button', role: 'tab', text: c.name, 'aria-selected': String(c.id === current) });
      b.addEventListener('click', function () { pick(c.id); });
      box.appendChild(b);
    });
  }
  function openExceptions(r, key) { exRow = { row: r, key: key }; $('exTitle').textContent = 'Exceptions · ' + show12(r.start) + ' – ' + show12(r.end); drawExceptions(); $('ex').showModal(); }
  function drawExceptions() {
    var r = exRow.row, box = $('exItems');
    subtabs($('exCats'), exCat, function (c) { exCat = c; drawExceptions(); });
    box.textContent = '';
    var groupOpen = !!r.open[exCat];
    itemsOf(exCat).forEach(function (i) {
      var state = r.items[i.id] === true ? 'on' : r.items[i.id] === false ? 'off' : '';
      var text = i.name + (state === 'on' ? ' ✓ open' : state === 'off' ? ' ✕ locked' : groupOpen ? ' (open with group)' : '');
      var b = el('button', { type: 'button', className: 'chip', text: text, 'data-state': state });
      b.addEventListener('click', function () {
        // Tap: the opposite of what the group says, then back to the group.
        if (state === '') r.items[i.id] = !groupOpen; else delete r.items[i.id];
        touch(exRow.key); drawExceptions();
      });
      box.appendChild(b);
    });
  }
  $('exDone').addEventListener('click', function () { $('ex').close(); });
  $('ex').addEventListener('close', function () { exRow = null; draw(); });

  // ---------- Open now ----------
  function activeNow() {
    var list = rec && rec.now || {}, t = Date.now();
    return Object.keys(list).filter(function (id) { return list[id] && Number(list[id].until) > t; }).map(function (id) { return Object.assign({ id: id }, list[id]); });
  }
  function drawNow(pane) {
    var what = el('div'), whoBox = el('div'), cats = el('div', { className: 'subtabs', role: 'tablist' }), chips = el('div', { className: 'chips' });
    subtabs(cats, nowCat, function (c) { nowCat = c; draw(); });
    itemsOf(nowCat).forEach(function (i) {
      var b = el('button', { type: 'button', className: 'chip', text: i.name, 'aria-pressed': String(!!nowPick[i.id]) });
      b.addEventListener('click', function () { if (nowPick[i.id]) delete nowPick[i.id]; else nowPick[i.id] = true; draw(); });
      chips.appendChild(b);
    });
    var picked = Object.keys(nowPick);
    what.append(el('h3', { text: '1. What to open' + (picked.length ? ' (' + picked.map(nameOf).join(', ') + ')' : '') }), cats, chips);
    var radios = el('div', { className: 'choice', role: 'radiogroup', 'aria-label': 'Who' });
    [['class', 'The whole class'], ['boys', 'Some boys']].forEach(function (o) {
      var r = el('input', { type: 'radio', name: 'who', value: o[0], checked: nowWho === o[0] });
      r.addEventListener('change', function () { nowWho = o[0]; if (o[0] === 'boys') loadBoys(); draw(); });
      radios.appendChild(el('label', {}, [r, document.createTextNode(o[1])]));
    });
    whoBox.append(el('h3', { text: '2. For whom' }), radios);
    if (nowWho === 'boys') {
      var list = el('div', { className: 'chips', id: 'boys' });
      if (!boys) list.appendChild(el('p', { className: 'empty', text: 'Loading the boys…' }));
      else if (!boys.length) list.appendChild(el('p', { className: 'empty', text: 'No boys in this class yet.' }));
      else boys.forEach(function (b) {
        var c = el('button', { type: 'button', className: 'chip', text: b.name, 'aria-pressed': String(!!nowBoys[b.id]) });
        c.addEventListener('click', function () { if (nowBoys[b.id]) delete nowBoys[b.id]; else nowBoys[b.id] = true; draw(); });
        list.appendChild(c);
      });
      whoBox.appendChild(list);
    }
    var ends = L.openNowEnds(rec || {}, Date.now());
    var go = el('button', { type: 'button', text: '⚡ Open now', disabled: saving || !picked.length || (nowWho === 'boys' && !Object.keys(nowBoys).length) });
    go.addEventListener('click', openNow);
    whoBox.append(el('h3', { text: '3. Open it' }), go, el('p', { className: 'explain', text: 'It ends by itself at ' + when(ends) + ', when the time that is running ends.' }));
    pane.appendChild(el('div', { className: 'cols' }, [what, whoBox]));
    var now = activeNow(), box = el('div', { id: 'nowList' }, [el('h3', { text: now.length ? 'Open now' : 'Nothing is opened with Open now.' })]);
    now.forEach(function (n) {
      var names = Object.keys(n.items || {}).map(nameOf).join(', ');
      var whom = n.who === 'boys' ? Object.keys(n.boys || {}).map(function (id) { var b = (boys || []).filter(function (x) { return x.id === id; })[0]; return b ? b.name : 'a boy'; }).join(', ') : 'whole class';
      var end = el('button', { type: 'button', className: 'small grey', text: 'End now', disabled: saving });
      end.addEventListener('click', function () { send({ action: 'endNow', id: n.id }, 'Ended.'); });
      box.appendChild(el('div', {}, [el('span', { text: names + ' · ' + whom + ' · until ' + when(n.until) + ' · by ' + (n.by || '?') }), end]));
    });
    pane.appendChild(box);
  }
  function loadBoys() {
    if (boys || !cid) return;
    var forClass = cid;
    db.ref('b3Games/workspaces/' + wid + '/classes/' + forClass + '/members').once('value').then(function (s) {
      var m = s.val() || {};
      if (forClass !== cid) return;
      boys = Object.keys(m).filter(function (id) { return VALID.test(id) && m[id] && m[id].active !== false; })
        .map(function (id) { return { id: id, name: String(m[id].name || m[id].displayName || id).slice(0, 40) }; })
        .sort(function (a, b) { return a.name.localeCompare(b.name); });
      draw();
    }, function () { boys = []; say('Could not load the boys of this class.', true); draw(); });
  }
  function openNow() {
    var body = { action: 'openNow', who: nowWho, items: Object.keys(nowPick) };
    if (nowWho === 'boys') body.boys = Object.keys(nowBoys);
    send(body, 'Opened.', true).then(function (ok) { if (ok) { nowPick = {}; nowBoys = {}; draw(); } });
  }

  // ---------- saving (only through the server) ----------
  function post(body) {
    return user.getIdToken().then(function (token) {
      return fetch(SAVE_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(Object.assign({ classId: cid }, body)) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not save. Try again.'); return j; }); });
  }
  function took(record) { rec = record || null; seen = rec && rec.changed ? Number(rec.changed.at) || 0 : seen; showChanged(); }
  function send(body, done, warn) {
    saving = true; say('Saving…'); notes([]); draw();
    return post(body).then(function (j) { saving = false; took(j.record); say(done); if (warn) notes((j.notReached || []).concat(j.clashes || [])); draw(); return true; },
      function (e) { saving = false; say(e.message, true); draw(); return false; });
  }
  $('save').addEventListener('click', function () {
    var keys = KEYS.filter(function (k) { return dirty[k]; });
    for (var i = 0; i < keys.length; i++) {
      var d = drafts[keys[i]];
      var bad = keys[i] === 'fri' && d.mode === 'own' && !d.rows.length ? 'Friday: add a time, or choose No class on Friday.' : (keys[i] !== 'fri' || d.mode === 'own') ? problem(d.rows) : '';
      if (bad) { tab = keys[i]; draw(); say(bad, true); return; }
    }
    saving = true; say('Saving…'); notes([]); draw();
    var forClass = cid, heads = [];
    keys.reduce(function (chain, k) {
      return chain.then(function () {
        var d = drafts[k], t = TABS[k];
        var slots = k === 'fri' && d.mode === 'same' ? null : d.rows.length ? slotsOf(d.rows) : null;
        return post({ action: 'slots', part: t.part, day: t.day, slots: slots, seen: seen }).then(function (j) { if (forClass === cid) { took(j.record); dirty[k] = false; heads = heads.concat(j.clashes || []); } });
      });
    }, Promise.resolve()).then(function () {
      saving = false; loadDrafts(true); say(liveOn ? 'Saved. Boys follow it now.' : 'Saved. Nothing follows it yet: boys see no change.'); if (forClass === cid) notes(heads); draw();
    }, function (e) { saving = false; say(e.message, true); draw(); });
  });
  function showChanged() { $('changed').textContent = rec && rec.changed ? 'Last changed by ' + rec.changed.by + ', ' + when(rec.changed.at) : ''; }

  // ---------- classes ----------
  function drawList() {
    var box = $('list'), find = $('find').value.trim().toLowerCase();
    $('find').hidden = classes.length < 10;
    box.textContent = '';
    classes.filter(function (c) { return !find || c.name.toLowerCase().indexOf(find) >= 0; }).forEach(function (c) {
      var b = el('button', { type: 'button', text: c.name });
      if (c.id === cid) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', function () { if (c.id !== cid && (!isDirty() || confirm('Leave without saving your changes to this class?'))) choose(c.id); });
      box.appendChild(b);
    });
  }
  $('find').addEventListener('input', drawList);
  function choose(id) {
    if (stopWatch) stopWatch();
    if (user && liveOn !== null) checkLive(id);
    cid = id; rec = null; seen = 0; boys = null; nowPick = {}; nowBoys = {}; dirty = {}; times = null; notes([]); say('Loading…');
    loadTimes(id);
    try { localStorage.setItem('b3OneLockClass', id); } catch (e) { /* not needed */ }
    drawList(); loadDrafts(true); draw();
    var ref = db.ref('b3Games/workspaces/' + wid + '/oneLock/' + id), first = true;
    var on = ref.on('value', function (snap) {
      var value = snap.val(), mine = rec && value && value.changed && rec.changed && value.changed.at === rec.changed.at;
      if (!first && isDirty() && !mine && value && value.changed && Number(value.changed.at) > seen) say(value.changed.by + ' just changed this page. Save will ask you to reload first.', true);
      rec = value; if (!isDirty()) seen = rec && rec.changed ? Number(rec.changed.at) || 0 : 0;
      if (first) say('');
      first = false; showChanged(); loadDrafts(false); if (!$('ex').open) draw();
    }, function () { say('Could not load this class. Check your internet and open this page again.', true); });
    stopWatch = function () { ref.off('value', on); };
  }
  document.querySelectorAll('.tabs button').forEach(function (b) { b.addEventListener('click', function () { tab = b.dataset.tab; if (tab === 'now') loadBoys(); draw(); }); });
  window.addEventListener('beforeunload', function (e) { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });

  function value(p) { return db.ref(p).once('value').then(function (s) { return s.val(); }); }
  // The class times, from the ONE place they are set: the Class times page (B3 ET and WT: their own timetable).
  function loadTimes(id) {
    var b3 = D && D.isB3(id), path = b3 ? 'b3Games/siteSettings/classAccess/' + id : 'multiplayerCenter/workspaces/' + wid + '/classes/' + id + '/schedule';
    value(path).then(function (v) {
      if (id !== cid) return;
      var access = {}; access[id] = v;
      times = b3 ? D.timesOf(id, { settings: { classAccess: access } }) : (v && v.days && typeof v.days === 'object' ? v.days : {});
      ['every', 'fri'].forEach(function (k) { if (!dirty[k]) drafts[k] = draftOf(k); });
      if (!$('ex').open) draw();
    }, function () { if (id === cid) { times = {}; say('Could not load the class times. Check your internet and open this page again.', true); draw(); } });
  }
  // Only the ids of all classes (for the owner), never the whole class records.
  function allClassIds() {
    return user.getIdToken().then(function (token) {
      return fetch(String(window.B3_FIREBASE_CONFIG.databaseURL).replace(/\/$/, '') + '/b3Games/workspaces/' + encodeURIComponent(wid) + '/classes.json?shallow=true&auth=' + encodeURIComponent(token));
    }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (ids) { return Object.keys(ids || {}); });
  }
  // A boy, or nobody signed in: nothing of the page, one plain line.
  function notOpen(text) { document.body.classList.add('closed'); say(text || 'This page is for teachers. Sign in on Teacher Home first.'); }
  // Is the new lock in charge? The tag at the top says it plainly; the owner also gets the switch.
  function status(body) {
    return user.getIdToken().then(function (token) {
      return fetch(STATUS_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body || {}) });
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status); return j; }); });
  }
  function showLive() {
    var tag = $('notYet');
    tag.hidden = liveOn === null;
    tag.className = liveOn ? 'live' : '';
    tag.textContent = liveOn ? 'In use: boys see exactly what is open here' : 'Not in use yet: you can fill it in, nothing follows it yet';
    tag.title = liveOn ? 'The site follows this page now.' : 'Boys see no change from this page yet.';
    var box = $('switchBox');
    if (!box) return;
    box.hidden = !isOwner || switchOn === null;
    $('switchBtn').textContent = switchOn ? 'Turn off the new lock' : 'Turn on the new lock';
    $('switchBtn').className = switchOn ? 'off' : 'on';
  }
  function checkLive(forClass) {
    return status({ classId: forClass }).then(function (j) {
      liveOn = j.on === true; if (j.owner && j.switch) { isOwner = true; switchOn = j.switch.on === true; } showLive();
    }, function () { /* the tag stays as it was */ });
  }
  $('switchBtn') && $('switchBtn').addEventListener('click', function () {
    var turnOn = !switchOn;
    var ask = turnOn ? 'Turn on the new lock for EVERY class now?\n\nEverything is closed for boys except what teachers opened on this page. Class Pointer stays open.'
      : 'Turn off the new lock for the whole site now?\n\nEvery class goes back to the old locks at once. What teachers set here is kept.';
    if (!window.confirm(ask)) return;
    $('switchBtn').disabled = true; say(turnOn ? 'Turning on…' : 'Turning off…');
    post({ action: 'switch', on: turnOn }).then(function (j) {
      switchOn = j.on === true; liveOn = switchOn; showLive(); say(switchOn ? 'The new lock is on for every class.' : 'The new lock is off. The whole site is back on the old locks.');
    }, function (e) { say(e.message, true); }).then(function () { $('switchBtn').disabled = false; });
  });
  // The classes this teacher teaches (his own list); the owner and admins: every class.
  function teacherClassIds() {
    return value('b3Games/workspaces/' + wid + '/teachers/' + user.uid + '/classIds').then(function (m) {
      return Object.keys(m && typeof m === 'object' ? m : {}).filter(function (k) { return m[k] === true; });
    });
  }
  async function start() {
    var claims = (await user.getIdTokenResult()).claims || {};
    if (claims.b3StudentId) return notOpen('This page is for teachers.');
    isOwner = String(user.email || '').toLowerCase() === OWNER_EMAIL && user.emailVerified === true;
    var admin = isOwner ? null : await value('b3Games/admins/' + user.uid).catch(function () { return null; });
    var seesAll = isOwner || !!(admin && admin.active !== false);
    document.body.classList.remove('closed');
    var ids = seesAll ? await allClassIds() : await teacherClassIds();
    var found = await Promise.all(ids.filter(function (id) { return VALID.test(id); }).map(function (id) {
      var base = 'b3Games/workspaces/' + wid + '/classes/' + id;
      return Promise.all([value(base + '/name'), value(base + '/active')]).then(function (r) { return r[1] === false ? null : { id: id, name: label(id, r[0]) }; }, function () { return null; });
    }));
    classes = found.filter(Boolean).sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true }); });
    if (!classes.length) { $('list').textContent = ''; say('No class was found for this account.', true); return; }
    var asked = params.get('class') || '', saved = '';
    try { saved = localStorage.getItem('b3OneLockClass') || ''; } catch (e) { /* none */ }
    var has = function (id) { return classes.some(function (c) { return c.id === id; }); };
    var first = [asked, saved, classes[0].id].filter(has)[0];
    choose(first);
    checkLive(first);
    setInterval(function () { if (document.visibilityState !== 'hidden' && cid) checkLive(cid); }, 60000);
  }

  if (!window.firebase || !window.B3_FIREBASE_CONFIG || !L || !P) { say('This page could not load. Open it again.', true); return; }
  if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
  db = firebase.database();
  draw();
  firebase.auth().onAuthStateChanged(function (u) {
    if (!u) { notOpen(); return; }
    if (user) return;
    user = u;
    start().catch(function () { user = null; say('Could not load your classes. Check your internet and open this page again.', true); $('list').textContent = ''; });
  });
})();
