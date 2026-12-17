/* My Island (student page). Every purchase and every move goes to the server (myIslandAction). Prices are in ISLAND
   COINS (state.balance here); a boy gets coins by trading Student Rewards points in the Prize Store. With no boy signed
   in (a teacher looking at the page), it runs a preview with sample coins where nothing is saved. */
(function () {
  'use strict';
  var L = window.MyIslandLayout, ART = window.MyIslandArt, AV = window.MyIslandAvatar;
  var FUNCTIONS_BASE = 'https://us-central1-b3-games.cloudfunctions.net';
  var LOGIN_URL = FUNCTIONS_BASE + '/studentRewardsLogin';
  var API_URL = FUNCTIONS_BASE + '/myIslandAction';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  var state = {
    preview: false, auth: null, db: null, studentId: '', name: '',
    catalog: [], island: { land: 0, items: {}, tiles: [] }, balance: 0, // balance = island coins
    points: 0, coinsPerPoint: 10,
    tab: 'buildings', selected: null, // {type:'shop', id} | {type:'thing', id}
    placing: null, busy: false, boy: null, T: 60,
    residents: [], residentsFor: '', // the people who live on the island (a family per House), walking around
    clock: 0, collecting: {}, // clock = server time minus this computer's; collecting = buildings tapped, waiting for the server
    home: null, visiting: null, // visiting a classmate: home = his own island, island = the classmate's (read-only), visiting = { id, name, market }
    tradeQty: {} // visiting: how many of each resource he is about to buy
  };
  var TABS = [{ id: 'land', name: 'Land' }, { id: 'buildings', name: 'Buildings' }, { id: 'details', name: 'Details' }, { id: 'fun', name: 'Fun' }, { id: 'mine', name: 'My things' }];

  // ---------- server ----------
  function app() {
    var name = 'MyIslandStudent', a;
    try { a = firebase.app(name); } catch (_) { a = firebase.initializeApp(window.B3_FIREBASE_CONFIG, name); }
    return a;
  }
  // The owner's school-wide switch (Owner Admin, Tools ON / OFF). While it is OFF this page never talks to the island server,
  // not even behind the "Coming soon" cover: loading an island there can add coins to it. Resolves true when My Island is ON.
  var switchedOff = false;
  function ownerSwitchOn() {
    return new Promise(function (resolve, reject) {
      setTimeout(function () { reject(new Error('Could not open My Island. Check the internet and try again.')); }, 15000);
      app().database().ref('b3Games/siteSettings/games/my-island').on('value', function (s) {
        var was = switchedOff; switchedOff = s.val() === false;
        if (was && !switchedOff) location.reload(); else resolve(!switchedOff);
      }, reject);
    });
  }
  function boySignedIn() { return !!(sessionStorage.getItem('b3Games_studentId') || sessionStorage.getItem('posukPractice_studentId')); }
  async function signIn() {
    var id = sessionStorage.getItem('b3Games_studentId') || sessionStorage.getItem('posukPractice_studentId') || '';
    var name = sessionStorage.getItem('b3Games_studentName') || sessionStorage.getItem('posukPractice_studentName') || '';
    var pin = sessionStorage.getItem('b3Games_classPin') || '';
    if (!(id && name && pin)) return false;
    var a = app();
    state.auth = a.auth(); state.db = a.database(); state.name = name;
    var r = await fetch(LOGIN_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ b3StudentId: id, name: name, pin: pin, classId: sessionStorage.getItem('b3Games_studentClass') || '' }) });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(j.error || 'Could not open your points.');
    await state.auth.signInWithCustomToken(j.customToken);
    state.studentId = j.studentId;
    return true;
  }
  async function api(action, payload) {
    if (state.preview) return previewApi(action, payload || {});
    if (switchedOff) throw new Error('My Island is not open yet.');
    var user = state.auth && state.auth.currentUser;
    if (!user) throw new Error('Please sign in again.');
    var token = await user.getIdToken();
    var r = await fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(30000), body: JSON.stringify(Object.assign({ action: action }, payload || {})) });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) { var e = new Error(j.error || 'Something went wrong. Try again.'); e.need = j.need; throw e; }
    return j;
  }
  function newId() { return (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).replace(/[^A-Za-z0-9]/g, '').slice(0, 32); }

  // Preview (no boy signed in): the same rules, run here, with sample coins. Nothing is saved.
  function previewApi(action, p) {
    var items = state.island.items, cat = {};
    state.catalog.forEach(function (i) { cat[i.id] = i; });
    function done(extra) {
      state.island.newcomers = 0;
      Object.keys(items).forEach(function (k) { state.island.newcomers = Math.max(state.island.newcomers, L.newcomers(items[k], now()).people); });
      state.island.tiles = Object.keys(L.tilesFor(state.island.land)); state.island.coins = state.balance;
      return Object.assign({ ok: true, island: state.island, coins: state.balance }, extra || {});
    }
    if (action === 'collect') {
      var bld = items[p.instanceId], e1 = L.earned(bld, cat[bld.itemId], now());
      bld.earnFrom = e1.from; state.balance += e1.coins; return done({ collected: e1.coins });
    }
    // Preview: one sample classmate with a small built island.
    if (action === 'classmates') return { ok: true, classmates: [{ id: 'sample', name: 'Sample', look: { hair: 'curly', clothes: 'polo' }, land: 2, res: ['wheat', 'wool', 'fish'] }] };
    if (action === 'market-buy') {
      var mr = L.resource(p.resource), mc = L.marketPrice(p.resource) * p.qty, mh = state.island.res.have;
      if (state.balance < mc) throw new Error('You need ' + (mc - state.balance) + ' more coins for this.');
      if (mh[mr.id] + p.qty > L.RES_CAP) throw new Error('You can hold up to ' + L.RES_CAP + ' ' + mr.name + '. Use some first.');
      state.balance -= mc; mh[mr.id] += p.qty; return done({ kind: 'market', cost: mc, itemId: mr.id });
    }
    if (action === 'trade') {
      var rr = L.resource(p.resource), m = previewMarket.filter(function (x) { return x.id === p.resource; })[0], mine = state.home.res, qc = rr.price * p.qty;
      if (!m || m.left < p.qty) throw new Error('Only ' + (m ? m.left : 0) + ' ' + rr.name + ' left here.');
      if (state.balance < qc) throw new Error('You need ' + (qc - state.balance) + ' more coins for this.');
      if (mine.have[p.resource] + p.qty > L.RES_CAP) throw new Error('You can hold up to ' + L.RES_CAP + ' ' + rr.name + '. Use some first.');
      m.left -= p.qty; state.balance -= qc; mine.have[p.resource] += p.qty; state.home.coins = state.balance;
      return { ok: true, kind: 'trade', resource: p.resource, qty: p.qty, cost: qc, coins: state.balance, island: state.home, market: previewMarket };
    }
    if (action === 'visit') return { ok: true, name: 'Sample', market: previewMarket, island: { land: 2, tiles: [], avatar: { look: { hair: 'curly', clothes: 'polo' }, owned: {} },
      items: { v1: { itemId: 'house', level: 2, x: 2, y: 1 }, v2: { itemId: 'beis-chabad', level: 1, x: 5, y: 1 }, v3: { itemId: 'tree', level: 2, x: 4, y: 3 }, v4: { itemId: 'trampoline', level: 1, x: 6, y: 3 }, v5: { itemId: 'swings', level: 1, x: 7, y: 2 }, v6: { itemId: 'jump-block', level: 1, x: 3, y: 4 } } } };
    if (action === 'avatar') {
      var mine = avatar();
      L.AVATAR_PARTS.forEach(function (pt) {
        var o = L.avatarOption(pt.id, p.look[pt.id]);
        if (o && o.price > 0 && !mine.owned[pt.id + ':' + o.id]) throw new Error('Buy the ' + o.name + ' first.');
      });
      state.island.avatar = L.cleanAvatar({ look: p.look, owned: mine.owned }); return done();
    }
    if (action === 'avatar-buy') {
      var o2 = L.avatarOption(p.part, p.optionId), a2 = avatar();
      if (state.balance < o2.price) throw new Error('You need ' + (o2.price - state.balance) + ' more coins for this.');
      state.balance -= o2.price; a2.owned[p.part + ':' + o2.id] = true; a2.look[p.part] = o2.id; state.island.avatar = a2;
      return done({ kind: 'avatar', cost: o2.price });
    }
    if (action === 'place') {
      var it = items[p.instanceId];
      if (p.away) { delete it.x; delete it.y; return done(); }
      var why = L.placeProblem(state.island.land, items, state.catalog, p.instanceId, p.x, p.y);
      if (why) throw new Error(why);
      it.x = p.x; it.y = p.y; return done();
    }
    var cost, to, why;
    if (action === 'land') why = L.lockReason(state.island, null, 'land');
    if (action === 'buy') why = L.lockReason(state.island, cat[p.itemId], 'buy');
    if (action === 'upgrade') why = L.lockReason(state.island, cat[items[p.instanceId].itemId], 'upgrade', items[p.instanceId].level + 1);
    if (why) throw new Error(why);
    var needs = action === 'buy' ? L.needsFor(p.itemId, 1) : action === 'upgrade' ? L.needsFor(items[p.instanceId].itemId, items[p.instanceId].level + 1) : {};
    var miss = L.missingFor(state.island.res, needs);
    if (miss.length) throw new Error('You need ' + miss.map(function (m) { var x = L.resource(m.id); return m.short + ' more ' + x.icon + ' ' + x.name; }).join(' and ') + '. Sail ⛵ to a classmate\u2019s island to buy it, or buy it in the Market.');
    if (action === 'land') { var land = cat.land; cost = land.levels[state.island.land].price; to = state.island.land + 1; }
    if (action === 'buy') { cost = cat[p.itemId].levels[0].price; to = 1; }
    if (action === 'upgrade') { var x = items[p.instanceId]; cost = cat[x.itemId].levels[x.level].price; to = x.level + 1; }
    if (state.balance < cost) { var e = new Error('You need ' + (cost - state.balance) + ' more coins for this.'); e.need = cost - state.balance; throw e; }
    state.balance -= cost;
    Object.keys(needs).forEach(function (k) { state.island.res.have[k] -= needs[k]; });
    if (action === 'land') state.island.land = to;
    // As if bought 3 days ago, so a teacher sees the waiting coins (and the Beis Chabad's new people) right away.
    if (action === 'buy') items[p.purchaseId] = { itemId: p.itemId, level: 1, boughtAt: now() - 3 * L.DAY_MS };
    if (action === 'upgrade') items[p.instanceId].level = to;
    return done({ kind: action, cost: cost, toLevel: to, instanceId: action === 'buy' ? p.purchaseId : p.instanceId, itemId: p.itemId });
  }

  var previewMarket = [{ id: 'wheat', left: 6, price: 30 }, { id: 'wool', left: 4, price: 40 }, { id: 'fish', left: 2, price: 30 }];

  // ---------- helpers ----------
  var statusTimer = 0;
  function say(text, kind) {
    var el = $('status'); el.textContent = text || ''; el.className = 'status' + (kind ? ' ' + kind : '');
    clearTimeout(statusTimer); if (text) statusTimer = setTimeout(function () { el.textContent = ''; el.className = 'status'; }, 5000);
  }
  function item(id) { return state.catalog.find(function (i) { return i.id === id; }); }
  function pictureFor(it, level) {
    var lv = it.levels[Math.max(0, (level || 1) - 1)] || {};
    var pic = lv.picture || it.picture || '';
    if (/^starter:/.test(pic)) return ART.draw(pic, level || 1) || '';
    if (/^https:\/\//.test(pic)) return '<img src="' + esc(pic) + '" alt="" loading="lazy">';
    return '';
  }
  // ---------- resources ----------
  // His own island's resources (also while visiting, when state.island is the classmate's).
  function myRes() { var i = state.home || state.island; return (i && i.res) || { kinds: [], have: {}, cap: L.RES_CAP, regrow: L.RES_REGROW }; }
  function resIcon(id) { var r = L.resource(id); return r ? r.icon : ''; }
  // "3 🌾" chips for an item's needs, red where he is short.
  function needsChips(needs) {
    var have = myRes().have || {};
    return Object.keys(needs).map(function (k) {
      var short = (have[k] || 0) < needs[k], r = L.resource(k);
      return '<span class="res-need' + (short ? ' short' : '') + '" title="' + esc(needs[k] + ' ' + r.name + (short ? ' (you have ' + (have[k] || 0) + ')' : '')) + '">' + needs[k] + ' ' + r.icon + '</span>';
    }).join('');
  }
  function needsLine(needs) {
    if (!Object.keys(needs).length) return '';
    var miss = L.missingFor(myRes(), needs);
    return '<div class="needs-line"><span>Needs:</span>' + needsChips(needs) +
      (miss.length ? '<span class="needs-tip">' + esc(miss.map(function (m) { return 'need ' + m.short + ' more ' + L.resource(m.id).name; }).join(', ')) +
        (miss.some(function (m) { return myRes().kinds.indexOf(m.id) < 0; }) ? ' · ⛵ buy on a classmate\u2019s island' : ' · grows back each day') + '</span><button type="button" class="mkt-open" data-market>🏪 Market</button>'
        : '<span class="needs-ok">✓ you have them</span>') + '</div>';
  }
  function missingText(needs) {
    var miss = L.missingFor(myRes(), needs);
    return miss.length ? 'Need ' + miss.map(function (m) { return m.short + ' more ' + resIcon(m.id); }).join(' ') : '';
  }
  // The bar under the goal: his resources (own ones grow back each day, up to the cap) and his trading earnings.
  function renderResBar() {
    var r = myRes(), have = r.have || {}, isl = state.home || state.island;
    var own = r.kinds.map(function (k) {
      var x = L.resource(k), n = have[k] || 0;
      return '<span class="res-chip own" title="' + esc(x.name + ': grows ' + (r.regrow || L.RES_REGROW) + ' a day, up to ' + (r.cap || L.RES_CAP)) + '">' + x.icon + ' <b>' + n + '</b><small>/' + (r.cap || L.RES_CAP) + '</small> ' + esc(x.name) + '</span>';
    }).join('');
    var extra = L.RESOURCES.filter(function (x) { return r.kinds.indexOf(x.id) < 0 && (have[x.id] || 0) > 0; }).map(function (x) {
      return '<span class="res-chip bought" title="' + esc(x.name + ' you bought') + '">' + x.icon + ' <b>' + have[x.id] + '</b> ' + esc(x.name) + '</span>';
    }).join('');
    var earned = Math.max(0, Math.floor(Number(isl && isl.earned) || 0)), sales = (isl && isl.sales) || [];
    $('resBar').innerHTML = '<span class="res-label">My resources</span>' + (own || '<span class="res-none">…</span>') +
      (r.kinds.length ? '<span class="res-grow">grow +' + (r.regrow || L.RES_REGROW) + ' a day</span>' : '') + extra +
      (state.visiting ? '' : '<button type="button" class="mkt-open" data-market title="Buy any resource, any time">🏪 Market</button>') +
      '<button type="button" class="res-earn" id="earnBtn" title="Coins classmates paid you for your resources"' + (state.visiting ? ' disabled' : '') + '>🪙 Earned from trading: <b>' + earned.toLocaleString('en-US') + '</b>' +
      (sales.length ? ' · ' + sales.length + ' sale' + (sales.length === 1 ? '' : 's') : '') + '</button>';
  }
  // Tell him once about classmates who bought from him since he last looked.
  function saleNews() {
    if (state.preview || state.visiting) return;
    var k = 'myIsland.salesSeen.' + state.studentId, seen = 0, sales = (state.island && state.island.sales) || [];
    // Never looked on this computer: the last 3 days' sales count as new.
    try { seen = Number(localStorage.getItem(k)) || 0; } catch (_) { /* private mode */ }
    if (!seen) seen = Date.now() - 3 * 864e5;
    var fresh = sales.filter(function (x) { return x.at > seen; });
    if (!sales.length) return;
    try { localStorage.setItem(k, String(sales[0].at)); } catch (_) { /* private mode */ }
    if (!fresh.length) return;
    var coins = fresh.reduce(function (a, x) { return a + x.coins; }, 0), first = fresh[0];
    say(fresh.length === 1 ? '🪙 ' + first.name + ' bought ' + first.qty + ' ' + resIcon(first.kind) + ' from you: +' + first.coins + ' coins!'
      : '🪙 Classmates bought your resources ' + fresh.length + ' times: +' + coins + ' coins!', 'good');
  }

  function now() { return Date.now() + state.clock; }
  function owned(id) { return Object.keys(state.island.items).filter(function (k) { return state.island.items[k].itemId === id; }); }
  function lock(it, kind, toLevel) { return L.lockReason(state.island, it, kind, toLevel); }
  function landLocked() { return state.island.land < maxLand() && !!lock(null, 'land'); }
  function maxLand() { var l = item('land'); return l ? Math.min(l.levels.length, L.LAND_STEPS.length) : 0; }

  // ---------- island (isometric) ----------
  // One consistent projection: tile (c, r) is a diamond TW wide and TH tall. Grid point (c, r) is the top corner of
  // tile (c, r). Every picture stands with its bottom centre on the front corner of the tiles it covers, and pictures
  // further forward (bigger c + r) are drawn on top (depth sorting). The grass tile art builds the island.
  var GRASS = { w: 1254, top: 230, cx: 627, face: 1160, ratio: 750 / 1160 }; // grass-tile.png: diamond face 1160 x 750
  var geo = { TW: 80, TH: 52, ox: 0, oy: 0 };
  function gx(c, r) { return geo.ox + (c - r) * geo.TW / 2; }
  function gy(c, r) { return geo.oy + (c + r) * geo.TH / 2; }
  function catOf(id) { var it = state.island.items[id]; return it && item(it.itemId); }
  function shownTiles() {
    var t = L.tilesFor(state.island.land), out = Object.keys(t);
    if (state.island.land < maxLand() && !landLocked()) L.LAND_STEPS[state.island.land].forEach(function (p) { out.push(p[0] + ',' + p[1]); });
    return out.map(function (k) { var p = k.split(','); return [+p[0], +p[1]]; });
  }
  function layoutSize() {
    var box = $('island').getBoundingClientRect(), tiles = shownTiles(), d = dockSpot();
    tiles.push([d.c, d.r]);
    var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    tiles.forEach(function (t) {
      minX = Math.min(minX, t[0] - t[1] - 1); maxX = Math.max(maxX, t[0] - t[1] + 1);
      minY = Math.min(minY, t[0] + t[1]); maxY = Math.max(maxY, t[0] + t[1] + 2);
    });
    var wu = (maxX - minX) / 2, hu = (maxY - minY) / 2 * GRASS.ratio + 1.25; // + room above the back row and the dirt edge
    var TW = Math.max(36, Math.min(170, Math.floor(Math.min((box.width - 24) / wu, (box.height - 12) / hu))));
    geo.TW = TW; geo.TH = TW * GRASS.ratio;
    geo.ox = Math.round(box.width / 2 - (minX + maxX) / 4 * TW);
    geo.oy = Math.round((box.height - hu * TW) / 2 + 1.05 * TW - minY / 2 * geo.TH);
    state.T = TW;
  }
  // The dock: a wooden jetty just off the front of the island, where the boy lands.
  function dockSpot() {
    var t = L.tilesFor(state.island.land), best = null;
    Object.keys(t).forEach(function (k) {
      var p = k.split(','), c = +p[0], r = +p[1];
      if (t[c + ',' + (r + 1)]) return;
      var s = c + r * 1.01;
      if (!best || s > best.s) best = { c: c, r: r + 1, s: s };
    });
    return best || { c: 4, r: 5 };
  }
  function diamond(c, r, inset) {
    var i = inset || 0, x = gx(c, r), y = gy(c, r), w = geo.TW / 2 * (1 - i), h = geo.TH / 2 * (1 - i), cy = y + geo.TH / 2;
    return [x, cy - h, x + w, cy, x, cy + h, x - w, cy].map(function (n) { return Math.round(n * 10) / 10; }).join(' ');
  }
  function spriteSize(cat) {
    var s = L.sizeOf(cat);
    if (s > 1) return s * geo.TW * 1.02;
    var p = cat.picture || '';
    // The fun items' pictures have the flower bed's grass base, so the same size. The swings' picture has a bigger frame on
    // a 1.35 x canvas (its base drawn smaller in it), so it is shown 1.35 x bigger and its base still matches.
    return geo.TW * (/tree/.test(p) ? 1.3 : /swings/.test(p) ? 1.1 * 1.35 : 1.1);
  }
  function islandPicture(cat, level) {
    var lv = cat.levels[Math.max(0, (level || 1) - 1)] || {}, pic = lv.picture || cat.picture || '';
    if (/^starter:/.test(pic)) return ART.url(pic, level || 1, false);
    return /^https:\/\//.test(pic) ? pic : '';
  }
  function renderIsland() {
    layoutSize();
    var TW = geo.TW, TH = geo.TH, land = L.tilesFor(state.island.land), html = '', svg = '';
    var G = TW * GRASS.w / GRASS.face;
    var covered = {};
    Object.keys(state.island.items).forEach(function (id) {
      var it = state.island.items[id];
      if (Number.isInteger(it.x)) L.footprint(it.x, it.y, L.sizeOf(item(it.itemId))).forEach(function (k) { covered[k] = id; });
    });
    var placing = state.placing && state.island.items[state.placing];
    // Grass tiles, back to front, so each tile's earth edge sits over the one behind it.
    var owned = Object.keys(land).map(function (k) { var p = k.split(','); return [+p[0], +p[1]]; })
      .sort(function (a, b) { return (a[0] + a[1]) - (b[0] + b[1]) || a[0] - b[0]; });
    owned.forEach(function (t) {
      var c = t[0], r = t[1], flip = (c * 5 + r * 3) % 4 === 1 ? ' flip' : '';
      html += '<img class="grass' + flip + '" src="' + ART.GRASS + '" alt="" draggable="false" style="left:' + Math.round(gx(c, r) - G * GRASS.cx / GRASS.w) +
        'px;top:' + Math.round(gy(c, r) - G * GRASS.top / GRASS.w) + 'px;width:' + Math.ceil(G) + 'px;z-index:' + (1 + c + r) + '">';
    });
    // The dock.
    var d = dockSpot();
    svg += '<polygon class="dock" points="' + diamond(d.c, d.r, 0.28) + '"/>';
    // Land tab: the land the next step adds, as dashed diamonds.
    if (state.tab === 'land' && state.island.land < maxLand() && !landLocked())
      L.LAND_STEPS[state.island.land].forEach(function (t) { svg += '<polygon class="next" points="' + diamond(t[0], t[1], 0.06) + '"/>'; });
    // His land: tap to walk there, or (placing) to put the item there. "free" = he can walk/place there.
    owned.forEach(function (t) {
      var c = t[0], r = t[1], free;
      if (placing) free = !L.placeProblem(state.island.land, state.island.items, state.catalog, state.placing, c, r);
      else free = !covered[c + ',' + r] || !!funAt(c, r); // he can walk onto fun items
      svg += '<polygon class="tile' + (free ? ' free' : '') + '" data-c="' + c + '" data-r="' + r + '" points="' + diamond(c, r) + '"/>';
    });
    html += '<svg class="ground" width="100%" height="100%" aria-hidden="true">' + svg + '</svg>';
    // Things, each standing on the front corner of its tiles, sorted by depth.
    Object.keys(state.island.items).forEach(function (id) {
      var it = state.island.items[id], cat = item(it.itemId);
      if (!cat || !Number.isInteger(it.x)) return;
      var s = L.sizeOf(cat), W = spriteSize(cat), src = islandPicture(cat, it.level);
      var fx = gx(it.x + s, it.y + s), fy = gy(it.x + s, it.y + s);
      var sel = state.selected && state.selected.type === 'thing' && state.selected.id === id;
      html += '<button type="button" class="thing' + (sel ? ' sel' : '') + (s > 1 ? ' bld' : '') + '" data-thing="' + esc(id) + '" aria-label="' + esc(cat.name) + ', level ' + it.level +
        '" style="left:' + Math.round(fx - W / 2) + 'px;top:' + Math.round(fy - W * 0.97) + 'px;width:' + Math.round(W) + 'px;height:' + Math.round(W) + 'px;z-index:' + L.thingZ(it.x, it.y, s) + '">' +
        (src ? '<img src="' + esc(src) + '" alt="" draggable="false">' : '') + (cat.levels.length > 1 ? '<span class="lv">' + it.level + '</span>' : '') + '</button>';
    });
    if (!state.boy) state.boy = { c: d.c, r: d.r };
    html += '<div class="boy" id="boy">' + boySvg() + '</div>';
    html += residentsHtml(owned, covered);
    // Visiting: the classmate stands on his own island, with his name.
    var host = state.visiting && hostSpot(owned, covered);
    if (host) html += '<div class="boy host" id="host" data-c="' + host[0] + '" data-r="' + host[1] + '"><span class="host-name">' + esc(state.visiting.name) + '</span>' + AV.html((state.island.avatar || {}).look) + '</div>'; // the server already checked his look
    var root = $('island');
    root.innerHTML = html;
    placeBoy(false);
    placeResidents();
    coinTags();
    var h = $('host');
    if (h) placeFigure(h, { c: +h.dataset.c, r: +h.dataset.r }, false);
    root.parentElement.classList.toggle('placing', !!state.placing);
    root.classList.toggle('placing', !!state.placing);
  }
  // ---------- coins waiting on the buildings ----------
  // A small "🪙 12" tag on every building with coins to collect. Tapping the tag or the building collects them. The tags
  // have their own layer above the buildings, so a building in front never hides one.
  function waiting(id) {
    var it = state.island.items[id];
    // No island.now = a server that cannot collect yet (the page went live first): show nothing to tap.
    if (!state.preview && !state.island.now) return { coins: 0 };
    return state.visiting || !it ? { coins: 0 } : L.earned(it, item(it.itemId), now());
  }
  function tagSpot(id) {
    var it = state.island.items[id], cat = item(it.itemId), s = L.sizeOf(cat), W = spriteSize(cat);
    return { x: gx(it.x + s, it.y + s), y: gy(it.x + s, it.y + s) - W * 0.97 + W * 0.14 + 22 }; // just under the level tag
  }
  function coinTags() {
    [].forEach.call(document.querySelectorAll('#island .coin-tag'), function (x) { x.remove(); });
    if (state.placing || state.visiting) return;
    Object.keys(state.island.items).forEach(function (id) {
      var w = waiting(id);
      if (!w.coins || state.collecting[id]) return;
      var p = tagSpot(id), el = document.createElement('span');
      el.className = 'coin-tag' + (w.full ? ' full' : ''); el.dataset.collect = id;
      el.title = w.full ? 'Full! Tap to collect' : 'Tap to collect';
      el.textContent = '🪙 ' + w.coins;
      el.style.left = Math.round(p.x) + 'px'; el.style.top = Math.round(p.y) + 'px';
      $('island').appendChild(el);
      var b = document.querySelector('#island [data-thing="' + CSS.escape(id) + '"]');
      if (b) b.setAttribute('aria-label', item(state.island.items[id].itemId).name + ', ' + w.coins + ' coins to collect');
    });
  }
  function flyCoins(id, n) {
    var it = state.island.items[id];
    if (!it || !Number.isInteger(it.x)) return;
    var p = tagSpot(id), el = document.createElement('span');
    el.className = 'coin-fly'; el.textContent = '+' + n + ' 🪙';
    el.style.left = Math.round(p.x) + 'px'; el.style.top = Math.round(p.y) + 'px';
    $('island').appendChild(el);
    setTimeout(function () { el.remove(); }, 1500);
  }
  // Tapped buildings are collected one after another, so a boy can tap them all quickly. The server says how much.
  function collect(id) {
    if (!waiting(id).coins || state.collecting[id] || (state.busy && !state.collectRun)) return;
    state.collecting[id] = true; coinTags();
    if (!state.collectRun) runCollect();
  }
  async function runCollect() {
    var ids, total = 0;
    state.collectRun = true; state.busy = true; renderDetail(); renderReturn();
    while ((ids = Object.keys(state.collecting)).length) {
      var id = ids[0];
      try {
        var r = await api('collect', { instanceId: id });
        takeIsland(r.island); total += r.collected;
        delete state.collecting[id];
        $('points').textContent = state.balance;
        coinTags();
        if (r.collected) { flyCoins(id, r.collected); say('+' + total + ' coins collected!', 'good'); }
      } catch (e) { state.collecting = {}; say(e.message, 'bad'); }
    }
    state.collectRun = false; state.busy = false;
    // Only the panels: redrawing the island would cut the +coins animation short.
    renderTabs(); renderCards(); renderDetail(); renderReturn(); coinTags();
  }
  // A fresh copy of his island from the server.
  function takeIsland(island) {
    if (island.now) state.clock = island.now - Date.now();
    state.island = island; state.balance = island.coins || 0;
  }
  // ---------- residents ----------
  // Every House brings a family (L.FAMILY_SIZE people): a father and children, drawn with the avatar pictures (a
  // different look each, always the same for the same House), smaller than the boy. They stroll from tile to tile on
  // the free land. At most MAX_SHOWN walk around at once, so a big island does not get crowded.
  var MAX_SHOWN = 12, walkTimer = 0;
  function hashOf(str) { var h = 7; for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0; return h; }
  function pick(list, n) { return list[n % list.length]; }
  function residentLook(seed, adult) {
    var hair = L.AVATAR_PARTS[0].options, clothes = L.AVATAR_PARTS[3].options, kippah = L.AVATAR_PARTS[2].options.filter(function (o) { return !o.price; });
    return { hair: pick(hair, seed).id, clothes: pick(clothes, seed >>> 3).id, kippah: pick(kippah, seed >>> 6).id,
      beard: adult ? (seed >>> 9) % 2 ? 'full' : 'short' : 'none' };
  }
  function residentsHtml(owned, covered) {
    var forWho = state.visiting ? 'visit:' + state.visiting.name : 'home';
    if (state.residentsFor !== forWho) { state.residents = []; state.residentsFor = forWho; }
    // They only walk where they can be seen: never on a tile a building (or tree) in front of it would hide, so nobody
    // looks as if he stands on a roof.
    var things = Object.keys(state.island.items).map(function (id) {
      var it = state.island.items[id], cat = item(it.itemId);
      if (!cat || !Number.isInteger(it.x)) return null;
      var sz = L.sizeOf(cat), W = spriteSize(cat), fx = gx(it.x + sz, it.y + sz), fy = gy(it.x + sz, it.y + sz);
      return { z: L.thingZ(it.x, it.y, sz), box: { left: fx - W / 2, top: fy - W * 0.97, width: W, height: W } };
    }).filter(Boolean);
    var free = owned.filter(function (t) {
      if (covered[t[0] + ',' + t[1]]) return false;
      var h = geo.TW * 0.82, w = h * 0.4, x = gx(t[0] + 0.5, t[1] + 0.5), y = gy(t[0] + 0.5, t[1] + 0.5);
      var me = { left: x - w / 2, top: y - h * 0.97, width: w, height: h }, z = L.figureZ(t[0], t[1]);
      return !things.some(function (th) { return th.z > z && L.coverShare(th.box, me) > 0.2; });
    });
    geo.freeTiles = free;
    var houses = Object.keys(state.island.items).filter(function (id) { return state.island.items[id].itemId === 'house'; })
      .sort(function (a, b) { return (state.island.items[a].boughtAt || 0) - (state.island.items[b].boughtAt || 0) || (a < b ? -1 : 1); });
    var want = [];
    // The people the Beis Chabad brought first (so they are seen), then the families.
    Object.keys(state.island.items).forEach(function (id) {
      if (state.island.items[id].itemId === 'beis-chabad') for (var n = 0; n < (state.island.newcomers || 0); n++) want.push(id + '#n' + n);
    });
    houses.forEach(function (id) { for (var k = 0; k < L.FAMILY_SIZE; k++) want.push(id + '#' + k); });
    want = want.slice(0, MAX_SHOWN);
    var old = {}; state.residents.forEach(function (p) { old[p.key] = p; });
    var isFree = {}; free.forEach(function (t) { isFree[t[0] + ',' + t[1]] = true; });
    state.residents = want.map(function (key) {
      var p = old[key];
      if (p && isFree[p.c + ',' + p.r]) return p;
      if (!free.length) return null;
      var seed = hashOf(key), house = state.island.items[key.split('#')[0]], spot = null;
      // New (or pushed off his tile by a building): start in front of his House, else anywhere free.
      if (house && Number.isInteger(house.x)) spot = spotInFront(house.x, house.y, 2);
      if (!spot || !isFree[spot[0] + ',' + spot[1]]) spot = free[seed % free.length];
      var adult = key.slice(-2) === '#0' || key.indexOf('#n') > 0;
      return { key: key, c: spot[0], r: spot[1], dx: 0.25 + (seed % 50) / 100, dr: 0.25 + ((seed >>> 4) % 50) / 100, adult: adult, look: residentLook(seed, adult) };
    }).filter(Boolean);
    return state.residents.map(function (p, i) {
      return '<div class="resident' + (p.adult ? ' adult' : '') + '" id="res' + i + '" aria-hidden="true">' + AV.html(p.look) + '</div>';
    }).join('');
  }
  function placeResident(i, walk) {
    var p = state.residents[i], el = $('res' + i); if (!p || !el) return;
    var TW = geo.TW, h = TW * (p.adult ? 0.82 : 0.6), w = h * 0.4, c = p.c + p.dx, r = p.r + p.dr;
    el.style.transition = walk ? '' : 'none';
    el.style.width = w + 'px'; el.style.height = h + 'px';
    el.style.left = (gx(c, r) - w / 2) + 'px'; el.style.top = (gy(c, r) - h * 0.97) + 'px';
    el.style.zIndex = L.figureZ(p.c, p.r);
    el.classList.toggle('left', walk === 'left');
  }
  function placeResidents() {
    state.residents.forEach(function (p, i) { placeResident(i, false); });
    clearInterval(walkTimer);
    if (state.residents.length) walkTimer = setInterval(strollSome, 1400);
  }
  // A few of them take one step to a free tile next to where they stand.
  function strollSome() {
    if (document.hidden || !state.residents.length) return;
    var free = {}; (geo.freeTiles || []).forEach(function (t) { free[t[0] + ',' + t[1]] = true; });
    var n = Math.max(1, Math.round(state.residents.length / 4));
    for (var k = 0; k < n; k++) {
      var i = Math.floor(Math.random() * state.residents.length), p = state.residents[i];
      var steps = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(function (d) { return free[(p.c + d[0]) + ',' + (p.r + d[1])]; });
      if (!steps.length) continue;
      var d = steps[Math.floor(Math.random() * steps.length)];
      p.c += d[0]; p.r += d[1];
      p.dx = 0.25 + Math.random() * 0.5; p.dr = 0.25 + Math.random() * 0.5;
      placeResident(i, d[0] - d[1] < 0 ? 'left' : 'right');
    }
  }
  function placeBoy(walk) { var el = $('boy'); if (el) { placeFigure(el, state.boy, walk); if (!walk) standOn(el, false); } }
  // A free spot near the middle of the island, for the classmate to stand on while he is visited.
  function hostSpot(owned, covered) {
    var free = owned.filter(function (t) { return !covered[t[0] + ',' + t[1]]; });
    if (!free.length) return null;
    var mc = 0, mr = 0; owned.forEach(function (t) { mc += t[0]; mr += t[1]; }); mc /= owned.length; mr /= owned.length;
    free.sort(function (a, b) { return (Math.abs(a[0] - mc) + Math.abs(a[1] - mr)) - (Math.abs(b[0] - mc) + Math.abs(b[1] - mr)); });
    return free[0];
  }
  function placeFigure(el, spot, walk) {
    // The avatar pictures are 2 : 5 (width : height), feet at the bottom. About as tall as a House's ground floor, so his look shows.
    var TW = geo.TW, c = spot.c + 0.5, r = spot.r + 0.5, h = TW * 1.15, w = h * 0.4;
    el.style.transition = walk ? '' : 'none';
    el.style.width = w + 'px'; el.style.height = h + 'px';
    el.style.left = (gx(c, r) - w / 2) + 'px'; el.style.top = (gy(c, r) - h * 0.97) + 'px';
    el.style.zIndex = L.figureZ(spot.c, spot.r);
    seeThrough();
  }
  // A building (or tree) drawn in front of the boy or the visited classmate that really hides a good part of him turns
  // see-through, so he is never lost behind it and it is clear he is behind it (not standing on its roof). "Really hides"
  // is checked on the picture's own pixels (its square has see-through corners); before a picture has loaded, its box is used.
  var alphaCache = {};
  function alphaOf(img) {
    var src = img && (img.currentSrc || img.src);
    if (!src) return null;
    if (alphaCache[src] !== undefined) return alphaCache[src];
    if (!img.complete || !img.naturalWidth) return null;
    try {
      var n = 96, cv = document.createElement('canvas'); cv.width = n; cv.height = n;
      var cx = cv.getContext('2d'); cx.drawImage(img, 0, 0, n, n);
      alphaCache[src] = { n: n, d: cx.getImageData(0, 0, n, n).data };
    } catch (_) { alphaCache[src] = false; }
    return alphaCache[src];
  }
  function hiddenShare(t, f) {
    var L0 = parseFloat(t.style.left), T0 = parseFloat(t.style.top), W = parseFloat(t.style.width);
    var a = alphaOf(t.querySelector('img'));
    if (!a) return L.coverShare({ left: L0 + W * 0.1, top: T0 + W * 0.25, width: W * 0.8, height: W * 0.72 }, f);
    var hit = 0, all = 0;
    for (var i = 0; i < 5; i++) for (var j = 0; j < 10; j++) {
      var x = f.left + f.width * (i + 0.5) / 5, y = f.top + f.height * (j + 0.5) / 10, u = (x - L0) / W, v = (y - T0) / W;
      all++;
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      if (a.d[(Math.floor(v * a.n) * a.n + Math.floor(u * a.n)) * 4 + 3] > 100) hit++;
    }
    return hit / all;
  }
  function seeThrough() {
    var figs = ['boy', 'host'].map($).filter(Boolean).map(function (f) {
      var w = parseFloat(f.style.width), h = parseFloat(f.style.height);
      return { z: +f.style.zIndex, box: { left: parseFloat(f.style.left) + w * 0.2, top: parseFloat(f.style.top) + h * 0.05, width: w * 0.6, height: h * 0.95 } };
    });
    document.querySelectorAll('#island .thing').forEach(function (t) {
      var z = +t.style.zIndex;
      t.classList.toggle('thru', figs.some(function (f) { return z > f.z && hiddenShare(t, f.box) >= 0.25; }));
    });
  }
  // His own avatar (also while visiting, when state.island is the classmate's island).
  function avatar() { return L.cleanAvatar((state.home || state.island).avatar); }
  function boySvg() { return AV.html(avatar().look); }

  // ---------- the avatar editor ----------
  // Free choices change the draft; a priced choice he does not own yet is shown, with a Buy step, and cannot be saved until bought.
  var av = { draft: null };
  function avUnowned(draft) {
    var owned = avatar().owned, out = [];
    L.AVATAR_PARTS.forEach(function (p) {
      var o = L.avatarOption(p.id, draft[p.id]);
      if (o && o.price > 0 && !owned[p.id + ':' + o.id]) out.push({ part: p, opt: o });
    });
    return out;
  }
  function renderAvatar() {
    var d = av.draft, owned = avatar().owned;
    $('avBig').innerHTML = AV.html(d);
    $('avCoins').textContent = state.balance;
    $('avParts').innerHTML = L.AVATAR_PARTS.map(function (p) {
      return '<div class="av-row"><span class="av-label">' + esc(p.name) + '</span><div class="av-opts" role="group" aria-label="' + esc(p.name) + '">' +
        p.options.map(function (o) {
          var on = d[p.id] === o.id, tag = '';
          if (o.price > 0) tag = owned[p.id + ':' + o.id] ? ' <small class="mine">✓ yours</small>' : ' <small>🪙 ' + o.price + '</small>';
          var attrs = ' data-av-part="' + esc(p.id) + '" data-av-opt="' + esc(o.id) + '" aria-pressed="' + on + '" title="' + esc(o.name) + '"';
          return p.colors ? '<button type="button" class="av-opt sw"' + attrs + ' aria-label="' + esc(o.name) + '" style="background:' + esc(o.color) + '"></button>'
            : '<button type="button" class="av-opt"' + attrs + '>' + esc(o.name) + tag + '</button>';
        }).join('') + '</div></div>';
    }).join('');
    var need = avUnowned(d), first = need[0];
    $('avSave').disabled = !!first || state.busy;
    if (first) {
      var short = first.opt.price - state.balance;
      $('avMsg').textContent = short > 0 ? 'You need ' + short + ' more coins for the ' + first.opt.name + '. Pick a free one to save.' : 'Buy it, or pick a free one, to save.';
      $('avBuyWrap').innerHTML = '<button type="button" class="gold" id="avBuy"' + (short > 0 || state.busy ? ' disabled' : '') + '>Buy ' + esc(first.opt.name) + ' · ' + first.opt.price + ' 🪙</button>';
    } else { $('avMsg').textContent = ''; $('avBuyWrap').innerHTML = ''; }
  }
  function openAvatar() {
    av.draft = Object.assign({}, avatar().look);
    renderAvatar();
    $('avatarDlg').showModal();
  }
  async function avBuy() {
    var first = avUnowned(av.draft)[0];
    if (!first || state.busy) return;
    if (!(await confirmBuy(AV.html(av.draft), 'Buy the ' + first.opt.name + ' for ' + first.opt.price + ' 🪙?', first.opt.price))) return;
    state.busy = true; renderAvatar();
    try {
      var r = await api('avatar-buy', { part: first.part.id, optionId: first.opt.id, purchaseId: newId() });
      if (r.repeated) await reload(); else { state.island = r.island; state.balance = r.coins; }
      say('You bought the ' + first.opt.name + '! 🎉', 'good');
    } catch (e) { say(e.message, 'bad'); await reload().catch(function () {}); }
    finally { state.busy = false; renderAvatar(); render(); }
  }
  async function avSave() {
    if (state.busy || avUnowned(av.draft).length) return;
    state.busy = true; renderAvatar();
    try {
      var r = await api('avatar', { look: av.draft });
      state.island = r.island;
      $('avatarDlg').close();
      say('Your avatar is saved!', 'good');
    } catch (e) { state.busy = false; render(); renderAvatar(); $('avMsg').textContent = e.message; return; }
    state.busy = false; render();
  }
  function onAvatarClick(ev) {
    var o = ev.target.closest('[data-av-part]');
    if (o) { av.draft[o.dataset.avPart] = o.dataset.avOpt; renderAvatar(); return; }
    if (ev.target.closest('#avBuy')) avBuy();
    else if (ev.target.closest('#avSave')) avSave();
    else if (ev.target.closest('#avCancel')) $('avatarDlg').close();
  }
  // A free spot of his land just in front of something standing at (x, y) with this size, for the boy to walk to.
  function spotInFront(x, y, size) {
    var land = L.tilesFor(state.island.land), covered = {};
    Object.keys(state.island.items).forEach(function (id) {
      var it = state.island.items[id];
      if (Number.isInteger(it.x)) L.footprint(it.x, it.y, L.sizeOf(item(it.itemId))).forEach(function (k) { covered[k] = true; });
    });
    var tries = [];
    for (var i = 0; i < size; i++) { tries.push([x + size, y + i]); tries.push([x + i, y + size]); }
    tries.push([x + size, y + size]);
    for (var j = 0; j < tries.length; j++) { var k = tries[j][0] + ',' + tries[j][1]; if (land[k] && !covered[k]) return tries[j]; }
    return null;
  }
  // ---------- fun items: walk onto one and the avatar jumps, bounces or swings ----------
  // The fun item whose tile is (c, r), with its action, or null.
  function funAt(c, r) {
    var items = state.island.items, ids = Object.keys(items);
    for (var i = 0; i < ids.length; i++) {
      var it = items[ids[i]], cat = it && item(it.itemId), a = L.funAction(cat);
      if (a && it.x === c && it.y === r) return { id: ids[i], action: a };
    }
    return null;
  }
  var playTimer = 0;
  // Standing on a fun item raises him onto it; arriving plays its action once.
  function standOn(el, play) {
    var f = state.boy && funAt(state.boy.c, state.boy.r);
    ['on-hop', 'on-bounce', 'on-swing', 'act-hop', 'act-bounce', 'act-swing'].forEach(function (k) { el.classList.remove(k); });
    if (!f) return;
    el.classList.add('on-' + f.action);
    if (play) { void el.offsetWidth; el.classList.add('act-' + f.action); }
  }
  function walkTo(c, r) {
    var same = state.boy && state.boy.c === c && state.boy.r === r;
    state.boy = { c: c, r: r };
    var el = $('boy'); if (!el) return;
    clearTimeout(playTimer);
    ['on-hop', 'on-bounce', 'on-swing', 'act-hop', 'act-bounce', 'act-swing'].forEach(function (k) { el.classList.remove(k); });
    placeBoy(true);
    // After the walk (0.9 s), play the fun item's action; tapping it again while on it plays it again.
    playTimer = setTimeout(function () { var b = $('boy'); if (b) standOn(b, true); }, same ? 30 : 950);
  }

  // ---------- shop ----------
  function renderTabs() {
    $('tabs').innerHTML = TABS.map(function (t) {
      var n = t.id === 'mine' ? ' (' + Object.keys(state.island.items).length + ')' : '';
      return '<button type="button" role="tab" aria-selected="' + (state.tab === t.id) + '" class="' + (state.tab === t.id ? 'on' : '') + '" data-tab="' + t.id + '">' + t.name + n + '</button>';
    }).join('');
  }
  function priceChip(it) {
    if (it.category === 'land') {
      if (state.island.land >= maxLand()) return '<span class="chip max">Biggest island</span>';
      var p = it.levels[state.island.land].price;
      // Locked: the price still shows (so he knows what to save for), with the reason under it.
      if (landLocked()) return '<span class="chip price-locked">' + p + ' 🪙</span><span class="chip lock">🔒 ' + (L.beisChabadOpen(state.island) ? 'Grow your Beis Chabad' : 'Opens later') + '</span>';
      return state.balance >= p ? '<span class="chip">' + p + ' 🪙</span>' : '<span class="chip need">Need ' + (p - state.balance) + ' more</span>';
    }
    if (!it.multi && owned(it.id).length) return '<span class="chip own">✓ Owned</span>';
    var price = it.levels[0].price, nd = L.needsFor(it.id, 1);
    if (!lock(it, 'buy') && Object.keys(nd).length) return (state.balance >= price ? '<span class="chip">' + price + ' 🪙</span>' : '<span class="chip need">' + price + ' 🪙 · need ' + (price - state.balance) + '</span>') + '<span class="chip res">' + needsChips(nd) + '</span>';
    if (lock(it, 'buy')) return '<span class="chip price-locked">' + price + ' 🪙</span><span class="chip lock">🔒 ' + (it.id === 'beis-chabad' ? 'Goal first' : 'Island level ' + it.unlock) + '</span>';
    return state.balance >= price ? '<span class="chip">' + price + ' 🪙</span>' : '<span class="chip need">' + price + ' 🪙 · need ' + (price - state.balance) + '</span>';
  }
  function renderCards() {
    var html = '';
    if (state.tab === 'mine') {
      var ids = Object.keys(state.island.items);
      if (!ids.length) html = '<div class="empty">Nothing yet. Buy a building or a tree in the shop!</div>';
      ids.sort(function (a, b) { return (state.island.items[a].boughtAt || 0) - (state.island.items[b].boughtAt || 0); }).forEach(function (id) {
        var it = state.island.items[id], cat = item(it.itemId); if (!cat) return;
        var on = state.selected && state.selected.type === 'thing' && state.selected.id === id;
        html += '<button type="button" class="card' + (on ? ' on' : '') + '" data-pick-thing="' + esc(id) + '"><span class="pic">' + pictureFor(cat, it.level) + '</span><span class="nm">' + esc(cat.name) + '</span>' +
          '<span class="chip ' + (Number.isInteger(it.x) ? 'own">On island' : 'need">Not placed') + '</span><span class="chip max">Level ' + it.level + ' of ' + cat.levels.length + '</span></button>';
      });
    } else {
      // The Beis Chabad stays hidden until enough people live on the island.
      var list = state.catalog.filter(function (i) { return i.category === state.tab && (i.id !== 'beis-chabad' || L.beisChabadOpen(state.island)); });
      if (!list.length) html = '<div class="empty">New items coming soon!</div>';
      list.forEach(function (it) {
        var on = state.selected && state.selected.type === 'shop' && state.selected.id === it.id;
        html += '<button type="button" class="card' + (on ? ' on' : '') + '" data-pick-shop="' + esc(it.id) + '"><span class="pic">' + pictureFor(it, it.category === 'land' ? 1 : 1) + '</span><span class="nm">' + esc(it.name) + '</span>' + priceChip(it) + '</button>';
      });
    }
    $('cards').innerHTML = html;
  }
  function renderDetail() {
    var d = $('detail'), sel = state.selected, html = '';
    if (sel && sel.type === 'shop') {
      var it = item(sel.id);
      if (it && it.category === 'land') {
        var lvl = state.island.land, max = maxLand();
        if (lvl >= max) html = head(it, 1, 'Your island is as big as it can get for now.') + '<div class="btns"><button class="gold" disabled>Biggest island</button></div>';
        else if (landLocked()) html = head(it, 1, 'Costs ' + it.levels[lvl].price + ' 🪙. ' + lock(null, 'land') + (L.beisChabadOpen(state.island) ? ' Each Beis Chabad level opens more land.' : '')) + '<div class="btns"><button class="gold" disabled>🔒 More land after the next goal</button></div>';
        else {
          var p = it.levels[lvl].price, adds = L.LAND_STEPS[lvl].length;
          html = head(it, 1, 'Land step ' + (lvl + 1) + ' of ' + max + ' · adds ' + adds + ' spots (the dashed squares)') +
            '<div class="btns"><button class="gold" data-act="land" ' + (state.balance < p || state.busy ? 'disabled' : '') + '>' + (state.balance < p ? 'Need ' + (p - state.balance) + ' more coins' : 'Buy land for ' + p + ' 🪙') + '</button></div>';
        }
      } else if (it) {
        var mine = owned(it.id), price = it.levels[0].price;
        var sub = earnText(it) + (it.levels.length > 1 ? 'Can grow to level ' + it.levels.length + '. ' : '') + (it.multi ? 'You can buy more than one.' : 'One per island.');
        if (!it.multi && mine.length) html = head(it, 1, 'You own this. Upgrade it from My things.') + '<div class="btns"><button class="plain" data-pick-thing="' + esc(mine[0]) + '">Show my ' + esc(it.name) + '</button></div>';
        else if (lock(it, 'buy')) html = head(it, 1, 'Costs ' + price + ' 🪙. ' + lock(it, 'buy')) + '<div class="btns"><button class="gold" disabled>🔒 Not yet</button></div>';
        else {
          var nb = L.needsFor(it.id, 1), mb = missingText(nb);
          html = head(it, 1, sub) + needsLine(nb) + '<div class="btns"><button class="gold" data-act="buy" data-item="' + esc(it.id) + '" ' + (state.balance < price || mb || state.busy ? 'disabled' : '') + '>' +
            (state.balance < price ? 'Need ' + (price - state.balance) + ' more coins' : mb || 'Buy for ' + price + ' 🪙') + '</button></div>';
        }
      }
    } else if (sel && sel.type === 'thing') {
      var t = state.island.items[sel.id], c = t && item(t.itemId);
      if (c) {
        var top = t.level >= c.levels.length, next = top ? 0 : c.levels[t.level].price, placed = Number.isInteger(t.x);
        var why = top ? '' : lock(c, 'upgrade', t.level + 1);
        var nu = top || why ? {} : L.needsFor(c.id, t.level + 1), mu = missingText(nu);
        html = head(c, t.level, earnText(c, t) + (why || 'Level ' + t.level + ' of ' + c.levels.length + (placed ? ' · on your island' : ' · not placed yet'))) + needsLine(nu) + '<div class="btns">' +
          (top ? '<button class="gold" disabled>Biggest level</button>' : why ? '<button class="gold" disabled>🔒 Upgrade to level ' + (t.level + 1) + ' · ' + next + ' 🪙</button>' : '<button class="gold" data-act="upgrade" data-inst="' + esc(sel.id) + '" ' + (state.balance < next || mu || state.busy ? 'disabled' : '') + '>' + (state.balance < next ? 'Upgrade: need ' + (next - state.balance) + ' more coins' : mu ? 'Upgrade: ' + mu : 'Upgrade to level ' + (t.level + 1) + ' · ' + next + ' 🪙') + '</button>') +
          '<button class="plain" data-act="move" data-inst="' + esc(sel.id) + '">' + (placed ? 'Move' : 'Place') + '</button>' +
          (placed ? '<button class="plain" data-act="away" data-inst="' + esc(sel.id) + '">Put away</button>' : '') + '</div>';
      }
    }
    if (sel && sel.type === 'trade') {
      var isl = state.island, sales = isl.sales || [];
      html = '<h2 class="trade-h">🪙 Your trading · ' + (isl.earned || 0).toLocaleString('en-US') + ' coins earned</h2>' +
        (sales.length ? '<ul class="sales">' + sales.map(function (x) { return '<li><b>' + esc(x.name) + '</b> bought ' + x.qty + ' ' + resIcon(x.kind) + ' ' + esc(L.resource(x.kind).name) + ' <span>+' + x.coins + ' 🪙</span></li>'; }).join('') + '</ul>'
          : '<div class="sub">No sales yet. When a classmate sails here and buys your ' + esc(myRes().kinds.map(function (k) { return L.resource(k).name; }).join(' or ')) + ', the coins come to you.</div>');
    }
    if (!html) html = '<div class="row"><div class="big">' + ART.draw('starter:land', 1) + '</div><div><h2>Grow your island!</h2><div class="sub">Pick something in the shop. Get coins in the Prize Store with your Student Rewards points.</div></div></div>';
    d.innerHTML = html;
  }
  // The goal bar: first bring families (people), then build and grow the Beis Chabad, with a tick per need.
  // Before 20 people live on the island the Beis Chabad is never named here.
  function renderGoal() {
    var g = L.currentGoal(state.island), el = $('goal'), lv = L.islandLevel(state.island), html;
    if (!g) {
      html = '<span class="goal-title">🏛️ Your Beis Chabad is a big center!</span><span class="goal-next">Everything on your island is open. Keep building!</span>';
    } else {
      var bc = item('beis-chabad'), mine = owned('beis-chabad'), title = g.title;
      if (g.beisChabad && !mine.length && bc) title += ' · ' + bc.levels[0].price.toLocaleString('en-US') + ' 🪙';
      var opens = [];
      if (g.beisChabad) {
        opens = state.catalog.filter(function (i) { return (Number(i.unlock) || 1) === lv + 1; }).map(function (i) { return i.name; });
        if (L.landLimit(lv + 1) > L.landLimit(lv)) opens.unshift('more land');
        if (lv + 1 <= 3) opens.push('level ' + (lv + 1) + ' upgrades');
      }
      var go = '';
      if (g.done && g.beisChabad && bc) go = mine.length
        ? '<button type="button" class="gold goal-go" data-pick-thing="' + esc(mine[0]) + '">Grow it to level ' + g.toLevel + '!</button>'
        : '<button type="button" class="gold goal-go" data-pick-shop="beis-chabad">Build it now!</button>';
      html = '<span class="goal-title">' + (g.beisChabad ? '🏛️' : '👥') + ' Goal ' + g.step + ' of ' + g.steps + ': ' + esc(title) + '</span>' +
        '<span class="goal-list">' + g.needs.map(function (n) {
          return '<span class="goal-need' + (n.done ? ' done' : '') + '">' + (n.done ? '✓' : '○') + ' ' + esc(n.label) + (n.count > 1 && !n.done ? ' (' + n.have + '/' + n.count + ')' : '') + '</span>';
        }).join('') + (g.done || !g.beisChabad ? '' : '<span class="goal-need">○ then grow the Beis Chabad</span>') + '</span>' + go +
        (opens.length ? '<span class="goal-next">Opens next: ' + esc(opens.join(', ')) + '</span>' : '');
    }
    el.innerHTML = html;
    el.classList.toggle('ready', !!(g && g.done && g.beisChabad));
  }
  // Once 20 people live on his island (and he has no Beis Chabad yet): a one-time celebration that opens it.
  function celebrateKey() { return 'myIsland.bcCelebrated.' + (state.studentId || 'preview'); }
  function maybeCelebrate() {
    if (pageCovered()) return; // asked again when the page opens (see watchCover)
    if (state.visiting || !L.beisChabadOpen(state.island) || L.beisChabadLevel(state.island) > 0) return;
    try { if (localStorage.getItem(celebrateKey())) return; localStorage.setItem(celebrateKey(), '1'); } catch (_) { /* private mode: show it anyway */ }
    var bc = item('beis-chabad'); if (!bc) return;
    $('bcPic').innerHTML = pictureFor(bc, 1);
    $('bcText').textContent = L.population(state.island) + ' people live on your island now. Build them a Beis Chabad for ' + bc.levels[0].price.toLocaleString('en-US') + ' 🪙!';
    var dlg = $('bcDlg');
    dlg.returnValue = '';
    dlg.onclose = function () { if (dlg.returnValue === 'show') { state.tab = 'buildings'; state.selected = { type: 'shop', id: 'beis-chabad' }; render(); } };
    if (!dlg.open) dlg.showModal();
  }
  function renderPeople() {
    var n = L.population(state.island);
    $('people').innerHTML = '<span aria-hidden="true">👥</span> ' + (n ? '<b>' + n + '</b> people live here' : 'No one lives here yet');
  }
  // What a building gives him, for the shop and the building's panel (t = his own building, if he has it).
  function earnText(cat, t) {
    var per = L.earnPerDay(cat);
    if (cat.id === 'beis-chabad') {
      var nc = t && L.newcomers(t, now());
      return 'Brings 1 new person a day' + (nc ? ' (' + (state.island.newcomers || 0) + ' of ' + nc.max + ' came)' : '') + '. ';
    }
    return per ? 'Earns ' + per + ' 🪙 a day. ' + (t ? 'Tap it on the island to collect (it holds ' + L.EARN_DAYS + ' days). ' : '') : '';
  }
  function head(it, level, sub) {
    return '<div class="row"><div class="big">' + pictureFor(it, level) + '</div><div><h2>' + esc(it.name) + '</h2><div class="sub">' + esc(sub) + '</div></div></div>';
  }
  function renderHint() {
    var h = $('hint');
    if (state.placing) {
      var t = state.island.items[state.placing], c = t && item(t.itemId);
      $('hintText').textContent = 'Tap a green spot for your ' + (c ? c.name : 'item') + (L.sizeOf(c) > 1 ? ' (it takes 2 × 2 spots)' : '');
      $('hintCancel').hidden = false; h.classList.add('placing');
    } else {
      $('hintText').textContent = state.tab === 'land' ? 'The dashed squares show the land you can buy next.' : 'Tap your island to walk there. Tap a building to collect its coins, upgrade or move it.';
      $('hintCancel').hidden = true; h.classList.remove('placing');
    }
  }
  // ---------- visiting a classmate ----------
  // One row of a market (a classmate's, or his own island's): left = how many it can sell, note = the text before the price.
  function marketRow(m, left, note) {
    var r = L.resource(m.id), mine = myRes().have || {}; if (!r) return '';
    var room = Math.max(0, L.RES_CAP - (mine[m.id] || 0)), most = Math.min(L.MAX_TRADE, left, room);
    var q = Math.max(1, Math.min(most || 1, state.tradeQty[m.id] || 1)), cost = q * m.price;
    var why = !left ? 'None left today' : !room ? 'You have ' + L.RES_CAP + ' (the most)' : state.balance < cost ? 'Need ' + (cost - state.balance) + ' more 🪙' : '';
    return '<div class="mkt-row"><span class="mkt-ic" aria-hidden="true">' + r.icon + '</span><span class="mkt-nm"><b>' + esc(r.name) + '</b><small>' + note + m.price + ' 🪙 each</small></span>' +
      '<span class="mkt-qty"><button type="button" class="plain" data-qty="' + m.id + '" data-d="-1" aria-label="One less"' + (q <= 1 ? ' disabled' : '') + '>−</button><b>' + q + '</b>' +
      '<button type="button" class="plain" data-qty="' + m.id + '" data-d="1" aria-label="One more"' + (q >= most || why ? ' disabled' : '') + '>+</button></span>' +
      '<button type="button" class="gold mkt-buy" data-trade="' + m.id + '" data-n="' + q + '"' + (why || state.busy ? ' disabled' : '') + '>' + (why || 'Buy · ' + cost + ' 🪙') + '</button></div>';
  }
  function renderVisit() {
    var isl = state.island, name = state.visiting.name, lv = L.islandLevel(isl), bc = L.beisChabadLevel(isl), counts = {};
    Object.keys(isl.items).forEach(function (id) { var c = item(isl.items[id].itemId); if (c) counts[c.name] = (counts[c.name] || 0) + 1; });
    var built = Object.keys(counts).map(function (n) { return '<li>' + esc(n) + (counts[n] > 1 ? ' × ' + counts[n] : '') + '</li>'; }).join('');
    $('goal').innerHTML = '<span class="goal-title">⛵ ' + esc(name) + '’s Island</span><span class="goal-next">Island level ' + lv +
      (bc ? ' · Beis Chabad level ' + bc : ' · no Beis Chabad yet') + '</span>';
    $('hintText').textContent = 'You are visiting. Tap the island to walk around. You can look, but not change anything.';
    $('hintCancel').hidden = true; $('hint').classList.remove('placing');
    var p = $('visitPanel'); p.hidden = false;
    var market = (state.visiting.market || []).map(function (m) { return marketRow(m, m.left, m.left + ' left · '); }).join('');
    p.innerHTML = '<h2>⛵ Visiting ' + esc(name) + '</h2>' +
      '<div class="market"><h3>🛒 ' + esc(name) + '’s market</h3>' + (market || '<p>No resources here yet.</p>') + '<p class="mkt-note">The coins go to ' + esc(name) + '. You can buy, but not change his island.</p></div>' +
      '<p>' + (built ? 'On his island:' : 'He has not built anything yet.') + '</p>' + (built ? '<ul>' + built + '</ul>' : '') +
      '<div class="btns"><button type="button" class="gold" id="sailHome">🏝️ Sail home</button><button type="button" class="plain" id="visitOther">Visit someone else</button></div>';
  }
  async function openVisit() {
    if (state.busy) return;
    var list = $('visitList'); list.innerHTML = '<p class="visit-empty">Looking for your classmates…</p>';
    $('visitDlg').showModal();
    try {
      var r = await api('classmates');
      list.innerHTML = r.classmates.length ? r.classmates.map(function (c) {
        return '<button type="button" data-visit="' + esc(c.id) + '"><span class="visit-face">' + AV.html(c.look) + '</span>' + esc(c.name) +
          '<small class="visit-res" title="Resources on his island">' + ((c.res || []).map(resIcon).join(' ') || '&nbsp;') + '</small></button>';
      }).join('') : '<p class="visit-empty">No classmates to visit yet. You can buy resources in your own 🏪 Market.</p>';
    } catch (e) { list.innerHTML = '<p class="visit-empty">' + esc(e.message) + '</p>'; }
  }
  async function startVisit(id) {
    $('visitDlg').close();
    state.busy = true;
    try {
      var r = await api('visit', { studentId: id });
      if (!state.home) state.home = state.island;
      state.island = r.island; state.visiting = { id: id, name: r.name, market: r.market || [] }; state.tradeQty = {};
      if (state.homeTitle == null) state.homeTitle = $('islandName').textContent;
      $('islandName').textContent = 'Visiting ' + r.name;
      state.boy = null; state.placing = null; state.selected = null;
      document.body.classList.add('visiting');
      say('You sailed to ' + r.name + '’s island! ⛵', 'good');
    } catch (e) { say(e.message, 'bad'); }
    finally { state.busy = false; render(); }
  }
  // ---------- his own island's Market: every resource, always, at double the classmate price ----------
  function renderMarket() {
    $('marketCoins').textContent = state.balance.toLocaleString('en-US');
    $('marketList').innerHTML = L.RESOURCES.map(function (r) {
      return marketRow({ id: r.id, price: L.marketPrice(r.id) }, L.MAX_TRADE, 'you have ' + (myRes().have[r.id] || 0) + ' · ');
    }).join('');
  }
  function marketSay(text, bad) { $('marketMsg').textContent = text || ''; $('marketMsg').className = 'mkt-msg' + (bad ? ' bad' : ''); }
  function openMarket() {
    if (state.visiting || state.busy) return;
    state.tradeQty = {};
    // Opened because a building lacks something: start with the amount he is short of.
    var sel = state.selected, t = sel && sel.type === 'thing' && state.island.items[sel.id];
    var needs = t ? L.needsFor(t.itemId, t.level + 1) : sel && sel.type === 'shop' ? L.needsFor(sel.id, 1) : {};
    L.missingFor(myRes(), needs).forEach(function (m) { state.tradeQty[m.id] = m.short; });
    marketSay(''); renderMarket(); $('marketDlg').showModal();
  }
  async function buyMarket(kind, qty) {
    var r = L.resource(kind);
    if (!r || state.busy) return;
    var cost = qty * L.marketPrice(kind);
    if (!(await confirmBuy('<div class="return-pic">' + r.icon + '</div>', 'Buy ' + qty + ' ' + r.icon + ' ' + r.name + ' for ' + cost + ' 🪙?', cost))) return;
    state.busy = true; renderMarket();
    try {
      var res = await api('market-buy', { resource: kind, qty: qty, purchaseId: newId() });
      if (res.repeated) await reload(); else { state.island = res.island; state.balance = res.coins; }
      state.tradeQty[kind] = 1;
      marketSay('You bought ' + qty + ' ' + r.icon + ' ' + r.name + '!');
    } catch (e) { marketSay(e.message, true); await reload().catch(function () {}); }
    finally { state.busy = false; render(); renderMarket(); }
  }
  function onMarketClick(ev) {
    ev.stopPropagation(); // the page's own click handler is for the island and the shop
    if (ev.target.closest('#marketClose')) { $('marketDlg').close(); return; }
    var q = ev.target.closest('[data-qty]'), b = ev.target.closest('[data-trade]');
    if (q && !q.disabled) { state.tradeQty[q.dataset.qty] = Math.max(1, (state.tradeQty[q.dataset.qty] || 1) + Number(q.dataset.d)); renderMarket(); }
    if (b && !b.disabled) buyMarket(b.dataset.trade, Number(b.dataset.n) || 1);
  }
  async function buyResource(kind, qty) {
    var r = L.resource(kind), m = (state.visiting.market || []).filter(function (x) { return x.id === kind; })[0];
    if (!r || !m || state.busy) return;
    var cost = qty * m.price, who = state.visiting.name;
    if (!(await confirmBuy('<div class="return-pic">' + r.icon + '</div>', 'Buy ' + qty + ' ' + r.icon + ' ' + r.name + ' from ' + who + ' for ' + cost + ' 🪙?', cost))) return;
    state.busy = true; renderVisit();
    try {
      var res = await api('trade', { studentId: state.visiting.id, resource: kind, qty: qty, purchaseId: newId() });
      if (res.repeated) { await reload(); }
      else { state.home = res.island; state.balance = res.coins; if (res.market) state.visiting.market = res.market; }
      state.tradeQty[kind] = 1;
      say('You bought ' + qty + ' ' + r.icon + ' ' + r.name + '! ' + who + ' got ' + cost + ' 🪙', 'good');
    } catch (e) { say(e.message, 'bad'); }
    finally { state.busy = false; render(); }
  }
  function sailHome() {
    if (!state.home) return;
    state.island = state.home; state.home = null; state.visiting = null; state.boy = null;
    if (state.homeTitle != null) { $('islandName').textContent = state.homeTitle; state.homeTitle = null; }
    document.body.classList.remove('visiting'); $('visitPanel').hidden = true;
    say('Welcome home! 🏝️', 'good');
    render();
    if (!state.preview) reload().then(render).catch(function () {});
  }

  function render() {
    $('points').textContent = state.balance;
    renderReturn();
    $('avatarFace').innerHTML = boySvg();
    renderPeople();
    renderResBar();
    if (state.visiting) { renderVisit(); renderIsland(); return; }
    renderTabs(); renderCards(); renderDetail(); renderHint(); renderGoal(); renderIsland();
  }

  // ---------- return unused coins ----------
  // Coins he bought and has not used go back into points, at the rate he bought them at (the server works it out;
  // the free coins never count). The button shows how many coins he can return.
  function returnable() { var r = state.island && state.island.returnable; return r && r.coins > 0 && r.points > 0 ? r : null; }
  function renderReturn() {
    var r = !state.visiting && returnable(), b = $('returnBtn');
    b.hidden = !r; b.disabled = !!state.busy;
    if (r) $('returnCount').textContent = r.coins.toLocaleString('en-US');
  }
  function openReturn() {
    var r = returnable();
    if (!r || state.busy) return;
    $('returnTitle').textContent = 'Return ' + r.coins.toLocaleString('en-US') + ' 🪙 for ' + r.points + ' point' + (r.points === 1 ? '' : 's') + '?';
    $('returnText').textContent = 'These are coins you bought and have not used yet. You get them back as Student Rewards points, at the rate you bought them. Free coins stay on your island.';
    var dlg = $('returnDlg');
    dlg.returnValue = '';
    dlg.onclose = function () { if (dlg.returnValue === 'yes') doReturn(r.points); };
    dlg.showModal();
    $('returnNo').focus();
  }
  async function doReturn(points) {
    if (state.busy) return;
    state.busy = true; render();
    try {
      var r = await api('return-coins', { points: points, purchaseId: newId() });
      if (r.repeated) await reload();
      else {
        state.island = r.island; state.balance = r.island.coins;
        if (r.balance != null) state.points = r.balance;
        say('You got ' + r.points + ' point' + (r.points === 1 ? '' : 's') + ' back! ★', 'good');
      }
    } catch (e) { say(e.message, 'bad'); await reload().catch(function () {}); }
    finally { state.busy = false; render(); }
  }

  // ---------- actions ----------
  function confirmBuy(picHtml, question, cost) {
    return ask(picHtml, question, 'You will have ' + (state.balance - cost) + ' coins left.', 'Yes, buy it', true);
  }
  // Put away is easy to press by mistake, and it looks to a boy as if his building was deleted: ask first, and say it stays his.
  function confirmAway(inst) {
    var t = state.island.items[inst], c = t && item(t.itemId);
    if (!c) return Promise.resolve(false);
    return ask(pictureFor(c, t.level), 'Are you sure you want to put away your ' + c.name + '?', 'It comes off your island and goes to My things. You keep it, and you can place it again for free.', 'Yes, put it away', false);
  }
  function ask(picHtml, question, note, yes, focusYes) {
    return new Promise(function (resolve) {
      var dlg = $('confirm');
      $('confirmPic').innerHTML = picHtml;
      $('confirmQ').textContent = question;
      $('confirmLeft').textContent = note;
      $('confirmYes').textContent = yes;
      dlg.returnValue = '';
      dlg.onclose = function () { resolve(dlg.returnValue === 'yes'); };
      dlg.showModal();
      $(focusYes ? 'confirmYes' : 'confirmNo').focus();
    });
  }
  async function spend(action, payload, it, level, question, cost) {
    if (state.busy) return;
    if (!(await confirmBuy(pictureFor(it, level), question, cost))) return;
    state.busy = true; renderDetail();
    var before = L.islandLevel(state.island);
    try {
      var r = await api(action, Object.assign({ purchaseId: newId() }, payload));
      if (r.repeated) { await reload(); return; }
      state.island = r.island; state.balance = r.coins;
      var after = L.islandLevel(state.island);
      if (action === 'land') say('Your island grew! 🎉', 'good');
      else if (after > before) say(it.name + (action === 'buy' ? ' is built' : ' is level ' + r.toLevel) + '! Island level ' + after + ' is open 🎉', 'good');
      else if (action === 'upgrade') say(it.name + ' is now level ' + r.toLevel + '! 🎉', 'good');
      else if (it.id === 'house') say('A family of ' + L.FAMILY_SIZE + ' moved in! 👥 ' + L.population(state.island) + ' people live here 🎉', 'good');
      else say('You bought ' + it.name + '! 🎉', 'good');
      if (action === 'buy') { state.selected = { type: 'thing', id: r.instanceId }; state.placing = r.instanceId; }
    } catch (e) { say(e.message, 'bad'); await reload().catch(function () {}); }
    finally { state.busy = false; render(); if (!state.placing) maybeCelebrate(); } // a new House: after it is placed
  }
  async function place(inst, x, y, away) {
    try {
      if (state.collectRun) throw new Error('One moment, collecting your coins…');
      var r = await api('place', away ? { instanceId: inst, away: true } : { instanceId: inst, x: x, y: y });
      takeIsland(r.island); state.placing = null;
      if (!away) { var spot = spotInFront(x, y, L.sizeOf(catOf(inst))); if (spot) walkTo(spot[0], spot[1]); }
      say(away ? 'Put away. It is in My things.' + (r.collected ? ' +' + r.collected + ' coins collected!' : '') : 'Placed!', 'good');
    } catch (e) { say(e.message, 'bad'); }
    render();
    if (!state.placing) maybeCelebrate();
  }
  function onClick(ev) {
    // Visiting: he can only walk, sail home, or sail on. Nothing on the classmate's island can be changed.
    if (state.visiting) {
      if (ev.target.closest('#sailHome')) { sailHome(); return; }
      if (ev.target.closest('#visitOther')) { openVisit(); return; }
      var qb = ev.target.closest('[data-qty]');
      if (qb && !qb.disabled) { var qk = qb.dataset.qty; state.tradeQty[qk] = Math.max(1, (state.tradeQty[qk] || 1) + Number(qb.dataset.d)); renderVisit(); return; }
      var tb = ev.target.closest('[data-trade]');
      if (tb && !tb.disabled) { buyResource(tb.dataset.trade, Number(tb.dataset.n) || 1); return; }
      var vt = ev.target.closest('.tile.free[data-c]');
      if (vt) walkTo(+vt.dataset.c, +vt.dataset.r);
      var vf = ev.target.closest('[data-thing]'), vit = vf && state.island.items[vf.dataset.thing];
      if (vit && L.funAction(item(vit.itemId))) walkTo(vit.x, vit.y);
      return;
    }
    if (ev.target.closest('[data-market]')) { openMarket(); return; }
    if (ev.target.closest('#earnBtn')) { state.selected = { type: 'trade' }; render(); return; }
    var t = ev.target.closest('[data-tab]');
    if (t) { state.tab = t.dataset.tab; state.selected = state.tab === 'land' ? { type: 'shop', id: 'land' } : null; render(); return; }
    var ps = ev.target.closest('[data-pick-shop]');
    if (ps) { state.selected = { type: 'shop', id: ps.dataset.pickShop }; render(); return; }
    var pt = ev.target.closest('[data-pick-thing]');
    if (pt) { state.selected = { type: 'thing', id: pt.dataset.pickThing }; state.tab = 'mine'; render(); return; }
    var ct = ev.target.closest('[data-collect]');
    if (ct) { collect(ct.dataset.collect); return; }
    var th = ev.target.closest('[data-thing]');
    if (th && !state.placing && waiting(th.dataset.thing).coins) {
      // Coins waiting: collect them, and show the building's panel (only the panel and highlight change, so +coins can fly).
      state.selected = { type: 'thing', id: th.dataset.thing };
      [].forEach.call(document.querySelectorAll('#island .thing.sel'), function (x) { x.classList.remove('sel'); });
      th.classList.add('sel'); renderDetail();
      collect(th.dataset.thing); return;
    }
    if (th && !state.placing) {
      var tit = state.island.items[th.dataset.thing];
      state.selected = { type: 'thing', id: th.dataset.thing };
      if (tit && L.funAction(item(tit.itemId))) {
        // Walk onto it and play; only the panel and the highlight change, so the walk is not interrupted.
        [].forEach.call(document.querySelectorAll('#island .thing.sel'), function (x) { x.classList.remove('sel'); });
        th.classList.add('sel'); renderDetail();
        walkTo(tit.x, tit.y); return;
      }
      render(); return;
    }
    var a = ev.target.closest('[data-act]');
    if (a && !a.disabled) {
      var act = a.dataset.act;
      if (act === 'land') { var land = item('land'), lvl = state.island.land, p = land.levels[lvl].price; spend('land', {}, land, 1, 'Buy more land for ' + p + ' 🪙?', p); }
      if (act === 'buy') { var it = item(a.dataset.item), pr = it.levels[0].price; spend('buy', { itemId: it.id }, it, 1, 'Buy ' + it.name + ' for ' + pr + ' 🪙?', pr); }
      if (act === 'upgrade') { var x = state.island.items[a.dataset.inst], c = item(x.itemId), np = c.levels[x.level].price; spend('upgrade', { instanceId: a.dataset.inst }, c, x.level + 1, 'Upgrade ' + c.name + ' to level ' + (x.level + 1) + ' for ' + np + ' 🪙?', np); }
      if (act === 'move') { state.placing = a.dataset.inst; render(); }
      if (act === 'away') { var gone = a.dataset.inst; confirmAway(gone).then(function (yes) { if (yes) place(gone, 0, 0, true); }); }
      return;
    }
    var tile = ev.target.closest('.tile[data-c]');
    if (tile) {
      var cc = +tile.dataset.c, rr = +tile.dataset.r;
      if (state.placing) {
        var why = L.placeProblem(state.island.land, state.island.items, state.catalog, state.placing, cc, rr);
        if (why) say(why, 'bad'); else place(state.placing, cc, rr);
      } else if (tile.classList.contains('free')) walkTo(cc, rr);
    }
  }
  async function reload() {
    var r = await api('load');
    // While visiting, his own island waits in state.home.
    state.catalog = r.catalog; state.balance = r.island.coins || 0;
    if (r.island.now) state.clock = r.island.now - Date.now();
    if (state.visiting) state.home = r.island; else state.island = r.island;
    state.points = r.balance; state.coinsPerPoint = r.coinsPerPoint || 10;
    // Every boy's 500 free starting coins (given once, by the server): say so the one time they arrive.
    if (r.welcomeCoins > 0) setTimeout(function () { say('🎁 You got ' + r.welcomeCoins + ' free island coins!', 'good'); }, 0);
    else setTimeout(saleNews, 0);
  }

  // ---------- closed or locked ----------
  // The gate (game-gate.js) and the teacher's locks (student-lock.js) cover the page. A pop-up of ours would still show on top of
  // their cover (the browser draws an open dialog above everything), so none opens while covered and an open one is closed.
  function pageCovered() {
    var lock = document.getElementById('b3StudentLockCover');
    return !!document.getElementById('b3-gate-overlay') || !!document.getElementById('b3-gate-hide-style') || !!(lock && !lock.hidden);
  }
  function watchCover() {
    var was = pageCovered();
    setInterval(function () {
      var now = pageCovered();
      if (now) [].forEach.call(document.querySelectorAll('dialog[open]'), function (d) { if (d.id !== 'fttGalleryShareDialog') d.close(''); });
      else if (was && $('loading').hidden) maybeCelebrate();
      was = now;
    }, 400);
  }
  // The locks are read a moment after the gate opens the page. The island used to be on the screen until then and flashed for a boy
  // whose teacher had locked it, so "Loading your island…" stays until they are known (or 8 seconds, so a bad connection cannot hold it).
  function locksKnown() {
    var until = Date.now() + 8000;
    return new Promise(function (resolve) {
      (function look() {
        var lock = window.B3StudentLock;
        if (!lock || lock.ready !== false || Date.now() > until) resolve(); else setTimeout(look, 100);
      })();
    });
  }

  // ---------- start ----------
  async function start() {
    document.addEventListener('click', onClick);
    watchCover();
    ART.preload(); AV.preload();
    $('avatarBtn').addEventListener('click', openAvatar);
    $('avatarDlg').addEventListener('click', onAvatarClick);
    $('visitBtn').addEventListener('click', openVisit);
    $('marketDlg').addEventListener('click', onMarketClick);
    $('returnBtn').addEventListener('click', openReturn);
    $('visitDlg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-visit]');
      if (b) startVisit(b.dataset.visit); else if (e.target.closest('#visitCancel')) $('visitDlg').close();
    });
    $('hintCancel').addEventListener('click', function () { state.placing = null; render(); maybeCelebrate(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && state.placing) { state.placing = null; render(); } });
    window.addEventListener('resize', function () { renderIsland(); });
    setInterval(function () { if (!document.hidden) coinTags(); }, 30000); // the waiting coins grow while he plays
    // The island's area can also change size without a window resize (a banner or bar added above the page).
    if (window.ResizeObserver) { var lastH = 0; new ResizeObserver(function (e) { var h = Math.round(e[0].contentRect.height); if (h !== lastH) { lastH = h; renderIsland(); } }).observe($('island')); }
    try {
      var signedIn = boySignedIn() && await ownerSwitchOn() && await signIn();   // switched OFF: the sample preview, nothing saved
      if (signedIn) {
        await reload();
        await locksKnown();
        // Coins change when he trades points in the Prize Store (another tab): refresh when he comes back.
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'visible' && !state.busy) reload().then(render).catch(function () {});
        });
        var first = String(state.name || '').trim().split(/\s+/)[0];
        $('islandName').textContent = first ? first + '’s Island' : '';
      } else {
        state.preview = true;
        state.catalog = L.STARTER_CATALOG.map(function (i) { return Object.assign({}, i); }).sort(function (a, b) { return a.order - b.order; });
        state.balance = 12000;
        state.island = { land: 0, items: {}, tiles: [], coins: 12000, earned: 90, sales: [{ name: 'Sample', kind: 'wood', qty: 3, coins: 90, at: 1 }],
          res: { kinds: ['wood', 'stone'], have: { wood: 6, stone: 4, fish: 0, wheat: 0, wool: 0 }, cap: L.RES_CAP, regrow: L.RES_REGROW } };
        $('islandName').textContent = 'Preview: sample coins, nothing is saved';
      }
      $('loading').hidden = true;
      render();
      maybeCelebrate();
    } catch (e) {
      $('loading').innerHTML = esc(e.message || 'Could not open My Island.') + '<br><a href="../index.html">Back to Fun Torah Tools</a>';
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
