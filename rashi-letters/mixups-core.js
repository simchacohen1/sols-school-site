'use strict';
// Rashi Letters "Letters I mix up": which two letters a boy confuses (shown a Rashi samech, tapped a final mem).
// Used by the boys' page (student.html) and the teacher page (teacher.html). No Firebase in here, only the counting.
//
// Saved per boy at rashiLetters/progress/<boy>/mixups/<pair>, pair = the two letters in alef-beis order ("םס"), so
// samech -> final mem and final mem -> samech are ONE pair:
//   n         every mix-up ever
//   open      mix-ups since the pair was last fixed (it is on the list from SHOW_AT)
//   streak    right answers in a row in the practice round (FIXED_AT in a row takes the pair off the list)
//   last      when he last mixed it up
//   clearedAt when he last fixed it
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.B3RashiMixups = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SHOW_AT = 2, FIXED_AT = 4, TOP = 3, QUESTIONS = 8;
  const num = v => Math.max(0, Number(v) || 0);

  // One letter without its dots and vowels ('' when it is not exactly one letter, for example a whole word).
  function base(text) {
    const letters = String(text == null ? '' : text).normalize('NFD').replace(/[^א-ת]/g, '');
    return letters.length === 1 ? letters : '';
  }
  // '' when there is no mix-up: the same letter, only a dot different (shin / sin), or not single letters.
  function pairKey(a, b) {
    const x = base(a), y = base(b);
    return !x || !y || x === y ? '' : x < y ? x + y : y + x;
  }
  function clean(row) {
    const r = row || {};
    return { n: num(r.n), open: num(r.open), streak: num(r.streak), last: num(r.last), clearedAt: num(r.clearedAt) };
  }
  function addMixup(row, now) {
    const r = clean(row);
    return { ...r, n: r.n + 1, open: r.open + 1, streak: 0, last: now };
  }
  // An answer in the practice round. A wrong answer only restarts the count here; the mix-up itself is addMixup.
  function addPractice(row, right, now) {
    const r = clean(row);
    if (!right) return { ...r, streak: 0 };
    if (r.streak + 1 >= FIXED_AT) return { ...r, open: 0, streak: 0, clearedAt: now };
    return { ...r, streak: r.streak + 1 };
  }
  function rows(all) {
    return Object.entries(all || {}).filter(([k]) => k.length === 2 && pairKey(k[0], k[1]) === k)
      .map(([key, row]) => ({ key, letters: [key[0], key[1]], ...clean(row) }));
  }
  // Still mixed up, worst first (then the most recent).
  const active = all => rows(all).filter(r => r.open >= SHOW_AT).sort((a, b) => b.open - a.open || b.last - a.last);
  const fixed = all => rows(all).filter(r => r.clearedAt && r.open < SHOW_AT).sort((a, b) => b.clearedAt - a.clearedAt);

  // The practice round: QUESTIONS questions shared evenly between the pairs, each letter of a pair in turn as the
  // question, and BOTH letters of the pair always among the 4 choices.
  function round(pairs, allLetters, shuffle) {
    if (!pairs.length) return [];
    const qs = [];
    for (let i = 0; i < QUESTIONS; i++) {
      const p = pairs[i % pairs.length], target = p.letters[Math.floor(i / pairs.length) % 2];
      const others = shuffle(allLetters.filter(ch => !p.letters.includes(ch))).slice(0, 2);
      qs.push({ key: p.key, target, choices: shuffle([...p.letters, ...others]) });
    }
    return qs;
  }
  return { SHOW_AT, FIXED_AT, TOP, QUESTIONS, base, pairKey, addMixup, addPractice, active, fixed, round };
});
