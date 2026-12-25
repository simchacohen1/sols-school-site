'use strict';
// Proves that main's firebase-rules.json is exactly what is LIVE in the b3-games Realtime Database right now. Read-only: it only
// downloads the live rules (a GET), it never writes or deploys anything.
//
//   node scripts/rules-live-match-check.cjs            downloads the live rules and compares (CI, and by hand)
//   node scripts/rules-live-match-check.cjs --live-file <file>   compares against a saved download instead (offline)
//
// Token: RULES_ACCESS_TOKEN (CI, a read-only identity), otherwise the firebase CLI login on this computer.
// Exit 0 = main's file equals live. 1 = it differs (the differences are listed). 3 = could not download.
//
// Differences are expected only between "a rules PR merged" and "the owner deployed the rules": this check says so out loud, so
// nothing sits merged but undeployed (or deployed but never saved to main) without somebody noticing.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');

const FILE = path.join(__dirname, '..', 'firebase-rules.json');
// Nodes that main's file has on purpose but that are NOT live yet (approved and waiting for a rules deploy). Each must really be
// absent from live: when it goes live, this check fails until the entry is removed, so the list can never go stale.
// teacherAddons went live with the hardened rules on 2026-12-10 (#1133), so nothing is pending now.
// labWork (Teacher Labs saved work, #1319) went live on 2026-12-11 (deployed by the owner), so nothing is pending now.
const PENDING_NOT_LIVE = [
  { path: ['b3Quiz', 'nigriFailedSends'] }, // #1549: merged first; its live rules deploy waits for the owner's separate OK
];

function diff(a, b, p, out) {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') { if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ path: p, kind: 'CHANGED', live: a, main: b }); return out; }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!(k in a)) out.push({ path: p + '/' + k, kind: 'ONLY IN MAIN', main: b[k] });
    else if (!(k in b)) out.push({ path: p + '/' + k, kind: 'ONLY LIVE', live: a[k] });
    else diff(a[k], b[k], p + '/' + k, out);
  }
  return out;
}

// live, main: the "rules" objects. Returns a list of plain-English problems ([] = they match).
function compare(live, main, pending = PENDING_NOT_LIVE) {
  const problems = [];
  const pendingPaths = new Set(pending.map(x => '/' + x.path.join('/')));
  for (const d of diff(live, main, '', [])) {
    if (d.kind === 'ONLY IN MAIN' && pendingPaths.has(d.path)) { pendingPaths.delete(d.path); continue; }
    problems.push(d.kind + '  ' + d.path);
  }
  for (const stale of pendingPaths) problems.push('STALE PENDING ENTRY  ' + stale + '  (it is live now, or gone from main: remove it from PENDING_NOT_LIVE)');
  return problems;
}

const parse = text => JSON.parse(text).rules;

function download() {
  const token = process.env.RULES_ACCESS_TOKEN || require(path.join(os.homedir(), '.config/configstore/firebase-tools.json')).tokens.access_token;
  return new Promise((resolve, reject) => {
    https.get('https://b3-games-default-rtdb.firebaseio.com/.settings/rules.json', { headers: { Authorization: 'Bearer ' + token } }, (r) => {
      let b = ''; r.on('data', (c) => (b += c));
      r.on('end', () => (r.statusCode === 200 ? resolve(b) : reject(new Error('GET live rules failed: HTTP ' + r.statusCode))));
    }).on('error', reject);
  });
}

module.exports = { compare, diff, parse, PENDING_NOT_LIVE, FILE };

if (require.main === module) {
  const i = process.argv.indexOf('--live-file');
  const getLive = i >= 0 ? Promise.resolve(fs.readFileSync(process.argv[i + 1], 'utf8')) : download();
  getLive.then((text) => {
    const problems = compare(parse(text), parse(fs.readFileSync(FILE, 'utf8')));
    if (problems.length) {
      console.error('MISMATCH: main\'s firebase-rules.json is not what is live right now (' + problems.length + ' differences):\n  ' + problems.join('\n  ') +
        '\nEither a rules change was merged but not deployed yet, or live was changed without saving it to main. Fix whichever is wrong; do not ignore this.');
      process.exit(1);
    }
    console.log('OK: main\'s firebase-rules.json equals the live rules' + (PENDING_NOT_LIVE.length ? ' (plus ' + PENDING_NOT_LIVE.map(x => '/' + x.path.join('/')).join(', ') + ', approved and not deployed yet)' : '') + '.');
  }).catch((e) => { console.error('Could not check: ' + e.message); process.exit(3); });
}
