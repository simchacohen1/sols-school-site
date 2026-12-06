#!/usr/bin/env node
// Fictional school for the Principal Dashboard, on STAGING ONLY (never the live project).
//
//   node scripts/staging-seed-principal-dashboard.mjs create   # ~30 fictional teachers, 20 classes, ~5 weeks of usage
//   node scripts/staging-seed-principal-dashboard.mjs delete   # removes everything create wrote and restores the staging principal
//
// Everything it writes is marked: teacher invites seed_pd_*, classes SEEDPD-*, usage log + quiz records of those classes.
// It also attaches the seeded teachers to the fictional staging principal (principal@funtorahtools-staging.test); the original
// records are saved to staging-results/principal-dashboard-seed-backup.json first and `delete` puts them back.
// Auth: `gcloud auth application-default print-access-token` (or ACCESS_TOKEN). No credentials are stored or printed.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PROJECT = 'fun-torah-tools-staging';
const DB = `https://${PROJECT}-default-rtdb.firebaseio.com`;
const WS = 'b3-2026';
const W = `b3Games/workspaces/${WS}`;
const PRINCIPAL_EMAIL = 'principal@funtorahtools-staging.test';
const PRINCIPAL_INVITE = 'principal_funtorahtools_staging_test';
const BACKUP = path.join('staging-results', 'principal-dashboard-seed-backup.json');
if (/b3-games/.test(DB) || !DB.includes('fun-torah-tools-staging')) throw new Error('staging only');

const fail = m => { console.error('ERROR: ' + m); process.exit(1); };
const TOKEN = process.env.ACCESS_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
const u = (p, q = '') => `${DB}/${p}.json?access_token=${encodeURIComponent(TOKEN)}${q}`;
const read = async p => { const r = await fetch(u(p)); if (!r.ok) throw new Error(`GET ${p} ${r.status}`); return r.json(); };
const patch = async updates => {
  const keys = Object.keys(updates);
  for (let i = 0; i < keys.length; i += 800) {
    const chunk = Object.fromEntries(keys.slice(i, i + 800).map(k => [k, updates[k]]));
    const r = await fetch(`${DB}/.json?access_token=${encodeURIComponent(TOKEN)}`, { method: 'PATCH', body: JSON.stringify(chunk) });
    if (!r.ok) throw new Error(`PATCH ${r.status} ${await r.text()}`);
  }
};

let seed = 20261206;
const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));

const CLASS_NAMES = ['B2 ET', 'B2 WT', 'B3 ET', 'B3 WT', 'B4 ET', 'B4 WT', 'B5 ET', 'B5 WT', 'B6 ET', 'B6 WT', 'B7 ET', 'B7 WT', 'B8 ET', 'B8 WT', 'B3 ET2', 'B4 ET2', 'B5 WT2', 'B6 ET2', 'B7 WT2', 'B8 ET2'];
const FIRST = ['Avraham', 'Yitzchok', 'Moshe', 'Menachem', 'Shmuel', 'Dovid', 'Yosef', 'Levi', 'Yehuda', 'Mendel', 'Shneur', 'Zalman', 'Berel', 'Chaim', 'Eliyahu', 'Meir', 'Nachum', 'Pinchas', 'Sholom', 'Tzvi', 'Uri', 'Yaakov', 'Boruch', 'Gavriel'];
const LAST = ['Katz', 'Weiss', 'Gordon', 'Friedman', 'Rosen', 'Klein', 'Hirsch', 'Lerner', 'Shapiro', 'Adler', 'Brenner', 'Cohn', 'Dayan', 'Engel', 'Feder', 'Gold', 'Heller', 'Isaacs', 'Jacobs', 'Kramer', 'Landau', 'Mayer', 'Nadel', 'Orbach', 'Perlman', 'Rubin', 'Stern', 'Teitel', 'Unger', 'Wolf'];
const GAMES = ['game-show', 'multiplayer-center', 'kodesh-construct', 'gematria'];
const tid = n => `seed_pd_t${String(n + 1).padStart(2, '0')}`;
const cid = n => `SEEDPD-${String(n + 1).padStart(2, '0')}`;

