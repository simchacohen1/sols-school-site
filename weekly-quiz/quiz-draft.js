/* Weekly Quiz — plain "built from your text" drafts.
 * Used when the question-writing service cannot supply a question type (for example the
 * service is not updated yet, or is unreachable). Everything here is built directly from
 * the text the teacher pasted or fetched, with no guessing about meaning, and every
 * draft is reviewed by the teacher before it is saved. Needs WQTypes. */
(function (root) {
  'use strict';
  var WQT = root.WQTypes;
  var HEB = /[א-ת]/;
  var STOP = {};
  ('את אל על כי לא כל גם עם אשר אם מן הוא היא הם הן אני אתה את לו לה להם בו בה ממנו אלה זה זאת כן פן אך רק the a an of to and in on at for with was were is are he she they it his her their that this from by as be had have not but or'
  ).split(' ').forEach(function (w) { STOP[w] = 1; });

  function plain(w) { return WQT.norm(w); }
  function lineList(src) {
    var lines = String(src || '').split(/\r?\n/).map(function (s) { return s.replace(/^\s*(?:\[?\d+[.:)\]]\s*|\d+\s+)/, '').trim(); }).filter(Boolean);
    if (lines.length < 4) { // one paragraph: use its sentences instead
      var sentences = String(src || '').replace(/\s+/g, ' ').split(/(?<=[.!?׃])\s+/).map(function (s) { return s.trim(); }).filter(Boolean);
      if (sentences.length > lines.length) lines = sentences;
    }
    return lines.filter(function (s) { return s.split(/\s+/).length >= 3; });
  }
  function words(line) { return String(line).split(/\s+/).filter(Boolean); }
  function core(w) { return String(w).replace(/[.,;:!?"'“”‘’()׃]+$/g, '').replace(/^[("'“‘]+/, ''); }
  function contentWords(line) { return words(line).filter(function (w) { var p = plain(core(w)); return p.length >= 3 && !STOP[p] && !/^\d+$/.test(p); }); }
  function shorten(line, n) { var w = words(line); return w.length > n ? w.slice(0, n).join(' ') + ' …' : line; }

  function gaps(n, lines, skill) {
    var out = [], pool = [];
    lines.forEach(function (l) { contentWords(l).forEach(function (w) { pool.push(core(w)); }); });
    for (var i = 0; i < lines.length && out.length < n; i++) {
      var line = lines[i], cands = contentWords(line); if (!cands.length) continue;
      var pick = cands.reduce(function (a, b) { return plain(core(b)).length > plain(core(a)).length ? b : a; });
      var tokens = words(line), at = tokens.indexOf(pick); if (at < 0) continue;
      var target = core(pick), marked = tokens.slice(); marked[at] = '[[' + target + ']]' + pick.slice(target.length);
      var hebrew = HEB.test(line), others = pool.filter(function (w, k) { return plain(w) !== plain(target) && pool.indexOf(w) === k; });
      var row = WQT.blankRow('gap', skill); row.q = 'Fill in the missing word.'; row.markup = marked.join(' ');
      if (hebrew || i % 2) { row.gapMode = 'dropdown'; row.options = others.slice((i * 2) % Math.max(1, others.length)).concat(others).slice(0, 2); }
      var c = WQT.cleanQuestion(row, skill); if (c.question) out.push(c.question);
    }
    return out;
  }
  function sorters(n, lines, skill) {
    var out = [], size = lines.length >= 8 ? 4 : 3;
    for (var s = 0; s + size <= lines.length && out.length < n; s += size) {
      var items = lines.slice(s, s + size).map(function (l) { return shorten(l, 10); });
      if (new Set(items.map(plain)).size !== items.length) continue;
      var row = WQT.blankRow('sorter', skill); row.q = 'Put these in the order they appear.'; row.items = items;
      var c = WQT.cleanQuestion(row, skill); if (c.question) out.push(c.question);
    }
    return out;
  }
  function highlights(n, lines, skill) {
    var out = [];
    for (var i = 0; i < lines.length && out.length < n; i++) {
      var toks = WQT.tokenize(lines[i]); if (toks.length < 5 || toks.length > 16) continue;
      var row = WQT.blankRow('highlight', skill); row.text = lines[i];
      if (HEB.test(lines[i])) {
        var byLetter = {}; toks.forEach(function (t, k) { var p = plain(t).charAt(0); if (HEB.test(p)) (byLetter[p] = byLetter[p] || []).push(k); });
        var letters = Object.keys(byLetter).filter(function (l) { return byLetter[l].length >= 1 && byLetter[l].length <= 3; });
        if (!letters.length) continue;
        var L = letters.sort(function (a, b) { return byLetter[b].length - byLetter[a].length; })[(i % letters.length)];
        row.correctWords = byLetter[L];
        row.q = byLetter[L].length === 1 ? 'Tap the word that begins with the letter ' + L + '.' : 'Tap every word that begins with the letter ' + L + '.';
      } else {
        var lens = toks.map(function (t) { return plain(t).length; }), max = Math.max.apply(null, lens);
        if (lens.filter(function (x) { return x === max; }).length !== 1) continue;
        row.correctWords = [lens.indexOf(max)]; row.q = 'Tap the longest word.';
      }
      var c = WQT.cleanQuestion(row, skill); if (c.question) out.push(c.question);
    }
    return out;
  }
  // "True or false" built from already-written multiple choice drafts: one true, one false.
  function trueFalses(n, mc, skill) {
    var out = [];
    for (var i = 0; i < mc.length && out.length < n; i++) {
      var q = mc[i], choices = WQT.arr(q.choices), right = choices[q.correctIndex];
      var wrong = choices.filter(function (_, k) { return k !== Number(q.correctIndex); })[0];
      var makeTrue = out.length % 2 === 0, ans = makeTrue ? right : wrong; if (!ans) continue;
      var m = String(q.q).match(/^what does (.+?) mean\??$/i);
      var statement = m ? m[1] + ' means “' + ans + '”.' : 'True or false: ' + String(q.q).replace(/\s+$/, '') + ' ' + ans + (/[.!?]$/.test(ans) ? '' : '.');
      var row = WQT.blankRow('truefalse', q.skillType || skill); row.q = statement; row.correctIndex = makeTrue ? 0 : 1;
      var c = WQT.cleanQuestion(row, q.skillType || skill); if (c.question) out.push(c.question);
    }
    return out;
  }

  root.WQDraft = {
    // Returns up to n stored questions of `type` built from the text, or [] when it cannot be done.
    build: function (type, n, rawSource, ctx) {
      ctx = ctx || {}; var skill = ctx.skillType && ctx.skillType !== 'mixed' ? ctx.skillType : 'general', lines = lineList(rawSource);
      if (type === 'gap') return gaps(n, lines, skill);
      if (type === 'sorter') return sorters(n, lines, skill);
      if (type === 'highlight') return highlights(n, lines, skill);
      if (type === 'truefalse') return trueFalses(n, ctx.mcQuestions || [], skill);
      return [];
    },
    lineList: lineList
  };
})(typeof window !== 'undefined' ? window : globalThis);
