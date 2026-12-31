import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { overlapsAtEverySize } from './helpers/overlap-detector';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { world, teacher, boy, core } = require('../tests/helpers/class-activities-world.cjs');

// Class Activities, Teacher approval (issue #1630): the real boy's page, teacher's page and activity frame, with the real server code on a
// pretend database. Fictional names, nothing leaves this computer. The staging run is e2e-staging/class-activities-approval.spec.ts.
const ROOT = path.join(__dirname, '..'), SITE = 'https://sols.test', APPS = 'https://apps.sols.tools';
const REAL = /^\/(class-activities\/|teacher-addons-core\.js|site-class\.js)/;
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const SAMPLE = fs.readFileSync(path.join(ROOT, 'e2e-staging/fixtures/class-activity-approval.html'), 'utf8');
let w: any, net: { down: boolean };

test.beforeEach(async () => {
  w = world(); w.clock.t = Date.now(); net = { down: false };
  w.id = (await w.run(teacher('both'), { action: 'upload', name: 'Yud Shvat', classIds: ['cA', 'cB'], html: SAMPLE })).id;
});

// One signed-in person. Everything he asks the server goes to the real handler as him, whatever the page says.
async function person(context: BrowserContext, who: any): Promise<Page> {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1366, height: 768 });
  const claims = JSON.stringify(who || {});
  const firebase = `(function(){var c=${claims},U=c.uid?{uid:c.uid,getIdToken:async()=>'x',getIdTokenResult:async()=>({claims:c})}:null;
    var A={currentUser:U,onAuthStateChanged:function(f){setTimeout(function(){f(U)});return function(){}}};
    function ref(p){return{once:async()=>({val:()=>JSON.parse(localStorage.getItem(p)||'null')}),set:async v=>localStorage.setItem(p,JSON.stringify(v)),on(){},off(){}}}
    var D=()=>({ref});D.ServerValue={TIMESTAMP:1};window.firebase={apps:[1],auth:()=>A,database:D};})();`;
  await page.route('**/*', async route => {
    const u = new URL(route.request().url()), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (u.origin === SITE) {
      if (u.pathname.endsWith('/firebase-app-compat.js')) return route.fulfill({ contentType: 'text/javascript', body: firebase });
      const file = path.join(ROOT, u.pathname);
      return REAL.test(u.pathname) && fs.existsSync(file) ? route.fulfill({ contentType: TYPES[path.extname(file)] || 'text/plain', body: fs.readFileSync(file) }) : route.fulfill({ contentType: 'text/javascript', body: '' });
    }
    if (u.origin === APPS) {
      const r = await core.serve({ id: u.pathname.split('/')[2], token: u.searchParams.get('t'), store: w.store, bucket: w.bucket, now: () => w.clock.t, fetchDest: 'iframe' });
      return route.fulfill({ status: r.status, headers: core.pageHeaders([SITE]), body: r.html ? r.html.toString() : 'no' });
    }
    if (u.pathname === '/classActivities') {
      if (net.down) return route.abort();
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      try { return await route.fulfill({ headers: cors, json: await w.run(who, route.request().postDataJSON()) }); }
      catch (e: any) { return route.fulfill({ status: e.code || 500, headers: cors, json: { error: e.message, reason: e.reason } }); }
    }
    return route.abort();
  });
  return page;
}
const inside = (p: Page) => p.frameLocator('iframe[sandbox]');
// One address for every class: no class in it.
const openBoy = async (p: Page) => { await p.goto(`${SITE}/class-activities/view.html?id=${w.id}`); };
const submit = async (p: Page, text: string) => { await inside(p).locator('#text').fill(text); await inside(p).locator('#send').click(); await expect(inside(p).locator('li', { hasText: text })).toBeVisible(); };
const shot = (p: Page, name: string) => p.screenshot({ path: test.info().outputPath(name + '.png') });

test('a boy sends two acts, his teacher approves one, and he sees it; another class sees nothing', async ({ browser }) => {
  const ctx = await Promise.all([0, 1, 2, 3].map(() => browser.newContext()));
  const avi = await person(ctx[0], boy('s1')), chaim = await person(ctx[1], boy('s3', 'cB')), tA = await person(ctx[2], teacher('tA')), tB = await person(ctx[3], teacher('tB'));
  await openBoy(avi); await openBoy(chaim);
  await expect(inside(avi).locator('#counts')).toHaveText('0 approved, 0 waiting, 0 sent back');
  await submit(avi, 'I helped my brother clean up'); await submit(avi, 'I shared my snack');
  await expect(inside(chaim).locator('#counts')).toHaveText('0 approved, 0 waiting, 0 sent back');
  await avi.reload();
  await expect(inside(avi).locator('#counts')).toHaveText('0 approved, 2 waiting, 0 sent back'); await shot(avi, '01-boy-two-waiting');

  await tA.goto(SITE + '/class-activities/approvals.html?class=cA');
  await expect(tA.locator('.item')).toHaveCount(2); await shot(tA, '02-teacher-waiting');
  await tA.locator('.item', { hasText: 'clean up' }).getByRole('button', { name: '✓ Approve' }).click();
  await expect(tA.locator('[data-tab=approved]')).toHaveText('Approved (1)'); await expect(tA.locator('.item')).toHaveCount(1);
  await avi.reload();
  await expect(inside(avi).locator('#counts')).toHaveText('1 approved, 1 waiting, 0 sent back');
  await expect(inside(avi).locator('li[data-status=approved]')).toContainText('clean up'); await shot(avi, '03-boy-one-approved');

  await tB.goto(SITE + '/class-activities/approvals.html?class=cA');
  await expect(tB.locator('.none')).toHaveText('Nothing is waiting for you.'); await expect(tB.locator('#cls option')).toHaveCount(1);
  expect((await tB.content()).includes('clean up')).toBe(false);
  for (const c of ctx) await c.close();
});

