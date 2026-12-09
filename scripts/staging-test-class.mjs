#!/usr/bin/env node
// Per-session temporary fictional test class on STAGING ONLY.
//
//   node scripts/staging-test-class.mjs create [--name <slug>] [--student <id>]... [--teacher <uid>]...
//   node scripts/staging-test-class.mjs delete <classId>
//
// `create` prints the class id (TEST-<SLUG>, from --name or the current git branch).
// `delete` removes the class and everything `create` wrote for it. It only deletes
// classes carrying the tempTestClass marker, so TEST-ALEF, TEST-BEIS, et, wt and
// every other fixture are refused. Auth: `gcloud auth application-default
// print-access-token` (or ACCESS_TOKEN). No credentials are stored or printed.
import { execSync } from 'node:child_process';

const PROJECT = 'fun-torah-tools-staging';
const DB = `https://${PROJECT}-default-rtdb.firebaseio.com`;
const WS = 'b3-2026';
const BASE = 'b3Games';
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const PROTECTED = new Set(['TEST-ALEF', 'TEST-BEIS', 'ET', 'WT']);

if (DB !== 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com' || /b3-games/.test(DB)) throw new Error('staging only');

const fail = (m) => { console.error('ERROR: ' + m); process.exit(1); };
// In GitHub Actions there is no gcloud: FTT_STAGING_ID_TOKEN is the fictional staging owner's Firebase ID token.
const AUTHQ = process.env.FTT_STAGING_ID_TOKEN ? 'auth' : 'access_token';
const token = () => process.env.FTT_STAGING_ID_TOKEN || process.env.ACCESS_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
let TOKEN;
const url = (p, q = '') => `${DB}/${p.split('/').filter(Boolean).map(encodeURIComponent).join('/')}.json?${AUTHQ}=${encodeURIComponent(TOKEN)}${q}`;
const read = async (p, q) => { const r = await fetch(url(p, q)); if (!r.ok) throw new Error(`GET ${p} ${r.status}`); return r.json(); };
const multi = async (updates) => {
  const r = await fetch(`${DB}/.json?${AUTHQ}=${encodeURIComponent(TOKEN)}`, { method: 'PATCH', body: JSON.stringify(updates) });
  if (!r.ok) throw new Error(`PATCH ${r.status} ${await r.text()}`);
};

const slugify = (s) => s.replace(/^claude\//i, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toUpperCase().slice(0, 60).replace(/-+$/, '');
const classIdFor = (name) => {
  if (!name) { try { name = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf8' }).trim(); } catch { fail('give --name'); } }
  const slug = slugify(name);
  if (!slug) fail('could not derive a name; give --name');
  const id = `TEST-${slug}`;
  if (!ID_RE.test(id)) fail('bad class id ' + id);
  return id;
};
const guard = (id) => {
  if (!ID_RE.test(id || '')) fail('class id must match /^[A-Za-z0-9_-]{1,100}$/');
  if (!id.startsWith('TEST-')) fail('refusing: class id must start with TEST-');
  if (PROTECTED.has(id.toUpperCase())) fail('refusing: ' + id + ' is a shared fixture class');
};
const classPath = (id) => `${BASE}/workspaces/${WS}/classes/${id}`;

function parse(argv) {
  const o = { name: '', students: [], teachers: [], rest: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--name') o.name = argv[++i] || '';
    else if (argv[i] === '--student') o.students.push(argv[++i] || '');
    else if (argv[i] === '--teacher') o.teachers.push(argv[++i] || '');
    else o.rest.push(argv[i]);
  }
  return o;
}

async function create(o) {
  const id = classIdFor(o.name);
  guard(id);
  if (await read(classPath(id), '&shallow=true')) fail(id + ' already exists; delete it first');
  const alef = await read(`${classPath('TEST-ALEF')}`);
  const updates = {};
  const members = {}, teacherIds = {};
  for (const s of o.students) {
    if (!ID_RE.test(s)) fail('bad student id ' + s);
    const prof = await read(`${BASE}/students/${s}/profile`);
    if (!prof) fail('student not found on staging: ' + s);
    members[s] = { active: true, name: prof.name || s, studentId: s };
    updates[`${BASE}/students/${s}/memberships/${WS}_${id}`] = { active: true, classId: id, workspaceId: WS };
    updates[`${BASE}/workspaces/${WS}/students/${s}/classIds/${id}`] = true;
  }
  for (const t of o.teachers) {
    if (!ID_RE.test(t)) fail('bad teacher uid ' + t);
    if (!(await read(`${BASE}/workspaces/${WS}/teachers/${t}`, '&shallow=true'))) fail('teacher not found on staging: ' + t);
    teacherIds[t] = true;
    updates[`${BASE}/workspaces/${WS}/teachers/${t}/classIds/${id}`] = true;
  }
  updates[classPath(id)] = {
    id,
    name: `Temp Test ${id.slice(5)}`,
    active: true,
    siteEnabled: true,
    access: { mode: 'open' },
    schoolId: (alef && alef.schoolId) || 'test_school',
    // Class Activities is granted to every temporary class (TEST-ALEF does not have it), so its browser tests can open an activity.
    toolGrants: { ...((alef && alef.toolGrants) || {}), 'class-activities': true },
    teacherIds,
    members,
    tempTestClass: true,
    createdAt: Date.now(),
  };
  await multi(updates);
  console.log(id);
}

async function del(o) {
  const id = o.rest[0];
  guard(id);
  const cls = await read(classPath(id));
  if (!cls) { console.log(id + ' not found (nothing to delete)'); return; }
  if (cls.tempTestClass !== true) fail('refusing: ' + id + ' was not created by this helper (no tempTestClass marker)');
  const updates = {};
  const studentIds = new Set(Object.keys(cls.members || {}));
  const teachers = (await read(`${BASE}/workspaces/${WS}/teachers`, '&shallow=true')) || {};
  const tids = new Set([...Object.keys(cls.teacherIds || {})]);
  for (const t of Object.keys(teachers)) {
    if (await read(`${BASE}/workspaces/${WS}/teachers/${t}/classIds/${id}`)) tids.add(t);
  }
  for (const s of studentIds) {
    updates[`${BASE}/students/${s}/memberships/${WS}_${id}`] = null;
    updates[`${BASE}/workspaces/${WS}/students/${s}/classIds/${id}`] = null;
  }
  for (const t of tids) updates[`${BASE}/workspaces/${WS}/teachers/${t}/classIds/${id}`] = null;
  updates[classPath(id)] = null; // class node incl. locks, schedules, classPointerSessions
  await multi(updates);
  console.log('deleted ' + id);
}

const [cmd, ...args] = process.argv.slice(2);
const o = parse(args);
if (cmd !== 'create' && cmd !== 'delete') fail('usage: create [--name slug] [--student id]... [--teacher uid]... | delete <classId>');
TOKEN = token();
await (cmd === 'create' ? create(o) : del(o));
