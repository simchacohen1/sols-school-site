/*
 * MASTER SCHEDULE 5787: the class times of the 20 boys' classes (B1 to B8), New York time, for the Class times page
 * (class-schedule-editor.js). It only fills in the page: a class follows these times once its teacher presses Save, and from then on the
 * saved times are the class's one timetable (class-day.js). Nothing else asks this file whether a class is open.
 *
 * Source: "Master Schedule 5787 BEH.pdf", pages 6-25, as read and checked by Rabbi Shmully Litvin for PR 1409.
 * A recess is a Break of 10 minutes or more, or lunch. Everything else between the first and the last block of the day is class time:
 * shorter breaks and unlabeled gaps too. (B8 has no labeled weekday break, so it has recess only at lunch.)
 *
 * Each day: [class times before lunch, class times after lunch]. A day with no lunch is all in the first part. Most classes on the
 * site are only a morning or only an afternoon, so each takes its own part, and a boy in both is never in two classes at once.
 * A new school year: replace the times here.
 */
(function (root) {
  'use strict';
  var DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var YEAR = '5787';
  var PARTS = [{ id: 'first', name: 'Before lunch' }, { id: 'second', name: 'After lunch' }, { id: 'all', name: 'Whole day' }];
  var CLASSES = {
    'b1-et': { name: 'B1 ET', days: { mon: ['08:45-10:15 10:30-12:00', ''], tue: ['08:45-10:15 10:30-12:00', ''], wed: ['08:45-10:15 10:30-12:00', ''], thu: ['08:45-10:15 10:30-12:00', ''], fri: ['08:45-10:15 10:30-12:00', ''] } },
    'b1-wt': { name: 'B1 WT', days: { mon: ['12:15-13:45 14:00-15:30', ''], tue: ['12:15-13:45 14:00-15:30', ''], wed: ['12:15-13:45 14:00-15:30', ''], thu: ['12:15-13:45 14:00-15:30', ''], fri: ['11:00-12:30 12:45-14:15', ''] } },
    'b2-et': { name: 'B2 ET', days: { mon: ['08:45-10:15 10:25-11:10 11:20-12:00', '12:45-13:30 13:40-14:20'], tue: ['08:45-10:15 10:25-11:10 11:20-12:00', '12:45-13:30 13:40-14:20'], wed: ['08:45-10:15 10:25-11:10 11:20-12:00', '12:45-13:30 13:40-14:20'], thu: ['08:45-10:15 10:25-11:10 11:20-12:00', '12:45-13:30 13:40-14:20'], fri: ['08:45-10:15 10:25-11:10 11:20-12:00', ''] } },
    'b2-wt': { name: 'B2 WT', days: { mon: ['12:15-14:35 14:45-15:30', '16:15-17:00 17:10-17:50'], tue: ['12:15-14:35 14:45-15:30', '16:15-17:00 17:10-17:50'], wed: ['12:15-14:35 14:45-15:30', '16:15-17:00 17:10-17:50'], thu: ['12:15-14:35 14:45-15:30', '16:15-17:00 17:10-17:50'], fri: ['11:00-12:30 12:40-13:20 13:30-14:15', ''] } },
    'b3-et': { name: 'B3 ET', days: { mon: ['08:45-10:15 10:25-11:05 11:15-12:00', '12:45-13:30 13:40-14:25 14:35-15:15'], tue: ['08:45-10:15 10:25-11:05 11:15-12:00', '12:45-13:30 13:40-14:25 14:35-15:15'], wed: ['08:45-10:15 10:25-11:05 11:15-12:00', '12:45-13:30 13:40-14:25 14:35-15:15'], thu: ['08:45-10:15 10:25-11:05 11:15-12:00', '12:45-13:30 13:40-14:25 14:35-15:15'], fri: ['08:45-10:15 10:25-11:05 11:15-12:00', ''] } },
    'b3-wt': { name: 'B3 WT', days: { mon: ['12:20-13:50 14:00-14:45 14:55-15:35', '16:15-17:00 17:10-17:55 18:05-18:45'], tue: ['12:20-13:50 14:00-14:45 14:55-15:35', '16:15-17:00 17:10-17:55 18:05-18:45'], wed: ['12:20-13:50 14:00-14:45 14:55-15:35', '16:15-17:00 17:10-17:55 18:05-18:45'], thu: ['12:20-13:50 14:00-14:45 14:55-15:35', '16:15-17:00 17:10-17:55 18:05-18:45'], fri: ['11:00-12:30 12:40-13:25 13:35-14:15', ''] } },
    'b4-et-1': { name: 'B4 ET 1', days: { mon: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], tue: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], wed: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], thu: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], fri: ['08:45-10:30 10:45-12:00', ''] } },
    'b4-et-2': { name: 'B4 ET 2', days: { mon: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], tue: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], wed: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], thu: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], fri: ['08:45-10:30 10:45-12:00', ''] } },
    'b4-wt': { name: 'B4 WT', days: { mon: ['12:20-14:00 14:15-15:35', '16:15-17:15 17:30-18:45'], tue: ['12:20-14:00 14:15-15:35', '16:15-17:15 17:30-18:45'], wed: ['12:20-14:00 14:15-15:35', '16:15-17:15 17:30-18:45'], thu: ['12:20-14:00 14:15-15:35', '16:15-17:15 17:30-18:45'], fri: ['11:00-12:55 13:10-14:15', ''] } },
    'b5-et': { name: 'B5 ET', days: { mon: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], tue: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], wed: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], thu: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], fri: ['08:45-10:30 10:45-12:00', ''] } },
    'b5-wt': { name: 'B5 WT', days: { mon: ['12:15-14:00 14:15-15:30', '16:15-17:15 17:30-18:45'], tue: ['12:15-14:00 14:15-15:30', '16:15-17:15 17:30-18:45'], wed: ['12:15-14:00 14:15-15:30', '16:15-17:15 17:30-18:45'], thu: ['12:15-14:00 14:15-15:30', '16:15-17:15 17:30-18:45'], fri: ['11:00-12:55 13:10-14:15', ''] } },
    'b6-et-1': { name: 'B6 ET 1', days: { mon: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], tue: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], wed: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], thu: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], fri: ['08:45-10:30 10:45-12:00', ''] } },
    'b6-et-2': { name: 'B6 ET 2', days: { mon: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], tue: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], wed: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], thu: ['08:45-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], fri: ['08:45-10:30 10:45-12:00', ''] } },
    'b6-wt': { name: 'B6 WT', days: { mon: ['12:20-14:00 14:15-15:35', '16:15-17:15 17:30-18:45'], tue: ['12:20-14:00 14:15-15:35', '16:15-17:15 17:30-18:45'], wed: ['12:20-14:00 14:15-15:35', '16:15-17:15 17:30-18:45'], thu: ['12:20-14:00 14:15-15:35', '16:15-17:15 17:30-18:45'], fri: ['11:00-12:55 13:10-14:15', ''] } },
    'b7-et-1': { name: 'B7 ET 1', days: { sun: ['08:30-10:45 11:00-12:30', ''], mon: ['08:30-10:30 10:45-12:00', '12:50-13:45 14:00-15:20'], tue: ['08:30-10:30 10:45-12:00', '12:50-13:45 14:00-15:20'], wed: ['08:30-10:30 10:45-12:00', '12:50-13:45 14:00-15:20'], thu: ['08:30-10:30 10:45-12:00', '12:50-13:45 14:00-15:20'], fri: ['08:30-10:30 10:45-12:00', ''] } },
    'b7-et-2': { name: 'B7 ET 2', days: { sun: ['08:30-12:30', ''], mon: ['08:30-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], tue: ['08:30-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], wed: ['08:30-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], thu: ['08:30-10:30 10:45-12:00', '12:45-13:45 14:00-15:15'], fri: ['08:30-10:30 10:45-12:00', ''] } },
    'b7-wt': { name: 'B7 WT', days: { sun: ['12:20-13:30 13:40-14:30 14:45-15:30', ''], mon: ['12:20-14:10 14:25-15:45', '16:15-17:15 17:30-18:45'], tue: ['12:20-14:10 14:25-15:45', '16:15-17:15 17:30-18:45'], wed: ['12:20-14:10 14:25-15:45', '16:15-17:15 17:30-18:45'], thu: ['12:20-14:10 14:25-15:45', '16:15-17:15 17:30-18:45'], fri: ['11:00-12:45 13:00-14:15', ''] } },
    'b8-et-1': { name: 'B8 ET 1', days: { sun: ['08:30-12:00', '12:30-14:00 14:15-15:00'], mon: ['08:30-12:30', '13:05-17:00'], tue: ['08:30-12:30', '13:05-17:00'], wed: ['08:30-12:30', '13:05-17:00'], thu: ['08:30-12:30', '13:05-17:00'], fri: ['08:30-12:00', ''] } },
    'b8-et-2': { name: 'B8 ET 2', days: { sun: ['08:30-12:00', '12:30-14:00 14:15-15:00'], mon: ['08:30-12:30', '13:10-17:05'], tue: ['08:30-12:30', '13:10-17:05'], wed: ['08:30-12:30', '13:10-17:05'], thu: ['08:30-12:30', '13:10-17:05'], fri: ['08:30-12:00', ''] } },
    'b8-wt': { name: 'B8 WT', days: { sun: ['12:30-15:00', '15:30-17:00'], mon: ['11:30-15:50', '16:15-18:45'], tue: ['11:30-15:50', '16:15-18:45'], wed: ['11:30-15:50', '16:15-18:45'], thu: ['11:30-15:50', '16:15-18:45'], fri: ['12:15-15:00', ''] } }
  };

  function known(key) { return Object.prototype.hasOwnProperty.call(CLASSES, String(key)); }
  // The class times of one column, as the page's draft: { mon: [{ start, end }, ...] }. Days with none are left out.
  function timesOf(key, part) {
    var out = {};
    if (!known(key)) return out;
    DAYS.forEach(function (day) {
      var v = CLASSES[key].days[day];
      if (!v) return;
      var text = part === 'first' ? v[0] : part === 'second' ? v[1] : v.join(' ');
      var list = text.split(' ').filter(Boolean).map(function (w) { return { start: w.slice(0, 5), end: w.slice(6) }; });
      if (list.length) out[day] = list;
    });
    return out;
  }
  // The parts of a column a class can save: not empty, and no more times a day than that class can have.
  function partsOf(key, perDay) {
    return PARTS.filter(function (p) {
      var times = timesOf(key, p.id), days = Object.keys(times);
      return days.length > 0 && days.every(function (d) { return times[d].length <= perDay; });
    });
  }
  // The column and part that fit a class's name ("B4 ET 1 · Morning"), or null when the name does not say.
  function suggest(name) {
    var m = /\bB([1-8])\s*(ET|WT)\b\s*([12])?/i.exec(String(name || ''));
    if (!m) return null;
    var base = 'b' + m[1] + '-' + m[2].toLowerCase(), key = [base + '-' + (m[3] || '1'), base].filter(known)[0];
    // Two columns (ET 1 and ET 2) and the name does not say which: the teacher picks.
    if (!key || (key !== base && !m[3])) return null;
    return { key: key, part: /afternoon/i.test(name) ? 'second' : /morning/i.test(name) ? 'first' : 'all' };
  }

  var api = { YEAR: YEAR, PARTS: PARTS, CLASSES: CLASSES, known: known, timesOf: timesOf, partsOf: partsOf, suggest: suggest };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.B3MasterSchedule = api;
})(typeof window !== 'undefined' ? window : globalThis);
