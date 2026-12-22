/* What's open, when (one-lock.html): the teacher's ONE settings page for the new lock (docs/ONE-LOCK-PLAN.md).
   The site follows it once the owner's switch is on (oneLockSwitch); the tag at the top says which. It saves to
   b3Games/workspaces/<w>/oneLock/<class> through the server (oneLockSave); the database rules let nobody write there from a browser.
   SIMPLE (owner, 20 Dec 2026: "Simplicity is the key"). The page opens on Right now: one line saying what is open, and four big
   buttons (Davening, Tools, Learning games, Recess games). One tap on a closed group asks how long (15 min, 30 min, until the time
   ends) and opens it for the whole class; one tap on a group opened that way closes it again. One item, or some boys: "Pick one item…".
   "Set the plan" (Schedules) holds what repeats every day, all on one table: School days and Friday from the Class times page,
   then After school and Days off. No tabs and no More (owner, 21 Dec 2026).
   In each time a whole group opens with one tap, and Exceptions open or lock one item.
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
    every: { part: 'class', day: 'every' },
    fri: { part: 'class', day: 'fri' },
    free: { part: 'free', day: 'every' },
    off: { part: 'free', day: 'off' }
  };
  var KEYS = ['every', 'fri', 'free', 'off'];
  var db = null, user = null, classes = [], cid = '', rec = null, seen = 0, times = null;
  // 'now' (the main screen) or 'plan' (Schedules: its own page, one-lock.html?page=plan, reached by a small link).
  var view = params.get('page') === 'plan' || TABS[params.get('tab')] ? 'plan' : 'now';
  var D = window.B3ClassDay;
  var drafts = {}, dirty = {}, saving = false, stopWatch = null, boys = null;
  // pic: what is open right now for this class, from the server: the real answer while the new lock is in charge, else its preview.
  var pic = null, asking = '';
  var nowPick = {}, nowWho = 'class', nowBoys = {}, exRow = null, exCat = 'tools';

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
  // The icon and name the boys see on their own tiles (shared/one-lock-icons.js).
  var shown = function (item) { return window.B3ItemIcons ? window.B3ItemIcons.iconFor(item) : { icon: '', kind: '', name: item.name }; };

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
  // The weekday whose times the School days show: the first of Monday to Thursday that has class.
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
  // Schedules shows every part at once, in one table (owner, 21 Dec 2026: "Show every row right away… Simplicity is the key"):
  // School days (class times and breaks), Friday, After school, Days off. No tabs, no More.
  var SECTION = { every: 'School days', fri: 'Friday', free: 'After school', off: 'Days off' };
  // A dot after a part's name while it has unsaved changes.
  function drawHeads() {
    document.querySelectorAll('#pane [data-head]').forEach(function (h) { var k = h.getAttribute('data-head'); h.textContent = SECTION[k] + (dirty[k] ? ' •' : ''); });
  }
  function draw() {
    document.body.classList.toggle('plan', view === 'plan');
    $('planView').hidden = view !== 'plan';
    drawNow();
    var pane = $('pane'); pane.textContent = '';
    $('save').disabled = saving || !isDirty();
    if (!cid || view !== 'plan') return;
    var cols = L.CATEGORIES.length + 3;
    var head = el('tr', {}, [el('th', { text: 'From – to' })].concat(L.CATEGORIES.map(function (c) { return el('th', { text: nameOfCat(c.id) }); })).concat([el('th', { text: 'Exceptions' }), el('th', {})]));
    var table = el('table', { 'aria-label': 'Schedules' }, [el('thead', {}, [head])]);
    KEYS.forEach(function (key) { table.appendChild(section(key, cols)); });
    pane.appendChild(table);
    drawHeads();
  }
  // One part: a heading row, then its times (or a short line saying why there are none).
  function section(key, cols) {
    var d = drafts[key], body = el('tbody', { 'data-sec': key }), extra = [];
    var linked = key === 'every' || key === 'fri';
    var line = function (text, kids) { body.appendChild(el('tr', { className: 'note' }, [el('td', { colSpan: cols }, [text ? el('span', { className: 'empty', text: text }) : null].concat(kids || []))])); };
    if (key === 'every') extra.push(timesLink());
    var noFri = key === 'fri' && times && !dayWindows('fri').length;
    if (key === 'fri' && times && !noFri && drafts.every.rows.length) {
      var box = el('span', { className: 'choice', role: 'radiogroup', 'aria-label': 'Friday' });
      [['same', 'Same as school days'], ['own', 'Its own choices']].forEach(function (o) {
        var r = el('input', { type: 'radio', name: 'fri', value: o[0], checked: d.mode === o[0] });
        r.addEventListener('change', function () { d.mode = o[0]; d.rows = linkedRows('fri', o[0] === 'own' ? rowsToSaved(d.rows) : rec && rec.class && rec.class.every); touch('fri'); draw(); });
        box.appendChild(el('label', {}, [r, document.createTextNode(o[1])]));
      });
      extra.push(box);
    }
    body.appendChild(el('tr', { className: 'sec' }, [el('th', { colSpan: cols, scope: 'rowgroup' }, [el('span', { 'data-head': key, text: SECTION[key] })].concat(extra))]));
    if (linked && !times) { line('Loading the class times…'); return body; }
    if (key === 'every' && !d.rows.length) { line('This class has no class times yet. Set them on the Class times page, then choose what is open in each one here.'); return body; }
    if (key === 'fri' && (noFri || !drafts.every.rows.length)) { if (noFri) line('No class on Friday on the Class times page, so Friday is a day off.'); return body; }
    if (key === 'fri' && d.mode !== 'own') return body;
    d.rows.forEach(function (r, i) { body.appendChild(slotRow(d, key, r, i)); });
    if (!linked) {
      var add = el('button', { type: 'button', className: 'small light', text: '+ Add a time', 'aria-label': SECTION[key] + ': add a time' });
      add.addEventListener('click', function () {
        var last = d.rows[d.rows.length - 1], start = last && minute(last.end) > 0 && minute(last.end) < 1410 ? last.end : (key === 'free' ? '17:00' : '09:00');
        var m = minute(start) + 30, end = m >= 1440 ? '23:59' : String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
        var used = d.rows.map(function (x) { return x.id; }), id = 's1';
        for (var k = 1; used.indexOf(id) >= 0; k++) id = 's' + k;
        d.rows.push({ id: id, start: start, end: end, open: {}, items: {}, early: false });
        touch(key); draw();
      });
      line(d.rows.length ? '' : 'No times yet, so everything is locked.', [add]);
    }
    return body;
  }
  // Saved shape of linked rows, to start Friday's own choices from what the School days show.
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
  function timesLink() { return el('a', { href: 'class-schedule.html?class=' + encodeURIComponent(cid), className: 'timesLink', text: 'Change the times on the Class times page' }); }
  // One time: from – to (class times and breaks are named, from the Class times page), the four groups, exceptions, remove.
  function slotRow(d, key, r, i) {
    var cells, who = SECTION[key] + ': ';
    if (r.linked) cells = [el('td', { className: r.id.charAt(0) === 'b' ? 'when brk' : 'when' }, [el('b', { text: r.name }), document.createTextNode(' ' + show12(r.start) + ' – ' + show12(r.end))])];
    else {
      var from = el('input', { type: 'time', value: r.start, 'aria-label': who + 'starts' }), to = el('input', { type: 'time', value: r.end, 'aria-label': who + 'ends' });
      from.addEventListener('change', function () { r.start = from.value; touch(key); drawHeads(); });
      to.addEventListener('change', function () { r.end = to.value; touch(key); drawHeads(); });
      cells = [el('td', {}, [from, document.createTextNode(' – '), to])];
    }
    L.CATEGORIES.forEach(function (c) {
      var b = el('button', { type: 'button', className: 'cat', text: r.open[c.id] ? 'Open' : '—', 'aria-pressed': String(!!r.open[c.id]), 'aria-label': who + nameOfCat(c.id) + ' ' + (i + 1) });
      b.addEventListener('click', function () { if (r.open[c.id]) delete r.open[c.id]; else r.open[c.id] = true; touch(key); draw(); });
      cells.push(el('td', {}, [b]));
    });
    // The exceptions are named on the button, so they show at a glance: "Homework ✓", "Checkers ✕".
    var names = Object.keys(r.items).map(function (id) { return nameOf(id) + (r.items[id] ? ' ✓' : ' ✕'); });
    var ex = el('button', { type: 'button', className: 'small light', text: names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '') : 'Exceptions', title: names.join(', '), 'aria-label': who + 'Exceptions ' + (i + 1) });
    ex.addEventListener('click', function () { openExceptions(r, key); });
    var del = el('button', { type: 'button', className: 'small grey', text: '✕', title: 'Remove this time', 'aria-label': who + 'remove time ' + (i + 1) });
    del.addEventListener('click', function () { d.rows.splice(i, 1); touch(key); draw(); });
    cells.push(el('td', {}, [ex]), el('td', {}, r.linked ? [] : [del]));
    return el('tr', { className: 'slot' }, cells);
  }

  // ---------- exceptions ----------
  function subtabs(box, current, pick) {
    box.textContent = '';
    L.CATEGORIES.forEach(function (c) {
      var b = el('button', { type: 'button', role: 'tab', text: nameOfCat(c.id), 'aria-selected': String(c.id === current) });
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

  // ---------- The main screen: one big answer, four rows, one small link ----------
  // On this page the Tools group is called Learning (owner, 20 Dec 2026).
  var GROUP_NAME = { tools: 'Learning' };
  var nameOfCat = function (cat) { return GROUP_NAME[cat] || (L.CATEGORIES.filter(function (c) { return c.id === cat; })[0] || {}).name || cat; };
  function activeNow() {
    var list = rec && rec.now || {}, t = Date.now();
    return Object.keys(list).filter(function (id) { return list[id] && Number(list[id].until) > t; }).map(function (id) { return Object.assign({ id: id }, list[id]); });
  }
  var idsOf = function (cat) { return itemsOf(cat).map(function (i) { return i.id; }); };
  var isOpenNow = function (id) { return !!pic && pic.open.indexOf(id) >= 0; };
  // A group: 'open' (all of it), 'some' (part of it), 'closed'; until = when the open part closes (0 = not known / past midnight).
  function groupState(cat) {
    var ids = idsOf(cat), open = ids.filter(isOpenNow);
    var ends = open.map(function (id) { return Number(pic.closes[id]) || 0; }).filter(Boolean);
    return { state: !open.length ? 'closed' : open.length === ids.length ? 'open' : 'some', open: open, until: ends.length ? Math.min.apply(null, ends) : 0 };
  }
  // What is open, said by group: a whole group by its name, else the items.
  function openList() {
    var out = [];
    L.CATEGORIES.forEach(function (c) {
      var g = groupState(c.id);
      if (g.state === 'open') out.push(nameOfCat(c.id));
      else g.open.forEach(function (id) { out.push(nameOf(id)); });
    });
    return out;
  }
  function drawBanner() {
    var box = $('banner'), title = $('bannerTitle'), list = $('bannerList'), pre = $('bannerPreview');
    if (!cid || !pic) { box.removeAttribute('data-state'); title.textContent = cid ? 'Checking…' : ''; list.textContent = ''; pre.hidden = true; return; }
    var open = openList();
    box.setAttribute('data-state', open.length ? 'open' : 'closed');
    title.textContent = open.length ? 'The site is OPEN for your boys right now' : 'The site is CLOSED for your boys right now';
    list.textContent = open.length ? 'Open: ' + open.join(', ') + '. Class Pointer always works.' : 'Only Class Pointer works.';
    // The owner's switch is off: say plainly that this is what the boys WILL get.
    pre.hidden = liveOn === true;
    pre.textContent = 'Not in use yet: this is what your boys will have once the new lock is turned on.';
  }
  function drawNow() {
    drawBanner();
    var box = $('rows'); box.textContent = '';
    if (!cid) return;
    L.CATEGORIES.forEach(function (c) {
      var g = pic ? groupState(c.id) : { state: 'closed', until: 0 };
      var pill = !pic ? '…' : g.state === 'open' ? 'Open' : g.state === 'some' ? 'Partly open' : 'Closed';
      var until = g.state !== 'closed' && g.until ? 'until ' + when(g.until) : '';
      var b = el('button', { type: 'button', className: 'grow', 'data-cat': c.id, 'data-state': g.state, 'aria-label': nameOfCat(c.id) + ': ' + pill, disabled: saving || !pic },
        [el('b', { text: nameOfCat(c.id) }), el('span', { className: 'until', text: until }), el('span', { className: 'pill', text: pill })]);
      b.title = g.state === 'open' ? 'Tap to close it until this class or break ends' : 'Tap to open it until this class or break ends';
      b.addEventListener('click', function () { tapGroup(c.id, g); });
      box.appendChild(b);
    });
  }
  // When an Open now ends: the end of the class time or break running now. Worked out with the class's times from the Class times
  // page, exactly as the server does (withTimes), so the button, the message and the row all say the same time (owner, 20 Dec 2026:
  // the page said "until midnight tonight" while the row said the class's real end).
  function endsNow() { return L.openNowEnds(L.withTimes(rec || null, times || {}), Date.now()); }
  // One tap switches the whole group, for the whole class, until this class or break ends.
  function tapGroup(cat, g) {
    var on = g.state !== 'open', ends = endsNow();
    notes([]);
    send({ action: 'openNow', who: 'class', items: idsOf(cat), on: on }, nameOfCat(cat) + (on ? ' is open' : ' is closed') + ' until ' + when(ends) + '.', true);
  }

  // ---------- Open one game for some boys… ----------
  function drawOne() {
    // Every item on one screen, as the icon and name the boys see on their own tiles, under a small heading per group. No tabs, no search.
    var box = $('oneItems');
    box.textContent = '';
    L.CATEGORIES.forEach(function (c) {
      var items = itemsOf(c.id);
      if (!items.length) return;
      var tiles = el('div', { className: 'tiles' });
      items.forEach(function (i) {
        var look = shown(i), icon;
        if (look.kind === 'img') icon = el('img', { className: 'ic', src: look.icon, alt: '' });
        else icon = el('span', { className: 'ic' + (look.kind === 'rashi' ? ' rashi' : ''), text: look.icon });
        icon.setAttribute('aria-hidden', 'true');
        var b = el('button', { type: 'button', className: 'tile', 'aria-pressed': String(!!nowPick[i.id]), 'data-item': i.id }, [icon, el('span', { className: 'nm', text: look.name })]);
        b.addEventListener('click', function () { if (nowPick[i.id]) delete nowPick[i.id]; else nowPick[i.id] = true; drawOne(); });
        tiles.appendChild(b);
      });
      box.appendChild(el('section', { className: 'grp', 'data-cat': c.id }, [el('h3', { text: nameOfCat(c.id) }), tiles]));
    });
    var picked = Object.keys(nowPick);
    $('oneTitle').textContent = picked.length ? 'Open ' + picked.map(function (id) { return shown({ id: id, name: nameOf(id) }).name; }).join(', ') : 'Open one game for some boys';
    var who = $('oneWho'); who.textContent = '';
    [['boys', 'Some boys'], ['class', 'The whole class']].forEach(function (o) {
      var r = el('input', { type: 'radio', name: 'who', value: o[0], checked: nowWho === o[0] });
      r.addEventListener('change', function () { nowWho = o[0]; if (o[0] === 'boys') loadBoys(); drawOne(); });
      who.appendChild(el('label', {}, [r, document.createTextNode(o[1])]));
    });
    var list = $('oneBoys'); list.textContent = ''; list.hidden = nowWho !== 'boys';
    if (nowWho === 'boys') {
      if (!boys) list.appendChild(el('p', { className: 'empty', text: 'Loading the boys…' }));
      else if (!boys.length) list.appendChild(el('p', { className: 'empty', text: 'No boys in this class yet.' }));
      else boys.forEach(function (b) {
        var c = el('button', { type: 'button', className: 'chip', text: b.name, 'aria-pressed': String(!!nowBoys[b.id]) });
        c.addEventListener('click', function () { if (nowBoys[b.id]) delete nowBoys[b.id]; else nowBoys[b.id] = true; drawOne(); });
        list.appendChild(c);
      });
    }
    var go = $('oneGo'), ready = picked.length && (nowWho === 'class' || Object.keys(nowBoys).length);
    go.textContent = '';
    go.appendChild(el('button', { type: 'button', text: 'Open until ' + when(endsNow()), disabled: saving || !ready, onclick: openOne }));
    go.appendChild(el('button', { type: 'button', className: 'light', text: 'Cancel', onclick: function () { $('one').close(); } }));
    // What is open for some boys now, each with End now (they also end by themselves).
    var mine = $('oneNow'); mine.textContent = '';
    activeNow().filter(function (n) { return n.who === 'boys'; }).forEach(function (n) {
      var whom = Object.keys(n.boys || {}).map(function (id) { var b = (boys || []).filter(function (x) { return x.id === id; })[0]; return b ? b.name : 'a boy'; }).join(', ');
      var end = el('button', { type: 'button', className: 'small grey', text: 'End now', disabled: saving });
      end.addEventListener('click', function () { send({ action: 'endNow', id: n.id }, 'Ended.').then(function () { if ($('one').open) drawOne(); }); });
      mine.appendChild(el('div', {}, [el('span', { text: '⚡ ' + Object.keys(n.items || {}).map(nameOf).join(', ') + ' · ' + whom + ' · until ' + when(n.until) }), end]));
    });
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
      if ($('one').open) drawOne();
    }, function () { boys = []; say('Could not load the boys of this class.', true); });
  }
  function openOne() {
    var body = { action: 'openNow', who: nowWho, items: Object.keys(nowPick) };
    if (nowWho === 'boys') body.boys = Object.keys(nowBoys);
    $('one').close();
    send(body, 'Opened.', true).then(function (ok) { if (ok) { nowPick = {}; nowBoys = {}; } });
  }
  $('pickOne').addEventListener('click', function () { nowPick = {}; nowBoys = {}; nowWho = 'boys'; loadBoys(); drawOne(); $('one').showModal(); });

  // ---------- saving (only through the server) ----------
  function post(body) {
    return user.getIdToken().then(function (token) {
      return fetch(SAVE_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(Object.assign({ classId: cid }, body)) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not save. Try again.'); return j; }); });
  }
  function took(record) { rec = record || null; seen = rec && rec.changed ? Number(rec.changed.at) || 0 : seen; showChanged(); }
  function send(body, done, warn) {
    saving = true; say('Saving…'); notes([]); draw();
    return post(body).then(function (j) { saving = false; took(j.record); say(done); checkLive(cid); if (warn) notes((j.notReached || []).concat(j.clashes || [])); draw(); return true; },
      function (e) { saving = false; say(e.message, true); draw(); return false; });
  }
  $('save').addEventListener('click', function () {
    var keys = KEYS.filter(function (k) { return dirty[k]; });
    for (var i = 0; i < keys.length; i++) {
      var d = drafts[keys[i]];
      var bad = keys[i] === 'fri' && d.mode === 'own' && !d.rows.length ? 'Friday: add a time, or choose No class on Friday.' : (keys[i] !== 'fri' || d.mode === 'own') ? problem(d.rows) : '';
      if (bad) { say((keys[i] === 'fri' ? '' : SECTION[keys[i]] + ': ') + bad, true); return; }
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
  // His own classes only, in a small picker; with one class, just its name. The owner and admins (every class) also get a find box.
  function pageLinks() {
    var q = cid ? '?class=' + encodeURIComponent(cid) : '';
    $('planLink').href = 'one-lock.html' + (q ? q + '&' : '?') + 'page=plan';
    if (view === 'plan') { $('backLink').href = 'one-lock.html' + q; $('backLink').textContent = "← What's open now"; $('title').textContent = '🗓 Schedules'; document.title = 'Schedules · What\'s open, when'; }
  }
  function drawList() {
    pageLinks();
    var pick = $('pick'), find = $('find').value.trim().toLowerCase(), one = classes.length < 2;
    $('pickBox').hidden = !classes.length;
    $('className').hidden = !one; $('className').textContent = one && classes[0] ? classes[0].name : '';
    pick.hidden = one; $('find').hidden = classes.length < 10;
    pick.textContent = '';
    classes.filter(function (c) { return !find || c.id === cid || c.name.toLowerCase().indexOf(find) >= 0; }).forEach(function (c) {
      pick.appendChild(el('option', { value: c.id, text: c.name, selected: c.id === cid }));
    });
  }
  $('find').addEventListener('input', drawList);
  $('pick').addEventListener('change', function () {
    var id = $('pick').value;
    if (id !== cid && (!isDirty() || confirm('Leave without saving your changes to this class?'))) choose(id); else drawList();
  });
  function choose(id) {
    if (stopWatch) stopWatch();
    if (user && liveOn !== null) checkLive(id);
    cid = id; rec = null; seen = 0; boys = null; nowPick = {}; nowBoys = {}; dirty = {}; times = null; pic = null; asking = ''; notes([]); say('Loading…');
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
      if (forClass !== cid) return; liveOn = j.on === true; var p = liveOn ? j : j.preview; pic = p && Array.isArray(p.open) ? { open: p.open, closes: p.closes || {} } : null; if (j.owner && j.switch) { isOwner = true; switchOn = j.switch.on === true; } showLive(); if (view === 'now') draw(); else drawNow();
    }, function () { /* the tag stays as it was */ });
  }
  $('switchBtn') && $('switchBtn').addEventListener('click', function () {
    var turnOn = !switchOn;
    var ask = turnOn ? 'Turn on the new lock for EVERY class now?\n\nEverything is closed for boys except what teachers opened on this page. Class Pointer stays open.'
      : 'Turn off the new lock for the whole site now?\n\nEvery class goes back to the old locks at once. What teachers set here is kept.';
    if (!window.confirm(ask)) return;
    $('switchBtn').disabled = true; say(turnOn ? 'Turning on…' : 'Turning off…');
    post({ action: 'switch', on: turnOn }).then(function (j) {
      switchOn = j.on === true; liveOn = switchOn; showLive(); checkLive(cid); say(switchOn ? 'The new lock is on for every class.' : 'The new lock is off. The whole site is back on the old locks.');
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
    if (!classes.length) { say('No class was found for this account.', true); return; }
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
    start().catch(function () { user = null; say('Could not load your classes. Check your internet and open this page again.', true); });
  });
})();
