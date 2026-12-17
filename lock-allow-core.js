/*
 * "Allow now": while a class is LOCKED, the teacher lets one tool or game (or a few) through for a while, without touching the
 * normal open/closed list. Pure functions (no page, no network) so tests can run them; used by the teacher panel
 * (multiplayer/center.js), the student gate (game-gate.js) and the Games hub.
 *
 * Data: multiplayerCenter/workspaces/<w>/classes/<c>/itemAccess/allowUntil/<item> = ms (when the allowance ends by itself).
 * An allowance counts ONLY while the class is locked: when the class is open, the normal list decides as before. The owner's
 * emergency lock and a tool switched off for the class (or for the boy) still win. Every allowance ends by the clock, at the
 * latest at the end of the New York day (same timer as "Opened tools stay open").
 */
(function (root) {
  'use strict';
  var ID = /^[a-z0-9-]{1,40}$/;
  function policy() {
    if (root.B3ArcadeOpen) return root.B3ArcadeOpen;
    if (typeof require === 'function') { try { return require('./arcade-open-policy.js'); } catch (e) { /* not in node */ } }
    return null;
  }
  function map(itemAccess) { var m = itemAccess && itemAccess.allowUntil; return m && typeof m === 'object' ? m : {}; }

  // When this item's allowance ends (ms), or 0 when it has none right now.
  function allowedUntil(itemAccess, id, now) {
    now = Number(now) || Date.now();
    var v = Number(map(itemAccess)[String(id || '')]);
    return isFinite(v) && v > now ? v : 0;
  }
  // Every item allowed right now, soonest end first.
  function allowedIds(itemAccess, now) {
    var m = map(itemAccess);
    return Object.keys(m).filter(function (id) { return ID.test(id) && allowedUntil(itemAccess, id, now); })
      .sort(function (a, b) { return Number(m[a]) - Number(m[b]) || (a < b ? -1 : 1); });
  }
  function endOfDay(now) {
    var p = policy();
    return p && p.endOfNewYorkDay ? p.endOfNewYorkDay(now) : now + 86400000;
  }
  function usable(id) {
    var p = policy();
    if (!ID.test(id)) return false;
    if (!p) return true;
    return p.isKnown(id) && !(p.isTeacherOnly && p.isTeacherOnly(id));
  }
  // The flat update (relative to the class record) for "Allow now". minutes 0 (or none) = for the rest of today.
  // closesAt (ms) = when the next class time starts: everything left open closes then.
  function allowWrites(ids, now, minutes, closesAt) {
    now = Number(now) || Date.now();
    var day = closesAt > now ? Math.min(endOfDay(now), closesAt) : endOfDay(now);
    var until = minutes > 0 ? Math.min(now + Math.round(minutes) * 60000, day) : day;
    var w = {};
    (Array.isArray(ids) ? ids : [ids]).map(String).forEach(function (id) { if (usable(id)) w['itemAccess/allowUntil/' + id] = until; });
    return w;
  }
  // "Stop allowing" one or a few items.
  function stopWrites(ids) {
    var w = {};
    (Array.isArray(ids) ? ids : [ids]).map(String).forEach(function (id) { if (ID.test(id)) w['itemAccess/allowUntil/' + id] = null; });
    return w;
  }
  // "Stop allowing all" (and unlocking the class): removes every allowance, also ones that already ran out.
  function stopAllWrites(itemAccess) {
    var w = {};
    Object.keys(map(itemAccess)).forEach(function (id) { if (ID.test(id)) w['itemAccess/allowUntil/' + id] = null; });
    return w;
  }

  // Is a platform class (not B3 ET / WT) locked right now? classRecord = {siteEnabled, access:{mode, modeUntil, openUntil}, schedule}:
  // the one timetable per class (class-day.js) answers. Without that file only a hand lock counts.
  function platformLocked(classRecord, now) {
    now = Number(now) || Date.now();
    var day = root.B3ClassDay || (typeof require === 'function' ? require('./class-day.js') : null);
    if (classRecord && day) return !day.isOpen({ classId: '', access: classRecord.access, siteEnabled: classRecord.siteEnabled, schedule: classRecord.schedule }, now);
    var access = (classRecord && classRecord.access) || {};
    if (Number(access.openUntil) > now) return false;
    return !!classRecord && (classRecord.siteEnabled === false || access.mode === 'locked');
  }

  // The gate's question: does an allowance let THIS page through right now?
  // o = { locked: the class is locked right now, emergency: the owner's emergency lock is on, itemAccess, key, now }
  // key "" = the Games hub: it opens when at least one GAME is allowed.
  function letsThrough(o) {
    o = o || {};
    if (!o.locked || o.emergency) return false;
    var now = Number(o.now) || Date.now();
    if (o.key) return usable(o.key) && allowedUntil(o.itemAccess, o.key, now) > 0;
    var p = policy();
    return allowedIds(o.itemAccess, now).some(function (id) { return p ? p.isGame(id) : true; });
  }

  var api = { allowedUntil: allowedUntil, allowedIds: allowedIds, allowWrites: allowWrites, stopWrites: stopWrites,
    stopAllWrites: stopAllWrites, platformLocked: platformLocked, letsThrough: letsThrough };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.B3LockAllowCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
