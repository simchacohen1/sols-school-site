'use strict';
// Teacher actions on a class's locks. Every write goes through here (the database rules forbid direct writes), so a
// student can never forge a lock, an override or a schedule. The rules themselves are in student-lock-core.js.
const lockCore = require('./student-lock-core.js');
const classDay = require('./class-day.cjs');

const WS = 'b3-2026';
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const MIN_OVERRIDE_MINUTES = 1, MAX_OVERRIDE_MINUTES = 240, OPENED_THROTTLE_MS = 60 * 1000;

const nameOf = (teacher, identity) => String(teacher?.displayName || teacher?.name || identity?.name || String(identity?.email || '').split('@')[0] || 'Teacher').slice(0, 60);
const classRoot = classId => `b3Games/workspaces/${WS}/classes/${classId}`;

// Who is asking, and are they allowed to touch this class?
async function authorize(store, identity, classId, { ownerEmail } = {}) {
  if (!identity?.uid) fail(401, 'Sign-in required.');
  if (!validId(classId)) fail(400, 'Choose a valid class.');
  const [admin, teacher, cls] = await Promise.all([
    store.get(`b3Games/admins/${identity.uid}`),
    store.get(`b3Games/workspaces/${WS}/teachers/${identity.uid}`),
    store.get(classRoot(classId))
  ]);
  if (!cls || cls.active === false) fail(404, 'This class is unavailable.');
  const isOwner = !!ownerEmail && String(identity.email || '').toLowerCase() === ownerEmail.toLowerCase() && identity.email_verified === true;
  const isAdmin = isOwner || Boolean(admin && admin.active !== false);
  const assigned = teacher?.active !== false && (teacher?.classIds?.[classId] === true || cls?.teacherIds?.[identity.uid] === true);
  if (!isAdmin && !assigned) fail(403, 'You are not assigned to this class.');
  const teacherUids = Object.keys(cls.teacherIds || {}).filter(uid => cls.teacherIds[uid] === true);
  return { isAdmin, assigned, teacher, cls, teacherUids, name: nameOf(teacher, identity) };
}

// The teacher names the panel shows ("Mr. Cohen has this class now").
async function teacherNames(store, uids) {
  const rows = await Promise.all(uids.map(uid => store.get(`b3Games/workspaces/${WS}/teachers/${uid}`)));
  return uids.map((uid, i) => ({ uid, name: nameOf(rows[i], { email: '' }) }));
}

function summary(locks, auth, identity, now, names, classId) {
  locks = lockCore.withDefaults(locks, classId);
  const holder = lockCore.holderOf(locks, auth.teacherUids, now);
  return {
    ok: true, now, classId: null,
    locks: { features: locks?.features || {}, schedules: locks?.schedules || {}, overrides: locks?.overrides || {}, opened: locks?.opened || {}, openSchedules: locks?.openSchedules || {} },
    teachers: names, holder: holder ? { ...holder, name: names.find(n => n.uid === holder.uid)?.name || 'A teacher' } : null,
    me: { uid: identity.uid, isHolder: holder?.uid === identity.uid, isAdmin: auth.isAdmin }
  };
}

const liveOverrides = (overrides, now) => Object.fromEntries(Object.entries(overrides || {}).filter(([, o]) => o && Number(o.until) > now));

