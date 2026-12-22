/*
 * THE ONE LOCK: "is this item open for this boy right now?" (docs/ONE-LOCK-PLAN.md, step 1; owner's decisions of 17 Dec 2026.)
 * NOT IN USE YET: only the teacher's settings page (one-lock.html) and its save (oneLockSave) load this file, to show and save settings.
 * Nothing obeys it: until switch day class-day.js, arcade-open-policy.js and
 * game-gate.js decide. Pure functions: no page, no network, no clock of its own (the caller passes the school's time).
 *
 * Everything is LOCKED unless a teacher opened it. Order for one item:
 *   1. Class Pointer                         open, always: the teacher controls it himself (owner, 20 Dec 2026), also in the emergency lock
 *   2. the owner's emergency lock            locked
 *   3. a teacher-only page, an unknown item, or a tool that is off for this boy (o.off)      locked
 *   4. whose time is it? Inside the hours of one or more of his classes only those classes are asked, and with two at once the item
 *      is open only if BOTH say open. Outside all of them it is free time: every class of his is asked, the newest choice wins.
 *   5. each class answers: Open now (or the activity the teacher is leading) -> the item's own exception -> its category -> nothing
 *   6. nobody opened it                      locked
 * Anything that could not be read is locked (except Class Pointer).
 *
 * One class's record:
 *   class: { every: SLOTS, fri: SLOTS | 'none', ... }        class time. "every" repeats Monday to Friday; a day with its own value uses that.
 *                                                            The class's hours run from the first slot of the day to the end of the last.
 *   free:  { every: SLOTS, fri: ..., off: SLOTS }            free time. "off" = days off ("No school today", or a day without class).
 *   noSchool: 'YYYY-MM-DD'                                   "No school today": that one New York day is a day off
 *   groups: { <game>: 'learning'|'recess' }                  the class's own category for a game (as today)
 *   now:   { <id>: { who: 'class'|'boys', boys: {<studentId>: true}, items: {<item>: true}, at, until, by } }       Open now
 * SLOTS = { <id>: { start: '10:15', end: '10:30', open: {<category>: CHOICE}, items: {<item>: CHOICE}, early: true } }
 *   Free slots count before the boy's first class of the day and after ALL of his classes of that day are over (owner, 22 Dec 2026:
 *   B3 ET's 6:30-8:45 AM stayed closed). early (free slots only): also counts between his classes.
 * CHOICE = { on: true|false, at: ms, by: 'name' }            at and by say who chose it last (newest wins, and the clash warning)
 *
 * o = { emergency: false, classes: { <classId>: record, or null when the teacher set nothing yet }, studentId, off: {<item>: true},
 *       schoolGroups: {<game>: category}, leading: { <classId>: { item, at, by } }, homeworkTask: true on a page opened for his assigned task }
 * A class whose record could not be read must be passed as undefined, never as null.
 */
