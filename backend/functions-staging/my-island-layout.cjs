/*
 * My Island: the island grid, the land steps and the starter shop. ONE source for the page (my-island/index.html), the
 * Add item page and the server (backend/functions/my-island-layout.cjs is an exact copy; tests/my-island-core.test.cjs
 * keeps them equal).
 *
 * The island is a grid of COLS x ROWS land tiles. A boy starts with START (a small square in the middle). Each land step
 * he buys adds the tiles of the next entry in LAND_STEPS, so the island grows outwards in visible pieces. The price of
 * each step is the catalog's "land" item levels (the owner can change them on the Add item page).
 *
 * Catalog item: { id, name, category: 'land'|'buildings'|'details', multi: bool (may own more than one),
 *   earn: coins a day (buildings only, see earnPerDay), picture: url or 'starter:<key>', levels: [{ price, picture? }], hidden: bool, order: number }
 *   Prices are in ISLAND COINS (boys trade Student Rewards points for coins in the Prize Store).
 *   levels[0].price = the price to buy it; levels[n].price = the price to upgrade it to level n+1.
 *   For 'land', levels[n].price = the price of land step n+1.
 */
(function (root) {
  'use strict';
  var COLS = 10, ROWS = 7;
  function range(a, b) { var out = []; for (var i = a; i <= b; i++) out.push(i); return out; }
  function col(c, r1, r2) { return range(r1, r2).map(function (r) { return [c, r]; }); }
  function row(r, c1, c2) { return range(c1, c2).map(function (c) { return [c, r]; }); }

  // The starter island: 4 x 3 tiles in the middle.
  var START = [].concat(row(2, 3, 6), row(3, 3, 6), row(4, 3, 6));
  // Each land step adds these tiles (6 steps fill the whole 10 x 7 grid).
  var LAND_STEPS = [
    [].concat(col(2, 2, 4), col(7, 2, 4)),
    row(1, 2, 7),
    row(5, 2, 7),
    [].concat(col(1, 1, 5), col(8, 1, 5)),
    [].concat(row(0, 1, 8), row(6, 1, 8)),
    [].concat(col(0, 0, 6), col(9, 0, 6))
  ];
  var CATEGORIES = [
    { id: 'land', name: 'Land' },
    { id: 'buildings', name: 'Buildings' },
    { id: 'details', name: 'Details' },
    { id: 'fun', name: 'Fun' }
  ];
  // Fun items: what the avatar does when he walks onto one (item.action).
  var FUN_ACTIONS = [
    { id: 'hop', name: 'Jumps up and down on it' },
    { id: 'bounce', name: 'Bounces high' },
    { id: 'swing', name: 'Swings' }
  ];
  function funAction(item) {
    if (!item || item.category !== 'fun') return '';
    return FUN_ACTIONS.some(function (a) { return a.id === item.action; }) ? item.action : 'hop';
  }
  var MAX_LEVELS = 5;
  var MAX_PRICE = 100000;

  var STARTER_CATALOG = [
    { id: 'land', name: 'More land', category: 'land', multi: false, picture: 'starter:land', order: 0,
      levels: [{ price: 200 }, { price: 300 }, { price: 500 }, { price: 1800 }, { price: 2400 }, { price: 3000 }] },
    { id: 'house', name: 'House', category: 'buildings', multi: true, picture: 'starter:house', order: 10, unlock: 1, earn: 10,
      levels: [{ price: 400 }, { price: 1200 }, { price: 1800 }] },
    { id: 'bakery', name: 'Bakery', category: 'buildings', multi: false, picture: 'starter:bakery', order: 20, unlock: 2, earn: 25,
      levels: [{ price: 1500 }, { price: 2200 }, { price: 3000 }] },
    { id: 'beis-chabad', name: 'Beis Chabad', category: 'buildings', multi: false, picture: 'starter:beis-chabad', order: 5, unlock: 1, earn: 0,
      levels: [{ price: 1000 }, { price: 3000 }, { price: 4500 }] },
    { id: 'tree', name: 'Tree', category: 'details', multi: true, picture: 'starter:tree', order: 40, unlock: 1,
      levels: [{ price: 200 }, { price: 450 }] },
    { id: 'flower-bed', name: 'Flower bed', category: 'details', multi: true, picture: 'starter:flower-bed', order: 50, unlock: 2,
      levels: [{ price: 150 }] },
    { id: 'jump-block', name: 'Jumping block', category: 'fun', multi: true, picture: 'starter:jump-block', order: 60, unlock: 1, action: 'hop',
      levels: [{ price: 300 }] },
    { id: 'trampoline', name: 'Trampoline', category: 'fun', multi: true, picture: 'starter:trampoline', order: 70, unlock: 2, action: 'bounce',
      levels: [{ price: 900 }] },
    { id: 'swings', name: 'Swings', category: 'fun', multi: true, picture: 'starter:swings', order: 80, unlock: 3, action: 'swing',
      levels: [{ price: 1200 }] }
  ];
  // ---------- the goal: people first, then the Beis Chabad ----------
  // Every House brings a family (FAMILY_SIZE people). The Beis Chabad is hidden (island, shop and goals) until
  // BEIS_CHABAD_PEOPLE live on the island; then the community needs one and building it is the next goal.
  // GOALS in order: the first two are before the Beis Chabad, GOALS[2] builds it, GOALS[2 + n] grows it to level n + 1.
  // A need is { itemId, count, level?, label } (that many of an item, at least that level) or { people, label }.
  // The island level is the Beis Chabad's level + 1 (1 before he builds it). Each island level opens more land
  // (LAND_LIMIT), new shop items (item.unlock = the island level that opens it) and higher upgrade levels.
  var BEIS_CHABAD = 'beis-chabad';
  var FAMILY_SIZE = 4, BEIS_CHABAD_PEOPLE = 20;
  var GOALS = [
    { title: 'Bring families to your island', needs: [{ itemId: 'house', count: 2, label: '2 Houses (a family in each)' }] },
    { title: 'Grow to ' + BEIS_CHABAD_PEOPLE + ' people', needs: [{ people: BEIS_CHABAD_PEOPLE, label: BEIS_CHABAD_PEOPLE + ' people live here' }] },
    { title: 'Build your Beis Chabad', beisChabad: true, needs: [{ people: BEIS_CHABAD_PEOPLE, label: BEIS_CHABAD_PEOPLE + ' people live here' }] },
    { title: 'Grow your Beis Chabad to level 2', beisChabad: true, needs: [{ itemId: 'bakery', count: 1, label: 'a Bakery' }, { people: 24, label: '24 people' }] },
    { title: 'Grow your Beis Chabad into a big center', beisChabad: true, needs: [{ itemId: 'bakery', count: 1, level: 2, label: 'Bakery at level 2' },
      { people: 32, label: '32 people' }, { itemId: 'tree', count: 2, label: '2 Trees' }, { itemId: 'flower-bed', count: 2, label: '2 Flower beds' }] }
  ];
  var BEFORE_BEIS_CHABAD = 2; // GOALS[0..1] come before it
  // Land steps open at island level 1, 2, 3, 4 (level 1 has room for 5 Houses and the Beis Chabad).
  // The way to the small Beis Chabad: 2 cheap land steps (200 + 300) + 5 Houses (5 x 400) + the Beis Chabad (1,000) = 3,500 coins.
  var LAND_LIMIT = [0, 4, 5, 6, 6];
  var MAX_ISLAND_LEVEL = LAND_LIMIT.length - 1;
  function itemsOf(island) {
    var items = island && island.items && typeof island.items === 'object' ? island.items : {};
    return Object.keys(items).map(function (k) { return items[k]; }).filter(function (it) { return it && it.itemId; });
  }
  function beisChabadLevel(island) {
    return itemsOf(island).reduce(function (m, it) { return it.itemId === BEIS_CHABAD ? Math.max(m, Math.floor(Number(it.level) || 1)) : m; }, 0);
  }
  // Everyone who lives on his island: a family per House he owns (placed or put away).
  function houseCount(island) { return itemsOf(island).filter(function (it) { return it.itemId === 'house'; }).length; }
  // Plus the people his Beis Chabad has brought (island.newcomers, worked out by the server: see newcomers below).
  function population(island) { return houseCount(island) * FAMILY_SIZE + Math.max(0, Math.floor(Number(island && island.newcomers) || 0)); }
  // May he see (and build) the Beis Chabad? Once there are enough people, or once he has one (older islands keep theirs).
  function beisChabadOpen(island) { return beisChabadLevel(island) > 0 || population(island) >= BEIS_CHABAD_PEOPLE; }
  function islandLevel(island) { return Math.min(MAX_ISLAND_LEVEL, 1 + beisChabadLevel(island)); }
  function landLimit(level) { return LAND_LIMIT[Math.max(1, Math.min(MAX_ISLAND_LEVEL, level))]; }
  // The highest level an upgrade may reach at this island level (the Beis Chabad itself follows the goals instead).
  function maxItemLevel(level) { return level >= 3 ? 99 : level; }
  function needState(island, n) {
    if (n.people) { var p = population(island); return { people: n.people, count: n.people, label: n.label, have: Math.min(p, n.people), done: p >= n.people }; }
    var have = itemsOf(island).filter(function (it) { return it.itemId === n.itemId && (Number(it.level) || 1) >= (n.level || 1); }).length;
    return { itemId: n.itemId, count: n.count, level: n.level || 1, label: n.label, have: Math.min(have, n.count), done: have >= n.count };
  }
  // The goal he is working on now, with a tick per need. null when the Beis Chabad is as big as it gets.
  // done = its needs are met (for a Beis Chabad goal: he may build or grow it now). beisChabad = the goal is about it.
  function currentGoal(island) {
    var bc = beisChabadLevel(island), i;
    if (bc > 0) i = BEFORE_BEIS_CHABAD + bc;
    else for (i = 0; i < BEFORE_BEIS_CHABAD; i++) if (!GOALS[i].needs.every(function (n) { return needState(island, n).done; })) break;
    var goal = GOALS[i];
    if (!goal) return null;
    var needs = goal.needs.map(function (n) { return needState(island, n); });
    return { toLevel: bc + 1, title: goal.title, needs: needs, done: needs.every(function (n) { return n.done; }), beisChabad: !!goal.beisChabad,
      step: i + 1, steps: GOALS.length, people: population(island) };
  }
  // Why he cannot buy / upgrade this yet ('' = he can). kind 'buy' | 'upgrade' (toLevel) | 'land'.
  // Before the Beis Chabad opens, no reason names it (it is still a surprise).
  function lockReason(island, item, kind, toLevel) {
    var lv = islandLevel(island), open = beisChabadOpen(island);
    var grow = open ? 'Grow your Beis Chabad first.' : 'Keep growing your island!';
    if (kind === 'land') return (Number(island && island.land) || 0) >= landLimit(lv) && landLimit(lv) < LAND_LIMIT[MAX_ISLAND_LEVEL]
      ? (open ? 'Grow your Beis Chabad to get more land.' : 'More land opens later. Keep growing your island!') : '';
    if (!item) return '';
    var goalText = function (g) {
      var l = g.needs.filter(function (n) { return !n.done; }).map(function (n) { return n.label; });
      return l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l.join('');
    };
    if (item.id === BEIS_CHABAD && (kind === 'buy' || kind === 'upgrade')) {
      if (!open) return 'Your island needs ' + BEIS_CHABAD_PEOPLE + ' people first.';
      var g = currentGoal(island);
      if (g && !g.done) return 'First you need ' + goalText(g) + '.';
      return '';
    }
    if (kind === 'buy' && (Number(item.unlock) || 1) > lv) return 'Opens at island level ' + item.unlock + '. ' + grow;
    if (kind === 'upgrade' && toLevel > maxItemLevel(lv)) return 'Level ' + toLevel + ' opens at island level ' + toLevel + '. ' + grow;
    return '';
  }
  // ---------- natural resources and trading ----------
  // Every island has 2 or 3 natural resources (res.kinds), given once by the server when the island is first opened
  // (older islands get theirs the same way). Each one regrows RES_REGROW a day (New York days) up to RES_CAP, so nobody
  // can stockpile; he can never hold more than RES_CAP of any resource, his own or bought. Some buildings need resources
  // (RES_NEEDS); a resource his island does not have he buys on a classmate's island, at the fixed price below, with
  // island coins that go straight to that classmate. Saved on the island as res: { kinds: [ids], have: { id: n }, day }.
  var RESOURCES = [
    { id: 'wood', name: 'Wood', icon: '🪵', price: 30 },
    { id: 'stone', name: 'Stone', icon: '🪨', price: 40 },
    { id: 'fish', name: 'Fish', icon: '🐟', price: 30 },
    { id: 'wheat', name: 'Wheat', icon: '🌾', price: 30 },
    { id: 'wool', name: 'Wool', icon: '🧶', price: 40 }
  ];
  var RES_START = 4, RES_REGROW = 2, RES_CAP = 10, MAX_TRADE = 5;
  // What an item needs at each level: RES_NEEDS[itemId][level - 1] (level 1 = buying it). The first House needs nothing,
  // so the first goal never waits for a classmate.
  var RES_NEEDS = {
    'house': [null, { wood: 2 }, { wood: 2, stone: 2 }],
    'bakery': [{ wheat: 3, stone: 2 }, { wheat: 3, fish: 2 }, { wheat: 4, stone: 3 }],
    'beis-chabad': [{ stone: 3, wood: 3 }, { stone: 4, wool: 2 }, { stone: 5, wood: 4, wool: 2 }],
    'trampoline': [{ wool: 2 }],
    'swings': [{ wood: 2 }]
  };
  // His own island's Market sells every resource, always, at MARKET_TIMES the classmate price, so nobody is ever stuck when
  // few classmates have opened My Island. Sailing to a classmate stays the cheaper way (and the coins help the classmate).
  var MARKET_TIMES = 2;
  function marketPrice(id) { var r = resource(id); return r ? r.price * MARKET_TIMES : 0; }
  function resource(id) { return RESOURCES.filter(function (r) { return r.id === id; })[0] || null; }
  function needsFor(itemId, toLevel) {
    var list = RES_NEEDS[itemId], n = list && list[Math.max(1, Math.floor(Number(toLevel) || 1)) - 1], out = {};
    if (n) Object.keys(n).forEach(function (k) { if (resource(k) && n[k] > 0) out[k] = n[k]; });
    return out;
  }
  // The day number in New York (whole days since 1970), so the regrowth comes once a school day, not at UTC midnight.
  function dayNumber(ms) {
    var d = new Date(Number(ms) || 0), y, m, dd;
    try {
      var parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(d);
      parts.forEach(function (p) { if (p.type === 'year') y = +p.value; if (p.type === 'month') m = +p.value; if (p.type === 'day') dd = +p.value; });
    } catch (_) { /* no time zones: UTC */ }
    if (!(y && m && dd)) { y = d.getUTCFullYear(); m = d.getUTCMonth() + 1; dd = d.getUTCDate(); }
    return Math.floor(Date.UTC(y, m - 1, dd) / 864e5);
  }
  // A saved res made safe, with the regrowth up to today added. kinds = [] for an island that has none yet.
  function cleanRes(raw, nowMs) {
    var r = raw && typeof raw === 'object' ? raw : {}, kinds = [], have = {};
    var rk = Array.isArray(r.kinds) ? r.kinds : r.kinds && typeof r.kinds === 'object' ? Object.keys(r.kinds).map(function (k) { return r.kinds[k]; }) : [];
    rk.forEach(function (k) { if (resource(k) && kinds.indexOf(k) < 0 && kinds.length < 3) kinds.push(k); });
    var rh = r.have && typeof r.have === 'object' ? r.have : {};
    RESOURCES.forEach(function (x) { have[x.id] = Math.max(0, Math.min(99, Math.floor(Number(rh[x.id]) || 0))); });
    var today = dayNumber(nowMs), day = Math.floor(Number(r.day) || 0);
    if (!day || day > today) day = today;
    var grow = (today - day) * RES_REGROW;
    if (grow > 0) kinds.forEach(function (k) { if (have[k] < RES_CAP) have[k] = Math.min(RES_CAP, have[k] + grow); });
    return { kinds: kinds, have: have, day: today };
  }
  // What he still lacks for these needs: [{ id, need, have, short }] (empty = he has it all).
  function missingFor(res, needs) {
    var have = (res && res.have) || {};
    return Object.keys(needs || {}).map(function (k) { var h = Number(have[k]) || 0; return { id: k, need: needs[k], have: h, short: needs[k] - h }; })
      .filter(function (m) { return m.short > 0; });
  }
  function needsText(needs) {
    return Object.keys(needs || {}).map(function (k) { var x = resource(k); return needs[k] + ' ' + x.icon + ' ' + x.name; }).join(' + ');
  }
  function hashText(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; }
  // The resources a new island gets: 2 or 3 (by its id), the ones fewest classmates have first, so a class has them all.
  // counts = { resourceId: how many classmates' islands have it }.
  function chooseResources(id, counts) {
    var c = counts || {}, n = hashText(id + ':n') % 2 ? 3 : 2;
    return RESOURCES.map(function (r) { return { id: r.id, c: Number(c[r.id]) || 0, h: hashText(id + ':' + r.id) }; })
      .sort(function (a, b) { return a.c - b.c || a.h - b.h; }).slice(0, n).map(function (r) { return r.id; });
  }

  // ---------- buildings earn coins ----------
  // Every business on his island earns coins by itself: House 10 a day (rent), Bakery 25 a day (bread), any other
  // building the owner adds DEFAULT_EARN unless he sets its own amount on the Add item page (item.earn, 0 = nothing).
  // The coins wait on the building, at most EARN_DAYS days' worth, until he taps it. The Beis Chabad, details and fun
  // items earn nothing. Only a building standing on the island earns: its clock (earnFrom) starts when he places it.
  // The server does the counting with its own clock; the page uses the same function only to show the number.
  var DAY_MS = 24 * 60 * 60 * 1000, EARN_DAYS = 2, DEFAULT_EARN = 15, MAX_EARN = 100;
  function earnPerDay(item) {
    if (!item || item.category !== 'buildings' || item.id === BEIS_CHABAD) return 0;
    var n = Number(item.earn);
    if (item.earn == null || !Number.isFinite(n)) {
      var own = STARTER_CATALOG.filter(function (i) { return i.id === item.id; })[0];
      n = own ? own.earn : DEFAULT_EARN;
    }
    return Math.max(0, Math.min(MAX_EARN, Math.floor(n)));
  }
  // What is waiting on building `it` at `now`: { coins, full, from }. from = where its clock stands after collecting
  // (the part of a coin not finished yet is kept, unless the building was full).
  function earned(it, item, now) {
    var per = earnPerDay(item), none = { coins: 0, full: false, from: now };
    if (!it || !per || !Number.isInteger(it.x) || !Number.isInteger(it.y)) return none;
    var start = Number(it.earnFrom) || Number(it.boughtAt) || 0, time = now - start;
    if (!(time > 0)) return none;
    if (time >= EARN_DAYS * DAY_MS) return { coins: per * EARN_DAYS, full: true, from: now };
    var coins = Math.floor(time * per / DAY_MS);
    return { coins: coins, full: false, from: start + Math.ceil(coins * DAY_MS / per) };
  }
  // ---------- the Beis Chabad brings people ----------
  // No coins: instead one new person moves to the island every day, up to NEWCOMERS_PER_LEVEL for each Beis Chabad level.
  // They count as people for the goals. it.people = how many had come when it last grew, it.peopleFrom = since when the
  // next ones are counted (so growing it makes room for more people over time, not all at once).
  var NEWCOMERS_PER_LEVEL = 4;
  function newcomers(it, now) {
    if (!it || it.itemId !== BEIS_CHABAD) return { people: 0, max: 0, from: now };
    var max = NEWCOMERS_PER_LEVEL * Math.max(1, Math.floor(Number(it.level) || 1));
    var had = Math.max(0, Math.floor(Number(it.people) || 0)), start = Number(it.peopleFrom) || Number(it.boughtAt) || 0;
    var days = Math.max(0, Math.floor((now - start) / DAY_MS)), full = had + days >= max;
    return { people: Math.min(max, had + days), max: max, from: full ? now : start + days * DAY_MS };
  }
  // ---------- the avatar ----------
  // One avatar per boy, drawn from picture layers (my-island/art/avatar/*.webp, all the same size, stacked: the base boy,
  // then one layer per part). Only choices that have a picture are offered; more come as their pictures are made.
  // price 0 = free for everyone, a price = bought once with island coins (then his to wear any time).
  // The look and what he owns are saved on his island (avatar: { look, owned }).
  function opt(id, name, price, layer) { return { id: id, name: name, price: price || 0, layer: layer }; }
  var AVATAR_BASE = 'base';
  var AVATAR_PARTS = [
    { id: 'hair', name: 'Hair', options: [opt('short', 'Short', 0, 'hair-short'), opt('curly', 'Curly', 0, 'hair-curly'),
      opt('wavy', 'Wavy', 0, 'hair-wavy'), opt('buzz', 'Buzz cut', 0, 'hair-buzz')] },
    { id: 'beard', name: 'Beard', options: [opt('none', 'No beard', 0, ''), opt('short', 'Short beard', 0, 'beard-short'), opt('full', 'Full beard', 0, 'beard-full')] },
    // The knitted kippah is part of the base picture (and every hair layer); the others are drawn over it.
    { id: 'kippah', name: 'Kippah', options: [opt('knitted', 'Knitted', 0, ''), opt('velvet', 'Black velvet', 0, 'kippah-velvet'),
      opt('gold-rim', 'Gold rim', 600, 'kippah-gold')] },
    { id: 'clothes', name: 'Clothes', options: [opt('white-shirt', 'White shirt', 0, 'shirt-white'), opt('polo', 'Navy polo', 250, 'shirt-polo'),
      opt('sweater', 'Striped sweater', 250, 'shirt-sweater'), opt('vest', 'Dark vest', 400, 'shirt-vest'), opt('jacket', 'Suit jacket', 900, 'shirt-jacket')] }
  ];
  // Layers stack in this order (bottom to top), whatever order the builder lists the parts in: the beard lies over the
  // collar, the kippah over the hair.
  var AVATAR_STACK = ['clothes', 'hair', 'beard', 'kippah'];
  function avatarOption(part, id) {
    var p = AVATAR_PARTS.filter(function (x) { return x.id === part; })[0];
    return p ? p.options.filter(function (o) { return o.id === id; })[0] || null : null;
  }
  function avatarDefaults() {
    return { hair: 'short', beard: 'none', kippah: 'knitted', clothes: 'white-shirt' };
  }
  // The picture layers for a look, bottom to top.
  function avatarLayers(look) {
    return [AVATAR_BASE].concat(AVATAR_STACK.map(function (id) {
      var o = avatarOption(id, look && look[id]) || avatarOption(id, avatarDefaults()[id]); return o.layer;
    }).filter(Boolean));
  }
  // A saved avatar made safe: every part a real option, worn only if free or owned; owned = "part:id" keys of real priced options.
  function cleanAvatar(raw) {
    var a = raw && typeof raw === 'object' ? raw : {}, look = {}, owned = {}, d = avatarDefaults();
    var ownedRaw = a.owned && typeof a.owned === 'object' ? a.owned : {};
    Object.keys(ownedRaw).forEach(function (k) {
      var p = String(k).split(':'), o = avatarOption(p[0], p[1]);
      if (ownedRaw[k] === true && o && o.price > 0) owned[k] = true;
    });
    var l = a.look && typeof a.look === 'object' ? a.look : {};
    AVATAR_PARTS.forEach(function (p) {
      var o = avatarOption(p.id, String(l[p.id] || ''));
      look[p.id] = o && (o.price === 0 || owned[p.id + ':' + o.id]) ? o.id : d[p.id];
    });
    return { look: look, owned: owned };
  }
  // How many tiles an item stands on: buildings 2 x 2, everything else 1 x 1. Its (x, y) is the back corner tile
  // (smallest column and row); it covers x..x+size-1 and y..y+size-1.
  // Drawing order on the island (CSS z-index). A thing is sorted by its front tile (x + y of the tile nearest the viewer).
  // A small thing on the same row as a building's front tile stands beside it, outside its walls, so it is drawn in front
  // (+1); a figure (the boy) is drawn in front of whatever he stands on (+2).
  function thingZ(x, y, size) { var s = size || 1; return 100 + (x + y + 2 * s - 2) * 4 + (s > 1 ? 0 : 1); }
  function figureZ(c, r) { return 100 + (c + r) * 4 + 2; }
  // How much of box b (left, top, width, height) box a covers, 0..1. Used to make a building see-through when it hides the boy.
  function coverShare(a, b) {
    var w = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
    var h = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
    var area = b.width * b.height;
    return w > 0 && h > 0 && area > 0 ? (w * h) / area : 0;
  }
  function sizeOf(item) { return item && item.category === 'buildings' ? 2 : 1; }
  function footprint(x, y, size) {
    var out = [];
    for (var dx = 0; dx < size; dx++) for (var dy = 0; dy < size; dy++) out.push(key(x + dx, y + dy));
    return out;
  }
  // Can item `iid` stand at (x, y)? All its tiles are his land and no other placed item covers any of them.
  // items: { iid: { itemId, x, y } }, catalog: { itemId: item } (or an array). Returns '' or the reason.
  function placeProblem(level, items, catalog, iid, x, y) {
    var cat = Array.isArray(catalog) ? catalog.reduce(function (m, i) { m[i.id] = i; return m; }, {}) : (catalog || {});
    var me = items[iid];
    if (!me) return 'That is not on your island.';
    var land = tilesFor(level), mine = footprint(x, y, sizeOf(cat[me.itemId]));
    if (!mine.every(function (k) { return land[k]; })) return 'That spot is water. Buy more land to build there.';
    var taken = {};
    Object.keys(items).forEach(function (id) {
      var o = items[id];
      if (id === iid || !Number.isInteger(o.x) || !Number.isInteger(o.y)) return;
      footprint(o.x, o.y, sizeOf(cat[o.itemId])).forEach(function (k) { taken[k] = true; });
    });
    if (mine.some(function (k) { return taken[k]; })) return 'Something is already there.';
    return '';
  }

  function key(c, r) { return c + ',' + r; }
  function landLevel(island) {
    var n = Math.floor(Number(island && island.land) || 0);
    return Math.max(0, Math.min(LAND_STEPS.length, n));
  }
  // Every tile the boy owns at this land level, as "c,r" keys.
  function tilesFor(level) {
    var out = {};
    START.forEach(function (t) { out[key(t[0], t[1])] = true; });
    for (var i = 0; i < Math.min(level, LAND_STEPS.length); i++) LAND_STEPS[i].forEach(function (t) { out[key(t[0], t[1])] = true; });
    return out;
  }
  function isOwnedTile(level, c, r) { return tilesFor(level)[key(c, r)] === true; }

  var api = { FUN_ACTIONS: FUN_ACTIONS, funAction: funAction, COLS: COLS, ROWS: ROWS, START: START, LAND_STEPS: LAND_STEPS, CATEGORIES: CATEGORIES, MAX_LEVELS: MAX_LEVELS,
    MAX_PRICE: MAX_PRICE, STARTER_CATALOG: STARTER_CATALOG, AVATAR_PARTS: AVATAR_PARTS, AVATAR_BASE: AVATAR_BASE, avatarLayers: avatarLayers, avatarOption: avatarOption,
    avatarDefaults: avatarDefaults, cleanAvatar: cleanAvatar, GOALS: GOALS, FAMILY_SIZE: FAMILY_SIZE, BEIS_CHABAD_PEOPLE: BEIS_CHABAD_PEOPLE,
    population: population, houseCount: houseCount, beisChabadOpen: beisChabadOpen, LAND_LIMIT: LAND_LIMIT, MAX_ISLAND_LEVEL: MAX_ISLAND_LEVEL,
    DAY_MS: DAY_MS, EARN_DAYS: EARN_DAYS, DEFAULT_EARN: DEFAULT_EARN, MAX_EARN: MAX_EARN, earnPerDay: earnPerDay, earned: earned,
    NEWCOMERS_PER_LEVEL: NEWCOMERS_PER_LEVEL, newcomers: newcomers,
    beisChabadLevel: beisChabadLevel, islandLevel: islandLevel, landLimit: landLimit, maxItemLevel: maxItemLevel, currentGoal: currentGoal, lockReason: lockReason, sizeOf: sizeOf, thingZ: thingZ, figureZ: figureZ, coverShare: coverShare, footprint: footprint, placeProblem: placeProblem, tilesFor: tilesFor, isOwnedTile: isOwnedTile, landLevel: landLevel, tileKey: key,
    RESOURCES: RESOURCES, RES_START: RES_START, RES_REGROW: RES_REGROW, RES_CAP: RES_CAP, MAX_TRADE: MAX_TRADE, RES_NEEDS: RES_NEEDS,
    MARKET_TIMES: MARKET_TIMES, marketPrice: marketPrice, resource: resource, needsFor: needsFor, dayNumber: dayNumber, cleanRes: cleanRes, missingFor: missingFor, needsText: needsText, chooseResources: chooseResources };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MyIslandLayout = api;
})(typeof window !== 'undefined' ? window : null);
