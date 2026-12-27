import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Student Screens: big switched-off parts of a boy's page are left out of the picture he sends (Halacha: 660 KB, 96% of it not on show).
// Real recorder, real replayer, one page: what the teacher sees must be the same as with everything sent, also when a part is switched on.
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough');
const HOST = 'https://sols.tools';

test('hidden parts are not sent, and are there the moment they are switched on', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(String(e)));
  await page.route(HOST + '/**', route => {
    const file = path.join(process.cwd(), new URL(route.request().url()).pathname);
    if (/\.(js|css)$/.test(file) && fs.existsSync(file)) return route.fulfill({ contentType: file.endsWith('.css') ? 'text/css' : 'text/javascript', body: fs.readFileSync(file) });
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><style>.tab{display:none}.tab.on{display:block}</style></head><body><h1>Boy</h1><div id="a" class="tab on">Chapter one</div><div id="b" class="tab"></div><div id="small" hidden><b>little</b></div><section id="tile" class="rr-block" style="position:fixed;right:0;bottom:0;width:300px;height:200px"></section></body></html>' });
  });
  await page.goto(HOST + '/boy.html');
  await page.evaluate(() => {
    const b = document.getElementById('b')!; let h = '<style>.from-hidden{color:rgb(1, 2, 3)}</style><canvas width="50" height="50"></canvas>';
    for (let i = 0; i < 3000; i++) h += `<p class="row">Hidden line ${i} ${Math.random()}</p>`;
    b.innerHTML = h; document.getElementById('a')!.classList.add('from-hidden');
  });
  await page.addScriptTag({ url: HOST + '/class-pointer-prototype/live-mirror-teacher.js' });
  await page.addScriptTag({ url: HOST + '/class-pointer-prototype/live-mirror-student.js' });
  await page.evaluate(async () => {
    const w = window as any, T = w.ClassPointerLiveMirror, m = { id: 'c1', studentId: 'c1' }; w.sent = []; w.seen = [];
    await T.preload(); T.attach(m, document.getElementById('tile'), false);
    w.doc = () => (Array.from(document.querySelectorAll('.lm-root')) as HTMLElement[]).filter(r => r.style.visibility !== 'hidden').pop()?.querySelector('iframe')?.contentDocument;
    // What the tile shows of part b, looked at all the time: it must never be on show and empty.
    setInterval(() => { const b = w.doc()?.getElementById('b'); if (b) w.seen.push([getComputedStyle(b).display, b.querySelectorAll('p').length]); }, 10);
    const keep = () => w.ClassPointerLiveMirrorStudent.ask('light', (x: any) => { if (x.d) w.sent.push(x.d.length); if (x.type === 'mirror-data') T.fromStudent(m, { ...x, d: x.d.buffer ? x.d.slice().buffer : x.d }); }, () => true);
    await keep(); setInterval(keep, 5000);
  });
  const look = () => page.evaluate(() => { const d = (window as any).doc(); return d && { one: d.getElementById('a')?.textContent, color: getComputedStyle(d.getElementById('a')!).color, hidden: d.querySelectorAll('#b p').length, canvases: d.querySelectorAll('canvas').length, small: d.querySelector('#small b')?.textContent }; });
  await expect.poll(look, { timeout: 15000 }).toEqual({ one: 'Chapter one', color: 'rgb(1, 2, 3)', hidden: 0, canvases: 1, small: 'little' });
  expect(await page.evaluate(() => Math.max(...(window as any).sent)), 'the picture is small').toBeLessThan(6000);

  // Changes inside the hidden part cost nothing and break nothing; changes on show still arrive.
  await page.evaluate(() => { const b = document.getElementById('b')!; b.querySelectorAll('p')[5].textContent = 'changed'; b.querySelectorAll('p')[6].remove(); b.insertAdjacentHTML('beforeend', '<p>added</p>'); document.getElementById('a')!.textContent = 'Chapter one, read'; });
  await expect.poll(async () => (await look())?.one, { timeout: 5000 }).toBe('Chapter one, read');
  expect((await look())!.hidden).toBe(0);

  // He opens it: all of it is there, as it is now, and it was never on show empty.
  const same = () => page.evaluate(() => { const d = (window as any).doc(), lines = (x: Document) => Array.from(x?.querySelectorAll('#b p') || []).map(p => p.textContent).join('|');   /* (the recorder writes a <style> in its own way, so only the lines are compared) */ return !!d && lines(d) === lines(document) && getComputedStyle(d.getElementById('b')!).display === 'block'; });
  await page.evaluate(() => { document.getElementById('a')!.classList.remove('on'); document.getElementById('b')!.classList.add('on'); });
  await expect.poll(same, { timeout: 8000 }).toBe(true);
  expect(await page.evaluate(() => (window as any).seen.filter((x: any) => x[0] === 'block' && !x[1]).length), 'never on show and empty').toBe(0);

  // And closed and opened again, after a change; and something moved out of a hidden part.
  await page.evaluate(() => { document.getElementById('b')!.classList.remove('on'); (window as any).ClassPointerLiveMirrorStudent.state(); });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { document.getElementById('b')!.querySelector('p')!.textContent = 'later'; document.getElementById('b')!.classList.add('on'); });
  await expect.poll(same, { timeout: 8000 }).toBe(true);
  expect(errors).toEqual([]);
});

test('something moved out of a hidden part shows', async ({ page }) => {
  await page.route(HOST + '/**', route => {
    const file = path.join(process.cwd(), new URL(route.request().url()).pathname);
    if (/\.(js|css)$/.test(file) && fs.existsSync(file)) return route.fulfill({ contentType: file.endsWith('.css') ? 'text/css' : 'text/javascript', body: fs.readFileSync(file) });
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><h1>Boy</h1><div id="b" style="display:none"></div><section id="tile" class="rr-block" style="width:300px;height:200px;position:relative"></section></body></html>' });
  });
  await page.goto(HOST + '/boy.html');
  await page.evaluate(() => { document.getElementById('b')!.innerHTML = '<div id="card"><b>Moved card</b></div>' + '<p>filler filler</p>'.repeat(3000); });
  await page.addScriptTag({ url: HOST + '/class-pointer-prototype/live-mirror-teacher.js' });
  await page.addScriptTag({ url: HOST + '/class-pointer-prototype/live-mirror-student.js' });
  await page.evaluate(async () => {
    const w = window as any, T = w.ClassPointerLiveMirror, m = { id: 'c1', studentId: 'c1' }; await T.preload(); T.attach(m, document.getElementById('tile'), false);
    const keep = () => w.ClassPointerLiveMirrorStudent.ask('light', (x: any) => { if (x.type === 'mirror-data') T.fromStudent(m, { ...x, d: x.d.buffer ? x.d.slice().buffer : x.d }); }, () => true); await keep(); setInterval(keep, 5000);
  });
  const shows = () => page.evaluate(() => (Array.from(document.querySelectorAll('.lm-root')) as HTMLElement[]).filter(r => r.style.visibility !== 'hidden').pop()?.querySelector('iframe')?.contentDocument?.body?.innerText || '');
  await expect.poll(shows, { timeout: 15000 }).toContain('Boy');
  await page.evaluate(() => { document.body.insertBefore(document.getElementById('card')!, document.body.firstChild); });
  await expect.poll(shows, { timeout: 8000 }).toContain('Moved card');
});
