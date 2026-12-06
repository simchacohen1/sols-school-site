#!/usr/bin/env node
// Renames the DISPLAY names of classes et / wt to "B3 ET" / "B3 WT". Ids are never touched.
//   node scripts/rename-et-wt-classes.mjs --project staging|live            (dry run: prints what it would change)
//   node scripts/rename-et-wt-classes.mjs --project staging|live --apply
// Live --apply is refused during New York school hours. Auth: `gcloud auth application-default print-access-token`
// (or ACCESS_TOKEN). Writes only classes/et/name and classes/wt/name; undo = write the old names back (printed).
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
const { plan, inSchoolHours } = createRequire(import.meta.url)('./rename-et-wt-core.cjs');

const argv = process.argv.slice(2);
const project = argv[argv.indexOf('--project') + 1];
const apply = argv.includes('--apply');
const DBS = { staging: 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com', live: 'https://b3-games-default-rtdb.firebaseio.com' };
if (!DBS[project]) { console.error('give --project staging|live'); process.exit(1); }
if (apply && project === 'live' && inSchoolHours(new Date())) { console.error('Refusing: New York school hours. Wait until after school.'); process.exit(1); }
const token = process.env.ACCESS_TOKEN || execSync('gcloud auth application-default print-access-token', { encoding: 'utf8' }).trim();
const base = 'b3Games/workspaces/b3-2026/classes';
const u = (p) => `${DBS[project]}/${p}.json?access_token=${encodeURIComponent(token)}`;
const r = await fetch(u(base) + '&shallow=false');
if (!r.ok) { console.error('read failed ' + r.status); process.exit(1); }
const classes = await r.json();
const result = plan(classes, base);
for (const s of result.skipped) console.log('skip:', s);
for (const e of result.errors) console.error('ERROR:', e);
for (const [p, v] of Object.entries(result.updates)) console.log(apply ? 'set' : 'would set', p, '->', JSON.stringify(v), '(was ' + JSON.stringify(classes[p.split('/')[4]].name) + ')');
if (result.errors.length) process.exit(1);
if (apply && Object.keys(result.updates).length) {
  const w = await fetch(`${DBS[project]}/.json?access_token=${encodeURIComponent(token)}`, { method: 'PATCH', body: JSON.stringify(result.updates) });
  if (!w.ok) { console.error('write failed ' + w.status + ' ' + await w.text()); process.exit(1); }
  console.log('done');
}
