import { test, expect, type Page, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { school, boy, teacher, core } = require('../tests/helpers/class-activities-campaign-world.cjs');

// The mivtza activity itself (issue #1683), on the real boy's page, with the real server code on a pretend school. Fictional boys only.
// The file is private and is never kept in this repository, so this runs only where it is given: MIVTZA_FILE=<path> (and on a computer, through scripts/pw-lock.cjs).
// Its server rules are tested everywhere by tests/class-activities-mivtza-acts.test.cjs.
const FILE = process.env.MIVTZA_FILE || '', ROOT = path.join(__dirname, '..'), SITE = 'https://sols.test', APPS = 'https://apps.sols.tools';
test.skip(!FILE, 'needs the private file');
const REAL = /^\/(class-activities\/|teacher-addons-core\.js|site-class\.js)/, TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const day = (back: number) => { const d = new Date(); const e = new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, 12); return `${e.getFullYear()}-${String(e.getMonth() + 1).padStart(2, '0')}-${String(e.getDate()).padStart(2, '0')}`; };
const idOf = (n: number | 'other', back = 0) => day(back).replace(/-/g, '') + '-' + (n === 'other' ? n : String(n).padStart(2, '0'));
let s: any, id: string, net: { down: boolean };
test.beforeEach(async () => { s = await school({ file: fs.readFileSync(FILE, 'utf8') }); id = await s.give(); net = { down: false }; });

async function person(context: BrowserContext, who: any, size = { width: 1366, height: 768 }): Promise<Page> {
  const page = await context.newPage(); await page.setViewportSize(size);
  const firebase = `(function(){var c=${JSON.stringify(who)},U={uid:c.uid,getIdToken:async()=>'x',getIdTokenResult:async()=>({claims:c})};var A={currentUser:U,onAuthStateChanged:function(f){setTimeout(function(){f(U)});return function(){}}};
    function ref(p){return{once:async()=>({val:()=>JSON.parse(localStorage.getItem(p)||'null')}),set:async v=>localStorage.setItem(p,JSON.stringify(v)),on(){},off(){}}}var D=()=>({ref});D.ServerValue={TIMESTAMP:1};window.firebase={apps:[1],auth:()=>A,database:D};})();`;
  await page.route('**/*', async route => {
    const u = new URL(route.request().url()), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (u.origin === SITE) {
      if (u.pathname.endsWith('/firebase-app-compat.js')) return route.fulfill({ contentType: 'text/javascript', body: firebase });
      const f = path.join(ROOT, u.pathname);
      return REAL.test(u.pathname) && fs.existsSync(f) ? route.fulfill({ contentType: TYPES[path.extname(f)] || 'text/plain', body: fs.readFileSync(f) }) : route.fulfill({ contentType: 'text/javascript', body: '' });
    }
    if (u.origin === APPS) { const r = await core.serve({ id: u.pathname.split('/')[2], token: u.searchParams.get('t'), store: s.w.store, bucket: s.w.bucket, fetchDest: 'iframe' }); return route.fulfill({ status: r.status, headers: core.pageHeaders([SITE]), body: r.html ? r.html.toString() : 'no' }); }
    if (u.pathname !== '/classActivities' || net.down) return route.abort();
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    try { return await route.fulfill({ headers: cors, json: await s.w.run(who, route.request().postDataJSON()) }); } catch (e: any) { return route.fulfill({ status: e.code || 500, headers: cors, json: { error: e.message, reason: e.reason } }); }
  });
  return page;
}
const inside = (p: Page) => p.frameLocator('iframe[sandbox]');
const open = async (p: Page) => { await p.goto(`${SITE}/class-activities/view.html?id=${id}`); await expect(inside(p).locator('#mineNum')).toHaveText(/^\d+$/); };
const mark = async (p: Page, act: string) => { await inside(p).getByRole('button', { name: act, exact: true }).click(); };
const shot = (p: Page, name: string) => p.screenshot({ path: test.info().outputPath(name + '.png') });
const seed = (b: string, n: number) => s.w.set(`classActivityApprovals/b3-2026/sec01/${id}/students/${b}`, Object.fromEntries(Array.from({ length: n }, (_, i) => ['old-' + i, { date: '2026-12-01', category: '', text: 'x', status: 'approved', rev: 1, submittedAt: 1 }])));

