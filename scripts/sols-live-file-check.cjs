'use strict';
// After every sols.tools publish: fetch every published file from the LIVE site the way a browser does
// and fail if any comes back missing (404 or another error) or empty (0 bytes while the published file has bytes).
//
// Why: on 2026-12-13 a GitHub Pages deploy served about 170 files (class-confirm-gate.js, most of Class Pointer...)
// as "200 OK" with 0 bytes to browsers, which ask for the compressed copy. Plain downloads still got the full file,
// and the files in sols-school-site were correct. Teacher pages showed "B3ClassGate is not defined". A rebuild fixed it.
//
// Read-only and anonymous: it only downloads public files from the live site. It signs in nowhere and writes nothing.
//
// Usage: node scripts/sols-live-file-check.cjs --site <folder that was published> [--base https://sols.tools]
// Exit code 0 = every file is whole, 1 = some file is empty or missing (listed), 2 = the check itself could not run.

const fs = require('node:fs');
const path = require('node:path');

// GitHub Pages builds sols-school-site with Jekyll, which never publishes these.
const JEKYLL_EXCLUDED = new Set(['node_modules', 'Gemfile', 'Gemfile.lock']);
const JEKYLL_EXCLUDED_VENDOR = new Set(['bundle', 'cache', 'gems', 'ruby']);
// Types GitHub Pages compresses; the empty-file fault was in the compressed copy, so these are downloaded whole.
const COMPRESSIBLE = new Set(['.html', '.htm', '.js', '.mjs', '.cjs', '.css', '.json', '.svg', '.txt', '.xml', '.webmanifest', '.map', '.csv', '.md', '.ico']);

function isPublished(rel) {
  const parts = rel.split('/');
  if (parts.some(p => p.startsWith('.') || p.startsWith('_'))) return false;
  if (parts.some(p => JEKYLL_EXCLUDED.has(p))) return false;
  if (parts[0] === 'vendor' && JEKYLL_EXCLUDED_VENDOR.has(parts[1])) return false;
  if (parts.length === 1 && parts[0] === 'CNAME') return false;
  return true;
}

function isCompressible(rel) { return COMPRESSIBLE.has(path.posix.extname(rel).toLowerCase()); }

function listSiteFiles(dir) {
  const out = [];
  (function walk(sub) {
    for (const e of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
      const rel = sub ? sub + '/' + e.name : e.name;
      if (e.isDirectory()) { if (isPublished(rel)) walk(rel); }
      else if (e.isFile() && isPublished(rel)) out.push({ path: rel, size: fs.statSync(path.join(dir, rel)).size });
    }
  })('');
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

// One answer from the live site -> null when fine, otherwise what is wrong.
function judge({ status, bytes, sourceSize }) {
  if (status === 404) return 'missing (404)';
  if (status !== 200) return 'HTTP ' + status;
  if (sourceSize > 0 && !(bytes > 0)) return 'empty (0 bytes, published file has ' + sourceSize + ')';
  return null;
}

function fileUrl(base, rel, stamp) {
  return base.replace(/\/+$/, '') + '/' + rel.split('/').map(encodeURIComponent).join('/') + '?live-check=' + stamp;
}

async function checkFile(base, file, { fetchFn = fetch, tries = 3, stamp = Date.now(), wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const compressible = isCompressible(file.path);
  let last = 'no answer';
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const res = await fetchFn(fileUrl(base, file.path, stamp + '-' + attempt), {
        method: compressible ? 'GET' : 'HEAD',
        headers: { 'Accept-Encoding': 'gzip, deflate, br', 'User-Agent': 'sols-live-file-check' },
        redirect: 'follow',
      });
      let bytes;
      if (compressible) bytes = (await res.arrayBuffer()).byteLength;
      else bytes = Number(res.headers.get('content-length') || (res.status === 200 ? 1 : 0)); // no length header: cannot tell, count it as present
      const problem = judge({ status: res.status, bytes, sourceSize: file.size });
      // A wrong answer is only retried for server errors; 404 and empty are real answers from the live site.
      if (!problem || res.status < 500) return problem;
      last = problem;
    } catch (e) { last = 'no answer (' + (e && e.message || e) + ')'; }
    if (attempt < tries) await wait(1000 * attempt);
  }
  return last;
}

async function checkAll(base, files, { concurrency = 16, ...opts } = {}) {
  const queue = files.slice(), bad = [];
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const problem = await checkFile(base, f, opts);
      if (problem) bad.push({ path: f.path, problem });
    }
  }));
  return bad.sort((a, b) => a.path.localeCompare(b.path));
}

function arg(name, fallback) { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; }

async function main() {
  const site = arg('--site'), base = arg('--base', 'https://sols.tools');
  if (!site || !fs.existsSync(site)) { console.error('::error::sols-live-file-check: --site <published folder> is missing.'); process.exit(2); }
  const files = listSiteFiles(site);
  if (files.length < 100) { console.error('::error::sols-live-file-check: only ' + files.length + ' files found in ' + site + '; refusing to call that a full check.'); process.exit(2); }
  const started = Date.now();
  const bad = await checkAll(base, files);
  const secs = Math.round((Date.now() - started) / 1000);
  const lines = bad.map(b => '- `' + b.path + '`: ' + b.problem);
  const summary = bad.length
    ? '### sols.tools: ' + bad.length + ' of ' + files.length + ' files are empty or missing\n\n' + lines.slice(0, 300).join('\n') + (lines.length > 300 ? '\n- ...and ' + (lines.length - 300) + ' more' : '') + '\n'
    : '### sols.tools: all ' + files.length + ' files load whole\n';
  console.log(summary + '\n(checked in ' + secs + ' s)');
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  if (bad.length) process.exit(1);
}

if (require.main === module) main().catch(e => { console.error('::error::sols-live-file-check could not run: ' + (e && e.stack || e)); process.exit(2); });

module.exports = { isPublished, isCompressible, listSiteFiles, judge, fileUrl, checkFile, checkAll };
