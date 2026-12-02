"use strict";

// Works out which live Cloud Functions a merge to main changed, so the
// "Deploy live functions from main" workflow can deploy exactly those.
//
//   node scripts/plan-live-functions.cjs <changed-files.txt> [base-index.js]
//
// changed-files.txt: repo-relative paths, one per line (git diff --name-only).
// base-index.js: backend/functions/index.js as it was at the previous deploy,
//                used to tell a new or edited export line from an inline edit.
// Prints JSON: { deploy: [names, in index.js order], manual: [reasons], ... }.
//
// A function is auto-deployable only when index.js exports it as
//   exports.name = require("./module").prop;   or   exports.name = alias.prop;
// (alias = const alias = require("./module")). Anything else (functions written
// inline in index.js, factories, dependency changes) is listed under "manual":
// those need the owner, never a guess.

const fs = require("node:fs");
const path = require("node:path");

const FUNCTIONS_DIR = "backend/functions";
const INDEX = `${FUNCTIONS_DIR}/index.js`;
const SHARED = new Set([`${FUNCTIONS_DIR}/package.json`, `${FUNCTIONS_DIR}/package-lock.json`]);

function parseIndex(rawSource) {
  const source = rawSource.replace(/\r\n/g, "\n");
  const aliases = new Map();
  for (const m of source.matchAll(/^const (\w+)\s*=\s*require\((['"])\.\/([^'"]+)\2\)\s*;?\s*$/gm)) aliases.set(m[1], m[3]);
  const entries = [];
  const entryLines = new Set();
  const lines = source.split("\n");
  lines.forEach((line, i) => {
    let m = line.match(/^exports\.(\w+)\s*=\s*require\((['"])\.\/([^'"]+)\2\)\.(\w+)\s*;\s*$/);
    if (m) entries.push({ name: m[1], module: m[3], prop: m[4] });
    else if ((m = line.match(/^exports\.(\w+)\s*=\s*(\w+)\.(\w+)\s*;\s*$/)) && aliases.has(m[2])) {
      entries.push({ name: m[1], module: aliases.get(m[2]), prop: m[3] });
    } else return;
    entryLines.add(i);
  });
  // Everything that is not a simple export line (inline functions, imports, helpers).
  const rest = lines.filter((_, i) => !entryLines.has(i)).join("\n");
  const exported = [...source.matchAll(/^exports\.(\w+)\s*=/gm)].map(m => m[1]);
  return { entries, rest, exported };
}

function resolveModule(fromFile, spec, root) {
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), spec));
  for (const candidate of [base, `${base}.js`, `${base}.cjs`, `${base}/index.js`]) {
    const abs = path.join(root, candidate);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return candidate;
  }
  return null;
}

// Every local file a module loads, directly or through other local modules.
function closure(moduleSpec, root) {
  const start = resolveModule(INDEX, `./${moduleSpec}`, root);
  const seen = new Set();
  const queue = start ? [start] : [];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!/\.(c|m)?js$/.test(file)) continue;
    const text = fs.readFileSync(path.join(root, file), "utf8");
    for (const m of text.matchAll(/require\(\s*(['"])(\.{1,2}\/[^'"]+)\1\s*\)/g)) {
      const next = resolveModule(file, m[2], root);
      if (next) queue.push(next);
    }
  }
  return seen;
}

function plan({ root, changed, baseIndexSource }) {
  const files = changed.map(f => f.trim().replace(/\\/g, "/")).filter(Boolean);
  const touched = files.filter(f => f.startsWith(`${FUNCTIONS_DIR}/`));
  const head = parseIndex(fs.readFileSync(path.join(root, INDEX), "utf8"));
  const manual = [];
  const deploy = new Set();

  for (const f of touched) if (SHARED.has(f)) manual.push(`${f} changed: dependency changes can affect any function and need the owner.`);

  if (touched.includes(INDEX)) {
    const base = baseIndexSource == null ? null : parseIndex(baseIndexSource);
    if (!base) {
      manual.push(`${INDEX} changed and the previous version was not available to compare.`);
    } else {
      const before = new Map(base.entries.map(e => [e.name, `${e.module}.${e.prop}`]));
      for (const e of head.entries) if (before.get(e.name) !== `${e.module}.${e.prop}`) deploy.add(e.name);
      for (const name of base.exported) if (!head.exported.includes(name)) manual.push(`Export "${name}" was removed from ${INDEX}; deleting a live function needs the owner.`);
      if (base.rest !== head.rest) manual.push(`${INDEX} changed outside simple export lines (inline functions, shared setup or imports); the owner must check which live functions it affects.`);
    }
  }

  const others = touched.filter(f => f !== INDEX && !SHARED.has(f));
  for (const e of head.entries) {
    if (others.length && [...closure(e.module, root)].some(f => others.includes(f))) deploy.add(e.name);
  }
  const deployable = new Set(head.entries.map(e => e.name));
  return {
    deploy: head.entries.map(e => e.name).filter(n => deploy.has(n)),
    manual,
    // Exports this workflow can never deploy by itself (inline or factory).
    inlineFunctions: head.exported.filter(n => !deployable.has(n)),
    entries: head.entries
  };
}

module.exports = { parseIndex, closure, plan };

if (require.main === module) {
  const [changedFile, baseIndexFile] = process.argv.slice(2);
  if (!changedFile) {
    console.error("usage: plan-live-functions.cjs <changed-files.txt> [base-index.js]");
    process.exit(2);
  }
  const result = plan({
    root: process.cwd(),
    changed: fs.readFileSync(changedFile, "utf8").split("\n"),
    baseIndexSource: baseIndexFile && fs.existsSync(baseIndexFile) ? fs.readFileSync(baseIndexFile, "utf8") : null
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}
