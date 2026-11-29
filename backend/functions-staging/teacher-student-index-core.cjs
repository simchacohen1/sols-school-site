'use strict';
// Teacher-to-student link used by the hardened Realtime Database rules.
//
//   b3Games/workspaces/<ws>/teacherStudentIndex/<teacherUid>/<studentId> = true
//
// The hardened rules let a teacher read a student's records only when the teacher is active and this
// one key is true. It is derived data, never edited by hand: it equals
//   "every student who is an active member of any class the teacher is assigned to".
// A student in several classes gets a key under every teacher of those classes, and loses it under a
// teacher only when no class they share with that teacher still lists them. The index lives in its own
// node (not inside teachers/<uid>) because the claim function and Owner Admin replace the whole teacher
// record, which would wipe a nested index.
//
// Every function takes a store: { get(path) -> value|null, update(updates) -> Promise }.
const WORKSPACE = 'b3-2026';
const INDEX = 'teacherStudentIndex';
const validKey = id => typeof id === 'string' && id.length > 0 && id.length <= 200 && !/[.$#\[\]\/]/.test(id);
const rootOf = ws => 'b3Games/workspaces/' + (ws || WORKSPACE);
const grantedClassIds = teacher => Object.entries((teacher && teacher.classIds) || {})
  .filter(([id, v]) => id !== '*' && v === true && validKey(id)).map(([id]) => id);
const isActiveMember = m => !!m && typeof m === 'object' && m.active !== false;
const isActiveTeacher = t => !!t && t.active === true;

// Students a teacher should be linked to, computed from their classes' member lists.
async function desiredStudentIds(store, teacher, ws) {
  const ids = new Set();
  if (!isActiveTeacher(teacher)) return ids;
  for (const classId of grantedClassIds(teacher)) {
    const members = (await store.get(rootOf(ws) + '/classes/' + classId + '/members')) || {};
    for (const [studentId, m] of Object.entries(members)) if (validKey(studentId) && isActiveMember(m)) ids.add(studentId);
  }
  return ids;
}

const diffUpdates = (base, current, desired) => {
  const updates = {};
  for (const id of desired) if (!current || current[id] !== true) updates[base + '/' + id] = true;
  for (const id of Object.keys(current || {})) if (!desired.has(id)) updates[base + '/' + id] = null;
  return updates;
};

// A teacher record or their class list changed: rebuild that teacher's whole row.
async function reconcileTeacher(store, uid, ws) {
  if (!validKey(uid)) return { changed: 0 };
  const root = rootOf(ws), base = root + '/' + INDEX + '/' + uid;
  const [teacher, current] = await Promise.all([store.get(root + '/teachers/' + uid), store.get(base)]);
  const updates = diffUpdates(base, current, await desiredStudentIds(store, teacher, ws));
  const changed = Object.keys(updates).length;
  if (changed) await store.update(updates);
  return { changed };
}

// One class membership changed: recheck that student under every teacher who has that class.
async function reconcileStudent(store, classId, studentId, ws) {
  if (!validKey(classId) || !validKey(studentId)) return { changed: 0 };
  const root = rootOf(ws);
  const teachers = (await store.get(root + '/teachers')) || {};
  const updates = {};
  for (const [uid, teacher] of Object.entries(teachers)) {
    if (!validKey(uid)) continue;
    const classIds = grantedClassIds(teacher);
    const had = (await store.get(root + '/' + INDEX + '/' + uid + '/' + studentId)) === true;
    if (!classIds.includes(classId) && !had) continue; // unrelated teacher, nothing to do
    let should = false;
    if (isActiveTeacher(teacher)) {
      for (const k of classIds) {
        const m = await store.get(root + '/classes/' + k + '/members/' + studentId);
        if (isActiveMember(m)) { should = true; break; }
      }
    }
    if (should && !had) updates[root + '/' + INDEX + '/' + uid + '/' + studentId] = true;
    if (!should && had) updates[root + '/' + INDEX + '/' + uid + '/' + studentId] = null;
  }
  const changed = Object.keys(updates).length;
  if (changed) await store.update(updates);
  return { changed };
}

// Whole-workspace plan, for the one-time backfill and for verification. Returns the writes it would make.
async function planFullIndex(store, ws) {
  const root = rootOf(ws);
  const teachers = (await store.get(root + '/teachers')) || {};
  const current = (await store.get(root + '/' + INDEX)) || {};
  const classIdsNeeded = new Set();
  for (const t of Object.values(teachers)) if (isActiveTeacher(t)) grantedClassIds(t).forEach(c => classIdsNeeded.add(c));
  const membersByClass = {};
  for (const classId of classIdsNeeded) membersByClass[classId] = (await store.get(root + '/classes/' + classId + '/members')) || {};
  const updates = {};
  const summary = { teachers: 0, activeTeachers: 0, teachersWithStudents: 0, linksToAdd: 0, linksToRemove: 0, studentsLinked: new Set(), multiClassStudents: 0 };
  const classCount = {};
  for (const [uid, teacher] of Object.entries(teachers)) {
    if (!validKey(uid)) continue;
    summary.teachers++;
    const desired = new Set();
    if (isActiveTeacher(teacher)) {
      summary.activeTeachers++;
      for (const classId of grantedClassIds(teacher))
        for (const [sid, m] of Object.entries(membersByClass[classId] || {})) if (validKey(sid) && isActiveMember(m)) desired.add(sid);
    }
    if (desired.size) summary.teachersWithStudents++;
    desired.forEach(sid => summary.studentsLinked.add(sid));
    const base = root + '/' + INDEX + '/' + uid;
    const u = diffUpdates(base, current[uid], desired);
    for (const v of Object.values(u)) v === true ? summary.linksToAdd++ : summary.linksToRemove++;
    Object.assign(updates, u);
  }
  for (const uid of Object.keys(current)) if (!(uid in teachers) && validKey(uid))
    for (const sid of Object.keys(current[uid] || {})) { updates[root + '/' + INDEX + '/' + uid + '/' + sid] = null; summary.linksToRemove++; }
  for (const classId of classIdsNeeded) for (const [sid, m] of Object.entries(membersByClass[classId] || {})) if (isActiveMember(m)) classCount[sid] = (classCount[sid] || 0) + 1;
  summary.multiClassStudents = Object.values(classCount).filter(n => n > 1).length;
  summary.studentsLinked = summary.studentsLinked.size;
  return { updates, summary };
}

module.exports = { WORKSPACE, INDEX, validKey, grantedClassIds, desiredStudentIds, reconcileTeacher, reconcileStudent, planFullIndex };
