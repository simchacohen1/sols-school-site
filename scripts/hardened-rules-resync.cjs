#!/usr/bin/env node
'use strict';
// Re-syncs the hardened rules with the LIVE rules after somebody deployed a rules change to live (for example the small rules PR
// deployed on the evening of 2026-12-08). It is a three-way merge of the rule trees:
//   base   = the live rules the hardened file was last built on  (security/live-rules-2026-12-08.json)
//   ours   = firebase-rules.hardened.json
//   theirs = the live rules downloaded NOW (read-only: GET https://b3-games-default-rtdb.firebaseio.com/.settings/rules.json with a CLI token)
// Whatever live changed since the base is carried into the hardened file. Where the hardened file deliberately differs from live
// (for example it closed a public read that live still has) a live change to that same rule is reported as a CONFLICT and the hardened
// side is kept: the owner decides. Nothing is deployed; this only rewrites local files when you pass --write.
//
//   node scripts/hardened-rules-resync.cjs <live-rules-now.json> [--write] [--base <file>] [--hardened <file>]
//   With --write it saves the merged hardened file AND replaces the base snapshot with the live file you passed.
const fs = require('node:fs');
const { parse } = require('./rules-additive-check.cjs');

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const NONE = Symbol('none');

function merge3(base, ours, theirs) {
  const conflicts = [];
  const walk = (b, o, t, p) => {
    if (eq(o, t)) return o;
    if (eq(b, o)) return t;            // only live changed
    if (eq(b, t)) return o;            // only the hardened file changed
    if (isObj(o) && isObj(t) && (isObj(b) || b === NONE)) {
      const out = {};
      const keys = new Set([...Object.keys(o), ...Object.keys(t), ...(isObj(b) ? Object.keys(b) : [])]);
      for (const k of keys) {
        const v = walk(isObj(b) && k in b ? b[k] : NONE, k in o ? o[k] : NONE, k in t ? t[k] : NONE, [...p, k]);
        if (v !== NONE) out[k] = v;
      }
      return out;
    }
    conflicts.push('/' + p.join('/'));
    return o;                           // keep the hardened side
  };
  const rules = walk(base, ours, theirs, []);
  return { rules, conflicts };
}
const rulesOf = text => { const j = parse(text); return j.rules || j; };

module.exports = { merge3, rulesOf };

if (require.main === module) {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
  const livePath = args.find(a => !a.startsWith('--') && a !== opt('--base') && a !== opt('--hardened'));
  if (!livePath) { console.error('Usage: node scripts/hardened-rules-resync.cjs <live-rules-now.json> [--write] [--base file] [--hardened file]'); process.exit(2); }
  const basePath = opt('--base', 'security/live-rules-2026-12-08.json');
  const hardPath = opt('--hardened', 'firebase-rules.hardened.json');
  const base = rulesOf(fs.readFileSync(basePath, 'utf8')), ours = rulesOf(fs.readFileSync(hardPath, 'utf8')), theirs = rulesOf(fs.readFileSync(livePath, 'utf8'));
  const { rules, conflicts } = merge3(base, ours, theirs);
  const changed = [];
  (function diff(a, b, p) {
    if (isObj(a) && isObj(b)) { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], [...p, k]); }
    else if (!eq(a, b)) changed.push('/' + p.join('/'));
  })(ours, rules, []);
  console.log(changed.length ? `Live changed ${changed.length} rule(s) since the snapshot; carried into the hardened file:\n` + changed.map(c => '  ' + c).join('\n') : 'Live has not changed since the snapshot: nothing to carry over.');
  if (conflicts.length) console.log(`\nCONFLICTS (live changed a rule the hardened file already changed on purpose; the hardened side was kept, the owner must look):\n` + conflicts.map(c => '  ' + c).join('\n'));
  if (args.includes('--write')) {
    fs.writeFileSync(hardPath, JSON.stringify({ rules }, null, 2));
    fs.copyFileSync(livePath, basePath);
    console.log(`\nWrote ${hardPath} and updated the snapshot ${basePath}. Re-run the rules tests and the staging write test before anything else.`);
  } else console.log('\n(dry run: nothing written; add --write)');
  process.exit(conflicts.length ? 3 : 0);
}
