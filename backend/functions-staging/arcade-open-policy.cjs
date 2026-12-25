/*
 * EVERY student tool and EVERY arcade game is CLOSED by default, for every class, every day. This file is the ONE answer to
 * "is this item open for this class right now?" for the student gate (game-gate.js), the teacher panel (multiplayer/center.js)
 * and the server (backend/functions/arcade-open-policy.cjs is a copy of this file; tests/arcade-default-off.test.cjs keeps them
 * equal).
 *
 * Class record, multiplayerCenter/workspaces/<w>/classes/<c>/ (all written by the class's teacher):
 *   gamesLocked                     boolean  the older "Lock Games" flag. true always closes every GAME (wins over everything).
 *   itemAccess/openUntil/<item>     number   ms. The teacher opened this item until then (a timer, or until the end of the day).
 *   itemAccess/closedUntil/<item>   number   ms. The teacher closed this item until then (the end of the day).
 *   itemAccess/defaultOn/<item>     true     the teacher's own choice: this item starts every day OPEN for the class.
 *   itemAccess/preset/<item>        true     the teacher's last selection, kept as a quick preset (it opens nothing by itself).
 *   itemAccess/defaultOn/<item>     true|false  (the teacher's own choice for this class; false = closed even if the school default is open)
 *   itemAccess/dailyMinutes/<game>  number   the class's daily allowance in minutes for a game (0 = no limit, even if the school has one)
 *   itemAccess/group/<game>         'learning'|'recess'  the class's own category for a game
 *   itemAccess/extraMinutes/<day>/<studentId>/<game>  number  extra minutes the teacher gave ONE boy for a game, for that New York day only
 * School-wide defaults (set by the owner), multiplayerCenter/workspaces/<w>/: schoolDefaults/defaultOn/<item> (true|false),
 *   schoolDefaults/dailyMinutes/<game>, gameGroups/<game>. They are passed in as state.school = { defaultOn, dailyMinutes, groups }.
 * A class's own value wins over the school's; "reset to school defaults" simply deletes the class's own values.
 * Daily minutes: a boy's play time for the day is counted only while he is really playing (multiplayerCenter/.../classes/<c>/gameTime/
 *   <day>/<studentId>/<game> = seconds). When it reaches the allowance (plus any extra minutes) that game is closed for him until
 *   the next New York day, even when games are open. No allowance = no limit.
 * Order for one item: hard lock (games only) -> open timer -> closed-today -> class default -> school default -> CLOSED.
 * Every written time ends by itself and is never longer than the end of the New York day, so each new day starts again from the
 * defaults. Unreadable or missing data means CLOSED. The item ids are the gate ids (data-game-id) and the arcade game keys.
 */