async function create() {
  if (fs.existsSync(BACKUP)) fail('already seeded (backup file exists). Run delete first.');
  if ((await read(`${W}/classes/${cid(0)}`)) !== null) fail('seed classes already exist. Run delete first.');
  const invites = (await read(`${W}/teacherInvites`)) || {};
  const pInvite = invites[PRINCIPAL_INVITE];
  if (!pInvite || pInvite.email !== PRINCIPAL_EMAIL) fail('the fictional staging principal invite was not found');
  const teachersRoot = (await read(`${W}/teachers`)) || {};
  const pUid = Object.keys(teachersRoot).find(k => String(teachersRoot[k].email).toLowerCase() === PRINCIPAL_EMAIL);
  if (!pUid) fail('the fictional staging principal has not signed in yet');
  fs.mkdirSync(path.dirname(BACKUP), { recursive: true });
  fs.writeFileSync(BACKUP, JSON.stringify({ pUid, invite: pInvite, teacher: teachersRoot[pUid] }, null, 1));

  const now = Date.now(), DAY = 86400000;
  const at = (daysAgo, hour = 9) => { const d = new Date(now - daysAgo * DAY); d.setHours(hour + int(0, 5), int(0, 59), int(0, 59), 0); return Math.min(d.getTime(), now - 60000); };
  // Profiles: 7 very active, 11 some (3 of them new in the last 10 days), 4 lapsed (stopped 3+ weeks ago), 8 none.
  const profiles = ['very', 'very', 'very', 'very', 'very', 'very', 'very', 'some', 'some', 'some', 'some', 'some', 'some', 'some', 'some', 'new', 'new', 'new', 'lapsed', 'lapsed', 'lapsed', 'lapsed', 'none', 'none', 'none', 'none', 'none', 'none', 'none', 'none'];
  for (let i = profiles.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [profiles[i], profiles[j]] = [profiles[j], profiles[i]]; }

  const upd = {};
  const teachers = [];
  for (let i = 0; i < 30; i++) {
    const name = `Rabbi ${FIRST[i % FIRST.length]} ${LAST[i]}`;
    const classIds = i < 20 ? [cid(i)] : [cid(i - 20)];
    teachers.push({ i, id: tid(i), name, classIds, profile: profiles[i] });
  }
  const classTeachers = {};
  teachers.forEach(t => t.classIds.forEach(c => (classTeachers[c] = classTeachers[c] || []).push(t)));

  const supervised = {}, supervisedIds = {};
  for (const t of teachers) {
    upd[`${W}/teacherInvites/${t.id}`] = { accountType: 'teacher', active: true, email: `${t.id}@funtorahtools-staging.test`, name: t.name, schoolId: 'test_school', classIds: Object.fromEntries(t.classIds.map(c => [c, true])), seedPd: true };
    supervised[t.id] = { name: t.name, classIds: Object.fromEntries(t.classIds.map(c => [c, true])) };
    supervisedIds[t.id] = true;
  }

  // Activity per teacher: list of {daysAgo} actions of each tool.
  const weeksActive = p => p === 'very' ? [0, 1, 2, 3, 4, 5].filter(() => rnd() < 0.95) : p === 'some' ? [0, 1, 2, 3, 4, 5].filter(() => rnd() < 0.5) : p === 'new' ? [0, 1] : p === 'lapsed' ? [3, 4, 5] : [];
  let n = 0;
  const dow = new Date().getDay();
  const wk = w => (w === 0 ? int(0, dow) : dow + (w - 1) * 7 + int(1, 7));
  for (let c = 0; c < 20; c++) {
    const id = cid(c), ts = classTeachers[id] || [];
    const boys = Array.from({ length: int(8, 12) }, (_, k) => `seedpd_s_${String(c + 1).padStart(2, '0')}_${String(k + 1).padStart(2, '0')}`);
    const members = Object.fromEntries(boys.map((b, k) => [b, { active: true, name: `${FIRST[(c * 5 + k) % FIRST.length]} ${LAST[(c * 3 + k * 7) % LAST.length][0]}.`, studentId: b }]));
    upd[`${W}/classes/${id}`] = { active: true, id, name: CLASS_NAMES[c], members, toolGrants: { 'class-pointer': true, 'weekly-quiz': true }, seedPd: true };
    let pop = 0;
    for (const t of ts) {
      const p = t.profile;
      const weeks = weeksActive(p);
      pop = Math.max(pop, p === 'very' ? 0.3 : p === 'some' ? 0.15 : p === 'new' ? 0.15 : p === 'lapsed' ? 0.08 : 0);
      for (const w of weeks) {
        const per = p === 'very' ? int(3, 6) : int(1, 3);
        for (let k = 0; k < per; k++) upd[`b3UsageLog/${WS}/${id}/seed${n++}`] = { tool: 'class-pointer', by: t.id, at: at(wk(w)), s: `s${n}` };
        const acts = p === 'very' ? int(1, 3) : rnd() < 0.5 ? 1 : 0;
        for (let k = 0; k < acts; k++) upd[`b3UsageLog/${WS}/${id}/seed${n++}`] = { tool: 'class-activities', by: t.id, at: at(wk(w)), s: `v${n}` };
        if (rnd() < (p === 'very' ? 0.85 : 0.4)) {
          const when = at(wk(w), 10), qid = `seedq${n++}`;
          const sent = rnd() < (p === 'very' ? 0.7 : 0.4);
          const launch = { classId: id, createdAt: when, startedAt: when, quizSnapshot: { title: 'Weekly Quiz' } };
          if (sent) { launch.nigriMarks = Object.fromEntries(boys.slice(0, int(5, boys.length)).map(b => [b, { mark: int(70, 100), at: when + 3600000 }])); launch.nigriMarksEntry = { at: when + 3600000, name: 'Weekly Quiz' }; }
          upd[`b3Quiz/classes/${id}/launches/${qid}`] = launch;
          boys.filter(() => rnd() < 0.55 + pop * 0.4).forEach(b => { upd[`b3Quiz/classes/${id}/completions/${qid}/${b}`] = { completedAt: when + int(600000, 7200000) }; });
        }
        // Boys joining in: games and Class Activities opens, more when the teacher is active.
        boys.forEach(b => { if (rnd() < pop) upd[`b3UsageLog/${WS}/${id}/seed${n++}`] = { tool: rnd() < 0.7 ? 'game' : 'class-activities', by: b, at: at(wk(w), 11) }; });
      }
    }
  }
  // 'game' events need a game id.
  for (const k of Object.keys(upd)) if (upd[k] && upd[k].tool === 'game') upd[k].game = pick(GAMES);

  // Attach everyone to the fictional staging principal.
  const allClassIds = [...new Set(teachers.flatMap(t => t.classIds))];
  upd[`${W}/teacherInvites/${PRINCIPAL_INVITE}/accountType`] = 'principal';
  upd[`${W}/teacherInvites/${PRINCIPAL_INVITE}/supervisedTeacherIds`] = { ...(pInvite.supervisedTeacherIds || {}), ...supervisedIds };
  upd[`${W}/teacherInvites/${PRINCIPAL_INVITE}/supervisedTeachers`] = { ...(pInvite.supervisedTeachers || {}), ...supervised };
  upd[`${W}/teachers/${pUid}/supervisedTeachers`] = { ...((teachersRoot[pUid] || {}).supervisedTeachers || {}), ...supervised };
  upd[`${W}/teachers/${pUid}/classIds`] = { ...((teachersRoot[pUid] || {}).classIds || {}), ...Object.fromEntries(allClassIds.map(c => [c, true])) };
  await patch(upd);
  const counts = profiles.reduce((a, p) => ({ ...a, [p]: (a[p] || 0) + 1 }), {});
  console.log(`seeded: 30 teachers ${JSON.stringify(counts)}, 20 classes, ${Object.keys(upd).filter(k => k.startsWith('b3UsageLog')).length} usage-log records`);
}

async function remove() {
  if (!fs.existsSync(BACKUP)) fail('no backup file; nothing to restore (was create run from this folder?)');
  const b = JSON.parse(fs.readFileSync(BACKUP, 'utf8'));
  const upd = {};
  for (let i = 0; i < 30; i++) upd[`${W}/teacherInvites/${tid(i)}`] = null;
  for (let c = 0; c < 20; c++) {
    upd[`${W}/classes/${cid(c)}`] = null;
    upd[`b3UsageLog/${WS}/${cid(c)}`] = null;
    upd[`b3Quiz/classes/${cid(c)}`] = null;
  }
  upd[`${W}/teacherInvites/${PRINCIPAL_INVITE}`] = b.invite;
  upd[`${W}/teachers/${b.pUid}`] = b.teacher;
  await patch(upd);
  fs.unlinkSync(BACKUP);
  console.log('removed the seeded school and restored the staging principal');
}

const cmd = process.argv[2];
if (cmd === 'create') await create(); else if (cmd === 'delete') await remove(); else fail('usage: create | delete');
