#!/usr/bin/env node
'use strict';
// Decides which Playwright specs a change needs.
//   node scripts/ci/select-playwright-specs.cjs <base-sha> <head-sha>   -> diff the two commits
//   node scripts/ci/select-playwright-specs.cjs --all                    -> full suite
// Prints (and writes to $GITHUB_OUTPUT): mode=all|some|none and specs="e2e/a.spec.ts e2e/b.spec.cjs".
// A spec "depends on" a changed file when its source mentions the file's path, its file
// name as a quoted/slash-delimited token ('poll.js', '/poll.js'), or the file's top folder
// ('follow-teacher/'). When unsure it over-selects; shared test infrastructure runs everything.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const INFRA = [
  /^playwright\.config\./,
  /^e2e\/helpers\//,
  /^package(-lock)?\.json$/,
  /^\.github\/workflows\/playwright\.yml$/,
  /^scripts\/ci\/select-playwright-specs\.cjs$/,
];
const IGNORED = [/\.md$/i, /^\.github\/(?!workflows\/playwright\.yml)/, /^docs\//, /^tests\//, /^\.claude\//, /^AGENTS\.md$/];

// Names every page folder has: matching on the bare name would select half the suite,
// so these only match through their folder ('weekly-quiz/') or full path.
const GENERIC_NAME = /^(index|student|teacher|progress|practice|app|core|common|style|styles|main)\.(html|js|css)$/;
// Folders too broad to count as "the spec mentions this feature".
const BROAD_FOLDERS = new Set(['backend', 'scripts', 'assets', 'shared', 'images', 'e2e-staging']);

function escapeRe(s) {
  const special = '.*+?^${}()|[]' + String.fromCharCode(92);
  return s.split('').map(c => (special.includes(c) ? String.fromCharCode(92) + c : c)).join('');
}

function listSpecs(root = ROOT) {
  const dir = path.join(root, 'e2e');
  return fs.readdirSync(dir).filter(f => /\.spec\.(ts|cjs|js|mjs)$/.test(f)).sort()
    .map(f => ({ file: `e2e/${f}`, text: fs.readFileSync(path.join(dir, f), 'utf8') }));
}

function select(changed, specs) {
  const files = changed.map(f => f.split(String.fromCharCode(92)).join('/')).filter(Boolean);
  const hit = files.find(f => INFRA.some(re => re.test(f)));
  if (hit) return { mode: 'all', specs: specs.map(s => s.file), reason: `shared test infrastructure changed: ${hit}` };
  const picked = new Map();
  for (const f of files) {
    if (IGNORED.some(re => re.test(f))) continue;
    const direct = specs.find(s => s.file === f);
    if (direct) { picked.set(direct.file, `changed itself`); continue; }
    if (f.startsWith('e2e/')) continue;
    const base = path.posix.basename(f);
    const top = f.includes('/') && !BROAD_FOLDERS.has(f.split('/')[0]) ? f.split('/')[0] : null;
    const generic = GENERIC_NAME.test(base);
    const tokenRe = new RegExp('[\'"`/]' + escapeRe(base) + '[\'"`?#]');
    for (const s of specs) {
      if (picked.has(s.file)) continue;
      if (s.text.includes(f)) picked.set(s.file, `mentions ${f}`);
      else if (!generic && tokenRe.test(s.text)) picked.set(s.file, `mentions ${base} (from ${f})`);
      else if (top && s.text.includes(`${top}/`)) picked.set(s.file, `mentions folder ${top}/ (from ${f})`);
    }
  }
  const list = [...picked.keys()];
  return { mode: list.length ? 'some' : 'none', specs: list, reasons: Object.fromEntries(picked), reason: list.length ? '' : 'no browser spec depends on the changed files' };
}

function main() {
  const args = process.argv.slice(2);
  const specs = listSpecs();
  let result;
  if (args[0] === '--all' || args.length < 2 || /^0+$/.test(args[0])) {
    result = { mode: 'all', specs: specs.map(s => s.file), reason: 'full suite requested' };
  } else {
    try {
      const out = execFileSync('git', ['diff', '--name-only', `${args[0]}...${args[1]}`], { cwd: ROOT, encoding: 'utf8' });
      result = select(out.split('\n'), specs);
    } catch (e) {
      result = { mode: 'all', specs: specs.map(s => s.file), reason: `could not diff (${String(e.message).split('\n')[0]}); running everything` };
    }
  }
  const list = result.mode === 'all' ? '' : result.specs.join(' ');
  console.log(`mode=${result.mode}\nreason=${result.reason}\nspecs=${list}`);
  if (result.reasons) for (const [k, v] of Object.entries(result.reasons)) console.log(`  ${k}: ${v}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `mode=${result.mode}\nspecs=${list}\n`);
}

module.exports = { select, listSpecs };
if (require.main === module) main();