async function manageLocks(store, identity, body, options = {}, now = Date.now()) {
  const classId = String(body?.classId || '');
  const auth = await authorize(store, identity, classId, options);
  const root = classRoot(classId) + '/locks';
  const action = String(body?.action || '');
  const locks = (await store.get(root)) || {};

  if (action === 'state') {
    const names = await teacherNames(store, auth.teacherUids);
    return { ...summary(locks, auth, identity, now, names, classId), classId, className: String(auth.cls.name || classId) };
  }

  // Opening the class is what makes a teacher the holder when no schedule covers the moment.
  if (action === 'opened') {
    if (!auth.assigned) return { ok: true, skipped: true };
    const last = Number(locks.opened?.[identity.uid]) || 0;
    if (now - last >= OPENED_THROTTLE_MS) await store.update({ [`${root}/opened/${identity.uid}`]: now });
    return { ok: true };
  }

  // A tool inside its own weekly open window stays open whatever the plain lock says. So when a teacher locks it by hand
  // inside the window, also write a temporary "locked" override that lasts to the end of the window: it beats the window,
  // and the tool opens by itself again at the next window. Unlocking it by hand clears that override again.
  const withOpenWindows = lockCore.withDefaults(locks, classId);
  const handLock = (updates, feature, locked, by) => {
    const key = `${root}/overrides/${feature.id}`;
    if (locked) {
      const win = lockCore.openWindow(withOpenWindows, feature, now);
      if (win) updates[key] = { state: 'locked', until: win.until, by: identity.uid, byName: by, label: 'until the open window ends', at: now };
    } else if (locks.overrides?.[feature.id]?.state === 'locked') updates[key] = null;
  };

  if (action === 'setFeature') {
    const feature = lockCore.FEATURES.find(f => f.id === body.featureId);
    if (!feature || typeof body.locked !== 'boolean') fail(400, 'Invalid lock setting.');
    const updates = { [`${root}/features/${feature.id}`]: body.locked ? { locked: true, by: identity.uid, at: now } : null };
    handLock(updates, feature, body.locked, auth.name);
    await store.update(updates);
    return { ok: true };
  }
  if (action === 'setAll') {
    if (typeof body.locked !== 'boolean') fail(400, 'Invalid lock setting.');
    const updates = {};
    for (const f of lockCore.FEATURES) { updates[`${root}/features/${f.id}`] = body.locked ? { locked: true, by: identity.uid, at: now } : null; handLock(updates, f, body.locked, auth.name); }
    // Opening clears EVERY feature lock stored for the class, also a key this code no longer lists, so nothing can stay stuck.
    if (body.locked === false) for (const key of Object.keys(locks.features || {})) if (!lockCore.FEATURES.some(f => f.id === key)) updates[`${root}/features/${key}`] = null;
    await store.update(updates);
    return { ok: true };
  }

  // One tool's weekly open window for this class (a teacher of the class, or the owner). rules [] turns the window off;
  // reset:true goes back to the built-in one (if the class has one).
  if (action === 'saveOpenSchedule') {
    if (!auth.assigned && !auth.isAdmin) fail(403, 'Only a teacher of this class can change its open times.');
    const feature = lockCore.FEATURES.find(f => f.id === body.featureId);
    if (!feature) fail(400, 'Choose a tool.');
    const path = `${root}/openSchedules/${feature.id}`;
    if (body.reset === true) { await store.update({ [path]: null }); return { ok: true, reset: true }; }
    let rules;
    try { rules = lockCore.normalizeOpenRules(body.rules || []); } catch (error) { fail(400, error.message); }
    const off = Object.keys(rules).length === 0;
    await store.update({ [path]: off ? { off: true, updatedAt: now, by: identity.uid } : { rules, updatedAt: now, by: identity.uid } });
    return { ok: true, rules };
  }

  // Each teacher keeps his own weekly schedule for the class.
  if (action === 'saveSchedule') {
    if (!auth.assigned) fail(403, 'Only a teacher of this class has a schedule.');
    let rules;
    try { rules = lockCore.normalizeRules(body.rules || []); } catch (error) { fail(400, error.message); }
    const empty = Object.keys(rules).length === 0;
    await store.update({ [`${root}/schedules/${identity.uid}`]: empty ? null : { name: auth.name, rules, updatedAt: now } });
    return { ok: true, rules };
  }

  // Temporary manual unlock (or lock): only the teacher who has the class right now (or the owner/admin).
  if (action === 'override' || action === 'clearOverride') {
    const holder = lockCore.holderOf(locks, auth.teacherUids, now);
    if (!auth.isAdmin && holder?.uid !== identity.uid) {
      const names = await teacherNames(store, holder ? [holder.uid] : []);
      fail(403, holder ? `${names[0].name} has this class right now (${holder.why === 'scheduled' ? 'it is on his schedule' : 'he opened it most recently'}). Only he can change it for now.`
        : 'Open this class first so you hold it.');
    }
    const targets = (Array.isArray(body.targets) ? body.targets : []).filter((t, i, a) => lockCore.isTarget(t) && a.indexOf(t) === i);
    if (!targets.length) fail(400, 'Choose what to change.');
    const updates = {};
    // Old, ended overrides are tidied away on every change.
    for (const key of Object.keys(locks.overrides || {})) if (!(Number(locks.overrides[key]?.until) > now)) updates[`${root}/overrides/${key}`] = null;
    if (action === 'clearOverride') {
      for (const t of targets) updates[`${root}/overrides/${t}`] = null;
      await store.update(updates);
      return { ok: true };
    }
    if (!['open', 'locked'].includes(body.state)) fail(400, 'Choose unlock or lock.');
    let until, label;
    if (body.endOfClass === true) {
      const end = lockCore.endOfClass(locks, identity.uid, now);
      until = end.until; label = end.fromSchedule ? 'until the end of class' : `for ${lockCore.DEFAULT_CLASS_MINUTES} min (no schedule set)`;
    } else {
      const minutes = Number(body.minutes);
      if (!Number.isFinite(minutes) || minutes < MIN_OVERRIDE_MINUTES || minutes > MAX_OVERRIDE_MINUTES) fail(400, `Choose between ${MIN_OVERRIDE_MINUTES} and ${MAX_OVERRIDE_MINUTES} minutes.`);
      until = now + Math.round(minutes) * 60000; label = `${Math.round(minutes)} min`;
    }
    // Everything a teacher opened closes again when the next class time starts (class-day.cjs).
    if (body.state === 'open') {
      const [settings, schedule] = await Promise.all([store.get('b3Games/siteSettings'), store.get(`multiplayerCenter/workspaces/${WS}/classes/${classId}/schedule`)]);
      const ends = classDay.cap(until, classDay.timesOf(classId, { settings, schedule }), now);
      if (ends < until) { until = ends; label = 'until the next class starts'; }
    }
    const names = await teacherNames(store, [identity.uid]);
    for (const t of targets) updates[`${root}/overrides/${t}`] = { state: body.state, until, by: identity.uid, byName: names[0].name || auth.name, label, at: now };
    await store.update(updates);
    return { ok: true, until, label };
  }

  fail(400, 'Unknown lock action.');
}

// For other functions (the Arcade, Class Pointer tickets): is this feature locked for a student of this class right now?
async function featureLockedForClass(store, classId, featureId, now = Date.now(), workspaceId = WS) {
  if (!validId(classId) || !validId(workspaceId)) return { locked: false };
  const locks = lockCore.withDefaults((await store.get(`b3Games/workspaces/${workspaceId}/classes/${classId}/locks`)) || {}, classId);
  const feature = lockCore.FEATURES.find(f => f.id === featureId);
  if (!feature) return { locked: false };
  const state = lockCore.featureState(locks, feature, now);
  return { locked: state.locked === true, state, message: state.locked ? 'Locked by your teacher.' : '' };
}

module.exports = { manageLocks, featureLockedForClass, authorize, liveOverrides, MAX_OVERRIDE_MINUTES, OPENED_THROTTLE_MS };
