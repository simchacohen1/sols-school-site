#!/usr/bin/env node
// STAGING ONLY. Lets a fictional staging student act like a member of B3's own classes (the top-level "wt" class that keeps its
// Weekly Quiz data directly under b3Quiz, not under b3Quiz/classes/<id>; only the owner opens that teacher page), so browser tests can exercise the same
// database paths the real ET/WT pages use under the hardened rules.
//
//   node scripts/staging-legacy-class-fixture.mjs add      # test_student_alef2 joins class wt (the owner account runs the top-level Weekly Quiz teacher page)
//   node scripts/staging-legacy-class-fixture.mjs remove   # undoes exactly that, and deletes the test quiz data written under b3Quiz
//
// It only touches the fictional accounts below. Auth: `gcloud auth application-default print-access-token`
// (or ACCESS_TOKEN). Nothing is stored or printed except what it did.
import { execSync } from 'node:child_process';

const PROJECT = 'fun-torah-tools-staging';
const DB = `https://${PROJECT}-default-rtdb.firebaseio.com`;
if (DB !== 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com' || /b3-games/.test(DB)) throw new Error('staging only');

const WS = 'b3-2026', BASE = 'b3Games', CLASS = 'wt';
const STUDENT_ID = 'test_student_alef2';              // Test Student A2 (fictional)
const STUDENT_NAME = 'Test Student A2';
const TEST_QUIZ_PREFIX = 'hrstest';                    // quiz ids and launch titles this fixture's tests write

const token = () => process.env.ACCESS_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
const TOKEN = token();
const url = (p, q = '') => `${DB}/${p.split('/').filter(Boolean).map(encodeURIComponent).join('/')}.json?access_token=${encodeURIComponent(TOKEN)}${q}`;
const read = async (p, q) => { const r = await fetch(url(p, q)); if (!r.ok) throw new Error(`GET ${p} ${r.status}`); return r.json(); };
const patch = async (updates) => {
  const r = await fetch(`${DB}/.json?access_token=${encodeURIComponent(TOKEN)}`, { method: 'PATCH', body: JSON.stringify(updates) });
  if (!r.ok) throw new Error(`PATCH ${r.status} ${await r.text()}`);
};

const membershipPath = `${BASE}/students/${STUDENT_ID}/memberships/${WS}_${CLASS}`;
const wsStudentPath = `${BASE}/workspaces/${WS}/students/${STUDENT_ID}/classIds/${CLASS}`;
const memberPath = `${BASE}/workspaces/${WS}/classes/${CLASS}/members/${STUDENT_ID}`;

async function add() {
  if (!(await read(`${BASE}/students/${STUDENT_ID}/profile`))) throw new Error('fixture student missing on staging');
  await patch({
    [membershipPath]: { active: true, classId: CLASS, workspaceId: WS },
    [wsStudentPath]: true,
    [memberPath]: { active: true, name: STUDENT_NAME, studentId: STUDENT_ID },
  });
  console.log('added: test_student_alef2 -> class wt');
}

async function remove() {
  const updates = {
    [membershipPath]: null, [wsStudentPath]: null, [memberPath]: null,
    [`b3Quiz/settings/studentAssignments/${STUDENT_ID}`]: null,
    [`b3Quiz/settings/studentActiveLaunch/${STUDENT_ID}`]: null,
    [`b3Quiz/practiceAttempts/${STUDENT_ID}`]: null,
  };
  const quizzes = (await read('b3Quiz/quizzes', '&shallow=true')) || {};
  for (const id of Object.keys(quizzes)) if (id.startsWith(TEST_QUIZ_PREFIX)) updates[`b3Quiz/quizzes/${id}`] = null;
  const launches = (await read('b3Quiz/launches', '&shallow=true')) || {};
  const mine = Object.keys(launches).filter(id => id.includes('hrs_test'));
  for (const id of mine) {
    updates[`b3Quiz/launches/${id}`] = null; updates[`b3Quiz/responses/${id}`] = null;
    updates[`b3Quiz/completions/${id}`] = null; updates[`b3Quiz/audit/${id}`] = null;
  }
  const active = await read(`b3Quiz/settings/activeLaunchByClass/${CLASS}`);
  if (typeof active === 'string' && mine.includes(active)) updates[`b3Quiz/settings/activeLaunchByClass/${CLASS}`] = null;
  await patch(updates);
  console.log(`removed the fixture and ${mine.length} test launch(es)`);
}

const cmd = process.argv[2];
if (cmd === 'add') await add();
else if (cmd === 'remove') await remove();
else { console.error('usage: add | remove'); process.exit(1); }
