#!/usr/bin/env node
// Temporary fictional class with N fictional boys on STAGING ONLY, for the stability check (e2e-staging/stability-*.spec.ts).
//
//   node scripts/staging-stability-boys.mjs create [--count 12] [--name stability] [--closed] --out <file.json>
//   node scripts/staging-stability-boys.mjs delete <classId> [--count 12]
//
// `create` writes the class TEST-<NAME> (tempTestClass marker, teacher = the fictional TEST-ALEF teacher), the boys
// stab_<name>_01..NN (profile, membership, class member, private passcode) and prints the class id.
// Class Pointer is opened for the class (itemAccess/defaultOn/class-pointer, like a teacher pressing Open in 🔒 "What can the boys
// use?"), so a lesson starts without the teacher being asked "Class Pointer is closed for the boys, open it?"
// (class-pointer-open-check.js); everything else stays closed. Pass --closed to keep Class Pointer closed too.
// The boys' passcodes go ONLY to the --out file (keep it outside the repo, never commit it, never paste it).
// `delete` removes the class (only if it carries the marker) and every boy `create` made (only ids stab_<name>_NN whose profile
// carries stabilityBoy:true). Shared fixtures (TEST-ALEF, TEST-BEIS, ET, WT) are refused.
// Auth: `gcloud auth application-default print-access-token` (or ACCESS_TOKEN).
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';

