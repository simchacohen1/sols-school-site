/* What's open, when (one-lock.html): the teacher's ONE settings page for the new lock (docs/ONE-LOCK-PLAN.md).
   The site follows it once the owner's switch is on (oneLockSwitch); the tag at the top says which. It saves to
   b3Games/workspaces/<w>/oneLock/<class> through the server (oneLockSave); the database rules let nobody write there from a browser.
   ONE DESIGN (owner, 25 Dec 2026), two parts of one page. RIGHT NOW: every item with its state and its own Open / Close, by group,
   with Open all / Close all, "Choose several" and everything at once; for the whole class or some boys; opening lasts until this class
   or break ends, or 5, 10, 15 or 20 minutes; what was done by hand is listed with End now. WEEKLY SCHEDULE: what repeats, as a
   timetable: School days, Friday and Days off side by side, each from morning to night. No tabs in it and no More (21 Dec 2026).
   "Edit" on a block opens or closes whole groups, and single tools unlike their group. Class times and recesses can be added, moved
   and removed here too; they are saved where the Class times page keeps them (one place).
   OPEN TO EVERY TEACHER (owner, 20 Dec 2026), for his own classes; the owner and admins see every class. Boys never.
   The owner also gets the switch for the whole site ("Turn off the new lock": one tap back to the old locks).
   The staging build swaps the owner's e-mail for the staging owner's. */