test('send back with a note, he corrects it, and the old words cannot be approved', async ({ browser }) => {
  const a = await browser.newContext(), b = await browser.newContext(), avi = await person(a, boy('s1')), t = await person(b, teacher('tA'));
  await openBoy(avi); await submit(avi, 'I helpd');
  await t.goto(SITE + '/class-activities/approvals.html?class=cA');
  await t.getByRole('button', { name: 'Send back' }).click();
  await t.locator('.back input').fill('Who did you help?'); await shot(t, '04-teacher-send-back');
  await t.locator('.back').getByRole('button', { name: 'Send back' }).click();
  await expect(t.locator('[data-tab=sent_back]')).toHaveText('Sent back (1)');
  await avi.reload(); await expect(inside(avi).locator('li')).toContainText('Who did you help?'); await shot(avi, '05-boy-sent-back');
  await inside(avi).getByRole('button', { name: 'Fix' }).click(); await submit(avi, 'I helped Zaidy');
  await t.reload(); await expect(t.locator('.item')).toContainText('He changed this one');
  await inside(avi).getByRole('button', { name: 'Fix' }).click(); await submit(avi, 'I helped Bubby'); // while the teacher still sees the words before
  await t.getByRole('button', { name: '✓ Approve' }).click();
  await expect(t.locator('#status')).toContainText('changed this entry'); await expect(t.locator('.item')).toContainText('I helped Bubby');
  await t.getByRole('button', { name: '✓ Approve' }).click(); await expect(t.locator('[data-tab=approved]')).toHaveText('Approved (1)');
  await t.locator('[data-tab=approved]').click(); await t.getByRole('button', { name: 'Undo' }).click(); await expect(t.locator('[data-tab=pending]')).toHaveText('Waiting (1)');
  await a.close(); await b.close();
});

test('no internet is never shown as an empty list; preview and locked send nothing', async ({ browser }) => {
  const a = await browser.newContext(), b = await browser.newContext(), avi = await person(a, boy('s1')), t = await person(b, teacher('tA'));
  await openBoy(avi); await submit(avi, 'I shared');
  net.down = true;
  await inside(avi).locator('#text').fill('Not sent'); await inside(avi).locator('#send').click();
  await expect(inside(avi).locator('#said')).toHaveText('Not sent: offline'); await expect(inside(avi).locator('li')).toHaveCount(1);
  net.down = false; await t.goto(SITE + '/class-activities/approvals.html?class=cA'); await expect(t.locator('.item')).toHaveCount(1);
  net.down = true; await t.locator('#cls').dispatchEvent('change');
  await expect(t.locator('#msg')).toContainText('could not be loaded'); await expect(t.locator('#app')).toBeHidden(); await shot(t, '06-teacher-could-not-load');
  net.down = false; await t.getByRole('button', { name: 'Try again' }).click(); await expect(t.locator('.item')).toHaveCount(1);
  await t.goto(`${SITE}/class-activities/view.html?id=${w.id}&class=cA`);
  await expect(inside(t).locator('#counts')).toContainText('Preview.'); await inside(t).locator('#text').fill('x'); await inside(t).locator('#send').click();
  await expect(inside(t).locator('#said')).toHaveText('Not sent: preview');
  await w.set('b3Games/workspaces/b3-2026/classes/cA/toolGrants/class-activities', false);
  await avi.reload(); await expect(avi.locator('#msg')).toContainText('locked');
  expect(Object.keys(w.node().cA[w.id].students.s1)).toHaveLength(1);
  await a.close(); await b.close();
});

test('a long list stays on one screen and nothing overlaps', async ({ context }) => {
  const list = Object.fromEntries([...Array(60)].map((_, i) => ['e' + i, { date: '2026-12-20', category: 'Helping at home', text: 'I helped with something kind '.repeat(1 + i % 8).trim(), status: 'pending', rev: 1 + i % 2, submittedAt: i + 1 }]));
  await w.set(`classActivityApprovals/b3-2026/cA/${w.id}/students/s1`, list);
  const t = await person(context, teacher('tA'));
  await t.goto(SITE + '/class-activities/approvals.html?class=cA');
  await expect(t.locator('.item')).toHaveCount(25); await shot(t, '07-teacher-long-list');
  expect(await t.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // The strip under the list is kept free for the site's Report a bug button (it once sat on the list's corner).
  expect(await t.evaluate(() => innerHeight - document.querySelector('#list')!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(40);
  await t.getByRole('button', { name: /Show more/ }).click(); await expect(t.locator('.item')).toHaveCount(50);
  await t.getByRole('button', { name: 'Send back' }).nth(1).click();
  expect(await overlapsAtEverySize(t)).toEqual([]);
});
