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

const RATE_LIMITED = 'unchecked: sols.tools kept answering 429 (too many requests)';
function isUnchecked(problem) { return typeof problem === 'string' && problem.startsWith('unchecked'); }

// GitHub Pages limits how fast one address may download (HTTP 429): those answers are waited out (Retry-After),
// never counted as a broken file. Network errors and 5xx are retried a few times.
async function checkFile(base, file, { fetchFn = fetch, tries = 3, tries429 = 6, stamp = Date.now(), wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const compressible = isCompressible(file.path);
  let last = 'no answer', errors = 0, limited = 0;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetchFn(fileUrl(base, file.path, stamp + '-' + attempt), {
        method: compressible ? 'GET' : 'HEAD',
        headers: { 'Accept-Encoding': 'gzip, deflate, br', 'User-Agent': 'sols-live-file-check' },
        redirect: 'follow',
      });
      if (res.status === 429) {
        if (++limited >= tries429) return RATE_LIMITED;
        const after = Number(res.headers.get('retry-after'));
        await wait(Math.min(30e3, after > 0 ? after * 1000 : 5000 * limited));
        continue;
      }
      let bytes;
      if (compressible) bytes = (await res.arrayBuffer()).byteLength;
      else bytes = Number(res.headers.get('content-length') || (res.status === 200 ? 1 : 0)); // no length header: cannot tell, count it as present
      const problem = judge({ status: res.status, bytes, sourceSize: file.size });
      // 404 and empty are real answers from the live site; only server errors are retried.
      if (!problem || res.status < 500) return problem;
      last = problem;
    } catch (e) { last = 'no answer (' + (e && e.message || e) + ')'; }
    if (++errors >= tries) return last;
    await wait(1000 * errors);
  }
}

async function checkAll(base, files, { concurrency = 4, ...opts } = {}) {
  const queue = files.slice(), bad = [];
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const problem = await checkFile(base, f, opts);
      if (problem) bad.push({ path: f.path, size: f.size, problem });
    }
  }));
  return bad.sort((a, b) => a.path.localeCompare(b.path));
}

// Whole check: every file, then a second look after a pause at anything that looked wrong (a CDN edge can
// hold an old copy for a moment). Returns {result: 'ok'|'bad'|'unchecked', bad, unchecked}.
async function checkSite(base, files, { pauseMs = 60e3, sleep = ms => new Promise(r => setTimeout(r, ms)), ...opts } = {}) {
  let found = await checkAll(base, files, opts);
  if (found.length) {
    await sleep(pauseMs);
    found = await checkAll(base, found.map(b => ({ path: b.path, size: b.size })), { ...opts, concurrency: 2 });
  }
  const bad = found.filter(b => !isUnchecked(b.problem)), unchecked = found.filter(b => isUnchecked(b.problem));
  return { result: bad.length ? 'bad' : unchecked.length ? 'unchecked' : 'ok', bad, unchecked };
}

function arg(name, fallback) { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; }

function report(list, total, title) {
  const lines = list.map(b => '- `' + b.path + '`: ' + b.problem);
  return '### sols.tools: ' + list.length + ' of ' + total + ' files ' + title + '\n\n' + lines.slice(0, 300).join('\n') + (lines.length > 300 ? '\n- ...and ' + (lines.length - 300) + ' more' : '') + '\n';
}

// Exit codes: 0 every file whole, 1 some file empty or missing, 2 the check could not run, 3 some files could not be checked.
async function main() {
  const site = arg('--site'), base = arg('--base', 'https://sols.tools');
  const out = r => { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'result=' + r + '\n'); };
  if (!site || !fs.existsSync(site)) { console.error('::error::sols-live-file-check: --site <published folder> is missing.'); out('error'); process.exit(2); }
  const files = listSiteFiles(site);
  if (files.length < 100) { console.error('::error::sols-live-file-check: only ' + files.length + ' files found in ' + site + '; refusing to call that a full check.'); out('error'); process.exit(2); }
  const started = Date.now();
  const { result, bad, unchecked } = await checkSite(base, files);
  let summary = '';
  if (bad.length) summary += report(bad, files.length, 'are EMPTY or MISSING on live');
  if (unchecked.length) summary += report(unchecked, files.length, 'could not be checked');
  if (result === 'ok') summary = '### sols.tools: all ' + files.length + ' files load whole\n';
  console.log(summary + '\n(checked in ' + Math.round((Date.now() - started) / 1000) + ' s)');
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  out(result);
  process.exit(result === 'bad' ? 1 : result === 'unchecked' ? 3 : 0);
}

if (require.main === module) main().catch(e => { console.error('::error::sols-live-file-check could not run: ' + (e && e.stack || e)); if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'result=error\n'); process.exit(2); });

module.exports = { isPublished, isCompressible, listSiteFiles, judge, fileUrl, checkFile, checkAll, checkSite, isUnchecked };
