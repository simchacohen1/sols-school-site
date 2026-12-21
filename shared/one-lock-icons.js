(function (root) {
  // The icon and name of each item in "Open one game for some boys…" (one-lock.html): the SAME icon and name the boys see.
  // 1. A tile on the boys' home page: its icon and name (the tool's own name: Chayus Meter, not the boys' "Davening", so the
  //    two Davening items can be told apart), from shared/home-tool-registry.js (the one source of those tiles).
  // 2. Otherwise an Arcade game: its icon and name on the Arcade's own tile. ARCADE is a copy of multiplayer/center.js GAMES;
  //    tests/one-lock-icons.test.cjs fails if the two ever differ.
  // 3. Otherwise a teacher tool on Teacher Home with the same id (Class Pointer, Chavrusa…), then a few fixed ones.
  var ARCADE = {
    'shorashim': ['🔤', 'Shorashim Race'], 'yiddish': ['🗣️', 'Yiddish Race'], 'gematria': ['🔢', 'Gematria Race'],
    'weekly-quiz': ['📘', 'Quiz Center Race'], 'rashi-letters': ['✍️', 'Rashi Letters Match'], 'connect-four': ['🟡', 'Connect 4'],
    'tic-tac-toe': ['⭕', 'Tic Tac Toe'], 'memory-match': ['🧠', 'Memory Match'], 'checkers': ['♟️', 'Checkers'], 'reversi': ['⚫', 'Othello'],
    'bingo': ['🎱', 'Bingo'], 'math-race': ['➕', 'Math Race'], 'set': ['🟣', 'Set'], 'ludo': ['🎲', 'Ludo'], 'dominoes': ['🁣', 'Dominoes'],
    'go-fish': ['🐟', 'Go Fish'], 'uno-style': ['UNO', 'Uno-style Cards'], 'tag': ['🏷️', 'Regular Tag'], 'manhunt': ['🔍', 'Manhunt'],
    'dreidel-ice': ['❄️', 'Dreidel on Ice'], 'dreidel-classic': ['🪙', 'Dreidel Classic'], 'dreidel-battle': ['⚔️', 'Dreidel Battle'],
    'dreidel-target': ['🎯', 'Dreidel Target'], 'dreidel-longest': ['⏱️', 'Longest Spin'], 'dreidel-bowling': ['🎳', 'Dreidel Bowling'],
    'dreidel-gelt': ['🪙', 'Gelt Grab'], 'dreidel-letter': ['🔤', 'Letter Hunt'], 'dreidel-distance': ['📏', 'Dreidel Distance'],
    'dreidel-championship': ['🏆', 'Dreidel Championship']
  };
  var FIXED = { 'word-bank': ['🔤', 'Word Bank'], 'homework': ['📚', 'Homework'] };
  function registry() { return root.B3HomeToolRegistry || null; }
  function homeTile(id) {
    var r = registry(), hit = null;
    if (!r) return null;
    r.groups.forEach(function (g) { g.tiles.forEach(function (t) { if (!hit && t.id === id && !t.companion && t.studentHome !== false) hit = t; }); });
    return hit;
  }
  function anyTile(id) {
    var r = registry(), hit = null;
    if (!r) return null;
    r.groups.forEach(function (g) { g.tiles.forEach(function (t) { if (!hit && t.id === id && !t.companion) hit = t; }); });
    (r.teacherTools || []).forEach(function (t) { if (!hit && t.id === id) hit = t; });
    return hit;
  }
  // { icon, kind: '' | 'img' | 'rashi', name } for one item ({ id, name } from arcade-open-policy.js ITEMS).
  function iconFor(item) {
    var t = homeTile(item.id);
    if (t) return { icon: t.icon, kind: t.iconKind || '', name: t.title };
    var a = ARCADE[item.id];
    if (a) return { icon: a[0], kind: '', name: a[1] };
    var f = FIXED[item.id];
    if (f) return { icon: f[0], kind: '', name: f[1] };
    t = anyTile(item.id);
    if (t) return { icon: t.icon, kind: t.iconKind || '', name: t.title || item.name };
    return { icon: '⬜', kind: '', name: item.name };
  }
  root.B3ItemIcons = Object.freeze({ ARCADE: ARCADE, iconFor: iconFor });
})(typeof window !== 'undefined' ? window : globalThis);
