import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// White tiles on Student Screens during a Class Activity (24 Dec 2026: 5 of 11 tiles). The boy's page sends a fresh picture of itself now
// and then, and that picture always holds an EMPTY activity frame: the activity must send its own picture again right after it.
// This runs the real recorder and the real replay in a browser, with a small made-up game in a sandboxed frame. No account and no class is used.
// The fresh picture comes every 3 seconds here instead of every 45.
//   FTT_TILES_PREVIEW = the staging preview address (the "Staging browser tests" workflow sets it)
const SITE = String(process.env.FTT_TILES_PREVIEW || '').replace(/\/$/, '');
if (SITE && !/^https:\/\/fun-torah-tools-staging(--[a-z0-9-]+)?\.web\.app$/.test(SITE)) throw new Error('FTT_TILES_PREVIEW must be a fun-torah-tools-staging address.');
test.skip(!SITE, 'NOT VERIFIED: needs FTT_TILES_PREVIEW.');
test.setTimeout(120000);
const SHOTS = process.env.FTT_TILES_SHOTS || path.join('staging-results', 'white-tile-shots');
fs.mkdirSync(SHOTS, { recursive: true });

const DIR = path.join(__dirname, '..', 'class-pointer-prototype');
const quick = (file: string) => {
  const src = fs.readFileSync(path.join(DIR, file), 'utf8'), out = src.replace(/CHECKOUT_MS=45000/, 'CHECKOUT_MS=3000');
  expect(out, file + ' still has the 45 second refresh').not.toBe(src);
  return out;
};
const game = (moving: boolean) => `<!doctype html><html><head><script src="/class-pointer-prototype/vendor/rrweb.umd.min.js"></script><script>${quick('live-mirror-frame.js')}</script></head>
<body style="margin:0;background:#fff;font:20px sans-serif"><b id="t">GAME-MARK</b><br><canvas id="c" width="600" height="300"></canvas><script>
const x=document.getElementById('c').getContext('2d');let n=0;
function draw(){x.fillStyle='#1d4ed8';x.fillRect(0,0,600,300);x.fillStyle='#fbbf24';for(let i=0;i<8;i++)x.fillRect(10+i*73,20,60,24);x.fillRect(250+(n%20)*5,260,100,16)}
draw();${moving ? "setInterval(()=>{n++;draw();document.getElementById('t').textContent='GAME-MARK '+n},250)" : ''}
</script></body></html>`;

async function longestBlank(boy: Page, teacher: Page, moving: boolean, name: string) {
  const html = (body: string) => ({ status: 200, contentType: 'text/html', body });
  await boy.route('**/__tile-game', r => r.fulfill(html(game(moving))));
  await boy.route('**/__tile-boy', r => r.fulfill(html(`<!doctype html><body style="margin:0"><p id="clock">0</p><iframe sandbox="allow-scripts" src="/__tile-game" style="width:700px;height:400px;border:0;background:#fff"></iframe>
<script>delete window.CompressionStream;let k=0;setInterval(()=>{document.getElementById('clock').textContent=String(++k)},400)</script><script src="/class-pointer-prototype/live-mirror-student.js"></script>`)));
  await boy.route('**/live-mirror-student.js*', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: quick('live-mirror-student.js') }));
  await teacher.route('**/__tile-teacher', r => r.fulfill(html(`<!doctype html><body style="margin:0"><div id="host" style="position:relative;width:640px;height:360px;background:#fff"></div><script src="/class-pointer-prototype/live-mirror-teacher.js"></script>`)));
  await teacher.goto(SITE + '/__tile-teacher');
  await teacher.evaluate(() => {
    const w = window as any, m = { id: 'conn-1', studentId: 'fictional-boy', name: 'Fictional Boy' };
    w.__m = m; w.ClassPointerLiveMirror.attach(m, document.getElementById('host'), false);
    const good = () => Array.from(document.querySelectorAll<HTMLElement>('.lm-root')).some(root => {
      if (root.style.visibility !== 'visible') return false;
      const doc = root.querySelector('iframe')?.contentDocument, inner = doc?.querySelector('iframe')?.contentDocument;
      const c = inner?.querySelector('canvas') as HTMLElement | null | undefined;
      // The game's picture is there AND has its real size (a canvas in a replay without scripts is 0 wide by itself).
      const box = c?.getBoundingClientRect();
      return !!c && !!c.style.backgroundImage && Math.round(box!.width) === 600 && Math.round(box!.height) === 300 && /GAME-MARK/.test(inner?.body?.textContent || '');
    });
    w.__seen = { first: 0, blankSince: 0, longest: 0, samples: 0, blanks: 0 };
    setInterval(() => {
      const z = w.__seen, now = performance.now(), ok = good();
      if (!z.first) { if (ok) z.first = now; return; }
      z.samples++;
      if (ok) z.blankSince = 0; else { z.blanks++; z.blankSince = z.blankSince || now; z.longest = Math.max(z.longest, now - z.blankSince); }
    }, 50);
  });
  let chain: Promise<unknown> = Promise.resolve();
  await boy.exposeFunction('__toTeacher', (text: string) => { chain = chain.then(() => teacher.evaluate(x => { const w = window as any; w.ClassPointerLiveMirror.fromStudent(w.__m, JSON.parse(x)); }, text)).catch(() => undefined); });
  await boy.goto(SITE + '/__tile-boy');
  await boy.evaluate(() => { const w = window as any, ask = () => w.ClassPointerLiveMirrorStudent.ask('light', (m: any) => w.__toTeacher(JSON.stringify(m)), () => true); ask(); setInterval(ask, 4000); });
  await expect.poll(() => teacher.evaluate(() => (window as any).__seen.first), { timeout: 30000, message: 'the tile shows the game at first' }).toBeGreaterThan(0);
  await teacher.waitForTimeout(16000);
  const seen = await teacher.evaluate(() => (window as any).__seen);
  const rebuilds = await teacher.evaluate(() => (window as any).ClassPointerLiveMirror.stats()[0].rebuilds);
  await boy.screenshot({ path: path.join(SHOTS, name + '-1-boy.png') });
  await teacher.screenshot({ path: path.join(SHOTS, name + '-2-teacher-tile.png') });
  console.log(`${name}: ${rebuilds} fresh pictures, ${seen.blanks} of ${seen.samples} looks were white, longest ${Math.round(seen.longest)} ms`);
  expect(rebuilds, 'fresh pictures came during the test').toBeGreaterThanOrEqual(4);
  return seen.longest as number;
}

for (const moving of [false, true]) {
  test(`the tile keeps showing the ${moving ? 'moving game' : 'game that is standing still'} when the boy's page sends a fresh picture of itself`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 800, height: 520 } });
    try {
      const longest = await longestBlank(await context.newPage(), await context.newPage(), moving, moving ? 'moving' : 'still');
      expect(longest, 'the tile was never white for longer than a blink (ms)').toBeLessThanOrEqual(400);
    } finally { await context.close(); }
  });
}
