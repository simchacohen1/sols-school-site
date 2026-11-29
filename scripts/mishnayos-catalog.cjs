'use strict';
/*
 * The 63 masechtos of Mishnah, in seder order. Single source of truth for
 * scripts/fetch-mishnayos.cjs (which writes record-mishnayos/data/masechtos.json).
 *
 * key      stable lowercase ascii id: data file name and URL/DB key. Never rename.
 * sefaria  exact Sefaria title (category Mishnah > Seder X)
 * english  display name; its letters only (no spaces/apostrophes) are the
 *          label used in section keys, e.g. "Bava Kamma" -> BavaKamma_1_2
 */
const SEDARIM = {
  zeraim: { english: 'Zeraim', hebrew: 'זרעים' },
  moed: { english: 'Moed', hebrew: 'מועד' },
  nashim: { english: 'Nashim', hebrew: 'נשים' },
  nezikin: { english: 'Nezikin', hebrew: 'נזיקין' },
  kodashim: { english: 'Kodashim', hebrew: 'קדשים' },
  tahorot: { english: 'Tahorot', hebrew: 'טהרות' }
};

// [key, Sefaria title, english display name, hebrew name, seder]
const LIST = [
  ['berachos', 'Mishnah Berakhot', 'Berachos', 'ברכות', 'zeraim'],
  ['peah', 'Mishnah Peah', 'Peah', 'פאה', 'zeraim'],
  ['demai', 'Mishnah Demai', 'Demai', 'דמאי', 'zeraim'],
  ['kilayim', 'Mishnah Kilayim', 'Kilayim', 'כלאים', 'zeraim'],
  ['sheviis', 'Mishnah Sheviit', 'Sheviis', 'שביעית', 'zeraim'],
  ['terumos', 'Mishnah Terumot', 'Terumos', 'תרומות', 'zeraim'],
  ['maasros', 'Mishnah Maasrot', 'Maasros', 'מעשרות', 'zeraim'],
  ['maasersheni', 'Mishnah Maaser Sheni', 'Maaser Sheni', 'מעשר שני', 'zeraim'],
  ['challah', 'Mishnah Challah', 'Challah', 'חלה', 'zeraim'],
  ['orlah', 'Mishnah Orlah', 'Orlah', 'ערלה', 'zeraim'],
  ['bikkurim', 'Mishnah Bikkurim', 'Bikkurim', 'ביכורים', 'zeraim'],
  ['shabbos', 'Mishnah Shabbat', 'Shabbos', 'שבת', 'moed'],
  ['eruvin', 'Mishnah Eruvin', 'Eruvin', 'עירובין', 'moed'],
  ['pesachim', 'Mishnah Pesachim', 'Pesachim', 'פסחים', 'moed'],
  ['shekalim', 'Mishnah Shekalim', 'Shekalim', 'שקלים', 'moed'],
  ['yoma', 'Mishnah Yoma', 'Yoma', 'יומא', 'moed'],
  ['sukkah', 'Mishnah Sukkah', 'Sukkah', 'סוכה', 'moed'],
  ['beitzah', 'Mishnah Beitzah', 'Beitzah', 'ביצה', 'moed'],
  ['roshhashanah', 'Mishnah Rosh Hashanah', 'Rosh Hashanah', 'ראש השנה', 'moed'],
  ['taanis', "Mishnah Ta'anit", 'Taanis', 'תענית', 'moed'],
  ['megillah', 'Mishnah Megillah', 'Megillah', 'מגילה', 'moed'],
  ['moedkatan', 'Mishnah Moed Katan', 'Moed Katan', 'מועד קטן', 'moed'],
  ['chagigah', 'Mishnah Chagigah', 'Chagigah', 'חגיגה', 'moed'],
  ['yevamos', 'Mishnah Yevamot', 'Yevamos', 'יבמות', 'nashim'],
  ['kesubos', 'Mishnah Ketubot', 'Kesubos', 'כתובות', 'nashim'],
  ['nedarim', 'Mishnah Nedarim', 'Nedarim', 'נדרים', 'nashim'],
  ['nazir', 'Mishnah Nazir', 'Nazir', 'נזיר', 'nashim'],
  ['sotah', 'Mishnah Sotah', 'Sotah', 'סוטה', 'nashim'],
  ['gittin', 'Mishnah Gittin', 'Gittin', 'גיטין', 'nashim'],
  ['kiddushin', 'Mishnah Kiddushin', 'Kiddushin', 'קידושין', 'nashim'],
  ['bavakamma', 'Mishnah Bava Kamma', 'Bava Kamma', 'בבא קמא', 'nezikin'],
  ['bavametzia', 'Mishnah Bava Metzia', 'Bava Metzia', 'בבא מציעא', 'nezikin'],
  ['bavabasra', 'Mishnah Bava Batra', 'Bava Basra', 'בבא בתרא', 'nezikin'],
  ['sanhedrin', 'Mishnah Sanhedrin', 'Sanhedrin', 'סנהדרין', 'nezikin'],
  ['makkos', 'Mishnah Makkot', 'Makkos', 'מכות', 'nezikin'],
  ['shevuos', 'Mishnah Shevuot', 'Shevuos', 'שבועות', 'nezikin'],
  ['eduyos', 'Mishnah Eduyot', 'Eduyos', 'עדיות', 'nezikin'],
  ['avodahzarah', 'Mishnah Avodah Zarah', 'Avodah Zarah', 'עבודה זרה', 'nezikin'],
  ['avos', 'Pirkei Avot', 'Avos', 'אבות', 'nezikin'],
  ['horayos', 'Mishnah Horayot', 'Horayos', 'הוריות', 'nezikin'],
  ['zevachim', 'Mishnah Zevachim', 'Zevachim', 'זבחים', 'kodashim'],
  ['menachos', 'Mishnah Menachot', 'Menachos', 'מנחות', 'kodashim'],
  ['chullin', 'Mishnah Chullin', 'Chullin', 'חולין', 'kodashim'],
  ['bechoros', 'Mishnah Bekhorot', 'Bechoros', 'בכורות', 'kodashim'],
  ['arachin', 'Mishnah Arakhin', 'Arachin', 'ערכין', 'kodashim'],
  ['temurah', 'Mishnah Temurah', 'Temurah', 'תמורה', 'kodashim'],
  ['kerisos', 'Mishnah Keritot', 'Kerisos', 'כריתות', 'kodashim'],
  ['meilah', 'Mishnah Meilah', 'Meilah', 'מעילה', 'kodashim'],
  ['tamid', 'Mishnah Tamid', 'Tamid', 'תמיד', 'kodashim'],
  ['middos', 'Mishnah Middot', 'Middos', 'מדות', 'kodashim'],
  ['kinnim', 'Mishnah Kinnim', 'Kinnim', 'קינים', 'kodashim'],
  ['kelim', 'Mishnah Kelim', 'Kelim', 'כלים', 'tahorot'],
  ['ohalos', 'Mishnah Oholot', 'Ohalos', 'אהלות', 'tahorot'],
  ['negaim', 'Mishnah Negaim', 'Negaim', 'נגעים', 'tahorot'],
  ['parah', 'Mishnah Parah', 'Parah', 'פרה', 'tahorot'],
  ['taharos', 'Mishnah Tahorot', 'Taharos', 'טהרות', 'tahorot'],
  ['mikvaos', 'Mishnah Mikvaot', 'Mikvaos', 'מקואות', 'tahorot'],
  ['niddah', 'Mishnah Niddah', 'Niddah', 'נדה', 'tahorot'],
  ['machshirin', 'Mishnah Makhshirin', 'Machshirin', 'מכשירין', 'tahorot'],
  ['zavim', 'Mishnah Zavim', 'Zavim', 'זבים', 'tahorot'],
  ['tevulyom', 'Mishnah Tevul Yom', 'Tevul Yom', 'טבול יום', 'tahorot'],
  ['yadayim', 'Mishnah Yadayim', 'Yadayim', 'ידים', 'tahorot'],
  ['uktzin', 'Mishnah Oktzin', 'Uktzin', 'עוקצים', 'tahorot']
];

const MASECHTOS = {};
LIST.forEach(([key, sefaria, english, hebrew, seder]) => {
  MASECHTOS[key] = { key, sefaria, english, hebrew, seder: SEDARIM[seder].hebrew,
    sederKey: seder, sederEnglish: SEDARIM[seder].english };
});

module.exports = { SEDARIM, LIST, MASECHTOS };
