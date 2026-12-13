import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCredentials } from './staging-common';
import { overlapsAtEverySize } from '../e2e/helpers/overlap-detector';

// Playground Tag / Manhunt: how far behind the other boys look, and how often a touch the catcher SEES fails to tag.
// Three fictional boys in this session's OWN temporary class (never TEST-ALEF / TEST-BEIS, never live) play real rounds:
// the catcher walks at the nearest boy he can tag (using what HIS screen shows), the others wander.
// Scenarios: Regular Tag on normal internet, Regular Tag with one boy on slow internet (?pglag adds 200 ms each way on his
// screen only), and Manhunt. The page records the numbers itself (?pgdebug=1, test only); this file adds them up and writes
// staging-results/playground-tag-sync/<label>.json, so the same test measures the site before and after the fix.
//   FTT_TAGSYNC_PREVIEW = the preview address, FTT_TAGSYNC_LABEL = before | after, FTT_STAGING_CREDENTIALS_FILE = the ignored credentials file.
const SITE = String(process.env.FTT_TAGSYNC_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TAGSYNC_PREVIEW must be a fun-torah-tools-staging address.');
const LABEL = (process.env.FTT_TAGSYNC_LABEL || (process.env.CI ? 'ci' : 'run')).replace(/[^a-z0-9-]/gi, '');
const PLAY_MS = Number(process.env.FTT_TAGSYNC_PLAY_MS || 90000);
// On GitHub the runner sets FTT_TAGSYNC_SHOTS to a folder it uploads; the numbers (<label>.json) go there with the screenshots.
const OUT = process.env.FTT_TAGSYNC_SHOTS || path.join('staging-results', 'playground-tag-sync');
fs.mkdirSync(OUT, { recursive: true });
const credentials = loadCredentials();
const alef = credentials?.studentAccounts.filter(s => s.classId === 'TEST-ALEF') || [];
const teacherAccount = credentials?.adultAccounts.find(a => a.role === 'teacher' && a.classId === 'TEST-ALEF');
const ownerAccount = credentials?.adultAccounts.find(a => a.role === 'owner');
const WS = 'b3-2026';
const DB = 'https://fun-torah-tools-staging-default-rtdb.firebaseio.com';
let CLASS = '';
let ownerToken = '';
async function getOwnerToken() {
  if (ownerToken) return ownerToken;
  const cfg = await (await fetch('https://fun-torah-tools-staging.web.app/staging/firebase-config.generated.js')).text();
  const key = JSON.parse(/Object\.freeze\((\{.*?\})\)/.exec(cfg)![1]).apiKey;
  const r: any = await (await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(key), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: (ownerAccount as any).email, password: (ownerAccount as any).password, returnSecureToken: true }) })).json();
  if (!r.idToken) throw new Error('could not sign in the staging owner to make the temporary class');
  ownerToken = r.idToken; return ownerToken;
}
const tempClass = (...args: string[]) => execFileSync('node', ['scripts/staging-test-class.mjs', ...args], { encoding: 'utf8', env: { ...process.env, FTT_STAGING_ID_TOKEN: ownerToken } }).trim().split(/\s+/).pop()!;

test.describe.configure({ mode: 'serial' });
test.setTimeout(20 * 60 * 1000);
test.skip(!SITE || alef.length < 3 || !teacherAccount || !ownerAccount, 'NOT VERIFIED: set FTT_TAGSYNC_PREVIEW and the fictional staging credentials to run this');

const contexts: BrowserContext[] = [];
const pageErrors: string[] = [];
let boys: Page[] = [];
async function newPage(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('pgViewPrefV1', '2d'); } catch (_) { /* 2D keeps three browsers on one computer fast */ }
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '#fttTeacherLessonOverlay,#fttShowTeacherLesson,#fttEmbeddedPointerStage,#fttReturnPointerBoard,#fttLessonWaiting,#fttShareShell,#fttActivityScreenShare{display:none!important}';
      document.head.appendChild(style);
    });
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(String(e && e.message || e)));
  page.on('dialog', d => d.accept().catch(() => undefined));
  return page;
}
async function signIn(page: Page, s: { name: string; passcode: string }) {
  await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#studentSignInBtn')).toBeVisible({ timeout: 30000 });
  await page.locator('#studentNameInput').fill(s.name);
  await page.locator('#classPinInput').fill(s.passcode);
  await page.locator('#studentSignInBtn').click();
  const pick = page.getByRole('button', { name: 'Temp Test ' + CLASS.slice(5) });
  await pick.or(page.locator('#studentBar:not(.hidden)')).first().waitFor({ timeout: 45000 });
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator('#studentBar')).toBeVisible({ timeout: 45000 });
}

