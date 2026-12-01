'use strict';
// Move game points out of Student Rewards and into the Game Center (owner use, run by hand).
//
//   node scripts/game-points-to-game-center.cjs report --project <id> [--out <file.json>]
//       READ ONLY. For each boy: arcade game wins (Student Rewards history "Arcade game — ...") and Tag Power
//       purchases found in his Student Rewards history, and what would change. Nothing is written.
//   node scripts/game-points-to-game-center.cjs apply --project <id> --confirm <project-id> [--batch <name>]
//       Per boy, in ONE atomic multi-path write:
//         - copies every game entry to b3Private/multiplayerGames/gameCenter/migratedFromRewards/<boy>/<entry> (archive),
//         - deletes those entries from studentRewards/pointRequests (and studentRewards/tagPowerPurchases),
//         - moves the points: Game Center balance += (game wins - Tag spending), never below 0,
//           Student Rewards balance -= the same net (a Tag spend is handed back to Student Rewards because it
//           should never have come from there). Student Rewards is never taken below 0; any boy who had already
//           spent the points in the Prize Store is set to 0 and listed as "short".
//       Re-running is safe: moved entries are gone, so nothing is moved twice.
//
// It talks to the database through the logged-in Firebase CLI (`firebase login`). Balance changes use the
// database's atomic increment, so points earned while this runs are never lost. Run it only AFTER the new code
// (games pay the Game Center, not Student Rewards) is live, otherwise new game points keep landing in Student Rewards.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SR = 'studentRewards';
const GC = 'b3Private/multiplayerGames/gameCenter';
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const safe = s => /^[A-Za-z0-9_-]{1,120}$/.test(String(s || ''));

