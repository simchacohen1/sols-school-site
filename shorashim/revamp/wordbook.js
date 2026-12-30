/* Shorashim: the Dictionary and the print cards (pure, no DOM, no Firebase). Looking a word up or printing it never changes anything a boy saved.
   book() puts every word of our lists on one card: the same word on My Path, in the Booklet and in a perek is shown once, with all the places it is in. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimWordbook = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const PER_PAGE = 8, COLS = 2, PART_SHEETS = 10;   // a big pile can be printed in parts of 10 sheets (80 cards)
  const plain = s => String(s == null ? '' : s).normalize('NFC').replace(/[\u0591-\u05C7]/g, '').replace(/[^\u05D0-\u05EA]/g, '');   // letters only: no nekudos, no dots
  const FINAL = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' }, letters = s => plain(s).replace(/[ךםןףץ]/g, c => FINAL[c]);
  const english = s => String(s == null ? '' : s).toLowerCase().trim();

  /* o = { vocab: entries, lists: [{ key, name, entries }], perakim: perakim.json, own: entries of the class's own list }
     Gives [{ id, ids, he, en, sources: ['vocab1', ...], perakim: [1, 2, ...] }] in the order of the lists. */
  function book(o) {
    const out = [], at = new Map(), text = new Map(), P = o.perakim || { words: {}, perakim: {} };
    const twins = new Map(); Object.keys(P.words).forEach(id => { const all = [id].concat(P.words[id].same || []); all.forEach(x => twins.set(x, all)); });
    const add = (e, source, perek) => {
      const key = e.he + '|' + english(e.en), all = twins.get(e.id) || [e.id];
      let c = at.get(e.id) || all.map(x => at.get(x)).find(Boolean) || text.get(key);
      if (!c) { c = { id: e.id, ids: [], he: String(e.he), en: String(e.en), sources: [], perakim: [] }; out.push(c); text.set(key, c); }
      if (!c.ids.includes(e.id)) c.ids.push(e.id);
      at.set(e.id, c);
      if (source && !c.sources.includes(source)) c.sources.push(source);
      if (perek && !c.perakim.includes(perek)) c.perakim.push(perek);
    };
    (o.vocab || []).forEach(e => add(e, 'vocab1'));
    (o.lists || []).forEach(l => (l.entries || []).forEach(e => add(e, l.key)));
    (o.own || []).forEach(e => add(e, 'own'));
    Object.keys(P.perakim).forEach(n => P.perakim[n].forEach(id => { const w = P.words[id]; if (w) add({ id, he: w.he, en: w.en }, '', Number(n)); }));
    return out;
  }
  /* The words that fit what he typed (Hebrew with or without nekudos, or English) and the place he chose: '' = everywhere, a list key, or 'p23' = perek 23.
     A perek's words come in the order of the perek. */
  function find(words, o) {
    const q = String((o && o.q) || '').trim(), he = letters(q), en = english(q), where = String((o && o.where) || ''), perek = /^p(\d+)$/.exec(where);
    let list = words.filter(c => (perek ? c.perakim.includes(Number(perek[1])) : !where || c.sources.includes(where)));
    if (perek && o.order) { const pos = new Map(o.order.map((id, i) => [id, i])), i = c => Math.min(...c.ids.map(x => (pos.has(x) ? pos.get(x) : 1e9))); list = list.slice().sort((a, b) => i(a) - i(b)); }
    if (!q) return list;
    if (he) return list.filter(c => letters(c.he).includes(he));
    const score = c => { const t = english(c.en); return t === en ? 0 : t.split(/[^a-z']+/).some(w => w === en) ? 1 : t.startsWith(en) ? 2 : t.includes(en) ? 3 : 9; };
    return list.map((c, i) => ({ c, i, s: score(c) })).filter(x => x.s < 9).sort((a, b) => a.s - b.s || a.i - b.i).map(x => x.c);
  }
  /* The sheets to print: front, back, front, back... The back is turned left to right in every row, so that with "flip on long edge" each English
     lands behind its own Hebrew. An empty place is null, and keeps its place on both sides. Every card he chose is there: there is no limit (owner 2026-12-28). */
  function sheets(cards) {
    const out = [], list = cards || [];
    for (let i = 0; i < list.length; i += PER_PAGE) {
      const front = list.slice(i, i + PER_PAGE); while (front.length < PER_PAGE) front.push(null);
      const back = []; for (let r = 0; r < PER_PAGE; r += COLS) back.push(...front.slice(r, r + COLS).reverse());
      out.push({ side: 'front', cards: front }, { side: 'back', cards: back });
    }
    return out;
  }
  /* Cards from .. to of a list, both of them included (1 = the first). null when the numbers do not fit the list: nothing is quietly cut or guessed. */
  function range(list, from, to) {
    const a = Number(from), b = Number(to);
    return Number.isInteger(a) && Number.isInteger(b) && a >= 1 && b >= a && b <= list.length ? list.slice(a - 1, b) : null;
  }
  /* The parts of a big pile: [{ n, from, to, sheets: [first, last] }], from / to counting cards. One sheet is never split. */
  function parts(count) {
    const out = [], size = PER_PAGE * PART_SHEETS;
    for (let i = 0; i < count; i += size) { const to = Math.min(count, i + size); out.push({ n: out.length + 1, from: i + 1, to, sheets: [i / PER_PAGE + 1, Math.ceil(to / PER_PAGE)] }); }
    return out;
  }
  return { PER_PAGE, COLS, PART_SHEETS, range, parts, plain, letters, book, find, sheets };
});