(function () {
  'use strict';
  var L = window.B3OneLock, P = window.B3ArcadeOpen;
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  if (window.parent !== window) document.documentElement.classList.add('framed');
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
  var db = null, user = null, classes = [], cid = '', rec = null, seen = 0, times = null, timesRaw = null, timesDirty = false;
  // 'now' (the main screen) or 'plan' (Schedules: its own page, one-lock.html?page=plan, reached by a small link).
  var view = params.get('page') === 'plan' || TABS[params.get('tab')] ? 'plan' : 'now';
  var D = window.B3ClassDay, S = window.B3ClassSchedule;
  var drafts = {}, dirty = {}, saving = false, stopWatch = null, boys = null;
  // pic: what is open right now for this class, from the server: the real answer while the new lock is in charge, else its preview.
  var pic = null, asking = null, endTimer = null;   // asking: { items, name } waiting for "Close it now" during a break
  var nowPick = {}, nowWho = 'class', nowBoys = {}, nowMinutes = 0, picking = false, boysFor = '';

  function say(text, bad) { var s = $('status'); s.textContent = text || ''; s.className = bad ? 'bad' : ''; }
  // Heads-up after a save: boys an Open now does not reach (another class's time), and clashes with another class's free time.
  var noted = [];   // the lines showing now
  function notes(list) {
    noted = list || [];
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
  var isDirty = function () { return timesDirty || KEYS.some(function (k) { return dirty[k]; }); };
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
  // School days: Monday to Thursday, the days that have class. Their times can be changed on this page while those days all have the
  // same times (else on the Class times page, which shows each day). B3 ET / WT keep theirs in the site settings: Class times page only.
  function schoolDays() { return ['mon', 'tue', 'wed', 'thu'].filter(function (d) { return dayWindows(d).length; }); }
  // Monday-Thursday days without class times while others have them: they count as days off. The page says so, and one tap gives them
  // the same times (Testing class, 24 Dec 2026: only Monday had times, so Thursday was closed although every row showed Open).
  var wholeWeek = false;
  function missingDays() { var ds = schoolDays(); return ds.length && !wholeWeek ? ['mon', 'tue', 'wed', 'thu'].filter(function (d) { return ds.indexOf(d) < 0; }) : []; }
  var DAY_NAMES = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
  function namesOfDays(list) { var n = list.map(function (d) { return DAY_NAMES[d]; }), last = n.pop(); return n.length ? n.join(', ') + ' and ' + last : last; }
  // Why today is a day off, in one line ('' = it is not, or the class times are not loaded).
  function dayOffToday() {
    if (!times || !S.DAYS.some(function (d) { return dayWindows(d).length; })) return '';
    var day = new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' }).toLowerCase();
    return dayWindows(day).length ? '' : 'Today (' + DAY_NAMES[day] + ') has no class times, so it counts as a day off.';
  }
  function schoolDay() { return schoolDays()[0] || 'mon'; }
  var dayKey = function (d) { return dayWindows(d).map(function (w) { return w.start + '-' + w.end; }).join(); };
  function canEditTimes(key) {
    if (!times || saving || (D && D.isB3(cid))) return false;
    var ds = schoolDays();
    return key === 'fri' || ds.every(function (d) { return dayKey(d) === dayKey(ds[0]); });
  }
  // What one time opens: { open: {group: true}, items: {item: true|false} }, from what is saved.
  function choice(s) {
    var open = {}, items = {};
    s = s || {};
    Object.keys(s.open || {}).forEach(function (c) { if (s.open[c] && s.open[c].on === true) open[c] = true; });
    Object.keys(s.items || {}).forEach(function (i) { if (s.items[i] && typeof s.items[i].on === 'boolean') items[i] = s.items[i].on; });
    return { open: open, items: items };
  }
  // A day's class times, each with its own choices and those of the break after it (p1, b1, p2, ... as the server reads them).
  // The choices stay with their time when times are added, moved or removed on this page.
  function winsOf(day, saved) {
    return dayWindows(day).map(function (w, i) { return { start: w.start, end: w.end, p: choice(saved && saved['p' + (i + 1)]), b: choice(saved && saved['b' + (i + 1)]) }; });
  }
  function relink(d) {
    var out = [], list = d.wins;
    list.forEach(function (w, i) {
      out.push({ id: 'p' + (i + 1), start: w.start, end: w.end, name: 'Class time ' + (i + 1), open: w.p.open, items: w.p.items, linked: true, win: i, kind: 'p' });
      var next = list[i + 1];
      if (next && minute(next.start) > minute(w.end)) out.push({ id: 'b' + (i + 1), start: w.end, end: next.start, name: 'Break', open: w.b.open, items: w.b.items, linked: true, win: i, kind: 'b' });
    });
    d.rows = out;
    return d;
  }
  function timesChanged(d, key) {
    d.wins.sort(function (a, b) { return minute(a.start) - minute(b.start); });
    relink(d); timesDirty = true; touch(key); draw();
  }
  function draftOf(key) {
    var t = TABS[key], part = rec && rec[t.part], v = part ? part[t.day] : null;
    if (key === 'every') return relink({ wins: winsOf(schoolDay(), v) });
    if (key === 'fri') {
      var own = !!v && typeof v === 'object';
      return relink({ mode: own ? 'own' : 'same', wins: winsOf('fri', own ? v : part && part.every) });
    }
    return { rows: rowsOf(v) };
  }
  // The whole week as the Class times page saves it, with this page's School days and Friday.
  function weekDraft() {
    var days = {}, ds = schoolDays(), plain = function (list) { return list.map(function (w) { return { start: w.start, end: w.end }; }); };
    S.DAYS.forEach(function (day) { days[day] = plain(dayWindows(day)); });
    if (canEditTimes('every')) (ds.length && !wholeWeek ? ds : ['mon', 'tue', 'wed', 'thu']).forEach(function (day) { days[day] = plain(drafts.every.wins); });
    days.fri = plain(drafts.fri.wins);
    return { days: days };
  }
  // Saves the times in the ONE place they are kept, the same record the Class times page saves (class-schedule.js), so the two pages
  // always show the same times. Whether the class keeps to its times ("Keep to schedule") stays as it is.
  function storeTimes(id, draft) {
    var value = S.toRecord(draft, D.follows(id, timesRaw)), ref = db.ref(timesPath(id));
    return (value ? ref.set(value) : ref.remove()).then(function () { return value; });
  }
  var timesPath = function (id) { return D.isB3(id) ? 'b3Games/siteSettings/classAccess/' + id : 'multiplayerCenter/workspaces/' + wid + '/classes/' + id + '/schedule'; };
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
  function loadDrafts(force) { KEYS.forEach(function (k) { if (force || !dirty[k]) { drafts[k] = draftOf(k); dirty[k] = false; } }); if (force) { timesDirty = false; wholeWeek = false; } }
  function touch(key) { dirty[key] = true; $('save').disabled = saving; say(''); notes([]); }

  // ---------- Weekly schedule: a school timetable (owner, 25 Dec 2026) ----------
  // Three columns: School days, Friday, Days off. Each shows its times from morning to night as labeled blocks (before school, class,
  // recess, after school), and says in words what is open and what is closed in each. "Edit" on a block changes its time, its groups and
  // single tools. The block running now is marked; what was changed by hand for now is said apart, above, because it is not the schedule.
  // Saved exactly as before: School days and Friday by their class times, "free" for before and after school, "off" for days off.
  var SECTION = { every: 'School days', fri: 'Friday', free: 'Before and after school', off: 'Days off' };
  var COLUMNS = [{ key: 'every', title: 'School days', sub: 'Monday – Thursday' }, { key: 'fri', title: 'Friday', sub: '' }, { key: 'off', title: 'Days off', sub: 'Shabbos, Sunday and weekdays without class times' }];
  var editing = null;   // the block in the small window: { col, sec, kind: 'p' class | 'b' recess | 's' other time, win, id }
  var span = function (r) { return show12(r.start) + ' – ' + (r.end === '23:59' ? 'midnight' : show12(r.end)); };
  function hoursOf(col) {
    var w = col === 'off' ? [] : drafts[col].wins;
    return w.length ? { start: minute(w[0].start), end: Math.max.apply(null, w.map(function (x) { return minute(x.end); })) } : null;
  }
  // Friday "Same as school days" shows what the school days have now, also before Save.
  function choicesOf(col, r) {
    if (col !== 'fri' || !r.linked || drafts.fri.mode === 'own') return r;
    return drafts.every.rows.filter(function (x) { return x.id === r.id; })[0] || { open: {}, items: {} };
  }
  // One column's blocks, morning to night. Before / after school is one list for the school days and Friday.
  function blocksOf(col) {
    var h = hoursOf(col), list = [];
    if (col !== 'off') drafts[col].rows.forEach(function (r) { list.push({ col: col, sec: col, r: r, id: r.id, kind: r.kind, name: r.kind === 'b' ? 'Recess' : r.name }); });
    if (col === 'fri' && !h) return [];
    drafts[col === 'off' ? 'off' : 'free'].rows.forEach(function (r) {
      var from = minute(r.start), to = minute(r.end), before = !!h && from < h.start, after = !!h && to > h.end;
      list.push({ col: col, sec: col === 'off' ? 'off' : 'free', r: r, id: r.id, kind: 's',
        name: col === 'off' ? 'Day-off time' : !h ? 'Before or after school' : before && after ? 'Before and after school' : before ? 'Before school' : after ? 'After school' : 'During class hours',
        note: !h || col === 'off' || (to <= h.start || from >= h.end) ? '' : before || after ? 'From ' + show12(hm(h.start)) + ' to ' + show12(hm(h.end)) + ' the class times decide.' : 'Not used: the class times decide then.' });
    });
    return list.sort(function (a, b) { return minute(a.r.start) - minute(b.r.start); });
  }
  var hm = function (m) { return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  // In words: { open: ['Recess games (not Checkers)', 'Homework'], closed: ['Davening', 'the rest of Learning'] }.
  function summary(c) {
    var out = { open: [], closed: [] };
    L.CATEGORIES.forEach(function (cat) {
      var on = !!c.open[cat.id], all = itemsOf(cat.id), odd = all.filter(function (i) { return typeof c.items[i.id] === 'boolean' && c.items[i.id] !== on; }).map(function (i) { return shown(i).name; });
      var names = odd.length > 3 ? odd.slice(0, 2).join(', ') + ' and ' + (odd.length - 2) + ' more' : odd.length > 1 ? odd.slice(0, -1).join(', ') + ' and ' + odd[odd.length - 1] : odd[0], group = nameOfCat(cat.id);
      if (odd.length && odd.length === all.length) { out[on ? 'closed' : 'open'].push(group); return; }   // every tool is unlike its group
      if (on) { out.open.push(group + (odd.length ? ' (not ' + names + ')' : '')); return; }
      if (odd.length) out.open.push(names);
      out.closed.push(odd.length ? 'the rest of ' + group : group);
    });
    return out;
  }
  // Which column and block is the schedule's own answer at this moment (as saved): { col, id } ('' = no time is set for now).
  function runningNow() {
    if (!times || timesDirty) return null;
    var now = new Date(), day = now.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' }).toLowerCase(), m = minute(now.toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }));
    var date = now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }), any = S.DAYS.some(function (d) { return dayWindows(d).length; }), w = dayWindows(day);
    var col = rec && rec.noSchool === date ? 'off' : w.length ? (day === 'fri' ? 'fri' : 'every') : any || day === 'sat' || day === 'sun' ? 'off' : 'every';
    if (col !== 'off' && w.length && m >= minute(w[0].start) && m < Math.max.apply(null, w.map(function (x) { return minute(x.end); }))) { var s = slotNow(); return { col: col, id: s ? s.key : '' }; }
    var part = rec && rec.free, slots = rowsOf(part && part[col === 'off' ? 'off' : 'every']).filter(function (r) { return m >= minute(r.start) && m < (r.end === '23:59' ? 1440 : minute(r.end)); });
    return { col: col, id: slots.length ? slots[slots.length - 1].id : '' };
  }
  // A dot after a column's name while it has unsaved changes.
  function drawHeads() {
    document.querySelectorAll('#pane [data-head]').forEach(function (h) { var k = h.getAttribute('data-head'); h.textContent = SECTION[k] + (dirty[k] || (k === 'every' && dirty.free) ? ' •' : ''); });
  }
  function draw() {
    document.body.classList.toggle('plan', view === 'plan');
    $('planView').hidden = view !== 'plan';
    drawNow();
    var pane = $('pane'), scroll = pane.scrollTop; pane.textContent = '';
    $('save').disabled = saving || !isDirty();
    $('unsaved').hidden = !isDirty();
    if (!cid || view !== 'plan') return;
    drawToday();
    COLUMNS.forEach(function (c) { pane.appendChild(column(c)); });
    drawHeads(); pane.scrollTop = scroll;
  }
  // Two separate lines: what the schedule says now, and what somebody changed by hand for now (it does not change the schedule).
  function drawToday() {
    var box = $('today'), run = runningNow(), hand = activeNow().filter(function (n) { return n.items && Object.keys(n.items).length && !replaced(n); });
    box.textContent = '';
    if (!times) return;
    var b = run && run.id ? blocksOf(run.col).filter(function (x) { return x.id === run.id && (x.kind !== 's' || x.sec === (run.col === 'off' ? 'off' : 'free')); })[0] : null;
    box.appendChild(el('span', { className: 'sched', id: 'schedNow' }, [el('b', { text: '🗓 On the schedule now: ' }), document.createTextNode(!run ? 'save your changes to see it.' : b ? b.name + ', ' + span(b.r) : 'no time is set for now, so everything is closed.')]));
    if (!hand.length) return;
    if (!boys && hand.some(function (n) { return n.who === 'boys'; })) loadBoys();
    var said = hand.sort(function (x, y) { return Number(y.at) - Number(x.at); }).map(function (n) {
      var ids = Object.keys(n.items), on = ids.some(function (id) { return n.items[id]; }), names = Object.keys(n.boys || {}).map(boyName);
      return whatOf(ids) + (on ? ' open' : ' closed') + (n.who === 'boys' ? ' for ' + (names.length > 2 ? names.length + ' boys' : names.join(' and ')) : '') + ' until ' + when(n.until);
    });
    box.appendChild(el('span', { className: 'hand', id: 'handNow', title: said.join(' · ') }, [el('b', { text: '⚡ Changed by hand, for now only: ' }), document.createTextNode(said.slice(0, 2).join(' · ') + (said.length > 2 ? ' · ' + (said.length - 2) + ' more' : '') + ' '),
      el('a', { href: $('backLink').href, text: 'See Right now' })]));
  }
  function column(c) {
    var key = c.key, d = drafts[key], run = runningNow(), today = !!run && run.col === key, box = el('section', { className: 'col', 'data-sec': key, 'aria-label': c.title });
    var line = function (text, kids) { box.appendChild(el('div', { className: 'note' }, [el('span', { text: text })].concat(kids || []))); };
    var head = el('div', { className: 'colhead' }, [el('h2', { 'data-head': key, text: c.title }), c.sub ? el('span', { className: 'sub', text: c.sub }) : null, today ? el('span', { className: 'todayTag', text: 'Today' }) : null]);
    box.appendChild(head);
    if (key !== 'off' && !times) { line('Loading the class times…'); return box; }
    var edit = key !== 'off' && canEditTimes(key), adds = el('div', { className: 'adds' });
    if (key === 'fri' && d.wins.length && drafts.every.wins.length) {
      var pick = el('span', { className: 'choice', role: 'radiogroup', 'aria-label': 'Friday' });
      [['same', 'Same as school days'], ['own', 'Its own choices']].forEach(function (o) {
        var r = el('input', { type: 'radio', name: 'fri', value: o[0], checked: d.mode === o[0] });
        r.addEventListener('change', function () { fridayMode(o[0]); });
        pick.appendChild(el('label', {}, [r, document.createTextNode(o[1])]));
      });
      head.appendChild(pick);
    }
    if (key === 'every') {
      var missing = missingDays();
      if (missing.length) line('These times are for ' + namesOfDays(schoolDays()) + ' only. ' + namesOfDays(missing) + (missing.length > 1 ? ' have no class times, so they are days off.' : ' has no class times, so it is a day off.'),
        edit ? [addButton('School days: use these times Monday to Thursday', 'Use them Monday–Thursday', function () { wholeWeek = true; timesDirty = true; touch('every'); draw(); })] : []);
      if (!d.wins.length) line('This class has no class times yet. Add them here (or on the Class times page), then choose what is open in each one.');
    }
    if (key === 'fri' && !d.wins.length) line('No class on Friday, so Friday is a day off: the Days off times count.');
    if (key === 'every' && !edit && !saving) line(D && D.isB3(cid) ? 'B3 ET and B3 WT: change their class times on the Class times page.' : 'Your school days have different times (' + DAY_NAMES[schoolDay()] + '’s are shown), so change them on the Class times page, which shows each day.');
    var list = blocksOf(key);
    list.forEach(function (b) { box.appendChild(blockCard(b, today && run.id === b.id)); });
    if (key === 'off' && !list.length) line('No times yet, so everything is closed all day.');
    else if (list.length) box.appendChild(el('p', { className: 'rest', text: 'Any other time: everything is closed.' }));
    if (edit && d.wins.length < S.MAX_PER_DAY) adds.appendChild(addButton(SECTION[key] + ': add a class time', '+ Class time', function () { addClassTime(d, key); }));
    if (key === 'every') { adds.appendChild(addButton('Before and after school: add a time', '+ Before or after school', function () { addFree('free', key); })); adds.appendChild(timesLink()); }
    if (key === 'off') adds.appendChild(addButton('Days off: add a time', '+ Time', function () { addFree('off', key); }));
    if (adds.childNodes.length) box.appendChild(adds);
    return box;
  }
  function blockCard(b, now) {
    var s = summary(choicesOf(b.col, b.r)), edit = 'Edit ' + SECTION[b.col] + ': ' + b.name + ', ' + span(b.r);
    var kids = [el('div', { className: 'top' }, [el('b', { text: b.name }), el('span', { className: 'time', text: span(b.r) }), now ? el('span', { className: 'nowTag', text: 'Now' }) : null,
      el('button', { type: 'button', className: 'small light', text: '✎ Edit', 'aria-label': edit, disabled: saving, onclick: function () { openEdit(b); } })])];
    kids.push(el('div', { className: 'says open' }, [el('b', { text: 'Open: ' }), document.createTextNode(s.open.length ? s.open.join(', ') : 'nothing')]));
    if (s.closed.length) kids.push(el('div', { className: 'says closed' }, [el('b', { text: 'Closed: ' }), document.createTextNode(s.closed.join(', '))]));
    if (b.note) kids.push(el('div', { className: 'says', text: b.note }));
    var card = el('div', { className: 'block', 'data-kind': b.kind === 's' ? 's' : b.kind, 'data-id': b.id }, kids);
    if (now) card.setAttribute('data-now', 'true');
    return card;
  }
  function fridayMode(mode) {
    var d = drafts.fri, src = mode === 'own' ? rowsToSaved(drafts.every.rows) : rec && rec.class && rec.class.every;
    d.mode = mode; d.wins.forEach(function (w, i) { w.p = choice(src && src['p' + (i + 1)]); w.b = choice(src && src['b' + (i + 1)]); });
    relink(d); touch('fri'); draw();
  }
  function addFree(sec, col) {
    var d = drafts[sec], last = d.rows[d.rows.length - 1], h = hoursOf(col), first = sec === 'off' ? '09:00' : h && h.end < 1380 ? hm(h.end) : '17:00';
    var start = last && minute(last.end) > 0 && minute(last.end) < 1410 && (!h || minute(last.end) >= h.end) ? last.end : first;
    var used = d.rows.map(function (x) { return x.id; }), id = 's1';
    for (var k = 1; used.indexOf(id) >= 0; k++) id = 's' + k;
    d.rows.push({ id: id, start: start, end: plus(start, 30), open: {}, items: {}, early: false });
    touch(sec); draw(); openEdit({ col: col, sec: sec, kind: 's', id: id, r: d.rows[d.rows.length - 1] });
  }
  function addButton(aria, text, go) { var b = el('button', { type: 'button', className: 'small light', text: text, 'aria-label': aria }); b.addEventListener('click', go); return b; }
  // "HH:MM" plus some minutes, never past 23:59.
  function plus(t, m) { return hm(Math.min(minute(t) + m, 1439)); }
  // A new class time: 10 minutes after the last one (so a break comes between), 45 minutes long.
  function addClassTime(d, key) {
    var last = d.wins[d.wins.length - 1], start = last ? plus(last.end, 10) : '09:00';
    if (last && minute(last.end) >= 1380) { say('There is no room for another class time after ' + show12(last.end) + '.', true); return; }
    var win = { start: start, end: plus(start, 45), p: choice(), b: choice() };
    d.wins.push(win); timesChanged(d, key);
    openEdit({ col: key, sec: key, kind: 'p', r: d.rows.filter(function (r) { return r.kind === 'p' && d.wins[r.win] === win; })[0] });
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
  function timesLink() { return el('a', { href: 'class-schedule.html?class=' + encodeURIComponent(cid), className: 'timesLink', text: 'Class times page' }); }

  // ---------- Edit one block: its time, its groups, and single tools that differ from their group ----------
  function openEdit(b) {
    editing = { col: b.col, sec: b.sec, kind: b.kind, id: b.r.id, win: b.r.linked ? drafts[b.sec].wins[b.r.win] : null };
    drawEdit(); $('ex').showModal();
  }
  // The block as it is now: class times are found by the time itself, because their number changes when times are added or moved.
  function editRow() {
    var e = editing, d = e && drafts[e.sec];
    return !e ? null : d.rows.filter(function (r) { return r.linked ? r.kind === e.kind && d.wins[r.win] === e.win : r.id === e.id; })[0] || null;
  }
  function timeBox(value, aria, set) {
    var i = el('input', { type: 'time', value: value, 'aria-label': aria });
    i.addEventListener('change', function () { if (i.value) { set(i.value); drawEdit(); } });
    return i;
  }
  function drawEdit() {
    var e = editing, r = editRow(), box = $('exBody');
    if (!r) { $('ex').close(); return; }
    var at = document.activeElement && $('ex').contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : '', scroll = box.scrollTop;
    var d = drafts[e.sec], b = blocksOf(e.col).filter(function (x) { return x.r === r; })[0], who = SECTION[e.sec] + ': ', name = b ? b.name : 'Time', edit = !r.linked || canEditTimes(e.sec);
    $('exTitle').textContent = (e.col === 'every' ? 'School days' : SECTION[e.col]) + ' · ' + name + ', ' + span(r);
    box.textContent = '';
    var row = el('div', { className: 'exTimes' }), del = null, w = r.linked ? d.wins[r.win] : null, n = r.linked ? d.wins[r.win + 1] : null;
    if (!edit) { row.appendChild(el('span', { text: span(r) + '. Change class times on the ' })); row.appendChild(timesLink()); }
    else {
      var from, to, label = r.kind === 'b' ? who + 'recess ' + (r.win + 1) : r.linked ? who + r.name : who + 'time';
      if (r.kind === 'p') {
        from = timeBox(w.start, label + ' starts', function (v) { w.start = v; timesChanged(d, e.sec); });
        to = timeBox(w.end, label + ' ends', function (v) { w.end = v; timesChanged(d, e.sec); });
        del = function () { d.wins.splice(r.win, 1); timesChanged(d, e.sec); };
      } else if (r.kind === 'b') {
        // A recess is the time between two class times: changing it moves the end of one and the start of the next.
        from = timeBox(w.end, label + ' starts', function (v) { w.end = v; timesChanged(d, e.sec); });
        to = timeBox(n.start, label + ' ends', function (v) { n.start = v; timesChanged(d, e.sec); });
        del = function () { w.end = n.end; d.wins.splice(r.win + 1, 1); timesChanged(d, e.sec); };
      } else {
        from = timeBox(r.start, label + ' starts', function (v) { r.start = v; touch(e.sec); draw(); });
        to = timeBox(r.end, label + ' ends', function (v) { r.end = v; touch(e.sec); draw(); });
        del = function () { d.rows.splice(d.rows.indexOf(r), 1); touch(e.sec); draw(); };
      }
      [el('b', { text: 'From' }), from, el('b', { text: 'to' }), to].forEach(function (x) { row.appendChild(x); });
      row.appendChild(el('button', { type: 'button', className: 'small light', text: r.kind === 'b' ? 'Remove (joins the two class times)' : 'Remove this time', 'aria-label': 'Remove this time', onclick: function () { del(); $('ex').close(); } }));
    }
    if (e.sec === 'free') row.appendChild(el('span', { className: 'sub', text: 'Counts on Monday – Thursday and on Friday, outside the class hours.' }));
    box.appendChild(row);
    if (e.sec === 'fri' && d.mode !== 'own') {
      box.appendChild(el('div', { className: 'note' }, [el('span', { text: 'Friday opens the same as the school days. ' }), addButton('Give Friday its own choices', 'Give Friday its own choices', function () { fridayMode('own'); drawEdit(); })]));
      return;
    }
    box.appendChild(el('p', { className: 'exHelp', text: 'Choose Open or Closed for each group. Just one item different? Tap that item.' }));
    var grid = el('div', { className: 'exGroups' });
    L.CATEGORIES.forEach(function (c) {
      var on = !!r.open[c.id], gname = nameOfCat(c.id), seg = el('span', { className: 'segs', role: 'group', 'aria-label': gname });
      [['Open', true], ['Closed', false]].forEach(function (o) {
        seg.appendChild(el('button', { type: 'button', className: 'seg ' + (o[1] ? 'yes' : 'no'), text: o[0], 'aria-pressed': String(on === o[1]), 'aria-label': gname + ': ' + o[0], onclick: function () {
          if (on === o[1]) return;
          if (o[1]) r.open[c.id] = true; else delete r.open[c.id];
          touch(e.sec); draw(); drawEdit();
        } }));
      });
      var chips = el('div', { className: 'chips' });
      itemsOf(c.id).forEach(function (i) {
        var own = typeof r.items[i.id] === 'boolean', open = own ? r.items[i.id] : on, look = shown(i).name, differs = open !== on;
        var chip = el('button', { type: 'button', className: 'chip', 'data-item': i.id, 'data-state': open ? 'on' : 'off', 'data-own': String(own), 'aria-label': look + ': ' + (open ? 'open' : 'closed') + (own ? ', just this item' : ', with its group'), title: own ? 'Tap to follow its group again' : 'Tap to make just this item ' + (on ? 'closed' : 'open') },
          [el('span', { text: (open ? '✓ ' : '✕ ') + look }), own ? el('small', { text: differs ? (open ? 'only this is open' : 'only this is closed') : 'always ' + (open ? 'open' : 'closed') }) : null]);
        chip.addEventListener('click', function () { if (own) delete r.items[i.id]; else r.items[i.id] = !on; touch(e.sec); draw(); drawEdit(); });
        chips.appendChild(chip);
      });
      grid.appendChild(el('section', { 'data-cat': c.id, 'data-on': String(on) }, [el('div', { className: 'exHead' }, [el('h3', { text: gname }), seg]), chips]));
    });
    box.appendChild(grid); box.scrollTop = scroll;
    if (at) { var back = Array.prototype.filter.call(box.querySelectorAll('[aria-label]'), function (x) { return x.getAttribute('aria-label') === at; })[0]; if (back) back.focus({ preventScroll: true }); }
  }
  $('exDone').addEventListener('click', function () { $('ex').close(); });
  $('ex').addEventListener('close', function () { editing = null; loadDrafts(false); draw(); });

  // ---------- Right now: every item with its state and its own Open / Close (one design: owner, 25 Dec 2026) ----------
  // At the top: for whom (the whole class, or some boys) and for how long; they count for every Open below. Then all the items by
  // group. "Choose several" picks items to open or close together. What was opened or closed by hand is listed with End now.
  // On this page the Tools group is called Learning (owner, 20 Dec 2026).
  var GROUP_NAME = { tools: 'Learning' };
  var nameOfCat = function (cat) { return GROUP_NAME[cat] || (L.CATEGORIES.filter(function (c) { return c.id === cat; })[0] || {}).name || cat; };
  function activeNow() {
    var list = rec && rec.now || {}, t = Date.now();
    return Object.keys(list).filter(function (id) { return list[id] && Number(list[id].until) > t; }).map(function (id) { return Object.assign({ id: id }, list[id]); });
  }
  var idsOf = function (cat) { return itemsOf(cat).map(function (i) { return i.id; }); };
  var allIds = function () { return L.CATEGORIES.reduce(function (list, c) { return list.concat(idsOf(c.id)); }, []); };
  var isOpenNow = function (id) { return !!pic && pic.open.indexOf(id) >= 0; };
  // The newest tap wins, for the class or for this boy: the same rule as the server's (shared/one-lock.js openedNow).
  function newestFor(id, boy) {
    var best = null;
    activeNow().forEach(function (n) {
      if (!n.items || typeof n.items[id] !== 'boolean' || !(n.who === 'class' || (boy && n.boys && n.boys[boy] === true))) return;
      if (!best || Number(n.at) > Number(best.at)) best = n;
    });
    return best;
  }
  // A tool switched off for ONE boy (Students & passcodes) stays closed for him, whatever is open for his class: his page checks his
  // own switch first (game-gate.js, the home page). shared/boy-tool-switches.js says which switch goes with which item.
  var W = window.B3BoySwitches;
  var offFor = function (id) { return W && boys ? boys.filter(function (b) { return W.isOff(b.tools, id, P); }) : []; };
  var isOff = function (id, boy) { return offFor(id).some(function (b) { return b.id === boy; }); };
  function isOpenFor(id, boy) { if (isOff(id, boy)) return false; var n = newestFor(id, boy); return n && n.who === 'boys' ? n.items[id] : isOpenNow(id); }
  var chosenBoys = function () { return nowWho === 'boys' ? Object.keys(nowBoys) : []; };
  // One item for whoever is chosen at the top: 'open', 'closed', or 'some' (open for some of the chosen boys only).
  function itemState(id) {
    var who = chosenBoys(), open = who.filter(function (b) { return isOpenFor(id, b); }).length;
    if (!who.length) return isOpenNow(id) ? 'open' : 'closed';
    return !open ? 'closed' : open === who.length ? 'open' : 'some';
  }
  // A group for the whole class: 'open' (all of it), 'some' (part of it), 'closed'; until = when the open part closes (0 = not known).
  function groupState(cat) {
    var ids = idsOf(cat), open = ids.filter(isOpenNow);
    var ends = open.map(function (id) { return Number(pic.closes[id]) || 0; }).filter(Boolean);
    return { state: !open.length ? 'closed' : open.length === ids.length ? 'open' : 'some', open: open, all: ids.length, until: ends.length ? Math.min.apply(null, ends) : 0 };
  }
  // What is open, said by group: a whole group by its name, a few items by theirs, more as "Recess games (5 of 24)".
  function openList() {
    var out = [];
    L.CATEGORIES.forEach(function (c) {
      var g = groupState(c.id);
      if (g.state === 'open') out.push(nameOfCat(c.id));
      else if (g.open.length > 3) out.push(nameOfCat(c.id) + ' (' + g.open.length + ' of ' + g.all + ')');
      else g.open.forEach(function (id) { out.push(nameOf(id)); });
    });
    return out;
  }
  function drawBanner() {
    var box = $('banner'), title = $('bannerTitle'), list = $('bannerList'), pre = $('bannerPreview');
    $('emergencyOff').hidden = !(pic && pic.emergency && isOwner);
    if (!cid || !pic) { box.removeAttribute('data-state'); title.textContent = cid ? 'Checking…' : ''; list.textContent = ''; pre.hidden = true; return; }
    // The owner's lock on everything beats this whole page: say so, instead of only "closed".
    if (pic.emergency) {
      box.setAttribute('data-state', 'emergency'); pre.hidden = true;
      title.textContent = '🚨 The emergency lock is ON: everything is closed for every class';
      list.textContent = 'Only Class Pointer works. What is set here counts again when the emergency lock is turned off' + (isOwner ? '.' : ' by the owner.');
      return;
    }
    var open = openList();
    box.setAttribute('data-state', open.length ? 'open' : 'closed');
    title.textContent = open.length ? 'The site is OPEN for your boys right now' : 'The site is CLOSED for your boys right now';
    list.textContent = open.length ? 'Open: ' + open.join(', ') + '. Class Pointer always works.' : [dayOffToday(), 'Only Class Pointer works.'].filter(Boolean).join(' ');
    // The owner's switch is off: say plainly that this is what the boys WILL get.
    pre.hidden = liveOn === true;
    pre.textContent = 'Not in use yet: this is what your boys will have once the new lock is turned on.';
  }
  // When an Open now ends: the end of the class time or break running now. Worked out with the class's times from the Class times
  // page, exactly as the server does (withTimes), so the button, the message and the row all say the same time (owner, 20 Dec 2026:
  // the page said "until midnight tonight" while the row said the class's real end).
  function endsNow() { return L.openNowEnds(L.withTimes(rec || null, times || {}), Date.now()); }
  // How long to open for (owner, 22 Dec 2026): until this class or break ends, or 5, 10, 15 or 20 minutes. Nothing stays open past the
  // end of the class or break, so minutes that would not fit before it are not offered. After each Open it is "until it ends" again.
  var MINUTES = [5, 10, 15, 20];
  function howLong() {
    var now = Date.now(), ends = endsNow(), slot = slotNow();
    var fit = MINUTES.filter(function (x) { return now + x * 60000 < ends; });
    if (fit.indexOf(nowMinutes) < 0) nowMinutes = 0;
    var text = (slot ? 'Until this ' + (/^b/.test(slot.key) ? 'break' : 'class') + ' ends · ' : 'Until ') + when(ends);
    return [[0, text]].concat(fit.map(function (x) { return [x, x + ' min']; })).map(function (o) {
      return el('button', { type: 'button', className: o[0] ? 'seg mins' : 'seg toEnd', text: o[1], 'aria-pressed': String(nowMinutes === o[0]), 'data-k': 'm' + o[0], onclick: function () { nowMinutes = o[0]; drawNow(); } });
    });
  }
  // The class time or break running now for this class, or undefined.
  function slotNow() {
    var now = Date.now(), m = minute(new Date(now).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }));
    return L.classSlotsOf(L.withTimes(rec || null, times || {}), now).filter(function (s) { return m >= s.start && m < s.end; })[0];
  }
  function breakNow() { var s = slotNow(); return !!s && /^b/.test(s.key || ''); }
  // "Some boys" with nobody chosen yet: nothing can be pressed.
  var ready = function () { return !saving && !!pic && (nowWho === 'class' || chosenBoys().length > 0); };
  // Opens or closes these items for whoever is chosen at the top. Opening: as long as chosen. Closing: until this time ends.
  // Closing a group, several items or everything during a break asks once more (22 Dec 2026: B3 ET was locked in its break).
  function setItems(items, on, name, one) {
    if (!on && !one && breakNow() && !(asking && asking.yes)) { asking = { items: items, name: name }; drawNow(); var k = document.querySelector('#confirm .light'); if (k) k.focus(); return; }
    var body = { action: 'openNow', who: nowWho, items: items, on: on }, whom = chosenBoys();
    if (on && nowMinutes) body.minutes = nowMinutes;
    if (nowWho === 'boys') body.boys = whom;
    asking = null;
    send(body, function (j) { return name + (on ? ' is open' : ' is closed') + (whom.length ? ' for ' + (whom.length === 1 ? boyName(whom[0]) : whom.length + ' boys') : '') + ' until ' + when(j.until) + '.'; }, true)
      .then(function (ok) { if (ok) { nowMinutes = 0; nowPick = {}; picking = false; drawNow(); if (on) stillOff(items, whom); } });
  }
  // What is switched off for a boy, in words. Every Arcade game goes by one switch, so it is said once.
  function offWords(ids) {
    var arcade = function (id) { return W.switchesOf(id, P)[0] === 'multiplayer-center'; }, games = ids.filter(arcade), rest = ids.filter(function (id) { return !arcade(id); });
    return [rest.length ? whatOf(rest) : '', games.length > 1 ? 'all Arcade games' : games.length ? whatOf(games) : ''].filter(Boolean).join(', ');
  }
  // After an Open: the boys it does not reach, because the tool is switched off for them.
  function stillOff(items, whom) {
    var lines = (boys || []).filter(function (b) { return !whom.length || whom.indexOf(b.id) >= 0; }).map(function (b) {
      var ids = items.filter(function (id) { return isOff(id, b.id); });
      return ids.length ? b.name + ': still closed, because it is switched off for him in Students & passcodes (' + offWords(ids) + ').' : '';
    }).filter(Boolean);
    if (lines.length) notes(noted.concat(lines));
  }
  var boyName = function (id) { var b = (boys || []).filter(function (x) { return x.id === id; })[0]; return b ? b.name : 'a boy'; };
  function act(text, aria, items, on, name, one, look) {
    return el('button', { type: 'button', className: 'act ' + (on ? 'open' : 'close') + (look ? ' ' + look : ''), text: text, 'aria-label': aria, 'data-k': aria, disabled: !ready(), onclick: function () { setItems(items, on, name, one); } });
  }
  function drawTools() {
    var who = $('nowWho'), long = $('nowLong'), all = $('nowAll'), list = $('nowBoys'), ask = $('confirm');
    [who, long, all, list, ask].forEach(function (b) { b.textContent = ''; });
    if (asking && !breakNow()) asking = null;
    ask.hidden = !asking; $('tools').hidden = !!asking;
    if (asking) {
      var stop = function () { asking = null; drawNow(); };
      ask.appendChild(el('b', { text: 'It is break until ' + when(endsNow()) + '. Close ' + asking.name + ' now?' }));
      ask.appendChild(el('button', { type: 'button', className: 'act close', text: 'Close it now', disabled: saving, onclick: function () { asking.yes = true; setItems(asking.items, false, asking.name); } }));
      ask.appendChild(el('button', { type: 'button', className: 'light', text: 'Keep it open', onclick: stop }));
      ask.onkeydown = function (e) { if (e.key === 'Escape') stop(); };
    }
    [['class', 'The whole class'], ['boys', 'Some boys…']].forEach(function (o) {
      who.appendChild(el('button', { type: 'button', className: 'seg', text: o[1], 'aria-pressed': String(nowWho === o[0]), 'data-k': 'who' + o[0], onclick: function () { nowWho = o[0]; if (o[0] === 'boys') loadBoys(); drawNow(); } }));
    });
    howLong().forEach(function (b) { long.appendChild(b); });
    var picked = Object.keys(nowPick);
    if (picking) {
      var several = picked.length === 1 ? nameOf(picked[0]) : picked.length + ' items';
      all.appendChild(el('span', { className: 'lab', text: picked.length ? picked.length + ' chosen' : 'Tap the items' }));
      [['Open', true], ['Close', false]].forEach(function (o) {
        var b = act(o[0], o[0] + ' the chosen items', picked, o[1], several);
        if (!picked.length) b.disabled = true;
        all.appendChild(b);
      });
      all.appendChild(el('button', { type: 'button', className: 'light', text: 'Cancel', 'data-k': 'several', onclick: function () { picking = false; nowPick = {}; drawNow(); } }));
    } else {
      all.appendChild(el('button', { type: 'button', className: 'light', id: 'several', text: 'Choose several', 'data-k': 'several', disabled: !ready(), onclick: function () { picking = true; nowPick = {}; drawNow(); } }));
      all.appendChild(act('Open everything', 'Open everything', allIds(), true, 'Everything'));
      all.appendChild(act('Close everything', 'Close everything', allIds(), false, 'Everything'));
    }
    list.hidden = nowWho !== 'boys';
    if (nowWho !== 'boys') return;
    if (!boys) list.appendChild(el('span', { className: 'empty', text: 'Loading the boys…' }));
    else if (!boys.length) list.appendChild(el('span', { className: 'empty', text: 'No boys in this class yet.' }));
    else {
      list.appendChild(el('span', { className: 'lab', text: chosenBoys().length ? 'Boys:' : 'Tap the boys:' }));
      boys.forEach(function (b) {
        list.appendChild(el('button', { type: 'button', className: 'chip', text: b.name, 'aria-pressed': String(!!nowBoys[b.id]), 'data-k': 'b' + b.id, onclick: function () { if (nowBoys[b.id]) delete nowBoys[b.id]; else nowBoys[b.id] = true; drawNow(); } }));
      });
    }
  }
  function drawItem(i) {
    var look = shown(i), state = pic ? itemState(i.id) : '', icon;
    if (look.kind === 'img') icon = el('img', { className: 'ic', src: look.icon, alt: '' });
    else icon = el('span', { className: 'ic' + (look.kind === 'rashi' ? ' rashi' : ''), text: look.icon });
    if (/^[A-Z]{3}/.test(look.icon || '')) icon.className += ' word';
    icon.setAttribute('aria-hidden', 'true');
    var ends = state === 'open' && !chosenBoys().length && Number(pic.closes[i.id]) || 0;
    var says = !state ? '…' : state === 'some' ? chosenBoys().filter(function (b) { return isOpenFor(i.id, b); }).length + ' of ' + chosenBoys().length + ' boys' : state === 'open' ? 'Open' + (ends ? ' until ' + when(ends).replace('midnight tonight', 'midnight') : '') : 'Closed';
    // Switched off for some boys: said on the item itself, because "Open" is not true for them.
    var off = offFor(i.id), chosen = chosenBoys(), who = off.filter(function (b) { return !chosen.length || chosen.indexOf(b.id) >= 0; });
    var offText = !who.length ? '' : chosen.length && who.length === chosen.length ? 'Switched off for ' + (who.length === 1 ? 'him' : 'them') : 'off for ' + who.length + (who.length === 1 ? ' boy' : ' boys');
    var small = !offText || !state ? says : /^S/.test(offText) ? offText : (state === 'open' ? 'Open' : says) + ' · ' + offText;
    var full = look.name + ': ' + says + (who.length ? '. Switched off for ' + who.map(function (b) { return b.name; }).join(', ') : '');
    var text = el('span', { className: 'nm' }, [el('b', { text: look.name }), el('small', { text: small, className: offText && state ? 'off' : '' })]);
    if (picking) {
      return el('button', { type: 'button', className: 'item pick', 'aria-pressed': String(!!nowPick[i.id]), 'data-item': i.id, 'data-state': state, 'data-k': 'i' + i.id, title: full, onclick: function () { if (nowPick[i.id]) delete nowPick[i.id]; else nowPick[i.id] = true; drawNow(); } },
        [icon, text, el('span', { className: 'box', text: nowPick[i.id] ? '✓' : '' })]);
    }
    var kids = [icon, text];
    // Nothing to open for boys whose own switch is off: it is turned on again in Students & passcodes.
    if (state !== 'open' && !/^S/.test(offText)) kids.push(act('Open', 'Open ' + look.name, [i.id], true, look.name, true));
    if (state === 'open' || state === 'some') kids.push(act('Close', 'Close ' + look.name, [i.id], false, look.name, true));
    return el('div', { className: 'item', 'data-item': i.id, 'data-state': state, title: full }, kids);
  }
  function drawRows() {
    var box = $('rows'); box.textContent = '';
    if (!cid) return;
    L.CATEGORIES.forEach(function (c) {
      var ids = idsOf(c.id), name = nameOfCat(c.id), open = pic ? ids.filter(function (id) { return itemState(id) === 'open'; }).length : 0;
      var part = pic && ids.some(function (id) { return itemState(id) === 'some'; });
      var state = open === ids.length && open ? 'open' : open || part ? 'some' : 'closed';
      var head = [el('h2', { text: name }), el('span', { className: 'pill', text: !pic ? '…' : state === 'open' ? 'Open' : state === 'some' ? 'Partly open' + (open ? ' · ' + open + ' of ' + ids.length : '') : 'Closed' })];
      if (picking) {
        var every = ids.every(function (id) { return nowPick[id]; });
        head.push(el('button', { type: 'button', className: 'small light', text: every ? 'Choose none' : 'Choose all', 'aria-label': (every ? 'Choose none of ' : 'Choose all of ') + name, 'data-k': 'all' + c.id, onclick: function () { ids.forEach(function (id) { if (every) delete nowPick[id]; else nowPick[id] = true; }); drawNow(); } }));
      } else {
        if (state !== 'open') head.push(act('Open all', 'Open all: ' + name, ids, true, name));
        if (state !== 'closed') head.push(act('Close all', 'Close all: ' + name, ids, false, name));
      }
      box.appendChild(el('section', { className: 'grow', 'data-cat': c.id, 'data-state': state, 'aria-label': name },
        [el('div', { className: 'ghead' }, head), el('div', { className: 'items' }, itemsOf(c.id).map(drawItem))]));
    });
  }
  // Opened or closed by hand and still running, newest first, for the class and for some boys. End now = back to the schedule.
  // The newest tap wins: what a later whole-class tap replaced says so.
  function whatOf(items) {
    var left = items.slice(), names = [];
    L.CATEGORIES.forEach(function (c) { var ids = idsOf(c.id); if (ids.length > 1 && ids.every(function (id) { return left.indexOf(id) >= 0; })) { names.push(nameOfCat(c.id)); left = left.filter(function (id) { return ids.indexOf(id) < 0; }); } });
    var rest = left.map(function (id) { return shown({ id: id, name: nameOf(id) }).name; });
    return names.concat(rest.length > 3 ? rest.slice(0, 2).concat((rest.length - 2) + ' more') : rest).join(', ');
  }
  function replaced(n) {
    return n.who === 'boys' && Object.keys(n.items || {}).every(function (id) {
      return activeNow().some(function (m) { return m.who === 'class' && m.items && typeof m.items[id] === 'boolean' && Number(m.at) > Number(n.at); });
    });
  }
  function drawActive() {
    var box = $('active'), list = activeNow().filter(function (n) { return n.items && Object.keys(n.items).length; }).sort(function (a, b) { return Number(b.at) - Number(a.at); });
    box.textContent = '';
    box.appendChild(el('b', { text: '⚡ By hand now' }));
    var off = (boys || []).map(function (b) { var ids = allIds().filter(function (id) { return isOff(id, b.id); }); return ids.length ? b.name + ' (' + offWords(ids) + ')' : ''; }).filter(Boolean);
    if (off.length) box.appendChild(el('span', { className: 'offBoys', id: 'offBoys', style: 'order:9', title: 'Changed in Students & passcodes: ' + off.join(', '), text: '🚫 Switched off for one boy, so closed for him: ' + off.slice(0, 3).join(', ') + (off.length > 3 ? ' and ' + (off.length - 3) + ' more' : '') }));
    if (!list.length) { box.appendChild(el('span', { className: 'none', text: 'Nothing. The weekly schedule decides.' })); return; }
    if (list.some(function (n) { return n.who === 'boys'; })) { if (!boys) loadBoys(); }
    list.forEach(function (n) {
      var ids = Object.keys(n.items), opens = ids.some(function (id) { return n.items[id]; }), names = Object.keys(n.boys || {}).map(boyName);
      var whom = n.who === 'boys' ? names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '') : 'whole class', off = replaced(n);
      var text = (opens ? 'Open: ' : 'Closed: ') + whatOf(ids) + ' · ' + whom + ' · until ' + when(n.until);
      box.appendChild(el('span', { className: 'by', 'data-who': n.who, 'data-on': String(opens), 'data-off': String(off), title: names.join(', ') }, [
        el('span', { text: text + (off ? ' (replaced by a newer whole-class tap)' : '') }),
        el('button', { type: 'button', className: 'small', text: 'End now', title: 'Back to the schedule', 'aria-label': 'End now: ' + whatOf(ids) + ', ' + whom, 'data-k': 'e' + n.id, disabled: saving, onclick: function () { send({ action: 'endNow', id: n.id }, 'Ended. Back to the schedule.'); } })]));
    });
  }
  function drawNow() {
    // A redraw (each minute, or after a tap) keeps the keyboard where it was.
    var at = document.activeElement, key = at && at.getAttribute && at.getAttribute('data-k'), scroll = $('rows').scrollTop;
    drawBanner(); drawTools(); drawRows(); drawActive();
    $('rows').scrollTop = scroll;
    if (key && !asking) { var b = Array.prototype.filter.call(document.querySelectorAll('#mainView [data-k]'), function (x) { return x.getAttribute('data-k') === key; })[0]; if (b) b.focus({ preventScroll: true }); }
  }
  function loadBoys() {
    if (boys || !cid || boysFor === cid) return;
    var forClass = boysFor = cid;
    db.ref('b3Games/workspaces/' + wid + '/classes/' + forClass + '/members').once('value').then(function (s) {
      var m = s.val() || {};
      if (forClass !== cid) return;
      boys = Object.keys(m).filter(function (id) { return VALID.test(id) && m[id] && m[id].active !== false; })
        .map(function (id) { return { id: id, name: String(m[id].name || m[id].displayName || id).slice(0, 40), tools: m[id].toolAccess || null }; })
        .sort(function (a, b) { return a.name.localeCompare(b.name); });
      drawNow();
    }, function () { if (forClass !== cid) return; boysFor = ''; boys = []; say('Could not load the boys of this class.', true); drawNow(); });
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
    return post(body).then(function (j) { saving = false; took(j.record); say(typeof done === 'function' ? done(j) : done); checkLive(cid); if (warn) notes((j.notReached || []).concat(j.clashes || [])); draw(); return true; },
      function (e) { saving = false; say(e.message, true); draw(); return false; });
  }
  $('save').addEventListener('click', function () {
    var keys = KEYS.filter(function (k) { return dirty[k]; });
    for (var i = 0; i < keys.length; i++) {
      var d = drafts[keys[i]];
      var bad = keys[i] === 'fri' && d.mode === 'own' && !d.rows.length ? 'Friday: add a time, or choose No class on Friday.' : (keys[i] !== 'fri' || d.mode === 'own') ? problem(d.rows) : '';
      if (bad) { say((keys[i] === 'fri' ? '' : SECTION[keys[i]] + ': ') + bad, true); return; }
    }
    var week = timesDirty ? weekDraft() : null, badTimes = week && S.problem(week);
    if (badTimes) { say(badTimes, true); return; }
    saving = true; say('Saving…'); notes([]); draw();
    var forClass = cid, heads = [];
    // The times first (where the Class times page keeps them), then what each time opens, keyed by the new times.
    var first = week ? storeTimes(forClass, week).then(function (v) { if (forClass === cid) { timesRaw = v; times = week.days; timesDirty = false; wholeWeek = false; } }) : Promise.resolve();
    keys.reduce(function (chain, k) {
      return chain.then(function () {
        var d = drafts[k], t = TABS[k];
        var slots = k === 'fri' && d.mode === 'same' ? null : d.rows.length ? slotsOf(d.rows) : null;
        return post({ action: 'slots', part: t.part, day: t.day, slots: slots, seen: seen }).then(function (j) { if (forClass === cid) { took(j.record); dirty[k] = false; heads = heads.concat(j.clashes || []); } });
      });
    }, first).then(function () {
      saving = false; loadDrafts(true); say(liveOn ? 'Saved. Boys follow it now.' : 'Saved. Nothing follows it yet: boys see no change.'); if (forClass === cid) notes(heads); draw();
    }, function (e) { saving = false; say(/permission/i.test(String(e && (e.code || e.message))) ? 'Could not save: your account cannot change this class’s times.' : e.message, true); draw(); });
  });
  // Who opened or closed what, newest first (the server keeps the last 20 for each class).
  function drawLog() {
    var list = $('logList'), log = rec && rec.log ? Object.keys(rec.log).map(function (k) { return rec.log[k]; }).filter(Boolean) : [];
    list.textContent = '';
    if (!log.length) { list.appendChild(el('p', { className: 'empty', text: 'No changes yet. From now on every change is kept here.' })); return; }
    log.slice(0, 10).forEach(function (x) {
      var day = new Date(Number(x.at)).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' });
      var did = x.did === 'plan' ? 'changed the schedule' : (x.did === 'open' ? 'opened ' : x.did === 'close' ? 'closed ' : 'ended ') + (x.what || 'an item') + (x.who === 'boys' ? ' for some boys' : '') + (x.until ? ' until ' + when(x.until) : '');
      list.appendChild(el('div', { className: 'logrow' }, [el('span', { text: day + ', ' + when(x.at) }), el('span', { text: (x.by || 'Someone') + ' ' + did })]));
    });
  }
  $('logBtn').addEventListener('click', function () { drawLog(); $('log').showModal(); });
  $('logClose').addEventListener('click', function () { $('log').close(); });
  function showChanged() { $('changed').textContent = rec && rec.changed ? 'Last changed by ' + rec.changed.by + ', ' + when(rec.changed.at) : ''; }

  // ---------- classes ----------
  // His own classes only, in a small picker; with one class, just its name. The owner and admins (every class) also get a find box.
  function pageLinks() {
    var q = cid ? '?class=' + encodeURIComponent(cid) : '';
    $('planLink').href = 'one-lock.html' + (q ? q + '&' : '?') + 'page=plan';
    $('backLink').href = 'one-lock.html' + q;
    $(view === 'plan' ? 'planLink' : 'backLink').setAttribute('aria-current', 'page');
    // What the old Class Access screen held besides the lock (admin.html, part=...): which tools a class has, and the owner's emergency lock.
    var part = function (name) { return 'admin.html?tab=access&embed=1&part=' + name + (cid ? '&class=' + encodeURIComponent(cid) : ''); };
    $('toolsLink').href = part('tools'); $('toolsLink').hidden = !cid || !!(D && D.isB3(cid));
    $('emergencyLink').href = $('emergencyOff').href = part('emergency'); $('emergencyLink').hidden = !isOwner;
    if (view === 'plan') document.title = 'Weekly schedule · What\'s open, when';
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
  // Opened from the Home padlock: its window names this page and the class (index.html).
  function tellHost(id) {
    if (window.parent === window) return;
    try { window.parent.postMessage({ type: 'b3-class-access-class', lock: true, user: hosted, classId: id, className: (classes.filter(function (c) { return c.id === id; })[0] || {}).name || id }, location.origin); } catch (e) { /* not ours */ }
    hosted = true;
  }
  var hosted = false;   // false = the first class shown, true = the teacher picked another one here
  function choose(id) {
    if (stopWatch) stopWatch();
    if (user && liveOn !== null) checkLive(id);
    cid = id; rec = null; seen = 0; boys = null; nowPick = {}; nowBoys = {}; dirty = {}; times = null; timesRaw = null; timesDirty = false; wholeWeek = false; pic = null; asking = null; nowWho = 'class'; nowMinutes = 0; picking = false; boysFor = ''; notes([]); say('Loading…');
    loadTimes(id);
    try { localStorage.setItem('b3OneLockClass', id); } catch (e) { /* not needed */ }
    tellHost(id);
    if (view === 'now') loadBoys();   // for the boys' own switched-off tools
    drawList(); loadDrafts(true); draw();
    var ref = db.ref('b3Games/workspaces/' + wid + '/oneLock/' + id), first = true;
    var on = ref.on('value', function (snap) {
      var value = snap.val(), mine = rec && value && value.changed && rec.changed && value.changed.at === rec.changed.at;
      if (!first && isDirty() && !mine && value && value.changed && Number(value.changed.at) > seen) say(value.changed.by + ' just changed this page. Save will ask you to reload first.', true);
      rec = value; if (!isDirty()) seen = rec && rec.changed ? Number(rec.changed.at) || 0 : 0;
      if (first) say('');
      first = false; showChanged(); if (!$('ex').open) { loadDrafts(false); draw(); }
    }, function () { say('Could not load this class. Check your internet and open this page again.', true); });
    stopWatch = function () { ref.off('value', on); };
  }
  window.addEventListener('beforeunload', function (e) { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });

  function value(p) { return db.ref(p).once('value').then(function (s) { return s.val(); }); }
  // The class times, from the ONE place they are set: the Class times page (B3 ET and WT: their own timetable).
  function loadTimes(id) {
    var b3 = D && D.isB3(id);
    value(timesPath(id)).then(function (v) {
      if (id !== cid) return;
      var access = {}; access[id] = v; timesRaw = v;
      times = b3 ? D.timesOf(id, { settings: { classAccess: access } }) : (v && v.days && typeof v.days === 'object' ? v.days : {});
      if (!timesDirty) ['every', 'fri'].forEach(function (k) { if (!dirty[k]) drafts[k] = draftOf(k); });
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
      if (forClass !== cid) return; liveOn = j.on === true; var p = liveOn ? j : j.preview; pic = p && Array.isArray(p.open) ? { open: p.open, closes: p.closes || {}, emergency: p.emergency === true } : null; if (j.owner && j.switch) { isOwner = true; switchOn = j.switch.on === true; } showLive(); if (view === 'now') draw(); else drawNow();
      // Ask again just after the next thing closes, so a row never says "until 10:42" after 10:42.
      clearTimeout(endTimer);
      var t = Date.now(), next = pic ? Object.keys(pic.closes).map(function (i) { return Number(pic.closes[i]) || 0; }).filter(function (x) { return x > t; }) : [];
      if (next.length && Math.min.apply(null, next) - t < 3600000) endTimer = setTimeout(function () { if (cid === forClass) checkLive(cid); }, Math.min.apply(null, next) - t + 2000);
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
