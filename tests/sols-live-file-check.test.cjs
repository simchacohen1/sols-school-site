'use strict';
// sols.tools publish safety (2026-12-13: a GitHub Pages publish served ~170 files empty to browsers, so teacher pages
// showed "B3ClassGate is not defined"). Publishes must run one at a time, and every publish is followed by a check of
// every live file, one republish if anything is empty or missing, and a loud failure if it still is.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const check = require('../scripts/sols-live-file-check.cjs');
const wait = require('../scripts/sols-pages-wait.cjs');

test('judge: the 2026-12-13 fault (200 with 0 bytes) is caught, and so are missing files', () => {
  assert.equal(check.judge({ status: 200, bytes: 23467, sourceSize: 23467 }), null);
  assert.match(check.judge({ status: 200, bytes: 0, sourceSize: 23467 }), /^empty/);
  assert.match(check.judge({ status: 404, bytes: 1808, sourceSize: 5000 }), /^missing/);
  assert.match(check.judge({ status: 503, bytes: 10, sourceSize: 5000 }), /^HTTP 503/);
  assert.equal(check.judge({ status: 200, bytes: 0, sourceSize: 0 }), null, 'a file that is really empty is fine');
});

test('only files GitHub Pages (Jekyll) publishes are checked', () => {
  for (const p of ['class-confirm-gate.js', 'class-pointer-prototype/vendor/pdf.min.js', 'vendor/firebase/12.15.0/firebase-app-compat.js', 'rashi-letters/teacher.html'])
    assert.equal(check.isPublished(p), true, p);
  for (const p of ['_apps-host/index.html', 'backend/functions/_answer-key/x.json', '.sols-source', '.github/x.yml', 'node_modules/a.js', 'vendor/bundle/x.rb', 'Gemfile', 'CNAME'])
    assert.equal(check.isPublished(p), false, p);
});

test('scripts and pages are downloaded whole (the fault was in the compressed copy); images only by HEAD', () => {
  for (const p of ['a.js', 'b.css', 'c.html', 'd.json', 'e.svg', 'f.mjs']) assert.equal(check.isCompressible(p), true, p);
  for (const p of ['a.png', 'b.mp3', 'c.woff2', 'd.pdf']) assert.equal(check.isCompressible(p), false, p);
});

test('listSiteFiles walks the published folder and skips what Pages never serves', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sols-check-'));
  const put = (rel, body) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), body); };
  put('index.html', '<p>hi</p>'); put('a/b.js', 'x=1'); put('_apps-host/i.html', 'no'); put('.sols-source', 'sha'); put('a/_hidden/c.js', 'no');
  assert.deepEqual(check.listSiteFiles(dir), [{ path: 'a/b.js', size: 3 }, { path: 'index.html', size: 9 }]);
  fs.rmSync(dir, { recursive: true, force: true });
});

function fakeResponse(status, body, headers = {}) {
  return { status, headers: { get: k => headers[k.toLowerCase()] ?? null }, arrayBuffer: async () => new TextEncoder().encode(body).buffer };
}

test('checkFile asks like a browser, busts the CDN cache, and reports an empty script', async () => {
  const seen = [];
  const fetchFn = async (url, opts) => { seen.push({ url, opts }); return fakeResponse(200, ''); };
  const problem = await check.checkFile('https://sols.tools', { path: 'class-confirm-gate.js', size: 23467 }, { fetchFn, stamp: 1 });
  assert.match(problem, /^empty/);
  assert.equal(seen.length, 1, 'an empty answer is a real answer, not retried');
  assert.match(seen[0].url, /^https:\/\/sols\.tools\/class-confirm-gate\.js\?live-check=/);
  assert.equal(seen[0].opts.method, 'GET');
  assert.match(seen[0].opts.headers['Accept-Encoding'], /gzip/);
});