(function (root) {
  'use strict';
  var TZ = 'America/New_York', MINUTE = 60000;
  var DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var CATEGORIES = [{ id: 'davening', name: 'Davening' }, { id: 'tools', name: 'Tools' }, { id: 'learning', name: 'Learning games' }, { id: 'recess', name: 'Recess games' }];
  // Fixed places. My Island is a reward, not a lesson: it goes with the recess games (as today, where it closes in class like a game).
  var PLACE = { davening: 'davening', 'chayus-meter': 'davening', 'my-island': 'recess' };
  var POINTER = 'class-pointer', HUB = 'multiplayer-center', HOMEWORK = 'homework';

  // The list of items and the starting category of each game stay in one place: arcade-open-policy.js.
  function policy() {
    if (root.B3ArcadeOpen) return root.B3ArcadeOpen;
    return typeof require === 'function' ? require('../arcade-open-policy.js') : null;
  }
  function isObject(v) { return !!v && typeof v === 'object'; }
  function own(map, key) { return isObject(map) && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined; }
  function values(map) { return isObject(map) ? Object.keys(map).map(function (k) { return map[k]; }).filter(isObject) : []; }
  function number(v) { v = Number(v); return isFinite(v) ? v : 0; }

  // The category of an item for a class ('' = not an item a teacher can open).
  function categoryOf(id, record, schoolGroups) {
    var p = policy();
    if (!p || !p.isKnown(id) || p.isTeacherOnly(id) || id === POINTER) return '';
    if (own(PLACE, id)) return PLACE[id];
    return p.isGame(id) ? p.groupOf(id, schoolGroups, record && record.groups) : 'tools';
  }

  // ---------- the clock (always New York) ----------
  var format = null;
  function moment(ms) {
    var f = format || (format = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' })), p = {};
    f.formatToParts(new Date(ms)).forEach(function (x) { if (x.type !== 'literal') p[x.type] = x.value; });
    return { ms: ms, day: String(p.weekday).toLowerCase(), date: p.year + '-' + p.month + '-' + p.day, minute: (Number(p.hour) % 24) * 60 + Number(p.minute) };
  }
  // Today at `minute` past midnight (1440 = the next midnight), also on the two clock-change days.
  function msAt(m, minute) {
    var ms = m.ms - (m.ms % MINUTE) + (minute - m.minute) * MINUTE;
    var off = ((minute - moment(ms).minute) % 1440 + 1440) % 1440;
    return ms + (off > 720 ? off - 1440 : off) * MINUTE;
  }
  function minuteOf(text) {
    var t = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(text || ''));
    return t ? Number(t[1]) * 60 + Number(t[2]) : text === '24:00' ? 1440 : -1;
  }

  // ---------- one class's day ----------
  // Slots in order; a slot with a broken time does not count.
  function slotsOf(map) {
    return values(map).map(function (s) { return { start: minuteOf(s.start), end: minuteOf(s.end), slot: s }; })
      .filter(function (s) { return s.start >= 0 && s.end > s.start; }).sort(function (a, b) { return a.start - b.start; });
  }
  function weekend(day) { return day === 'sat' || day === 'sun'; }
  function daySlots(lists, day) {
    var mine = own(lists, day);
    if (mine === 'none') return [];
    return slotsOf(isObject(mine) ? mine : weekend(day) ? null : own(lists, 'every'));
  }
  // ---------- class times from the Class times page (step 5: ONE place to set times) ----------
  // record.times (never saved: the caller adds it, see withTimes) = the class's class times, { mon: [{start,end}] or { a:{start,end} } }.
  // With it the class's own slots carry no times: record.class.<day or every> = { p1: {open, items}, b1: {...} }, where p1 is the day's
  // first class time and b1 the break after it. A day without its own choices uses "every". The hours stay where the times page says.
  function windowsOf(times, day) {
    var v = own(times, day), list = Array.isArray(v) ? v : values(v);
    return list.filter(isObject).map(function (w) { return { start: minuteOf(w.start), end: minuteOf(w.end) }; })
      .filter(function (w) { return w.start >= 0 && w.end > w.start; }).sort(function (a, b) { return a.start - b.start; });
  }
  function linkedSlots(record, day) {
    var lists = record.class, mine = own(lists, day), choices = isObject(mine) ? mine : own(lists, 'every'), out = [];
    windowsOf(record.times, day).forEach(function (w, i, all) {
      out.push({ start: w.start, end: w.end, key: 'p' + (i + 1), slot: own(choices, 'p' + (i + 1)) || {} });
      var next = all[i + 1];
      if (next && next.start > w.end) out.push({ start: w.end, end: next.start, key: 'b' + (i + 1), slot: own(choices, 'b' + (i + 1)) || {} });
    });
    return out;
  }
  // The record with its class times added (undefined stays undefined: not read).
  function withTimes(record, times) {
    if (record === undefined) return undefined;
    var out = {};
    Object.keys(isObject(record) ? record : {}).forEach(function (k) { out[k] = record[k]; });
    out.times = isObject(times) ? times : {};
    return out;
  }

  // -> { hours: {start, end} | null, classSlots, freeSlots, dayOff }
  function dayOf(record, m) {
    record = record || {};
    var linked = isObject(record.times);
    var noSchool = record.noSchool === m.date, lists = record.class, free = record.free;
    var classSlots = noSchool ? [] : linked ? linkedSlots(record, m.day) : daySlots(lists, m.day);
    // A class with no class slots at all has ordinary weekdays, not a week of days off.
    var hasClass = linked ? DAYS.some(function (d) { return windowsOf(record.times, d).length > 0; })
      : Object.keys(isObject(lists) ? lists : {}).some(function (d) { return slotsOf(lists[d]).length > 0; });
    var dayOff = noSchool || (!classSlots.length && (weekend(m.day) || hasClass));
    var freeSlots = dayOff ? (!noSchool && own(free, m.day) !== undefined ? daySlots(free, m.day) : slotsOf(own(free, 'off'))) : daySlots(free, m.day);
    var hours = classSlots.length ? { start: classSlots[0].start, end: Math.max.apply(null, classSlots.map(function (s) { return s.end; })) } : null;
    return { hours: hours, classSlots: classSlots, freeSlots: freeSlots, dayOff: dayOff };
  }
  // The slot running at this minute (the one that began last, should two overlap).
  function running(slots, minute) {
    var on = slots.filter(function (s) { return minute >= s.start && minute < s.end; });
    return on.length ? on[on.length - 1] : null;
  }

  // ---------- whose time is it? ----------
  function look(o, ms) {
    var m = moment(ms), ids = Object.keys((o && o.classes) || {}), days = {}, readable = ids.length > 0;
    ids.forEach(function (id) {
      var record = o.classes[id];
      if (record !== null && !isObject(record)) readable = false;   // not read: it may be that class's hours right now
      else days[id] = dayOf(record, m);
    });
    var meeting = ids.filter(function (id) { var h = days[id] && days[id].hours; return h && m.minute >= h.start && m.minute < h.end; });
    // His day has begun and a class is still to come: free slots wait. Before his first class they count (before school).
    var hours = ids.map(function (id) { return days[id] && days[id].hours; }).filter(Boolean);
    var waiting = hours.some(function (h) { return h.start <= m.minute; }) && hours.some(function (h) { return h.end > m.minute; });
    return { m: m, days: days, readable: readable, kind: meeting.length ? 'class' : 'free', ids: meeting.length ? meeting : ids, waiting: waiting };
  }
  // { kind: 'class'|'free'|'unknown', classIds }: the classes that decide for this boy at this moment.
  function decides(o, ms) {
    var v = look(o, ms);
    return v.readable ? { kind: v.kind, classIds: v.ids } : { kind: 'unknown', classIds: [] };
  }

  // ---------- what one class says about one item ----------
  function choice(value, reason) { return isObject(value) && typeof value.on === 'boolean' ? { on: value.on, at: number(value.at), by: String(value.by || ''), reason: reason } : null; }
  function openedNow(record, id, studentId, ms) {
    var best = null;
    values(record && record.now).forEach(function (n) {
      // "boys" without this boy's name in it is never for him, also when the list of boys is empty or was not saved.
      var his = n.who === 'class' || (n.who === 'boys' && !!studentId && own(n.boys, studentId) === true);
      // true = opened now, false = closed now (one tap on the page, owner 20 Dec 2026); the newest wins, until it ends.
      var on = own(n.items, id);
      if (his && typeof on === 'boolean' && number(n.until) > ms && (!best || number(n.at) > best.at)) best = { on: on, at: number(n.at), by: String(n.by || ''), reason: on ? 'open-now' : 'closed-now' };
    });
    return best;
  }
  // -> { on, at, by, reason } or null (this class chose nothing for it)
  function says(o, v, classId, id) {
    var record = o.classes[classId], day = v.days[classId], now = openedNow(record, id, o.studentId, v.m.ms), led = own(o.leading, classId);
    if (now) return now;
    if (isObject(led) && led.item === id) return { on: true, at: number(led.at), by: String(led.by || ''), reason: 'leading' };
    var slots = v.kind === 'class' ? day.classSlots : day.freeSlots.filter(function (s) { return day.dayOff || !v.waiting || s.slot.early === true; });
    var at = running(slots, v.m.minute);
    if (!at) return null;
    return choice(own(at.slot.items, id), 'exception') || choice(own(at.slot.open, categoryOf(id, record, o.schoolGroups)), 'category');
  }

  // ---------- the answer ----------
  function be(open, reason, classId, by) { return { open: open, reason: reason, classId: classId || '', by: by || '' }; }
  // -> { open, reason, classId, by }. reason when open: 'class-pointer' | 'open-now' | 'leading' | 'exception' | 'category' | 'homework-task' | 'game-open' (the Arcade)
  //    when locked: 'emergency' | 'unknown' (not read) | 'not-an-item' | 'off' | 'closed' (a teacher closed it) | 'not-opened'
  function evaluate(o, id, ms) {
    o = o || {}; id = String(id || '');
    if (id === POINTER) return be(true, 'class-pointer');
    if (o.emergency === true) return be(false, 'emergency');
    var p = policy();
    if (!p || o.emergency !== false || !(number(ms) > 0)) return be(false, 'unknown');
    if (id !== HUB && !categoryOf(id, null, null)) return be(false, 'not-an-item');
    if (own(o.off, id) === true) return be(false, 'off');
    if (id === HUB) return p.ITEMS.some(function (i) { return p.isGame(i.id) && evaluate(o, i.id, ms).open; }) ? be(true, 'game-open') : be(false, 'not-opened');
    var v = look(o, ms);
    if (!v.readable) return be(false, 'unknown');
    var said = v.ids.map(function (c) { return { classId: c, say: says(o, v, c, id) }; }), result = null;
    if (v.kind === 'class') {
      // Every class that meets now must open it.
      var no = said.filter(function (s) { return !s.say || !s.say.on; })[0];
      result = no ? be(false, no.say ? 'closed' : 'not-opened', no.classId, no.say && no.say.by) : be(true, said[0].say.reason, said[0].classId, said[0].say.by);
    } else {
      // Free time: the newest choice wins; at the same moment, closed wins.
      var top = said.filter(function (s) { return s.say; }).sort(function (a, b) { return b.say.at - a.say.at || (a.say.on ? 1 : 0) - (b.say.on ? 1 : 0); })[0];
      result = top ? be(top.say.on, top.say.on ? top.say.reason : 'closed', top.classId, top.say.by) : be(false, 'not-opened');
    }
    // An assigned homework task opens its own page, only while Homework itself is open.
    if (!result.open && o.homeworkTask === true && id !== HOMEWORK && evaluate(o, HOMEWORK, ms).open) return be(true, 'homework-task');
    return result;
  }
  function isOpen(o, id, ms) { return evaluate(o, id, ms).open; }
  // Everything this boy sees right now (the tools a builder teacher made are passed in: each class has its own).
  function openItems(o, ms, labItems) {
    var p = policy();
    return (p ? p.ITEMS.map(function (i) { return i.id; }) : [POINTER]).concat(labItems || []).filter(function (id) { return isOpen(o, id, ms); });
  }

  // The next moment anything can change by the clock (ms): a slot or an Open now starting or ending, at the latest midnight.
  function nextChange(o, ms) {
    var v = look(o, ms), next = msAt(v.m, 1440);
    function at(t) { if (t > ms && t < next) next = t; }
    Object.keys(v.days).forEach(function (id) {
      v.days[id].classSlots.concat(v.days[id].freeSlots).forEach(function (s) { at(msAt(v.m, s.start)); at(msAt(v.m, s.end)); });
      values(o.classes[id] && o.classes[id].now).forEach(function (n) { at(number(n.until)); });
    });
    return next;
  }
  // When an open item really closes (ms), for "open until" and the one-minute warning. It looks past a slot that is followed by another
  // open one. 0 = it is not open, or it stays open past midnight.
  function closesAt(o, id, ms) {
    if (!isOpen(o, id, ms)) return 0;
    for (var t = ms, date = moment(ms).date; ;) {
      t = nextChange(o, t);
      if (!isOpen(o, id, t)) return t;
      if (moment(t).date !== date) return 0;
    }
  }

  // When an Open now pressed by this class's teacher ends: with the slot that is running; with no slot running, when the next one starts;
  // in free time with no slot, at midnight or when his class begins.
  function openNowEnds(record, ms) {
    var m = moment(ms), day = dayOf(record, m), h = day.hours, inClass = !!h && m.minute >= h.start && m.minute < h.end;
    var slots = inClass ? day.classSlots : day.freeSlots, run = running(slots, m.minute), end = 1440;
    if (run) end = run.end;
    else if (inClass) end = slots.filter(function (s) { return s.start > m.minute; })[0].start;
    if (!inClass && h && h.start > m.minute) end = Math.min(end, h.start);
    return msAt(m, end);
  }

  // The clash warning for ONE boy. change = { classId, item or category, on, from, to (ms), early } is what a teacher is about to set.
  // -> [{ classId, item, on, by, at }], one for each other class and item whose teacher chose the opposite for a moment of it.
  // Only free time can clash: in class hours that class decides. "Never opened" is not a choice. early: true for an Open now and a day-off slot.
  function clashes(o, change) {
    var p = policy(), found = [], seen = {}, from = number(change.from), to = number(change.to);
    if (!p || !(from > 0)) return found;
    var mine = o.classes[change.classId], ids = change.item ? [change.item] : p.ITEMS.map(function (i) { return i.id; }).filter(function (id) { return categoryOf(id, mine, o.schoolGroups) === change.category; });
    for (var t = from; t < to; t = nextChange(o, t)) {
      var v = look(o, t);
      if (!v.readable || v.kind !== 'free' || (v.waiting && change.early !== true)) continue;
      v.ids.forEach(function (c) {
        if (c === change.classId) return;
        ids.forEach(function (id) {
          var say = says(o, v, c, id), key = c + ' ' + id;
          if (!say || say.on === change.on || seen[key]) return;
          seen[key] = true;
          found.push({ classId: c, item: id, on: say.on, by: say.by, at: say.at });
        });
      });
    }
    return found;
  }

  // This class's hours today, as ms: { from, to } while or before they run, or null (no class today, or already over).
  function hoursLeft(record, ms) {
    var m = moment(ms), h = dayOf(record, m).hours;
    return h && h.end > m.minute ? { from: msAt(m, h.start), to: msAt(m, h.end) } : null;
  }

  // Every clash this class's own settings make for ONE boy (o.studentId), from now through the next `days` days (default 7):
  // its free-time slots, day by day, and the Open now that is running for him. Same answer shape as clashes(), each one once.
  function clashesOf(o, classId, ms, days) {
    var record = o && o.classes && o.classes[classId], found = [], seen = {};
    if (!isObject(record) || !(number(ms) > 0)) return found;
    function add(list) { list.forEach(function (c) { var k = c.classId + ' ' + c.item + ' ' + c.on; if (!seen[k]) { seen[k] = true; found.push(c); } }); }
    function each(slot, fn) {
      Object.keys(isObject(slot.open) ? slot.open : {}).forEach(function (c) { var v = choice(slot.open[c]); if (v) fn({ category: c }, v.on); });
      Object.keys(isObject(slot.items) ? slot.items : {}).forEach(function (i) { var v = choice(slot.items[i]); if (v) fn({ item: i }, v.on); });
    }
    var noon = msAt(moment(ms), 720);
    for (var d = 0; d < (days || 7); d++) {
      var m = moment(noon + d * 1440 * MINUTE), day = dayOf(record, m);
      day.freeSlots.forEach(function (s) {
        var from = Math.max(msAt(m, s.start), ms), to = msAt(m, s.end);
        if (to <= from) return;
        each(s.slot, function (key, on) {
          var list = clashes(o, Object.assign({ classId: classId, on: on, from: from, to: to, early: day.dayOff || s.slot.early === true }, key));
          // A whole category does not speak for an item this slot has its own exception for.
          add(key.category ? list.filter(function (c) { return !choice(own(s.slot.items, c.item)); }) : list);
        });
      });
    }
    values(record.now).forEach(function (n) {
      var his = n.who === 'class' || (n.who === 'boys' && own(n.boys, o.studentId) === true);
      if (!his || !(number(n.until) > ms)) return;
      Object.keys(isObject(n.items) ? n.items : {}).forEach(function (i) { add(clashes(o, { classId: classId, item: i, on: true, from: Math.max(number(n.at), ms), to: number(n.until), early: true })); });
    });
    return found;
  }

  var api = { DAYS: DAYS, CATEGORIES: CATEGORIES, categoryOf: categoryOf, decides: decides, evaluate: evaluate, isOpen: isOpen, openItems: openItems,
    nextChange: nextChange, closesAt: closesAt, openNowEnds: openNowEnds, clashes: clashes, hoursLeft: hoursLeft, clashesOf: clashesOf,
    withTimes: withTimes, classSlotsOf: function (record, ms) { return dayOf(record, moment(ms)).classSlots; } };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.B3OneLock = api;
})(typeof window !== 'undefined' ? window : globalThis);
