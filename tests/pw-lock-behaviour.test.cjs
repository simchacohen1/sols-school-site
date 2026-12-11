'use strict';
// Behaviour of the shared Playwright lock: one file, atomic acquire, auto-release, stale timeout, legacy run.lock.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const helper = path.resolve(__dirname, '..', 'scripts', 'pw-lock.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pwlock-'));
// Run the helper against a throw-away folder so a real run on this machine is never touched.
const env = dir => ({ ...process.env, FTT_PW_DIR: dir, FTT_PW_ASSUME_IDLE: '1', FTT_PW_POLL_MS: '50', FTT_PW_LOCK: '' });
const run = (dir, ...args) => spawnSync(process.execPath, [helper, ...args], { env: env(dir), encoding: 'utf8' });
const oldStamp = minutes => new Date(Date.now() - minutes * 60000).toISOString();

test('the default lock is ONE absolute file named playwright.lock in the shared tools folder', () => {
  const saved = { ...process.env };
  delete process.env.FTT_PW_LOCK; delete process.env.FTT_PW_DIR;
  delete require.cache[helper];
  const { LOCK, LEGACY_LOCKS } = require(helper);
  Object.assign(process.env, saved);
  // On Windows (where the lock is used) a drive-relative path like D:GitHub_pwtools is the bug this guards against.
  if (process.platform === 'win32') assert.ok(path.isAbsolute(LOCK), 'the path must not be drive-relative: ' + LOCK);
  assert.doesNotMatch(LOCK, /^D:[^\\/]/i, 'drive-relative path: ' + LOCK);
  assert.match(LOCK.replace(/\\/g, '/'), /^D:\/GitHub\/_pwtools\/playwright\.lock$/i);
  assert.deepEqual(LEGACY_LOCKS.map(f => path.basename(f)), ['run.lock']);
  delete require.cache[helper];
});

test('acquire is atomic: of many racing takers exactly one wins', async () => {
  const dir = tmp();
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => new Promise(resolve => {
    const child = spawn(process.execPath, ['-e', `process.env.FTT_PW_DIR=${JSON.stringify(dir)};const m=require(${JSON.stringify(helper)});process.stdout.write(m.tryTake('racer${i}')?'won':'lost')`], { env: env(dir) });
    let out = ''; child.stdout.on('data', d => { out += d; }); child.on('close', () => resolve(out));
  })));
  assert.equal(results.filter(r => r === 'won').length, 1, results.join(','));
});

test('release only gives back your own lock; status reports it', () => {
  const dir = tmp();
  assert.equal(run(dir, 'status').stdout.trim(), 'free');
  assert.match(run(dir, 'acquire', 'alice').stdout, /taken/);
  assert.match(run(dir, 'status').stdout, /playwright\.lock held by alice/);
  assert.match(run(dir, 'release', 'bob').stdout, /nothing released/);
  assert.ok(fs.existsSync(path.join(dir, 'playwright.lock')));
  assert.match(run(dir, 'release', 'alice').stdout, /released/);
  assert.ok(!fs.existsSync(path.join(dir, 'playwright.lock')));
});

test('run releases the lock when the command succeeds, fails, and keeps its exit code', () => {
  const dir = tmp();
  const ok = run(dir, 'run', 'alice', '--', process.execPath, '-e', 'process.exit(0)');
  assert.equal(ok.status, 0); assert.ok(!fs.existsSync(path.join(dir, 'playwright.lock')));
  const bad = run(dir, 'run', 'alice', '--', process.execPath, '-e', 'process.exit(7)');
  assert.equal(bad.status, 7); assert.ok(!fs.existsSync(path.join(dir, 'playwright.lock')), 'released even on failure');
});

test('the command sees the lock as held, and a second run waits until the first ends', async () => {
  const dir = tmp();
  const first = spawn(process.execPath, [helper, 'run', 'first', '--', process.execPath, '-e', 'setTimeout(()=>{},700)'], { env: env(dir) });
  await new Promise(r => setTimeout(r, 250));
  const started = Date.now();
  const second = run(dir, 'run', 'second', '--', process.execPath, '-e', 'process.stdout.write(process.env.FTT_PW_LOCK_HELD)');
  assert.equal(second.stdout, '1');
  assert.ok(Date.now() - started >= 300, 'the second run had to wait for the first');
  await new Promise(r => first.on('close', r));
  assert.ok(!fs.existsSync(path.join(dir, 'playwright.lock')));
});

test('a lock over 45 minutes old with no Playwright running is taken over; a younger one is not', async () => {
  const dir = tmp();
  const lock = path.join(dir, 'playwright.lock');
  fs.writeFileSync(lock, 'ghost ' + oldStamp(10));
  const young = spawn(process.execPath, [helper, 'acquire', 'me'], { env: env(dir) });
  await new Promise(r => setTimeout(r, 600));
  assert.equal(young.exitCode, null, 'still waiting on a 10 minute lock');
  young.kill();
  fs.writeFileSync(lock, 'ghost ' + oldStamp(50));
  const old = run(dir, 'acquire', 'me');
  assert.match(old.stdout, /taken/);
  assert.match(old.stderr, /stale/);
  assert.match(fs.readFileSync(lock, 'utf8'), /^me /);
});