function cli(args) {
  const r = spawnSync('firebase', args, { shell: true, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`firebase ${args.slice(0, 2).join(' ')} failed: ${(r.stderr || r.stdout || '').trim().slice(0, 400)}`);
  return r.stdout;
}
function dbGet(project, p) {
  const out = path.join(os.tmpdir(), 'gc-move-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.json');
  try {
    cli(['database:get', p, '--project', project, '--output', out]);
    const t = fs.readFileSync(out, 'utf8').trim();
    return t ? JSON.parse(t) : null;
  } finally { try { fs.unlinkSync(out); } catch {} }
}
function dbUpdate(project, p, data) {
  const f = path.join(os.tmpdir(), 'gc-move-up-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.json');
  fs.writeFileSync(f, JSON.stringify(data));
  try { cli(['database:update', p, f, '--project', project, '--force']); } finally { try { fs.unlinkSync(f); } catch {} }
}

// Is this Student Rewards history entry a game point entry?
function gameKind(r) {
  if (!r || typeof r !== 'object') return null;
  const source = String(r.source || ''), reason = String(r.reason || ''), by = String(r.reviewedBy || '');
  if (source === 'multiplayer-game' || /^Arcade game\b/.test(reason) || /^Arcade game\b/.test(by)) return 'win';
  if (source === 'tag-power' || /^Tag Power\b/.test(reason) || by === 'Tag Power Shop') return 'tag';
  return null;
}
const counts = r => String(r.status || '') === 'approved' && !r.undoneAt && !r.reversedAt && !r.canceledAt; // still in effect

// Pure: work out every boy's move from the raw database values. Exported for the unit test.
function plan(requests, tagPurchases, students) {
  const boys = {};
  const touch = rid => (boys[rid] ||= { rewardStudentId: rid, name: (students[rid] || {}).name || rid, b3StudentId: '', won: 0, spent: 0, entries: [], ignored: 0, problems: [] });
  const note = (b, r) => { const id = String(r.practiceStudentId || r.studentId || ''); if (id) { if (b.b3StudentId && b.b3StudentId !== id) b.problems.push(`two game ids: ${b.b3StudentId} / ${id}`); else b.b3StudentId = id; } };
  for (const [id, r] of Object.entries(requests || {})) {
    const kind = gameKind(r); if (!kind) continue;
    const rid = String(r.rewardStudentId || '');
    if (!rid) continue;
    const b = touch(rid); note(b, r);
    b.entries.push({ id, kind });
    if (!counts(r)) { b.ignored++; continue; }
    if (kind === 'win') b.won += Math.max(0, num(r.actualAmount ?? r.amount));
    else b.spent += Math.max(0, -num(r.actualAmount ?? r.amount));
  }
  const tagOnly = [];
  for (const [rid, rows] of Object.entries(tagPurchases || {})) for (const [pid, r] of Object.entries(rows || {})) {
    if (r && r.requestId && (requests || {})[r.requestId]) continue; // already counted through its history entry
    const b = touch(rid); b.entries.push({ id: pid, kind: 'tagPurchaseOnly' }); tagOnly.push([rid, pid]);
  }
  const out = [];
  for (const b of Object.values(boys)) {
    const stu = students[b.rewardStudentId];
    if (!stu) b.problems.push('no Student Rewards account found');
    if (stu && stu.b3StudentId) { if (b.b3StudentId && stu.b3StudentId !== b.b3StudentId) b.problems.push(`Student Rewards account links to ${stu.b3StudentId}, entries say ${b.b3StudentId}`); b.b3StudentId ||= stu.b3StudentId; }
    if (!safe(b.b3StudentId)) b.problems.push('cannot tell which game account this is');
    const net = b.won - b.spent;
    b.net = net;
    b.toGameCenter = Math.max(0, net);
    b.rewardsBefore = num(stu && stu.rewardBalance);
    const raw = b.rewardsBefore - net;
    b.rewardsAfter = Math.max(0, raw);
    b.rewardsChange = b.rewardsAfter - b.rewardsBefore;
    b.short = raw < 0 ? -raw : 0; // points he had already spent elsewhere (Prize Store); he is set to 0
    out.push(b);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function readAll(project) {
  const students = dbGet(project, `/${SR}/students`) || {};
  const requests = dbGet(project, `/${SR}/pointRequests`) || {};
  const tagPurchases = dbGet(project, `/${SR}/tagPowerPurchases`) || {};
  return { students, requests, tagPurchases };
}

function printPlan(rows) {
  console.log('\nBoy | game wins | Tag spending | to Game Center | Student Rewards before -> after | short');
  for (const b of rows) console.log(`${b.name} (${b.b3StudentId || '?'}) | +${b.won} | -${b.spent} | ${b.toGameCenter} | ${b.rewardsBefore} -> ${b.rewardsAfter} | ${b.short || ''}${b.problems.length ? ' | PROBLEM: ' + b.problems.join('; ') : ''}`);
  const sum = k => rows.reduce((t, b) => t + b[k], 0);
  console.log(`\n${rows.length} boys. Game wins ${sum('won')}, Tag spending ${sum('spent')}, moved to Game Center ${sum('toGameCenter')}.`);
  const short = rows.filter(b => b.short);
  console.log(short.length ? `Boys who had already spent points (set to 0, short): ${short.map(b => `${b.name} short ${b.short}`).join(', ')}` : 'No boy would go below 0.');
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const opt = {};
  for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1];
  if (!['report', 'apply'].includes(cmd) || !opt.project) { console.error('Usage: report|apply --project <id> [--out file] [--confirm <id>] [--batch name]'); process.exit(2); }
  const data = readAll(opt.project);
  const rows = plan(data.requests, data.tagPurchases, data.students);
  printPlan(rows);
  if (opt.out) fs.writeFileSync(opt.out, JSON.stringify({ at: new Date().toISOString(), project: opt.project, rows }, null, 2));
  if (cmd === 'report') return;
  if (opt.confirm !== opt.project) { console.error('Refusing: pass --confirm ' + opt.project + ' to really move the points.'); process.exit(2); }
  const bad = rows.filter(b => b.problems.length);
  if (bad.length) { console.error('Refusing: fix these first: ' + bad.map(b => b.name + ': ' + b.problems.join('; ')).join(' | ')); process.exit(2); }
  const nowMs = Date.now(), batchId = opt.batch || `batch_${nowMs}`;
  let moved = 0;
  for (const b of rows) {
    const u = {};
    for (const e of b.entries) {
      if (e.kind === 'tagPurchaseOnly') {
        u[`${GC}/migratedFromRewards/${b.rewardStudentId}/tagPurchase_${e.id}`] = data.tagPurchases[b.rewardStudentId][e.id];
        u[`${SR}/tagPowerPurchases/${b.rewardStudentId}/${e.id}`] = null;
      } else {
        u[`${GC}/migratedFromRewards/${b.rewardStudentId}/${e.id}`] = data.requests[e.id];
        u[`${SR}/pointRequests/${e.id}`] = null;
        const tp = Object.entries(data.tagPurchases[b.rewardStudentId] || {}).find(([, r]) => r && r.requestId === e.id);
        if (tp) u[`${SR}/tagPowerPurchases/${b.rewardStudentId}/${tp[0]}`] = null;
      }
    }
    if (b.toGameCenter > 0) {
      u[`${GC}/students/${b.b3StudentId}/balance`] = { '.sv': { increment: b.toGameCenter } };
      u[`${GC}/students/${b.b3StudentId}/updatedAt`] = nowMs;
    }
    if (b.rewardsChange) u[`${SR}/students/${b.rewardStudentId}/rewardBalance`] = { '.sv': { increment: b.rewardsChange } };
    u[`${GC}/migrationBatches/${batchId}/${b.rewardStudentId}`] = { at: nowMs, b3StudentId: b.b3StudentId, won: b.won, spent: b.spent, toGameCenter: b.toGameCenter, rewardsBefore: b.rewardsBefore, rewardsAfter: b.rewardsAfter, short: b.short, entries: b.entries.length };
    dbUpdate(opt.project, '/', u);
    moved += b.toGameCenter;
    console.log(`moved ${b.name}: +${b.toGameCenter} Game Center, ${b.entries.length} entries removed from Student Rewards`);
  }
  console.log(`\nDone. ${rows.length} boys, ${moved} points moved. Batch ${batchId}.`);
}

if (require.main === module) main();
module.exports = { plan, gameKind };