test.beforeAll(async ({ browser }) => {
  await getOwnerToken();
  // The three fictional TEST-ALEF boys' ids, matched by name, so they can be put in the temporary class.
  const members: Record<string, any> = await (await fetch(`${DB}/b3Games/workspaces/${WS}/classes/TEST-ALEF/members.json?auth=${encodeURIComponent(ownerToken)}`)).json() || {};
  const ids = alef.slice(0, 3).map(s => Object.keys(members).find(id => (members[id]?.name || '').trim().toLowerCase() === s.name.trim().toLowerCase()) || '');
  if (ids.some(id => !id)) throw new Error('could not match the fictional boys to their ids');
  const slug = 'pg-tag-sync';
  try { tempClass('delete', 'TEST-' + slug.toUpperCase()); } catch (_) { /* nothing left over */ }
  CLASS = tempClass('create', '--name', slug, ...ids.flatMap(id => ['--student', id]), '--teacher', (teacherAccount as any).uid);
  for (let i = 0; i < 3; i++) { const p = await newPage(browser); await signIn(p, alef[i]); boys.push(p); }
});
test.afterAll(async () => {
  for (const c of contexts) await c.close().catch(() => undefined);
  if (CLASS) { try { tempClass('delete', CLASS); } catch (_) { console.error('Could not delete the temporary class ' + CLASS); } }
});

