/* Weekly Quiz — how specific Hebrew words are spoken.
 *
 * One word per line:   "Hebrew word": "how to spell it so the English voice says it right",
 *
 * - A word WITHOUT nekudos (e.g. "אברהם") fixes that word however it is pointed or unpointed.
 * - A word WITH nekudos fixes only that exact pointing; it wins over a plain entry.
 * - Use sounds the English voice reads well: ay = tzeirei, oy = cholam, o = kamatz, kh = ches/chof, tz = tzadi, s = tav.
 * - Keep the last line without a trailing mistake: every line ends with a comma.
 * After you save this file, reload the Weekly Quiz page.
 */
window.WQ_HEBREW_FIXES = {
  // ----- starter list (words that have no nekudos in most pasted text, and names) -----
  "אברהם": "Avrohom",
  "אברם": "Avrom",
  "שרה": "Soroh",
  "יצחק": "Yitzkhok",
  "יעקב": "Yaakov",
  "לוט": "Lot",
  "ויאמר": "vayoymer",
  "ויהי": "vayehee",
  "והנה": "vehinay",
  "את": "es",
  "אל": "el",
  "על": "al",
  "כי": "kee",
  "לא": "lo",
  "הוא": "hoo",
  "היא": "hee",
  "אשר": "asher",
  "בן": "ben",
  "בני": "bnay",
  "ארץ": "eretz",
  "תורה": "toyroh",
  "משה": "Moyshe",
  "אהרן": "Aharon",
  // ----- letter names (a single letter on its own is read as the letter) -----
  "א": "alef", "ב": "bais", "ג": "gimmel", "ד": "daled", "ה": "hay", "ו": "vov", "ז": "zayin", "ח": "ches", "ט": "tes",
  "י": "yud", "כ": "kaf", "ל": "lamed", "מ": "mem", "נ": "nun", "ס": "samech", "ע": "ayin", "פ": "pay", "צ": "tzadi",
  "ק": "kuf", "ר": "raish", "ש": "shin", "ת": "sav"
};
