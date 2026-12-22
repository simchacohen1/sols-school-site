/* Posuk Practice "Smaller parts": the second, smaller level. The breaks are NOT worked out here: they come from a stored
   list per posuk (by meaning, like a linear translation sheet). The list is smaller-parts-list.json, and a teacher's own
   edit in the database (posukPractice/settings/smallerParts/<sefer>/<perek>/<posuk>) wins over it.
   One entry is { words: how many words the posuk has, breaks: [2, 4] } = "a part ends after word 2 and after word 4".
   The words are never changed: the parts joined with a space are the same text. A posuk with no entry, an entry with no
   breaks, or an entry made for a different number of words gives null, and "Smaller parts" is not shown.
   Runs in the browser (window.B3SmallerParts) and in Node (tests). */
(function (root) {
  'use strict';
  var MAX_PARTS = 40;   // the same limit as the server (posuk-review-core MAX_SPLIT_PARTS)

  function tokens(text) { return String(text || '').trim().split(/\s+/).filter(Boolean); }
  // A line (paseq) standing alone and the {ס} / {פ} section marks are not words: they stay with the word before them.
  function isWord(t) { return /[א-ת]/.test(t) && !/^\{[א-ת]\}$/.test(t); }
  // The posuk as words, each with any mark that follows it: ['שמענו ׀', 'אדני', ...]
  function wordsOf(text) {
    var out = [];
    tokens(text).forEach(function (t) {
      if (isWord(t) || !out.length) out.push(t); else out[out.length - 1] += ' ' + t;
    });
    return out;
  }
  function cleanBreaks(breaks, total) {
    var list = Array.isArray(breaks) ? breaks : Object.values(breaks || {});
    for (var i = 0; i < list.length; i++) {
      if (!Number.isInteger(list[i]) || list[i] < 1 || list[i] >= total || (i && list[i] <= list[i - 1])) return null;
    }
    return list;
  }
  function cut(words, breaks) {
    var edges = [0].concat(breaks, [words.length]), out = [];
    for (var i = 0; i < edges.length - 1; i++) out.push(words.slice(edges[i], edges[i + 1]).join(' '));
    return out;
  }
  function partsFor(text, entry) {
    if (!entry) return null;
    var w = wordsOf(text);
    if (Number(entry.words) !== w.length) return null;
    var b = cleanBreaks(entry.breaks, w.length);
    return b && b.length ? cut(w, b) : null;
  }
  // The teacher's edit when there is one (also when he took every break away), otherwise the list that came with the site.
  function pick(list, edits, sefer, perek, posuk) {
    var mine = edits && edits[posuk];
    if (mine && typeof mine === 'object') return mine;
    var p = list && list[sefer] && list[sefer][perek];
    return (p && p[posuk]) || null;
  }
  // One posuk or a few in a row: [{ posukNum, text }]. Every one of them needs a list.
  function partsForSelection(items, list, edits, sefer, perek) {
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var p = partsFor(items[i].text, pick(list, edits, sefer, perek, items[i].posukNum));
      if (!p) return null;
      out = out.concat(p);
    }
    return out.length >= 2 && out.length <= MAX_PARTS ? out : null;
  }

  var api = { MAX_PARTS: MAX_PARTS, wordsOf: wordsOf, cut: cut, partsFor: partsFor, pick: pick, partsForSelection: partsForSelection };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.B3SmallerParts = api;
})(typeof window === 'object' ? window : globalThis);