test('checkFile retries network errors and 5xx, then gives the last problem', async () => {
  let n = 0;
  const flaky = async () => { if (++n < 3) throw new Error('reset'); return fakeResponse(200, 'ok'); };
  assert.equal(await check.checkFile('https://sols.tools', { path: 'a.js', size: 2 }, { fetchFn: flaky, wait: async () => {} }), null);
  const down = async () => fakeResponse(502, 'bad gateway');
  assert.match(await check.checkFile('https://sols.tools', { path: 'a.js', size: 2 }, { fetchFn: down, wait: async () => {} }), /HTTP 502/);
});

test('checkFile uses HEAD for images and reads the length header', async () => {
  const fetchFn = async (url, opts) => { assert.equal(opts.method, 'HEAD'); return fakeResponse(200, '', { 'content-length': '0' }); };
  assert.match(await check.checkFile('https://sols.tools', { path: 'img/a.png', size: 900 }, { fetchFn }), /^empty/);
});

test('checkAll lists every bad file', async () => {
  const fetchFn = async url => url.includes('bad') ? fakeResponse(200, '') : url.includes('gone') ? fakeResponse(404, 'nf') : fakeResponse(200, 'body');
  const bad = await check.checkAll('https://sols.tools', [{ path: 'ok.js', size: 4 }, { path: 'bad.js', size: 4 }, { path: 'gone.css', size: 4 }], { fetchFn });
  assert.deepEqual(bad.map(b => b.path), ['bad.js', 'gone.css']);
});

const run = (sha, status, conclusion = null) => ({ path: wait.PAGES_PATH, name: 'pages build and deployment', head_sha: sha, status, conclusion, html_url: 'u' });
const SHA = 'a'.repeat(40);

test('pages wait: idle only when no Pages publish is queued or running', () => {
  assert.equal(wait.idleStep([run(SHA, 'completed', 'success')]).done, true);
  assert.ok(wait.idleStep([run(SHA, 'in_progress')]).status);
  assert.ok(wait.idleStep([run(SHA, 'queued')]).status);
  assert.equal(wait.idleStep([{ path: '.github/workflows/other.yml', status: 'in_progress', head_sha: SHA }]).done, true, 'other workflows do not count');
});

test('pages wait: our commit must publish successfully', () => {
  const step = wait.shaStep(SHA, 1000);
  assert.ok(step([], 0).status, 'not started yet');
  assert.match(step([], 2000).fail, /no Pages publish started/);
  assert.ok(step([run(SHA, 'in_progress')], 0).status);
  assert.equal(step([run(SHA, 'completed', 'success')], 0).done, true);
  assert.match(step([run(SHA, 'completed', 'cancelled')], 0).fail, /cancelled/);
});

test('pages wait gives up loudly: 3 unanswered checks, or 20 minutes', async () => {
  const sleep = async () => {};
  const broken = async () => { throw new Error('offline'); };
  assert.match((await wait.waitFor(wait.idleStep, { fetchFn: broken, sleep, log: () => {} })).why, /did not answer 3 checks/);
  let t = 0;
  const busy = async () => ({ ok: true, json: async () => ({ workflow_runs: [run(SHA, 'in_progress')] }) });
  const r = await wait.waitFor(wait.idleStep, { fetchFn: busy, sleep: async ms => { t += ms; }, now: () => t, log: () => {} });
  assert.match(r.why, /20 minutes/);
});

test('the sync workflow publishes one at a time, checks live, republishes once, then fails loudly', () => {
  const wf = fs.readFileSync(path.join(__dirname, '../.github/workflows/sync-sols-site.yml'), 'utf8');
  assert.match(wf, /concurrency:\s*\n\s*group: sync-sols-site\s*\n\s*cancel-in-progress: false/);
  const at = s => { const i = wf.indexOf(s); assert.ok(i > 0, 'missing: ' + s); return i; };
  const idle = at('sols-pages-wait.cjs idle'), push = at('git push origin HEAD:main'), shaWait = at('sols-pages-wait.cjs sha');
  const check1 = at('id: check1'), republish = at('--allow-empty'), check2 = at('if ! node src/scripts/sols-live-file-check.cjs');
  assert.ok(idle < push && push < shaWait && shaWait < check1 && check1 < republish && republish < check2, 'steps are in order');
  assert.ok(wf.indexOf('git push', push + 1) > republish, 'the republish pushes');
  assert.equal((wf.match(/if: steps.check1.outputs.result == 'bad'/g) || []).length, 2, 'republish and recheck only for real empty or missing files');
  assert.match(wf, /result != 'ok' && steps.check1.outputs.result != 'bad'[\s\S]*?::error::[\s\S]*?exit 1/, 'a check that could not finish fails loudly, without republishing');
  assert.match(wf.slice(check2 - 300, check2 + 400), /::error::/);
  assert.equal((wf.match(/--allow-empty/g) || []).length, 1, 'republish only once');
});

