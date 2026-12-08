#!/usr/bin/env node
// Temporary fictional boys on STAGING ONLY, for many-boy tests (for example Live Screens with 12 boys).
//
//   node scripts/staging-test-boys.mjs create <count> [--prefix livescr]   writes the boys and prints their ids
//   node scripts/staging-test-boys.mjs delete [--prefix livescr]           removes everything `create` wrote
//
// Boys are named "<prefix>_boy_01 ..." and carry a tempTestBoy marker; `delete` only removes records with that marker.
// Passcodes are random and are written ONLY to staging-results/<prefix>-boys.local.json (git-ignored). They are never printed.
// Put the boys in a class with: node scripts/staging-test-class.mjs create --student <id> ...
// Auth: `gcloud auth application-default print-access-token` (or ACCESS_TOKEN).
import { execSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PROJECT = 'fun-torah-tools-staging';
const DB = `https://${PROJECT}-default-rtdb.firebaseio.com`;
const WS = 'b3-2026';
const BASE = 'b3Games';
if (/b3-games/.test(DB)) throw new Error('staging only');
const fail = (m) => { console.error('ERROR: ' + m); process.exit(1); };
const token = () => process.env.ACCESS_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
let TOKEN;
const url = (p, q = '') => `${DB}/${p.split('/').filter(Boolean).map(encodeURIComponent).join('/')}.json?access_token=${encodeURIComponent(TOKEN)}${q}`;
const read = async (p) => { const r = await fetch(url(p)); if (!r.ok) throw new Error(`GET ${p} ${r.status}`); return r.json(); };
const patch = async (updates) => {
  const r = await fetch(`${DB}/.json?access_token=${encodeURIComponent(TOKEN)}`, { method: 'PATCH', body: JSON.stringify(updates) });
  if (!r.ok) throw new Error(`PATCH ${r.status} ${await r.text()}`);
};

const args = process.argv.slice(2);
const cmd = args.shift();
let prefix = 'livescr';
const pi = args.indexOf('--prefix');
if (pi >= 0) { prefix = args[pi + 1] || ''; args.splice(pi, 2); }
if (!/^[a-z][a-z0-9]{2,14}$/.test(prefix)) fail('bad --prefix');
const file = path.join('staging-results', `${prefix}-boys.local.json`);
const idOf = (i) => `${prefix}_boy_${String(i).padStart(2, '0')}`;

TOKEN = token();
if (cmd === 'create') {
  const count = Number(args[0]);
  if (!Number.isInteger(count) || count < 1 || count > 30) fail('count must be 1..30');
  const updates = {}, creds = [];
  for (let i = 1; i <= count; i++) {
    const id = idOf(i), name = `Live Test Boy ${String(i).padStart(2, '0')}`;
    if (await read(`${BASE}/students/${id}/profile`)) fail(id + ' already exists; run delete first');
    const passcode = String(randomInt(100000, 1000000));
    updates[`${BASE}/students/${id}/profile`] = { id, name, active: true, classId: 'TEMP', tempTestBoy: true };
    updates[`${BASE}/workspaces/${WS}/students/${id}/schoolId`] = 'test_school';
    updates[`b3Private/passcodes/${id}`] = { passcode, updatedAt: Date.now() };
    creds.push({ id, name, passcode });
  }
  await patch(updates);
  fs.mkdirSync('staging-results', { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ boys: creds }, null, 2));
  console.log(creds.map((c) => c.id).join(' '));
} else if (cmd === 'delete') {
  const updates = {};
  for (let i = 1; i <= 30; i++) {
    const id = idOf(i);
    const profile = await read(`${BASE}/students/${id}/profile`);
    if (!profile) continue;
    if (profile.tempTestBoy !== true) fail('refusing: ' + id + ' was not created by this helper');
    updates[`${BASE}/students/${id}`] = null;
    updates[`${BASE}/workspaces/${WS}/students/${id}`] = null;
    updates[`b3Private/passcodes/${id}`] = null;
  }
  await patch(updates);
  try { fs.unlinkSync(file); } catch { /* none */ }
  console.log('deleted ' + Object.keys(updates).length / 3 + ' boys');
} else fail('usage: create <count> | delete');
