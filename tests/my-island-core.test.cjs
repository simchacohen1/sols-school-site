const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../backend/functions/my-island-core.cjs');
const layout = require('../my-island/island-layout.js');
const prize = require('../backend/functions/rewards-purchase-core.cjs');
const policy = require('../arcade-open-policy.js');

const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const NOW = Date.parse('2026-12-13T20:00:00Z');

// A tiny in-memory Realtime Database with transaction semantics.
function memStore(initial) {
  const data = JSON.parse(JSON.stringify(initial || {}));
  const parts = p => p.split('/').filter(Boolean);
  const get = p => { let n = data; for (const k of parts(p)) { if (n == null || typeof n !== 'object') return null; n = n[k]; } return n === undefined ? null : JSON.parse(JSON.stringify(n)); };
  const put = (p, v) => {
    const ks = parts(p); let n = data;
    for (const k of ks.slice(0, -1)) { if (!n[k] || typeof n[k] !== 'object') n[k] = {}; n = n[k]; }
    const clean = v => { if (v === null || v === undefined) return undefined; if (typeof v !== 'object' || Array.isArray(v)) return v; const o = {}; for (const [k, x] of Object.entries(v)) { const c = clean(x); if (c !== undefined) o[k] = c; } return Object.keys(o).length ? o : undefined; };
    const c = clean(v); if (c === undefined) delete n[ks[ks.length - 1]]; else n[ks[ks.length - 1]] = c;
  };
  const store = {
    data, failApply: false,
    get: async p => get(p),
    set: async (p, v) => put(p, v),
    update: async (p, v) => { for (const [k, x] of Object.entries(v)) put(p + '/' + k, x); },
    tx: async (p, fn) => {
      if (store.failApply && p.startsWith('myIsland/islands/') && get(p)?.pending && Object.keys(get(p).pending).length && store.chargedOnce) throw new Error('maxretry');
      // Like Firebase on a cold start: the first call may see null before the real value is read.
      if (store.coldStart && fn(null) === undefined) return { committed: false, snapshot: { val: () => get(p) } };
      const next = fn(get(p));
      if (next === undefined) return { committed: false, snapshot: { val: () => get(p) } };
      // Like Firebase: a blank (undefined) or NaN anywhere in the saved value is an error, never quietly dropped.
      const blank = (v, at) => { if (v === undefined || Number.isNaN(v)) throw new Error('Data returned contains ' + v + ' in ' + at); if (v && typeof v === 'object') for (const k of Object.keys(v)) blank(v[k], at + '.' + k); };
      blank(next, p);
      put(p, next);
      if (p.startsWith('studentRewards/students/')) store.chargedOnce = true;
      return { committed: true, snapshot: { val: () => get(p) } };
    }
  };
  return store;
}
const world = (balance, island) => memStore({ studentRewards: { students: { s1: { rewardBalance: balance, name: 'Test' } } }, myIsland: island ? { islands: { s1: island } } : {} });
const ctx = (pid, extra) => ({ studentId: 's1', b3StudentId: 'b1', purchaseId: pid, nowMs: NOW, ...(extra || {}) });
const balance = s => s.data.studentRewards.students.s1.rewardBalance;

test('the page and the server use the same island layout file', () => {
  assert.equal(read('backend/functions/my-island-layout.cjs'), read('my-island/island-layout.js'));
  assert.equal(read('backend/functions-staging/my-island-layout.cjs'), read('my-island/island-layout.js'));
  assert.equal(read('backend/functions-staging/my-island-core.cjs'), read('backend/functions/my-island-core.cjs'));
});

test('land steps fill the whole grid once, with no tile twice', () => {
  const all = [layout.START, ...layout.LAND_STEPS].flat().map(t => t.join(','));
  assert.equal(new Set(all).size, all.length);
  assert.equal(all.length, layout.COLS * layout.ROWS);
  assert.equal(Object.keys(layout.tilesFor(0)).length, 12);
  assert.equal(Object.keys(layout.tilesFor(99)).length, 70);
});

test('My Island is closed by default like every other tool', () => {
  assert.ok(policy.isKnown('my-island'));
  assert.equal(policy.evaluate(undefined, 'my-island', NOW).open, false);
  assert.equal(policy.evaluate({ itemAccess: {} }, 'my-island', NOW).open, false);
});

const coins = s => s.data.myIsland.islands?.s1?.coins || 0;
// An island whose Beis Chabad is finished (level 3): every item, land step and upgrade is open.
const DONE = { bc: { itemId: 'beis-chabad', level: 3, boughtAt: 1 } };
// Plenty of every resource, so the coin tests stay about coins (resources have their own tests below).
const PLENTY = () => ({ kinds: ['wood', 'stone', 'fish'], have: { wood: 99, stone: 99, fish: 99, wheat: 99, wool: 99 }, day: layout.dayNumber(NOW) });
const open = c => ({ coins: c, items: { ...DONE }, res: PLENTY() });

// ---------- island coins: the exchange (the only step that touches points) ----------
test('trading points for island coins: points off, coins on at the rate, one history line', async () => {
  const s = world(100);
  const r = await core.exchange(s, ctx('x1'), { points: 20 });
  assert.equal(r.ok, true);
  assert.equal(r.coins, 200, 'default rate: 1 point = 10 coins');
  assert.equal(balance(s), 80);
  assert.equal(coins(s), 200);
  assert.equal(s.data.studentRewards.students.s1.pendingCharges, undefined, 'marker cleared');
  assert.equal(s.data.myIsland.islands.s1.pending, undefined, 'reservation cleared');
  const h = s.data.studentRewards.myIslandSpendsByStudent.s1.x1;
  assert.equal(h.reason, 'Island coins (+200 coins)');
  assert.equal(h.amount, -20);
  assert.equal(h.cost, 20);
  assert.equal(h.coins, 200);
  assert.equal(h.source, 'my-island');
  assert.equal(h.balanceAfter, 80);
});

test('the coin rate is the owner\'s setting, checked before saving', async () => {
  const s = world(100);
  await assert.rejects(core.saveSettings(s, { email: 'owner' }, { coinsPerPoint: 0 }), e => e.code === 400);
  await assert.rejects(core.saveSettings(s, { email: 'owner' }, { coinsPerPoint: 1001 }), e => e.code === 400);
  await core.saveSettings(s, { email: 'owner' }, { coinsPerPoint: 25 });
  assert.equal((await core.readSettings(s)).coinsPerPoint, 25);
  const r = await core.exchange(s, ctx('x1'), { points: 4 });
  assert.equal(r.coins, 100);
  assert.equal((await core.load(s, { studentId: 's1' })).coinsPerPoint, 25);
  assert.equal((await core.ownerCatalog(s)).settings.coinsPerPoint, 25);
});

test('exchange never below zero: too few points changes nothing and says how many more', async () => {
  const s = world(15);
  await assert.rejects(core.exchange(s, ctx('x1'), { points: 20 }), e => e.code === 402 && e.need === 5);
  assert.equal(balance(s), 15);
  assert.equal(coins(s), 0);
  assert.equal(s.data.studentRewards.students.s1.pendingCharges, undefined);
  assert.equal(s.data.myIsland.islands?.s1?.pending, undefined);
  assert.equal(s.data.studentRewards.myIslandSpendsByStudent, undefined, 'no history line');
});

test('exchange amounts: whole points from 1 to the limit only', async () => {
  const s = world(10000);
  for (const points of [0, -5, core.MAX_EXCHANGE_POINTS + 1, 'abc'])
    await assert.rejects(core.exchange(s, ctx('x' + points), { points }), e => e.code === 400, String(points));
  assert.equal(balance(s), 10000);
});

test('the same exchange sent twice is charged once', async () => {
  const s = world(100);
  await core.exchange(s, ctx('x1'), { points: 10 });
  const again = await core.exchange(s, ctx('x1'), { points: 10 });
  assert.equal(again.repeated, true);
  assert.equal(balance(s), 90);
  assert.equal(coins(s), 100);
});

test('another exchange still going through blocks a second one (two tabs)', async () => {
  const s = world(100, { pending: { other: { kind: 'coins', at: NOW - 1000 } } });
  await assert.rejects(core.exchange(s, ctx('x1'), { points: 10 }), e => e.code === 409);
  assert.equal(balance(s), 100);
});

test('if saving the coins fails after the charge, the points are given back and no history line is left', async () => {
  const s = world(100);
  s.failApply = true;
  await assert.rejects(core.exchange(s, ctx('x1'), { points: 10 }), e => e.code === 409);
  assert.equal(balance(s), 100);
  assert.equal(coins(s), 0);
  assert.equal(s.data.studentRewards.students.s1.pendingCharges, undefined);
  assert.equal(s.data.studentRewards.myIslandSpendsByStudent, undefined);
});

