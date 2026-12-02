#!/usr/bin/env node
'use strict';
// The shared Playwright lock (one browser-test run at a time across every session on this machine).
//
//   node scripts/pw-lock.cjs acquire <who>      wait for the lock, then take it (prints "taken")
//   node scripts/pw-lock.cjs release [<who>]    give it back (only if it is yours when <who> is given)
//   node scripts/pw-lock.cjs status             who holds it, since when, and whether it looks stale
//   node scripts/pw-lock.cjs run <who> -- <command...>   acquire, run the command, release (also when it fails or is interrupted)
//
// The ONE lock file is D:/GitHub/_pwtools/playwright.lock (override with FTT_PW_LOCK); its content is "<who> <ISO time>".
// Taking it is atomic (create-if-absent). The old run.lock is still respected as a blocker but is never written.
//
// Stale rule: a lock held for more than 45 minutes while NO Playwright process is running (no node running
// Playwright and no chrome-headless-shell) is stale. `acquire` then removes it and continues. This only deletes the lock FILE.
// It never stops a process. If a Playwright process is running the lock is never treated as stale, however old.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const TOOLS_DIR = process.env.FTT_PW_DIR || path.join('D:', path.sep, 'GitHub', '_pwtools');
const LOCK = process.env.FTT_PW_LOCK || path.join(TOOLS_DIR, 'playwright.lock');
// Older sessions used run.lock. It still counts as "taken" (same stale rule) so nobody can overlap a run, but nothing writes it any more.
const LEGACY_LOCKS = process.env.FTT_PW_LOCK ? [] : [path.join(TOOLS_DIR, 'run.lock')];
const STALE_MS = 45 * 60 * 1000;
const POLL_MS = Number(process.env.FTT_PW_POLL_MS) || 20 * 1000;