test('a legacy run.lock blocks a run, and goes stale by the same rule', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'run.lock'), 'old-session ' + oldStamp(60));
  const result = run(dir, 'acquire', 'me');
  assert.match(result.stdout, /taken/);
  assert.match(result.stderr, /run\.lock/);
  assert.ok(!fs.existsSync(path.join(dir, 'run.lock')));
  assert.ok(fs.existsSync(path.join(dir, 'playwright.lock')));
  assert.equal(fs.readdirSync(dir).filter(f => f.includes('.stale-')).length, 0, 'no leftovers');
});

test('breaking a stale lock never removes a fresh lock another waiter just took', () => {
  const dir = tmp();
  const lock = path.join(dir, 'playwright.lock');
  process.env.FTT_PW_DIR = dir;
  const { breakStale, parseLock } = require(helper);
  const staleView = { file: lock, ...parseLock('ghost ' + oldStamp(90), 0), exists: true };
  fs.writeFileSync(lock, 'fresh ' + new Date().toISOString()); // a new owner took it after we judged the old one stale
  assert.equal(breakStale(staleView), false);
  assert.match(fs.readFileSync(lock, 'utf8'), /^fresh /, 'the fresh lock is still there');
  fs.writeFileSync(lock, 'ghost ' + oldStamp(90));
  const stale2 = { file: lock, ...parseLock(fs.readFileSync(lock, 'utf8'), 0), exists: true };
  assert.equal(breakStale(stale2), true);
  assert.ok(!fs.existsSync(lock));
});

test('the staging Playwright config warns when run outside the lock wrapper', () => {
  const config = fs.readFileSync(path.resolve(__dirname, '..', 'playwright.staging.config.ts'), 'utf8');
  assert.match(config, /FTT_PW_LOCK_HELD/);
  assert.match(config, /pw-lock\.cjs run/);
});

test('every doc and wrapper names the same single lock, and nothing else writes a lock file', () => {
  const root = path.resolve(__dirname, '..');
  for (const file of ['AGENTS.md', 'CLAUDE.md']) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(text, /playwright\.lock/, file);
    assert.match(text, /pw-lock\.cjs run/, file);
    assert.doesNotMatch(text, /D:GitHub_pwtools/, file + ' still has the broken path');
  }
  const scripts = fs.readdirSync(path.join(root, 'scripts')).filter(f => /\.(c?js|mjs|ps1|sh|cmd)$/.test(f) && f !== 'pw-lock.cjs');
  for (const file of scripts) assert.doesNotMatch(fs.readFileSync(path.join(root, 'scripts', file), 'utf8'), /run\.lock|playwright\.lock/, file);
});

// Wait-loop rules (AGENTS.md "Background waits"): inside the repo, fail loudly on no answer, give up at 20 min, status every 10 min.
test('the wait limits default to giving up at 20 minutes with a status line every 10 minutes', () => {
  const { MAX_WAIT_MS, STATUS_MS } = require(helper);
  assert.equal(MAX_WAIT_MS, 20 * 60 * 1000);
  assert.equal(STATUS_MS, 10 * 60 * 1000);
});

test('a waiter gives up (exit 3) and says why, posting status lines while it waits', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'playwright.lock'), 'busy-session ' + oldStamp(5));
  const result = spawnSync(process.execPath, [helper, 'acquire', 'me'], { env: { ...env(dir), FTT_PW_MAX_WAIT_MS: '600', FTT_PW_STATUS_MS: '150' }, encoding: 'utf8' });
  assert.equal(result.status, 3, result.stderr);
  assert.match(result.stderr, /gave up after .*held by busy-session/);
  assert.match(result.stderr, /pw-lock status: me still waiting/);
  assert.match(fs.readFileSync(path.join(dir, 'playwright.lock'), 'utf8'), /^busy-session /, 'the other lock was left alone');
});

test('when the "is Playwright running?" check gets no answer it fails loudly (exit 4) instead of waiting forever', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'playwright.lock'), 'ghost ' + oldStamp(50));
  const result = spawnSync(process.execPath, [helper, 'acquire', 'me'], { env: { ...env(dir), FTT_PW_ASSUME_CHECK_FAILS: '1' }, encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 4, result.stderr);
  assert.match(result.stderr, /got no answer/);
  assert.ok(fs.existsSync(path.join(dir, 'playwright.lock')), 'a lock is never stolen on a guess');
});

test('a young lock never needs the process check, so a broken check does not stop an ordinary wait', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'playwright.lock'), 'busy ' + oldStamp(5));
  const result = spawnSync(process.execPath, [helper, 'acquire', 'me'], { env: { ...env(dir), FTT_PW_ASSUME_CHECK_FAILS: '1', FTT_PW_MAX_WAIT_MS: '300' }, encoding: 'utf8' });
  assert.equal(result.status, 3, result.stderr);
});

test('the helper refuses to run from outside the repo folder (exit 5)', () => {
  const dir = tmp();
  const result = spawnSync(process.execPath, [helper, 'status'], { env: env(dir), cwd: os.tmpdir(), encoding: 'utf8' });
  assert.equal(result.status, 5, result.stderr);
  assert.match(result.stderr, /not inside the B3-games repo folder/);
});

test('AGENTS.md and CLAUDE.md carry the background-wait rule', () => {
  const root = path.resolve(__dirname, '..');
  for (const file of ['AGENTS.md', 'CLAUDE.md']) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(text, /Background waits/, file);
    assert.match(text, /20 minutes/, file);
    assert.match(text, /10 minutes/, file);
    assert.match(text, /inside the repo folder/, file);
  }
});
