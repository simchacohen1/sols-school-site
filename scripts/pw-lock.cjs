#!/usr/bin/env node
'use strict';
// The shared Playwright lock (one browser-test run at a time across every session on this machine).
//
//   node scripts/pw-lock.cjs acquire <who>      wait for the lock, then take it (prints "taken")
//   node scripts/pw-lock.cjs release [<who>]    give it back (only if it is yours when <who> is given)
//   node scripts/pw-lock.cjs status             who holds it, since when, and whether it looks stale
//   node scripts/pw-lock.cjs run <who> -- <command...>   acquire, run the command, release (also when it fails)
//
// Stale rule: a lock held for more than 45 minutes while NO Playwright process is running (no node running
// Playwright and no chrome-headless-shell) is stale. `acquire` then removes it and continues. This only deletes the lock FILE.
// It never stops a process. If a Playwright process is running the lock is never treated as stale, however old.
// The lock file is D:\GitHub\_pwtools\playwright.lock (override with FTT_PW_LOCK); its content is "<who> <ISO time>".
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const LOCK = process.env.FTT_PW_LOCK || path.join('D:\GitHub\_pwtools', 'playwright.lock');
const STALE_MS = 45 * 60 * 1000;
const POLL_MS = 20 * 1000;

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
function read() {
  try { return { ...parseLock(fs.readFileSync(LOCK, 'utf8'), fs.statSync(LOCK).mtimeMs), exists: true }; } catch (_) { return { exists: false }; }
}
function tryTake(who) {
  try { fs.mkdirSync(path.dirname(LOCK), { recursive: true }); const fd = fs.openSync(LOCK, 'wx'); fs.writeSync(fd, who + ' ' + new Date().toISOString()); fs.closeSync(fd); return true; } catch (_) { return false; }
}
async function acquire(who, { log = console.error } = {}) {
  for (;;) {
    if (tryTake(who)) return true;
    const held = read();
    if (held.exists && isStale({ heldSince: held.heldSince, playwrightRunning: playwrightRunning() })) {
      log(`Lock held by ${held.who} since ${new Date(held.heldSince).toISOString()} (over 45 minutes) and no Playwright process is running: treating it as stale and releasing it.`);
      try { fs.unlinkSync(LOCK); } catch (_) { /* someone else just took it */ }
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

module.exports = { isStale, parseLock, STALE_MS };

if (require.main === module) {
  (async () => {
    const [cmd, who, ...rest] = process.argv.slice(2);
    if (cmd === 'acquire') { if (!who) throw new Error('give your session name'); await acquire(who); console.log('taken'); }
    else if (cmd === 'release') { console.log(release(who) ? 'released' : 'nothing released'); }
    else if (cmd === 'status') {
      const held = read();
      if (!held.exists) return console.log('free');
      const running = playwrightRunning();
      console.log(`held by ${held.who} since ${new Date(held.heldSince).toISOString()}; Playwright running: ${running}; stale: ${isStale({ heldSince: held.heldSince, playwrightRunning: running })}`);
    } else if (cmd === 'run') {
      const command = rest[0] === '--' ? rest.slice(1) : rest;
      if (!who || !command.length) throw new Error('usage: run <who> -- <command...>');
      await acquire(who);
      let status = 1;
      try { status = spawnSync(command[0], command.slice(1), { stdio: 'inherit', shell: process.platform === 'win32' }).status ?? 1; } finally { release(who); }
      process.exit(status);
    } else throw new Error('usage: acquire <who> | release [<who>] | status | run <who> -- <command...>');
  })().catch(error => { console.error(error.message); process.exit(2); });
}
