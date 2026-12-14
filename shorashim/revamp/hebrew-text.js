/* Small Hebrew text helpers for the Shorashim revamp (pure, no DOM, shared by the bank build and the tests). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimHebrewText = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const FINAL = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
  /* Marks (nikud, trop, dagesh, shin/sin dots, meteg) are U+0591 to U+05C7, maqaf U+05BE included. */
  const strip = s => String(s || '').replace(/[֑-ׇ]/g, '');
  /* Consonants only, final letters folded to their normal shape, so a letter that gains a suffix still matches. */
  const consonants = s => strip(s).replace(/[^א-ת]/g, '').replace(/[ךםןףץ]/g, c => FINAL[c]);
  /* Keeps the vowels, for telling homographs apart (שֵׁם / שָׁם). Trop and the sof-pasuk mark are dropped. */
  const exactKey = s => String(s || '').replace(/[֑-ֽֿ֯׀׃-ׇ]/g, '').replace(/[^א-תְ-ּׁׂ]/g, '');
  /* Words of a pasuk: split on spaces and maqaf. */
  const tokensOf = pasuk => String(pasuk || '').split(/[\s־]+/).filter(t => consonants(t));
  /* The last letter in its final shape (כ -> ך), for a root shown on its own. */
  const finalize = s => String(s || '').replace(/[כמנפצ]$/, c => ({ 'כ': 'ך', 'מ': 'ם', 'נ': 'ן', 'פ': 'ף', 'צ': 'ץ' }[c]));
  return { strip, consonants, exactKey, tokensOf, finalize };
});