test('a boy marks acts on three days; nothing counts until his rebbi approves; once a day; Undo; sent back', async ({ browser }) => {
  const ari = await person(await browser.newContext(), boy('a0', 'sec01')), rebbi = await person(await browser.newContext(), teacher('r0'));
  await open(ari); const f = inside(ari), msg = f.locator('#msg');
  await expect(f.locator('.act')).toHaveCount(21); await expect(f.locator('#days button')).toHaveText([/^Today/, /^Yesterday/, /^Two days ago/]);
  expect(await f.locator('body').innerText()).not.toMatch(/\b20\d\d\b|January|December|\d+\/\d+/); await shot(ari, '01-start');
  await mark(ari, 'Helped a neighbor'); await expect(f.locator('#ask')).toBeHidden(); await expect(msg).toHaveText('Marked! It counts when your rebbi approves it. Your class is at 0 of 770.'); await expect(f.locator('#mineNum')).toHaveText('0');
  await f.locator('[data-act="20"]').click({ force: true }); await expect(msg).toHaveText('You marked this one already. You can do it again tomorrow.'); await expect(f.locator('#ask')).toBeHidden();
  await f.locator('[data-act=other]').click(); await expect(f.locator('#askTen')).toBeHidden(); await f.locator('#words').fill('abc'); await expect(f.locator('#yes')).toBeDisabled(); await f.locator('#words').fill('Fixed a toy for a friend'); await f.locator('#yes').click(); await expect(f.locator('.row', { hasText: 'Other: Fixed a toy' })).toBeVisible();
  await mark(ari, 'Welcomed a guest'); await expect(f.locator('#list .row')).toHaveCount(3); await shot(ari, '03-waiting');
  await f.getByRole('button', { name: 'Undo Welcomed a guest' }).click(); await expect(msg).toHaveText('Removed.'); await expect(f.locator('#list .row')).toHaveCount(2);
  await f.getByRole('button', { name: /^Two days ago/ }).click(); await expect(f.locator('#list')).toHaveText('Nothing yet. Tap an act to mark it.'); await mark(ari, 'Helped a neighbor'); await expect(f.locator('#list .row')).toHaveCount(1);
  expect(Object.keys(await s.w.get(`classActivityApprovals/b3-2026/sec01/${id}/students/a0`)).sort()).toEqual([idOf(20), idOf(20, 2), idOf('other')].sort());
  // His rebbi, on the ordinary approvals page.
  await rebbi.goto(SITE + '/class-activities/approvals.html'); await expect(rebbi.getByText('Helped a neighbor').first()).toBeVisible(); await shot(rebbi, '04-rebbi');
  await s.decide(id, 'sec01', 'a0', idOf(20), 'approve'); await s.decide(id, 'sec01', 'a0', idOf(20, 2), 'sendBack', undefined, 1, 'Who did you help?');
  await open(ari); await expect(f.locator('#mineNum')).toHaveText('1'); await expect(f.locator('#classNum')).toHaveText('1'); await expect(f.locator('#back')).toContainText('Who did you help?'); await shot(ari, '05-approved-and-sent-back');
  await f.getByRole('button', { name: 'Fix Helped a neighbor' }).click(); await f.locator('#words').fill('Mrs. Cohen with her bags'); await shot(ari, '06-fix'); await f.getByRole('button', { name: 'Yes, send it again' }).click(); await expect(f.locator('#back')).toBeHidden();
  expect((await s.w.get(`classActivityApprovals/b3-2026/sec01/${id}/students/a0/${idOf(20, 2)}`))).toMatchObject({ status: 'pending', rev: 2, text: 'Helped a neighbor: Mrs. Cohen with her bags' });
});

test('the 10-minute question: no act asks; an act that is named in the file asks, and only that one', async ({ browser }) => {
  const html = fs.readFileSync(FILE, 'utf8'), off = '<script type="application/json" id="mivtza-ten-minutes">[]</script>'; expect(html.split(off)).toHaveLength(2);
  const p = await person(await browser.newContext(), boy('a0', 'sec01')); await open(p); const f = inside(p);
  for (let n = 1; n <= 20; n++) { await f.locator(`[data-act="${n}"]`).click(); await expect(f.locator('#ask')).toBeHidden(); await expect(f.locator(`[data-act="${n}"]`)).toContainText('waiting'); }
  const rows: any[] = Object.values(await s.w.get(`classActivityApprovals/b3-2026/sec01/${id}/students/a0`)); expect(rows).toHaveLength(20); for (const r of rows) expect([r.status, r.category]).toEqual(['pending', '']);
  s = await school({ file: html.replace(off, () => off.replace('[]', '["Helped a neighbor","Other"]')) }); id = await s.give();
  const q = await person(await browser.newContext(), boy('a0', 'sec01')); await open(q); const g = inside(q), ask = g.getByText('Did you spend at least 10 minutes?'), rec = () => s.w.get(`classActivityApprovals/b3-2026/sec01/${id}/students/a0`);
  await g.locator('[data-act="20"]').click(); await expect(ask).toBeVisible(); await shot(q, '02-asks-when-named'); await g.getByRole('button', { name: 'Not yet' }).click(); expect(await rec()).toBeFalsy();
  await g.locator('[data-act="20"]').click(); await g.getByRole('button', { name: 'Yes, mark it' }).click(); await expect(g.locator('#msg')).toContainText('Marked!'); await mark(q, 'Delivered food'); await expect(g.locator('#list .row')).toHaveCount(2); await expect(ask).toBeHidden();
  await g.locator('[data-act=other]').click(); await expect(ask).toBeVisible(); await g.locator('#words').fill('Fixed a toy'); await g.locator('#yes').click(); await expect(g.locator('#list .row')).toHaveCount(3);
  const r = await rec(); expect([r[idOf(20)], r[idOf(16)], r[idOf('other')]].map((e: any) => [e.status, e.category])).toEqual([['pending', '10+ minutes'], ['pending', ''], ['pending', 'Other, 10+ minutes']]);
});

