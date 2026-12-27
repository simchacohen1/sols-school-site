/* Story 2 vocabulary colors, the same as Story 1's reader (../reader.js): learned (green), practicing (orange), new in this
   step (blue). Every Story 1 word that appears in the text is looked at, not only the step's short review list (`known`).
   It reads the boy's saved progress and only adds colored spans around existing letters: the text, the timed .w word spans,
   the audio and the progress are never changed. Pure functions plus paint(); tests: tests/yiddish-story2-vocab.test.cjs. */
(function (root) {
  'use strict';
  const LIGATURES = {'\u05F0': 'וו', '\u05F1': 'וי', '\u05F2': 'יי'};
  const isMark = c => /[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/.test(c);
  const isLetter = c => c >= '\u05D0' && c <= '\u05EA';
  const JOINERS = "'’\"׳״\u05BE";   // inside a word (ס'איז, תשמ"ח): the pieces are not words of their own

  // The whole words of a text: {plain: letters without nekudos, start, end} (places in the original text, nekudos included).
  function tokens(text) {
    const chars = [], out = [];
    text = String(text);
    for (let i = 0; i < text.length; i++) {
      const c = text[i], base = c >= '\uFB1D' && c <= '\uFB4F' ? c.normalize('NFKD') : c;
      for (const b of base) for (const x of LIGATURES[b] || b) chars.push({c: x, i});
    }
    let cur = null;
    chars.forEach(({c, i}, k) => {
      if (isLetter(c)) { if (!cur) out.push(cur = {plain: '', start: i, end: i}); cur.plain += c; cur.end = i + 1; return; }
      if (!cur) return;
      if (isMark(c)) { cur.end = i + 1; return; }
      if (JOINERS.includes(c) && chars[k + 1] && isLetter(chars[k + 1].c)) { cur.plain += c; cur.end = i + 1; return; }
      cur = null;
    });
    return out;
  }

  // What each word is for this boy at this step (from 0): {id: 'learned' | 'practicing' | 'new'}. Words of later steps are left out.
  // The rule is Story 1's: 2 credits = learned. A Story 1 word also practiced in Story 2 counts with whichever record is higher.
  function kinds({step, words1 = [], words2 = [], progress1 = {}, progress2 = {}}) {
    const out = {}, credits = p => Number(p && p.credits) || 0;
    for (const w of words1) out[w.id] = Math.max(credits((progress1 || {})[w.id]), credits((progress2 || {})[w.id])) >= 2 ? 'learned' : 'practicing';
    for (const w of words2) {
      if (w.step > step) continue;
      const p = (progress2 || {})[w.id];
      out[w.id] = credits(p) >= 2 ? 'learned' : p || w.step < step ? 'practicing' : 'new';
    }
    return out;
  }

  // Where to color a text: [{start, end, kind, word}]. Whole words only; a phrase needs all its words in a row. Longest first.
  function ranges(text, words, kind) {
    const list = words.filter(w => kind[w.id] && w.yi).map(w => ({w, parts: tokens(w.yi).map(t => t.plain)}))
      .filter(x => x.parts.length).sort((a, b) => b.parts.length - a.parts.length);
    const toks = tokens(text), out = [];
    for (let i = 0; i < toks.length; i++) {
      const hit = list.find(({parts}) => parts.every((p, k) => toks[i + k] && toks[i + k].plain === p &&
        (k === 0 || /^\s+$/.test(text.slice(toks[i + k - 1].end, toks[i + k].start)))));
      if (!hit) continue;
      const last = toks[i + hit.parts.length - 1];
      out.push({start: toks[i].start, end: last.end, kind: kind[hit.w.id], word: hit.w});
      i += hit.parts.length - 1;
    }
    return out;
  }

  // Colors one paragraph. Painting again (another step) first takes the old colors off.
  function paint(el, words, kind) {
    el.querySelectorAll('.vw').forEach(s => { const p = s.parentNode; s.replaceWith(...s.childNodes); p.normalize(); });
    const list = ranges(el.textContent, words, kind);
    if (!list.length) return 0;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = [];
    for (let at = 0, n = walker.nextNode(); n; n = walker.nextNode()) { nodes.push({n, at}); at += n.data.length; }
    for (const {n, at} of nodes) {
      const text = n.data, end = at + text.length, mine = list.filter(r => r.start < end && r.end > at);
      if (!mine.length) continue;
      const frag = document.createDocumentFragment(); let done = 0;
      for (const r of mine) {
        const a = Math.max(r.start - at, 0), b = Math.min(r.end - at, text.length), piece = text.slice(a, b);
        if (!piece.trim()) continue;   // the space inside a phrase
        const s = document.createElement('span');
        s.className = 'vw ' + r.kind; s.textContent = piece; s.title = r.word.en || '';
        frag.append(text.slice(done, a), s); done = b;
      }
      frag.append(text.slice(done)); n.replaceWith(frag);
    }
    return list.length;
  }

  const api = {tokens, kinds, ranges, paint};
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.YiddishStory2Vocab = api;
})(typeof window !== 'undefined' ? window : globalThis);
