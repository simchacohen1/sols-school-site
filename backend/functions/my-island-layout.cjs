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
 *   picture: url or 'starter:<key>', levels: [{ price, picture? }], hidden: bool, order: number }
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
      levels: [{ price: 600 }, { price: 900 }, { price: 1300 }, { price: 1800 }, { price: 2400 }, { price: 3000 }] },
    { id: 'house', name: 'House', category: 'buildings', multi: true, picture: 'starter:house', order: 10, unlock: 1,
      levels: [{ price: 800 }, { price: 1200 }, { price: 1800 }] },
    { id: 'bakery', name: 'Bakery', category: 'buildings', multi: false, picture: 'starter:bakery', order: 20, unlock: 2,
      levels: [{ price: 1500 }, { price: 2200 }, { price: 3000 }] },
    { id: 'beis-chabad', name: 'Beis Chabad', category: 'buildings', multi: false, picture: 'starter:beis-chabad', order: 5, unlock: 1,
      levels: [{ price: 2000 }, { price: 3000 }, { price: 4500 }] },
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
  // ---------- the goal: grow the Beis Chabad ----------
  // The island level is the Beis Chabad's level + 1 (1 before he builds it). Each Beis Chabad level needs certain
  // buildings first (GOALS[n] = what he needs to reach Beis Chabad level n + 1). Each island level opens more land
  // (LAND_LIMIT), new shop items (item.unlock = the island level that opens it) and higher upgrade levels.
  var BEIS_CHABAD = 'beis-chabad';
  var GOALS = [
    { title: 'Build your Beis Chabad', needs: [{ itemId: 'house', count: 1, label: 'a House' }] },
    { title: 'Grow your Beis Chabad to level 2', needs: [{ itemId: 'bakery', count: 1, label: 'a Bakery' }, { itemId: 'house', count: 2, label: '2 Houses' }] },
    { title: 'Grow your Beis Chabad into a big center', needs: [{ itemId: 'bakery', count: 1, level: 2, label: 'Bakery at level 2' },
      { itemId: 'house', count: 3, label: '3 Houses' }, { itemId: 'tree', count: 2, label: '2 Trees' }, { itemId: 'flower-bed', count: 2, label: '2 Flower beds' }] }
  ];
  var LAND_LIMIT = [0, 1, 3, 5, 6]; // land steps open at island level 1, 2, 3, 4
  var MAX_ISLAND_LEVEL = LAND_LIMIT.length - 1;
  function itemsOf(island) {
    var items = island && island.items && typeof island.items === 'object' ? island.items : {};
    return Object.keys(items).map(function (k) { return items[k]; }).filter(function (it) { return it && it.itemId; });
  }
  function beisChabadLevel(island) {
    return itemsOf(island).reduce(function (m, it) { return it.itemId === BEIS_CHABAD ? Math.max(m, Math.floor(Number(it.level) || 1)) : m; }, 0);
  }
  function islandLevel(island) { return Math.min(MAX_ISLAND_LEVEL, 1 + beisChabadLevel(island)); }
  function landLimit(level) { return LAND_LIMIT[Math.max(1, Math.min(MAX_ISLAND_LEVEL, level))]; }
  // The highest level an upgrade may reach at this island level (the Beis Chabad itself follows the goals instead).
  function maxItemLevel(level) { return level >= 3 ? 99 : level; }
  // The goal he is working on now, with a tick per need. null when the Beis Chabad is as big as it gets.
  function currentGoal(island) {
    var bc = beisChabadLevel(island), goal = GOALS[bc];
    if (!goal) return null;
    var items = itemsOf(island);
    var needs = goal.needs.map(function (n) {
      var have = items.filter(function (it) { return it.itemId === n.itemId && (Number(it.level) || 1) >= (n.level || 1); }).length;
      return { itemId: n.itemId, count: n.count, level: n.level || 1, label: n.label, have: Math.min(have, n.count), done: have >= n.count };
    });
    return { toLevel: bc + 1, title: goal.title, needs: needs, done: needs.every(function (n) { return n.done; }), step: bc + 1, steps: GOALS.length };
  }
  // Why he cannot buy / upgrade this yet ('' = he can). kind 'buy' | 'upgrade' (toLevel) | 'land'.
  function lockReason(island, item, kind, toLevel) {
    var lv = islandLevel(island);
    if (kind === 'land') return (Number(island && island.land) || 0) >= landLimit(lv) && landLimit(lv) < LAND_LIMIT[MAX_ISLAND_LEVEL]
      ? 'Grow your Beis Chabad to get more land.' : '';
    if (!item) return '';
    var goalText = function (g) {
      var l = g.needs.filter(function (n) { return !n.done; }).map(function (n) { return n.label; });
      return l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l.join('');
    };
    if (item.id === BEIS_CHABAD && (kind === 'buy' || kind === 'upgrade')) {
      var g = currentGoal(island);
      if (g && !g.done) return 'First build ' + goalText(g) + '.';
      return '';
    }
    if (kind === 'buy' && (Number(item.unlock) || 1) > lv) return 'Opens at island level ' + item.unlock + '. Grow your Beis Chabad first.';
    if (kind === 'upgrade' && toLevel > maxItemLevel(lv)) return 'Level ' + toLevel + ' opens at island level ' + toLevel + '. Grow your Beis Chabad first.';
    return '';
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
    avatarDefaults: avatarDefaults, cleanAvatar: cleanAvatar, GOALS: GOALS, LAND_LIMIT: LAND_LIMIT, MAX_ISLAND_LEVEL: MAX_ISLAND_LEVEL,
    beisChabadLevel: beisChabadLevel, islandLevel: islandLevel, landLimit: landLimit, maxItemLevel: maxItemLevel, currentGoal: currentGoal, lockReason: lockReason, sizeOf: sizeOf, thingZ: thingZ, figureZ: figureZ, coverShare: coverShare, footprint: footprint, placeProblem: placeProblem, tilesFor: tilesFor, isOwnedTile: isOwnedTile, landLevel: landLevel, tileKey: key };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MyIslandLayout = api;
})(typeof window !== 'undefined' ? window : null);