type Net = number | { lag: number; jitter: number };
const lagOf = (n: Net | undefined) => typeof n === 'object' ? n.lag : n || 0;
const jitterOf = (n: Net | undefined) => typeof n === 'object' ? n.jitter : 0;
async function open(page: Page, game: string, net: Net) {
  const q = (lagOf(net) ? '&pglag=' + lagOf(net) : '') + (jitterOf(net) ? '&pgjitter=' + jitterOf(net) : '');
  await page.goto(`${SITE}/multiplayer/playground.html?game=${game}&classId=${CLASS}&pgdebug=1${q}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#pgLobby')).toBeVisible({ timeout: 60000 });
}
async function startRoom(game: string, lags: Net[], playing: Page[]) {
  for (let i = 0; i < playing.length; i++) await open(playing[i], game, lags[i] || 0);
  const [host, ...others] = playing;
  await host.locator('#pgCreate').click();
  await expect(host.locator('#pgRoom')).toBeVisible({ timeout: 30000 });
  for (const o of others) {
    const join = o.locator('#pgRooms .pg-room').getByRole('button', { name: 'Join' });
    await expect(join).toBeVisible({ timeout: 40000 });
    await join.click();
    await expect(o.locator('#pgRoom')).toBeVisible({ timeout: 30000 });
  }
  await expect(host.locator('#pgStart')).toContainText(`${playing.length} players`, { timeout: 30000 });
  await host.locator('#pgStart').click();
  for (const b of playing) await expect(b.locator('#pgGame')).toBeVisible({ timeout: 30000 });
}
async function leaveAll() { for (const b of [...boys].reverse()) await b.goto('about:blank'); await boys[0].waitForTimeout(1500); }

// One boy's keyboard, driven from what his own screen shows.
async function drive(page: Page, seed: number, until: number) {
  let held: string[] = [], wander = { dx: 1, dy: 0, until: 0 }, lastD = 1e9, lastCheck = 0, nudge = 0, rnd = seed;
  const random = () => { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; };
  const setKeys = async (want: string[]) => {
    for (const k of held) if (!want.includes(k)) await page.keyboard.up(k);
    for (const k of want) if (!held.includes(k)) await page.keyboard.down(k);
    held = want;
  };
  while (Date.now() < until) {
    const s: any = await page.evaluate(() => (window as any).__pgDebug && (window as any).__pgDebug.state()).catch(() => null);
    if (!s || !s.inRound || s.over || s.phase === 'count') { await setKeys([]); await page.waitForTimeout(150); continue; }
    // Reverse Tag turns it around: everyone chases the boy who is IT, and IT runs.
    const chaser = s.mode === 'tag' ? s.it : s.mode === 'manhunt' ? s.tm === 's' : !s.it;
    let dx = 0, dy = 0;
    const targets = s.others.filter((o: any) => s.mode === 'tag' ? !o.it : s.mode === 'manhunt' ? o.tm === 'h' : o.it && s.t - (o.ia || 0) > 3000);
    if (chaser && targets.length && s.phase !== 'hide') {
      const tgt = targets.sort((a: any, b: any) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y))[0];
      dx = tgt.x - s.x; dy = tgt.y - s.y; const d = Math.hypot(dx, dy);
      if (Date.now() - lastCheck > 1500) { if (d > lastD - 0.4 && d > 1.5) nudge = Date.now() + 700; lastD = d; lastCheck = Date.now(); }
      if (Date.now() < nudge) { const t = dx; dx = -dy; dy = t; }   // stuck behind something: go around
    } else if (!chaser || s.mode === 'reverse') {
      if (Date.now() > wander.until) { const a = random() * Math.PI * 2; wander = { dx: Math.cos(a), dy: Math.sin(a), until: Date.now() + 700 + random() * 900 }; }
      dx = wander.dx; dy = wander.dy;
    }
    await setKeys([dx > 0.3 ? 'ArrowRight' : dx < -0.3 ? 'ArrowLeft' : '', dy > 0.3 ? 'ArrowDown' : dy < -0.3 ? 'ArrowUp' : ''].filter(Boolean));
    await page.waitForTimeout(90);
  }
  await setKeys([]);
}

// ---------- adding the numbers up ----------
const pct = (a: number[], q: number) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const mean = (a: number[]) => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length * 100) / 100 : null;
function posAt(track: number[][], t: number) {
  if (!track.length || t < track[0][0] || t > track[track.length - 1][0]) return null;
  let lo = 0, hi = track.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (track[m][0] <= t) lo = m; else hi = m; }
  const a = track[lo], b = track[hi], k = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]);
  return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}
// Smoothness: how fast each other boy moves ON THIS SCREEN between two samples (~90 ms apart). A real boy never goes faster
// than about 6.5 units a second, so a step faster than 12 units/s is a visible jump (a snap or a hard rubber-band back).
function smoothness(drawn: any[]) {
  const last = new Map<string, number[]>(), first = new Map<string, number>(), speeds: number[] = [];
  for (const [t, id, x, y] of drawn) {
    const p = last.get(id);
    if (!first.has(id)) first.set(id, t);
    // the first seconds of a round (countdown, everyone placed at the start) are left out
    if (p && t - first.get(id)! > 5000 && t - p[0] > 40 && t - p[0] < 400) speeds.push(Math.hypot(x - p[1], y - p[2]) / ((t - p[0]) / 1000));
    last.set(id, [t, x, y]);
  }
  const jumps = speeds.filter(v => v > 12).length, minutes = drawn.length ? (drawn[drawn.length - 1][0] - drawn[0][0]) / 60000 : 0;
  return { samples: speeds.length, visibleJumps: jumps, jumpsPerMinute: minutes ? Math.round(jumps / minutes * 10) / 10 : null, p99DrawnSpeed: pct(speeds, 0.99) && Math.round(pct(speeds, 0.99)! * 10) / 10 };
}
function summarize(name: string, nets: { id: string; lag: Net; net: any }[]) {
  const own = new Map(nets.map(n => [n.id, n.net.own as number[][]]));
  const perBoy = nets.map(n => {
    const errs: number[] = [];
    let best = { lagMs: 0, err: 1e9 };
    for (let tau = 0; tau <= 900; tau += 30) {
      const e: number[] = [];
      for (const [t, id, x, y] of n.net.drawn) { const p = posAt(own.get(id) || [], t - tau); if (p) e.push(Math.hypot(p[0] - x, p[1] - y)); }
      const m = mean(e); if (m != null && m < best.err) best = { lagMs: tau, err: m };
    }
    for (const [t, id, x, y] of n.net.drawn) { const p = posAt(own.get(id) || [], t); if (p) errs.push(Math.hypot(p[0] - x, p[1] - y)); }
    const playS = n.net.own.length ? (n.net.own[n.net.own.length - 1][0] - n.net.own[0][0]) / 1000 : 0;
    return {
      boy: n.id.slice(0, 4) + '…', slowInternetMs: lagOf(n.lag), jitterMs: jitterOf(n.lag), othersLookSmooth: smoothness(n.net.drawn),
      updateDelayMs: { median: pct(n.net.delays, 0.5), p90: pct(n.net.delays, 0.9), samples: n.net.delays.length },
      othersDrawnOffBy: { meanUnits: mean(errs), p90Units: pct(errs, 0.9) && Math.round(pct(errs, 0.9)! * 100) / 100, looksBehindMs: best.lagMs },
      positionWritesPerSecond: playS ? Math.round(n.net.sends / playS * 10) / 10 : null,
      claims: { sent: n.net.claimsSent, accepted: n.net.claimsOk, refused: n.net.claimsNo },
    };
  });
  const touches = nets.flatMap(n => (n.net.touches as any[]).filter(t => t.ok !== null).map(t => ({ ...t, by: n.id })));
  const failed = touches.filter(t => !t.ok);
  return {
    scenario: name, boys: perBoy, itHandoffs: nets.reduce((a, n) => a + (n.net.handoffs || 0), 0),
    visibleTouches: touches.length, tagged: touches.length - failed.length, failed: failed.length,
    failRate: touches.length ? Math.round(failed.length / touches.length * 1000) / 10 + '%' : 'n/a',
    msFromTouchToTag: { median: pct(touches.filter(t => t.ok).map(t => t.ms), 0.5), p90: pct(touches.filter(t => t.ok).map(t => t.ms), 0.9) },
    touches: touches.map(t => ({ ok: t.ok, ms: t.ms, by: String(t.by).slice(0, 4) + '…' })),
  };
}
async function play(name: string, game: string, lags: Net[], checkLayout = false, count = 3) {
  const playing = boys.slice(0, count);
  await startRoom(game, lags, playing);
  // wait for the countdown (and Manhunt's hiding time) to pass
  await boys[0].waitForFunction(() => { const s = (window as any).__pgDebug?.state(); return s && s.inRound && s.phase === 'play'; }, null, { timeout: 40000 });
  const until = Date.now() + PLAY_MS;
  await Promise.all(playing.map((b, i) => drive(b, 1000 + i * 77, until)));
  const nets = [];
  for (let i = 0; i < playing.length; i++) {
    const r: any = await playing[i].evaluate(() => { const d = (window as any).__pgDebug; return { id: d.state().me, net: JSON.parse(JSON.stringify(d.net)) }; });
    nets.push({ id: r.id, lag: lags[i] || 0, net: r.net });
  }
  for (let i = 0; i < playing.length; i++) await playing[i].screenshot({ path: path.join(OUT, `${LABEL}-${name}-boy${i + 1}${lagOf(lags[i]) ? '-slow-internet' : ''}.png`) });
  // The game's top bar (with the new Internet dot) must not sit on anything, at the laptop, small laptop and Chromebook sizes.
  const layout = checkLayout ? await overlapsAtEverySize(boys[2]) : null;
  if (checkLayout) await boys[2].setViewportSize({ width: 1100, height: 800 });
  await leaveAll();
  return { ...summarize(name, nets), layoutProblems: layout };
}

const results: any[] = [];
test('Regular Tag, everyone on normal internet', async () => {
  results.push(await play('tag-normal', 'tag', [0, 0, 0]));
});
test('Regular Tag, one boy on slow internet (+200 ms each way)', async () => {
  results.push(await play('tag-one-slow', 'tag', [0, 0, 200]));
});
test('Manhunt, everyone on normal internet', async () => {
  results.push(await play('manhunt-normal', 'manhunt', [0, 0, 0]));
});
test('Manhunt, one boy on slow internet (+200 ms each way)', async () => {
  results.push(await play('manhunt-one-slow', 'manhunt', [0, 0, 200]));
});
// Like real boys at home: one on a slow, uneven connection (300 ms each way plus up to 150 ms of jitter), one on normal internet.
test('Regular Tag at home: one boy on slow jittery internet, one on normal internet', async () => {
  results.push(await play('tag-home-jitter', 'tag', [0, { lag: 300, jitter: 150 }], false, 2));
});
test('Reverse Tag, one boy on slow internet: IT still changes hands, and the top bar fits at every size', async () => {
  const r = await play('reverse-one-slow', 'reverse', [0, 0, 200], true);
  results.push(r);
  expect(r.itHandoffs).toBeGreaterThan(0);
  expect(r.layoutProblems).toEqual([]);
});
test('write the numbers', async () => {
  const file = path.join(OUT, `${LABEL}.json`);
  fs.writeFileSync(file, JSON.stringify({ label: LABEL, site: SITE, playMsPerScenario: PLAY_MS, at: new Date().toISOString(), results, pageErrors }, null, 2));
  console.log(JSON.stringify(results, null, 2));
  expect(pageErrors).toEqual([]);
});
