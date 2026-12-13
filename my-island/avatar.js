/* My Island: draws a boy's avatar by stacking its picture layers (my-island/art/avatar/*.webp, all the same size:
   the base boy, then one layer per part, see MyIslandLayout.avatarLayers). Used on the island, on the My avatar
   button, in the avatar editor and (later) when visiting a classmate's island. */
(function (root) {
  'use strict';
  var L = root.MyIslandLayout;
  var me = document.currentScript && document.currentScript.src;
  var BASE = me ? me.replace(/[^/]*$/, '') + 'art/avatar/' : 'art/avatar/';
  function url(layer) { return BASE + layer + '.webp'; }
  // Any look the editor can show (it previews things before he buys them), so this does not check what he owns.
  function html(look) {
    return '<span class="avs" aria-hidden="true">' + L.avatarLayers(look || {}).map(function (n) {
      return '<img src="' + url(n) + '" alt="" draggable="false">';
    }).join('') + '</span>';
  }
  // Load every layer once, so a change shows at once (about 100 KB in all).
  function preload() {
    [L.AVATAR_BASE].concat.apply([L.AVATAR_BASE], L.AVATAR_PARTS.map(function (p) { return p.options.map(function (o) { return o.layer; }).filter(Boolean); }))
      .forEach(function (n) { var i = new Image(); i.src = url(n); });
  }
  root.MyIslandAvatar = { html: html, url: url, preload: preload };
})(window);