test('only the trade and the coin return touch points; coin spending never does', () => {
  const src = read('backend/functions/my-island-core.cjs');
  const spendSrc = src.slice(src.indexOf('async function spend('), src.indexOf('// Place, move or put away'));
  assert.doesNotMatch(spendSrc, /rewardBalance|charge\(|refund\(|studentPath/);
  for (const f of ['backend/functions/my-island.js', 'backend/functions-staging/my-island.js']) {
    const actions = [...read(f).matchAll(/action === '([a-z-]+)'/g)].map(m => m[1]).sort();
    assert.deepEqual([...new Set(actions)], ['avatar', 'avatar-buy', 'classmates', 'coin-info', 'collect', 'exchange', 'land', 'load', 'market-buy', 'owner-catalog', 'owner-picture', 'owner-save', 'owner-settings', 'place', 'return-coins', 'trade', 'upgrade', 'visit', 'buy'].sort(), f);
  }
});

// ---------- spending coins ----------
test('buying a building takes its price in island coins, never points, and puts it in his things', async () => {
  const s = world(100, open(2000));
  const r = await core.spend(s, ctx('p1'), { kind: 'buy', itemId: 'bakery' });
  assert.equal(r.ok, true);
  assert.equal(r.cost, 1500);
  assert.equal(r.coins, 500);
  assert.equal(coins(s), 500);
  assert.equal(balance(s), 100, 'points untouched');
  assert.equal(s.data.myIsland.islands.s1.items.p1.itemId, 'bakery');
  assert.equal(s.data.myIsland.islands.s1.log.p1.currency, 'coins');
  assert.equal(s.data.studentRewards.myIslandSpendsByStudent, undefined, 'coin spends are not point history');
  assert.equal(s.data.studentRewards.students.s1.pendingCharges, undefined);
});

test('never below zero coins: too few coins changes nothing and says how many more he needs', async () => {
  const s = world(1000, open(1000));
  await assert.rejects(core.spend(s, ctx('p1'), { kind: 'buy', itemId: 'bakery' }), e => e.code === 402 && e.need === 500);
  assert.equal(coins(s), 1000);
  assert.deepEqual(Object.keys(s.data.myIsland.islands.s1.items), ['bc']);
  const empty = world(1000);
  await assert.rejects(core.spend(empty, ctx('p1'), { kind: 'buy', itemId: 'house' }), e => e.code === 402 && e.need === 400);
});

test('a one-per-island building cannot be bought again; houses and trees can', async () => {
  const s = world(0, open(10000));
  await core.spend(s, ctx('p1'), { kind: 'buy', itemId: 'bakery' });
  await assert.rejects(core.spend(s, ctx('p2'), { kind: 'buy', itemId: 'bakery' }), e => e.code === 409);
  assert.equal(coins(s), 8500);
  await core.spend(s, ctx('p3'), { kind: 'buy', itemId: 'house' });
  await core.spend(s, ctx('p4'), { kind: 'buy', itemId: 'house' });
  await core.spend(s, ctx('p5'), { kind: 'buy', itemId: 'tree' });
  await core.spend(s, ctx('p6'), { kind: 'buy', itemId: 'tree' });
  assert.equal(coins(s), 8500 - 800 - 400);
});

test('the same purchase sent twice is charged once', async () => {
  const s = world(0, { coins: 5000 });
  await core.spend(s, ctx('p1'), { kind: 'land' });
  const again = await core.spend(s, ctx('p1'), { kind: 'land' });
  assert.equal(again.repeated, true);
  assert.equal(coins(s), 4800);
  assert.equal(s.data.myIsland.islands.s1.land, 1);
});

test('upgrades go one level at a time, each costing its own price, and stop at the top level', async () => {
  const s = world(0, open(10000));
  await core.spend(s, ctx('b'), { kind: 'buy', itemId: 'bakery' });
  const u1 = await core.spend(s, ctx('u1'), { kind: 'upgrade', instanceId: 'b' });
  assert.equal(u1.cost, 2200); assert.equal(u1.toLevel, 2);
  const u2 = await core.spend(s, ctx('u2'), { kind: 'upgrade', instanceId: 'b' });
  assert.equal(u2.cost, 3000); assert.equal(u2.toLevel, 3);
  await assert.rejects(core.spend(s, ctx('u3'), { kind: 'upgrade', instanceId: 'b' }), e => e.code === 409);
  assert.equal(coins(s), 10000 - 1500 - 2200 - 3000);
});

test('land grows step by step with rising prices, up to the last step', async () => {
  const s = world(0, open(50000));
  const prices = [];
  for (let i = 0; i < 6; i++) prices.push((await core.spend(s, ctx('l' + i), { kind: 'land' })).cost);
  assert.deepEqual(prices, [200, 300, 500, 1800, 2400, 3000]);
  await assert.rejects(core.spend(s, ctx('l7'), { kind: 'land' }), e => e.code === 409);
  assert.equal(s.data.myIsland.islands.s1.land, 6);
});

test('repair: a stale exchange with no coins added is refunded; one that was applied is kept', async () => {
  const s = world(100, { coins: 600, log: { kept: { kind: 'coins', itemId: 'coins', itemName: 'Island coins', points: 60, coins: 600, cost: 60, at: NOW - 600000 } } });
  s.data.studentRewards.students.s1.pendingCharges = {
    lost: { kind: 'my-island', cost: 40, at: NOW - 600000 },
    kept: { kind: 'my-island', cost: 60, at: NOW - 600000 },
    fresh: { kind: 'my-island', cost: 10, at: NOW - 1000 },
    prize: { rewardId: 'x', cost: 5, at: NOW - 600000 },
    goal: { kind: 'class-reward', cost: 7, at: NOW - 600000 }
  };
  const r = await core.repair(s, 's1', NOW);
  assert.equal(r.refunded, 40);
  assert.equal(balance(s), 140);
  assert.equal(coins(s), 600);
  assert.deepEqual(Object.keys(s.data.studentRewards.students.s1.pendingCharges).sort(), ['fresh', 'goal', 'prize']);
});

test('Prize Store repair never refunds a My Island charge', async () => {
  const s = world(0, { coins: 600, log: { k: { kind: 'coins', at: NOW } } });
  s.data.studentRewards.students.s1.pendingCharges = { k: { kind: 'my-island', cost: 60, at: NOW - 600000 } };
  await prize.repair(s, 's1', NOW);
  assert.equal(balance(s), 0);
  assert.ok(s.data.studentRewards.students.s1.pendingCharges.k);
});

test('placing: only on his own land, never on top of something, and it is free', async () => {
  const s = world(0, { coins: 5000 });
  await core.spend(s, ctx('h'), { kind: 'buy', itemId: 'house' });
  await core.spend(s, ctx('t'), { kind: 'buy', itemId: 'tree' });
  const before = coins(s);
  await assert.rejects(core.place(s, ctx(), { instanceId: 'h', x: 0, y: 0 }), /water/);
  await assert.rejects(core.place(s, ctx(), { instanceId: 'h', x: 6, y: 2 }), /water/, 'a 2 x 2 building half on water');
  await core.place(s, ctx(), { instanceId: 'h', x: 3, y: 2 });
  // The house covers 3..4 x 2..3: a tree on any of those four tiles is refused, next to it is fine.
  for (const [x, y] of [[3, 2], [4, 2], [3, 3], [4, 3]])
    await assert.rejects(core.place(s, ctx(), { instanceId: 't', x, y }), /already there/, `${x},${y}`);
  await core.place(s, ctx(), { instanceId: 't', x: 5, y: 2 });
  // A building whose 2 x 2 would overlap the tree is refused too.
  await assert.rejects(core.place(s, ctx(), { instanceId: 'h', x: 4, y: 2 }), /already there/);
  const moved = await core.place(s, ctx(), { instanceId: 'h', away: true });
  assert.equal(moved.island.items.h.x, undefined);
  await assert.rejects(core.place(s, ctx(), { instanceId: 'nope', x: 3, y: 3 }));
  assert.equal(coins(s), before);
});

test('owner items: checked before saving, then appear in the shop without a code change', async () => {
  const s = world(0);
  assert.throws(() => core.cleanItem({ id: 'Bad Id', name: 'x', category: 'buildings', picture: 'starter:house', levels: [{ price: 5 }] }));
  assert.throws(() => core.cleanItem({ id: 'swing', name: 'Swing', category: 'details', picture: 'starter:tree', levels: [{ price: 0 }] }));
  assert.throws(() => core.cleanItem({ id: 'swing', name: 'Swing', category: 'details', picture: 'javascript:alert(1)', levels: [{ price: 5 }] }));
  assert.throws(() => core.cleanItem({ id: 'swing', name: 'Swing', category: 'land', picture: 'starter:tree', levels: [{ price: 5 }] }));
  const pic = 'https://firebasestorage.googleapis.com/v0/b/b3-games.firebasestorage.app/o/myIsland%2Fitems%2Fa.webp?alt=media&token=t';
  await core.saveItem(s, { email: 'owner' }, { id: 'swing', name: 'Swing set', category: 'details', picture: pic, levels: [{ price: 40 }, { price: 60 }], order: 50 });
  await core.saveItem(s, { email: 'owner' }, { id: 'bakery', name: 'Bakery', category: 'buildings', picture: 'starter:bakery', levels: [{ price: 150 }] });
  const shop = await core.load(s, { studentId: 's1' });
  const swing = shop.catalog.find(i => i.id === 'swing');
  assert.equal(swing.levels[1].price, 60);
  assert.equal(swing.multi, true);
  assert.equal(shop.catalog.find(i => i.id === 'bakery').levels[0].price, 150, 'a saved item replaces its starter default');
  await core.saveItem(s, { email: 'owner' }, { ...swing, hidden: true });
  assert.equal((await core.load(s, { studentId: 's1' })).catalog.some(i => i.id === 'swing'), false, 'hidden items leave the shop');
});

test('a broken catalog record is left out, never shown half-made', () => {
  const c = core.mergeCatalog({ junk: { name: 'x' }, house: { name: '' } });
  assert.equal(c.junk, undefined);
  assert.equal(c.house.name, 'House');
});

test('a refused or failed exchange leaves no history line', async () => {
  const s = world(5);
  await assert.rejects(core.exchange(s, ctx('p1'), { points: 10 }));
  const f = world(300); f.failApply = true;
  await assert.rejects(core.exchange(f, ctx('p2'), { points: 10 }));
  assert.equal(s.data.studentRewards.myIslandSpendsByStudent, undefined);
  assert.equal(f.data.studentRewards.myIslandSpendsByStudent, undefined);
});

test('if the history line could not be saved, repair writes it later from the island log', async () => {
  const s = world(100, { coins: 600, log: { k: { kind: 'coins', itemId: 'coins', itemName: 'Island coins', points: 60, coins: 600, cost: 60, at: NOW - 600000 } } });
  s.data.studentRewards.students.s1.pendingCharges = { k: { kind: 'my-island', cost: 60, at: NOW - 600000 } };
  await core.repair(s, 's1', NOW);
  const h = s.data.studentRewards.myIslandSpendsByStudent.s1.k;
  assert.equal(h.reason, 'Island coins (+600 coins)');
  assert.equal(h.amount, -60);
  assert.equal(balance(s), 100, 'kept, not refunded');
  assert.equal(s.data.studentRewards.students.s1.pendingCharges, undefined);
});

test('boys and teachers see My Island lines: server history, boy page, teacher page and teacher load all read them', () => {
  for (const f of ['backend/functions/student-rewards-auto-award.js', 'backend/functions-staging/student-rewards-auto-award.js']) {
    const src = read(f);
    assert.match(src, /myIslandSpendsByStudent\/\$\{studentId\}/, f);
    assert.match(src, /source:"my-island"/, f);
  }
  for (const f of ['backend/functions/rewards-teacher-core.cjs', 'backend/functions-staging/rewards-teacher-core.cjs'])
    assert.match(read(f), /'classRewardContributionsByStudent','myIslandSpendsByStudent'/, f);
  const boy = read('student-rewards/student.js');
  assert.match(boy, /'my-island':'My Island coins'/);
  assert.match(boy, /src==='my-island'/);
  const teacher = read('student-rewards/teacher.js');
  assert.match(teacher, /OWNER_OPTIONAL_PATHS=\["myIslandSpendsByStudent"\]/);
  assert.match(teacher, /source:"my-island"/);
  assert.match(teacher, /kind:"My Island"/);
});

test('teacher load includes each boy\'s My Island spends', async () => {
  const src = read('backend/functions/rewards-teacher-core.cjs');
  assert.match(src, /myIslandSpendsByStudent:\{\}/);
});

test('My Island fits one screen under anything above it (staging banner, teacher bar): column layout, island and shop take the rest', () => {
  const css = read('my-island/island.css');
  assert.match(css, /body\{display:flex;flex-direction:column\}/);
  assert.match(css, /\.top\{height:var\(--top\);flex:none;/);
  assert.match(css, /\.layout\{display:flex;flex:1;min-height:0\}/, 'no fixed 100vh height that pushes the bottom off the screen');
  assert.doesNotMatch(css, /calc\(100vh - var\(--top\)\)/);
  assert.match(read('my-island/island.js'), /new ResizeObserver\(/, 'the island redraws when its area changes size');
});

test('myIslandAction caps its instances (cost safety, like teacherLabs), live and staging copies', () => {
  for (const f of ['backend/functions/my-island.js', 'backend/functions-staging/my-island.js'])
    assert.match(read(f), /onRequest\(\{ region: 'us-central1', maxInstances: 10,/, f);
});

test('Prize Store: Island coins card shows only while My Island is open, asks first, and the trade runs on the server', () => {
  const boy = read('student-rewards/student.js');
  assert.match(boy, /if\(!ic\.open\)return '';/, 'hidden while My Island is closed');
  assert.match(boy, /myIslandApi\('coin-info'\)/);
  const trade = boy.slice(boy.indexOf('async function tradeForCoins'), boy.indexOf('async function classRewardsApi'));
  assert.ok(trade.indexOf('askYesNo(') > 0 && trade.indexOf('askYesNo(') < trade.indexOf("myIslandApi('exchange'"), 'asks before trading');
  assert.match(trade, /the free coins cannot/);
  assert.match(boy, /tab:\/\^Rewards\$\/\.test\(new URLSearchParams\(location\.search\)\.get\('tab'\)/, 'My Island links straight to the Prize Store');
});

test('the island page shows coins (not points) and links to the Prize Store for more', () => {
  const html = read('my-island/index.html'), js = read('my-island/island.js');
  assert.match(html, /🪙<\/span> <b id="points">…<\/b> coins/);
  assert.match(html, /href="\.\.\/student-rewards\/student\.html\?tab=Rewards"/);
  assert.doesNotMatch(js, /⭐/);
  assert.match(read('my-island/add-item.html'), /api\('owner-settings'/);
});

test('real art: every starter picture has its WebP files, the 3 Beis Chabad pictures are the straight-menorah ones, and buildings take 2 x 2 tiles', () => {
  const art = read('my-island/starter-art.js');
  const names = [...new Set([...art.matchAll(/\[([^\]]+)\]/g)].flatMap(m => [...m[1].matchAll(/'([a-z0-9-]+)'/g)].map(x => x[1])))];
  assert.equal(names.length, 13, 'all 13 pictures are mapped');
  for (const n of names) for (const dir of ['my-island/art/', 'my-island/art/thumb/'])
    assert.ok(fs.statSync(path.join(__dirname, '..', dir + n + '.webp')).size > 1000, dir + n);
  for (const item of layout.STARTER_CATALOG) assert.match(art, new RegExp(`'?${item.picture.replace('starter:', '')}'?:`), item.id);
  // The straight-menorah versions replaced the first ones (they are wider at level 1: the menorah stands upright).
  const bc = fs.statSync(path.join(__dirname, '..', 'my-island/art/beis-chabad-1.webp')).size;
  assert.ok(bc > 1000);
  assert.equal(layout.sizeOf({ category: 'buildings' }), 2);
  assert.equal(layout.sizeOf({ category: 'details' }), 1);
  assert.deepEqual(layout.footprint(3, 2, 2).sort(), ['3,2', '3,3', '4,2', '4,3']);
  assert.equal(layout.STARTER_CATALOG.find(i => i.id === 'tree').levels.length, 2, 'tree: small, then big');
  assert.ok(layout.STARTER_CATALOG.find(i => i.id === 'flower-bed'));
  // The page draws the grass tile and sorts things by depth.
  const js = read('my-island/island.js');
  assert.match(js, /class="grass/);
  assert.match(js, /z-index:' \+ L\.thingZ\(it\.x, it\.y, s\)/);
});

// ---------- the goal: grow the Beis Chabad ----------
test('the goal: families first, the Beis Chabad stays hidden until 20 people, then each level opens land, items and upgrades', async () => {
  const s = world(0, { coins: 100000, res: PLENTY() });
  const buy = (id, pid) => core.spend(s, ctx(pid), { kind: 'buy', itemId: id });
  const isl = () => s.data.myIsland.islands.s1;
  const noBc = e => !/Beis Chabad/.test(e.message);
  assert.equal(layout.islandLevel(isl()), 1);
  assert.equal(layout.currentGoal(isl()).title, 'Bring families to your island');
  assert.equal(layout.currentGoal(isl()).step, 1); assert.equal(layout.currentGoal(isl()).steps, 5);
  assert.equal(layout.beisChabadOpen(isl()), false);
  // Before 20 people: the server refuses the Beis Chabad, and no other refusal names it.
  await assert.rejects(buy('beis-chabad', 'bc0'), e => e.code === 409 && /needs 20 people/.test(e.message));
  await assert.rejects(buy('bakery', 'b0'), e => e.code === 409 && /island level 2/.test(e.message) && noBc(e));
  await assert.rejects(buy('flower-bed', 'f0'), e => e.code === 409 && /island level 2/.test(e.message) && noBc(e));
  // Island level 1 has 4 land steps: room for 5 Houses and the Beis Chabad.
  for (const pid of ['l1', 'l2', 'l3', 'l4']) await core.spend(s, ctx(pid), { kind: 'land' });
  await assert.rejects(core.spend(s, ctx('l5'), { kind: 'land' }), e => /More land opens later/.test(e.message) && noBc(e));
  await buy('house', 'h1');
  assert.equal(layout.population(isl()), 4);
  await assert.rejects(core.spend(s, ctx('hu'), { kind: 'upgrade', instanceId: 'h1' }), e => /island level 2/.test(e.message) && noBc(e));
  await buy('house', 'h2');
  let g = layout.currentGoal(isl());
  assert.equal(g.title, 'Grow to 20 people'); assert.equal(g.step, 2); assert.equal(g.beisChabad, false);
  assert.deepEqual(g.needs.map(n => [n.label, n.have, n.count, n.done]), [['20 people live here', 8, 20, false]]);
  await buy('house', 'h3'); await buy('house', 'h4');
  await assert.rejects(buy('beis-chabad', 'bc1'), e => /needs 20 people/.test(e.message));
  await buy('house', 'h5');
  // 20 people: the Beis Chabad opens and building it is the goal.
  assert.equal(layout.population(isl()), 20);
  assert.equal(layout.beisChabadOpen(isl()), true);
  g = layout.currentGoal(isl());
  assert.deepEqual([g.title, g.step, g.done, g.beisChabad], ['Build your Beis Chabad', 3, true, true]);
  await buy('beis-chabad', 'bc');
  // Island level 2: Bakery, Flower bed, land step 5, upgrades to level 2.
  assert.equal(layout.islandLevel(isl()), 2);
  assert.deepEqual(layout.currentGoal(isl()).needs.map(n => [n.label, n.have, n.done]), [['a Bakery', 0, false], ['24 people', 20, false]]);
  await assert.rejects(core.spend(s, ctx('bcu0'), { kind: 'upgrade', instanceId: 'bc' }), e => /First you need a Bakery and 24 people/.test(e.message));
  await buy('bakery', 'bk');
  await buy('flower-bed', 'f1');
  await core.spend(s, ctx('l5b'), { kind: 'land' });
  await assert.rejects(core.spend(s, ctx('l6'), { kind: 'land' }), e => /Grow your Beis Chabad to get more land/.test(e.message));
  await core.spend(s, ctx('hu1'), { kind: 'upgrade', instanceId: 'h1' });
  await assert.rejects(core.spend(s, ctx('hu2'), { kind: 'upgrade', instanceId: 'h1' }), e => /Level 3 opens at island level 3/.test(e.message));
  await buy('house', 'h6');
  await core.spend(s, ctx('bcu'), { kind: 'upgrade', instanceId: 'bc' });
  // Island level 3: the big-center goal.
  assert.equal(layout.islandLevel(isl()), 3);
  g = layout.currentGoal(isl());
  assert.equal(g.title, 'Grow your Beis Chabad into a big center');
  assert.deepEqual(g.needs.map(n => n.done), [false, false, false, false]);
  await core.spend(s, ctx('hu2b'), { kind: 'upgrade', instanceId: 'h1' });
  assert.equal(isl().items.h1.level, 3);
});

test('people: a family of 4 per House (put away or not); an island that already has a Beis Chabad keeps it', () => {
  assert.equal(layout.FAMILY_SIZE, 4); assert.equal(layout.BEIS_CHABAD_PEOPLE, 20);
  const houses = n => Object.fromEntries(Array.from({ length: n }, (_, i) => ['h' + i, { itemId: 'house', level: 1, ...(i % 2 ? {} : { x: 2, y: 2 }) }]));
  assert.equal(layout.population({ items: houses(3) }), 12);
  assert.equal(layout.population({ items: {} }), 0);
  assert.equal(layout.beisChabadOpen({ items: houses(4) }), false);
  assert.equal(layout.beisChabadOpen({ items: houses(5) }), true);
  // Older islands (built before this rule) keep their Beis Chabad and go on with its next goal.
  const old = { items: { ...houses(1), bc: { itemId: 'beis-chabad', level: 1 } } };
  assert.equal(layout.beisChabadOpen(old), true);
  assert.equal(layout.currentGoal(old).title, 'Grow your Beis Chabad to level 2');
  assert.equal(layout.lockReason(old, { id: 'beis-chabad' }, 'upgrade', 2), 'First you need a Bakery and 24 people.');
});

test('the goal checklist counts what he owns at the needed level, and ends when the Beis Chabad is a big center', () => {
  const island = { items: { bc: { itemId: 'beis-chabad', level: 2 }, b: { itemId: 'bakery', level: 1 }, h1: { itemId: 'house', level: 1 },
    h2: { itemId: 'house', level: 3 }, t: { itemId: 'tree', level: 1 } } };
  const g = layout.currentGoal(island);
  assert.deepEqual(g.needs.map(n => [n.label, n.have, n.done]), [['Bakery at level 2', 0, false], ['32 people', 8, false], ['2 Trees', 1, false], ['2 Flower beds', 0, false]]);
  assert.equal(g.step, 5); assert.equal(g.steps, 5);
  assert.equal(layout.currentGoal({ items: { bc: { itemId: 'beis-chabad', level: 3 } } }), null);
  assert.equal(layout.landLimit(4), layout.LAND_STEPS.length, 'all land opens at the end');
});

test('island page: residents walk, the population shows, the Beis Chabad is hidden until 20 people, then a celebration', () => {
  const js = read('my-island/island.js'), html = read('my-island/index.html');
  assert.match(js, /i\.id !== 'beis-chabad' \|\| L\.beisChabadOpen\(state\.island\)/, 'the shop hides the Beis Chabad until it opens');
  assert.match(js, /function residentsHtml\(/); assert.match(js, /for \(var k = 0; k < L\.FAMILY_SIZE; k\+\+\)/);
  assert.match(js, /'<\/b> people live here' : 'No one lives here yet'/);
  assert.match(js, /A family of ' \+ L\.FAMILY_SIZE \+ ' moved in!/);
  assert.match(html, /id="people"/);
  assert.match(html, /<h2 class="confirm-q" id="bcTitle">Your community needs a Beis Chabad!<\/h2>/);
  assert.match(js, /if \(!state\.placing\) maybeCelebrate\(\)/, 'the celebration waits until the new House is placed');
  // Before it opens, the goal bar never names the Beis Chabad.
  assert.match(js, /g\.done \|\| !g\.beisChabad \? '' : '<span class="goal-need">○ then grow the Beis Chabad/);
});

test('owner items open at the island level the owner picks (default: from the start)', () => {
  const base = { id: 'swing', name: 'Swing', category: 'details', picture: 'starter:tree', levels: [{ price: 5 }] };
  assert.equal(core.cleanItem(base).unlock, 1);
  assert.equal(core.cleanItem({ ...base, unlock: 3 }).unlock, 3);
  assert.equal(core.cleanItem({ ...base, unlock: 99 }).unlock, layout.MAX_ISLAND_LEVEL);
  const q = core.quote(core.mergeCatalog({ swing: { ...base, unlock: 3 } }), { coins: 100, items: {} }, { kind: 'buy', itemId: 'swing' });
  assert.equal(q.ok, false); assert.match(q.error, /island level 3/);
});

// ---------- the avatar ----------
test('avatar: free choices save at once; fancy ones cost coins with a Buy step, are his to keep, and are never free by trick', async () => {
  const s = world(100, { coins: 1000 });
  const isl = () => s.data.myIsland.islands.s1;
  // Free basics.
  const r = await core.saveAvatar(s, ctx(), { look: { hair: 'curly' } });
  assert.equal(r.island.avatar.look.hair, 'curly');
  assert.equal(isl().avatar.look.clothes, 'white-shirt');
  assert.equal(coins(s), 1000, 'free choices cost nothing');
  // A priced item cannot be worn before it is bought; unknown choices are refused; nothing changes.
  await assert.rejects(core.saveAvatar(s, ctx(), { look: { clothes: 'polo' } }), e => e.code === 409 && /Buy the Navy polo first/.test(e.message));
  await assert.rejects(core.saveAvatar(s, ctx(), { look: { hair: 'mohawk' } }), e => e.code === 409);
  assert.equal(isl().avatar.look.clothes, 'white-shirt');
  // Buying: coins off in one write, he owns it and wears it; buying it again is refused; points untouched.
  const b = await core.spend(s, ctx('k1'), { kind: 'avatar', part: 'clothes', optionId: 'polo' });
  assert.equal(b.cost, 250);
  assert.equal(coins(s), 750);
  assert.equal(isl().avatar.look.clothes, 'polo');
  assert.equal(isl().avatar.look.hair, 'curly', 'buying keeps the rest of his look');
  assert.equal(isl().avatar.owned['clothes:polo'], true);
  assert.equal(isl().log.k1.currency, 'coins');
  await assert.rejects(core.spend(s, ctx('k2'), { kind: 'avatar', part: 'clothes', optionId: 'polo' }), e => e.code === 409 && /already have/.test(e.message));
  await assert.rejects(core.spend(s, ctx('k3'), { kind: 'avatar', part: 'hair', optionId: 'curly' }), e => /not for sale/.test(e.message), 'free things are not sold');
  assert.equal(balance(s), 100);
  // Bought things stay his: switch back to the white shirt and back to the polo for free.
  await core.saveAvatar(s, ctx(), { look: { clothes: 'white-shirt' } });
  await core.saveAvatar(s, ctx(), { look: { clothes: 'polo' } });
  assert.equal(isl().avatar.look.clothes, 'polo');
  assert.equal(coins(s), 750);
});

test('avatar: a priced item he cannot afford is refused, with how many coins he needs', async () => {
  const s = world(0, { coins: 100 });
  await assert.rejects(core.spend(s, ctx('p1'), { kind: 'avatar', part: 'clothes', optionId: 'polo' }), e => e.code === 402 && e.need === 150);
  assert.equal(s.data.myIsland.islands.s1.coins, 100);
});

test('avatar: saving works when Firebase first calls the transaction with null (cold start), and for a boy with no island yet', async () => {
  // Regression: the save used to abort on the cold-start null call, so the editor never closed on staging.
  const s = world(0, { coins: 400 });
  s.coldStart = true;
  await core.spend(s, ctx('c1'), { kind: 'avatar', part: 'clothes', optionId: 'polo' });
  const r = await core.saveAvatar(s, ctx(), { look: { hair: 'curly', clothes: 'polo' } });
  assert.equal(r.island.avatar.look.clothes, 'polo');
  assert.equal(s.data.myIsland.islands.s1.avatar.look.hair, 'curly');
  assert.equal(s.data.myIsland.islands.s1.coins, 150);
  const fresh = world(0);
  fresh.coldStart = true;
  await core.saveAvatar(fresh, ctx(), { look: { hair: 'curly' } });
  assert.equal(fresh.data.myIsland.islands.s1.avatar.look.hair, 'curly');
});

test('avatar: a saved avatar is cleaned (no unknown parts, nothing worn that he does not own)', () => {
  const a = layout.cleanAvatar({ look: { clothes: 'polo', hair: 'nope', kippah: 'gold-rim', eyes: 'green' }, owned: { 'clothes:polo': 'yes', 'hair:short': true, 'kippah:crown': true } });
  assert.equal(a.look.clothes, 'white-shirt');
  assert.equal(a.look.hair, 'short');
  assert.equal(a.look.kippah, 'knitted', 'the gold rim is not his');
  assert.deepEqual(a.owned, {});
  assert.deepEqual(Object.keys(a.look).sort(), ['beard', 'clothes', 'hair', 'kippah']);
  const b = layout.cleanAvatar({ look: { kippah: 'gold-rim', beard: 'full', hair: 'buzz' }, owned: { 'kippah:gold-rim': true } });
  assert.deepEqual(b.look, { hair: 'buzz', beard: 'full', kippah: 'gold-rim', clothes: 'white-shirt' });
  assert.deepEqual(layout.cleanAvatar(null).look, layout.avatarDefaults());
  for (const part of layout.AVATAR_PARTS) {
    assert.ok(part.options.some(o => o.price === 0), part.id + ' has a free choice');
    assert.ok(part.options.find(o => o.id === layout.avatarDefaults()[part.id]).price === 0, part.id + ' default is free');
  }
});

test('avatar: every choice has its picture layer, all layers are the same size, and they stack base first', () => {
  const size = f => { const b = fs.readFileSync(path.join(__dirname, '..', 'my-island/art/avatar', f + '.webp')); assert.equal(b.toString('ascii', 0, 4), 'RIFF'); return b.length; };
  const layers = [layout.AVATAR_BASE].concat(...layout.AVATAR_PARTS.map(p => p.options.map(o => o.layer).filter(Boolean)));
  assert.equal(layers.length, 14, 'base + 4 hair + 2 beards + 2 kippahs + 5 clothes');
  for (const l of layers) assert.ok(size(l) > 1000, l);
  // Only "no beard" and the knitted kippah (part of the base picture) have no layer.
  assert.deepEqual(layout.AVATAR_PARTS.flatMap(p => p.options.filter(o => !o.layer).map(o => p.id + ':' + o.id)), ['beard:none', 'kippah:knitted']);
  assert.deepEqual(layout.avatarLayers({ hair: 'curly', clothes: 'polo' }), ['base', 'shirt-polo', 'hair-curly']);
  assert.deepEqual(layout.avatarLayers({}), ['base', 'shirt-white', 'hair-short']);
  // The beard lies over the collar and the kippah over the hair, whatever the order of the parts in the builder.
  assert.deepEqual(layout.avatarLayers({ hair: 'wavy', beard: 'full', kippah: 'velvet', clothes: 'jacket' }), ['base', 'shirt-jacket', 'hair-wavy', 'beard-full', 'kippah-velvet']);
  // Every layer is cut to the same canvas, or they would not line up.
  const dims = layers.map(l => { const b = fs.readFileSync(path.join(__dirname, '..', 'my-island/art/avatar', l + '.webp')); const i = b.indexOf('VP8X'); return [1 + b.readUIntLE(i + 12, 3), 1 + b.readUIntLE(i + 15, 3)]; });
  for (const d of dims) assert.deepEqual(d, dims[0]);
});

// ---------- visiting ----------
function classWorld() {
  const s = memStore({
    studentRewards: {
      students: {
        s1: { name: 'Moshe Cohen', classId: 'c1', rewardBalance: 50 },
        s2: { name: 'Dovid Katz', classId: 'c1', rewardBalance: 70 },
        s3: { name: 'Dovid Levy', classId: 'c1', rewardBalance: 0 },
        s4: { name: 'Yossi Other', classId: 'c2', rewardBalance: 0 },
        s5: { name: 'Gone Boy', classId: 'c1', active: false }
      },
      enrollments: { c1: { s1: true, s2: true, s3: true, s5: true, s4: true }, c2: { s4: true } }
    },
    myIsland: { islands: {
      s2: { land: 1, coins: 999, items: { a1: { itemId: 'house', level: 2, x: 0, y: 0 }, a2: { itemId: 'tree', level: 1 } },
        avatar: { look: { hair: 'curly', clothes: 'polo' }, owned: { 'clothes:polo': true } },
        log: { p1: { kind: 'buy', at: 1 } }, pending: {}, res: { kinds: ['wood', 'fish'], have: { wood: 6, fish: 3 }, day: layout.dayNumber(NOW) } },
      s4: { land: 2, items: {} }
    } }
  });
  return s;
}

test('visiting: the classmates list is his own class only (not himself, not other classes, not inactive boys), first names only', async () => {
  const s = classWorld();
  const r = await core.classmates(s, ctx());
  assert.deepEqual(r.classmates.map(c => c.id).sort(), ['s2', 's3']);
  assert.deepEqual(r.classmates.map(c => c.name).sort(), ['Dovid K.', 'Dovid L.'], 'last initial only when first names repeat');
  assert.equal(r.classmates.find(c => c.id === 's2').look.hair, 'curly');
  assert.ok(!JSON.stringify(r).includes('Cohen') && !JSON.stringify(r).includes('Katz'), 'no last names');
});

test('visiting: he sees a classmate\'s placed buildings, land and avatar, never his coins, log, purchases or stored things', async () => {
  const s = classWorld();
  const before = JSON.stringify(s.data);
  const r = await core.visit(s, ctx(), { studentId: 's2' });
  assert.equal(r.name, 'Dovid');
  assert.equal(r.island.land, 1);
  assert.deepEqual(Object.keys(r.island.items), ['a1'], 'only placed things');
  assert.equal(r.island.avatar.look.clothes, 'polo');
  assert.deepEqual(r.island.avatar.owned, {});
  const out = JSON.stringify(r);
  for (const word of ['coins', 'log', 'pending', 'rewardBalance', '999']) assert.ok(!out.includes(word), word + ' is not shown');
  assert.equal(JSON.stringify(s.data), before, 'a visit changes nothing');
});

test('visiting: other classes, inactive boys, himself and made-up ids are refused', async () => {
  const s = classWorld();
  await assert.rejects(core.visit(s, ctx(), { studentId: 's4' }), e => e.code === 403, 'enrolled in his class list but really in another class');
  await assert.rejects(core.visit(s, ctx(), { studentId: 's5' }), e => e.code === 403);
  await assert.rejects(core.visit(s, ctx(), { studentId: 's1' }), e => e.code === 400);
  await assert.rejects(core.visit(s, ctx(), { studentId: '../s2' }), e => e.code === 400);
  await assert.rejects(core.visit(s, ctx(), { studentId: 'nobody' }), e => e.code === 403);
  // A boy with no class sees nobody and can visit nobody.
  s.data.studentRewards.students.s1.classId = '';
  assert.deepEqual((await core.classmates(s, ctx())).classmates, []);
  await assert.rejects(core.visit(s, ctx(), { studentId: 's2' }), e => e.code === 403);
});

test('visiting: classmates with the same first name are told apart (initial, then last name, then a number)', async () => {
  const s = classWorld();
  Object.assign(s.data.studentRewards.students, { s6: { name: 'Dovid Kahn', classId: 'c1' }, s7: { name: 'Dovid Kahn', classId: 'c1' } });
  Object.assign(s.data.studentRewards.enrollments.c1, { s6: true, s7: true });
  const names = (await core.classmates(s, ctx())).classmates.map(c => c.name).sort();
  assert.deepEqual(names, ['Dovid Kahn 1', 'Dovid Kahn 2', 'Dovid Katz', 'Dovid L.']);
});

test('visiting: an empty island can be visited (a starter island)', async () => {
  const s = classWorld();
  const r = await core.visit(s, ctx(), { studentId: 's3' });
  assert.equal(r.island.land, 0);
  assert.deepEqual(r.island.items, {});
  assert.deepEqual(r.island.avatar.look, layout.avatarDefaults());
});

test('visiting: the server routes classmates and visit after the open check, so a closed class cannot visit', () => {
  for (const f of ['backend/functions/my-island.js', 'backend/functions-staging/my-island.js']) {
    const src = read(f);
    const open = src.indexOf('await assertOpen(decoded.b3ClassId, decoded.b3StudentId);');
    assert.ok(open > 0);
    assert.ok(src.indexOf("action === 'classmates'") > open, f);
    assert.ok(src.indexOf("action === 'visit'") > open, f);
  }
});

// ---------- fun items ----------
test('fun items: trampoline, swings and a jumping block in a Fun shop tab, each with its action and the owner\'s picture', () => {
  const fun = layout.STARTER_CATALOG.filter(i => i.category === 'fun');
  assert.deepEqual(fun.map(i => [i.id, i.action, i.unlock]), [['jump-block', 'hop', 1], ['trampoline', 'bounce', 2], ['swings', 'swing', 3]]);
  for (const i of fun) {
    assert.equal(i.multi, true);
    assert.equal(layout.sizeOf(i), 1, 'one tile, so he can walk onto it');
    // The owner's pictures (WebP, island and shop sizes) replaced the drawn SVGs.
    for (const dir of ['my-island/art/fun/', 'my-island/art/thumb/fun/']) {
      const b = fs.readFileSync(path.join(__dirname, '..', dir + i.id + '.webp'));
      assert.ok(b.length > 3000 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP', dir + i.id);
    }
    assert.ok(!fs.existsSync(path.join(__dirname, '..', `my-island/art/fun/${i.id}.svg`)), 'the drawn picture is gone');
    assert.match(read('my-island/starter-art.js'), new RegExp(`'?${i.id}'?: \\['fun/${i.id}'\\]`));
  }
  assert.ok(layout.CATEGORIES.some(c => c.id === 'fun'));
  assert.equal(layout.funAction({ category: 'fun', action: 'swing' }), 'swing');
  assert.equal(layout.funAction({ category: 'fun', action: 'fly' }), 'hop', 'unknown action: jump up and down');
  assert.equal(layout.funAction({ category: 'details', action: 'swing' }), '', 'only fun items have an action');
  const js = read('my-island/island.js'), css = read('my-island/island.css');
  assert.match(js, /\{ id: 'fun', name: 'Fun' \}/);
  assert.match(js, /return geo\.TW \* \(\/tree\/\.test\(p\) \? 1\.3 : \/swings\/\.test\(p\) \? 1\.1 \* 1\.35 : 1\.1\);/, 'fun items are the flower bed\'s size (their bases match); the swings\' bigger frame is on a 1.35 x canvas');
  assert.match(js, /else free = !covered\[c \+ ',' \+ r\] \|\| !!funAt\(c, r\);/, 'fun items stay walkable');
  for (const a of ['hop', 'bounce', 'swing']) assert.match(css, new RegExp(`\\.boy\\.act-${a} \\.avs\\{[^}]*animation:isl-${a} `));
});

test('fun items: the owner can add one with an action; other categories never get one', () => {
  const base = { name: 'Slide', picture: 'starter:jump-block', levels: [{ price: 500 }] };
  assert.equal(core.cleanItem({ ...base, id: 'slide', category: 'fun', action: 'bounce' }).action, 'bounce');
  const plain = core.cleanItem({ ...base, id: 'slide', category: 'fun' });
  assert.equal(plain.action, 'hop');
  assert.equal(plain.multi, true, 'fun items can be bought more than once');
  assert.ok(!('action' in core.cleanItem({ ...base, id: 'bench', category: 'details', action: 'swing' })));
  assert.match(read('my-island/add-item.html'), /<option value="fun">Fun<\/option>/);
});

test('fun items: the trampoline opens at island level 2 and is bought and placed on one tile', async () => {
  const s = world(0, { coins: 5000, res: PLENTY() });
  await assert.rejects(core.spend(s, ctx('t0'), { kind: 'buy', itemId: 'trampoline' }), e => e.code >= 400 && /level 2|Beis Chabad/i.test(e.message), 'locked at island level 1');
  s.data.myIsland.islands.s1.items = { b: { itemId: 'beis-chabad', level: 1, x: 3, y: 2 }, h: { itemId: 'house', level: 1 } };
  const r = await core.spend(s, ctx('t1'), { kind: 'buy', itemId: 'trampoline' });
  assert.equal(r.cost, 900);
  assert.equal(coins(s), 4100);
  const id = 't1';
  assert.equal(s.data.myIsland.islands.s1.items[id].itemId, 'trampoline');
  await core.place(s, ctx(), { instanceId: id, x: 5, y: 2 });
  assert.equal(s.data.myIsland.islands.s1.items[id].x, 5);
});

test('drawing order: a small thing beside a building is in front of it, the boy in front of what he stands on, and a building hiding him turns see-through', () => {
  // House (2 x 2) at (2, 1): its front tile is (3, 2).
  const house = layout.thingZ(2, 1, 2);
  // The spots on the same row as its front tile, just outside its walls (where the swings were): in front of the house.
  for (const [c, r] of [[4, 1], [2, 3]]) {
    assert.ok(layout.thingZ(c, r, 1) > house, `item at ${c},${r} in front of the house`);
    assert.ok(layout.figureZ(c, r) > layout.thingZ(c, r, 1), `boy on the item at ${c},${r} in front of it`);
  }
  // Behind the house: the item and the boy on it are both behind it (never drawn over its roof).
  for (const [c, r] of [[3, 0], [2, 0], [4, 0]]) {
    assert.ok(layout.thingZ(c, r, 1) < house && layout.figureZ(c, r) < house, `${c},${r} behind the house`);
  }
  // In front of the house: both in front.
  assert.ok(layout.figureZ(4, 2) > house && layout.figureZ(3, 3) > house);
  // coverShare: how much of the boy a picture covers.
  const boy = { left: 10, top: 10, width: 10, height: 20 };
  assert.equal(layout.coverShare({ left: 0, top: 0, width: 100, height: 100 }, boy), 1);
  assert.equal(layout.coverShare({ left: 50, top: 50, width: 10, height: 10 }, boy), 0);
  assert.equal(layout.coverShare({ left: 10, top: 20, width: 10, height: 10 }, boy), 0.5);
  // The page uses them, fades a hiding building, and the boy is bigger than before (was 0.78 of a tile).
  const js = fs.readFileSync(path.join(__dirname, '..', 'my-island', 'island.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'my-island', 'island.css'), 'utf8');
  assert.match(js, /el\.style\.zIndex = L\.figureZ\(spot\.c, spot\.r\)/);
  assert.match(js, /classList\.toggle\('thru'/);
  assert.match(css, /\.thing\.thru\{opacity:/);
  const h = Number((js.match(/h = TW \* ([0-9.]+), w = h \* 0\.4/) || [])[1]);
  assert.ok(h >= 1.1, 'the island boy is at least 1.1 tiles tall');
});

// ---------- welcome coins (2026-12-13) ----------
test('welcome coins: a new boy starts with 500 island coins, given once, and no points are taken', async () => {
  const s = world(37, null);
  const first = await core.load(s, { studentId: 's1', nowMs: NOW });
  assert.equal(first.welcomeCoins, 500);
  assert.equal(first.island.coins, 500);
  assert.equal(balance(s), 37, 'Student Rewards points are never touched');
  const again = await core.load(s, { studentId: 's1', nowMs: NOW + 1000 });
  assert.equal(again.welcomeCoins, 0, 'never a second time');
  assert.equal(again.island.coins, 500);
  assert.deepEqual(s.data.myIsland.islands.s1.welcomeCoins, { coins: 500, at: NOW });
});

test('welcome coins: a boy who already had an island (and coins) gets the 500 once, on top, and keeps everything', async () => {
  const s = world(10, { land: 1, coins: 120, items: { a1: { itemId: 'house', level: 2, x: 2, y: 1 } }, avatar: { look: { hair: 'curly' }, owned: {} } });
  const r = await core.load(s, { studentId: 's1', nowMs: NOW });
  assert.equal(r.welcomeCoins, 500);
  assert.equal(r.island.coins, 620);
  assert.equal(r.island.items.a1.level, 2);
  assert.equal(r.island.land, 1);
  assert.equal((await core.load(s, { studentId: 's1', nowMs: NOW + 5 })).island.coins, 620);
  assert.equal(balance(s), 10);
});

test('welcome coins: two tabs at once, a cold start or the Prize Store card can never give them twice', async () => {
  const s = world(0, { coins: 0 });
  const both = await Promise.all([core.grantWelcome(s, 's1', NOW), core.grantWelcome(s, 's1', NOW)]);
  assert.equal(both.filter(x => x.granted).length, 1);
  s.coldStart = true;
  assert.equal((await core.grantWelcome(s, 's1', NOW)).granted, false);
  assert.equal((await core.coinInfo(s, { studentId: 's1', nowMs: NOW, giveWelcome: true })).coins, 500);
  assert.equal(s.data.myIsland.islands.s1.coins, 500);
  // Cold start with no island yet: the island is made with the coins, still once.
  const fresh = world(0, null); fresh.coldStart = true;
  assert.equal((await core.grantWelcome(fresh, 's1', NOW)).granted, true);
  assert.equal((await core.grantWelcome(fresh, 's1', NOW)).granted, false);
  assert.equal(fresh.data.myIsland.islands.s1.coins, 500);
});

test('welcome coins: the Prize Store card gives them only where My Island is open, and spending keeps the marker', async () => {
  const s = world(0, null);
  assert.equal((await core.coinInfo(s, { studentId: 's1', nowMs: NOW })).coins, 0, 'closed: nothing given');
  assert.match(read('backend/functions/my-island.js'), /giveWelcome: open/);
  await core.load(s, { studentId: 's1', nowMs: NOW });
  const cheapest = layout.STARTER_CATALOG.filter(i => i.category !== 'land' && !layout.lockReason(s.data.myIsland.islands.s1, i, 'buy') && i.levels[0].price <= 500)[0];
  if (cheapest) await core.spend(s, { studentId: 's1', purchaseId: 'p1', nowMs: NOW }, { kind: 'buy', itemId: cheapest.id });
  assert.ok(s.data.myIsland.islands.s1.welcomeCoins, 'the marker survives a purchase');
  assert.equal((await core.load(s, { studentId: 's1', nowMs: NOW + 9 })).welcomeCoins, 0);
});

test('shop: a locked item still shows its price, with the lock reason under it', () => {
  const js = read('my-island/island.js');
  assert.match(js, /chip price-locked">' \+ price \+ ' 🪙<\/span><span class="chip lock">🔒 /);
  assert.match(js, /chip price-locked">' \+ p \+ ' 🪙<\/span><span class="chip lock">🔒 ' \+ \(L\.beisChabadOpen\(state\.island\) \? 'Grow your Beis Chabad' : 'Opens later'\)/);
  assert.match(js, /'Costs ' \+ price \+ ' 🪙\. ' \+ lock\(it, 'buy'\)/);
});

test('Add to Gallery has its own place in the shop header on My Island (never floating over the shop buttons)', () => {
  assert.match(read('my-island/index.html'), /<div class="shop-head">[^\n]*data-gallery-slot/);
  assert.match(read('gallery-share.js'), /querySelector\('\[data-gallery-slot\]'\)/);
});

// ---------- returning unused coins ----------
// A boy with the 500 free coins who trades `points` points (10 coins each).
async function traded(points, balanceStart = 100, rate) {
  const s = world(balanceStart, { coins: 500, welcomeCoins: { coins: 500, at: 1 }, items: { ...DONE } });
  if (rate) s.data.myIsland.settings = { coinsPerPoint: rate };
  await core.exchange(s, ctx('t1'), { points });
  return s;
}
const hist = (s, pid) => s.data.studentRewards.myIslandSpendsByStudent?.s1?.[pid];

test('return: only bought coins he has not used, at the rate he bought them; the free coins never', async () => {
  const s = await traded(20); // 500 free + 200 bought, 80 points left
  assert.deepEqual(core.returnable(s.data.myIsland.islands.s1), { coins: 200, points: 20 });
  await assert.rejects(core.returnCoins(s, ctx('r0'), { points: 21 }), e => e.code === 409 && /up to 20 points/.test(e.message));
  const r = await core.returnCoins(s, ctx('r1'), { points: 20 });
  assert.equal(r.ok, true); assert.equal(r.points, 20); assert.equal(r.coins, 200);
  assert.equal(balance(s), 100); assert.equal(coins(s), 500);
  assert.deepEqual(r.island.returnable, { coins: 0, points: 0 });
  // Nothing more to return: the 500 free coins stay coins.
  await assert.rejects(core.returnCoins(s, ctx('r2'), { points: 1 }), e => e.code === 409 && /no bought coins/.test(e.message));
  assert.equal(balance(s), 100);
  // His point history: the trade (-20) and the return (+20).
  assert.equal(hist(s, 't1').amount, -20);
  assert.deepEqual([hist(s, 'r1').amount, hist(s, 'r1').cost, hist(s, 'r1').kind, hist(s, 'r1').reason], [20, 0, 'coins-return', 'Island coins returned (−200 coins)']);
  assert.equal(s.data.myIsland.islands.s1.log.r1.credited, true);
});

test('return: spending uses the free coins first, then the bought ones', async () => {
  const s = await traded(20); // 700 coins: 500 free + 200 bought
  await core.spend(s, ctx('b1'), { kind: 'buy', itemId: 'house' }); // 400: all from the free coins
  assert.deepEqual(core.returnable(s.data.myIsland.islands.s1), { coins: 200, points: 20 });
  s.data.myIsland.catalog = { items: { pebble: { name: 'Pebble', category: 'details', picture: 'starter:flower-bed', levels: [{ price: 250 }] } } };
  await core.spend(s, ctx('b2'), { kind: 'buy', itemId: 'pebble' }); // 250: the last 100 free + 150 bought
  assert.equal(coins(s), 50);
  assert.deepEqual(core.returnable(s.data.myIsland.islands.s1), { coins: 50, points: 5 });
});

test('return: a partly used batch returns whole points only; the rest stays as coins', async () => {
  const s = await traded(20); // 500 free + 200 bought
  s.data.myIsland.catalog = { items: { pebble: { name: 'Pebble', category: 'details', picture: 'starter:flower-bed', levels: [{ price: 505 }] } } };
  await core.spend(s, ctx('b1'), { kind: 'buy', itemId: 'pebble' }); // 500 free + 5 bought -> 195 bought left
  assert.equal(coins(s), 195);
  assert.deepEqual(core.returnable(s.data.myIsland.islands.s1), { coins: 190, points: 19 });
  await core.returnCoins(s, ctx('r1'), { points: 19 });
  assert.equal(coins(s), 5); assert.equal(balance(s), 99);
});

test('return: each trade keeps its own rate, newest returned first', async () => {
  const s = await traded(10, 100); // 100 coins at 10 a point
  s.data.myIsland.settings = { coinsPerPoint: 20 };
  await core.exchange(s, { ...ctx('t2'), nowMs: NOW + 1000 }, { points: 5 }); // 100 coins at 20 a point
  assert.equal(balance(s), 85);
  assert.deepEqual(core.returnable(s.data.myIsland.islands.s1), { coins: 200, points: 15 });
  const r = await core.returnCoins(s, ctx('r1'), { points: 5 }); // the newest trade: 5 points = 100 coins
  assert.equal(r.coins, 100); assert.equal(balance(s), 90);
  assert.deepEqual(core.returnable(s.data.myIsland.islands.s1), { coins: 100, points: 10 });
});

test('return: sent twice, or repaired after a crash, the points come back only once', async () => {
  const s = await traded(20);
  await core.returnCoins(s, ctx('r1'), { points: 20 });
  const again = await core.returnCoins(s, ctx('r1'), { points: 20 });
  assert.equal(again.repeated, true); assert.equal(balance(s), 100);
  // A crash after the coins came off but before the points went back: repair finishes it once.
  const c = await traded(20);
  c.data.myIsland.islands.s1.coins -= 200; delete c.data.myIsland.islands.s1.bought;
  c.data.myIsland.islands.s1.log.r9 = { kind: 'coins-return', itemId: 'coins', itemName: 'Island coins', points: 20, coins: 200, cost: 0, credited: false, at: NOW };
  await core.repair(c, 's1', NOW + 1000); // too soon: the request may still be finishing it
  assert.equal(balance(c), 80);
  await core.repair(c, 's1', NOW + core.STALE_MS + 1);
  await core.repair(c, 's1', NOW + core.STALE_MS + 2);
  assert.equal(balance(c), 100);
  assert.equal(c.data.myIsland.islands.s1.log.r9.credited, true);
  assert.equal(hist(c, 'r9').amount, 20);
  // The marker was there but the log entry not yet marked (crash after the points): repair gives nothing again.
  c.data.myIsland.islands.s1.log.r9.credited = false;
  await core.repair(c, 's1', NOW + core.STALE_MS + 3);
  assert.equal(balance(c), 100);
});

test('return: boys with old islands (no bought record) and admin top-ups have nothing to return', () => {
  assert.deepEqual(core.returnable({ coins: 5000 }), { coins: 0, points: 0 });
  assert.deepEqual(core.returnable({ coins: 50, bought: { t1: { coins: 200, points: 20, left: 200, at: 1 } } }), { coins: 50, points: 5 });
  assert.deepEqual(core.returnable({ coins: 900, bought: { t1: { coins: 201, points: 20, left: 201, at: 1 } } }), { coins: 0, points: 0 });
});

test('return: the page button, the history views and the Prize Store text', () => {
  const html = read('my-island/index.html'), js = read('my-island/island.js');
  assert.match(html, /id="returnBtn"[^>]*hidden[^>]*>↩ Return unused coins \(<span id="returnCount">/);
  assert.match(js, /api\('return-coins', \{ points: points, purchaseId: newId\(\) \}\)/);
  assert.match(read('my-island/island.css'), /\.visiting #returnBtn/);
  for (const f of ['backend/functions/student-rewards-auto-award.js', 'backend/functions-staging/student-rewards-auto-award.js']) assert.match(read(f), /"my-island-return"/, f);
  const teacher = read('student-rewards/teacher.js');
  assert.match(teacher, /source:"my-island-return"/);
  assert.match(teacher, /state:"Returned"/);
  assert.match(read('student-rewards/student.js'), /src==='my-island-return'\)redeemed-=/);
});

// ---------- natural resources and trading ----------
const DAY = 864e5;
const islandOf = (s, id) => s.data.myIsland.islands[id];

test('resources: every island gets 2 or 3, once; older islands too; the ones fewest classmates have come first', async () => {
  const s = classWorld();
  // s2 already has wood and fish: s1 (an older island with no resources) gets others first.
  const picked = await core.ensureResources(s, 's1', NOW);
  assert.ok(picked.length === 2 || picked.length === 3, 'two or three');
  assert.ok(!picked.includes('wood') && !picked.includes('fish'), 'what the class lacks first: ' + picked);
  const res = islandOf(s, 's1').res;
  for (const k of picked) assert.equal(res.have[k], layout.RES_START);
  // Given once: a second call changes nothing.
  const before = JSON.stringify(s.data);
  assert.equal(await core.ensureResources(s, 's1', NOW + 5 * DAY), null);
  assert.equal(JSON.stringify(s.data), before);
  // A class of many boys ends up with every resource.
  const kinds = new Set(['wood', 'fish', ...picked, ...(await core.ensureResources(s, 's3', NOW))]);
  assert.ok(kinds.size >= 4, 'three islands already cover most resources');
  // Load gives them too (a brand-new island), and shows them.
  const w = world(0);
  const r = await core.load(w, ctx());
  assert.ok(r.island.res.kinds.length >= 2);
  assert.equal(r.island.res.cap, layout.RES_CAP);
  assert.equal(r.island.earned, 0);
});

test('resources: an island bought resources before it had its own keeps them', async () => {
  const s = world(0, { coins: 10, res: { have: { wool: 3 } } });
  const picked = await core.ensureResources(s, 's1', NOW);
  const have = islandOf(s, 's1').res.have;
  assert.equal(have.wool, picked.includes('wool') ? layout.RES_START : 3);
});

test('resources: regrow a little each New York day, up to the cap, never more', () => {
  const day = layout.dayNumber(NOW);
  // 2026-12-14 03:00 UTC is still 13 Dec in New York.
  assert.equal(layout.dayNumber(Date.parse('2026-12-14T03:00:00Z')), layout.dayNumber(Date.parse('2026-12-13T12:00:00Z')));
  assert.equal(layout.dayNumber(Date.parse('2026-12-14T06:00:00Z')), layout.dayNumber(Date.parse('2026-12-13T12:00:00Z')) + 1);
  const raw = { kinds: ['wood', 'stone'], have: { wood: 1, stone: 9, fish: 2 }, day: day - 1 };
  const r = layout.cleanRes(raw, NOW);
  assert.equal(r.have.wood, 1 + layout.RES_REGROW);
  assert.equal(r.have.stone, layout.RES_CAP, 'capped');
  assert.equal(r.have.fish, 2, 'a bought resource does not grow');
  assert.equal(layout.cleanRes({ ...raw, day: day - 30 }, NOW).have.wood, layout.RES_CAP, 'a long break still stops at the cap');
  assert.equal(layout.cleanRes(raw, NOW - DAY).have.wood, 1, 'the same day: no growth');
  assert.equal(layout.RES_CAP, 10); assert.equal(layout.RES_REGROW, 2);
});

test('resources: some buildings need them; they come off with the coins in one write, and a missing one says to sail to a classmate', async () => {
  // The first House needs nothing, so the first goal never waits for a classmate.
  assert.deepEqual(layout.needsFor('house', 1), {});
  assert.deepEqual(layout.needsFor('bakery', 1), { wheat: 3, stone: 2 });
  const s = world(0, { coins: 10000, items: { ...DONE }, res: { kinds: ['stone', 'fish'], have: { stone: 5, fish: 4, wheat: 1 }, day: layout.dayNumber(NOW) } });
  const before = JSON.stringify(s.data);
  await assert.rejects(core.spend(s, ctx('b1'), { kind: 'buy', itemId: 'bakery' }), e => e.code === 409 && /2 more 🌾 Wheat/.test(e.message) && /Sail/.test(e.message));
  assert.equal(JSON.stringify(s.data), before, 'nothing changed');
  islandOf(s, 's1').res.have.wheat = 3;
  const r = await core.spend(s, ctx('b2'), { kind: 'buy', itemId: 'bakery' });
  assert.equal(r.ok, true);
  assert.deepEqual([islandOf(s, 's1').res.have.wheat, islandOf(s, 's1').res.have.stone, coins(s)], [0, 3, 8500]);
  assert.deepEqual(r.island.res.have.wheat, 0);
  assert.deepEqual(islandOf(s, 's1').log.b2.needs, { wheat: 3, stone: 2 });
  // His own resource: it says it grows back.
  const t = world(0, { coins: 10000, items: { ...DONE }, res: { kinds: ['wheat', 'stone'], have: { wheat: 3, stone: 0 }, day: layout.dayNumber(NOW) } });
  await assert.rejects(core.spend(t, ctx('b3'), { kind: 'buy', itemId: 'bakery' }), e => /grows back/.test(e.message));
});

function tradeWorld(extra) {
  const s = classWorld();
  islandOf(s, 's2').res = { kinds: ['wood', 'fish'], have: { wood: 6, fish: 3 }, day: layout.dayNumber(NOW) };
  s.data.myIsland.islands.s1 = { coins: 500, items: {}, res: { kinds: ['stone', 'wheat'], have: { stone: 4, wheat: 4 }, day: layout.dayNumber(NOW) },
    bought: { x: { coins: 200, points: 20, left: 200, at: 1 } }, ...(extra || {}) };
  return s;
}

test('trading: a visitor buys a classmate\'s resource at the fixed price; the coins go to the classmate, nothing else on his island changes', async () => {
  const s = tradeWorld();
  const seller0 = JSON.parse(JSON.stringify(islandOf(s, 's2')));
  const r = await core.trade(s, ctx('t1'), { studentId: 's2', resource: 'wood', qty: 2 });
  assert.equal(r.ok, true);
  assert.equal(r.cost, 2 * layout.resource('wood').price);
  const buyer = islandOf(s, 's1'), seller = islandOf(s, 's2');
  assert.equal(buyer.coins, 500 - 60);
  assert.equal(buyer.res.have.wood, 2);
  assert.equal(buyer.bought.x.left, 200, 'free coins are spent first');
  assert.equal(seller.coins, 999 + 60);
  assert.equal(seller.earned, 60);
  assert.equal(seller.res.have.wood, 4);
  assert.deepEqual(seller.sales.t1, { buyer: 's1', buyerName: 'Moshe', kind: 'wood', qty: 2, coins: 60, paid: true, at: NOW });
  for (const k of ['items', 'avatar', 'land', 'log']) assert.deepEqual(seller[k], seller0[k], k + ' untouched');
  assert.equal(s.data.studentRewards.students.s1.rewardBalance, 50, 'points never move in a trade');
  assert.equal(s.data.studentRewards.students.s2.rewardBalance, 70);
  // The seller sees his earnings and who bought what; the market shows what is left.
  const pub = core.publicIsland(seller, NOW);
  assert.equal(pub.earned, 60);
  assert.deepEqual(pub.sales.map(x => [x.name, x.kind, x.qty, x.coins]), [['Moshe', 'wood', 2, 60]]);
  assert.deepEqual(r.market.find(m => m.id === 'wood'), { id: 'wood', left: 4, price: 30 });
});

test('trading: the same trade sent twice happens once', async () => {
  const s = tradeWorld();
  await core.trade(s, ctx('t1'), { studentId: 's2', resource: 'fish', qty: 1 });
  const again = await core.trade(s, ctx('t1'), { studentId: 's2', resource: 'fish', qty: 1 });
  assert.equal(again.repeated, true);
  assert.equal(islandOf(s, 's2').res.have.fish, 2);
  assert.equal(islandOf(s, 's1').coins, 470);
});

test('trading: refused for other classes, himself, a resource the island lacks, more than is left, too few coins or above the cap; nothing changes', async () => {
  const s = tradeWorld();
  const before = JSON.stringify(s.data);
  const no = (req, re) => assert.rejects(core.trade(s, ctx('tx'), req), e => e.code >= 400 && re.test(e.message), re);
  await no({ studentId: 's4', resource: 'wood', qty: 1 }, /own class/);
  await no({ studentId: 's5', resource: 'wood', qty: 1 }, /own class/);
  await no({ studentId: 's1', resource: 'wood', qty: 1 }, /classmate/);
  await no({ studentId: 's2', resource: 'stone', qty: 1 }, /no Stone/);
  await no({ studentId: 's2', resource: 'gold', qty: 1 }, /Choose/);
  await no({ studentId: 's2', resource: 'fish', qty: 4 }, /Only 3 Fish left/);
  await no({ studentId: 's2', resource: 'wood', qty: 0 }, /from 1 to/);
  await no({ studentId: 's2', resource: 'wood', qty: layout.MAX_TRADE + 1 }, /from 1 to/);
  assert.equal(JSON.stringify(s.data), before);
  islandOf(s, 's1').coins = 20;
  await assert.rejects(core.trade(s, ctx('ty'), { studentId: 's2', resource: 'wood', qty: 1 }), e => e.code === 402 && e.need === 10);
  islandOf(s, 's1').coins = 500; islandOf(s, 's1').res.have.wood = layout.RES_CAP;
  await assert.rejects(core.trade(s, ctx('tz'), { studentId: 's2', resource: 'wood', qty: 1 }), e => /hold up to 10/.test(e.message));
  assert.equal(islandOf(s, 's2').res.have.wood, 6, 'the seller keeps his wood');
  assert.equal(islandOf(s, 's2').sales, undefined);
});

test('trading: if the buyer cannot pay after the seller\'s resources were set aside, they go back; a crash is repaired either way', async () => {
  const s = tradeWorld();
  // Buyer's coins vanish between the quick check and the payment (spent in another tab).
  const realTx = s.tx;
  s.tx = async (p, fn) => { if (p === 'myIsland/islands/s1') islandOf(s, 's1').coins = 0; return realTx(p, fn); };
  await assert.rejects(core.trade(s, ctx('t1'), { studentId: 's2', resource: 'wood', qty: 2 }), e => e.code === 402);
  s.tx = realTx;
  assert.equal(islandOf(s, 's2').res.have.wood, 6, 'given back');
  assert.equal(islandOf(s, 's2').sales, undefined);
  assert.equal(islandOf(s, 's2').coins, 999);
  // A crash after step 1: unpaid sales are settled by the seller's next visit, from the buyer's log.
  const t = tradeWorld();
  islandOf(t, 's2').res.have.wood = 4;
  islandOf(t, 's2').sales = { paidone: { buyer: 's1', kind: 'wood', qty: 1, coins: 30, paid: false, at: NOW },
    lost: { buyer: 's1', kind: 'wood', qty: 1, coins: 30, paid: false, at: NOW }, fresh: { buyer: 's1', kind: 'wood', qty: 1, coins: 30, paid: false, at: NOW + core.STALE_MS } };
  islandOf(t, 's1').log = { paidone: { kind: 'trade', at: NOW } };
  await core.repair(t, 's2', NOW + core.STALE_MS + 1);
  const sl = islandOf(t, 's2');
  assert.equal(sl.sales.paidone.paid, true);
  assert.equal(sl.sales.lost, undefined);
  assert.equal(sl.sales.fresh.paid, false, 'a trade still going through is left alone');
  assert.equal(sl.coins, 999 + 30);
  assert.equal(sl.res.have.wood, 5, 'the lost sale\'s wood came back');
  await core.repair(t, 's2', NOW + core.STALE_MS + 1);
  assert.equal(islandOf(t, 's2').coins, 999 + 30, 'repair pays once');
});

test('trading: bought resources pay for a building he could not build alone', async () => {
  const s = tradeWorld({ coins: 5000, items: { ...DONE } });
  // Bakery level 2 needs wheat 3 + fish 2: he has wheat, buys fish from Dovid.
  islandOf(s, 's1').items.bk = { itemId: 'bakery', level: 1, x: 2, y: 2 };
  await assert.rejects(core.spend(s, ctx('u1'), { kind: 'upgrade', instanceId: 'bk' }), e => /2 more 🐟 Fish/.test(e.message));
  await core.trade(s, ctx('t1'), { studentId: 's2', resource: 'fish', qty: 2 });
  const r = await core.spend(s, ctx('u2'), { kind: 'upgrade', instanceId: 'bk' });
  assert.equal(r.toLevel, 2);
  assert.equal(islandOf(s, 's1').res.have.fish, 0);
});

test('trading: the visit shows the island\'s market (what is left and the price), never his coins', async () => {
  const s = tradeWorld();
  const r = await core.visit(s, ctx(), { studentId: 's2' });
  assert.deepEqual(r.market, [{ id: 'wood', left: 6, price: 30 }, { id: 'fish', left: 3, price: 30 }]);
  assert.ok(!JSON.stringify(r).includes('999'));
  // An island without resources gets them on its first visit.
  const v = await core.visit(s, ctx(), { studentId: 's3' });
  assert.ok(v.market.length >= 2);
});

test('trading: the server routes trade after the open check, live and staging copies', () => {
  for (const f of ['backend/functions/my-island.js', 'backend/functions-staging/my-island.js']) {
    const src = read(f);
    assert.ok(src.indexOf("action === 'trade'") > src.indexOf('await assertOpen('), f);
    assert.match(src, /core\.trade\(store, \{ \.\.\.ctx, purchaseId/);
  }
});

test('trading: the classmates list shows the resources each island has, so a boy knows whom to sail to', async () => {
  const s = tradeWorld();
  const r = await core.classmates(s, ctx());
  assert.deepEqual(r.classmates.find(c => c.id === 's2').res, ['wood', 'fish']);
  assert.deepEqual(r.classmates.find(c => c.id === 's3').res, [], 'not given yet: none shown (he gets them on his first visit or load)');
});

test('resources: a boy short of coins AND resources is told about the coins first (page and server agree)', async () => {
  const s = world(0, { coins: 100, items: { ...DONE }, res: { kinds: ['fish', 'wool'], have: {}, day: layout.dayNumber(NOW) } });
  await assert.rejects(core.spend(s, ctx('b1'), { kind: 'buy', itemId: 'bakery' }), e => e.code === 402 && e.need === 1400);
});

test('resources: the page shows the bar, needs on buildings, the classmate market and the earnings', () => {
  const html = read('my-island/index.html'), js = read('my-island/island.js'), css = read('my-island/island.css');
  assert.match(html, /<div class="goal"[^>]*><\/div>\s*<div class="resbar" id="resBar"/, 'the bar has its own row under the goal');
  assert.match(js, /function renderResBar\(/);
  assert.match(js, /Earned from trading/);
  assert.match(js, /data-trade="/);
  assert.match(js, /api\('trade', \{ studentId: state\.visiting\.id/);
  assert.match(js, /L\.needsFor\(it\.id, 1\)/);
  assert.match(js, /L\.needsFor\(c\.id, t\.level \+ 1\)/);
  assert.match(css, /\.resbar\{flex:none;display:flex;flex-wrap:wrap/, 'wraps instead of running off the screen');});

// ---------- buildings earn coins ----------
const town = (items, extra) => world(0, { coins: 100, items, ...(extra || {}) });
const at = (itemId, ago, more) => ({ itemId, level: 1, boughtAt: NOW - ago, x: 4, y: 2, ...(more || {}) });

test('what each thing earns a day: House 10, Bakery 25, other businesses 15, Beis Chabad, details and fun nothing', () => {
  const per = Object.fromEntries(layout.STARTER_CATALOG.map(i => [i.id, layout.earnPerDay(i)]));
  assert.deepEqual(per, { land: 0, house: 10, bakery: 25, 'beis-chabad': 0, tree: 0, 'flower-bed': 0, 'jump-block': 0, trampoline: 0, swings: 0 });
  assert.equal(layout.earnPerDay({ id: 'book-store', category: 'buildings' }), 15);
  assert.equal(layout.earnPerDay({ id: 'book-store', category: 'buildings', earn: 20 }), 20);
  assert.equal(layout.earnPerDay({ id: 'book-store', category: 'buildings', earn: 0 }), 0);
  assert.equal(layout.earnPerDay({ id: 'beis-chabad', category: 'buildings', earn: 50 }), 0, 'never, whatever is saved');
  assert.equal(layout.earnPerDay({ id: 'slide', category: 'fun', earn: 50 }), 0);
  assert.equal(layout.earnPerDay({ id: 'house', category: 'buildings' }), 10, 'a House the owner saved earlier keeps its amount');
});

test('coins build up by the clock and stop at 2 days; collecting puts them in his coins once', async () => {
  for (const [ago, want] of [[0, 0], [DAY / 10 - 1, 0], [DAY / 10, 1], [DAY / 2, 5], [DAY, 10], [2 * DAY - 1, 19], [2 * DAY, 20], [30 * DAY, 20]]) {
    const s = town({ h: at('house', ago) });
    const r = await core.collect(s, ctx(), { instanceId: 'h' });
    assert.equal(r.collected, want, String(ago / DAY));
    assert.equal(coins(s), 100 + want);
    assert.equal((await core.collect(s, ctx(), { instanceId: 'h' })).collected, 0, 'a second tap gets nothing');
    assert.equal(coins(s), 100 + want);
  }
  const b = town({ b: at('bakery', 9 * DAY) });
  assert.equal((await core.collect(b, ctx(), { instanceId: 'b' })).collected, 50);
  assert.equal(b.data.studentRewards.students.s1.rewardBalance, 0, 'points are never touched');
});

test('collecting often never earns more than the daily amount, and never loses the part of a coin', async () => {
  const s = town({ b: at('bakery', 0) });
  let total = 0;
  for (let t = 0; t <= DAY; t += 7 * 60 * 1000) total += (await core.collect(s, ctx('', { nowMs: NOW + t }), { instanceId: 'b' })).collected;
  total += (await core.collect(s, ctx('', { nowMs: NOW + DAY }), { instanceId: 'b' })).collected;
  assert.ok(total === 25 || total === 24, String(total));
});

test('what the browser sends never changes the amount; other things cannot be collected', async () => {
  const s = town({ h: at('house', DAY), bc: at('beis-chabad', 9 * DAY), t: at('trampoline', 9 * DAY), tr: at('tree', 9 * DAY), away: { itemId: 'house', level: 1, boughtAt: 1 } });
  s.coldStart = true;
  const r = await core.collect(s, ctx(), { instanceId: 'h', coins: 9999, earnFrom: 1, nowMs: NOW + 99 * DAY });
  assert.equal(r.collected, 10);
  for (const id of ['bc', 't', 'tr', 'away']) assert.equal((await core.collect(s, ctx(), { instanceId: id })).collected, 0, id);
  await assert.rejects(core.collect(s, ctx(), { instanceId: 'nope' }), e => e.code === 409);
  await assert.rejects(core.collect(s, ctx(), { instanceId: '../x' }), e => e.code === 400);
  assert.equal(coins(s), 110);
});

test('earned coins are free coins: they can never go back into points', async () => {
  const s = world(100);
  await core.exchange(s, ctx('x1'), { points: 10 });
  s.data.myIsland.islands.s1.items = { h: at('house', 9 * DAY) };
  const r = await core.collect(s, ctx(), { instanceId: 'h' });
  assert.equal(r.island.coins, 120);
  assert.deepEqual(r.island.returnable, { coins: 100, points: 10 });
});

test('a building earns only while it stands on the island; putting it away gives the waiting coins first', async () => {
  const s = town({ h: at('house', DAY), b: { itemId: 'bakery', level: 1, boughtAt: NOW - 9 * DAY } }, { land: 6 });
  const away = await core.place(s, ctx(), { instanceId: 'h', away: true });
  assert.equal(away.collected, 10);
  assert.equal(coins(s), 110);
  const later = { nowMs: NOW + 5 * DAY };
  await core.place(s, ctx('', later), { instanceId: 'h', x: 4, y: 2 });
  assert.equal((await core.collect(s, ctx('', later), { instanceId: 'h' })).collected, 0, 'nothing for the days in My things');
  await core.place(s, ctx('', later), { instanceId: 'b', x: 6, y: 2 });
  assert.equal((await core.collect(s, ctx('', later), { instanceId: 'b' })).collected, 0, 'the clock starts when it is placed');
  // Moving keeps the clock.
  const noon = { nowMs: NOW + 6 * DAY };
  await core.place(s, ctx('', noon), { instanceId: 'h', x: 4, y: 4 });
  assert.equal((await core.collect(s, ctx('', noon), { instanceId: 'h' })).collected, 10);
});

test('upgrading a building keeps its waiting coins', async () => {
  const s = world(0, { coins: 5000, res: PLENTY(), items: { ...DONE, h: at('house', DAY) } });
  await core.spend(s, ctx('u1'), { kind: 'upgrade', instanceId: 'h' });
  assert.equal((await core.collect(s, ctx(), { instanceId: 'h' })).collected, 10);
});

test('the owner sets what a building earns; a wrong amount is refused', async () => {
  const base = { id: 'book-store', name: 'Book store', category: 'buildings', picture: 'starter:house', levels: [{ price: 900 }] };
  assert.equal(core.cleanItem({ ...base, earn: 18 }).earn, 18);
  assert.equal('earn' in core.cleanItem(base), false);
  for (const earn of [-1, 1.5, 101, 'x']) assert.throws(() => core.cleanItem({ ...base, earn }), e => e.code === 400, String(earn));
  assert.equal('earn' in core.cleanItem({ ...base, id: 'beis-chabad', earn: 40 }), false);
  assert.equal('earn' in core.cleanItem({ ...base, category: 'details', earn: 40 }), false);
});

// ---------- the Beis Chabad brings people ----------
test('the Beis Chabad brings 1 person a day, up to 4 a level, and they count for the goals', async () => {
  const houses = Object.fromEntries([1, 2, 3, 4, 5].map(i => ['h' + i, { itemId: 'house', level: 1, boughtAt: 1 }]));
  const people = (ago, more) => layout.population(core.cleanIsland({ items: { ...houses, bc: { itemId: 'beis-chabad', level: 1, boughtAt: NOW - ago, ...(more || {}) } } }, NOW));
  assert.deepEqual([0, 1, 2, 3, 4, 40].map(d => people(d * DAY)), [20, 21, 22, 23, 24, 24]);
  assert.equal(layout.population(core.cleanIsland({ newcomers: 500, items: houses }, NOW)), 20, 'a saved number is never trusted');
  // 4 days later the 24 people of goal 4 are there without a 6th House; growing it makes room for 4 more, one a day.
  const s = world(0, { coins: 9000, res: PLENTY(), items: { ...houses, k: { itemId: 'bakery', level: 1, boughtAt: 1 }, bc: { itemId: 'beis-chabad', level: 1, boughtAt: NOW - 40 * DAY } } });
  const r = await core.spend(s, ctx('u1'), { kind: 'upgrade', instanceId: 'bc' });
  assert.equal(r.island.newcomers, 4, 'not all at once');
  const after = d => core.publicIsland(s.data.myIsland.islands.s1, NOW + d * DAY).newcomers;
  assert.deepEqual([1, 3, 4, 30].map(after), [5, 7, 8, 8]);
});

test('a visit shows the people but never the waiting coins', async () => {
  const s = memStore({ studentRewards: { students: { s1: { classId: 'c', name: 'A' }, s2: { classId: 'c', name: 'B' } }, enrollments: { c: { s1: true, s2: true } } },
    myIsland: { islands: { s2: { coins: 7, items: { h: at('house', 9 * DAY), bc: { itemId: 'beis-chabad', level: 1, boughtAt: NOW - 2 * DAY, x: 1, y: 1 } } } } } });
  const r = await core.visit(s, ctx(), { studentId: 's2' });
  assert.equal(r.island.newcomers, 2);
  assert.deepEqual(Object.keys(r.island.items.h).sort(), ['itemId', 'level', 'x', 'y']);
  assert.equal('coins' in r.island, false);
});

test('trade: if paying the seller fails at the last step, the buyer still gets a yes, and the seller is paid later, once', async () => {
  const s = classWorld();
  s.data.myIsland.islands.s1 = { coins: 500, items: {}, res: { kinds: ['stone', 'wool'], have: { stone: 4, wool: 4 }, day: layout.dayNumber(NOW) } };
  const tx = s.tx; let sellerWrites = 0;
  s.tx = (p, fn) => { if (p === 'myIsland/islands/s2' && ++sellerWrites === 2) return Promise.reject(new Error('network')); return tx(p, fn); };
  const r = await core.trade(s, ctx('tr1'), { studentId: 's2', resource: 'wood', qty: 2 });
  assert.equal(r.ok, true);
  assert.equal(r.island.res.have.wood, 2);
  assert.equal(islandOf(s, 's2').coins, 999, 'not paid yet');
  s.tx = tx;
  const later = NOW + core.STALE_MS + 1;
  await core.repairSales(s, 's2', later); await core.repairSales(s, 's2', later);
  assert.equal(islandOf(s, 's2').coins, 999 + r.cost);
});

test('trade: the connection drops right after the buyer paid: the purchase stands and the seller is paid', async () => {
  const s = classWorld();
  s.data.myIsland.islands.s1 = { coins: 500, items: {}, res: { kinds: ['stone', 'wool'], have: { stone: 4, wool: 4 }, day: layout.dayNumber(NOW) } };
  const tx = s.tx;
  s.tx = async (p, fn) => { const out = await tx(p, fn); if (p === 'myIsland/islands/s1') throw new Error('network'); return out; };
  const r = await core.trade(s, ctx('tr2'), { studentId: 's2', resource: 'wood', qty: 2 });
  assert.equal(r.ok, true);
  assert.equal(islandOf(s, 's1').coins, 500 - r.cost);
  assert.equal(islandOf(s, 's2').coins, 999 + r.cost);
  assert.equal(islandOf(s, 's2').res.have.wood, 4, 'the resources are not given back as well');
});

// ---------- the Market: always open, double the classmate price ----------
const marketWorld = (c, have) => world(50, { coins: c, items: {}, res: { kinds: ['wood', 'fish'], have: { wood: 4, fish: 4, ...(have || {}) }, day: layout.dayNumber(NOW) } });
test('the Market sells every resource at double the classmate price, with no classmates at all', async () => {
  for (const r of layout.RESOURCES) {
    assert.equal(layout.marketPrice(r.id), 2 * r.price);
    const s = marketWorld(500), had = islandOf(s, 's1').res.have[r.id] || 0;
    const out = await core.spend(s, ctx('m1'), { kind: 'market', resource: r.id, qty: 3, cost: 1, price: 1 });
    assert.equal(out.cost, 6 * r.price, 'the page cannot choose the price');
    assert.equal(out.coins, 500 - 6 * r.price);
    assert.equal(out.island.res.have[r.id], had + 3);
    assert.deepEqual(out.island.res.kinds, ['wood', 'fish'], 'a bought resource does not start growing');
    assert.equal((await core.spend(s, ctx('m1'), { kind: 'market', resource: r.id, qty: 3 })).repeated, true);
    assert.equal(coins(s), 500 - 6 * r.price, 'the same purchase twice is charged once');
    assert.equal(balance(s), 50, 'points are never touched');
  }
});
test('the Market refuses too few coins, too many, above the cap and things that are not resources; nothing changes', async () => {
  const s = marketWorld(100, { stone: 9 });
  let n = 0;
  const buy = (resource, qty) => core.spend(s, ctx('mk' + ++n), { kind: 'market', resource, qty });
  await assert.rejects(buy('wool', 2), e => e.code === 402 && e.need === 60);
  for (const [r, q] of [['stone', 2], ['wheat', 0], ['wheat', -1], ['wheat', 1.5], ['wheat', 6], ['wheat', 'x'], ['gold', 1], ['__proto__', 1]]) await assert.rejects(buy(r, q), e => e.code === 409, r + q);
  assert.equal(coins(s), 100);
  assert.equal(islandOf(s, 's1').res.have.stone, 9);
});
test('a boy alone in My Island can still build: he buys the missing wheat and stone in the Market', async () => {
  const s = world(0, { coins: 5000, items: { ...DONE }, res: { kinds: ['wood', 'fish'], have: { wood: 4, fish: 4 }, day: layout.dayNumber(NOW) } });
  await assert.rejects(core.spend(s, ctx('b1'), { kind: 'buy', itemId: 'bakery' }), e => e.code === 409 && /Market/.test(e.message));
  await core.spend(s, ctx('m1'), { kind: 'market', resource: 'wheat', qty: 3 });
  await core.spend(s, ctx('m2'), { kind: 'market', resource: 'stone', qty: 2 });
  const r = await core.spend(s, ctx('b2'), { kind: 'buy', itemId: 'bakery' });
  assert.equal(r.island.res.have.wheat, 0);
  assert.equal(r.coins, 5000 - 3 * 60 - 2 * 80 - 1500);
});

test('a full building\'s coin tag glows but never moves, so it can be tapped', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '../my-island/island.css'), 'utf8');
  const frames = css.match(/@keyframes isl-full\{(.*)\}/)[1];
  assert.match(frames, /box-shadow/);
  assert.doesNotMatch(frames, /transform|translate|top:|left:|margin|scale/);
});

// ---------- a save that goes wrong never erases an island (staging, 15 Dec 2026) ----------
// The worst Firebase does: the first call answered null, the second one is refused or crashes, and the null is saved.
const wipingTx = data => async (p, fn) => {
  let next;
  fn(null);
  try { next = fn(data[p]); if (next !== undefined && JSON.stringify(next, (k, v) => v === undefined ? '__blank' : v)?.includes('__blank')) throw new Error('undefined in property'); }
  catch (e) { data[p] = null; throw e; }
  if (next === undefined) return { committed: false, snapshot: { val: () => data[p] } };
  data[p] = next;
  return { committed: true, snapshot: { val: () => data[p] } };
};
test('a blank value, a bad number, a bad name or a crash in a save cancels it: the island stays exactly as it was', async () => {
  const island = { coins: 250, items: { h1: { itemId: 'house', level: 1 } } };
  const bad = [cur => ({ ...cur, log: { p1: { toLevel: undefined } } }), cur => ({ ...cur, coins: NaN }), cur => ({ ...cur, coins: Infinity }),
    cur => ({ ...cur, 'a.b': 1 }), () => { throw new Error('crash'); }];
  for (const make of bad) {
    const data = { i: structuredClone(island) };
    await assert.rejects(core.safeTx(wipingTx(data))('i', cur => cur === null ? null : make(cur)));
    assert.deepEqual(data.i, island);
  }
  const data = { i: structuredClone(island) };
  const ok = await core.safeTx(wipingTx(data))('i', cur => cur === null ? null : { ...cur, coins: 100, bought: null });
  assert.equal(ok.committed, true); assert.equal(data.i.coins, 100);
  assert.equal((await core.safeTx(wipingTx(data))('i', cur => cur === null ? null : undefined)).committed, false);
  assert.equal(data.i.coins, 100);
});
test('the server never uses a bare Firebase transaction: every one goes through safeTx', () => {
  for (const d of ['functions', 'functions-staging']) {
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../backend', d, 'my-island.js'), 'utf8');
    for (const line of src.split('\n').filter(l => l.includes('.transaction('))) assert.match(line, /core\.safeTx\(/);
    assert.match(src, /core\.safeTx\(/);
  }
});