test('50 and 770 are told once, counting goes on, and no other boy is named', async ({ browser }) => {
  await seed('a0', 50); await seed('b0', 725); const p = await person(await browser.newContext(), boy('a0', 'sec01')); await open(p); const f = inside(p);
  await expect(f.locator('#party')).toContainText('You’re in the Grand Auction! Your class reached 770!'); await expect(f.locator('#classNum')).toHaveText('775'); expect(await f.locator('body').innerText()).not.toContain('Ben'); await shot(p, '07-goals');
  await f.getByRole('button', { name: 'Keep going!' }).click(); await mark(p, 'Delivered food'); await expect(f.locator('#msg')).toContainText('Marked!'); await s.decide(id, 'sec01', 'a0', idOf(16), 'approve'); await open(p); await expect(f.locator('#mineNum')).toHaveText('51'); await expect(f.locator('#classNum')).toHaveText('776'); await expect(f.locator('#party')).toBeHidden();
});

test('no internet: it says so and nothing looks marked; a boy in two classes; a teacher only looks', async ({ browser }) => {
  const p = await person(await browser.newContext(), boy('both', 'sec01')); await open(p); const f = inside(p); net.down = true; await mark(p, 'Delivered food');
  await expect(f.locator('#msg')).toHaveText('That didn’t save. Check your internet and try again.'); await expect(f.locator('#list .row')).toHaveCount(0); net.down = false;
  await mark(p, 'Delivered food'); await expect(f.locator('#list .row')).toHaveCount(1);
  const q = await person(await browser.newContext(), boy('both', 'sec02')); await open(q); await expect(inside(q).locator('[data-act="16"]')).toContainText('other class');
  const t = await person(await browser.newContext(), teacher('r0')); await t.goto(`${SITE}/class-activities/view.html?id=${id}&class=sec01`); await expect(inside(t).locator('#list')).toHaveText('Teacher preview: nothing can be marked.'); await expect(inside(t).locator('[data-act="1"]')).toBeDisabled();
});

test('it fits one laptop screen, and nothing overlaps or runs off at any size', async ({ browser }) => {
  for (const [name, size] of Object.entries({ laptop: { width: 1366, height: 768 }, small: { width: 1024, height: 600 }, tablet: { width: 820, height: 1180 }, phone: { width: 390, height: 844 } })) {
    const p = await person(await browser.newContext(), boy('a0', 'sec01'), size); await open(p); const f = inside(p); await expect(f.locator('.act')).toHaveCount(21);
    const r = await f.locator('body').evaluate(() => {
      const box = [...document.querySelectorAll('button,h1,h2,.bar,.head p')].filter(e => (e as HTMLElement).offsetParent && !e.closest('dialog')).map(e => ({ e, r: e.getBoundingClientRect() })), hit: string[] = [];
      for (const a of box) for (const b of box) if (a !== b && !a.e.contains(b.e) && !b.e.contains(a.e) && a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) hit.push(a.e.textContent + ' / ' + b.e.textContent);
      return { hit, wide: document.documentElement.scrollWidth > innerWidth, tall: document.documentElement.scrollHeight - innerHeight, cut: [...document.querySelectorAll('.act')].filter(e => e.scrollHeight > e.clientHeight + 1).length };
    });
    await shot(p, '08-' + name); expect.soft(r, name).toMatchObject({ hit: [], wide: false, cut: 0 }); if (name === 'laptop') expect.soft(r.tall).toBeLessThanOrEqual(0);
  }
});

test('opened by itself it is a demo that says so', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 }); await page.setContent(fs.readFileSync(FILE, 'utf8')); await expect(page.locator('#demo')).toContainText('Demo only. Nothing is saved.');
  await expect(page.locator('#mineNum')).toHaveText('37'); await expect(page.locator('#classNum')).toHaveText('412'); await page.getByRole('button', { name: 'Jump to 49 and 769' }).click(); await mark2(page); await expect(page.locator('#mineNum')).toHaveText('49');
  await page.getByRole('button', { name: 'Rebbi approves all waiting' }).click(); await expect(page.locator('#mineNum')).toHaveText('50'); await expect(page.locator('#party')).toBeVisible(); await shot(page, '09-demo');
});
async function mark2(page: Page) { await page.getByRole('button', { name: 'Helped a neighbor', exact: true }).click(); await expect(page.locator('#msg')).toContainText('Marked!'); }