test('a 429 (GitHub rate limit, first real run 2026-12-13) is waited out, never counted as a broken file', async () => {
  let n = 0; const waits = [];
  const fetchFn = async () => (++n <= 2 ? fakeResponse(429, '', { 'retry-after': '2' }) : fakeResponse(200, 'body'));
  assert.equal(await check.checkFile('https://sols.tools', { path: 'a.js', size: 4 }, { fetchFn, wait: async ms => waits.push(ms) }), null);
  assert.deepEqual(waits, [2000, 2000], 'Retry-After is honoured');
  const always429 = async () => fakeResponse(429, '');
  const p = await check.checkFile('https://sols.tools', { path: 'a.js', size: 4 }, { fetchFn: always429, wait: async () => {} });
  assert.equal(check.isUnchecked(p), true);
});

test('checkSite takes a second look after a pause; only still-bad files count; rate-limited ones are "unchecked"', async () => {
  const seen = {};
  const fetchFn = async url => {
    const p = url.split('?')[0].split('/').pop(); seen[p] = (seen[p] || 0) + 1;
    if (p === 'stale.js') return seen[p] === 1 ? fakeResponse(200, '') : fakeResponse(200, 'body'); // old CDN copy, fine a minute later
    if (p === 'broken.js') return fakeResponse(200, '');
    if (p === 'busy.js') return fakeResponse(429, '');
    return fakeResponse(200, 'body');
  };
  let paused = 0;
  const files = ['ok.js', 'stale.js', 'broken.js', 'busy.js'].map(p => ({ path: p, size: 4 }));
  const r = await check.checkSite('https://sols.tools', files, { fetchFn, wait: async () => {}, sleep: async ms => { paused += ms; }, pauseMs: 60000 });
  assert.equal(paused, 60000);
  assert.equal(r.result, 'bad');
  assert.deepEqual(r.bad.map(b => b.path), ['broken.js']);
  assert.deepEqual(r.unchecked.map(b => b.path), ['busy.js']);
  const onlyBusy = await check.checkSite('https://sols.tools', [{ path: 'busy.js', size: 4 }], { fetchFn, wait: async () => {}, sleep: async () => {} });
  assert.equal(onlyBusy.result, 'unchecked', 'rate limited alone does not trigger a republish');
});

test('pages wait follows the new "Publish sols.tools" workflow (Pages from Actions) as well as the old Jekyll build', () => {
  const pub = (sha, status, conclusion = null, event = 'push') => ({ path: wait.PUBLISH_PATH, name: 'Publish sols.tools', head_sha: sha, status, conclusion, event, html_url: 'u' });
  assert.ok(wait.idleStep([pub(SHA, 'in_progress')]).status, 'a running publish is waited for');
  assert.equal(wait.idleStep([pub(SHA, 'in_progress', null, 'pull_request')]).done, true, 'a pull-request check publishes nothing');
  assert.equal(wait.shaStep(SHA)([pub(SHA, 'completed', 'success')], 0).done, true);
  assert.match(wait.shaStep(SHA)([pub(SHA, 'completed', 'failure')], 0).fail, /failure/);
  assert.equal(wait.runFor([pub(SHA, 'completed', 'success', 'pull_request')], SHA), null);
});
