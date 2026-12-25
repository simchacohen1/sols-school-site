/* Timed Matching (owner 2026-12-24, after the Matching game in Rabbi Kosofsky's SOLS Shoroshim tool): an extra game, never part of the path.
   Tap a Hebrew word and its meaning. 6, 9 or 12 pairs against the clock, with his own best time for each size.
   It gives no right or wrong answers, no points and no mastery. Pure, so it can be tested; the screens are in app.js. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.ShorashimMatch = make(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SIZES = Object.freeze([6, 9, 12]), MAX = 35999;   // a best time is kept up to an hour (tenths of a second)
  const norm = s => String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
  const shuffle = (list, rand) => { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  /* Two words written the same (ids with one Hebrew) would be two cards nobody can tell apart: only the first is used. */
  const distinct = words => { const seen = new Set(); return words.filter(w => { const k = String(w.he || '').trim(); if (!k || !norm(w.en) || seen.has(k)) return false; seen.add(k); return true; }); };
  /* what each size needs: more = how many more words he has to learn before it opens (0 = open) */
  const sizes = count => SIZES.map(n => ({ n, more: Math.max(0, n - count) }));
  /* The words of one game: about two thirds from the ones he is learning, the rest from his review words; either side fills in for the other. */
  function pick(learning, review, n, rand) {
    const r = rand || Math.random, words = distinct(shuffle(learning, r).map(w => Object.assign({ mine: true }, w)).concat(shuffle(review, r)));
    const a = words.filter(w => w.mine), b = words.filter(w => !w.mine), take = Math.max(Math.min(a.length, Math.ceil(n * 2 / 3)), n - b.length);
    return a.slice(0, take).concat(b).slice(0, n);
  }
  const cards = (words, rand) => shuffle(words.flatMap(w => [{ key: 'h' + w.id, id: w.id, lang: 'he', text: w.he, en: norm(w.en) }, { key: 'e' + w.id, id: w.id, lang: 'en', text: w.en, en: norm(w.en) }]), rand || Math.random);
  /* one Hebrew card and one English card with that word's meaning; two words with the same meaning fit either card */
  const isMatch = (a, b) => !!a && !!b && a.lang !== b.lang && a.en === b.en;
  const clock = tenths => { const s = Math.floor(tenths / 10); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + '.' + tenths % 10; };
  const bestKey = n => 'best:match-' + n, isBest = key => /^best:/.test(key);
  const valid = t => Number.isInteger(t) && t > 0 && t <= MAX;
  const bestOf = (unlocked, n) => { const t = Number((unlocked || {})[bestKey(n)]); return valid(t) ? t : 0; };
  const beats = (time, best) => valid(time) && (!valid(Number(best)) || time < Number(best));
  return { SIZES, distinct, sizes, pick, cards, isMatch, clock, bestKey, isBest, bestOf, beats };
});
