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
    home: null, visiting: null // visiting a classmate: home = his own island, island = the classmate's (read-only), visiting = { name }
  };
  var TABS = [{ id: 'land', name: 'Land' }, { id: 'buildings', name: 'Buildings' }, { id: 'details', name: 'Details' }, { id: 'fun', name: 'Fun' }, { id: 'mine', name: 'My things' }];

  // ---------- server ----------
  function app() {
    var name = 'MyIslandStudent', a;
    try { a = firebase.app(name); } catch (_) { a = firebase.initializeApp(window.B3_FIREBASE_CONFIG, name); }
    return a;
  }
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
    function done(extra) { state.island.tiles = Object.keys(L.tilesFor(state.island.land)); state.island.coins = state.balance; return Object.assign({ ok: true, island: state.island, coins: state.balance }, extra || {}); }
    // Preview: one sample classmate with a small built island.
    if (action === 'classmates') return { ok: true, classmates: [{ id: 'sample', name: 'Sample', look: { hair: 'curly', clothes: 'polo' }, land: 2 }] };
    if (action === 'visit') return { ok: true, name: 'Sample', island: { land: 2, tiles: [], avatar: { look: { hair: 'curly', clothes: 'polo' }, owned: {} },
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
    if (action === 'land') { var land = cat.land; cost = land.levels[state.island.land].price; to = state.island.land + 1; }
    if (action === 'buy') { cost = cat[p.itemId].levels[0].price; to = 1; }
    if (action === 'upgrade') { var x = items[p.instanceId]; cost = cat[x.itemId].levels[x.level].price; to = x.level + 1; }
    if (state.balance < cost) { var e = new Error('You need ' + (cost - state.balance) + ' more coins for this.'); e.need = cost - state.balance; throw e; }
    state.balance -= cost;
    if (action === 'land') state.island.land = to;
    if (action === 'buy') items[p.purchaseId] = { itemId: p.itemId, level: 1 };
    if (action === 'upgrade') items[p.instanceId].level = to;
    return done({ kind: action, cost: cost, toLevel: to, instanceId: action === 'buy' ? p.purchaseId : p.instanceId, itemId: p.itemId });
  }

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
    // Visiting: the classmate stands on his own island, with his name.
    var host = state.visiting && hostSpot(owned, covered);
    if (host) html += '<div class="boy host" id="host" data-c="' + host[0] + '" data-r="' + host[1] + '"><span class="host-name">' + esc(state.visiting.name) + '</span>' + AV.html((state.island.avatar || {}).look) + '</div>'; // the server already checked his look
    var root = $('island');
    root.innerHTML = html;
    placeBoy(false);
    var h = $('host');
    if (h) placeFigure(h, { c: +h.dataset.c, r: +h.dataset.r }, false);
    root.parentElement.classList.toggle('placing', !!state.placing);
    root.classList.toggle('placing', !!state.placing);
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
      if (landLocked()) return '<span class="chip price-locked">' + p + ' 🪙</span><span class="chip lock">🔒 Grow your Beis Chabad</span>';
      return state.balance >= p ? '<span class="chip">' + p + ' 🪙</span>' : '<span class="chip need">Need ' + (p - state.balance) + ' more</span>';
    }
    if (!it.multi && owned(it.id).length) return '<span class="chip own">✓ Owned</span>';
    var price = it.levels[0].price;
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
      var list = state.catalog.filter(function (i) { return i.category === state.tab; });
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
        else if (landLocked()) html = head(it, 1, 'Costs ' + it.levels[lvl].price + ' 🪙. ' + lock(null, 'land') + ' Each Beis Chabad level opens more land.') + '<div class="btns"><button class="gold" disabled>🔒 More land after the next goal</button></div>';
        else {
          var p = it.levels[lvl].price, adds = L.LAND_STEPS[lvl].length;
          html = head(it, 1, 'Land step ' + (lvl + 1) + ' of ' + max + ' · adds ' + adds + ' spots (the dashed squares)') +
            '<div class="btns"><button class="gold" data-act="land" ' + (state.balance < p || state.busy ? 'disabled' : '') + '>' + (state.balance < p ? 'Need ' + (p - state.balance) + ' more coins' : 'Buy land for ' + p + ' 🪙') + '</button></div>';
        }
      } else if (it) {
        var mine = owned(it.id), price = it.levels[0].price;
        var sub = (it.levels.length > 1 ? 'Can grow to level ' + it.levels.length + '. ' : '') + (it.multi ? 'You can buy more than one.' : 'One per island.');
        if (!it.multi && mine.length) html = head(it, 1, 'You own this. Upgrade it from My things.') + '<div class="btns"><button class="plain" data-pick-thing="' + esc(mine[0]) + '">Show my ' + esc(it.name) + '</button></div>';
        else if (lock(it, 'buy')) html = head(it, 1, 'Costs ' + price + ' 🪙. ' + lock(it, 'buy')) + '<div class="btns"><button class="gold" disabled>🔒 Not yet</button></div>';
        else html = head(it, 1, sub) + '<div class="btns"><button class="gold" data-act="buy" data-item="' + esc(it.id) + '" ' + (state.balance < price || state.busy ? 'disabled' : '') + '>' + (state.balance < price ? 'Need ' + (price - state.balance) + ' more coins' : 'Buy for ' + price + ' 🪙') + '</button></div>';
      }
    } else if (sel && sel.type === 'thing') {
      var t = state.island.items[sel.id], c = t && item(t.itemId);
      if (c) {
        var top = t.level >= c.levels.length, next = top ? 0 : c.levels[t.level].price, placed = Number.isInteger(t.x);
        var why = top ? '' : lock(c, 'upgrade', t.level + 1);
        html = head(c, t.level, why || ('Level ' + t.level + ' of ' + c.levels.length + (placed ? ' · on your island' : ' · not placed yet'))) + '<div class="btns">' +
          (top ? '<button class="gold" disabled>Biggest level</button>' : why ? '<button class="gold" disabled>🔒 Upgrade to level ' + (t.level + 1) + ' · ' + next + ' 🪙</button>' : '<button class="gold" data-act="upgrade" data-inst="' + esc(sel.id) + '" ' + (state.balance < next || state.busy ? 'disabled' : '') + '>' + (state.balance < next ? 'Upgrade: need ' + (next - state.balance) + ' more coins' : 'Upgrade to level ' + (t.level + 1) + ' · ' + next + ' 🪙') + '</button>') +
          '<button class="plain" data-act="move" data-inst="' + esc(sel.id) + '">' + (placed ? 'Move' : 'Place') + '</button>' +
          (placed ? '<button class="plain" data-act="away" data-inst="' + esc(sel.id) + '">Put away</button>' : '') + '</div>';
      }
    }
    if (!html) html = '<div class="row"><div class="big">' + ART.draw('starter:land', 1) + '</div><div><h2>Grow your island!</h2><div class="sub">Pick something in the shop. Get coins in the Prize Store with your Student Rewards points.</div></div></div>';
    d.innerHTML = html;
  }
  // The goal bar: what to build next to grow the Beis Chabad, with a tick per need.
  function renderGoal() {
    var g = L.currentGoal(state.island), el = $('goal'), lv = L.islandLevel(state.island), html;
    if (!g) {
      html = '<span class="goal-title">🏛️ Your Beis Chabad is a big center!</span><span class="goal-next">Everything on your island is open. Keep building!</span>';
    } else {
      var bc = item('beis-chabad'), mine = owned('beis-chabad');
      var opens = state.catalog.filter(function (i) { return (Number(i.unlock) || 1) === lv + 1; }).map(function (i) { return i.name; });
      if (L.landLimit(lv + 1) > L.landLimit(lv)) opens.unshift('more land');
      if (lv + 1 <= 3) opens.push('level ' + (lv + 1) + ' upgrades');
      var go = '';
      if (g.done && bc) go = mine.length
        ? '<button type="button" class="gold goal-go" data-pick-thing="' + esc(mine[0]) + '">Grow it to level ' + g.toLevel + '!</button>'
        : '<button type="button" class="gold goal-go" data-pick-shop="beis-chabad">Build it now!</button>';
      html = '<span class="goal-title">🏛️ Goal ' + g.step + ' of ' + g.steps + ': ' + esc(g.title) + '</span>' +
        '<span class="goal-list">' + g.needs.map(function (n) {
          return '<span class="goal-need' + (n.done ? ' done' : '') + '">' + (n.done ? '✓' : '○') + ' ' + esc(n.label) + (n.count > 1 ? ' (' + n.have + '/' + n.count + ')' : '') + '</span>';
        }).join('') + (g.done ? '' : '<span class="goal-need">○ then ' + (mine.length ? 'grow the Beis Chabad' : 'build the Beis Chabad') + '</span>') + '</span>' + go +
        (opens.length ? '<span class="goal-next">Opens next: ' + esc(opens.join(', ')) + '</span>' : '');
    }
    el.innerHTML = html;
    el.classList.toggle('ready', !!(g && g.done));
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
      $('hintText').textContent = state.tab === 'land' ? 'The dashed squares show the land you can buy next.' : 'Tap your island to walk there. Tap a building to upgrade or move it.';
      $('hintCancel').hidden = true; h.classList.remove('placing');
    }
  }
  // ---------- visiting a classmate ----------
  function renderVisit() {
    var isl = state.island, name = state.visiting.name, lv = L.islandLevel(isl), bc = L.beisChabadLevel(isl), counts = {};
    Object.keys(isl.items).forEach(function (id) { var c = item(isl.items[id].itemId); if (c) counts[c.name] = (counts[c.name] || 0) + 1; });
    var built = Object.keys(counts).map(function (n) { return '<li>' + esc(n) + (counts[n] > 1 ? ' × ' + counts[n] : '') + '</li>'; }).join('');
    $('goal').innerHTML = '<span class="goal-title">⛵ ' + esc(name) + '’s Island</span><span class="goal-next">Island level ' + lv +
      (bc ? ' · Beis Chabad level ' + bc : ' · no Beis Chabad yet') + '</span>';
    $('hintText').textContent = 'You are visiting. Tap the island to walk around. You can look, but not change anything.';
    $('hintCancel').hidden = true; $('hint').classList.remove('placing');
    var p = $('visitPanel'); p.hidden = false;
    p.innerHTML = '<h2>⛵ Visiting ' + esc(name) + '</h2><p>' + (built ? 'On his island:' : 'He has not built anything yet.') + '</p>' + (built ? '<ul>' + built + '</ul>' : '') +
      '<div class="btns"><button type="button" class="gold" id="sailHome">🏝️ Sail home</button><button type="button" class="plain" id="visitOther">Visit someone else</button></div>';
  }
  async function openVisit() {
    if (state.busy) return;
    var list = $('visitList'); list.innerHTML = '<p class="visit-empty">Looking for your classmates…</p>';
    $('visitDlg').showModal();
    try {
      var r = await api('classmates');
      list.innerHTML = r.classmates.length ? r.classmates.map(function (c) {
        return '<button type="button" data-visit="' + esc(c.id) + '"><span class="visit-face">' + AV.html(c.look) + '</span>' + esc(c.name) + '</button>';
      }).join('') : '<p class="visit-empty">No classmates to visit yet.</p>';
    } catch (e) { list.innerHTML = '<p class="visit-empty">' + esc(e.message) + '</p>'; }
  }
  async function startVisit(id) {
    $('visitDlg').close();
    state.busy = true;
    try {
      var r = await api('visit', { studentId: id });
      if (!state.home) state.home = state.island;
      state.island = r.island; state.visiting = { name: r.name };
      if (state.homeTitle == null) state.homeTitle = $('islandName').textContent;
      $('islandName').textContent = 'Visiting ' + r.name;
      state.boy = null; state.placing = null; state.selected = null;
      document.body.classList.add('visiting');
      say('You sailed to ' + r.name + '’s island! ⛵', 'good');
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
    $('avatarFace').innerHTML = boySvg();
    if (state.visiting) { renderVisit(); renderIsland(); return; }
    renderTabs(); renderCards(); renderDetail(); renderHint(); renderGoal(); renderIsland();
  }

  // ---------- actions ----------
  function confirmBuy(picHtml, question, cost) {
    return new Promise(function (resolve) {
      var dlg = $('confirm');
      $('confirmPic').innerHTML = picHtml;
      $('confirmQ').textContent = question;
      $('confirmLeft').textContent = 'You will have ' + (state.balance - cost) + ' coins left.';
      dlg.returnValue = '';
      dlg.onclose = function () { resolve(dlg.returnValue === 'yes'); };
      dlg.showModal();
      $('confirmYes').focus();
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
      else say('You bought ' + it.name + '! 🎉', 'good');
      if (action === 'buy') { state.selected = { type: 'thing', id: r.instanceId }; state.placing = r.instanceId; }
    } catch (e) { say(e.message, 'bad'); await reload().catch(function () {}); }
    finally { state.busy = false; render(); }
  }
  async function place(inst, x, y, away) {
    try {
      var r = await api('place', away ? { instanceId: inst, away: true } : { instanceId: inst, x: x, y: y });
      state.island = r.island; state.placing = null;
      if (!away) { var spot = spotInFront(x, y, L.sizeOf(catOf(inst))); if (spot) walkTo(spot[0], spot[1]); }
      say(away ? 'Put away. It is in My things.' : 'Placed!', 'good');
    } catch (e) { say(e.message, 'bad'); }
    render();
  }
  function onClick(ev) {
    // Visiting: he can only walk, sail home, or sail on. Nothing on the classmate's island can be changed.
    if (state.visiting) {
      if (ev.target.closest('#sailHome')) { sailHome(); return; }
      if (ev.target.closest('#visitOther')) { openVisit(); return; }
      var vt = ev.target.closest('.tile.free[data-c]');
      if (vt) walkTo(+vt.dataset.c, +vt.dataset.r);
      var vf = ev.target.closest('[data-thing]'), vit = vf && state.island.items[vf.dataset.thing];
      if (vit && L.funAction(item(vit.itemId))) walkTo(vit.x, vit.y);
      return;
    }
    var t = ev.target.closest('[data-tab]');
    if (t) { state.tab = t.dataset.tab; state.selected = state.tab === 'land' ? { type: 'shop', id: 'land' } : null; render(); return; }
    var ps = ev.target.closest('[data-pick-shop]');
    if (ps) { state.selected = { type: 'shop', id: ps.dataset.pickShop }; render(); return; }
    var pt = ev.target.closest('[data-pick-thing]');
    if (pt) { state.selected = { type: 'thing', id: pt.dataset.pickThing }; state.tab = 'mine'; render(); return; }
    var th = ev.target.closest('[data-thing]');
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
      if (act === 'away') place(a.dataset.inst, 0, 0, true);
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
    if (state.visiting) state.home = r.island; else state.island = r.island;
    state.points = r.balance; state.coinsPerPoint = r.coinsPerPoint || 10;
    // Every boy's 500 free starting coins (given once, by the server): say so the one time they arrive.
    if (r.welcomeCoins > 0) setTimeout(function () { say('🎁 You got ' + r.welcomeCoins + ' free island coins!', 'good'); }, 0);
  }

  // ---------- start ----------
  async function start() {
    document.addEventListener('click', onClick);
    ART.preload(); AV.preload();
    $('avatarBtn').addEventListener('click', openAvatar);
    $('avatarDlg').addEventListener('click', onAvatarClick);
    $('visitBtn').addEventListener('click', openVisit);
    $('visitDlg').addEventListener('click', function (e) {
      var b = e.target.closest('[data-visit]');
      if (b) startVisit(b.dataset.visit); else if (e.target.closest('#visitCancel')) $('visitDlg').close();
    });
    $('hintCancel').addEventListener('click', function () { state.placing = null; render(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && state.placing) { state.placing = null; render(); } });
    window.addEventListener('resize', function () { renderIsland(); });
    // The island's area can also change size without a window resize (a banner or bar added above the page).
    if (window.ResizeObserver) { var lastH = 0; new ResizeObserver(function (e) { var h = Math.round(e[0].contentRect.height); if (h !== lastH) { lastH = h; renderIsland(); } }).observe($('island')); }
    try {
      var signedIn = await signIn();
      if (signedIn) {
        await reload();
        // Coins change when he trades points in the Prize Store (another tab): refresh when he comes back.
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'visible' && !state.busy) reload().then(render).catch(function () {});
        });
        var first = String(state.name || '').trim().split(/\s+/)[0];
        $('islandName').textContent = first ? first + '’s Island' : '';
      } else {
        state.preview = true;
        state.catalog = L.STARTER_CATALOG.map(function (i) { return Object.assign({}, i); }).sort(function (a, b) { return a.order - b.order; });
        state.balance = 5000; state.island = { land: 0, items: {}, tiles: [], coins: 5000 };
        $('islandName').textContent = 'Preview: sample coins, nothing is saved';
      }
      $('loading').hidden = true;
      render();
    } catch (e) {
      $('loading').innerHTML = esc(e.message || 'Could not open My Island.') + '<br><a href="../index.html">Back to Fun Torah Tools</a>';
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
