import { test, expect, type BrowserContext, type CDPSession, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCredentials } from './staging-common';
import { classAccess, signInFreshBoy, stagingDb } from './fresh-boys';
import { createRequire } from 'node:module';

// Student Screens, measured (owner, 27 Dec 2026: "Reconnecting" often, and old pictures that stay). It MEASURES and reports; it fails only when
// a tile shows an old picture as if it were live, or a boy does not come back by himself. Fictional boys, own temporary class, staging only.
//   gh workflow run staging-browser-tests.yml --ref <branch> -f branch=<branch> -f specs="student-screens-reliability.spec.ts" -f students=11
// Every boy's page carries a clock. Four times a second the teacher's page writes down, for every tile, how old the clock in the picture
// is and what the tile says. All pages run on one computer, so one clock times both ends; slow and broken lines are simulated on the boy's
// lesson connection only (what he sends waits in line, and what he gets waits too while the line is dead).
const SITE = String(process.env.FTT_RELY_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_RELY_PREVIEW must be a fun-torah-tools-staging address.');
const SHOTS = process.env.FTT_RELY_SHOTS || path.join('staging-results', 'rely-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const teacher = loadCredentials()?.adultAccounts.find((a: any) => a.role === 'teacher' && a.classId === 'TEST-ALEF') as any;
const made = process.env.FTT_RELY_BOYS ? JSON.parse(fs.readFileSync(process.env.FTT_RELY_BOYS, 'utf8')) : null;
const boys: { id: string; name: string; passcode: string }[] = made?.boys || [];
const CLASS = made?.classId || '';
if (CLASS && (!/^TEST-[A-Z0-9-]+$/.test(CLASS) || ['TEST-ALEF', 'TEST-BEIS'].includes(CLASS))) throw new Error('Use the temporary class only.');
test.skip(!SITE || !teacher?.email || boys.length < 6 || !process.env.ACCESS_TOKEN, 'NOT VERIFIED: needs FTT_RELY_PREVIEW, the staging credentials and 6 or more fictional boys (students=6 to 15).');
test.setTimeout(2400000);
test.describe.configure({ retries: 0 });
test.use({ actionTimeout: 60000 });
const contexts: BrowserContext[] = [];
test.beforeAll(async () => {
  const policy = createRequire(path.resolve('package.json'))('./arcade-open-policy.js'), open: Record<string, boolean> = {};
  for (const item of policy.ITEMS) if (!item.exempt) open[item.id] = true;
  await stagingDb('PUT', `${classAccess(CLASS)}/defaultOn`, open);
  await stagingDb('PUT', `b3Games/workspaces/b3-2026/classes/${CLASS}/toolGrants/class-activities`, true);   // Class Activities needs its own yes
});
test.afterAll(async () => { for (const c of contexts) await c.close().catch(() => undefined); });

function boyScript() {
  const w = window as any;
  if (window.top !== window) return;
  const net = () => { try { return JSON.parse(sessionStorage.getItem('__net') || '{}'); } catch { return {}; } };
  const dead = () => { const n = net(), s = Date.now() / 1000; return (n.deadUntil && Date.now() < n.deadUntil) || (n.onOff && s % 15 < 6); };
  const put = () => {
    if (!document.body) return;
    let i = document.getElementById('fttClock'); if (!i) { i = document.createElement('i'); i.id = 'fttClock'; i.hidden = true; document.body.appendChild(i); }
    i.setAttribute('data-where', location.pathname); i.setAttribute('data-at', String(Date.now()));
  };
  setInterval(() => { if (!w.__still) put(); }, 500); document.addEventListener('DOMContentLoaded', put);
  // Another tab in front of this one: hidden, exactly as the page would hear it.
  w.__away = (on: boolean) => { w.__hid = on; document.dispatchEvent(new Event('visibilitychange')); };
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => !!w.__hid });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (w.__hid ? 'hidden' : 'visible') });
  // How big each picture is when it leaves, and how much is sent in all.
  w.__tx = { bytes: 0, pictures: [], conns: 0 };
  const PC = w.RTCPeerConnection; w.RTCPeerConnection = new Proxy(PC, { construct(t, a) { w.__tx.conns += 1; return new t(...a); } });
  let api: any; Object.defineProperty(w, 'ClassPointerLiveMirrorStudent', { configurable: true, get: () => api, set: v => {
    const ask = v.ask; v.ask = (l: any, send: any, ...rest: any[]) => ask(l, send && ((m: any) => { const b = m.d?.byteLength ?? m.d?.length ?? 0; if (b > 30000) w.__tx.pictures.push({ at: Date.now(), kb: Math.round(b / 1000) }); return send(m); }), ...rest); api = v; } });
  const proto = RTCDataChannel.prototype as any, realSend = proto.send, buffered = Object.getOwnPropertyDescriptor(proto, 'bufferedAmount')!, onmsg = Object.getOwnPropertyDescriptor(proto, 'onmessage')!;
  const lines = new WeakMap<any, any>(), size = (d: any) => (typeof d === 'string' ? d.length : d.byteLength ?? d.size ?? 0);
  const lineOf = (c: any) => { let q = lines.get(c); if (!q) lines.set(c, q = { list: [], bytes: 0, busy: false }); return q; };
  proto.send = function (d: any) {
    w.__tx.bytes += size(d);
    const q = lineOf(this); if (!net().rate && !dead() && !q.list.length) return realSend.call(this, d);
    q.list.push(d instanceof ArrayBuffer ? d.slice(0) : ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d); q.bytes += size(d);
    if (q.busy) return; q.busy = true;
    const next = () => {
      if (!q.list.length || this.readyState !== 'open') { q.busy = false; q.list = []; q.bytes = 0; return; }
      if (dead()) { setTimeout(next, 100); return; }
      const x = q.list[0], rate = net().rate;
      setTimeout(() => { q.list.shift(); q.bytes -= size(x); try { realSend.call(this, x); } catch { /* closed */ } next(); }, rate ? size(x) / rate * 1000 : 0);
    };
    next();
  };
  Object.defineProperty(proto, 'bufferedAmount', { configurable: true, get() { return buffered.get!.call(this) + (lines.get(this)?.bytes || 0); } });
  Object.defineProperty(proto, 'onmessage', { configurable: true, get() { return onmsg.get!.call(this); }, set(fn: any) {
    const held: any[] = []; let timer: any = 0;
    onmsg.set!.call(this, fn && ((e: any) => { if (!dead() && !held.length) return fn(e); held.push(e); if (!timer) timer = setInterval(() => { if (dead()) return; clearInterval(timer); timer = 0; for (const x of held.splice(0)) fn(x); }, 100); }));
  } });
}
// On a teacher's page: one line for every tile, four times a second.
function watchScript() {
  const w = window as any; if (w.__watch) return; w.__watch = []; const pic: any = {};
  setInterval(() => {
    const now = Date.now(), row: any = { t: now, s: {} };
    for (const tile of Array.from(document.querySelectorAll('.board-tile'))) {
      const name = (tile.querySelector('.board-name')?.textContent || '').split(' · ')[0], tag = tile.querySelector('.board-held-tag') as HTMLElement | null;
      const large = document.querySelector('.board-mirror-large') as HTMLElement | null, inLarge = !tile.querySelector('.lm-root') && !!large?.offsetParent;
      const root = (Array.from((inLarge ? large! : tile).querySelectorAll('.lm-root')) as HTMLElement[]).filter(r => r.style.visibility !== 'hidden').pop();
      const doc = root?.querySelector('iframe')?.contentDocument, c = doc?.getElementById('fttClock'), at = Number(c?.getAttribute('data-at')) || 0;
      let fr = 0, cv = 0;
      try { for (const f of Array.from(doc?.querySelectorAll('iframe') || [])) { const d = (f as HTMLIFrameElement).contentDocument, x = d?.getElementById('actClock'); if (x) { fr = Number(x.textContent) || 0; const g = (d!.getElementById('game') as HTMLElement)?.style.backgroundImage || ''; if (g && pic[name]?.g !== g) pic[name] = { g, at: now }; cv = g ? pic[name].at : 0; } } } catch { /* moving */ }
      row.s[name] = [at ? now - at : -1, tag && !tag.hidden ? tag.textContent : '', c?.getAttribute('data-where') || '', fr ? now - fr : -1, cv ? now - cv : -1];
    }
    w.__watch.push(row);
  }, 250);
}
type Row = { t: number; s: Record<string, [number, string, string, number, number]> };
const pct = (v: number[], p: number) => (v.length ? Math.round(v.slice().sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))] / 100) / 10 : null);

