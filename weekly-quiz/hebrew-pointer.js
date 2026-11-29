/* Weekly Quiz — nekudos for read-aloud only.
 *
 * Hebrew a teacher typed WITHOUT nekudos reads badly, so when a quiz is saved each unpointed Hebrew word gets
 * a pointed spelling, stored on the question as `speech: [{o: 'word as typed', p: 'pointed word'}]`.
 * Students still see exactly what the teacher wrote; the pointed text is only used to read aloud.
 *
 *   1. Chumash words come from torah-pointed.json (Sefaria, "Miqra according to the Masorah"), matched in context
 *      when a run of words appears in a pasuk, otherwise by the word's usual pointing.
 *   2. Anything left over is sent to the AI helper (options.ask) — the answer is accepted only if its letters are
 *      exactly the teacher's.
 * Saving never waits on or fails because of this: any problem just means that word is read from its letters.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WQPointer = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LETTER = /[א-ת]/;
  var VOWELS = /[ְ-ׇֻ]/;
  function strip(s) { return String(s).normalize('NFD').replace(/[֑-ׇ]/g, '').normalize('NFC'); }
  function arr(v) { return Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.keys(v).sort(function (a, b) { return a - b; }).map(function (k) { return v[k]; }) : []); }
  function isPointed(w) { return VOWELS.test(String(w).normalize('NFD')); }

  // Hebrew words in a string: split on spaces and maqaf, drop punctuation. Returns runs of consecutive Hebrew words.
  function runsOf(text) {
    var runs = [], cur = [];
    String(text == null ? '' : text).split(/[\s־]+/).forEach(function (tok) {
      var w = tok.replace(/[^֑-ׇא-ת]/g, '');
      if (w && LETTER.test(w)) cur.push(w);
      else if (cur.length) { runs.push(cur); cur = []; }
      // a token that mixes Hebrew with other text still counts as Hebrew; one with no Hebrew ends the run
    });
    if (cur.length) runs.push(cur);
    return runs;
  }
  // The strings of a question that students hear.
  function spokenStrings(q) {
    var out = [q && q.q, q && q.hint, q && q.explanation];
    arr(q && q.choices).forEach(function (c) { out.push(c); });
    if (q && q.text) out.push(q.text);
    arr(q && q.items).forEach(function (it) { out.push(it && typeof it === 'object' ? it.t : it); });
    arr(q && q.categories).forEach(function (c) { out.push(c); });
    arr(q && q.options).forEach(function (c) { out.push(c); });
    return out.filter(function (x) { return typeof x === 'string' && x; });
  }
  // Unpointed Hebrew words used in a question, as {runs: [[word,…],…], words: Set-like object stripped->word}.
  function neededRuns(q) {
    var runs = [];
    spokenStrings(q).forEach(function (s) { runsOf(s).forEach(function (r) { if (r.some(function (w) { return !isPointed(w); })) runs.push(r); }); });
    return runs;
  }

  /* ---------- Torah lookup ---------- */
  function buildIndex(data) {
    var stream = [], pointed = [], major = {}, first = {};
    var books = (data && data.books) || {};
    Object.keys(books).forEach(function (book) {
      books[book].forEach(function (chapter) {
        chapter.forEach(function (verse) {
          String(verse).split(/[\s־]+/).forEach(function (tok) {
            var p = tok.replace(/[^֑-ׇא-ת]/g, ''); if (!p || !LETTER.test(p)) return;
            var k = strip(p), at = stream.length;
            stream.push(k); pointed.push(p);
            (major[k] = major[k] || {})[p] = (major[k][p] || 0) + 1;
          });
          stream.push('|'); pointed.push('|'); // verse boundary: matches never run across it
        });
      });
    });
    for (var i = 0; i < stream.length - 1; i++) {
      if (stream[i] === '|' || stream[i + 1] === '|') continue;
      var key = stream[i] + ' ' + stream[i + 1]; (first[key] = first[key] || []).push(i);
    }
    var best = {};
    Object.keys(major).forEach(function (k) { var m = major[k], b = null; Object.keys(m).forEach(function (p) { if (b === null || m[p] > m[b]) b = p; }); best[k] = b; });
    return { stream: stream, pointed: pointed, first: first, best: best };
  }
  // Point one run of words from the index. Returns array (same length) of pointed words or null for unknown words.
  function pointRunFromTorah(index, run) {
    var keys = run.map(strip), out = new Array(run.length).fill(null), i = 0;
    while (i < run.length) {
      var bestLen = 0, bestPos = -1;
      if (i + 1 < run.length) {
        (index.first[keys[i] + ' ' + keys[i + 1]] || []).forEach(function (pos) {
          var m = 0; while (i + m < run.length && index.stream[pos + m] === keys[i + m]) m++;
          if (m > bestLen) { bestLen = m; bestPos = pos; }
        });
      }
      if (bestLen >= 2) { for (var k = 0; k < bestLen; k++) out[i + k] = index.pointed[bestPos + k]; i += bestLen; continue; }
      if (index.best[keys[i]]) out[i] = index.best[keys[i]];
      i++;
    }
    return out;
  }

  var torahPromise = null;
  function loadTorah(url) {
    if (!torahPromise) {
      torahPromise = (typeof fetch === 'function' ? fetch(url || 'torah-pointed.json', { cache: 'force-cache' }) : Promise.reject(new Error('no fetch')))
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(buildIndex).catch(function (e) { torahPromise = null; throw e; });
    }
    return torahPromise;
  }

  /* ---------- adding speech pairs to questions ---------- */
  // options: {torah: index|null, ask(texts) -> Promise<[{input, pointed}]>, onStatus(text)}
  // Mutates each question (adds/removes `speech`). Returns {pairs, fromTorah, fromAI, unresolved}.
  async function addSpeech(questions, options) {
    options = options || {};
    var report = { pairs: [], fromTorah: 0, fromAI: 0, unresolved: 0 }, aiCache = options.cache || {};
    var index = options.torah || null;
    if (!index && options.loadTorah !== false) { try { index = await loadTorah(options.torahUrl); } catch (e) { index = null; } }
    var leftover = []; // runs needing the AI: {q, run}
    arr(questions).forEach(function (q) {
      var pairs = {}, runs = neededRuns(q);
      runs.forEach(function (run) {
        var got = index ? pointRunFromTorah(index, run) : run.map(function () { return null; });
        var missing = [];
        run.forEach(function (w, i) {
          if (isPointed(w)) return;
          if (got[i]) { pairs[w] = got[i]; report.fromTorah++; } else missing.push(w);
        });
        if (missing.length) leftover.push({ q: q, run: run, pairs: pairs });
      });
      q.__pairs = pairs;
    });
    // The AI helper, once for all the runs that still have unknown words.
    if (leftover.length && typeof options.ask === 'function') {
      var texts = [], seen = {};
      leftover.forEach(function (x) { var t = x.run.join(' '); if (!seen[t] && !aiCache[t]) { seen[t] = 1; texts.push(t); } });
      if (texts.length) {
        if (options.onStatus) options.onStatus('Adding pronunciation to ' + texts.length + ' Hebrew phrase' + (texts.length === 1 ? '' : 's') + '…');
        try {
          arr(await options.ask(texts)).forEach(function (it) {
            if (!it || !it.input || !it.pointed) return;
            var inW = String(it.input).split(/\s+/), outW = String(it.pointed).split(/\s+/);
            if (inW.length !== outW.length) return;
            var ok = inW.every(function (w, i) { return strip(w) === strip(outW[i]); });
            if (ok) aiCache[it.input] = inW.map(function (w, i) { return [w, outW[i]]; });
          });
        } catch (e) { /* leave the words as they are */ }
      }
      leftover.forEach(function (x) {
        var hit = aiCache[x.run.join(' ')];
        if (hit) hit.forEach(function (pr) { if (!isPointed(pr[0]) && !x.pairs[pr[0]]) { x.pairs[pr[0]] = pr[1]; report.fromAI++; } });
      });
    }
    arr(questions).forEach(function (q) {
      var pairs = q.__pairs || {}; delete q.__pairs;
      var list = Object.keys(pairs).map(function (o) { return { o: o, p: pairs[o] }; });
      if (list.length) { q.speech = list; list.forEach(function (x) { report.pairs.push(x); }); } else delete q.speech;
      neededRuns(q).forEach(function (run) { run.forEach(function (w) { if (!isPointed(w) && !pairs[w]) report.unresolved++; }); });
    });
    return report;
  }

  return { addSpeech: addSpeech, loadTorah: loadTorah, buildIndex: buildIndex, pointRunFromTorah: pointRunFromTorah, runsOf: runsOf, neededRuns: neededRuns, strip: strip, isPointed: isPointed };
});
