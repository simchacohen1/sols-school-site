/* Games & tools settings: ONE compact page per class (and the owner's school-wide version, ?scope=school).
   For each game and tool: starts the day open or closed, daily minutes (games), and category (games).
   A class's own value wins over the school's; "Reset" deletes the class's own values. See arcade-open-policy.js for the data. */
(function () {
  'use strict';
  var policy = window.B3ArcadeOpen;
  // The school's clock (school-clock.js, the server's time), never this computer's own clock.
  function schoolNow() { return window.B3SchoolClock ? window.B3SchoolClock.now() : Date.now(); }
  var params = new URLSearchParams(location.search);
  var SCHOOL = params.get('scope') === 'school';
  if (params.get('embedded') === '1') document.body.classList.add('embedded');
  var $ = function (id) { return document.getElementById(id); };
  var el = function (tag, text, cls) { var n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
  var status = $('status');
  var say = function (t) { status.textContent = t; };

  var db = null, wid = params.get('workspace') || 'b3-2026', cid = '', className = '';
  var school = {}, groups = {}, access = {}, usage = {}, members = {}, picked = '';
  var items = policy.ITEMS.filter(function (i) { return !i.exempt; });
  // Tools the owner hid from everyone (Owner Admin > Tools ON / OFF) are not listed for teachers. The owner's own page keeps them.
  var schoolTools = {}, schoolToolsKnown = false;
  function isHidden(id) { return !SCHOOL && (schoolTools[id] === false || (id === 'my-island' && !schoolToolsKnown)); }
  var NAME = {}; policy.ITEMS.forEach(function (i) { NAME[i.id] = i.name; });
  var classIcon = {};   // tools only this class has (Shakla v'Tarya for B5 ET Morning): added once the class is known
  var base = function () { return 'multiplayerCenter/workspaces/' + wid; };
  var classPath = function () { return base() + '/classes/' + cid; };
  var policyState = function () { return { itemAccess: access, school: { defaultOn: school.defaultOn, dailyMinutes: school.dailyMinutes, groups: groups } }; };
  var write = function (values, ok) {
    var target = SCHOOL ? base() : classPath();
    if (!Object.keys(values).length) return;
    say('Saving…');
    db.ref(target).update(values).then(function () { say(ok || 'Saved.'); }).catch(function (e) { say('Could not save. ' + (e && e.code === 'PERMISSION_DENIED' ? 'You do not have permission to change this.' : 'Try again.')); });
  };
  var parseMinutes = function (text) {
    text = String(text).trim();
    if (text === '') return null;
    var n = Number(text);
    return isFinite(n) && n >= 0 && n <= 600 ? Math.round(n) : undefined;
  };
  var own = function (map, id) { return map && Object.prototype.hasOwnProperty.call(map, id) ? map[id] : undefined; };

  function effectiveOpen(id) { var c = own(access.defaultOn, id); return c !== undefined ? c === true : own(school.defaultOn, id) === true; }
  function hasOwn(id) { return own(access.defaultOn, id) !== undefined || own(access.dailyMinutes, id) !== undefined || own(access.group, id) !== undefined; }

  function passesFilters(item) {
    if (isHidden(item.id)) return false;
    var q = $('fSearch').value.trim().toLowerCase();
    return !q || item.name.toLowerCase().indexOf(q) >= 0 || item.id.indexOf(q) >= 0;
  }

  function select(options, value, onChange, label) {
    var s = el('select'); s.setAttribute('aria-label', label);
    options.forEach(function (o) { var op = el('option', o[1]); op.value = o[0]; s.appendChild(op); });
    s.value = value; s.addEventListener('change', function () { onChange(s.value); });
    return s;
  }

  var IMG = ['class-pointer', 'game-show', 'posuk-practice-scroll', 'mishnayos-practice', 'rashi-letters', 'shorashim', 'chazara', 'gematria', 'halacha', 'yiddish', 'sefer-hamitzvos', 'daily-checklist', 'student-rewards', 'weekly-quiz', 'class-gallery', 'chayus-meter', 'davening', 'homework', 'chavrusa', 'word-bank', 'work-timer', 'class-activities', 'my-island'];
  var ICONS = { 'chazara': '🔁', 'class-gallery': '🖼️', 'class-pointer': '👆', 'daily-checklist': '✅', 'halacha': '📔', 'mishnayos-practice': '📚', 'posuk-practice-scroll': '📖', 'sefer-hamitzvos': '⚖️', 'student-rewards': '🏆', 'class-activities': '🎯', 'my-island': '🏝️', 'game-show': '🎤', 'shorashim': '🌱', 'sols-shoroshim': '🗓️', 'yiddish': '🔤', 'gematria': '🔢', 'weekly-quiz': '📝', 'rashi-letters': 'אב', 'connect-four': '🔴', 'tic-tac-toe': '❌', 'memory-match': '🃏', 'checkers': '♟️', 'reversi': '⚫', 'bingo': '🎱', 'math-race': '➕', 'set': '🔷', 'ludo': '🎲', 'dominoes': '🁣', 'go-fish': '🐟', 'uno-style': '🂡', 'tag': '🏃', 'manhunt': '🔍' };
  var SECTIONS = [['tool', 'Student tools', '#2f80ed'], ['learning', 'Learning games', '#8b5cf6'], ['recess', 'Recess games', '#22a447']];
  function icon(id) {
    var d = el('span', null, 'ic');
    if (IMG.indexOf(id) >= 0) { var im = el('img'); im.src = 'assets/item-icons/' + id + '.webp'; im.alt = ''; im.width = 40; im.height = 40; d.appendChild(im); }
    else d.textContent = ICONS[id] || classIcon[id] || '🎮';
    return d;
  }
  function sectionOf(item) { return (item.group !== 'game' && !item.category) ? 'tool' : policy.groupOf(item.id, groups, SCHOOL ? null : access.group); }

  var renderQueued = false;
  function renderRows() {
    var rows = $('rows');
    if (rows.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') { renderQueued = true; return; }
    renderQueued = false;
    rows.replaceChildren();
    var shown = 0;
    SECTIONS.forEach(function (sec) {
      var list = items.filter(function (i) { return sectionOf(i) === sec[0] && passesFilters(i); });
      if (!list.length) return;
      var box = el('section', null, 'sec'), h = el('h2', sec[1]); h.style.background = sec[2]; box.appendChild(h);
      var grid = el('div', null, 'grid');
      list.forEach(function (item) { shown++; grid.appendChild(card(item)); });
      box.appendChild(grid); rows.appendChild(box);
    });
    if (!shown) rows.appendChild(el('div', 'Nothing matches your search.', 'hint'));
  }

  function card(item) {
    var id = item.id, isGame = item.group === 'game';
    var c = el('div', null, 'card' + (!SCHOOL && hasOwn(id) ? ' mine' : '')); c.setAttribute('data-item-row', id);
    c.appendChild(icon(id)); c.appendChild(el('div', item.name, 'nm'));
    var ctl = el('div', null, 'ctl');

    // Every morning: Open / Closed
    var open = SCHOOL ? own(school.defaultOn, id) === true : effectiveOpen(id);
    var l1 = el('div', null, 'line'); l1.appendChild(document.createTextNode('Every morning: '));
    var seg = el('span', null, 'seg'); seg.setAttribute('data-setting', 'defaultOn'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Every morning: ' + item.name);
    [['open', 'Open'], ['closed', 'Closed']].forEach(function (o) {
      var b = el('button', o[1]); b.type = 'button'; b.setAttribute('data-val', o[0]); b.setAttribute('aria-pressed', String((o[0] === 'open') === open));
      b.addEventListener('click', function () {
        var wantOpen = o[0] === 'open';
        if (SCHOOL) write(policy.schoolSettingWrites('defaultOn', id, wantOpen ? true : null));
        else write(policy.settingWrites('defaultOn', id, wantOpen));
      });
      seg.appendChild(b);
    });
    l1.appendChild(seg); ctl.appendChild(l1);

    // Daily limit (games only; empty = no limit)
    if (isGame) {
      var l2 = el('div', null, 'line limit'); l2.appendChild(document.createTextNode('Daily limit: '));
      var input = el('input'); input.type = 'number'; input.min = '0'; input.max = '600'; input.step = '1'; input.setAttribute('data-setting', 'dailyMinutes');
      input.setAttribute('aria-label', 'Daily minutes for ' + item.name);
      var schoolMin = Number(own(school.dailyMinutes, id)) > 0 ? Number(own(school.dailyMinutes, id)) : 0;
      var curMin = SCHOOL ? own(school.dailyMinutes, id) : own(access.dailyMinutes, id);
      input.value = curMin === undefined || curMin === null ? '' : String(curMin);
      input.placeholder = SCHOOL ? 'none' : (schoolMin ? String(schoolMin) : 'none');
      input.addEventListener('change', function () {
        var n = parseMinutes(input.value);
        if (n === undefined) { say('Daily minutes must be a whole number from 0 to 600 (blank = use the default).'); renderRows(); return; }
        if (SCHOOL && n === 0) n = null;
        write(SCHOOL ? policy.schoolSettingWrites('dailyMinutes', id, n) : policy.settingWrites('dailyMinutes', id, n));
      });
      l2.appendChild(input); l2.appendChild(document.createTextNode(' min'));
      // category (kept from the old table: games can move between Learning and Recess)
      var suggested = policy.groupOf(id, null, null), schoolCat = policy.groupOf(id, groups, null);
      var cur = SCHOOL ? (own(groups, id) || '') : (own(access.group, id) || '');
      var firstLabel = SCHOOL ? 'Suggested (' + (suggested === 'learning' ? 'Learning' : 'Recess') + ')' : 'School default (' + (schoolCat === 'learning' ? 'Learning' : 'Recess') + ')';
      var cs = select([['', firstLabel], ['learning', 'Learning Games'], ['recess', 'Recess Games']], cur, function (v) {
        write(SCHOOL ? policy.schoolSettingWrites('group', id, v || null) : policy.settingWrites('group', id, v || null));
      }, 'Category for ' + item.name);
      cs.setAttribute('data-setting', 'group');
      l2.appendChild(cs);
      ctl.appendChild(l2);
    }
    c.appendChild(ctl);

    if (isGame && !SCHOOL) {
      var bb = el('button', 'Boys', 'boysbtn' + (picked === id ? ' on' : '')); bb.type = 'button'; bb.setAttribute('data-boys', id);
      bb.addEventListener('click', function () { picked = id; renderRows(); renderBoys(); });
      c.appendChild(bb);
    }
    return c;
  }

  // The boys panel: minutes used today for the picked game, and extra minutes for one boy (today only).
  function renderBoys() {
    if (SCHOOL) { $('side').style.display = 'none'; return; }
    var list = $('boys'); list.replaceChildren(); $('picked').replaceChildren();
    if (!picked) { $('sideTitle').textContent = 'Boys today'; return; }
    $('sideTitle').textContent = 'Boys today';
    var pk = el('div', null, 'picked'); pk.appendChild(icon(picked)); pk.appendChild(el('span', NAME[picked])); $('picked').appendChild(pk);
    var now = schoolNow(), day = policy.dayKey(now), state = policyState(), limit = policy.limitMinutes(state, picked);
    $('sideHint').textContent = limit ? 'Daily allowance: ' + limit + ' min. “+5 min” gives that boy 5 more minutes for today only.' : 'No daily limit set for this game, so extra minutes do nothing yet. Set a daily limit on its card.';
    var ids = Object.keys(members).filter(function (sid) { return members[sid] && members[sid].active !== false; })
      .sort(function (a, b) { return String(members[a].name || a).localeCompare(String(members[b].name || b)); });
    if (!ids.length) list.appendChild(el('div', 'No boys found in this class.', 'hint'));
    ids.forEach(function (sid) {
      var used = Math.floor(Number(own(usage[sid], picked) || 0) / 60), extra = policy.extraMinutes(state, day, sid, picked);
      var row = el('div', null, 'boy'); row.setAttribute('data-boy', sid);
      row.appendChild(el('span', members[sid].name || sid, 'n'));
      var over = limit && (used >= limit + extra);
      var txt = limit ? used + ' / ' + (limit + extra) + ' min' + (extra ? ' (+' + extra + ')' : '') : used + ' min';
      row.appendChild(el('span', txt, over ? 'over' : ''));
      var plus = function (label, add) {
        var b = el('button', label); b.type = 'button'; b.disabled = !limit;
        b.addEventListener('click', function () { write(policy.extraWrites(sid, picked, extra + add, schoolNow()), (members[sid].name || sid) + ': +' + add + ' min of ' + NAME[picked] + ' today.'); });
        row.appendChild(b);
      };
      plus('+5 min', 5);
      if (extra) { var c = el('button', '✕', 'grey'); c.type = 'button'; c.title = 'Remove the extra minutes'; c.addEventListener('click', function () { write(policy.extraWrites(sid, picked, 0, schoolNow()), 'Extra minutes removed.'); }); row.appendChild(c); }
      list.appendChild(row);
    });
  }

  function renderAll() { renderRows(); renderBoys(); }
  $('fSearch').addEventListener('input', renderRows);
  document.addEventListener('focusout', function () { if (renderQueued) setTimeout(renderRows, 0); });

  function start(user) {
    var needAdmin = SCHOOL;
    var afterIdentity = function () {
      if (SCHOOL) {
        $('title').textContent = 'School-wide defaults (owner)';
        $('resetAll').style.display = 'none'; $('back').style.display = 'none'; $('scheduleLink').style.display = 'none'; document.body.classList.add('school');
        $('side').style.display = 'none';
      } else {
        if (window.B3HomeToolRegistry) window.B3HomeToolRegistry.classItems(cid).forEach(function (i) { items.push(i); NAME[i.id] = i.name; classIcon[i.id] = i.icon; });
        $('title').textContent = 'Games & tools settings · ' + (className || cid);
        $('back').href = 'multiplayer/index.html?classId=' + encodeURIComponent(cid);
        var sched = $('scheduleLink'); if (sched) sched.href = 'class-schedule.html?class=' + encodeURIComponent(cid) + '&workspace=' + encodeURIComponent(wid);
        $('resetAll').addEventListener('click', function () {
          if (!confirm('Remove every change you made for this class and use the school defaults again? (Today’s open/close choices are not touched.)')) return;
          write(policy.resetWrites(items.map(function (i) { return i.id; })), 'This class now uses the school defaults.');
        });
        db.ref('b3Games/workspaces/' + wid + '/classes/' + cid + '/members').once('value').then(function (s) { members = s.val() || {}; renderBoys(); }).catch(function () { say('Could not load the boys of this class.'); });
        db.ref(classPath() + '/itemAccess').on('value', function (s) { access = s.val() || {}; renderAll(); }, function () { say('Could not read this class’s settings.'); });
        db.ref(classPath() + '/gameTime/' + policy.dayKey(schoolNow())).on('value', function (s) { usage = s.val() || {}; renderBoys(); }, function () {});
      }
      db.ref('b3Games/siteSettings/games').on('value', function (s) { schoolTools = s.val() || {}; schoolToolsKnown = true; renderAll(); }, function () { schoolToolsKnown = true; renderAll(); });
      db.ref(base() + '/schoolDefaults').on('value', function (s) { school = s.val() || {}; renderAll(); }, function () { say('Could not read the school defaults.'); });
      db.ref(base() + '/gameGroups').on('value', function (s) { groups = s.val() || {}; renderAll(); }, function () {});
      renderAll();
    };
    if (needAdmin) { afterIdentity(); return; }
    var sessionId = '';
    try { sessionId = String(sessionStorage.getItem('b3Games_studentId') || '').trim(); } catch (e) {}
    window.B3MultiplayerIdentity.resolve(db, user, params.get('class') || params.get('classId') || '', sessionId).then(function (info) {
      if (info.role !== 'teacher') { say('Only teachers can change these settings.'); return; }
      wid = info.workspaceId; cid = info.classId; className = info.className || ''; afterIdentity();
    }).catch(function () { say('Could not find your class. Open this page from your teacher home.'); });
  }

  if (!window.firebase || !window.B3_FIREBASE_CONFIG) { say('Sign in on Fun Torah Tools first.'); return; }
  if (!firebase.apps.length) firebase.initializeApp(window.B3_FIREBASE_CONFIG);
  db = firebase.database();
  firebase.auth().onAuthStateChanged(function (user) { if (!user) { say('Please sign in on Fun Torah Tools first.'); return; } start(user); });
})();
