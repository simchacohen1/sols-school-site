'use strict';
// One-time (and re-runnable) backfill of b3Games/workspaces/<ws>/teacherStudentIndex, the teacher-to-student link the
// hardened Realtime Database rules test. The deployed triggers keep it current afterwards; this fills in everything that
// already exists, and can be re-run any time to repair drift (it only writes the differences).
//
// DRY RUN BY DEFAULT: it reads and prints counts only (never ids, names or values) and writes nothing.
//   node scripts/backfill-teacher-student-index.cjs --db https://fun-torah-tools-staging-default-rtdb.firebaseio.com/
//   node scripts/backfill-teacher-student-index.cjs --db <url> --apply         (writes; needs the confirmation below on production)
//
// Production (the b3-games database) additionally requires --i-have-owner-approval-for-production together with --apply.
// Do not run that without the owner's explicit approval (HIGH RISK: student data). Uses the Firebase CLI sign-in on this
// computer (run `firebase login` first). Writes use one multi-path PATCH per 400 changes, only under teacherStudentIndex.
const os = require('node:os');
const { planFullIndex, WORKSPACE } = require('../backend/functions/teacher-student-index-core.cjs');

const args = process.argv.slice(2);
const flag = n => args.includes(n);
const opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const PROD_HOST = 'b3-games-default-rtdb';

async function main() {
  const dbArg = opt('--db');
  if (!dbArg) throw new Error('Pass --db <database url>. (No default, so nothing is touched by accident.)');
  const base = dbArg.replace(/\/?$/, '/');
  if (!/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(firebaseio\.com|firebasedatabase\.app)\/$/.test(base)) throw new Error('--db must be a Firebase Realtime Database URL.');
  const ws = opt('--workspace') || WORKSPACE;
  const apply = flag('--apply');
  const isProd = base.includes(PROD_HOST);
  if (apply && isProd && !flag('--i-have-owner-approval-for-production')) {
    throw new Error('Refusing to write to production without --i-have-owner-approval-for-production (and the owner\'s explicit approval).');
  }
  const token = require(os.homedir() + '/.config/configstore/firebase-tools.json').tokens.access_token;
  const headers = { Authorization: 'Bearer ' + token };
  const read = async (path, query = '') => {
    const res = await fetch(base + path + '.json?' + query, { headers });
    if (!res.ok) throw new Error('Read failed (' + res.status + ') under ' + path.split('/').slice(0, 3).join('/'));
    return res.json();
  };
  // planFullIndex reads only teachers, the index, and each class's member list (never whole class records, which hold student work).
  const store = {
    get: read,
    update: async () => { throw new Error('planFullIndex must not write'); },
  };
  const { updates, summary } = await planFullIndex(store, ws);
  const n = Object.keys(updates).length;
  console.log(`${isProd ? 'PRODUCTION' : 'database'} ${apply ? 'APPLY' : 'DRY RUN'}  workspace ${ws}`);
  for (const [k, v] of Object.entries({
    'teachers': summary.teachers, '  active': summary.activeTeachers, '  with at least one student': summary.teachersWithStudents,
    'distinct students linked to a teacher': summary.studentsLinked, '  of which in more than one class of the teachers': summary.multiClassStudents,
    'links to add': summary.linksToAdd, 'links to remove': summary.linksToRemove,
  })) console.log(String(v).padStart(6), k);
  if (!apply) { console.log(n ? `\nDry run: ${n} change(s) pending. Re-run with --apply to write them.` : '\nDry run: the index is already up to date.'); return; }
  const entries = Object.entries(updates);
  for (let i = 0; i < entries.length; i += 400) {
    const chunk = Object.fromEntries(entries.slice(i, i + 400).map(([p, v]) => [p.slice(('b3Games/workspaces/' + ws + '/').length), v]));
    const res = await fetch(base + 'b3Games/workspaces/' + ws + '.json', { method: 'PATCH', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(chunk) });
    if (!res.ok) throw new Error('Write failed (' + res.status + ') at change ' + i);
  }
  const again = await planFullIndex(store, ws);
  console.log(`\nWrote ${n} change(s). Re-check: ${Object.keys(again.updates).length} differences remain.`);
  if (Object.keys(again.updates).length) process.exitCode = 2;
}
main().catch(e => { console.error(e.message); process.exit(1); });
