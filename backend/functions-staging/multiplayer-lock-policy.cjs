'use strict';

// Server-side version of the activity and class lock checks used by game-gate.js. Open or closed right now comes from the one
// timetable per class (class-day.cjs, the same file the pages use).
const day = require('./class-day.cjs');
const arcadeOpen = require('./arcade-open-policy.cjs');
const TOOL = 'multiplayer-center';
// In class only the games close, unless the class closes the whole site (class-day.cjs).
const isGame = tool => arcadeOpen.closesInClass(tool);

// The class's own lock, without the owner's emergency lock (the callers check that one themselves).
// classRow = { access, siteEnabled, schedule } of a class outside B3; schedule = multiplayerCenter/.../classes/<c>/schedule.
function dayStatus({ classId, settings, classRow, game, date = new Date() }) {
  const row = classRow || {};
  return day.status({ classId, game, settings: { classAccess: (settings || {}).classAccess }, access: row.access, siteEnabled: row.siteEnabled, schedule: row.schedule }, date.getTime());
}
function classOpen(args) { return dayStatus(args).open; }
function scheduledOpen(settings, classId, date = new Date(), game) { return classOpen({ classId, settings, date, game }); }

function allowsMultiplayer(args) { return allowsTool({ ...args, tool: TOOL }); }

// The same checks for any one tool (Class Activities uses it with tool 'class-activities').
function allowsTool({ tool = TOOL, actorRole, classId, studentId, settings = {}, classRow = {}, date = new Date() }) {
  if (actorRole === 'teacher') return true; // Caller must verify the active class assignment.
  if (settings.games?.[tool] === false || settings.classGames?.[classId]?.[tool] === false) return false;
  if (classId !== 'et' && classId !== 'wt') {
    if (settings.siteEnabled === false) return false;
    if (Number(classRow.access?.stars?.[tool]) > date.getTime()) return true; // starred: open while the class is locked
    return classOpen({ classId, settings, classRow, date, game: isGame(tool) });
  }
  const overrideList = String(settings.classLockedGameOverride?.[classId] || '').split(',').map(value => value.trim());
  const overrideUntil = Number(settings.classLockedGameOverrideUntil?.[classId]?.[tool]) || 0;
  const classOverride = overrideList.includes(tool) && (!overrideUntil || overrideUntil > date.getTime());
  if (classOverride || settings.studentGameOverrides?.[studentId]?.[tool] === true) return true;
  return settings.siteEnabled !== false && scheduledOpen(settings, classId, date, isGame(tool));
}

module.exports = { allowsMultiplayer, allowsTool, classOpen, scheduledOpen, dayStatus };
