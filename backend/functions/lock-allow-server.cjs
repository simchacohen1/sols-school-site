'use strict';
// "Allow now" on the server (the browser side is lock-allow-core.js): while a class is LOCKED, the teacher lets one tool or game
// through for a while (multiplayerCenter/.../classes/<c>/itemAccess/allowUntil/<item> = ms). It counts ONLY while the class is
// locked; the owner's emergency lock (siteEnabled false) and the tool switches still win. With the class open, the normal
// open/closed list decides as before. backend/functions-staging/lock-allow-server.cjs is an identical copy (a test checks).
const { classOpen } = require('./multiplayer-lock-policy.cjs');
const arcadeOpen = require('./arcade-open-policy.cjs');

const ITEM = /^[a-z0-9-]{1,40}$/;

// Is the class locked right now (Class Access for B3 ET / WT, the class's own lock for every other class)?
// settings = b3Games/siteSettings, classRow = { access, siteEnabled } of b3Games/workspaces/<w>/classes/<c>, plus the class's
// own `schedule` (its class times).
// item = the one tool or game asked about: in class only the games are locked, unless the class closes the whole site.
function classLocked({ classId, settings = {}, classRow = {}, date = new Date(), item }) {
  return !classOpen({ classId, settings, classRow, date, game: item ? arcadeOpen.closesInClass(String(item)) : undefined });
}
function allowedIds(itemAccess, now) {
  const map = itemAccess && typeof itemAccess.allowUntil === 'object' && itemAccess.allowUntil ? itemAccess.allowUntil : {};
  return Object.keys(map).filter(id => ITEM.test(id) && Number(map[id]) > now && arcadeOpen.isKnown(id) && !arcadeOpen.isTeacherOnly(id));
}
// The full answer for one class: { locked, ids } (ids = what is let through right now; empty unless locked and no emergency lock).
function verdict({ classId, settings = {}, classRow = {}, itemAccess = {}, date = new Date(), item }) {
  if ((settings || {}).siteEnabled === false) return { locked: true, emergency: true, ids: [] };
  const locked = classLocked({ classId, settings, classRow, date, item });
  return { locked, emergency: false, ids: locked ? allowedIds(itemAccess, date.getTime()) : [] };
}
// Is this one item let through the class lock right now?
function allowedThroughLock(args) { return verdict(args).ids.includes(String(args.item || '')); }
// Is at least one GAME let through (the Arcade itself is then reachable, for those games only)?
function anyGameThrough(args) { return verdict(args).ids.some(id => arcadeOpen.isGame(id)); }

module.exports = { classLocked, verdict, allowedThroughLock, anyGameThrough, allowedIds };
