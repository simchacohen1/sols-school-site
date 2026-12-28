#!/usr/bin/env node
// Per-session temporary fictional test class on STAGING ONLY.
//
//   node scripts/staging-test-class.mjs create [--name <slug>] [--student <id>]... [--teacher <uid>]... [--closed]
//
// Every tool and game starts CLOSED for a class (arcade-open-policy.js). So existing browser tests keep working, `create`
// opens everything by default for the temp class (itemAccess/defaultOn). Pass --closed to test the real closed-by-default start.
//   node scripts/staging-test-class.mjs delete <classId>
//   node scripts/staging-test-class.mjs source <classId> <listKey>   (Shorashim: what the teacher chose for the class, saved the way his page saves it)
//
// `create` prints the class id (TEST-<SLUG>, from --name or the current git branch).
// `delete` removes the class and everything `create` wrote for it. It only deletes
// classes carrying the tempTestClass marker, so TEST-ALEF, TEST-BEIS, et, wt and
// every other fixture are refused. Auth: `gcloud auth application-default
// print-access-token` (or ACCESS_TOKEN). No credentials are stored or printed.
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
const policy = createRequire(import.meta.url)('../arcade-open-policy.js');
const Src = createRequire(import.meta.url)('../shorashim/revamp/source.js');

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
const arcadePath = (id) => `multiplayerCenter/workspaces/${WS}/classes/${id}`;

function parse(argv) {
  const o = { name: '', students: [], teachers: [], rest: [], closed: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--name') o.name = argv[++i] || '';
    else if (argv[i] === '--closed') o.closed = true;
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
  // The arcade rules only let a class's teachers write itemAccess, and they check the class record as it is BEFORE the write: so the class
  // is created first, then (when not --closed) itemAccess is written in a second step, by a signed-in owner who is listed on the class.
  if (process.env.FTT_STAGING_ID_TOKEN) {
    let tokenUid = '';
    try { tokenUid = JSON.parse(Buffer.from(process.env.FTT_STAGING_ID_TOKEN.split('.')[1], 'base64url').toString()).user_id || ''; } catch (_) { /* not a JWT */ }
    if (tokenUid) { teacherIds[tokenUid] = true; updates[classPath(id)].teacherIds = teacherIds; }
  }
  await multi(updates);
  // A new temp class must start with no arcade record: stale itemAccess left by an earlier class of the same name would open closed games.
  for (const k of ['itemAccess', 'gamesLocked']) {
    try { await multi({ [`${arcadePath(id)}/${k}`]: null }); } catch (e) { console.error('note: could not clear stale ' + k + ' (' + String(e.message).slice(0, 40).replace(/\s+/g, ' ') + ')'); }
  }
  if (!o.closed) {
    const open = {};
    for (const item of policy.ITEMS) if (!item.exempt) open[item.id] = true;
    await multi({ [`${arcadePath(id)}/itemAccess/defaultOn`]: open });
  }
  console.log(id);
}

// Only a temporary class: the same guard as delete. One write to the class's settings and its switch log, nothing on any boy.
const shorashimPath = (id) => `shorashimPath/${WS}/${id}`;
async function source(o) {
  const [id, key] = o.rest; guard(id);
  if (!/^(vocab1|booklet|perek18|perek19|c-[a-z0-9]{3,38})$/.test(key || '')) fail('bad list key ' + key);
  const cls = await read(classPath(id)); if (!cls || cls.tempTestClass !== true) fail('refusing: ' + id + ' was not created by this helper');
  const set = (await read(shorashimPath(id) + '/settings')) || {}, from = set.listKey || Src.PATH, at = Math.max(Date.now(), (Number(set.updatedAt) || 0) + 1);
  const n = Src.perekOf(key), e = Src.entry(from, key, at, set.updatedAt), p = shorashimPath(id);
  await multi({ [`${p}/settings/listKey`]: key, [`${p}/settings/listName`]: n ? 'Perek ' + n : key, [`${p}/settings/updatedAt`]: at, [`${p}/lists/${Src.LOG_ID}/name`]: 'Source log', [`${p}/lists/${Src.LOG_ID}/updatedAt`]: at, [`${p}/lists/${Src.LOG_ID}/words/${e.id}`]: e.word });
  console.log(id);
}
// The class's Shorashim settings and lists go with the class, so the next class of the same name starts on the regular path.
async function clearShorashim(id) {
  try { const lists = (await read(shorashimPath(id) + '/lists', '&shallow=true')) || {}, up = { [shorashimPath(id) + '/settings']: null }; Object.keys(lists).forEach((k) => { up[`${shorashimPath(id)}/lists/${k}`] = null; }); await multi(up); }
  catch (e) { console.error('note: Shorashim settings not cleared (' + String(e.message).slice(0, 40).replace(/\s+/g, ' ') + ')'); }
}

async function del(o) {
  const id = o.rest[0];
  guard(id);
  const cls = await read(classPath(id));
  if (!cls) { console.log(id + ' not found (nothing to delete)'); return; }
  if (cls.tempTestClass !== true) fail('refusing: ' + id + ' was not created by this helper (no tempTestClass marker)');
  await clearShorashim(id);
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
  // The Arcade record: itemAccess, gamesLocked, rooms of this temp class. The rules give write access to each child, not to the class
  // node itself, so a signed-in owner must clear the children one by one (an admin token may clear the node in one go).
  // The Arcade node is not readable under the live rules (a signed-in owner gets 401), so when listing is refused the two children
  // the owner may clear are named directly. An admin token can list and clear the whole node.
  let arcadeKids = null;
  try { arcadeKids = (await read(arcadePath(id), '&shallow=true')) || {}; } catch (_) { /* not readable: use the fixed list */ }
  if (arcadeKids === null) { updates[`${arcadePath(id)}/itemAccess`] = null; updates[`${arcadePath(id)}/gamesLocked`] = null; }
  else {
    for (const k of Object.keys(arcadeKids)) updates[`${arcadePath(id)}/${k}`] = null;
    if (!Object.keys(arcadeKids).length) updates[arcadePath(id)] = null;
  }
  // Arcade children first, each on its own and best effort: if the rules refuse one (for example gamesLocked, which also needs the
  // class's multiplayer-center grant) a combined write would refuse them all and leave itemAccess behind, and the next temp class with
  // the same name would start with those stale open items (a game that should be closed would open).
  const rest = {};
  for (const [k, v] of Object.entries(updates)) {
    if (!k.startsWith(arcadePath(id))) { rest[k] = v; continue; }
    try { await multi({ [k]: v }); } catch (e) { console.error('note: ' + k.split('/').slice(-1)[0] + ' not cleared (' + String(e.message).slice(0, 40).replace(/\s+/g, ' ') + ')'); }
  }
  await multi(rest);
  console.log('deleted ' + id);
}

const [cmd, ...args] = process.argv.slice(2);
const o = parse(args);
if (!['create', 'delete', 'source'].includes(cmd)) fail('usage: create [--name slug] [--student id]... [--teacher uid]... | delete <classId> | source <classId> <listKey>');
TOKEN = token();
await (cmd === 'create' ? create(o) : cmd === 'source' ? source(o) : del(o));
