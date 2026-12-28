/* Shorashim: the review cards that Continue Learning starts with (owner 2026-12-26, phase 2). Pure: no DOM, no Firebase, no clock of its own.
   Review first, then new words. A day has up to 50 cards (all of them when he knows fewer than 50 words): words he mastered, or says he knows (Words I know).
   A card: the Hebrew and its picture; he taps it, sees the English, and says "Got it" or "Practice again". That is only his own report: it is never saved as an
   answer, gives no points and never changes a word. After every 10 cards a short check asks real questions (6 pairs to match, or multiple choice), scored like any
   review answer, but it can never master a word (engine checkAnswer): its pictures are always there.
   s (kept on this computer, one for each list and day) = { day, total, queue: [ids still to come], done: [ids], seen: [ids since the last check], again: [ids he
   found hard today], tries: { id: times it came back }, checks } */
(function (root, factory) {
  const api = factory(typeof require === 'function' && typeof module === 'object' ? require('./engine.js') : root.ShorashimEngine);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimCards = api;
})(typeof window !== 'undefined' ? window : globalThis, function (E) {
  'use strict';
  const CARDS = Object.freeze({ perDay: 50, checkEvery: 10, pairs: 6, choices: 4, backAfter: 5, maxBack: 2 });   // maxBack: a card comes back at most twice in a day, so a review always ends
  const knows = w => E.statusOf(w) === 'mastered' || E.isKnown(w);

  /* The day's cards. again = what he found hard last time (this computer). Order: missed or hard words, then the ones that are due, then the ones not seen longest.
     A word he already answered right today is not asked again today. */
  function start(o) {
    const have = new Set(o.bank.entries.map(e => e.id)), hard = new Set(o.again || []), W = {}, r = o.rand || Math.random;
    Object.keys(o.words || {}).forEach(id => { const w = have.has(id) && E.normalizeWord(o.words[id]); if (w && knows(w)) W[id] = w; });
    const all = Object.keys(W), rank = id => (hard.has(id) || E.missedOnce(W[id]) ? 0 : (W[id].due || '') <= o.day ? 1 : 2);
    const list = E.shuffle(all.filter(id => !W[id].rightDays.includes(o.day)), r).sort((a, b) => rank(a) - rank(b) || (String(W[a].last || '') < String(W[b].last || '') ? -1 : String(W[a].last || '') > String(W[b].last || '') ? 1 : 0));
    const queue = list.slice(0, CARDS.perDay);
    return { day: o.day, total: queue.length, queue, done: [], seen: [], again: [], tries: {}, checks: 0 };
  }
  /* What was kept, if it is today's and its words are still his; else null (a new day starts again, with yesterday's hard words first). */
  function resume(kept, o) {
    if (!kept || kept.day !== o.day || !Array.isArray(kept.queue)) return null;
    const ok = id => knows(E.normalizeWord((o.words || {})[id])) && o.bank.entries.some(e => e.id === id), list = v => (Array.isArray(v) ? v.filter(ok) : []);
    const s = { day: kept.day, queue: list(kept.queue), done: list(kept.done), seen: list(kept.seen), again: list(kept.again), tries: Object.assign({}, kept.tries), checks: Number(kept.checks) || 0 };
    s.total = s.queue.length + s.done.length; return s;
  }
  const copy = s => JSON.parse(JSON.stringify(s));
  const back = (s, id) => {   // comes back after a few other cards; false when it already came back enough today
    if (!s.again.includes(id)) s.again.push(id);
    if ((s.tries[id] || 0) >= CARDS.maxBack) return false;
    s.tries[id] = (s.tries[id] || 0) + 1; s.done = s.done.filter(x => x !== id); s.queue = s.queue.filter(x => x !== id);
    s.queue.splice(Math.min(CARDS.backAfter, s.queue.length), 0, id); return true;
  };
  /* his own report on the card in front */
  function answer(s0, got) {
    const s = copy(s0), id = s.queue.shift(); if (!id) return s;
    if (!s.seen.includes(id)) s.seen.push(id);
    if (got || !back(s, id)) { if (!s.done.includes(id)) s.done.push(id); }
    return s;
  }
  /* 'card', 'check' or 'end' */
  function step(s) { return s.seen.length >= CARDS.checkEvery || (!s.queue.length && s.seen.length) ? 'check' : s.queue.length ? 'card' : 'end'; }
  /* The words of the next check, the hard ones first: 6 pairs, then 4 multiple choice questions, in turn. pairable(ids, n) gives n words whose meanings are all different, or null. */
  function check(s, pairable) {
    const ids = s.seen.filter(id => s.again.includes(id)).concat(s.seen.filter(id => !s.again.includes(id)));
    const pairs = s.checks % 2 === 0 ? pairable(ids, CARDS.pairs) : null;
    return pairs ? { kind: 'pairs', ids: pairs } : { kind: 'choice', ids: ids.slice(0, CARDS.choices) };
  }
  /* after a check: the missed words come back as cards */
  function checked(s0, missed) { const s = copy(s0); s.checks++; s.seen = []; (missed || []).forEach(id => back(s, id)); return s; }

  return { CARDS, knows, start, resume, answer, step, check, checked };
});