// Pure rule (unit tested): is this lock stale?
function isStale({ heldSince, now = Date.now(), playwrightRunning }) {
  if (playwrightRunning) return false;
  if (!Number.isFinite(heldSince)) return false;
  return now - heldSince > STALE_MS;
}
function parseLock(text, mtimeMs) {
  const match = /^(\S+)\s+(\d{4}-\d\d-\d\dT\S+)/.exec(String(text || '').trim());
  const stamped = match ? Date.parse(match[2]) : NaN;
  return { who: match ? match[1] : String(text || '').trim().split(/\s+/)[0] || 'unknown', heldSince: Number.isFinite(stamped) ? stamped : mtimeMs };
}
// Is any Playwright test run or headless browser running right now? (Looks only; never touches a process.)
function playwrightRunning() {
  if (process.env.FTT_PW_ASSUME_IDLE === '1') return false; // tests only
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('powershell.exe', ['-NoProfile', '-Command',
        "Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne " + process.pid + " -and ($_.Name -match 'chrome-headless-shell' -or ($_.Name -match '^node' -and $_.CommandLine -match 'playwright')) } | Measure-Object | Select-Object -ExpandProperty Count"], { encoding: 'utf8' });
      return Number(out.trim()) > 0;
    }
    const out = execFileSync('ps', ['-eo', 'pid,comm,args'], { encoding: 'utf8' });
    return out.split('\n').some(line => !line.includes(String(process.pid)) && (/chrome-headless-shell/.test(line) || (/\bnode\b/.test(line) && /playwright/.test(line))));
  } catch (_) {
    return true; // cannot tell: assume it is running (never steal a lock on a guess)
  }
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function readFile(file) {
  try { return { ...parseLock(fs.readFileSync(file, 'utf8'), fs.statSync(file).mtimeMs), exists: true, file }; } catch (_) { return { exists: false, file }; }
}
function read() { return readFile(LOCK); }
// Any lock currently in the way: the real one, or a legacy run.lock someone still holds.
function blocker() {
  for (const file of [LOCK, ...LEGACY_LOCKS]) { const held = readFile(file); if (held.exists) return held; }
  return { exists: false };
}
function tryTake(who) {
  if (LEGACY_LOCKS.some(file => fs.existsSync(file))) return false;
  try { fs.mkdirSync(path.dirname(LOCK), { recursive: true }); const fd = fs.openSync(LOCK, 'wx'); fs.writeSync(fd, who + ' ' + new Date().toISOString()); fs.closeSync(fd); return true; } catch (_) { return false; }
}
// Remove a stale lock without ever removing a fresh one that another waiter just took: move it aside (only one mover can win),
// check it is the lock we judged stale, and put it back (create-if-absent) if it is not.
function breakStale(held) {
  const aside = held.file + '.stale-' + process.pid + '-' + Date.now();
  try { fs.renameSync(held.file, aside); } catch (_) { return false; }
  let moved = null;
  try { moved = fs.readFileSync(aside, 'utf8'); } catch (_) { /* gone */ }
  const same = moved !== null && parseLock(moved, held.heldSince).heldSince === held.heldSince;
  if (!same && moved !== null) { try { const fd = fs.openSync(held.file, 'wx'); fs.writeSync(fd, moved); fs.closeSync(fd); } catch (_) { /* a newer lock exists already */ } }
  try { fs.unlinkSync(aside); } catch (_) { /* ignore */ }
  return same;
}
// Windows needs a shell only for .cmd/.bat launchers such as npx; a real program (node.exe, in a path with spaces) must not go through one.
function spawnCommand(command) {
  const env = { ...process.env, FTT_PW_LOCK_HELD: '1' };
  const needsShell = process.platform === 'win32' && /^(npx|npm|pnpm|yarn)$|\.(cmd|bat)$/i.test(command[0]);
  const quote = arg => (/[\s"]/.test(arg) ? '"' + arg.replace(/"/g, '\\"') + '"' : arg);
  return needsShell ? spawnSync(command.map(quote).join(' '), { stdio: 'inherit', shell: true, env }) : spawnSync(command[0], command.slice(1), { stdio: 'inherit', env });
}
async function acquire(who, { log = console.error } = {}) {
  for (;;) {
    if (tryTake(who)) return true;
    const held = blocker();
    if (held.exists && isStale({ heldSince: held.heldSince, playwrightRunning: playwrightRunning() })) {
      log(`Lock ${path.basename(held.file)} held by ${held.who} since ${new Date(held.heldSince).toISOString()} (over 45 minutes) and no Playwright process is running: treating it as stale and releasing it.`);
      breakStale(held);
      continue;
    }
    await sleep(POLL_MS);
  }
}
function release(who) {
  const held = read();
  if (!held.exists) return false;
  if (who && held.who !== who) { console.error(`The lock belongs to ${held.who}, not ${who}: left alone.`); return false; }
  try { fs.unlinkSync(LOCK); return true; } catch (_) { return false; }
}

module.exports = { isStale, parseLock, STALE_MS, acquire, release, breakStale, tryTake, LOCK, LEGACY_LOCKS };

if (require.main === module) {
  (async () => {
    const [cmd, who, ...rest] = process.argv.slice(2);
    if (cmd === 'acquire') { if (!who) throw new Error('give your session name'); await acquire(who); console.log('taken'); }
    else if (cmd === 'release') { console.log(release(who) ? 'released' : 'nothing released'); }
    else if (cmd === 'status') {
      const held = blocker();
      if (!held.exists) return console.log('free');
      const running = playwrightRunning();
      console.log(`${path.basename(held.file)} held by ${held.who} since ${new Date(held.heldSince).toISOString()}; Playwright running: ${running}; stale: ${isStale({ heldSince: held.heldSince, playwrightRunning: running })}`);
    } else if (cmd === 'run') {
      const command = rest[0] === '--' ? rest.slice(1) : rest;
      if (!who || !command.length) throw new Error('usage: run <who> -- <command...>');
      await acquire(who);
      // Auto-release: when the command ends, fails, or this wrapper is interrupted (Ctrl+C, closed window, kill).
      let released = false;
      const giveBack = () => { if (!released) { released = true; release(who); } };
      process.on('exit', giveBack);
      for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) process.on(signal, () => { giveBack(); process.exit(130); });
      let status = 1;
      try { status = spawnCommand(command).status ?? 1; } finally { giveBack(); }
      process.exit(status);
    } else throw new Error('usage: acquire <who> | release [<who>] | status | run <who> -- <command...>');
  })().catch(error => { console.error(error.message); process.exit(2); });
}
