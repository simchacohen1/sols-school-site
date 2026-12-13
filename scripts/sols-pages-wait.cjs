'use strict';
// Waits on GitHub Pages publishes of simchacohen1/sols-school-site (the sols.tools copy), so publishes never overlap.
//
//   node scripts/sols-pages-wait.cjs idle        -> wait until no Pages publish is queued or running
//   node scripts/sols-pages-wait.cjs sha <sha>   -> wait for the Pages publish of that commit to finish; fail unless it succeeded
//
// Reads only the public Actions run list of sols-school-site (GH_TOKEN, if set, just raises the rate limit).
// Gives up after 20 minutes with a clear error, fails after 3 unanswered checks in a row, and prints a status line every minute.

const REPO = process.env.SOLS_SITE_REPO || 'simchacohen1/sols-school-site';
const PAGES_PATH = 'dynamic/pages/pages-build-deployment';          // old: GitHub's Jekyll "deploy from a branch"
const PUBLISH_PATH = '.github/workflows/publish-pages.yml';         // new: "Publish sols.tools" (Pages from Actions)
const BUSY = new Set(['queued', 'in_progress', 'waiting', 'requested', 'pending']);

// Publishes of sols.tools, either way it is set up (a pull-request check of publish-pages.yml publishes nothing).
function pagesRuns(runs) {
  return (runs || []).filter(r => r && r.event !== 'pull_request' &&
    (r.path === PAGES_PATH || r.name === 'pages build and deployment' || r.path === PUBLISH_PATH || r.name === 'Publish sols.tools'));
}
function busyRuns(runs) { return pagesRuns(runs).filter(r => BUSY.has(r.status)); }
// Newest Pages run for that commit (the list comes newest first).
function runFor(runs, sha) { return pagesRuns(runs).find(r => r.head_sha === sha) || null; }

async function listRuns(fetchFn = fetch) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'sols-pages-wait' };
  if (process.env.GH_TOKEN) headers.Authorization = 'Bearer ' + process.env.GH_TOKEN;
  const res = await fetchFn('https://api.github.com/repos/' + REPO + '/actions/runs?per_page=30', { headers });
  if (!res.ok) throw new Error('GitHub answered HTTP ' + res.status);
  return (await res.json()).workflow_runs || [];
}

// step(runs) -> {done:true} | {fail:'why'} | {status:'line'}
async function waitFor(step, { fetchFn = fetch, limitMs = 20 * 60e3, everyMs = 15e3, sleep = ms => new Promise(r => setTimeout(r, ms)), now = Date.now, log = console.log } = {}) {
  const start = now(); let misses = 0, lastLog = -Infinity;
  for (;;) {
    let runs = null;
    try { runs = await listRuns(fetchFn); misses = 0; }
    catch (e) { if (++misses >= 3) return { ok: false, why: 'GitHub did not answer 3 checks in a row (' + e.message + ')' }; }
    if (runs) {
      const s = step(runs, now() - start);
      if (s.done) return { ok: true };
      if (s.fail) return { ok: false, why: s.fail };
      if (now() - lastLog >= 60e3) { log(Math.round((now() - start) / 1000) + ' s: ' + s.status); lastLog = now(); }
    }
    if (now() - start >= limitMs) return { ok: false, why: 'still not finished after ' + Math.round(limitMs / 60e3) + ' minutes' };
    await sleep(everyMs);
  }
}

function idleStep(runs) {
  const busy = busyRuns(runs);
  return busy.length ? { status: 'waiting for ' + busy.length + ' Pages publish(es) already running: ' + busy.map(r => r.head_sha.slice(0, 8) + ' ' + r.status).join(', ') } : { done: true };
}

function shaStep(sha, appearMs = 5 * 60e3) {
  return (runs, elapsed) => {
    const run = runFor(runs, sha);
    if (!run) return elapsed > appearMs ? { fail: 'no Pages publish started for ' + sha.slice(0, 8) + ' within ' + Math.round(appearMs / 60e3) + ' minutes' } : { status: 'waiting for the Pages publish of ' + sha.slice(0, 8) + ' to start' };
    if (BUSY.has(run.status)) return { status: 'Pages publish of ' + sha.slice(0, 8) + ' is ' + run.status };
    return run.conclusion === 'success' ? { done: true } : { fail: 'the Pages publish of ' + sha.slice(0, 8) + ' ended as ' + run.conclusion + ' (' + run.html_url + ')' };
  };
}

async function main() {
  const [mode, sha] = process.argv.slice(2);
  let result;
  if (mode === 'idle') result = await waitFor(idleStep);
  else if (mode === 'sha' && /^[0-9a-f]{40}$/.test(sha || '')) result = await waitFor(shaStep(sha));
  else { console.error('::error::usage: sols-pages-wait.cjs idle | sha <40-character commit>'); process.exit(2); }
  if (!result.ok) { console.error('::error::sols.tools Pages publish: ' + result.why); process.exit(1); }
  console.log(mode === 'idle' ? 'No Pages publish is running.' : 'Pages publish of ' + sha.slice(0, 8) + ' finished.');
}

if (require.main === module) main().catch(e => { console.error('::error::sols-pages-wait could not run: ' + (e && e.stack || e)); process.exit(2); });

module.exports = { PAGES_PATH, PUBLISH_PATH, pagesRuns, busyRuns, runFor, waitFor, idleStep, shaStep };
