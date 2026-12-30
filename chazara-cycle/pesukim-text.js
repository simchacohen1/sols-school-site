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
  // The same text WITH its trop, for a whiteboard that asks for it. It has a storage key of its own, so nobody who reads the plain
  // text ever gets this one, or the other way round. Take the trop away and it is exactly the plain text.
  // Trop here = U+0591..U+05AF, the line under the last word of the pasuk (U+05BD) and the line after a word (U+05C0).
  const TROP_PREFIX = 'chazaraCycle_trop_v1_';
  const dropTrop = text => String(text || '').replace(/[\u0591-\u05af\u05bd\u05c0]/g, '');
  function cleanPasukTrop(html, sefer, perek, pasuk) {
    let text = stripTags(html);
    // The Name is still written ה׳. Its own trop stays, on the ה.
    text = text.replace(/י[\u0591-\u05C7]*ה[\u0591-\u05C7]*ו[\u0591-\u05C7]*ה[\u0591-\u05C7]*/g, name => 'ה' + (name.match(/[\u0591-\u05af\u05bd]/g) || []).join('') + '׳');
    text = applyManualCorrections(text, sefer, perek, pasuk);
    text = text.replace(/\s*\u05c0\s*/g, '\u05c0 ').replace(/\{[פס]\}/g, '').replace(/\s+/g, ' ').trim();
    // U+05BD is trop only under the last word. Anywhere else it is a meteg, which the plain text leaves out too.
    const last = text.search(/[^\s\u05be]+$/), end = text.lastIndexOf('\u05bd');
    return text.replace(/\u05bd/g, (mark, at) => (at === end && at >= last ? mark : ''));
  }
  const memory = {}, tropMemory = {};
  // Every pasuk of a perek with its trop. A pasuk whose words are not the same as the plain text comes back as ''.
  async function loadPerekTrop(sefer, perek, { fetchImpl, storage, sefariaName } = {}) {
    const id = sefer + '_' + perek;
    if (tropMemory[id]) return tropMemory[id];
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    try {
      const cached = store && JSON.parse(store.getItem(TROP_PREFIX + id) || 'null');
      if (Array.isArray(cached) && cached.length) return (tropMemory[id] = cached);
    } catch (_) { /* fetch again */ }
    const book = sefariaName || (globalThis.ChazaraCycle && globalThis.ChazaraCycle.seferInfo(sefer)?.sefaria);
    if (!book) throw new Error('Unknown sefer ' + sefer);
    const res = await (fetchImpl || fetch)('https://www.sefaria.org/api/texts/' + book + '.' + perek + '?context=0&pad=0');
    if (!res.ok) throw new Error('Could not load the trop (' + res.status + ').');
    const data = await res.json();
    const pesukim = (Array.isArray(data.he) ? data.he : []).map((h, i) => {
      const text = cleanPasukTrop(h, sefer, perek, i + 1);
      return dropTrop(text) === cleanPasuk(h, sefer, perek, i + 1) ? text : '';
    });
    if (!pesukim.some(Boolean)) throw new Error('No trop found for this perek.');
    tropMemory[id] = pesukim;
    try { store && store.setItem(TROP_PREFIX + id, JSON.stringify(pesukim)); } catch (_) { /* storage full: keep in memory */ }
    return pesukim;
  }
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
  return { cleanPasuk, cleanPasukTrop, dropTrop, abbreviateShaimos, applyManualCorrections, loadPerek, loadPerekTrop, MANUAL_CORRECTIONS, CACHE_PREFIX, TROP_PREFIX };
});