const PROJECT = 'fun-torah-tools-staging';
const DB = `https://${PROJECT}-default-rtdb.firebaseio.com`;
const WS = 'b3-2026';
const BASE = 'b3Games';
const PROTECTED = new Set(['TEST-ALEF', 'TEST-BEIS', 'ET', 'WT']);
if (DB !== 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com' || /b3-games/.test(DB)) throw new Error('staging only');

const fail = (m) => { console.error('ERROR: ' + m); process.exit(1); };
const token = () => process.env.ACCESS_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
let TOKEN;
const url = (p, q = '') => `${DB}/${p.split('/').filter(Boolean).map(encodeURIComponent).join('/')}.json?access_token=${encodeURIComponent(TOKEN)}${q}`;
const read = async (p, q) => { const r = await fetch(url(p, q)); if (!r.ok) throw new Error(`GET ${p} ${r.status}`); return r.json(); };
const multi = async (updates) => {
  const r = await fetch(`${DB}/.json?access_token=${encodeURIComponent(TOKEN)}`, { method: 'PATCH', body: JSON.stringify(updates) });
  if (!r.ok) throw new Error(`PATCH ${r.status} ${await r.text()}`);
};

function parse(argv) {
  const o = { count: 12, name: 'stability', out: '', closed: false, rest: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--count') o.count = Number(argv[++i]);
    else if (argv[i] === '--name') o.name = String(argv[++i] || '');
    else if (argv[i] === '--out') o.out = String(argv[++i] || '');
    else if (argv[i] === '--closed') o.closed = true;
    else o.rest.push(argv[i]);
  }
  if (!Number.isInteger(o.count) || o.count < 1 || o.count > 40) fail('--count must be 1 to 40');
  if (!/^[a-z0-9]{3,20}$/.test(o.name)) fail('--name must be 3 to 20 lowercase letters or digits');
  return o;
}
const pad = (n) => String(n).padStart(2, '0');
const boyId = (name, n) => `stab_${name}_${pad(n)}`;
const classPath = (id) => `${BASE}/workspaces/${WS}/classes/${id}`;
const arcadePath = (id) => `multiplayerCenter/workspaces/${WS}/classes/${id}`;
const guard = (id) => {
  if (!/^TEST-[A-Z0-9-]{1,60}$/.test(id || '')) fail('class id must look like TEST-<NAME>');
  if (PROTECTED.has(id.toUpperCase())) fail('refusing: ' + id + ' is a shared fixture class');
};

async function create(o) {
  if (!o.out) fail('give --out <file.json> (outside the repo)');
  const id = `TEST-${o.name.toUpperCase()}-STABILITY`.replace('-STABILITY-STABILITY', '-STABILITY');
  guard(id);
  if (await read(classPath(id), '&shallow=true')) fail(id + ' already exists; delete it first');
  const alef = await read(classPath('TEST-ALEF'));
  const teachers = (await read(`${BASE}/workspaces/${WS}/teachers`)) || {};
  const teacherUid = Object.keys(teachers).find((t) => teachers[t]?.classIds?.['TEST-ALEF'] && /^teacher.alef@/.test(String(teachers[t]?.email || '')));
  if (!teacherUid) fail('could not find the fictional TEST-ALEF teacher');
  const used = new Set(Object.values((await read('b3Private/passcodes')) || {}).map((p) => String(p?.passcode || '')));
  const now = Date.now();
  const updates = {};
  const members = {};
  const boys = [];
  for (let n = 1; n <= o.count; n++) {
    const sid = boyId(o.name, n);
    if (await read(`${BASE}/students/${sid}/profile`)) fail(sid + ' already exists; delete first');
    let pin;
    do { pin = String(100000 + (crypto.randomBytes(4).readUInt32BE(0) % 900000)); } while (used.has(pin));
    used.add(pin);
    const name = `Stab Boy ${pad(n)}`;
    members[sid] = { active: true, name, studentId: sid };
    updates[`${BASE}/students/${sid}/profile`] = { id: sid, name, active: true, classId: id, stabilityBoy: true };
    updates[`${BASE}/students/${sid}/memberships/${WS}_${id}`] = { active: true, classId: id, workspaceId: WS };
    updates[`${BASE}/workspaces/${WS}/students/${sid}/classIds/${id}`] = true;
    updates[`b3Private/passcodes/${sid}`] = { passcode: pin, updatedAt: now, chosenPinVersion: 1 };
    boys.push({ id: sid, name, passcode: pin });
  }
  updates[`${BASE}/workspaces/${WS}/teachers/${teacherUid}/classIds/${id}`] = true;
  updates[classPath(id)] = {
    id, name: `Temp Test ${id.slice(5)}`, active: true, siteEnabled: true, access: { mode: 'open' },
    schoolId: (alef && alef.schoolId) || 'test_school', toolGrants: (alef && alef.toolGrants) || {},
    teacherIds: { [teacherUid]: true }, members, tempTestClass: true, createdAt: now,
  };
  // A stale arcade record of an earlier class with the same id must not carry over; then Class Pointer only is opened.
  updates[arcadePath(id)] = o.closed ? null : { itemAccess: { defaultOn: { 'class-pointer': true } } };
  await multi(updates);
  fs.writeFileSync(o.out, JSON.stringify({ classId: id, className: `Temp Test ${id.slice(5)}`, boys }, null, 1));
  console.log(id);
}

async function del(o) {
  const id = o.rest[0];
  guard(id);
  const cls = await read(classPath(id));
  const updates = {};
  if (cls) {
    if (cls.tempTestClass !== true) fail('refusing: ' + id + ' was not created by a helper (no tempTestClass marker)');
    const allTeachers = (await read(`${BASE}/workspaces/${WS}/teachers`)) || {};
    for (const t of new Set([...Object.keys(cls.teacherIds || {}), ...Object.keys(allTeachers).filter((k) => allTeachers[k]?.classIds?.[id])])) updates[`${BASE}/workspaces/${WS}/teachers/${t}/classIds/${id}`] = null;
    for (const s of Object.keys(cls.members || {})) {
      if (!/^stab_[a-z0-9]+_\d\d$/.test(s)) continue;
      const prof = await read(`${BASE}/students/${s}/profile`);
      if (prof && prof.stabilityBoy !== true) continue;
      updates[`${BASE}/students/${s}`] = null;
      updates[`${BASE}/workspaces/${WS}/students/${s}`] = null;
      updates[`b3Private/passcodes/${s}`] = null;
    }
    updates[classPath(id)] = null; // class node incl. locks, schedules, classPointerSessions
    updates[arcadePath(id)] = null; // its "What can the boys use?" record
  }
  if (!Object.keys(updates).length) { console.log(id + ' not found (nothing to delete)'); return; }
  await multi(updates);
  console.log('deleted ' + id);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd !== 'create' && cmd !== 'delete') fail('usage: create [--count N] [--name slug] --out file | delete <classId>');
TOKEN = token();
const o = parse(args);
await (cmd === 'create' ? create(o) : del(o));
