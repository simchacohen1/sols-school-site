/* Games & tools settings: ONE compact page per class (and the owner's school-wide version, ?scope=school).
   For each game and tool: starts the day open or closed, daily minutes (games), and category (games).
   A class's own value wins over the school's; "Reset" deletes the class's own values. See arcade-open-policy.js for the data. */
(function () {
  'use strict';
  var policy = window.B3ArcadeOpen;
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
  var NAME = {}; policy.ITEMS.forEach(function (i) { NAME[i.id] = i.name; });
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
    var q = $('fSearch').value.trim().toLowerCase();
    if (q && item.name.toLowerCase().indexOf(q) < 0 && item.id.indexOf(q) < 0) return false;
    var t = $('fType').value; if (t && item.group !== t) return false;
    var g = $('fGroup').value; if (g && (item.group !== 'game' || policy.groupOf(item.id, groups, SCHOOL ? null : access.group) !== g)) return false;
    var d = $('fDefault').value;
    if (d) { var open = SCHOOL ? own(school.defaultOn, item.id) === true : effectiveOpen(item.id); if ((d === 'open') !== open) return false; }
    if ($('fLimit').checked && !policy.limitMinutes(policyState(), item.id) && !(SCHOOL && wholeSchoolLimit(item.id))) return false;
    if ($('fMine').checked && !SCHOOL && !hasOwn(item.id)) return false;
    return true;
  }
  function wholeSchoolLimit(id) { return Number(own(school.dailyMinutes, id)) > 0; }

  function select(options, value, onChange, label) {
    var s = el('select'); s.setAttribute('aria-label', label);
    options.forEach(function (o) { var op = el('option', o[1]); op.value = o[0]; s.appendChild(op); });
    s.value = value; s.addEventListener('change', function () { onChange(s.value); });
    return s;
  }

  var renderQueued = false;
  function renderRows() {
    var rows = $('rows');
    if (rows.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') { renderQueued = true; return; }
    renderQueued = false;
    rows.replaceChildren();
    var shown = 0;
    items.forEach(function (item) {
      if (!passesFilters(item)) return;
      shown++;
      var id = item.id, isGame = item.group === 'game';
      var tr = el('tr'); if (!SCHOOL && hasOwn(id)) tr.className = 'mine';
      tr.setAttribute('data-item-row', id);
      tr.appendChild(el('td', item.name));
      var type = el('td'); type.appendChild(el('span', isGame ? 'Game' : 'Tool', 'pill')); tr.appendChild(type);

      var catTd = el('td');
      if (isGame) {
        var suggested = policy.groupOf(id, null, null), schoolCat = policy.groupOf(id, groups, null);
        var cur = SCHOOL ? (own(groups, id) || '') : (own(access.group, id) || '');
        var firstLabel = SCHOOL ? 'Suggested (' + (suggested === 'learning' ? 'Learning' : 'Recess') + ')' : 'School default (' + (schoolCat === 'learning' ? 'Learning' : 'Recess') + ')';
        var cs = select([['', firstLabel], ['learning', 'Learning Games'], ['recess', 'Recess Games']], cur, function (v) {
          write(SCHOOL ? policy.schoolSettingWrites('group', id, v || null) : policy.settingWrites('group', id, v || null));
        }, 'Category for ' + item.name);
        cs.setAttribute('data-setting', 'group');
        catTd.appendChild(cs);
      } else catTd.appendChild(el('span', '–', 'pill'));
      tr.appendChild(catTd);

      var defTd = el('td'), schoolOn = own(school.defaultOn, id) === true;
      var curDef = SCHOOL ? (schoolOn ? 'open' : '') : (own(access.defaultOn, id) === undefined ? '' : own(access.defaultOn, id) ? 'open' : 'closed');
      var ds = SCHOOL
        ? select([['', 'Closed'], ['open', 'Open']], curDef, function (v) { write(policy.schoolSettingWrites('defaultOn', id, v === 'open' ? true : null)); }, 'Starts each day: ' + item.name)
        : select([['', 'School default (' + (schoolOn ? 'Open' : 'Closed') + ')'], ['open', 'Open'], ['closed', 'Closed']], curDef, function (v) { write(policy.settingWrites('defaultOn', id, v === '' ? null : v === 'open')); }, 'Starts each day: ' + item.name);
      ds.setAttribute('data-setting', 'defaultOn');
      defTd.appendChild(ds); tr.appendChild(defTd);

      var minTd = el('td');
      if (isGame) {
        var input = el('input'); input.type = 'number'; input.min = '0'; input.max = '600'; input.step = '1'; input.setAttribute('data-setting', 'dailyMinutes');
        input.setAttribute('aria-label', 'Daily minutes for ' + item.name);
        var schoolMin = Number(own(school.dailyMinutes, id)) > 0 ? Number(own(school.dailyMinutes, id)) : 0;
        var curMin = SCHOOL ? own(school.dailyMinutes, id) : own(access.dailyMinutes, id);
        input.value = curMin === undefined || curMin === null ? '' : String(curMin);
        input.placeholder = SCHOOL ? 'no limit' : (schoolMin ? 'school: ' + schoolMin : 'no limit');
        input.addEventListener('change', function () {
          var n = parseMinutes(input.value);
          if (n === undefined) { say('Daily minutes must be a whole number from 0 to 600 (blank = use the default).'); renderRows(); return; }
          if (SCHOOL && n === 0) n = null;
          write(SCHOOL ? policy.schoolSettingWrites('dailyMinutes', id, n) : policy.settingWrites('dailyMinutes', id, n));
        });
        minTd.appendChild(input); minTd.appendChild(document.createTextNode(' min'));
      } else minTd.appendChild(el('span', '–', 'pill'));
      tr.appendChild(minTd);

      var act = el('td');
      if (isGame && !SCHOOL) {
        var b = el('button', 'Boys'); b.type = 'button'; b.setAttribute('data-boys', id); b.style.cssText = 'font:inherit;font-size:12px;padding:3px 10px;border-radius:12px;border:0;background:#0f766e;color:#fff;cursor:pointer';
        b.addEventListener('click', function () { picked = id; renderBoys(); });
        act.appendChild(b);
      }
      tr.appendChild(act);
      rows.appendChild(tr);
    });
    if (!shown) { var tr0 = el('tr'), td0 = el('td', 'Nothing matches these filters.'); td0.colSpan = 6; tr0.appendChild(td0); rows.appendChild(tr0); }
  }

  // The boys panel: minutes used today for the picked game, and extra minutes for one boy (today only).
  function renderBoys() {
    if (SCHOOL) { $('side').style.display = 'none'; return; }
    var list = $('boys'); list.replaceChildren();
    if (!picked) { $('sideTitle').textContent = 'Boys today'; return; }
    $('sideTitle').textContent = 'Boys today · ' + NAME[picked];
    var now = Date.now(), day = policy.dayKey(now), state = policyState(), limit = policy.limitMinutes(state, picked);
    $('sideHint').textContent = limit ? 'Daily allowance: ' + limit + ' min. “+5” gives that boy 5 more minutes for today only.' : 'No daily limit set for this game, so extra minutes do nothing yet. Set daily minutes in the table.';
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
        b.addEventListener('click', function () { write(policy.extraWrites(sid, picked, extra + add, Date.now()), (members[sid].name || sid) + ': +' + add + ' min of ' + NAME[picked] + ' today.'); });
        row.appendChild(b);
      };
      plus('+5', 5); plus('+10', 10);
      if (extra) { var c = el('button', '✕', 'grey'); c.type = 'button'; c.title = 'Remove the extra minutes'; c.addEventListener('click', function () { write(policy.extraWrites(sid, picked, 0, Date.now()), 'Extra minutes removed.'); }); row.appendChild(c); }
      list.appendChild(row);
    });
  }

  function renderAll() { renderRows(); renderBoys(); }
  ['fSearch', 'fType', 'fGroup', 'fDefault', 'fLimit', 'fMine'].forEach(function (id) { $(id).addEventListener(id === 'fSearch' ? 'input' : 'change', renderRows); });
  document.addEventListener('focusout', function () { if (renderQueued) setTimeout(renderRows, 0); });

  function start(user) {
    var needAdmin = SCHOOL;
    var afterIdentity = function () {
      if (SCHOOL) {
        $('title').textContent = 'School-wide defaults (owner)';
        $('resetAll').style.display = 'none'; $('back').style.display = 'none'; $('fMine').parentNode.style.display = 'none';
        $('side').style.display = 'none';
      } else {
        $('title').textContent = 'Games & tools settings · ' + (className || cid);
        $('back').href = 'multiplayer/index.html?classId=' + encodeURIComponent(cid);
        $('resetAll').addEventListener('click', function () {
          if (!confirm('Remove every change you made for this class and use the school defaults again? (Today’s open/close choices are not touched.)')) return;
          write(policy.resetWrites(items.map(function (i) { return i.id; })), 'This class now uses the school defaults.');
        });
        db.ref('b3Games/workspaces/' + wid + '/classes/' + cid + '/members').once('value').then(function (s) { members = s.val() || {}; renderBoys(); }).catch(function () { say('Could not load the boys of this class.'); });
        db.ref(classPath() + '/itemAccess').on('value', function (s) { access = s.val() || {}; renderAll(); }, function () { say('Could not read this class’s settings.'); });
        db.ref(classPath() + '/gameTime/' + policy.dayKey(Date.now())).on('value', function (s) { usage = s.val() || {}; renderBoys(); }, function () {});
      }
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
