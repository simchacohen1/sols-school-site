#!/usr/bin/env node
// STAGING ONLY. A temporary fictional class whose id does NOT start with TEST- (named "testing"), for the
// Weekly Quiz roster test: the old hide rule only spared TEST-… ids. Same safety as staging-test-class.mjs.
//   node scripts/staging-roster-test-class.mjs create <wqtmp-id> --teacher <uid> --student <id> --student <id>
//   node scripts/staging-roster-test-class.mjs delete <wqtmp-id>
// The id must start with wqtmp-; delete only removes classes carrying the tempTestClass marker.
import { execSync } from 'node:child_process';
const PROJECT = 'fun-torah-tools-staging', DB = `https://${PROJECT}-default-rtdb.firebaseio.com`, WS = 'b3-2026', BASE = 'b3Games';
const ID_RE = /^wqtmp-[a-z0-9-]{1,60}$/;
const fail = m => { console.error('ERROR: ' + m); process.exit(1); };
const [cmd, id, ...rest] = process.argv.slice(2);
if (!['create', 'delete'].includes(cmd) || !ID_RE.test(id || '')) fail('usage: create|delete wqtmp-<slug> [--teacher uid] [--student id]...');
const TOKEN = process.env.ACCESS_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
const url = (p, q = '') => `${DB}/${p.split('/').map(encodeURIComponent).join('/')}.json?access_token=${encodeURIComponent(TOKEN)}${q}`;
const read = async p => { const r = await fetch(url(p)); if (!r.ok) throw new Error(`GET ${p} ${r.status}`); return r.json(); };
const patch = async u => { const r = await fetch(`${DB}/.json?access_token=${encodeURIComponent(TOKEN)}`, { method: 'PATCH', body: JSON.stringify(u) }); if (!r.ok) throw new Error(`PATCH ${r.status} ${await r.text()}`); };
const cp = `${BASE}/workspaces/${WS}/classes/${id}`;
const students = [], teachers = [];
for (let i = 0; i < rest.length; i += 2) (rest[i] === '--student' ? students : rest[i] === '--teacher' ? teachers : fail('bad flag ' + rest[i])).push(rest[i + 1]);
const u = {};
if (cmd === 'create') {
  if (await read(cp)) fail(id + ' already exists');
  const alef = await read(`${BASE}/workspaces/${WS}/classes/TEST-ALEF`), members = {}, teacherIds = {};
  for (const s of students) { const p = await read(`${BASE}/students/${s}/profile`); if (!p) fail('no student ' + s); members[s] = { active: true, name: p.name || s, studentId: s }; u[`${BASE}/students/${s}/memberships/${WS}_${id}`] = { active: true, classId: id, workspaceId: WS }; u[`${BASE}/workspaces/${WS}/students/${s}/classIds/${id}`] = true; }
  for (const t of teachers) { teacherIds[t] = true; u[`${BASE}/workspaces/${WS}/teachers/${t}/classIds/${id}`] = true; }
  u[cp] = { id, name: 'testing', active: true, siteEnabled: true, access: { mode: 'open' }, schoolId: (alef && alef.schoolId) || 'test_school', toolGrants: (alef && alef.toolGrants) || {}, teacherIds, members, tempTestClass: true, createdAt: Date.now() };
  await patch(u); console.log(id);
} else {
  const c = await read(cp); if (!c) { console.log('nothing to delete'); process.exit(0); }
  if (c.tempTestClass !== true) fail('not a temp test class');
  for (const s of Object.keys(c.members || {})) { u[`${BASE}/students/${s}/memberships/${WS}_${id}`] = null; u[`${BASE}/workspaces/${WS}/students/${s}/classIds/${id}`] = null; }
  for (const t of Object.keys(c.teacherIds || {})) u[`${BASE}/workspaces/${WS}/teachers/${t}/classIds/${id}`] = null;
  u[cp] = null; u[`b3Quiz/classes/${id}`] = null;
  await patch(u); console.log('deleted ' + id);
}
