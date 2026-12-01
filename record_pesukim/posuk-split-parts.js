/* Posuk Practice "Split into parts": divides a long posuk (or a few pesukim) into 2-4 short sections at the natural
   breaks of the posuk, the trop (cantillation marks): esnachta first, then zakef, segol, shalshelet, revia and the rest.
   Runs in the browser (window.B3PosukSplit) and in Node (tests). It only chooses where to cut. The words are never changed:
   joining the parts with a space gives back the same words. */
(function (root) {
  'use strict';
  var MAX_PARTS = 4, MIN_WORDS = 3, TARGET_WORDS = 8;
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
    var edges2 = [0].concat(best, [n]), out = [];
    for (var p = 0; p < edges2.length - 1; p++) out.push(w.slice(edges2[p], edges2[p + 1]).join(' '));
    return out;
  }

  var api = { splitPosuk: splitPosuk, canSplit: canSplit, MAX_PARTS: MAX_PARTS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.B3PosukSplit = api;
})(typeof window === 'object' ? window : globalThis);