(function (root) {
  'use strict';
  var TZ = 'America/New_York';

  // group 'tool' = a student tool page, 'game' = an arcade game (the Games hub and its races/boards/dreidel games).
  // category = a tool that sits in a Learning/Recess category too (fixed, the teacher cannot move it); it is still a tool, not a game.
  var ITEMS = [
    { id: 'chazara', name: 'Chazara', group: 'tool' },
    { id: 'class-gallery', name: 'Class Gallery', group: 'tool' },
    { id: 'class-pointer', name: 'Class Pointer', group: 'tool' },
    { id: 'daily-checklist', name: 'Daily Checklist', group: 'tool' },
    { id: 'halacha', name: 'Halacha', group: 'tool' },
    { id: 'mishnayos-practice', name: 'Mishnayos Practice', group: 'tool' },
    { id: 'posuk-practice-scroll', name: 'Chumash and Mishnayos practice', group: 'tool' },
    { id: 'sefer-hamitzvos', name: 'Sefer HaMitzvos', group: 'tool' },
    { id: 'student-rewards', name: 'Student Rewards', group: 'tool' },
    { id: 'class-activities', name: 'Class Activities', group: 'tool', arcadeOnly: true },
    // The rest of the student pages. arcadeOnly = closed by default like every other item, but the page has no class tool switch of
    // its own (or the server already checks it), so the gate adds NO extra "tool grant" check: only the teacher's open/closed matters.
    { id: 'chayus-meter', name: 'Chayus Meter', group: 'tool', arcadeOnly: true },
    { id: 'davening', name: 'Davening (ET and WT)', group: 'tool', arcadeOnly: true },
    { id: 'homework', name: 'Homework', group: 'tool', arcadeOnly: true },
    { id: 'chavrusa', name: 'Chavrusa of the Day', group: 'tool', arcadeOnly: true },
    { id: 'word-bank', name: 'Word Bank', group: 'tool', arcadeOnly: true },
    { id: 'my-island', name: 'My Island', group: 'tool', arcadeOnly: true },
    { id: 'game-show', name: 'Game Show', group: 'game' },
    { id: 'shorashim', name: 'Shorashim', group: 'game' },
    // Rabbi Kosofsky's weekly lists (sols-shoroshim/). arcadeOnly: no class tool switch of its own, only the teacher's open/closed counts.
    { id: 'sols-shoroshim', name: 'SOLS Shoroshim & Shas Milim', group: 'game', arcadeOnly: true },
    { id: 'yiddish', name: 'Yiddish', group: 'game' },
    { id: 'gematria', name: 'Gematria', group: 'game' },
    { id: 'weekly-quiz', name: 'Quiz Center', group: 'game' },
    { id: 'rashi-letters', name: 'Rashi Letters', group: 'game' },
    { id: 'connect-four', name: 'Connect 4', group: 'game' },
    { id: 'tic-tac-toe', name: 'Tic Tac Toe', group: 'game' },
    { id: 'memory-match', name: 'Memory Match', group: 'game' },
    { id: 'checkers', name: 'Checkers', group: 'game' },
    { id: 'reversi', name: 'Othello', group: 'game' },
    { id: 'bingo', name: 'Bingo', group: 'game' },
    { id: 'math-race', name: 'Math Race', group: 'game' },
    { id: 'set', name: 'Set', group: 'game' },
    { id: 'ludo', name: 'Ludo', group: 'game' },
    { id: 'dominoes', name: 'Dominoes', group: 'game' },
    { id: 'go-fish', name: 'Go Fish', group: 'game' },
    { id: 'uno-style', name: 'Uno-style Cards', group: 'game' },
    { id: 'tag', name: 'Regular Tag', group: 'game' },
    { id: 'manhunt', name: 'Manhunt', group: 'game' },
    { id: 'dreidel-classic', name: 'Dreidel Classic', group: 'game' },
    { id: 'dreidel-battle', name: 'Dreidel Battle', group: 'game' },
    { id: 'dreidel-target', name: 'Dreidel Target', group: 'game' },
    { id: 'dreidel-longest', name: 'Longest Spin', group: 'game' },
    { id: 'dreidel-bowling', name: 'Dreidel Bowling', group: 'game' },
    { id: 'dreidel-gelt', name: 'Gelt Grab', group: 'game' },
    { id: 'dreidel-letter', name: 'Letter Hunt', group: 'game' },
    { id: 'dreidel-distance', name: 'Dreidel Distance', group: 'game' },
    { id: 'dreidel-championship', name: 'Dreidel Championship', group: 'game' },
    { id: 'dreidel-ice', name: 'Dreidel on Ice', group: 'game' }
  ];
  var BY_ID = {};
  ITEMS.forEach(function (item) { BY_ID[item.id] = item; });
  // Teacher-only pages: NOT student tools, so they are in no list a teacher sees (they are not in ITEMS), and a boy can never open
  // them, whatever is written for the class (evaluate says closed, the gate shows "This is a teacher tool"). They stay known, so a
  // gate that has not loaded this list yet still closes them. Work Timer is the owner's own client time tracker.
  var TEACHER_ONLY = [{ id: 'work-timer', name: 'Work Timer', group: 'tool', arcadeOnly: true, teacherOnly: true }];
  TEACHER_ONLY.forEach(function (item) { BY_ID[item.id] = item; });

  // Game categories for the "Open all Learning Games / Recess Games" buttons. This is the STARTING category of each game;
  // the owner can change any game in Admin > Activities (saved at multiplayerCenter/workspaces/<w>/gameGroups/<game>).
  var GROUPS = [{ id: 'learning', name: 'Learning Games' }, { id: 'recess', name: 'Recess Games' }];
  var SUGGESTED = {
    'game-show': 'learning', shorashim: 'learning', yiddish: 'learning', gematria: 'learning', 'weekly-quiz': 'learning',
    'rashi-letters': 'learning', 'math-race': 'learning', 'sols-shoroshim': 'learning'
  };
  // The category of a game: the class's own choice, else the school's (the owner's), else the suggested one.
  function groupOf(id, schoolGroups, classGroups) {
    if (known(id) && entry(id).category) return entry(id).category;
    var maps = [classGroups, schoolGroups];
    for (var i = 0; i < maps.length; i++) {
      var m = maps[i], v = m && typeof m === 'object' && Object.prototype.hasOwnProperty.call(m, id) ? m[id] : null;
      if (v === 'learning' || v === 'recess') return v;
    }
    return SUGGESTED[id] === 'learning' ? 'learning' : 'recess';
  }
  function idsInGroup(group, schoolGroups, classGroups) {
    return ITEMS.filter(function (item) { return (item.group === 'game' || !!item.category) && groupOf(item.id, schoolGroups, classGroups) === group; }).map(function (item) { return item.id; });
  }

  function nyParts(ms) {
    var f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    var p = {};
    f.formatToParts(new Date(ms)).forEach(function (x) { if (x.type !== 'literal') p[x.type] = Number(x.value) || 0; });
    return p;
  }

  // The next midnight, New York time (23 or 25 hours long on the two clock-change days, so check it, do not just add 24 h).
  function endOfNewYorkDay(now) {
    now = Number(now) || Date.now();
    var p = nyParts(now);
    var candidate = now + (86400 - (p.hour * 3600 + p.minute * 60 + p.second)) * 1000 - (now % 1000);
    for (var i = 0; i < 3; i++) {
      var c = nyParts(candidate);
      var sinceMidnight = (c.hour * 3600 + c.minute * 60 + c.second) * 1000;
      if (sinceMidnight === 0) break;
      candidate += sinceMidnight > 43200000 ? 86400000 - sinceMidnight : -sinceMidnight;
    }
    return candidate;
  }

  function num(value) { value = Number(value); return isFinite(value) ? value : 0; }
  function own(map, id) { return map && typeof map === 'object' && Object.prototype.hasOwnProperty.call(map, id) ? map[id] : undefined; }
  // Teacher Labs: each tool a builder teacher uploads is its own student tool, closed by default like every other item.
  // Its item id is "lab-" plus the tool's id without "lb_" (backend/functions/teacher-labs-core.cjs). They are not in ITEMS (each class has its own),
  // so the 🔒 panel adds them for the class, and "Open selected" / "Open all" leave them as they are.
  var LAB_ITEM = /^lab-[a-z0-9]{8,32}$/;
  var LAB_ENTRY = { group: 'tool', arcadeOnly: true, lab: true };
  function isLabItem(id) { return typeof id === 'string' && LAB_ITEM.test(id); }
  function known(id) { return Object.prototype.hasOwnProperty.call(BY_ID, id) || isLabItem(id); }
  function entry(id) { return Object.prototype.hasOwnProperty.call(BY_ID, id) ? BY_ID[id] : (isLabItem(id) ? LAB_ENTRY : null); }
  function isArcadeOnly(id) { return known(id) && entry(id).arcadeOnly === true; }
  function isTeacherOnly(id) { return known(id) && entry(id).teacherOnly === true; }
  function isGame(id) { return known(id) && entry(id).group === 'game'; }
  // What closes by itself in class (class-day.js, status({ game })): every game, the Games hub, and My Island (a reward, not a lesson).
  function closesInClass(id) { return id === 'multiplayer-center' || id === 'my-island' || isGame(id); }

  // state: { gamesLocked, itemAccess: { openUntil:{}, closedUntil:{}, defaultOn:{} }, free } (any part may be missing)
  // free = outside the class's school day (class-day.js status().free): everything is open except what the teacher closed.
  function evaluate(state, id, now) {
    state = state || {};
    now = Number(now) || Date.now();
    id = String(id || '');
    if (!known(id)) return { open: false, reason: 'unknown', until: 0 };
    if (entry(id).exempt) return { open: true, reason: 'exempt', until: 0 };
    if (entry(id).teacherOnly) return { open: false, reason: 'teacher-only', until: 0 };
    if (state.gamesLocked === true && isGame(id)) return { open: false, reason: 'locked', until: 0 };
    var access = state.itemAccess || {};
    var openUntil = num(own(access.openUntil, id));
    if (openUntil > now) return { open: true, reason: 'timer', until: openUntil };
    var closedUntil = num(own(access.closedUntil, id));
    if (closedUntil > now) return { open: false, reason: 'closed-today', until: closedUntil };
    var classDefault = own(access.defaultOn, id);
    if (classDefault === true) return { open: true, reason: 'default-on', until: 0 };
    if (state.free === true) return { open: true, reason: 'free-time', until: 0 };
    if (classDefault === false) return { open: false, reason: 'default-off', until: 0 };
    if (own((state.school || {}).defaultOn, id) === true) return { open: true, reason: 'default-on', until: 0 };
    return { open: false, reason: 'default-off', until: 0 };
  }

  // ---- Daily minutes ----
  // The New York calendar day, YYYY-MM-DD (the key the day's play time and extra minutes are filed under).
  function dayKey(now) {
    var f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
    return f.format(new Date(Number(now) || Date.now()));
  }
  function wholeMinutes(v) { v = Number(v); return isFinite(v) && v > 0 ? Math.min(600, Math.round(v)) : 0; }
  // The daily allowance for a game in minutes: the class's own value (0 = no limit), else the school's, else 0 (no limit).
  function limitMinutes(state, id) {
    state = state || {};
    id = String(id || '');
    if (!isGame(id)) return 0;
    var mine = own(((state.itemAccess || {}).dailyMinutes), id);
    if (mine !== undefined && mine !== null) return wholeMinutes(mine);
    return wholeMinutes(own((state.school || {}).dailyMinutes, id));
  }
  // Extra minutes the teacher gave this boy for this game on this day.
  function extraMinutes(state, day, studentId, id) {
    var days = ((state || {}).itemAccess || {}).extraMinutes;
    var perStudent = own(own(days, String(day)), String(studentId));
    return wholeMinutes(own(perStudent, String(id)));
  }
  // Seconds this boy still has for the game today, or null when there is no limit. usedSeconds = what he has played today.
  function timeLeftSeconds(state, id, studentId, usedSeconds, now) {
    var limit = limitMinutes(state, id);
    if (!limit) return null;
    var total = (limit + extraMinutes(state, dayKey(now), studentId, id)) * 60;
    return Math.max(0, total - Math.max(0, num(usedSeconds)));
  }
  // Open for THIS boy right now: open for the class AND he still has time left.
  function evaluateFor(state, id, studentId, usedSeconds, now) {
    var r = evaluate(state, id, now);
    if (!r.open) return r;
    var left = timeLeftSeconds(state, id, studentId, usedSeconds, now);
    if (left !== null && left <= 0) return { open: false, reason: 'time-used', until: endOfNewYorkDay(now), limitMinutes: limitMinutes(state, id) };
    return r;
  }

  // The Games hub opens when at least one game is open (it has nothing to show otherwise).
  function anyGameOpen(state, now) {
    return ITEMS.some(function (item) { return item.group === 'game' && evaluate(state, item.id, now).open; });
  }

  function clean(ids) {
    var seen = {};
    return (Array.isArray(ids) ? ids : []).map(String).filter(function (id) {
      if (!known(id) || entry(id).exempt || entry(id).teacherOnly || seen[id]) return false;
      seen[id] = true;
      return true;
    });
  }

  // What "Open selected" / "Open all" write (a flat update at the class path). minutes = 0 (or none) means: open until the
  // end of the day. Opening any game also clears the old "Lock Games" flag, because the teacher is choosing to open it.
  // closesAt (ms) = when the class's next class time starts (class-day.js): the games left open close then; the learning tools too
  // when the class's whole site closes in class (wholeSite).
  function openWrites(ids, now, minutes, closesAt, wholeSite) {
    now = Number(now) || Date.now();
    function untilFor(id) {
      var day = closesAt > now && (closesInClass(id) || wholeSite !== false) ? Math.min(endOfNewYorkDay(now), closesAt) : endOfNewYorkDay(now);
      return minutes > 0 ? Math.min(now + Math.round(minutes) * 60000, day) : day;
    }
    var w = {};
    clean(ids).forEach(function (id) {
      w['itemAccess/openUntil/' + id] = untilFor(id);
      w['itemAccess/closedUntil/' + id] = null;
      if (isGame(id)) w.gamesLocked = false;
    });
    return w;
  }

  // "Close all" / closing some: closed for the rest of the day (this is what beats an item that is open by default).
  function closeWrites(ids, now) {
    var day = endOfNewYorkDay(now);
    var w = {};
    clean(ids).forEach(function (id) {
      w['itemAccess/openUntil/' + id] = null;
      w['itemAccess/closedUntil/' + id] = day;
    });
    return w;
  }

  function allIds() { return ITEMS.map(function (item) { return item.id; }); }

  // "Open selected": the ticked items open (for the timer), and everything NOT ticked is closed for the day.
  function openOnlyWrites(selectedIds, now, minutes) {
    var selected = clean(selectedIds), pick = {};
    selected.forEach(function (id) { pick[id] = true; });
    var w = closeWrites(allIds().filter(function (id) { return !pick[id]; }), now);
    var opened = openWrites(selected, now, minutes);
    Object.keys(opened).forEach(function (key) { w[key] = opened[key]; });
    return w;
  }

  function defaultWrites(id, on) {
    id = String(id || '');
    var w = {};
    if (known(id) && !entry(id).exempt && !entry(id).teacherOnly) w['itemAccess/defaultOn/' + id] = on ? true : null;
    return w;
  }

  // The teacher's last selection, kept as a preset (the whole preset is replaced, so un-ticked items drop out).
  function presetWrites(ids) {
    var pick = {}, w = {};
    clean(ids).forEach(function (id) { pick[id] = true; });
    ITEMS.forEach(function (item) { if (!item.exempt) w['itemAccess/preset/' + item.id] = pick[item.id] ? true : null; });
    return w;
  }

  // ---- Settings writes (flat updates). Class values are relative to the class record; school values to the workspace node. ----
  var KINDS = { defaultOn: 'bool', dailyMinutes: 'minutes', group: 'group' };
  function validValue(kind, value) {
    if (value === null) return true;
    if (KINDS[kind] === 'bool') return value === true || value === false;
    if (KINDS[kind] === 'minutes') return typeof value === 'number' && isFinite(value) && value >= 0 && value <= 600 && Math.round(value) === value;
    if (KINDS[kind] === 'group') return value === 'learning' || value === 'recess';
    return false;
  }
  // value null = remove the class's own value (use the school's).
  function settingWrites(kind, id, value) {
    id = String(id || '');
    var w = {};
    if (!KINDS[kind] || !known(id) || entry(id).exempt || entry(id).teacherOnly || !validValue(kind, value)) return w;
    if ((kind === 'dailyMinutes' || kind === 'group') && !isGame(id)) return w;
    w['itemAccess/' + kind + '/' + id] = value;
    // The teacher's newest choice wins: making an item open by default clears an earlier "Close all" of today.
    if (kind === 'defaultOn' && value === true) w['itemAccess/closedUntil/' + id] = null;
    return w;
  }
  // School defaults live in schoolDefaults/<kind>/<id>, and the school's categories in gameGroups/<id> (the owner's Admin).
  function schoolSettingWrites(kind, id, value) {
    id = String(id || '');
    var w = {};
    if (!KINDS[kind] || !known(id) || entry(id).exempt || entry(id).teacherOnly || !validValue(kind, value)) return w;
    if ((kind === 'dailyMinutes' || kind === 'group') && !isGame(id)) return w;
    w[kind === 'group' ? 'gameGroups/' + id : 'schoolDefaults/' + kind + '/' + id] = value;
    return w;
  }
  // "Reset to the school defaults": delete the class's own value of every setting for these items.
  function resetWrites(ids) {
    var w = {};
    clean(ids).forEach(function (id) {
      w['itemAccess/defaultOn/' + id] = null;
      if (isGame(id)) { w['itemAccess/dailyMinutes/' + id] = null; w['itemAccess/group/' + id] = null; }
    });
    return w;
  }
  // Extra minutes for ONE boy for one game, today only (it files under today's New York date, so tomorrow it is simply not there).
  // total = the new total of extra minutes for him today (0 removes it).
  function extraWrites(studentId, id, totalMinutes, now) {
    studentId = String(studentId || ''); id = String(id || '');
    var w = {};
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(studentId) || !isGame(id) || entry(id).exempt) return w;
    var n = wholeMinutes(totalMinutes);
    w['itemAccess/extraMinutes/' + dayKey(now) + '/' + studentId + '/' + id] = n > 0 ? n : null;
    return w;
  }

  var api = {
    ITEMS: ITEMS, GROUPS: GROUPS, isLabItem: isLabItem, SUGGESTED: SUGGESTED, groupOf: groupOf, idsInGroup: idsInGroup, evaluate: evaluate, anyGameOpen: anyGameOpen, isKnown: known, closesInClass: closesInClass, isGame: isGame, isArcadeOnly: isArcadeOnly, isTeacherOnly: isTeacherOnly,
    openWrites: openWrites, closeWrites: closeWrites, openOnlyWrites: openOnlyWrites, defaultWrites: defaultWrites,
    presetWrites: presetWrites, endOfNewYorkDay: endOfNewYorkDay,
    dayKey: dayKey, limitMinutes: limitMinutes, extraMinutes: extraMinutes, timeLeftSeconds: timeLeftSeconds, evaluateFor: evaluateFor,
    settingWrites: settingWrites, schoolSettingWrites: schoolSettingWrites, resetWrites: resetWrites, extraWrites: extraWrites
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.B3ArcadeOpen = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this);
