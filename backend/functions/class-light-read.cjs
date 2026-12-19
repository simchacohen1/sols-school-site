'use strict';
// Reads a class record (b3Games/workspaces/<w>/classes/<c>) WITHOUT its heavy parts.
//
// Why: the database profile of 18 Dec 2026 showed Cloud Functions downloading whole class records on almost every call
// (ET ~316 KB, WT ~142 KB), about 14 GB per school day. Most of a class record is the boys' saved words
// (studentVocabulary), the class resources and the management audit log, which none of these checks need. Every other
// field of a class is small (members is the largest, a few KB).
//
// HEAVY_CLASS_FIELDS are never read here. LIGHT_CLASS_FIELDS are all the other fields a class record has today, so a
// caller that looks at any of them (lock checks: access, siteEnabled, locks; membership: active, members; tools:
// toolGrants) gets exactly what the whole read gave it. Locks still take effect at once: nothing is cached, every call
// reads the current values.
//
// A new small field a check needs must be added to LIGHT_CLASS_FIELDS (tests/class-light-read.test.cjs checks the lock
// modules only use fields listed here). Large new data belongs outside the class record.

const HEAVY_CLASS_FIELDS = Object.freeze(['studentVocabulary', 'resources', 'managementAudit']);

const LIGHT_CLASS_FIELDS = Object.freeze([
  'id', 'name', 'active', 'schoolId', 'classPin', 'siteEnabled',
  'members', 'teacherIds', 'toolGrants', 'access', 'locks',
  'halachaAccess', 'submissionOpen', 'posukPracticeLimit', 'classPointerSessions', 'multiplayerGameCoins',
]);

// get(path) -> the value at path (null when missing). Returns the class row with only the fields asked for, or null
// when the class has none of them (the class does not exist).
async function readLightClass(get, workspaceId, classId, fields = LIGHT_CLASS_FIELDS) {
  const base = `b3Games/workspaces/${workspaceId}/classes/${classId}`;
  const wanted = fields.filter(field => !HEAVY_CLASS_FIELDS.includes(field));
  const values = await Promise.all(wanted.map(field => get(`${base}/${field}`)));
  const row = {};
  let found = false;
  wanted.forEach((field, index) => {
    const value = values[index];
    if (value !== null && value !== undefined) { row[field] = value; found = true; }
  });
  return found ? row : null;
}

// Same, for code that uses the Admin SDK directly (db.ref(path).get()).
const readLightClassFromDb = (db, workspaceId, classId, fields) =>
  readLightClass(async path => (await db.ref(path).get()).val(), workspaceId, classId, fields);

module.exports = { HEAVY_CLASS_FIELDS, LIGHT_CLASS_FIELDS, readLightClass, readLightClassFromDb };