test('how reliable are the Student Screens', async ({ browser }) => {
  const N = boys.length, report: any = { boys: N, problems: [] };
  const say = (k: string, v: any) => { report[k] = v; console.log('RELY ' + k + ' ' + JSON.stringify(v)); fs.writeFileSync(path.join(SHOTS, `reliability-${N}-boys.json`), JSON.stringify(report, null, 1)); };
  const bad = (x: string) => { report.problems.push(x); console.log('RELY PROBLEM ' + x); };
  const tc = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(tc); await tc.addInitScript(watchScript);
  let t = await tc.newPage(); t.on('dialog', d => d.accept().catch(() => undefined));
  await t.goto(SITE + '/?adminPage=1', { waitUntil: 'domcontentloaded' });
  await t.waitForFunction(() => !!(window as any).firebase?.auth, null, { timeout: 30000 });
  await t.evaluate(async ({ email, password }) => { await (window as any).firebase.auth().signInWithEmailAndPassword(email, password); }, { email: teacher.email, password: teacher.password });
  const call = (body: Record<string, unknown>) => t.evaluate(async b => {
    const token = await (window as any).firebase.auth().currentUser.getIdToken();
    const r = await fetch('https://us-central1-fun-torah-tools-staging.cloudfunctions.net/classActivities', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  }, body);
  const html = '<!doctype html><html><head><title>Rely</title></head><body style="font:20px sans-serif"><h1>Moving activity</h1><p id="actClock">0</p><canvas id="game" width="600" height="300"></canvas><script>const x=document.getElementById("game").getContext("2d");let n=0;setInterval(()=>{n++;document.getElementById("actClock").textContent=Date.now();x.fillStyle="#1d4ed8";x.fillRect(0,0,600,300);x.fillStyle="#fbbf24";for(let i=0;i<40;i++)x.fillRect((i*37+n*11)%600,(i*53)%280,24,16)},500)</script></body></html>';
  const up = await call({ action: 'upload', name: 'Rely activity', classIds: [CLASS], html });
  const activityId = up.data.id || up.data.activity?.id; expect(activityId, JSON.stringify(up)).toMatch(/^ad_/);
  const room = `${SITE}/class-pointer-prototype/classroom.html?dashboard=teacher&class=${CLASS}`;
  const teach = async (p: Page) => { await p.goto(room, { waitUntil: 'domcontentloaded' }); await expect.poll(() => p.evaluate(() => (window as any).ClassPointerBridge?.started?.()).catch(() => false), { timeout: 60000 }).toBe(true); };
  const cdp = new Map<Page, CDPSession>();
  const metric = async (p: Page) => { let s = cdp.get(p); if (!s) { s = await p.context().newCDPSession(p); await s.send('Performance.enable'); cdp.set(p, s); } const m = Object.fromEntries((await s.send('Performance.getMetrics')).metrics.map((x: any) => [x.name, x.value])); return { cpu: m.TaskDuration, heap: m.JSHeapUsedSize, at: m.Timestamp }; };
  try {
    await teach(t);
    let passes = 0; const pages: Page[] = [];
    for (const boy of boys) {
      const c = await browser.newContext({ viewport: { width: 1366, height: 768 } }); contexts.push(c); await c.addInitScript(boyScript);
      const p = await c.newPage(); pages.push(p); p.on('dialog', d => d.accept().catch(() => undefined));
      p.on('request', r => { if (r.method() === 'POST' && /"action":"joinIssue"/.test(r.postData() || '')) passes += 1; });
      await signInFreshBoy(p, SITE, made, boy);
    }
    await expect.poll(() => t.evaluate(() => (window as any).ClassPointerBridge?.presence?.().size || 0), { timeout: 240000 }).toBeGreaterThanOrEqual(N);
    const name = (i: number) => boys[i].name, set = (i: number, v: any) => pages[i].evaluate(x => sessionStorage.setItem('__net', JSON.stringify(x)), v);
    const rows = async (p: Page, from: number, to = Date.now()): Promise<Row[]> => p.evaluate(({ from, to }) => (window as any).__watch.filter((r: any) => r.t >= from && r.t <= to), { from, to });
    // p50 / p95 age, and how long a picture older than 6 seconds was on show with no word about it.
    const ages = (list: Row[], who: number[]) => {
      const a: number[] = [], f: number[] = [], c: number[] = []; let lie = 0, recon = 0, all = 0; const words: Record<string, number> = {}; const unsaid: any[] = [];   // [boy, when, how old, page in the picture]
      for (const r of list) for (const i of who) { const x = r.s[name(i)]; if (!x) continue; all++; if (x[0] >= 0) a.push(x[0]); if (x[3] >= 0) f.push(x[3]); if (x[4] >= 0) c.push(x[4]); if (/Reconnecting/.test(x[1])) recon++; if (x[0] > 6000 && !x[1]) { lie++; if (unsaid.length < 12) unsaid.push([i, r.t - list[0].t, x[0], x[2]]); } const k = x[1].replace(/\d+ (sec|min)/g, 'N $1'); if (k) words[k] = (words[k] || 0) + 1; }
      return { looks: all, p50: pct(a, .5), p95: pct(a, .95), worst: pct(a, 1), frameP50: pct(f, .5), frameP95: pct(f, .95), canvasP50: pct(c, .5), canvasP95: pct(c, .95), oldShownAsLiveSec: lie / 4, reconnectingSec: recon / 4, ...(lie ? { unsaid } : {}), words };
    };
    // Seconds from `from` until his tile shows a picture made after it (and of that page).
    const firstFresh = async (p: Page, i: number, from: number, where = '', ms = 60000) => { const end = Date.now() + ms;
      while (Date.now() < end) { const hit = await p.evaluate(({ who, from, where }) => { for (const r of (window as any).__watch) { const x = r.s[who]; if (r.t >= from && x && x[0] >= 0 && r.t - x[0] >= from && (!where || x[2] === where)) return r.t; } return 0; }, { who: name(i), from, where }); if (hit) return Math.round((hit - from) / 100) / 10; await p.waitForTimeout(250); } return null; };
    const load = async (label: string, ms: number) => {
      const all = [t, ...pages], a = await Promise.all(all.map(metric)), tx = await Promise.all(pages.map(p => p.evaluate(() => (window as any).__tx.bytes))), from = Date.now(); await t.waitForTimeout(ms);
      const b = await Promise.all(all.map(metric)), ty = await Promise.all(pages.map(p => p.evaluate(() => (window as any).__tx.bytes))), cpu = a.map((x, i) => (b[i].cpu - x.cpu) / (b[i].at - x.at) * 100), rate = ty.map((x, i) => (x - tx[i]) / ((Date.now() - from) / 1000) / 1000), avg = (v: number[]) => Math.round(v.reduce((x, y) => x + y, 0) / v.length * 10) / 10;
      say('load ' + label, { teacherCpuPct: avg([cpu[0]]), teacherHeapMB: Math.round(b[0].heap / 1e6), boyCpuPct: avg(cpu.slice(1)), boyHeapMB: Math.round(avg(b.slice(1).map(x => x.heap / 1e6))), boyKBps: avg(rate), allBoysKBps: avg([rate.reduce((x, y) => x + y, 0)]), machineLoad: os.loadavg()[0].toFixed(1), cores: os.cpus().length });
      return from;
    };
    const everyone = boys.map((_, i) => i);

    // ---- 1. What it costs, and how fresh it is, on a good line ----
    await t.waitForTimeout(5000); await load('screens closed', 15000);
    let from = Date.now(); await t.getByRole('button', { name: /^Student Screens/ }).click();
    const first = await Promise.all(everyone.map(i => firstFresh(t, i, from))); say('opening the grid, seconds to a fresh picture', first); expect(first.filter(x => x !== null).length, 'tiles that show a picture at all').toBe(N);
    await t.waitForTimeout(3000); from = await load('grid', 20000); say('grid', ages(await rows(t, from), everyone)); await t.screenshot({ path: path.join(SHOTS, '01-grid.png') });
    await t.locator('.board-tile', { hasText: name(0) }).click(); await t.waitForTimeout(3000); from = await load('one boy large', 15000); say('large', ages(await rows(t, from), [0]));
    await t.getByRole('button', { name: /Back to gallery/ }).click(); from = Date.now(); say('back to the grid, seconds to a fresh picture', await Promise.all(everyone.map(i => firstFresh(t, i, from))));
    await Promise.all(pages.map(p => p.evaluate(() => { (window as any).__still = true; }))); await t.waitForTimeout(2000); from = await load('boys who sit still', 20000);
    say('boys who sit still, words on tiles', ages(await rows(t, from), everyone).words); await Promise.all(pages.map(p => p.evaluate(() => { (window as any).__still = false; }))); await t.waitForTimeout(3000);   // (their clocks run again before anything is measured)

    // ---- 2. Everybody opens other pages, a few at a time, with an activity and big pages ----
    const cardOf = async (p: Page) => { await p.goto(SITE + '/class-activities/index.html', { waitUntil: 'domcontentloaded' }); await p.locator('#cards .card', { hasText: 'Rely activity' }).click({ timeout: 60000 }); await p.waitForURL(/view\.html/, { timeout: 60000 }); await expect(p.frameLocator('iframe').locator('#actClock')).not.toHaveText('0', { timeout: 45000 }); };
    const trip = async (where: string) => {
      const secs: (number | null)[] = [], begin = Date.now();
      for (let k = 0; k < N; k += 3) await Promise.all([k, k + 1, k + 2].filter(i => i < N).map(async i => {
        if (where === 'activity') { await cardOf(pages[i]); const at = Date.now(); secs[i] = await firstFresh(t, i, at, '/class-activities/view.html'); return; }
        const at = Date.now(); await pages[i].goto(SITE + where, { waitUntil: 'domcontentloaded' }).catch(() => undefined); const landed = await pages[i].evaluate(() => location.pathname); secs[i] = await firstFresh(t, i, at, landed);
      }));
      const got = secs.filter((x): x is number => x !== null).map(x => x * 1000), stay = ages(await rows(t, begin), everyone);
      say('page ' + where, { p50: pct(got, .5), p95: pct(got, .95), never: secs.filter(x => x === null).length, oldShownAsLiveSec: stay.oldShownAsLiveSec, reconnectingSec: stay.reconnectingSec, unsaid: stay.unsaid, words: stay.words });
      if (secs.includes(null)) bad(`${where}: ${secs.filter(x => x === null).length} tiles never showed the new page`);
      const sent = await Promise.all(pages.map(p => p.evaluate(() => (window as any).__tx.pictures.map((x: any) => x.kb)).catch(() => []))); say('picture sizes KB ' + where, sent.slice(0, 4));
      say('what the page is made of, KB ' + where, await pages[0].evaluate(() => {
        const kb = (x: number) => Math.round(x / 1000), html = document.documentElement.outerHTML, data = (x: string) => (x.match(/data:[a-z]+\/[^"')\s]+/g) || []).reduce((a, y) => a + y.length, 0);
        let css = ''; for (const f of Array.from(document.styleSheets)) try { for (const r of Array.from(f.cssRules)) css += r.cssText; } catch { /* other site */ }
        let hid = 0; const walk = (e: Element) => { for (const c of Array.from(e.children)) { if (getComputedStyle(c).display === 'none' && !/^(SCRIPT|STYLE|HEAD|LINK|META)$/.test(c.tagName)) hid += c.outerHTML.length; else walk(c); } }; if (document.body) walk(document.body);
        return { html: kb(html.length), picturesInHtml: kb(data(html)), scripts: kb(Array.from(document.scripts).reduce((a, x) => a + x.text.length, 0)), hiddenParts: kb(hid), css: kb(css.length), picturesInCss: kb(data(css)) };
      }).catch(() => null));
    };
    const before = passes;
    for (const where of ['/halacha/index.html', '/shorashim/revamp/index.html', '/record_pesukim/student.html', '/multiplayer/index.html', '/']) await trip(where);
    await trip('activity'); from = await load('everybody in a moving activity', 50000); say('activity', ages(await rows(t, from), everyone)); await t.screenshot({ path: path.join(SHOTS, '02-activity.png') });
    await trip('/'); say('passes asked for', { asked: passes - before, pagesOpened: N * 8 });

    // ---- 3. Slow and broken lines, on a big page and then home ----
    const lines: [number, string, any][] = [[1, '60 KB/s', { rate: 60000 }], [2, '20 KB/s', { rate: 20000 }], [3, '10 KB/s', { rate: 10000 }], [4, '6 s dead, 9 s good', { onOff: true }]];
    for (const [i, , v] of lines) await set(i, v);
    for (const where of ['/halacha/index.html', '/']) {
      from = Date.now(); const p0 = passes;
      await Promise.all(lines.map(([i]) => pages[i].goto(SITE + where, { waitUntil: 'domcontentloaded' })));
      if (where !== '/') { await t.waitForTimeout(12000); await t.screenshot({ path: path.join(SHOTS, '03-new-screen-coming.png') }); }
      const fresh = await Promise.all(lines.map(([i]) => firstFresh(t, i, from, where === '/' ? '/' : where, 100000)));
      await t.waitForTimeout(Math.max(0, 100000 - (Date.now() - from))); const list = await rows(t, from);
      for (const [k, [i, label]] of lines.entries()) { const conns = await pages[i].evaluate(() => (window as any).__tx).catch(() => null); say(`line ${label} ${where}`, { fresh: fresh[k], ...ages(list, [i]), connectionsMade: conns?.conns, sentKB: Math.round((conns?.bytes || 0) / 1000), pictures: conns?.pictures.length }); if (fresh[k] === null) bad(`line ${label} on ${where}: no picture in 100 seconds`); }
      say(`good lines meanwhile ${where}`, ages(list, everyone.filter(i => !lines.some(l => l[0] === i)))); say(`passes on slow lines ${where}`, passes - p0);
      // Something big on the page that was switched off is opened: seconds until its words are in his tile.
      if (where !== '/') say('a hidden part opened, seconds until it shows', await Promise.all([[4, 'on and off'], [1, '60 KB/s'], [2, '20 KB/s'], [3, '10 KB/s']].map(async ([i, label]: any) => {
        const words = await pages[i].evaluate(() => { for (const e of Array.from(document.body.querySelectorAll('div,section')) as HTMLElement[]) if (getComputedStyle(e).display === 'none' && e.innerHTML.length > 30000 && e.parentElement!.offsetParent !== null) { e.style.setProperty('display', 'block', 'important'); e.setAttribute('data-ftt-open', '1'); return e.innerText.replace(/\s+/g, '').length; } return 0; });
        const at = Date.now(); while (words && Date.now() - at < 60000) { const got = await t.evaluate(who => { for (const tile of Array.from(document.querySelectorAll('.board-tile'))) if ((tile.querySelector('.board-name')?.textContent || '').split(' · ')[0] === who) for (const r of Array.from(tile.querySelectorAll('.lm-root')) as HTMLElement[]) if (r.style.visibility !== 'hidden') return (r.querySelector('iframe')?.contentDocument?.querySelector<HTMLElement>('[data-ftt-open]')?.innerText || '').replace(/\s+/g, '').length; return 0; }, name(i)); if (got > words * .8) return [label, Math.round((Date.now() - at) / 100) / 10]; await t.waitForTimeout(100); }
        return [label, words ? 'never' : 'nothing hidden found', words];
      })));
      await t.screenshot({ path: path.join(SHOTS, `03-slow-lines${where === '/' ? '-home' : '-big-page'}.png`) });
    }
    for (const [i] of lines) await set(i, {});
    from = Date.now(); say('lines good again, seconds to a fresh picture', await Promise.all(lines.map(([i]) => firstFresh(t, i, from))));

    // ---- 4. The line dies and comes back ----
    for (const [i, secs] of [[0, 8], [2, 25], [5, 75]] as [number, number][]) {
      from = Date.now(); await set(i, { deadUntil: from + secs * 1000 }); await t.waitForTimeout(secs * 1000); const back = Date.now(), r = await firstFresh(t, i, back, '', 60000);
      say(`line dead for ${secs} s`, { secondsToFreshAfter: r, ...ages(await rows(t, from, back), [i]) }); if (r === null) bad(`dead for ${secs} s: he did not come back in a minute`);
    }
    // ---- 5. He looks at another tab for 40 seconds ----
    await pages[1].evaluate(() => (window as any).__away(true)); from = Date.now(); await t.waitForTimeout(40000); const looked = ages(await rows(t, from + 3000), [1]).words;
    await pages[1].evaluate(() => (window as any).__away(false)); say('another tab for 40 s', { words: looked, secondsToLiveAfter: await firstFresh(t, 1, Date.now()) });

    // ---- 6. A second teacher tab watches, then the lesson tab is refreshed ----
    const two = await tc.newPage(); two.on('dialog', d => d.accept().catch(() => undefined));
    await two.goto(room, { waitUntil: 'domcontentloaded' }); await expect.poll(() => two.evaluate(() => (window as any).ClassPointerTeacherTabs?.isCompanion?.()), { timeout: 60000 }).toBe(true); await two.waitForTimeout(4000);
    from = Date.now(); await expect(async () => { await two.getByRole('button', { name: /^Student Screens/ }).click(); await expect(two.locator('.board-tile')).toHaveCount(N, { timeout: 8000 }); }).toPass({ timeout: 90000 });
    say('second tab, seconds to a fresh picture', await Promise.all(everyone.map(i => firstFresh(two, i, from)))); await two.waitForTimeout(2000); from = await load('two teacher tabs', 15000); say('second tab', ages(await rows(two, from), everyone));
    from = Date.now(); await t.reload({ waitUntil: 'domcontentloaded' }); const again = await Promise.all(everyone.map(i => firstFresh(two, i, from, '', 90000)));
    say('lesson tab refreshed, second tab seconds to a fresh picture', again); say('lesson tab refreshed, second tab', ages(await rows(two, from), everyone)); if (again.includes(null)) bad(`after a refresh of the lesson tab ${again.filter(x => x === null).length} boys did not come back`);
    await two.screenshot({ path: path.join(SHOTS, '04-second-tab-after-refresh.png') });
    say('replay counters', await two.evaluate(() => (window as any).ClassPointerLiveMirror.stats().map((x: any) => ({ rebuilds: x.rebuilds, pending: x.pending, err: x.err }))));
  } finally {
    if (!t.isClosed()) await call({ action: 'delete', id: activityId }).catch(() => undefined);
  }
  const lies = Object.entries(report).filter(([, v]: any) => v?.oldShownAsLiveSec > 5).map(([k, v]: any) => `${k}: ${v.oldShownAsLiveSec} s`);
  for (const x of report['a hidden part opened, seconds until it shows'] || []) if (typeof x[1] !== 'number') bad('a hidden part he opened: ' + x.join(', '));
  if (lies.length) bad('an old picture was shown as live: ' + lies.join('; '));
  say('problems', report.problems); expect(report.problems).toEqual([]);
});
