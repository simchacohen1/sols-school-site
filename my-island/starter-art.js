/* My Island: the pictures for the starter shop items (picture "starter:<key>"). Real art (my-island/art/*.webp, made
   from the owner's art pack: one 512px copy for the island and one 160px copy for the shop). An upgrade swaps the
   picture for the next level's, in the same place. Items the owner adds use their own uploaded pictures instead.
   Every picture is square, transparent, with the item standing on its ground at the bottom centre of the frame. */
(function (root) {
  'use strict';
  var BASE = (function () {
    var s = document.currentScript && document.currentScript.src;
    return s ? s.replace(/[^/]*$/, '') + 'art/' : 'art/';
  })();
  // key -> picture per level (the last one repeats for any higher level).
  var FILES = {
    house: ['house-1', 'house-2', 'house-3'],
    bakery: ['bakery-1', 'bakery-2', 'bakery-3'],
    'beis-chabad': ['beis-chabad-1', 'beis-chabad-2', 'beis-chabad-3'],
    tree: ['tree-small', 'tree-big'],
    'flower-bed': ['flower-bed'],
    land: ['grass-tile'],
    // Fun items: the owner's pictures, scaled so their grass base matches the flower bed's.
    'jump-block': ['fun/jump-block'],
    trampoline: ['fun/trampoline'],
    swings: ['fun/swings']
  };
  function file(name, small) { return (small ? 'thumb/' : '') + name + '.webp'; }
  function key(picture) { return String(picture || '').replace(/^starter:/, ''); }
  function url(picture, level, small) {
    var f = FILES[key(picture)];
    if (!f) return '';
    var name = f[Math.min(f.length, Math.max(1, Number(level) || 1)) - 1];
    return BASE + file(name, small);
  }
  function draw(picture, level, big) {
    var u = url(picture, level, !big);
    return u ? '<img src="' + u + '" alt="" draggable="false">' : '';
  }
  // Load every island picture once, so a new building or an upgrade shows at once (about 0.7 MB in all).
  function preload() {
    Object.keys(FILES).forEach(function (k) { FILES[k].forEach(function (n) { var i = new Image(); i.src = BASE + file(n, false); }); });
  }
  var api = { draw: draw, url: url, preload: preload, has: function (p) { return !!FILES[key(p)]; }, GRASS: BASE + 'grass-tile.webp' };
  root.MyIslandArt = api;
})(window);
