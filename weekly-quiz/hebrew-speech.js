/* Weekly Quiz — Hebrew read-aloud without a Hebrew voice.
 *
 * Every Hebrew word is turned into an Ashkenazi-style English spelling that the site's normal English
 * voice can say, so it works on every device. The spelling is chosen for how the English voice reads it
 * (for example tzeirei = "ay", cholam = "oy", ches = "kh"), not for looks.
 *
 *   WQHeb.transliterate('בְּרֵאשִׁית')   -> "berayshis"
 *   WQHeb.speakable('Where was אברהם sitting?')  -> English text with each Hebrew word spelled out, in order
 *
 * Words you want said differently go in hebrew-speech-fixes.js (a plain list, one word per line).
 * Pointed text (with nekudos) reads best; text without nekudos is guessed, so it can be off.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WQHeb = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LETTER = /[א-ת]/;
  var HEB_RUN = /[֐-׿יִ-ﭏ]+/g;
  var SKIP_MARKS = /[֑-ֽֿ֯׀׃-ׅ]/g; // trop, meteg, rafe, paseq, sof pasuk
  var NAMES = {
    'יהוה': 'Hashem', 'יקוק': 'Hashem', 'ה׳': 'Hashem', "ה'": 'Hashem', 'אדני': 'Adonoy', 'אלהים': 'Elokim', 'ישראל': 'Yisroel',
    'אלוהים': 'Elokim', 'אל': 'El'
  };

  function stripAll(w) { return String(w).normalize('NFD').replace(/[֑-ׇ]/g, '').normalize('NFC'); }
  function fixList() { return (typeof window !== 'undefined' && window.WQ_HEBREW_FIXES) || (typeof globalThis !== 'undefined' && globalThis.WQ_HEBREW_FIXES) || {}; }
  function lookupFix(word) {
    var fixes = fixList(), exact = String(word).normalize('NFC').replace(SKIP_MARKS, ''), plain = stripAll(word);
    if (Object.prototype.hasOwnProperty.call(fixes, exact)) return fixes[exact];
    if (Object.prototype.hasOwnProperty.call(fixes, plain)) return fixes[plain];
    return null;
  }

  // Break a word into letters with their points.
  function parse(word) {
    var letters = [], cur = null;
    String(word).normalize('NFD').replace(SKIP_MARKS, '').split('').forEach(function (ch) {
      var code = ch.charCodeAt(0);
      if (LETTER.test(ch)) { cur = { c: ch, vowel: '', dagesh: false, shin: '' }; letters.push(cur); return; }
      if (!cur) return;
      if (code === 0x05B0) cur.vowel = 'sheva';
      else if (code === 0x05B1) cur.vowel = 'hsegol';
      else if (code === 0x05B2) cur.vowel = 'hpatach';
      else if (code === 0x05B3) cur.vowel = 'hkamatz';
      else if (code === 0x05B4) cur.vowel = 'chirik';
      else if (code === 0x05B5) cur.vowel = 'tzeirei';
      else if (code === 0x05B6) cur.vowel = 'segol';
      else if (code === 0x05B7) cur.vowel = 'patach';
      else if (code === 0x05B8 || code === 0x05C7) cur.vowel = 'kamatz';
      else if (code === 0x05B9 || code === 0x05BA) cur.vowel = 'cholam';
      else if (code === 0x05BB) cur.vowel = 'kubutz';
      else if (code === 0x05BC) cur.dagesh = true;
      else if (code === 0x05C1) cur.shin = 'sh';
      else if (code === 0x05C2) cur.shin = 's';
    });
    return letters;
  }
  var VOWEL = { hsegol: 'e', hpatach: 'a', hkamatz: 'o', chirik: 'i', tzeirei: 'ay', segol: 'e', patach: 'a', kamatz: 'o', cholam: 'oy', kubutz: 'oo' };
  var LONG = { kamatz: 1, tzeirei: 1, cholam: 1, hkamatz: 0 };

  function consonant(L) {
    switch (L.c) {
      case 'א': case 'ע': return '';
      case 'ב': return L.dagesh ? 'b' : 'v';
      case 'ג': return 'g'; case 'ד': return 'd'; case 'ה': return 'h'; case 'ו': return 'v'; case 'ז': return 'z';
      case 'ח': return 'kh'; case 'ט': return 't'; case 'י': return 'y';
      case 'כ': case 'ך': return L.dagesh ? 'k' : 'kh';
      case 'ל': return 'l'; case 'מ': case 'ם': return 'm'; case 'נ': case 'ן': return 'n'; case 'ס': return 's';
      case 'פ': return L.dagesh ? 'p' : 'f'; case 'ף': return 'f';
      case 'צ': case 'ץ': return 'tz'; case 'ק': return 'k'; case 'ר': return 'r';
      case 'ש': return L.shin === 's' ? 's' : 'sh';
      case 'ת': return L.dagesh ? 't' : 's';
    }
    return '';
  }
  function endFix(s) { // a bare vowel letter at the end of a word is hard for the voice
    if (/[aeo]$/.test(s) && !/(ay|oy|oo)$/.test(s)) return s + 'h';
    if (/i$/.test(s)) return s.replace(/i$/, 'ee');
    return s;
  }

  function pointed(letters) {
    var out = '', prevLong = false, n = letters.length, i;
    for (i = 0; i < n; i++) {
      var L = letters[i], N = letters[i + 1], last = i === n - 1, v = L.vowel, vt = '', cons = consonant(L), consumed = 0;
      // a vav that carries only a cholam or a dagesh is a vowel for the letter before it
      if (L.c === 'ו' && !v && L.dagesh && i === 0) { out += 'oo'; prevLong = true; continue; }
      if (L.c === 'ו' && v === 'cholam' && i === 0) { out += 'vo'; prevLong = true; continue; }
      if (!v) {
        if (N && N.c === 'ו' && N.vowel === 'cholam') { vt = 'oy'; consumed = 1; }
        else if (N && N.c === 'ו' && !N.vowel && N.dagesh && i + 1 < n) { vt = 'oo'; consumed = 1; }
      }
      if (!vt && v === 'sheva') {
        var firstL = i === 0, afterLong = prevLong, doubled = L.dagesh && i > 0, repeat = N && N.c === L.c;
        var atEnd = last || (i === n - 2 && N && N.vowel === 'sheva' && i + 1 === n - 1);
        vt = !atEnd && (firstL || afterLong || doubled || repeat) ? 'e' : '';
        prevLong = false;
      } else if (!vt && v) {
        vt = VOWEL[v] || '';
        // furtive patach: ruach = roo-akh
        if (v === 'patach' && last && (L.c === 'ח' || L.c === 'ע' || (L.c === 'ה' && L.dagesh))) { out += (/[aeiou]$/.test(out) ? '-' : '') + 'a' + cons; prevLong = false; continue; }
        // vowel letters that follow
        if (N && !N.vowel && !N.dagesh) {
          if (N.c === 'י') {
            if (v === 'chirik') { vt = 'i'; consumed = 1; }
            else if (v === 'tzeirei' || v === 'segol') { vt = 'ay'; consumed = 1; }
            else if (v === 'patach') { vt = 'ai'; consumed = 1; }
            else if (v === 'kamatz' && letters[i + 2] && letters[i + 2].c === 'ו' && !letters[i + 2].vowel) { vt = 'o'; consumed = 1; }
            else if (v === 'kamatz' || v === 'cholam') { vt = 'oy'; consumed = 1; }
          } else if (N.c === 'ה' && i + 1 === n - 1 && (v === 'kamatz' || v === 'segol' || v === 'tzeirei' || v === 'cholam' || v === 'patach')) {
            vt = vt + 'h'; consumed = 1;
          } else if (N.c === 'א' && i + 1 === n - 1) { consumed = 1; }
        }
        prevLong = !!LONG[v] || consumed === 1 && (vt === 'oy' || vt === 'oo' || vt === 'ay');
      } else if (!vt) {
        // no vowel: letter carries nothing (silent א/ע/final ה, or a closed-syllable consonant)
        if (L.c === 'ה' && last && !L.dagesh) cons = '';
        prevLong = false;
      } else prevLong = true;
      if (!cons && vt && /[aeiou]$/.test(out) && /^[aeiou]/.test(vt)) out += '-';
      out += cons + vt;
      i += consumed;
    }
    return out;
  }

  // Text with no nekudos: spell the letters out with a plain guess for the vowels.
  function unpointed(letters) {
    var out = '', n = letters.length;
    letters.forEach(function (L, i) {
      var c = L.c, first = i === 0, last = i === n - 1, next = letters[i + 1], mid = !first && !last;
      if (c === 'א' || c === 'ע') { out += first ? 'a' : ''; return; }
      if (c === 'ה' && last) { out += 'h'; return; }
      if (c === 'ו' && mid) { out += 'o'; return; }
      if (c === 'י' && mid) { out += 'ee'; return; }
      var s = c === 'ב' ? 'b' : c === 'כ' ? 'k' : c === 'פ' ? 'p' : c === 'ת' ? 't' : c === 'ש' ? 'sh' : consonant({ c: c, dagesh: false, shin: '' });
      out += s;
      if (!last && next.c !== 'ו' && next.c !== 'י') out += 'a';
    });
    return out;
  }

  // Pointed spellings that came with the quiz (question.speech): unpointed word -> pointed word.
  var speechMap = {};
  function addPairs(pairs) {
    (pairs || []).forEach(function (x) { if (x && x.o && x.p) speechMap[stripAll(x.o)] = String(x.p); });
  }

  function transliterate(word) {
    word = String(word || '').trim();
    if (!word) return '';
    if (word.indexOf('־') >= 0) return word.split('־').map(transliterate).filter(Boolean).join(' ');
    var fix = lookupFix(word); if (fix !== null) return fix;
    var plain = stripAll(word);
    if (Object.prototype.hasOwnProperty.call(NAMES, plain)) return NAMES[plain];
    // Hashem with a one-letter prefix (ויהוה, ליהוה, ביהוה …): say the prefix, then Hashem
    var withName = /^([ובלמכהש])(יהוה|יקוק)$/.exec(plain);
    if (withName) return { 'ו': 'va', 'ב': 'b', 'ל': 'l', 'מ': 'm', 'כ': 'k', 'ה': 'ha', 'ש': 'she' }[withName[1]] + 'Hashem';
    // an unpointed word the quiz carries a pointed spelling for: read that instead
    if (!/[ְ-ׇֻ]/.test(word.normalize('NFD')) && Object.prototype.hasOwnProperty.call(speechMap, plain)) word = speechMap[plain];
    var letters = parse(word);
    if (!letters.length) return '';
    var hasVowel = letters.some(function (L) { return L.vowel; });
    var s = hasVowel ? pointed(letters) : unpointed(letters);
    s = s.replace(/(.)\1{2,}/g, '$1$1');
    return endFix(s);
  }

  // A whole sentence: English as it is, each Hebrew word spelled out, in the same order.
  function speakable(text) {
    return String(text == null ? '' : text).replace(HEB_RUN, function (run) {
      return ' ' + run.split(/־/).map(function (piece) {
        // pieces can still hold a geresh used as an abbreviation mark; keep it with its word
        return piece.split(/\s+/).filter(Boolean).map(transliterate).filter(Boolean).join(' ');
      }).filter(Boolean).join(' ') + ' ';
    }).replace(/\s+/g, ' ').replace(/\s+([?!.,;:])/g, '$1').trim();
  }
  function hasHebrew(text) { return /[֐-׿יִ-ﭏ]/.test(String(text || '')); }

  return { addPairs: addPairs, transliterate: transliterate, speakable: speakable, hasHebrew: hasHebrew, parse: parse, stripAll: stripAll };
});
