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
  /* 24 -> כ״ד (15 and 16: ט״ו, ט״ז) */
  function heNum(n) {
    let s = '', r = Number(n); [[400, 'ת'], [300, 'ש'], [200, 'ר'], [100, 'ק']].forEach(([v, c]) => { while (r >= v) { s += c; r -= v; } });
    if (r === 15 || r === 16) s += r === 15 ? 'טו' : 'טז'; else s += ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'][Math.floor(r / 10)] + ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'][r % 10];
    return s.length === 1 ? s + '׳' : s.slice(0, -1) + '״' + s.slice(-1);
  }
  /* The numbers he chose, said shortly: [1,2,3,7] -> א׳–ג׳, ז׳ */
  function heList(nums) {
    const out = [], a = nums.slice().sort((x, y) => x - y);
    for (let i = 0; i < a.length;) { let j = i; while (a[j + 1] === a[j] + 1) j++; out.push(j > i ? heNum(a[i]) + '–' + heNum(a[j]) : heNum(a[i])); i = j + 1; }
    return out.join(', ');
  }
  /* The cards of one perek for printing (issue 1608). list = the perek's cards in its own order; o.pesukim = a Set of chosen pesukim, or null = all; o.skip = a Set of perakim whose words he
     does not want again; o.index = that perek in pesukim.json (every pasuk each card is in), or null when that perek was not checked word by word yet.
     cards: to print. left: [{ c, from }] cards left out because they are in a skipped perek. notes: id -> what the teacher should know; a card with a note is never dropped.
     roots: id -> its root. missing: real words in these pesukim that we have no card for: only shown, never printed. So the count is of our existing cards, not of every new shoresh.
     With chosen pesukim the order is the first place inside them. A card is the same word everywhere through its ids, so another spelling of a known word is not new. */
  function perekCards(list, o) {
    const x = o.index, skip = o.skip || new Set(), cardOf = id => (o.words || []).find(w => w.ids.includes(id)), notes = {}, roots = {}, rows = [];
    if (o.pesukim && !x) throw new Error('This perek has no pesukim yet.');
    list.forEach((c, i) => {
      let at = null, same = [];
      if (x) {
        const id = c.ids.find(k => x.at[k]), all = (id && x.at[id]) || []; if (!all.length) throw new Error('No pasuk for ' + c.id);
        const mine = o.pesukim ? all.filter(p => o.pesukim.has(Math.floor(p / 100))) : all; if (!mine.length) return; at = mine[0];
        if (x.roots[id]) roots[c.id] = x.roots[id].split('').join('־');
        const why = x.notes[id] || {}, rel = x.related[id], other = rel && cardOf(rel[0]);
        const say = (mine.every(p => why[p]) ? [why[at]] : []).concat(other && other.perakim.some(p => skip.has(p)) ? [rel[1]] : []); if (say.length) notes[c.id] = say.join(' ');
      }
      const from = c.perakim.filter(p => skip.has(p));
      if (x && !from.length && !o.cardsOnly) same = (x.family[c.ids.find(k => x.at[k])] || []).map(cardOf).filter(w => w && w.perakim.some(p => skip.has(p)));   // another word, but its root was in a perek the boys had
      rows.push({ c, i, at, from: same.length ? [...new Set(same.flatMap(w => w.perakim.filter(p => skip.has(p))))].sort((a, b) => a - b) : from, same });
    });
    if (o.pesukim) rows.sort((a, b) => a.at - b.at || a.i - b.i);
    return { all: rows.map(r => r.c), cards: rows.filter(r => !r.from.length).map(r => r.c), left: rows.filter(r => r.from.length).map(r => ({ c: r.c, from: r.from, same: r.same })), notes, roots,
      missing: x ? x.missing.map(([root, at]) => ({ root, at: at.filter(p => !o.pesukim || o.pesukim.has(p[0])) })).filter(m => m.at.length) : [] };
  }
  return { heNum, heList, perekCards, PER_PAGE, COLS, PART_SHEETS, range, parts, plain, letters, book, find, sheets };
});
