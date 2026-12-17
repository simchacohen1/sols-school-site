/*
 * Chazara cycle: the Hebrew text of a perek, with nekudos and without trop, the same source Posuk Practice uses
 * (Sefaria). Cleaned the same way: the four-letter Name shown as ה׳, and the known Bereishis vowel fix.
 * Kept in this browser (localStorage) after the first load, so a perek downloads once.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ChazaraPesukimText = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const CACHE_PREFIX = 'chazaraCycle_text_v1_';
  // Same table as record_pesukim/student.html MANUAL_CORRECTIONS (Bereishis only). A test keeps them in step.
  const MANUAL_CORRECTIONS = {
    '18_1': [
      { consonants: ['פ', 'ת', 'ח'], wrongVowel: 'ָ', rightVowel: 'ֶ' }
    ]
  };
  function stripTags(html) {
    return String(html || '')
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&thinsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  }
  function abbreviateShaimos(text) {
    const P = '[\\u0591-\\u05C7]*';
    return text.replace(new RegExp('י' + P + 'ה' + P + 'ו' + P + 'ה' + P, 'g'), 'ה׳');
  }
  function applyManualCorrections(text, sefer, perek, pasuk) {
    if (sefer !== 'Bereishis') return text;
    const fixes = MANUAL_CORRECTIONS[perek + '_' + pasuk];
    if (!fixes) return text;
    const P = '[\\u0591-\\u05BD\\u05BF\\u05C1\\u05C2\\u05C4-\\u05C7]*';
    fixes.forEach(({ consonants, wrongVowel, rightVowel }) => {
      text = text.replace(new RegExp(P + consonants.join(P) + P, 'g'), m => m.split(wrongVowel).join(rightVowel));
    });
    return text;
  }
  // Nekudos stay; trop (U+0591..U+05AF), meteg (U+05BD), paseq (U+05C0) and the open/closed parsha marks go.
  function cleanPasuk(html, sefer, perek, pasuk) {
    let text = stripTags(html);
    text = abbreviateShaimos(text);
    text = applyManualCorrections(text, sefer, perek, pasuk);
    text = text.replace(/[֑-ֽ֯]/g, '').replace(/\s*׀\s*/g, ' ');
    text = text.replace(/\{[פס]\}/g, '').replace(/\s+/g, ' ').trim();
    return text;
  }
  const memory = {};
  async function loadPerek(sefer, perek, { fetchImpl, storage, sefariaName } = {}) {
    const id = sefer + '_' + perek;
    if (memory[id]) return memory[id];
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    try {
      const cached = store && JSON.parse(store.getItem(CACHE_PREFIX + id) || 'null');
      if (Array.isArray(cached) && cached.length) return (memory[id] = cached);
    } catch (_) { /* fetch again */ }
    const book = sefariaName || (globalThis.ChazaraCycle && globalThis.ChazaraCycle.seferInfo(sefer)?.sefaria);
    if (!book) throw new Error('Unknown sefer ' + sefer);
    const doFetch = fetchImpl || fetch;
    const res = await doFetch('https://www.sefaria.org/api/texts/' + book + '.' + perek + '?context=0&pad=0');
    if (!res.ok) throw new Error('Could not load the pesukim (' + res.status + ').');
    const data = await res.json();
    const pesukim = (Array.isArray(data.he) ? data.he : []).map((h, i) => cleanPasuk(h, sefer, perek, i + 1));
    if (!pesukim.length) throw new Error('No pesukim found for this perek.');
    memory[id] = pesukim;
    try { store && store.setItem(CACHE_PREFIX + id, JSON.stringify(pesukim)); } catch (_) { /* storage full: keep in memory */ }
    return pesukim;
  }
  return { cleanPasuk, abbreviateShaimos, applyManualCorrections, loadPerek, MANUAL_CORRECTIONS, CACHE_PREFIX };
});
