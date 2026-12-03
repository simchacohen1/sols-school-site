/* Posuk Practice "Split into parts": divides a long posuk (or a few pesukim) into 2-4 short sections at the natural
   breaks of the posuk, the trop (cantillation marks): esnachta first, then zakef, segol, shalshelet, revia and the rest.
   Runs in the browser (window.B3PosukSplit) and in Node (tests). It only chooses where to cut. The words are never changed:
   joining the parts with a space gives back the same words. */
(function (root) {
  'use strict';
  var MAX_PARTS = 4, MIN_WORDS = 3, TARGET_WORDS = 8, MAX_PART_WORDS = 8;
  // How strong a break each mark makes. Esnachta is the main break of a posuk.
  var STRENGTH = {
    '֑': 10,                       // esnachta
    '֔': 6, '֕': 6,           // zakef katan, zakef gadol
    '֒': 5, '֓': 5,           // segol, shalshelet
    '֗': 3,                        // revia
    '֖': 2, '֙': 2, '֛': 2   // tipcha, pashta, tevir
  };
  var SOF_POSUK = '׃', SOF_POSUK_STRENGTH = 9;

  function words(text) { return String(text || '').trim().split(/\s+/).filter(Boolean); }
  function strengthAfter(word) {
    var best = 0;
    if (word.indexOf(SOF_POSUK) >= 0) best = SOF_POSUK_STRENGTH;
    for (var i = 0; i < word.length; i++) { var s = STRENGTH[word.charAt(i)]; if (s && s > best) best = s; }
    return best;
  }
  function partsWanted(n) { return Math.max(2, Math.min(MAX_PARTS, Math.ceil(n / TARGET_WORDS))); }
  // A posuk can only be split if it has enough words for two sections of at least MIN_WORDS... except very short ones.
  function canSplit(text) { return words(text).length >= 4; }

  /* Returns an array of 2-4 section texts, or null when the text is too short to split. */
  function splitPosuk(text, wantedParts) {
    var w = words(text), n = w.length;
    if (n < 4) return null;
    var k = Math.max(2, Math.min(MAX_PARTS, wantedParts || partsWanted(n)));
    var minWords = Math.min(MIN_WORDS, Math.floor(n / k));
    if (minWords < 1) { k = 2; minWords = Math.min(MIN_WORDS, Math.floor(n / 2)); }
    var cuts = []; // cut c means "a section ends after word c" (c = 1 .. n-1)
    for (var c = minWords; c <= n - minWords; c++) cuts.push(c);
    var strength = {};
    cuts.forEach(function (c) { strength[c] = strengthAfter(w[c - 1]); });
    var ideal = n / k, best = null, bestScore = -Infinity;
    (function pick(start, chosen) {
      if (chosen.length === k - 1) {
        var edges = [0].concat(chosen, [n]), score = 0, ok = true;
        for (var i = 0; i < edges.length - 1; i++) {
          var len = edges[i + 1] - edges[i];
          if (len < minWords) { ok = false; break; }
          score -= (len - ideal) * (len - ideal);
        }
        if (!ok) return;
        chosen.forEach(function (c) { score += strength[c] * 10; });
        if (score > bestScore) { bestScore = score; best = chosen.slice(); }
        return;
      }
      for (var j = start; j < cuts.length; j++) { chosen.push(cuts[j]); pick(j + 1, chosen); chosen.pop(); }
    })(0, []);
    if (!best) return null;
    var out = [];
    // Balance: a part longer than MAX_PART_WORDS gets split again at its strongest trop mark (while under MAX_PARTS),
    // as long as each piece keeps at least MIN_WORDS words. Ties go to the cut nearest the middle of the part.
    var cutsAll = best.slice();
    while (cutsAll.length + 1 < MAX_PARTS) {
      var e = [0].concat(cutsAll, [n]), pick2 = null;
      for (var q = 0; q < e.length - 1; q++) {
        var a = e[q], b = e[q + 1];
        if (b - a <= MAX_PART_WORDS) continue;
        for (var c2 = a + MIN_WORDS; c2 <= b - MIN_WORDS; c2++) {
          var st = strengthAfter(w[c2 - 1]);
          if (st <= 0) continue;
          var off = Math.abs(c2 - (a + b) / 2);
          if (!pick2 || st > pick2.st || (st === pick2.st && off < pick2.off) || (st === pick2.st && off === pick2.off && b - a > pick2.len)) pick2 = { c: c2, st: st, off: off, len: b - a };
        }
      }
      if (!pick2) break;
      cutsAll.push(pick2.c); cutsAll.sort(function (x, y) { return x - y; });
    }
    var edges3 = [0].concat(cutsAll, [n]);
    for (var p = 0; p < edges3.length - 1; p++) out.push(w.slice(edges3[p], edges3[p + 1]).join(' '));
    return out;
  }

  var api = { splitPosuk: splitPosuk, canSplit: canSplit, MAX_PARTS: MAX_PARTS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.B3PosukSplit = api;
})(typeof window === 'object' ? window : globalThis);
