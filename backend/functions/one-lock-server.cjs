'use strict';
/*
 * THE ONE LOCK on the server (docs/ONE-LOCK-PLAN.md, step 5). Games (the Arcade and every multiplayer game, invites and joining
 * included), My Island, Yiddish, Teacher Labs and Class Activities ask this file once the switch is on.
 *
 * THE SWITCH: b3Games/workspaces/<w>/oneLockSwitch/on === true. Missing, false or anything else = OFF: every caller then runs exactly
 * its old check, so boys see no change. Only the owner turns it on, on switch day (step 7). It is read on every call, so turning it
 * off again (the way back) works at once. A switch that cannot be read throws: the caller's own error handling then refuses.
 *
 * With the switch on, a boy's answer comes from shared/one-lock.js with:
 *   - every class he is in (his memberships in this workspace), each with its teacher's settings (b3Games/workspaces/<w>/oneLock/<c>)
 *   - each class's class times from the ONE place they are set: the Class times page (B3 ET and WT: their own timetable)
 *   - the owner's emergency lock (b3Games/siteSettings/siteEnabled === false)
 * Class Pointer is always open, also in the emergency lock (the teacher controls it himself). Anything a teacher set nothing for is closed. Anything that could
 * not be read is closed.
 */
const oneLock = require('./one-lock.cjs');
const classDay = require('./class-day.cjs');

const SAFE = /^[A-Za-z0-9_-]{1,100}$/;
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const switchPath = workspaceId => `b3Games/workspaces/${workspaceId}/oneLockSwitch/on`;
const recordPath = (workspaceId, classId) => `b3Games/workspaces/${workspaceId}/oneLock/${classId}`;
const schedulePath = (workspaceId, classId) => `multiplayerCenter/workspaces/${workspaceId}/classes/${classId}/schedule`;
const NOT_READ = Symbol('not read');

// store.get(path) -> value. Is the one lock in charge? Throws when the switch cannot be read.
// For the staging browser tests only: a fictional TEST- class can be switched on alone (oneLockSwitch/testClasses/<TEST-...> === true),
// so a test never turns the one lock on for every class of the staging school. Real class ids never start with TEST-.
async function isOn(store, workspaceId, classId) {
  if (!SAFE.test(String(workspaceId || ''))) return false;
  if ((await store.get(switchPath(workspaceId))) === true) return true;
  const c = String(classId || '');
  return /^TEST-[A-Z0-9-]{1,60}$/.test(c) && (await store.get(`b3Games/workspaces/${workspaceId}/oneLockSwitch/testClasses/${c}`)) === true;
}

// A class's class times, from the Class times page. B3 ET and WT keep their own timetable (class-day.cjs). Unlike the old system the
// times count whether or not "Keep to schedule" was ever chosen: they only say whose time it is.
function classTimes(classId, settings, schedule) {
  if (classDay.isB3(classId)) return classDay.timesOf(classId, { settings: settings || {} });
  return isObject(schedule) && isObject(schedule.days) ? schedule.days : {};
}

const safeGet = (store, path) => Promise.resolve().then(() => store.get(path)).catch(() => NOT_READ);

// The boy's classes in this workspace: every active membership, plus the class he signed in with.
async function classIdsOf(store, workspaceId, studentId, classId) {
  const ids = new Set(SAFE.test(String(classId || '')) ? [classId] : []);
  if (!SAFE.test(String(studentId || ''))) return [...ids];
  const list = await store.get(`b3Games/students/${studentId}/memberships`);
  Object.values(isObject(list) ? list : {}).forEach(m => {
    if (isObject(m) && m.workspaceId === workspaceId && m.active !== false && SAFE.test(String(m.classId || ''))) ids.add(m.classId);
  });
  return [...ids].slice(0, 20);
}

// o for shared/one-lock.js. classIds: the classes to ask (all of the boy's, or one class for a class-wide answer).
async function lens(store, { workspaceId, studentId = '', classIds }) {
  const [settings, groups] = await Promise.all([safeGet(store, 'b3Games/siteSettings'), safeGet(store, `multiplayerCenter/workspaces/${workspaceId}/gameGroups`)]);
  const classes = {};
  await Promise.all(classIds.map(async c => {
    const [record, schedule] = await Promise.all([safeGet(store, recordPath(workspaceId, c)), classDay.isB3(c) ? null : safeGet(store, schedulePath(workspaceId, c))]);
    // undefined = not read: locked. null = the teacher set nothing yet: nothing is open (Class Pointer still is).
    classes[c] = record === NOT_READ || schedule === NOT_READ || settings === NOT_READ
      ? undefined : oneLock.withTimes(isObject(record) ? record : null, classTimes(c, settings, schedule));
  }));
  return {
    emergency: settings === NOT_READ ? undefined : isObject(settings) && settings.siteEnabled === false,
    studentId: String(studentId || ''), classes, off: {}, leading: {},
    schoolGroups: groups === NOT_READ || !isObject(groups) ? {} : groups,
  };
}

// Is this item open for this boy right now? -> { open, reason, classId, by } (shared/one-lock.js evaluate()).
async function forBoy(store, { workspaceId, studentId, classId, item, now = Date.now() }) {
  try {
    const classIds = await classIdsOf(store, workspaceId, studentId, classId);
    if (!classIds.length) return { open: item === 'class-pointer', reason: item === 'class-pointer' ? 'class-pointer' : 'unknown', classId: '', by: '' };
    return oneLock.evaluate(await lens(store, { workspaceId, studentId, classIds }), item, now);
  } catch (error) {
    return { open: false, reason: 'unknown', classId: '', by: '' };
  }
}

// A class-wide answer (no boy): used where a list of classmates is shown. Each boy's own actions are still checked with forBoy().
async function forClass(store, { workspaceId, classId, item, now = Date.now() }) {
  try {
    if (!SAFE.test(String(classId || ''))) return { open: false, reason: 'unknown', classId: '', by: '' };
    return oneLock.evaluate(await lens(store, { workspaceId, classIds: [classId] }), item, now);
  } catch (error) {
    return { open: false, reason: 'unknown', classId: '', by: '' };
  }
}

// The whole picture for one boy, for a caller that asks about several items at once (Teacher Labs). Never throws: a failure gives a
// picture where everything is locked.
async function boyLens(store, { workspaceId, studentId, classId }) {
  try {
    return await lens(store, { workspaceId, studentId, classIds: await classIdsOf(store, workspaceId, studentId, classId) });
  } catch (error) {
    return { emergency: undefined, classes: {} };
  }
}

// The class-wide picture (a teacher's view: no boy, only this class). Never throws: a failure gives a picture where everything is locked.
async function lensForClass(store, { workspaceId, classId }) {
  try {
    if (!SAFE.test(String(classId || ''))) return { emergency: undefined, classes: {} };
    return await lens(store, { workspaceId, classIds: [classId] });
  } catch (error) {
    return { emergency: undefined, classes: {} };
  }
}

// One plain line for a boy who is refused.
function refusal(verdict, name) {
  if (verdict && verdict.reason === 'emergency') return 'Everything is closed right now.';
  return `${name || 'This'} is closed right now. Ask your teacher.`;
}

module.exports = { isOn, forBoy, forClass, boyLens, lensForClass, evaluate: oneLock.evaluate, classTimes, refusal, switchPath };
