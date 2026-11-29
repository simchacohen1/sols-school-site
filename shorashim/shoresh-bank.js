/* Shorashim "Find the Shoresh": a bank of real Chumash word forms for common roots, plus the
   pure logic that builds questions. No DOM, no Firebase (the student page and the tests share it).

   Each form is written with [brackets] around the letters that belong to the shoresh, e.g.
   וַיַּ[רְ][א]  (the ה of ראה drops out of this form). A bracket always wraps one letter together with
   its vowel/dagesh marks. The brackets are removed for display and turned into highlighted spans
   after the student answers.

   A student is only asked about shorashim that he has learned: a learned word maps to a root when its
   consonants equal the root (or one of its listed spellings), e.g. בָּא and בוא are both בוא.
   Nouns map to the verb root they come from (a listed spelling), e.g. בְּרָכָה -> ברך. Words with no root of their own
   (pronouns, particles, numbers-as-grammar, two-letter nouns) are not in the bank. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ShorashimBank = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // [root, shown as, English, other spellings of a learned word that mean this root, forms "marked|meaning; ..."]
  const DATA = [
    ['ראה', 'ר־א־ה', 'to see', 'מראה', 'וַיַּ[רְ][א]|and he saw; וַתֵּ[רֶ][א]|and she saw; [רָ][אִ][י]תִי|I saw; וַיֵּ[רָ][א]|and He appeared; [רְ][אֵ][ה]|see!; מַ[רְ][אֶ][ה]|appearance'],
    ['אמר', 'א־מ־ר', 'to say', '', 'וַיֹ[א][מֶ][ר]|and he said; [אָ][מַ][ר]|he said; וַתֹּ[א][מֶ][ר]|and she said; [אָ][מַ][רְ]תִּי|I said; לֵ[א][מֹ][ר]|to say'],
    ['הלך', 'ה־ל־ך', 'to go', 'ילך', 'וַיֵּ[לֶ][ךְ]|and he went; [הָ][לַ][ךְ]|he went; [הֹ][לֵ][ךְ]|going; וַתֵּ[לֶ][ךְ]|and she went; [הָ][לְ][כ]וּ|they went'],
    ['עשה', 'ע־ש־ה', 'to make / do', '', 'וַיַּ[עַ][שׂ]|and he made; [עָ][שָׂ][ה]|he made; [עֲ][שֵׂ][ה]|make!; לַ[עֲ][שׂ]וֹת|to do; [עָ][שִׂ][י]תָ|you did'],
    ['ישב', 'י־ש־ב', 'to sit / dwell', '', '[יֹ][שֵׁ][ב]|sitting; וַ[יֵּ][שֶׁ][ב]|and he sat; [יָ][שַׁ][ב]|he sat; לָ[שֶׁ][בֶ]ת|to sit; וַ[יֵּ][שְׁ][ב]וּ|and they sat'],
    ['אכל', 'א־כ־ל', 'to eat אוכל', '', 'וַיֹ[א][כַ][ל]|and he ate; [אָ][כַ][ל]|he ate; [אָ][כַ][לְ]תָּ|you ate; לֶ[אֱ][כֹ][ל]|to eat; [אֹ][כֶ][ל]|food'],
    ['לקח', 'ל־ק־ח', 'to take', '', 'וַיִּ[קַּ][ח]|and he took; [לָ][קַ][ח]|he took; וַתִּ[קַּ][ח]|and she took; [קַ][ח]|take!; [לָ][קְ][ח]וּ|they took'],
    ['נתן', 'נ־ת־ן', 'to give', 'מתנה', 'וַיִּ[תֵּ][ן]|and he gave; [נָ][תַ][ן]|he gave; [נָ][תַ][תִּ]י|I gave; [נָ][תַ][תָּ]ה|you gave; לָ[תֵ][ת]|to give; מַ[תָּ][נָ]ה|a gift'],
    ['שמע', 'ש־מ־ע', 'to hear / listen', '', 'וַיִּ[שְׁ][מַ][ע]|and he heard; [שָׁ][מַ][ע]|he heard; [שְׁ][מַ][ע]|listen!; [שָׁ][מַ][עְ]תִּי|I heard; [שָׁ][מְ][ע]וּ|they heard'],
    ['שמר', 'ש־מ־ר', 'to guard / keep', '', '[שֹׁ][מֵ][ר]|guarding; [שָׁ][מַ][ר]|he guarded; לְ[שָׁ][מְ][רָ]הּ|to guard it; [שְׁ][מֹ][ר]|guard!; וְ[שָׁ][מְ][ר]וּ|and they will keep'],
    ['ברא', 'ב־ר־א', 'to create', '', '[בָּ][רָ][א]|He created; וַיִּ[בְ][רָ][א]|and He created; [בָּ][רָ][א]תִי|I created'],
    ['קרא', 'ק־ר־א', 'to call / read', 'לקראת', 'וַיִּ[קְ][רָ][א]|and he called; [קָ][רָ][א]|he called; וַתִּ[קְ][רָ][א]|and she called; לִ[קְ][רַ][א]ת|toward / to meet; [קָ][רָ][א]תִי|I called'],
    ['שלח', 'ש־ל־ח', 'to send', 'שלחנ', '[שָׁ][לַ][ח]|he sent; וַיִּ[שְׁ][לַ][ח]|and he sent; [שְׁ][לַ][ח]|send!; [שָׁ][לְ][ח]וּ|they sent; [שֻׁ][לְ][חָ]ן|a table'],
    ['שוב', 'ש־ו־ב', 'to return', 'שב ישוב', 'וַיָּ[שָׁ][ב]|and he returned; [שָׁ][ב]|he returned; [שׁ][וּ][ב]|return!; לָ[שׁ][וּ][ב]|to return; תָּ[שׁ][וּ][ב]|you will return'],
    ['בוא', 'ב־ו־א', 'to come', 'בא תבואה', '[בָּ][א]|he came; וַיָּ[בֹ][א]|and he came; [בָּ][א]וּ|they came; [בֹּ][א]|come!; לָ[ב][וֹ][א]|to come; תְּ[ב]וּ[אָ]ה|produce'],
    ['יצא', 'י־צ־א', 'to go out', '', '[יָ][צָ][א]|he went out; וַ[יֵּ][צֵ][א]|and he went out; [יֹ][צֵ][א]|going out; לָ[צֵ][א]ת|to go out; וַתֵּ[צֵ][א]|and she went out'],
    ['ירד', 'י־ר־ד', 'to go down', '', '[יָ][רַ][ד]|he went down; וַ[יֵּ][רֶ][ד]|and he went down; [רֵ][ד]|go down!; [יָ][רְ][ד]וּ|they went down'],
    ['עלה', 'ע־ל־ה', 'to go up', 'עליונ', '[עָ][לָ][ה]|he went up; וַיַּ[עַ][ל]|and he went up; [עֹ][לָ][ה]|a burnt-offering; [עֲ][לֵ][ה]|go up!; [עֶ][לְ][י]וֹן|highest'],
    ['נפל', 'נ־פ־ל', 'to fall', '', '[נָ][פַ][ל]|he fell; וַיִּ[פֹּ][ל]|and he fell; [נֹ][פֵ][ל]|falling; [נָ][פְ][ל]וּ|they fell'],
    ['עמד', 'ע־מ־ד', 'to stand', 'עמוד', '[עָ][מַ][ד]|he stood; [עֹ][מֵ][ד]|standing; [עֲ][מֹ][ד]|stand!; [עָ][מְ][ד]וּ|they stood; [עַ][מּ]וּ[ד]|a pillar'],
    ['שאל', 'ש־א־ל', 'to ask', '', '[שָׁ][אַ][ל]|he asked; וַיִּ[שְׁ][אַ][ל]|and he asked; [שָׁ][אֲ][ל]וּ|they asked; [שְׁ][אַ][ל]|ask!'],
    ['ענה', 'ע־נ־ה', 'to answer', '', '[עָ][נָ][ה]|he answered; וַיַּ[עַ][ן]|and he answered; וַיַּ[עַ][נ]וּ|and they answered'],
    ['צוה', 'צ־ו־ה', 'to command', '', '[צִ][וָּ][ה]|He commanded; וַיְ[צַ][ו]|and he commanded; [צִ][וִּ][י]תִי|I commanded; מִ[צְ][וָ][ה]|a mitzvah'],
    ['זכר', 'ז־כ־ר', 'to remember', '', '[זָ][כַ][ר]|he remembered; וַיִּ[זְ][כֹּ][ר]|and he remembered; [זָ][כ]וֹ[ר]|remember!; [זִ][כָּ][ר]וֹן|a reminder'],
    ['ידע', 'י־ד־ע', 'to know', 'דעת', '[יָ][דַ][ע]|he knew; [יָ][דַ][עְ]תִּי|I knew; [יֹ][דֵ][עַ]|knowing; לָ[דַ][עַ]ת|to know; [דַּ][עַ]ת|knowledge; [דַּ][עַ]ת|knowledge'],
    ['ילד', 'י־ל־ד', 'to give birth', 'ילדה תולדה', '[יָ][לַ][ד]|she bore; וַתֵּ[לֶ][ד]|and she bore; [יֶ][לֶ][ד]|a child; תּוֹ[לְ][דֹ]ת|generations; [יַ][לְ][דָּ]ה|a girl; תּוֹ[לְ][דֹ]ת|generations'],
    ['נשא', 'נ־ש־א', 'to lift / carry', '', '[נָ][שָׂ][א]|he lifted; וַיִּ[שָּׂ][א]|and he lifted; [נָ][שְׂ][א]וּ|they carried; [נֹ][שֵׂ][א]|carrying'],
    ['פתח', 'פ־ת־ח', 'to open', '', '[פָּ][תַ][ח]|he opened; וַיִּ[פְ][תַּ][ח]|and he opened; [פֶּ][תַ][ח]|an entrance'],
    ['מצא', 'מ־צ־א', 'to find', '', '[מָ][צָ][א]|he found; וַיִּ[מְ][צָ][א]|and he found; [מָ][צָ][א]תִי|I found; [מָ][צְ][א]וּ|they found'],
    ['מות', 'מ־ו־ת', 'to die', 'מת', '[מֵ][ת]|dead / died; וַיָּ[מָ][ת]|and he died; [מ][וֹ][ת]|dying; [מָ][וֶ][ת]|death'],
    ['חיה', 'ח־י־ה', 'to live', 'חי חיימ', 'וַיְ[חִ][י]|and he lived; [חַ][יִּ]ים|life; [חַ][יָּ][ה]|an animal; [חַ][י]|alive'],
    ['בנה', 'ב־נ־ה', 'to build', '', '[בָּ][נָ][ה]|he built; וַיִּ[בֶ][ן]|and he built; נִ[בְ][נֶ][ה]|let us build; וַיִּ[בְ][נ]וּ|and they built'],
    ['עבד', 'ע־ב־ד', 'to work / serve', '', '[עָ][בַ][ד]|he worked; [עֶ][בֶ][ד]|a servant; [עֲ][בֹ][דָ]ה|work; [עֲ][בָ][דִ]ים|servants'],
    ['עבר', 'ע־ב־ר', 'to cross / pass בעבור', '', '[עָ][בַ][ר]|he crossed; וַיַּ[עֲ][בֹ][ר]|and he crossed; [עֵ][בֶ][ר]|the far side; [עִ][בְ][רִ]י|a Hebrew'],
    ['כתב', 'כ־ת־ב', 'to write', 'כתוב', '[כָּ][תַ][ב]|he wrote; [כָּ][ת]וּ[ב]|written; [כְּ][תֹ][ב]|write!'],
    ['שים', 'ש־י־ם', 'to put / place', 'שית', '[שָׂ][ם]|he put; וַיָּ[שֶׂ][ם]|and he put; [שִׂ][י][ם]|put!; [שַׂ][מְ]תִּי|I placed'],
    ['קום', 'ק־ו־ם', 'to get up', 'קם מקומ', '[קָ][ם]|he got up; וַיָּ[קָ][ם]|and he got up; [ק][וּ][ם]|get up!; מָ[ק][וֹ][ם]|a place; מָ[ק][וֹ][ם]|a place'],
    ['אהב', 'א־ה־ב', 'to love', '', '[אָ][הַ][ב]|he loved; וַיֶּ[אֱ][הַ][ב]|and he loved; [אֹ][הֵ][ב]|loving; [אַ][הֲ][בָ]ה|love'],
    ['חטא', 'ח־ט־א', 'to sin', '', '[חָ][טָ][א]|he sinned; [חַ][טָּ][א]ת|a sin; [חֵ][טְ][א]|a sin; [חָ][טָ][א]נוּ|we sinned'],
    ['קנה', 'ק־נ־ה', 'to buy / acquire', 'מקנה', '[קָ][נָ][ה]|he bought; מִ[קְ][נֶ][ה]|livestock; [קְ][נֵ][ה]|buy!; [קָ][נִ][י]תִי|I acquired'],
    ['מכר', 'מ־כ־ר', 'to sell', '', '[מָ][כַ][ר]|he sold; [מָ][כְ][ר]וּ|they sold; וַיִּ[מְ][כְּ][ר]וּ|and they sold'],
    ['לבש', 'ל־ב־ש', 'to wear', '', '[לָ][בַ][שׁ]|he wore; וַיִּ[לְ][בַּ][שׁ]|and he wore; [לְ][ב]וּ[שׁ]|clothing'],
    ['עזב', 'ע־ז־ב', 'to leave', '', '[עָ][זַ][ב]|he left; וַיַּ[עֲ][זֹ][ב]|and he left; [עֲ][זֹ][ב]|leave!'],
    ['צעק', 'צ־ע־ק', 'to cry out', '', '[צָ][עַ][ק]|he cried out; וַיִּ[צְ][עַ][ק]|and he cried out; [צְ][עָ][קָ]ה|a cry'],
    ['נגש', 'נ־ג־ש', 'to approach', '', '[נָ][גַ][שׁ]|he approached; וַיִּ[גַּ][שׁ]|and he approached; וַיִּ[גְּ][שׁ]וּ|and they approached'],
    ['נסע', 'נ־ס־ע', 'to travel', '', '[נָ][סַ][ע]|he traveled; וַיִּ[סַּ][ע]|and he traveled; [נָ][סְ][ע]וּ|they traveled'],
    ['גדל', 'ג־ד־ל', 'to grow', 'גדול', '[גָּ][דַ][ל]|he grew; [גָּ][ד]וֹ[ל]|big; [גְּ][דֹ][לָ]ה|big (feminine); [גָּ][דְ][ל]וּ|they grew'],
    ['שכב', 'ש־כ־ב', 'to lie down', '', '[שָׁ][כַ][ב]|he lay down; וַיִּ[שְׁ][כַּ][ב]|and he lay down; מִ[שְׁ][כָּ][ב]|a bed'],
    ['שתה', 'ש־ת־ה', 'to drink', 'משתה', '[שָׁ][תָ][ה]|he drank; וַיֵּ[שְׁ][תְּ]|and he drank; [שְׁ][תֵ][ה]|drink!; מִ[שְׁ][תֶּ]ה|a feast'],
    ['ברך', 'ב־ר־ך', 'to bless', 'ברכה', '[בֵּ][רַ][ךְ]|he blessed; וַיְ[בָ][רֶ][ךְ]|and he blessed; [בְּ][רָ][כָ]ה|a blessing; [בָּ][ר]וּ[ךְ]|blessed'],
    ['בקש', 'ב־ק־ש', 'to seek / ask for', '', '[בִּ][קֵּ][שׁ]|he sought; וַיְ[בַ][קֵּ][שׁ]|and he sought; מְ[בַ][קֵּ][שׁ]|seeking'],
    ['אסף', 'א־ס־ף', 'to gather האסף', '', '[אָ][סַ][ף]|he gathered; וַיֶּ[אֱ][סֹ][ף]|and he gathered; הֵ[אָ][סְ][פ]וּ|they gathered; [אֱ][סֹ][ף]|gather!'],
    ['דבר', 'ד־ב־ר', 'to speak מדבר', '', '[דִּ][בֶּ][ר]|he spoke; וַיְ[דַ][בֵּ][ר]|and he spoke; [דָּ][בָ][ר]|a word / thing; [דְּ][בָ][רִ]ים|words; [דִּ][בַּ][רְ]תָּ|you spoke; מִ[דְ][בָּ][ר]|a desert'],
    ['מלך', 'מ־ל־ך', 'to rule / king', '', '[מֶ][לֶ][ךְ]|a king; [מָ][לַ][ךְ]|he ruled; [מַ][לְ][כָּ]ה|a queen; [מַ][לְ][כ]וּת|a kingdom; [מְ][לָ][כִ]ים|kings'],
    ['זרע', 'ז־ר־ע', 'to sow / seed', 'זרוע', '[זֶ][רַ][ע]|a seed; [זָ][רַ][ע]|he sowed; וַיִּ[זְ][רַ][ע]|and he sowed; [זְ][רֹ][עַ]|an arm'],
    ['קבר', 'ק־ב־ר', 'to bury', '', '[קָ][בַ][ר]|he buried; [קֶ][בֶ][ר]|a grave; וַיִּ[קָּ][בֵ][ר]|and he was buried; [קְ][בֻ][רָ]ה|a burial'],
    ['חלם', 'ח־ל־ם', 'to dream', 'חלומ', '[חָ][לַ][ם]|he dreamed; [חֲ][ל]וֹ[ם]|a dream; וַיַּ[חֲ][לֹ][ם]|and he dreamed'],
    ['חנה', 'ח־נ־ה', 'to camp', 'מחנה', '[חָ][נָ][ה]|he camped; מַ[חֲ][נֶ][ה]|a camp; וַיַּ[חֲ][נ]וּ|and they camped'],
    ['היה', 'ה־י־ה', 'to be', '', '[הָ][יָ][ה]|it was; וַיְ[הִ][י]|and it was; [הָ][יְ]תָה|she was; וַתְּ[הִ][י]|and she was; יִ[הְ][יֶ][ה]|it will be'],
    ['ירא', 'י־ר־א', 'to fear', '', '[יָ][רֵ][א]|he feared; וַיִּ[י][רָ][א]|and he was afraid; [יִ][רְ][אָ]ה|fear; תִּ[י][רָ][א]|do not fear; מוֹ[רָ][א]|awe'],
    // More roots (from the Chumash Vocab lists)
    ['גנב', 'ג־נ־ב', 'to steal', '', '[גָּ][נַ][ב]|he stole; וַתִּ[גְ][נֹ][ב]|and she stole; תִּ[גְ][נֹ][ב]|you will steal; הַ[גַּ][נָּ][ב]|the thief'],
    ['הרג', 'ה־ר־ג', 'to kill', '', '[הָ][רַ][ג]|he killed; וַיַּ[הַ][רְ][ג]הוּ|and he killed him; לְ[הָ][רְ][גֶ]ךָ|to kill you'],
    ['חרה', 'ח־ר־ה', 'to be angry', '', 'וַיִּ[חַ][ר]|and he was angry; [חֲ][ר]וֹן|anger; יִ[חַ][ר]|he will be angry'],
    ['זרק', 'ז־ר־ק', 'to throw / sprinkle', '', 'וַיִּ[זְ][רֹ][ק]|and he threw; וּ[זְ][רָ][ק]וֹ|and he shall throw it; מִ[זְ][רָ][קֹ]תָיו|his basins'],
    ['חגר', 'ח־ג־ר', 'to gird', '', 'וַיַּ[חְ][גֹּ][ר]|and he girded; וְ[חָ][גַ][ר]תָּ|and you shall gird; [חֲ][גֻ][רִ]ים|girded'],
    ['חמל', 'ח־מ־ל', 'to have pity', '', 'וַתַּ[חְ][מֹ][ל]|and she took pity; תַ[חְ][מֹ][ל]|you will pity; בְּ[חֶ][מְ][לַ]ת|in the mercy of'],
    ['חפץ', 'ח־פ־ץ', 'to want', '', '[חָ][פֵ][ץ]|he wanted; [חָ][פַ][צְ]תָּ|you wanted; יַ[חְ][פֹּ][ץ]|he will want'],
    ['חרב', 'ח־ר־ב', 'to dry up / destroy / sword', '', '[חֶ][רֶ][ב]|a sword; [חָ][רְ][ב]וּ|they dried up; לֶ[חָ][רָ][בָ]ה|to dry land'],
    ['חרד', 'ח־ר־ד', 'to tremble', '', 'וַיֶּ[חֱ][רַ][ד]|and he trembled; [חֲ][רָ][דָ]ה|trembling; וַיֶּ[חֶ][רְ][ד]וּ|and they trembled'],
    ['חרש', 'ח־ר־ש', 'to plow / be silent / craftsman החרש', '', 'תַ[חֲ][רֹ][שׁ]|you will plow; [חָ][רָ][שׁ]|a craftsman; בַּ[חֲ][רֹ][שֶׁ]ת|in craftsmanship; וְהֶ[חֱ][רִ]י[שׁ]|and he kept quiet'],
    ['חתם', 'ח־ת־ם', 'to seal', '', '[חֹ][תָ][מְ]ךָ|your seal; [ח]וֹ[תָ][ם]|a seal; [חָ][ת]וּ[ם]|sealed'],
    ['יצק', 'י־צ־ק', 'to pour', '', 'וְ[יָ][צַ][ק]תָּ|and you shall pour; וַ[יִּ][צֹּ][ק]|and he poured; וְ[יָ][צַ][ק]|and he shall pour'],
    ['יצר', 'י־צ־ר', 'to form', '', 'וַיִּ[י][צֶ][ר]|and He formed; [יֵ][צֶ][ר]|an inclination; וַיִּ[צֶ][ר]|and He formed'],
    ['יגע', 'י־ג־ע', 'to be weary', '', '[יְ][גִ]י[עַ]|labor; וְ[יָ][גֵ][עַ]|and weary; [יְ][גִ]י[עֲ]ךָ|your toil'],
    ['יסר', 'י־ס־ר', 'to discipline', '', 'לְ[יַ][סְּ][רֶ]ךָּ|to discipline you; וְ[יִ][סְּ][ר]וּ|and they will discipline; מוּ[סַ][ר]|discipline'],
    ['כרת', 'כ־ר־ת', 'to cut', '', '[כָּ][רַ][ת]|he cut; וַיִּ[כְ][רְ][ת]וּ|and they cut (a covenant); [כְּ][ר]וּ[ת]|cut off'],
    ['כבס', 'כ־ב־ס', 'to wash clothes', '', '[כִּ][בֵּ][ס]|he washed; וְ[כִ][בְּ][ס]וּ|and they washed; וְ[כִ][בֶּ][ס]|and he shall wash'],
    ['כרע', 'כ־ר־ע', 'to kneel / leg', '', '[כָּ][רַ][ע]|he knelt; [כְּ][רָ][עָ]יו|its legs; [כְּ][רָ][עַ]יִם|legs'],
    ['כנף', 'כ־נ־ף', 'wing / corner', '', '[כָּ][נָ][ף]|a wing; [כַּ][נְ][פֵ]י|wings of; [כַּ][נְ][פ]וֹת|corners'],
    ['כתף', 'כ־ת־ף', 'shoulder', '', '[כָּ][תֵ][ף]|a shoulder; [כִּ][תְ][פֹ]ת|shoulders of; [כְּ][תֵ][פֹ]תָיו|his shoulders'],
    ['לכד', 'ל־כ־ד', 'to capture', '', 'וַיִּ[לְ][כְּ][ד]וּ|and they captured; וַיִּ[לְ][כֹּ][ד]|and he captured; וַיִּ[לְ][כְּ][ד]וּהָ|and they captured it'],
    ['לקט', 'ל־ק־ט', 'to gather', '', 'וַיִּ[לְ][קְ][ט]וּ|and they gathered; [לִ][קְ][ט]וּ|gather!; [לֶ][קֶ][ט]|gleanings; וְ[לָ][קְ][ט]וּ|and they will gather'],
    ['מאס', 'מ־א־ס', 'to reject', '', 'תִּ[מְ][אָ][ס]וּ|you reject; [מָ][אֲ][ס]וּ|they rejected; [מְ][אַ][סְ]תֶּם|you rejected'],
    ['מדד', 'מ־ד־ד', 'to measure מדה', '', 'וַיָּ[מֹ][דּ]וּ|and they measured; בַּ[מִּ][דָּ]ה|in the measure; וּ[מָ][דְ][דּ]וּ|and they shall measure'],
    ['משח', 'מ־ש־ח', 'to anoint', '', 'וּ[מָ][שַׁ][ח]תָּ|and you shall anoint; וַיִּ[מְ][שַׁ][ח]|and he anointed; הַ[מִּ][שְׁ][חָ]ה|the anointing; הַ[מָּ][שִׁ]י[חַ]|the anointed'],
    ['משל', 'מ־ש־ל', 'to rule', '', 'וְלִ[מְ][שֹׁ][ל]|and to rule; יִ[מְ][שָׁ][ל]|he will rule; הַ[מֹּ][שֵׁ][ל]|the one who rules'],
    ['מחה', 'מ־ח־ה', 'to erase', '', 'אֶ[מְ][חֶ][ה]|I will erase; [מָ][חֹ][ה]|erasing; [מְ][חֵ]נִי|erase me'],
    ['מעל', 'מ־ע־ל', 'to be unfaithful', '', 'תִּ[מְ][עֹ][ל]|you commit a trespass; [מַ][עַ][ל]|a trespass; וּ[מָ][עֲ][לָ]ה|and she was unfaithful'],
    ['משך', 'מ־ש־ך', 'to pull', '', 'וַיִּ[מְ][שְׁ][כ]וּ|and they pulled; בִּ[מְ][שֹׁ][ךְ]|when it is drawn out; [מִ][שְׁ][כ]וּ|draw!'],
    ['נטה', 'נ־ט־ה', 'to stretch / turn', 'מטה', '[נְ][טֵ][ה]|stretch!; [נְ][ט]וּ[יָ]ה|stretched; [נִ][טָּ][י]וּ|they are stretched; מַ[טֶּ][ה]|a staff; מִ[טָּ][ה]|a bed'],
    ['נגע', 'נ־ג־ע', 'to touch / plague', '', 'וַיִּ[גַּ][ע]|and he touched; [נֶ][גַ][ע]|a plague; הַ[נֹּ][גֵ][עַ]|the one who touches; לִ[נְ][גֹּ][עַ]|to touch'],
    ['נהג', 'נ־ה־ג', 'to lead', '', 'וַיִּ[נְ][הַ][ג]|and he led; וַתְּ[נַ][הֵ][ג]|and you led; וַיְ[נַ][הֲ][גֵ]הוּ|and he drove it'],
    ['נטש', 'נ־ט־ש', 'to abandon', '', '[נְ][טַ][שְׁ]תַּנִי|you abandoned me; וּ[נְ][טַ][שְׁ]תָּהּ|and you shall leave it; וַיִּ[טֹּ][שׁ]|and he spread'],
    ['נסך', 'נ־ס־ך', 'to pour a libation', '', '[נֵ][סֶ][ךְ]|a libation; תִ[סְּ][כ]וּ|you will pour; יֻ[סַּ][ךְ]|is poured'],
    ['נתץ', 'נ־ת־ץ', 'to tear down', '', 'וּ[נְ][תַ][צְ]תֶּם|and you shall tear down; [תִּ][תֹּ][צ]וּן|you shall tear down; יֻ[תָּ][ץ]|shall be broken'],
    ['סתר', 'ס־ת־ר', 'to hide', '', 'אֶ[סָּ][תֵ][ר]|I will be hidden; וַיַּ[סְ][תֵּ][ר]|and he hid; וְהִ[סְ][תַּ][רְ]תִּי|and I will hide'],
    ['סלח', 'ס־ל־ח', 'to forgive', '', '[סְ][לַ][ח]|forgive!; [סָ][לַ][חְ]תִּי|I forgave; וְ[סָ][לַ][ח]תָּ|and you shall forgive'],
    ['סמך', 'ס־מ־ך', 'to lean on', '', 'וְ[סָ][מַ][ךְ]|and he shall lean; וְ[סָ][מְ][כ]וּ|and they shall lean; [סְ][מַ][כְ]תִּיו|I sustained him'],
    ['ספד', 'ס־פ־ד', 'to mourn', '', 'לִ[סְ][פֹּ][ד]|to mourn; מִ[סְ][פֵּ][ד]|a lament; וַיִּ[סְ][פְּ][ד]וּ|and they mourned'],
    ['עזר', 'ע־ז־ר', 'to help', '', '[עֵ][זֶ][ר]|a helper; וְיַ[עְ][זְ][רֶ]ךָּ|and He will help you; בְּ[עֶ][זְ][רִ]י|my help'],
    ['ערך', 'ע־ר־ך', 'to arrange / value', '', 'וַיַּ[עֲ][רֹ][ךְ]|and he arranged; וְ[עָ][רַ][כ]תָּ|and you shall arrange; [עֶ][רְ][כְּ]ךָ|your valuation'],
    ['עצר', 'ע־צ־ר', 'to hold back', '', '[עֲ][צָ][רַ]נִי|He held me back; וְ[עָ][צַ][ר]|and He will hold back; וַתֵּ[עָ][צַ][ר]|and it was stopped'],
    ['ערב', 'ע־ר־ב', 'to guarantee / mix / evening', '', 'אֶ[עֶ][רְ][בֶ]נּוּ|I will guarantee him; [עֶ][רֶ][ב]|evening; [עֵ][רֶ][ב]|a mixed crowd'],
    ['פלא', 'פ־ל־א', 'to be wonderful', '', '[פֶּ][לֶ][א]|a wonder; הֲיִ[פָּ][לֵ][א]|is it too wondrous; נִ[פְ][לָ][אֹ]ת|wonders'],
    ['פעל', 'פ־ע־ל', 'to do / make', '', '[פָּ][עַ][לְ]תָּ|You made; [פָּ][עַ][ל]|He did; [פֹּ][עַ][ל]|the work of'],
    ['פרד', 'פ־ר־ד', 'to separate', '', 'יִ[פָּ][רֵ][ד]|it separates; הִ[פָּ][רֶ][ד]|separate!; יִ[פָּ][רֵ][ד]וּ|they will separate'],
    ['פגע', 'פ־ג־ע', 'to meet / pray', '', 'וַיִּ[פְ][גַּ][ע]|and he met; וַיִּ[פְ][גְּ][ע]וּ|and they met; תִ[פְ][גַּ][ע]|you will come upon'],
    ['פחד', 'פ־ח־ד', 'to fear', '', 'וּ[פָ][חַ][ד]תָּ|and you will fear; [פַּ][חַ][ד]|fear; מִ[פַּ][חַ][ד]|from fear of'],
    ['פרח', 'פ־ר־ח', 'to blossom', '', '[פָּ][רַ][ח]|it blossomed; תִּ[פְ][רַ][ח]|it will break out; [פֹּ][רֵ][חַ]|breaking out'],
    ['פרץ', 'פ־ר־ץ', 'to break through', '', 'וּ[פָ][רַ][צְ]תָּ|and you will spread out; [פֶּ][רֶ][ץ]|a breach; יִ[פְ][רֹ][ץ]|He will break out'],
    ['פשט', 'פ־ש־ט', 'to take off / strip', '', 'וּ[פָ][שַׁ][ט]|and he shall take off; וַיַּ[פְ][שִׁ]י[ט]וּ|and they stripped; וְהִ[פְ][שִׁ]י[ט]|and he shall skin'],
    ['צמח', 'צ־מ־ח', 'to sprout', '', 'יִ[צְ][מַ][ח]|it will sprout; וַיַּ[צְ][מַ][ח]|and He caused to sprout; [צֶ][מַ][ח]|a plant'],
    ['צפן', 'צ־פ־ן', 'to hide / north', 'צפון', 'וַתִּ[צְ][פְּ][נֵ]הוּ|and she hid him; הַ[צְּ][פִ]י[נ]וֹ|to hide him; [צָ][פ]וֹ[ן]|north'],
    ['קרע', 'ק־ר־ע', 'to tear', '', 'וַיִּ[קְ][רַ][ע]|and he tore; וַיִּ[קְ][רְ][ע]וּ|and they tore; וְ[קָ][רַ][ע]|and he shall tear'],
    ['קוה', 'ק־ו־ה', 'to hope / gather', '', '[קִ][וִּ][י]תִי|I hoped; [יִ][קָּ][ו]וּ|let them gather; מִ[קְ][וֵ][ה]|a gathering of'],
    ['קצף', 'ק־צ־ף', 'to be angry', '', 'וַיִּ[קְ][צֹ][ף]|and he was angry; [קָ][צַ][ף]|he was angry; [קֶ][צֶ][ף]|wrath'],
    ['קצר', 'ק־צ־ר', 'to harvest', 'קציר', 'וּ[קְ][צַ][ר]תֶּם|and you shall harvest; [קָ][צִ]י[ר]|harvest; בְּ[קֻ][צְ][ר]כֶם|when you harvest'],
    ['קשר', 'ק־ש־ר', 'to tie', '', 'וַתִּ[קְ][שֹׁ][ר]|and she tied; וּ[קְ][שַׁ][ר]תָּם|and you shall tie them; [קְ][שׁ]וּ[רָ]ה|tied'],
    ['קצה', 'ק־צ־ה', 'end / edge', 'קצ', '[קָ][צֶ][ה]|an edge; [קֵ][ץ]|an end; מִ[קְ][צֵ][ה]|from the end of'],
    ['רדף', 'ר־ד־ף', 'to chase', '', 'וַיִּ[רְ][דֹּ][ף]|and he chased; וְ[רָ][דַ][ף]|and he will chase; וּ[רְ][דַ][פְ]תֶּם|and you will chase'],
    ['רחץ', 'ר־ח־ץ', 'to wash', '', 'וּ[רְ][חֲ][צ]וּ|and wash; לִ[רְ][חֹ][ץ]|to wash; וַיִּ[רְ][חַ][ץ]|and he washed'],
    ['רכב', 'ר־כ־ב', 'to ride', '', 'וַתִּ[רְ][כַּ][בְ]נָה|and they rode; מִ[רְ][כֶּ][בֶ]ת|a chariot; [רִ][כְ][בּ]וֹ|his chariot'],
    ['רפא', 'ר־פ־א', 'to heal', '', 'וַיִּ[רְ][פָּ][א]|and He healed; [רֹ][פְ][אֶ]ךָ|your healer; [רְ][פָ][א]|heal!'],
    ['רצה', 'ר־צ־ה', 'to want / accept', 'רצונ', 'וְנִ[רְ][צָ]ה|and it will be accepted; תִּ[רְ][צֶ][ה]|it will make up; יֵ[רָ][צֶ][ה]|it will be accepted; לִ[רְ][צֹ]נוֹ|for his favor'],
    ['רצח', 'ר־צ־ח', 'to murder', '', 'תִ[רְ][צָ][ח]|you will murder; הָ[רֹ][צֵ][חַ]|the murderer; וְ[רָ][צַ][ח]|and he murders'],
    ['שכח', 'ש־כ־ח', 'to forget', '', 'וְ[שָׁ][כַ][ח]|and he will forget; תִּ[שְׁ][כַּ][ח]|you will forget; [שָׁ][כֹ][חַ]|forgetting'],
    ['שכן', 'ש־כ־ן', 'to dwell', '', 'וְ[שָׁ][כַ][נ]תִּי|and I will dwell; הַמִּ[שְׁ][כָּ][ן]|the Tabernacle; [שָׁ][כֵ][ן]|a neighbor; וְיִ[שְׁ][כֹּ][ן]|and he will dwell'],
    ['שלך', 'ש־ל־ך', 'to throw', 'השליכ', 'וַתַּ[שְׁ][לֵ][ךְ]|and she threw; הַ[שְׁ][לִ]י[כ]וּ|throw!; וַיַּ[שְׁ][לִ][כֵ]הוּ|and he threw it'],
    ['שפך', 'ש־פ־ך', 'to pour out', '', '[שֹׁ][פֵ][ךְ]|one who spills; תִּ[שְׁ][פְּ][כ]וּ|you will spill; וְ[שָׁ][פַ][כְ]תָּ|and you shall pour'],
    ['שבה', 'ש־ב־ה', 'to take captive', '', 'נִ[שְׁ][בָּ][ה]|was captured; וַיִּ[שְׁ][בּ]וּ|and they captured; [שֶׁ][בִ]י|captivity'],
    ['שטף', 'ש־ט־ף', 'to rinse', '', '[שָׁ][טַ][ף]|he rinsed; וְ[שֻׁ][טַּ][ף]|and it shall be rinsed; יִ[שָּׁ][טֵ][ף]|it shall be rinsed'],
    ['שער', 'ש־ע־ר', 'gate', '', '[שַׁ][עַ][ר]|a gate; [שַׁ][עֲ][רֵ]י|gates of; בִּ[שְׁ][עָ][רֶ]יךָ|in your gates'],
    ['שׂער', 'ש־ע־ר', 'hair', '', '[שֵׂ][עָ][ר]|hair; [שְׂ][עַ][ר]|hair of; [שָׂ][עִ]י[ר]|hairy'],
    ['תפשׂ', 'ת־פ־ש', 'to grab', '', 'וַיִּ[תְ][פְּ][שֵׂ]הוּ|and she grabbed him; [תֹּ][פֵ][שׂ]|one who grasps; וָאֶ[תְ][פֹּ][שׂ]|and I grabbed'],
    ['תלה', 'ת־ל־ה', 'to hang', '', 'וְ[תָ][לָ][ה]|and he will hang; [תָּ][לָ][ה]|he hung; וְ[תָ][לִ][י]תָ|and you shall hang'],
    ['תעה', 'ת־ע־ה', 'to wander', '', 'וַתֵּ[תַ][ע]|and she wandered; [תֹ][עֶ][ה]|wandering; [תֹּ][עֶ][ה]|straying'],
    ['בחר', 'ב־ח־ר', 'to choose', '', '[בָּ][חַ][ר]|He chose; [בְּ][חַ][ר]|choose!; וּ[בָ][חַ][ר]תָּ|and you shall choose'],
    ['בלל', 'ב־ל־ל', 'to mix / confuse בתולה', '', 'וְנָ[בְ][לָ]ה|let us confuse; [בָּ][לַ][ל]|He confused; [בְּ][ל]וּ[לָ]ה|mixed'],
    ['בלע', 'ב־ל־ע', 'to swallow', '', 'וַיִּ[בְ][לַ][ע]|and it swallowed; תִּ[בְ][לָ][עֵ]מוֹ|it swallowed them; וּ[בָ][לְ][עָ]ה|and it will swallow'],
    ['בער', 'ב־ע־ר', 'to burn', '', '[בֹּ][עֵ][ר]|burning; [בָּ][עֲ][רָ]ה|it burned; וּ[בִ][עֵ][ר]|and he shall burn'],
    ['בצר', 'ב־צ־ר', 'to pick grapes', '', 'תִ[בְ][צֹ][ר]|you will pick grapes; תִ[בְ][צְ][ר]וּ|you will pick grapes; [בָּ][צִ]י[ר]|grape harvest'],
    ['בקע', 'ב־ק־ע', 'to split', '', 'נִ[בְ][קְ][ע]וּ|they were split; וַיְ[בַ][קַּ][ע]|and he split; וּ[בְ][קָ][עֵ]הוּ|and split it'],
    ['דבק', 'ד־ב־ק', 'to cling', '', 'וְ[דָ][בַ][ק]|and he shall cling; וַתִּ[דְ][בַּ][ק]|and she clung; תִּ[דְ][בָּ][ק]|you shall cling'],
    ['גלה', 'ג־ל־ה', 'to reveal / go into exile', '', 'נִ[גְ][ל]וּ|they were revealed; לְ[גַ][לּ]וֹת|to uncover; תִּ[גָּ][לֶ][ה]|will be exposed'],
    ['גמל', 'ג־מ־ל', 'to repay / wean', '', 'וַיִּ[גָּ][מַ][ל]|and he was weaned; יִ[גְ][מְ][לֵ]נוּ|he will repay us; [גְּ][מָ][ל]וּךָ|they repaid you'],
    ['גבה', 'ג־ב־ה', 'to be high גבוה', '', '[גְּ][בֹ][הָ]ה|high; [גְּ][בֹ][הִ]ים|high ones; [גְּ][בֹ][הוֹ]ת|high ones (fem)'],
    ['גבר', 'ג־ב־ר', 'to be strong', 'גבור', '[גִּ][בֹּ][ר]|a mighty one; וַיִּ[גְ][בְּ][ר]וּ|and they overpowered; הַ[גִּ][בֹּ][רִ]ים|the heroes'],
    ['אבד', 'א־ב־ד', 'to be lost', '', '[אָ][בַ][ד]|he was lost; [אֲ][בֵ][דָ]ה|a lost item; [אֹ][בֵ][ד]|perishing'],
    ['אבה', 'א־ב־ה', 'to be willing', '', '[אָ][בָ][ה]|he agreed; [אֲ][בִ][י]תֶם|you agreed; תֹ[א][בֶ][ה]|you will agree'],
    ['אחז', 'א־ח־ז', 'to hold', '', 'נֶ[אֱ][חַ][ז]|was caught; [אֹ][חֶ][זֶ]ת|holding; [אֲ][חֻ][זָּ]ה|a holding; [אָ][חַ][ז]|he held'],
    ['אסר', 'א־ס־ר', 'to tie / bind', '', 'וַיֶּ[אֱ][סֹ][ר]|and he tied; [אֹ][סְ][רִ]י|tying; לֶ[אְ][סֹ][ר]|to bind'],
    ['אפה', 'א־פ־ה', 'to bake', '', '[אָ][פָ][ה]|he baked; הָ[אֹ][פֶ][ה]|the baker; וַיֹּ[א][פ]וּ|and they baked'],
    ['אור', 'א־ו־ר', 'light', '', '[א]וֹ[ר]|light; לְהָ[אִ]י[ר]|to light up; מְ[אֹ][רֹ]ת|lights'],
    ['ארר', 'א־ר־ר', 'to curse אדיר', 'ארור', '[אָ][ר]וּ[ר]|cursed; [אָ][אֹ][ר]|I will curse; [אָ][רָ][ה]|a curse'],
    ['אמה', 'א־מ־ה', 'maidservant', '', '[אָ][מָ][ה]|a maidservant; [אֲ][מָ]תָהּ|her maid; [אַ][מְ][הֹ]ת|maidservants'],
    ['אלה', 'א־ל־ה', 'oath / curse', '', '[אָ][לָ][ה]|an oath; מֵ[אָ][לָ]תִי|from my oath; הָ[אָ][לָ][ה]|the curse'],
    ['בכה', 'ב־כ־ה', 'to cry', '', 'וַיֵּ[בְ][ךְּ]|and he cried; וַיִּ[בְ][כּ]וּ|and they cried; [בֹּ][כִ]ים|crying'],
    ['ברח', 'ב־ר־ח', 'to run away', '', '[בָּ][רַ][ח]|he fled; וַתִּ[בְ][רַ][ח]|and she fled; [בָּ][רְ][חֲ]ךָ|your fleeing'],
    ['גאל', 'ג־א־ל', 'to redeem', '', 'הַ[גֹּ][אֵ][ל]|the redeemer; וְ[גָ][אַ][ל]תִּי|and I will redeem; [גָּ][אַ][לְ]תָּ|You redeemed; [גְּ][אֻ][לָּ]ה|redemption'],
    ['גרש', 'ג־ר־ש', 'to drive out', '', 'וַיְ[גָ][רֶ][שׁ]|and He drove out; [גָּ][רֵ][שׁ]|drive out!; אֲ[גָ][רְ][שֶׁ]נּוּ|I will drive him out'],
    ['זבח', 'ז־ב־ח', 'to sacrifice', 'מזבח', 'וַיִּ[זְ][בַּ][ח]|and he sacrificed; [זֶ][בַ][ח]|a sacrifice; מִ[זְ][בֵּ][חַ]|an altar; וְ[זָ][בַ][ח]תָּ|and you shall sacrifice'],
    ['זרח', 'ז־ר־ח', 'to shine', '', 'וַיִּ[זְ][רַ][ח]|and it shone; [זָ][רְ][חָ]ה|it shone; מִ[זְ][רָ][חָ]ה|eastward'],
    ['חבר', 'ח־ב־ר', 'to join / friend', '', 'וְ[חִ][בַּ][ר]תָּ|and you shall join; [חֹ][בֶ][רֶ]ת|joining; [חֹ][בְ][רֹ]ת|joined pieces'],
    ['חדר', 'ח־ד־ר', 'room', '', '[חֶ][דֶ][ר]|a room; בַּ[חֲ][דַ][ר]|in the room of; מֵ[חֲ][דָ][רִ]ים|from the rooms'],
    ['חדש', 'ח־ד־ש', 'new / month חודש', '', '[חֹ][דֶ][שׁ]|a month; [חָ][דָ][שׁ]|new; [חֲ][דָ][שָׁ]ה|new (fem); [חָ][דְ][שֵׁ]יכֶם|your months'],
    ['חצר', 'ח־צ־ר', 'yard / courtyard', '', '[חָ][צֵ][ר]|a yard; [חֲ][צַ][ר]|the courtyard of; [חֲ][צֵ][רִ]ים|villages'],
    ['חוץ', 'ח־ו־ץ', 'outside', '', '[ח]וּ[ץ]|outside; הַ[ח]וּ[צָ]ה|outside; מִ[ח]וּ[ץ]|from outside'],
    ['חצי', 'ח־צ־י', 'half / divide', '', '[חֲ][צִ][י]|half of; מַ[חֲ][צִ][י]ת|half; וְ[חָ][צִ][י]תָ|and you shall divide'],
    ['חלה', 'ח־ל־ה', 'to be sick', 'חולה', '[חֹ][לֶ][ה]|sick; מַ[חֲ][לָ][ה]|an illness; וַ[חֲ][לָ]יִים|and illnesses'],
    ['חכם', 'ח־כ־ם', 'to be wise', '', '[חָ][כָ][ם]|wise; [חֲ][כָ][מִ]ים|wise ones; [חָ][כְ][מַ]תְכֶם|your wisdom'],
    ['חלב', 'ח־ל־ב', 'milk / fat', '', '[חָ][לָ][ב]|milk; [חֵ][לֶ][ב]|fat; מֵ[חֶ][לְ][בֵ]הֶן|from their fat'],
    ['חנן', 'ח־נ־ן', 'grace / favor', 'חנ חנמ', '[חֵ][ן]|favor; [חָ][נַ][ן]|He graced; וְ[חַ][נֹּ]תִי|and I will be gracious; [חִ][נָּ]ם|for free'],
    ['חסד', 'ח־ס־ד', 'kindness', '', '[חֶ][סֶ][ד]|kindness; [חַ][סְ][דּ]וֹ|His kindness; [חַ][סְ][דֵּ]ךְ|your kindness'],
    ['חזק', 'ח־ז־ק', 'to be strong', '', '[חָ][זָ][ק]|strong; [חִ][זְ][ק]וּ|be strong!; וַיְ[חַ][זֵּ][ק]|and He strengthened; [חֹ][זֶ][ק]|strength'],
    ['חטה', 'ח־ט־ה', 'wheat', '', '[חִ][טָּ]ה|wheat; [חִ][טִּ]ים|wheats; [חִ][טֵּ]י|wheat of'],
    ['חיל', 'ח־י־ל', 'army / strength', '', '[חַ][י][ל]|strength; [חֵ][י]לָם|their wealth; [חִ][י][ל]|trembling'],
    ['חלל', 'ח־ל־ל', 'to desecrate / begin', 'תחלה', 'תְ[חַ][לְּ][ל]וּ|you will desecrate; מְ[חַ][לְ][לֶ]יהָ|those who desecrate it; [חָ][לָ][ל]|slain; הֵ[חֵ][ל]|he began'],
    ['חפש', 'ח־פ־ש', 'free', 'חפשי', '[חָ][פְ][שִׁ]י|free; [חֻ][פְּ][שָׁ]ה|freed; לַ[חָ][פְ][שִׁ]י|to freedom'],
    ['חשב', 'ח־ש־ב', 'to think', '', '[חֲ][שַׁ][בְ]תֶּם|you thought; וַיַּ[חְ][שְׁ][בֶ]הָ|and he considered it; מַ[חֲ][שָׁ][בֹ]ת|thoughts'],
    ['חשך', 'ח־ש־ך', 'darkness', '', '[חֹ][שֶׁ][ךְ]|darkness; וַתֶּ[חְ][שַׁ][ךְ]|and it became dark; בַּ[חֹ][שֶׁ][ךְ]|in the darkness'],
    ['חשׂך', 'ח־ש־ך', 'to hold back', '', '[חָ][שַׂ][כְ]תָּ|you held back; וָאֶ[חְ][שֹׂ][ךְ]|and I held back; [חֹ][שֵׂ][ךְ]|holding back'],
    ['טהר', 'ט־ה־ר', 'to be pure', 'טהור', '[טָ][ה]וֹ[ר]|pure; וְ[טִ][הֲ][ר]וֹ|and he shall declare him pure; לָ[טֹ][הַ][ר]|for purity'],
    ['טרף', 'ט־ר־ף', 'to tear', '', '[טָ][רֹ][ף]|torn; יִ[טְ][רָ][ף]|he will tear; [טֶ][רֶ][ף]|prey'],
    ['יחד', 'י־ח־ד', 'together / only one', 'יחיד יחדיו', '[יַ][חְ][דָּ]ו|together; [יְ][חִ]י[דְ]ךָ|your only one; [יַ][חְ][דּ]וֹ|together'],
    ['ירך', 'י־ר־ך', 'thigh', '', '[יָ][רֵ][ךְ]|thigh; [יְ][רֵ][כ]וֹ|his thigh; [יְ][רֵ][כַ]יִם|thighs'],
    ['ישן', 'י־ש־ן', 'to sleep / old', '', 'וַיִּ[י][שָׁ][ן]|and he slept; [יָ][שָׁ][ן]|old; נוֹ[שָׁ][ן]|very old'],
    ['ישר', 'י־ש־ר', 'straight / right', '', '[יָ][שָׁ][ר]|straight; הַ[יָּ][שָׁ][ר]|the right; [יְ][שָׁ][רִ]ים|upright ones'],
    ['יתם', 'י־ת־ם', 'orphan יתומ', '', '[יָ][ת]וֹ[ם]|an orphan; הַ[יָּ][ת]וֹ[ם]|the orphan; [יְ][תֹ][מִ]ים|orphans'],
    ['כבד', 'כ־ב־ד', 'to be heavy / honor', 'כבוד', '[כָּ][בֵ][ד]|heavy; [כַּ][בֵּ][ד]|honor!; [כָּ][ב]וֹ[ד]|honor; וַיִּ[כְ][בַּ][ד]|and it became heavy'],
    ['כבשׂ', 'כ־ב־ש', 'lamb / to conquer', '', '[כֶּ][בֶ][שׂ]|a lamb; [כְּ][בָ][שִׂ]ים|lambs; [כִּ][בְ][שֻׁ]הָ|conquer it'],
    ['כלה', 'כ־ל־ה', 'to finish', '', 'וַיְ[כֻ][לּ]וּ|and they were finished; וַ[יְ][כַ][ל]|and He finished; וַתֵּ[כֶ][ל]|and it was finished; וַאֲ[כַ][לֵּ]ם|and I will consume them'],
    ['כלא', 'כ־ל־א', 'to hold back / mixed', 'כלאימ', '[כִּ][לְ][אַ]יִם|mixed kinds; וַיִּ[כָּ][לֵ][א]|and it was held back; [כְּ][לָ][אֵ]ם|stop them'],
    ['כסה', 'כ־ס־ה', 'to cover', '', 'וַ[יְ][כַ][סּ]וּ|and they covered; וְ[כִ][סָּ][ה]|and he shall cover; מְ[כַ][סֶּ][ה]|covering'],
    ['כסא', 'כ־ס־א', 'chair / throne', '', '[כִּ][סֵּ][א]|a throne; [כִּ][סְ][א]וֹ|his throne; הַ[כִּ][סֵּ][א]|the throne'],
    ['כרם', 'כ־ר־ם', 'vineyard', '', '[כֶּ][רֶ][ם]|a vineyard; [כַּ][רְ][מְ]ךָ|your vineyard; [כְּ][רָ][מִ]ים|vineyards'],
    ['כתנ', 'כ־ת־נ', 'shirt', 'כתונת', '[כֻּ][תֹּ][נֶ]ת|a shirt; [כֻּ][תָּ][נְ]תּוֹ|his shirt; [כֻּ][תֳּ][נֹ]ת|shirts'],
    ['לבן', 'ל־ב־ן', 'white / bricks', 'לבנימ', '[לָ][בָ][ן]|white; [לְ][בֵ][נִ]ים|bricks; לִ[לְ][בֹּ][ן]|to make bricks'],
    ['למד', 'ל־מ־ד', 'to learn', '', 'וּ[לְ][מַ][דְ]תֶּם|and you shall learn; יִ[לְ][מְ][ד]וּן|they will learn; [מְ][לַ][מֵּ][ד]|teaching'],
    ['לשן', 'ל־ש־ן', 'tongue', 'לשון', '[לָ][שׁ]וֹ[ן]|tongue; [לְ][שֹׁ][נ]וֹ|his tongue; [לְ][שֹׁ][נֹ]תָם|their tongues'],
    ['מחר', 'מ־ח־ר', 'tomorrow', '', '[מָ][חָ][ר]|tomorrow; לְ[מָ][חָ][ר]|until tomorrow; מִמָּ[חֳ][רָ]ת|the next day'],
    ['מלא', 'מ־ל־א', 'to fill / full', '', '[מָ][לֵ][א]|full; [מָ][לְ][אָ]ה|it was filled; וּ[מִ][לְ][א]וּ|and fill!'],
    ['מלח', 'מ־ל־ח', 'salt', '', '[מֶ][לַ][ח]|salt; תִּ[מְ][לָ][ח]|you shall salt; מְ[מֻ][לָּ][ח]|salted'],
    ['צרע', 'צ־ר־ע', 'leprosy', 'מצורע', 'הַמְ[צֹ][רָ][ע]|the leper; [צָ][רַ][עַ]ת|leprosy; [צָ][ר]וּ[עַ]|a leper'],
    ['נחל', 'נ־ח־ל', 'stream / inheritance', 'נחלה', '[נַ][חַ][ל]|a stream; [נַ][חֲ][לָ]ה|an inheritance; יִ[נְ][חָ][ל]וּ|they will inherit'],
    ['נחש', 'נ־ח־ש', 'snake / copper', 'נחשת', '[נָ][חָ][שׁ]|a snake; [נְ][חָ][שִׁ]ים|snakes; [נְ][חֹ][שֶׁ]ת|copper'],
    ['נשר', 'נ־ש־ר', 'eagle', '', '[נֶ][שֶׁ][ר]|an eagle; [נְ][שָׁ][רִ]ים|eagles; כְּ[נֶ][שֶׁ][ר]|like an eagle'],
    ['סכך', 'ס־כ־ך', 'booth', 'סוכה', '[סֻ][כָּ]ה|a booth; בַּ[סֻּ][כֹּ]ת|in booths; [סֻ][כֹּ]ת|booths'],
    ['סוס', 'ס־ו־ס', 'horse', '', '[ס]וּ[ס]|a horse; [ס]וּ[סִ]ים|horses; [ס]וּ[סָ]יו|his horses'],
    ['עגל', 'ע־ג־ל', 'calf', 'עגלה', '[עֵ][גֶ][ל]|a calf; [עֶ][גְ][לָ]ה|a heifer; [עֲ][גָ][ל]וֹת|wagons'],
    ['ענן', 'ע־נ־ן', 'cloud', '', '[עָ][נָ][ן]|a cloud; בֶּ[עָ][נָ][ן]|in a cloud; הֶ[עָ][נָ][ן]|the cloud'],
    ['עני', 'ע־נ־י', 'to afflict / poor', '', '[עָ][נִ]י|poor; [עֳ][נִ]י|affliction; וְ[עִ][נּ]וּ|and they will afflict'],
    ['פרה', 'פ־ר־ה', 'fruit / be fruitful', 'פרי', '[פְּ][רִ]י|fruit; [פְּ][ר]וּ|be fruitful; וְהִ[פְ][רֵ][י]תִי|and I will make fruitful'],
    ['צפר', 'צ־פ־ר', 'bird', 'צפור', '[צִ][פּ]וֹ[ר]|a bird; [צִ][פֳּ][רִ]ים|birds; הַ[צִּ][פֹּ][ר]|the bird'],
    ['צער', 'צ־ע־ר', 'young / small', 'צעיר', '[צָ][עִ]י[ר]|young; הַ[צְּ][עִ]ירָה|the younger; [צְ][עִ][רָ]תוֹ|his youth'],
    ['קדש', 'ק־ד־ש', 'holy', 'קודש', '[קֹ][דֶ][שׁ]|holy; [קְ][דֹ][שִׁ]ים|holy ones; וַיְ[קַ][דֵּ][שׁ]|and He made holy; [קָ][ד]וֹ[שׁ]|holy'],
    ['שור', 'ש־ו־ר', 'ox', '', '[שׁ]וֹ[ר]|an ox; [שׁ]וֹ[ר]וֹ|his ox; [שׁ]וֹ[רְ]ךָ|your ox'],
    ['שמן', 'ש־מ־ן', 'oil / fat', '', '[שֶׁ][מֶ][ן]|oil; [שָׁ][מַ][נְ]תָּ|you grew fat; מִ[שְׁ][מַ][נֵּ]י|from the fat of'],
    ['שמש', 'ש־מ־ש', 'sun', '', '[שֶׁ][מֶ][שׁ]|the sun; הַ[שֶּׁ][מֶ][שׁ]|the sun; וְהַ[שֶּׁ][מֶ][שׁ]|and the sun'],
    ['אבן', 'א־ב־ן', 'stone', '', '[אֶ][בֶ][ן]|a stone; [אַ][בְ][נֵ]י|stones of; [אֲ][בָ][נִ]ים|stones'],
    ['אדם', 'א־ד־ם', 'man / ground / red', 'אדמה אדום', '[אָ][דָ][ם]|a person; [אֲ][דָ][מָ]ה|ground; [אָ][דֹ][ם]|red'],
    ['אחר', 'א־ח־ר', 'after / other', 'אחרונ', '[אַ][חַ][ר]|after; [אַ][חֵ][ר]|another; [אַ][חֲ][ר]וֹן|last'],
    ['אמן', 'א־מ־ן', 'to believe / truth', 'אמת', '[אֱ][מֶ]ת|truth; וְהֶ[אֱ][מִ]י[ן]|and he believed; [אֱ][מ]וּ[נָ]ה|faith'],
    ['ארץ', 'א־ר־ץ', 'land', '', '[אֶ][רֶ][ץ]|land; מֵ[אַ][רְ][צְ]ךָ|from your land; [אַ][רְ][צֹ]תָם|their lands'],
    ['אהל', 'א־ה־ל', 'tent', '', '[אֹ][הֶ][ל]|a tent; [אָ][הֳ][לֹ]ה|his tent; [אֹ][הָ][לִ]ים|tents'],
    ['באר', 'ב־א־ר', 'well', '', '[בְּ][אֵ][ר]|a well; הַ[בְּ][אֵ][ר]|the well; הַ[בְּ][אֵ][רֹ]ת|the wells'],
    ['בהמ', 'ב־ה־מ', 'animal', 'בהמה', '[בְּ][הֵ][מָ]ה|an animal; הַ[בְּ][הֵ][מָ]ה|the animal; [בְּ][הֶ][מְ]תֶּךָ|your animal'],
    ['בגד', 'ב־ג־ד', 'garment', '', '[בֶּ][גֶ][ד]|a garment; [בִּ][גְ][דֵ]י|clothes of; [בְּ][גָ][דָ]יו|his clothes'],
    ['בין', 'ב־י־ן', 'between / understand', 'בינה', '[בֵּ][י][ן]|between; [בִּ][י][נָ]ה|understanding; [בִּ][י][נ]וּ|understand!'],
    ['בקר', 'ב־ק־ר', 'morning', '', '[בֹּ][קֶ][ר]|morning; בַּ[בֹּ][קֶ][ר]|in the morning; וּ[בֹ][קֶ][ר]|and morning'],
    ['בקרׂ', 'ב־ק־ר', 'cattle', '', '[בָּ][קָ][ר]|cattle; הַ[בָּ][קָ][ר]|the cattle; וּ[בָ][קָ][ר]|and cattle'],
    ['ברת', 'ב־ר־ת', 'covenant', 'ברית', '[בְּ][רִ]י[ת]|a covenant; [בְּ][רִ]י[תִ]י|my covenant; הַ[בְּ][רִ]י[ת]|the covenant'],
    ['בשר', 'ב־ש־ר', 'flesh / meat', '', '[בָּ][שָׂ][ר]|flesh; לְ[בָ][שָׂ][ר]|for flesh; [בְּ][שָׂ][רִ]י|my flesh'],
    ['גוי', 'ג־ו־י', 'nation', '', '[גּ]וֹ[י]|a nation; [גּ]וֹ[יִ]ם|nations; לְ[גּ]וֹ[י]|into a nation'],
    ['דרך', 'ד־ר־ך', 'way / to tread', '', '[דֶּ][רֶ][ךְ]|a path; בַּ[דֶּ][רֶ][ךְ]|on the way; [דָּ][רַ][ךְ]|he trod'],
    ['זקן', 'ז־ק־ן', 'old / elder', '', '[זָ][קֵ][ן]|old; [זִ][קְ][נֵ]י|elders of; [זְ][קֵ][נִ]ים|old ones'],
    ['חמר', 'ח־מ־ר', 'donkey', 'חמור', '[חֲ][מ]וֹ[ר]|a donkey; [חֲ][מֹ][רִ]ים|donkeys; [חֲ][מֹ][ר]וֹ|his donkey'],
    ['טוב', 'ט־ו־ב', 'good', '', '[ט]וֹ[ב]|good; [ט]וֹ[בָ]ה|good (fem); [טֹּ][ב]וּ|how good they are'],
    ['יום', 'י־ו־ם', 'day', 'היומ', '[י]וֹ[ם]|a day; [יָ][מִ]ים|days; [י]וֹ[מָ]ם|by day'],
    ['יפה', 'י־פ־ה', 'beautiful', '', '[יָ][פֶ][ה]|beautiful; [יְ][פַ]ת|beautiful of; [יְ][פֵ][ה]|beautiful in'],
    ['ירח', 'י־ר־ח', 'moon / month', '', '[יָ][רֵ][חַ]|moon; [יְ][רָ][חִ]ים|months; הַ[יָּ][רֵ][חַ]|the moon'],
    ['כלב', 'כ־ל־ב', 'dog', '', '[כֶּ][לֶ][ב]|a dog; לַ[כֶּ][לֶ][ב]|to the dog; הַ[כֶּ][לֶ][ב]|the dog'],
    ['כלי', 'כ־ל־י', 'vessel', '', '[כְּ][לִ]י|a vessel; [כְּ][לֵ]י|vessels of; [כֵּ][לִ]ים|utensils'],
    ['כסף', 'כ־ס־ף', 'silver / money', '', '[כֶּ][סֶ][ף]|silver; [כָּ][סֶ][ף]|silver; [כַּ][סְ][פּ]וֹ|his money'],
    ['לחם', 'ל־ח־ם', 'bread / to fight', 'מלחמה', '[לֶ][חֶ][ם]|bread; [לַ][חְ][מְ]ךָ|your bread; הַ[לֶּ][חֶ][ם]|the bread; [מִ][לְ][חָ][מָ]ה|a war; יִ[לָּ][חֵ][ם]|He will fight'],
    ['ליל', 'ל־י־ל', 'night', 'לילה', '[לַ][יְ][לָ]ה|night; הַ[לָּ][יְ][לָ]ה|the night; בַּ[לַּ][יְ][לָ]ה|at night'],
    ['מים', 'מ־י־ם', 'water', '', '[מַ][יִ][ם]|water; הַ[מַּ][יִ][ם]|the water; וְהַ[מַּ][יִ][ם]|and the water'],
    ['לאך', 'ל־א־ך', 'angel / work', 'מלאכ מלאכה', 'מַ[לְ][אָ][ךְ]|an angel; מְ[לָ][א][כָ]ה|work; מַ[לְ][אָ][כִ]ים|angels'],
    ['מעט', 'מ־ע־ט', 'a little', '', '[מְ][עַ][ט]|a little; יִ[מְ][עַ][ט]|it is little; הַ[מַּ][מְ][עִ]י[ט]|the one who takes little'],
    ['מטר', 'מ־ט־ר', 'rain', '', '[מָ][טָ][ר]|rain; הִ[מְ][טִ]י[ר]|He made it rain; מַ[מְ][טִ]י[ר]|raining'],
    ['נגב', 'נ־ג־ב', 'south', '', '[נֶ][גֶ][ב]|south; הַ[נֶּ][גְ][בָּ]ה|southward; [נֶ][גְ][בָּ]ה|southward'],
    ['נהר', 'נ־ה־ר', 'river', '', '[נָ][הָ][ר]|a river; [נְ][הַ][ר]|river of; הַ[נָּ][הָ][ר]|the river'],
    ['סלע', 'ס־ל־ע', 'rock', '', '[סֶ][לַ][ע]|a rock; הַ[סֶּ][לַ][ע]|the rock; מִ[סֶּ][לַ][ע]|from a rock'],
    ['עדר', 'ע־ד־ר', 'flock', '', '[עֵ][דֶ][ר]|a flock; [עֶ][דְ][רֵ]י|flocks of; הָ[עֲ][דָ][רִ]ים|the flocks'],
    ['עפר', 'ע־פ־ר', 'dust', '', '[עָ][פָ][ר]|dust; כַּ[עֲ][פַ][ר]|like the dust of; [עֲ][פַ][ר]|dust of'],
    ['עצם', 'ע־צ־ם', 'bone / mighty', 'עצומ', '[עֶ][צֶ][ם]|a bone; [עֲ][צָ][מַ]י|my bones; [עָ][צ]וּ[ם]|mighty; וַיַּ[עַ][צְ][מ]וּ|and they became mighty'],
    ['ספר', 'ס־פ־ר', 'book / to tell / number', 'מספר', '[סֵ][פֶ][ר]|a book; וַיְ[סַ][פֵּ][ר]|and he told; מִ[סְ][פָּ][ר]|a number'],
    ['עדה', 'ע־ד־ה', 'congregation / witness', 'עד', '[עֵ][דָ]ה|a congregation; [עֲ][דַ]ת|congregation of; [עֵ][דֻ]ת|testimony; [עֵ][ד]|a witness'],
    ['עמק', 'ע־מ־ק', 'valley / deep', 'עמוק', '[עֵ][מֶ][ק]|a valley; [עָ][מֹ][ק]|deep; מֵ[עֵ][מֶ][ק]|from the valley'],
    ['קהל', 'ק־ה־ל', 'assembly', '', '[קָ][הָ][ל]|a congregation; [קְ][הַ][ל]|assembly of; וַ[יַּ][קְ][הֵ][ל]|and he gathered'],
    ['קלל', 'ק־ל־ל', 'to curse', 'קללה', '[קְ][לָ][לָ]ה|a curse; מְ[קַ][לֵּ][ל]|one who curses; לְ[קַ][לֵּ][ל]|to curse'],
    ['קרב', 'ק־ר־ב', 'to come near', 'קרבנ קרוב', '[קָ][רַ][ב]|he came near; [קָ][ר]וֹ[ב]|near; [קָ][רְ][בָּ]ן|an offering; הִ[קְ][רִ]י[ב]|he brought near'],
    ['רחב', 'ר־ח־ב', 'width / wide', '', '[רֹ][חַ][ב]|width; [רָ][חְ][בּ]וֹ|its width; [רְ][חָ][בָ]ה|wide'],
    ['רחק', 'ר־ח־ק', 'far', 'רחוק', '[רָ][ח]וֹ[ק]|far; מֵ[רָ][חֹ][ק]|from afar; הַ[רְ][חֵ][ק]|go far!'],
    ['ריב', 'ר־י־ב', 'quarrel', '', '[רִ][י][ב]|a quarrel; וַ[יָּ][רִ][י][ב]וּ|and they argued; יְ[רִ][י][בֻ]ן|they will quarrel'],
    ['רעב', 'ר־ע־ב', 'hunger', '', '[רָ][עָ][ב]|famine; הָ[רָ][עָ][ב]|the famine; וַיִּ[רְ][עַ][ב]|and it became hungry'],
    ['שׂבע', 'ש־ב־ע', 'plenty / full', '', '[שָׂ][בָ][ע]|plenty; הַ[שָּׂ][בָ][ע]|the plenty; וַיִּ[שְׂ][בְּ][ע]וּ|and they were satisfied'],
    ['רבה', 'ר־ב־ה', 'to be many', 'רב', 'וּ[רְ][בּ]וּ|and multiply; יִ[רְ][בֶּ][ה]|he will multiply; הַ[רְ][בָּ][ה]|a lot; [רַ][בָּ]ה|great'],
    ['שבר', 'ש־ב־ר', 'to break', '', '[שָׁ][בַ][ר]|he broke; וַיְ[שַׁ][בֵּ][ר]|and he broke; [שֶׁ][בֶ][ר]|grain'],
    ['שבט', 'ש־ב־ט', 'staff / tribe', '', '[שֵׁ][בֶ][ט]|a staff; [שִׁ][בְ][טֵ]י|tribes of; [שְׁ][בָ][טִ]ים|tribes'],
    ['שיר', 'ש־י־ר', 'song', 'שירה', '[שִׁ][י][רָ]ה|a song; יָ[שִׁ][י][ר]|he will sing; אָ[שִׁ][י][רָ]ה|I will sing'],
    ['שלם', 'ש־ל־ם', 'whole / peace / pay', 'שלומ', '[שָׁ][לֵ][ם]|whole; [שָׁ][ל]וֹ[ם]|peace; יְ[שַׁ][לֵּ][ם]|he will pay'],
    ['שמח', 'ש־מ־ח', 'to be happy', 'שמחה', '[שִׂ][מְ][חָ]ה|joy; וְ[שָׂ][מַ][ח]|and he will rejoice; וּ[שְׂ][מַ][חְ]תֶּם|and you will rejoice'],
    ['שרף', 'ש־ר־ף', 'to burn', '', 'וְ[שָׂ][רַ][ף]|and he shall burn; תִּ[שְׂ][רֹ][פ]וּ|you shall burn; [שָׂ][רָ][ף]|a fiery serpent'],
    ['תמם', 'ת־מ־ם', 'whole / complete', 'תמימ', '[תָּ][מִ]ים|whole; [תָּ][ם]|simple; וַיִּ[תֹּ][ם]|and it ended'],
    ['ירה', 'י־ר־ה', 'to throw / teach', 'תורה', 'תּוֹ[רָ][ה]|Torah; [יָ][רָ][ה]|He threw; [י]וֹ[ר]וּ|they will teach'],
    ['תבה', 'ת־ב־ה', 'ark', '', '[תֵּ][בָ][ה]|an ark; הַ[תֵּ][בָ][ה]|the ark; [תֵּ][בַ]ת|ark of'],
    ['צדק', 'צ־ד־ק', 'righteous', 'צדיק', '[צַ][דִּ]י[ק]|righteous; [צְ][דָ][קָ]ה|righteousness; [צֶ][דֶ][ק]|justice'],
    ['קטן', 'ק־ט־ן', 'small', '', '[קָ][טֹ][ן]|small; הַ[קָּ][טָ][ן]|the youngest; [קָ][טֹ][נְ]תִּי|I am unworthy'],
    ['הרה', 'ה־ר־ה', 'pregnant', '', '[הָ][רָ][ה]|pregnant; וַתַּ[הַ][ר]|and she conceived; [הָ][רָ]תָה|she conceived'],
    ['יכל', 'י־כ־ל', 'to be able', 'יכול', '[יָ][כ]וֹ[ל]|able; [יָ][כֹ][ל]|he is able; [יָ][כְ][ל]וּ|they were able'],
    ['יסף', 'י־ס־ף', 'to add', 'יוסף', '[יֹ][סֵ][ף]|he will add; וַתֹּ[סֶ][ף]|and she added; אֹ[סִ][ף]|I will add'],
    ['בדד', 'ב־ד־ד', 'alone', 'לבדו', '[בָּ][דָ][ד]|alone; לְ[בַ][דּ]וֹ|by himself; לְ[בַ][דָּ][ד]|alone'],
    ['בדל', 'ב־ד־ל', 'to separate', 'הבדלה', 'וַיַּ[בְ][דֵּ][ל]|and He separated; לְהַ[בְ][דִּ]י[ל]|to separate; מַ[בְ][דִּ]י[ל]|separating'],
    ['נצל', 'נ־צ־ל', 'to save', 'הצלה', 'הַ[צִּ]י[לֵ]נִי|save me; לְהַ[צִּ]י[ל]וֹ|to save him; וַיַּ[צִּ][לֵ]הוּ|and he saved him'],
    ['נכה', 'נ־כ־ה', 'to strike', 'הכה', 'מַ[כֵּ][ה]|the one who strikes; הִ[כִּ][י]תָ|you struck; מַ[כָּ][ה]|a blow'],
    ['נדר', 'נ־ד־ר', 'vow', '', '[נֶ][דֶ][ר]|a vow; [נָ][דַ][ר]תָּ|you vowed; יִ[דֹּ][ר]|he vows'],
    ['נדב', 'נ־ד־ב', 'donation', 'נדבה', '[נְ][דָ][בָ]ה|a donation; [נְ][דָ][ב]וֹ|his willingness; [נְ][דָ][בֹ]ת|donations'],
    ['נטע', 'נ־ט־ע', 'to plant', '', 'וַיִּ[טַּ][ע]|and he planted; וּ[נְ][טַ][ע]תֶּם|and you will plant; [נָ][טָ][ע]תָּ|you planted'],
    ['נצב', 'נ־צ־ב', 'to stand', '', '[נִ][צָּ][ב]|standing; מֻ[צָּ][ב]|set up; וַתֵּתַ[צַּ][ב]|and she stood'],
    ['סבב', 'ס־ב־ב', 'around / to turn', 'סביב', '[סָ][בִ]י[ב]|around; הַ[סֹּ][בֵ][ב]|the one that winds; וַיַּ[סֵּ][ב]|and He turned'],
    ['עוף', 'ע־ו־ף', 'bird / fly', '', '[ע]וֹ[ף]|a bird; יְ[ע]וֹ[פֵ][ף]|will fly; הָ[ע]וֹ[ף]|the bird'],
    ['עור', 'ע־ו־ר', 'skin', '', '[ע]וֹ[ר]|skin; [עֹ][רֹ]ת|skins; [עֹ][ר]|skin of'],
    ['עורׂ', 'ע־ו־ר', 'blind', '', '[עִ][וֵּ][ר]|blind; [עִ][וְ][רִ]ים|blind ones; יְ[עַ][וֵּ][ר]|he blinds'],
    ['עיר', 'ע־י־ר', 'city', '', '[עִ][י][ר]|a city; [עָ][רֵ]י|cities of; [עָ][רִ]ים|cities'],
    ['עין', 'ע־י־ן', 'eye', '', '[עַ][יִ][ן]|an eye; [עֵ][י][נֵ]י|eyes of; [עֵ][י][נַ]יִם|eyes'],
    ['צאן', 'צ־א־ן', 'sheep / flock', '', '[צֹ][א][ן]|sheep; [צֹ][א][נ]וֹ|his flock; [צֹ][א][נְ]ךָ|your flock'],
    ['צוד', 'צ־ו־ד', 'to hunt', 'ציד', '[צַ][י][ד]|game; לָ[צ]וּ[ד]|to hunt; [צֵ][דָ]ה|provisions'],
    ['קדם', 'ק־ד־ם', 'east / before', '', '[קֶ][דֶ][ם]|east; מִ[קֶּ][דֶ][ם]|from the east; [קִ][דְּ][מ]וּ|they met'],
    ['קול', 'ק־ו־ל', 'voice', '', '[ק]וֹ[ל]|a voice; [קֹ][לָ]הּ|her voice; [קֹ][לֹ]ת|sounds'],
    ['רוח', 'ר־ו־ח', 'wind / spirit / smell', 'ריח', '[ר]וּ[חַ]|wind; [רֵ][י][חַ]|a smell; [ר]וּ[ח]וֹ|his spirit'],
    ['רגל', 'ר־ג־ל', 'foot / to spy גורל', '', '[רֶ][גֶ][ל]|a foot; [רַ][גְ][לֵ]י|feet of; מְ[רַ][גְּ][לִ]ים|spies'],
    ['שפח', 'ש־פ־ח', 'maidservant / family שפחה', 'משפחה', '[שִׁ][פְ][חָ]ה|a maid; [שִׁ][פְ][חֹ]ת|maids; מִ[שְׁ][פָּ][חָ]ה|a family; מִ[שְׁ][פְּ][חֹ]ת|families'],
    ['שפט', 'ש־פ־ט', 'to judge', 'משפט', 'מִ[שְׁ][פָּ][ט]|a judgment; [שֹׁ][פֵ][ט]|a judge; וְ[שָׁ][פְ][ט]וּ|and they shall judge'],
    ['פקד', 'פ־ק־ד', 'to count / remember', 'פקודי', '[פָּ][קַ][ד]|He remembered; תִּ[פְ][קְ][ד]וּ|you shall count; [פְּ][קֻ][דֵ]י|counts of'],
    ['שקה', 'ש־ק־ה', 'to give a drink', 'משקה', 'מַ[שְׁ][קֶ][ה]|a drink; וַתַּ[שְׁ][קְ]|and she gave a drink; אַ[שְׁ][קֶ][ה]|I will give a drink'],
    ['זוז', 'ז־ו־ז', 'doorpost', 'מזוזה', 'מְ[ז]וּ[זָ]ה|a doorpost; הַמְּ[ז]וּ[זֹ]ת|the doorposts; מְ[זֻ][ז]וֹת|doorposts'],
    ['נבא', 'נ־ב־א', 'to prophesy נביא', '', '[נָ][בִ]י[א]|a prophet; [נְ][בִ]י[אֶ]ךָ|your prophet; וַיִּתְ[נַ][בְּ][א]וּ|and they prophesied'],
    ['פעם', 'פ־ע־ם', 'time / step', '', '[פַּ][עַ][ם]|a time; הַ[פַּ][עַ][ם]|this time; [פְּ][עָ][מִ]ים|times'],
    ['פרכ', 'פ־ר־כ', 'curtain', 'פרוכת', '[פָּ][רֹ][כֶ]ת|a curtain; הַ[פָּ][רֹ][כֶ]ת|the curtain; לַ[פָּ][רֹ][כֶ]ת|to the curtain'],
    ['צבא', 'צ־ב־א', 'army', '', '[צָ][בָ][א]|an army; [צִ][בְ][אֹ]תָם|their armies; [צְ][בָ][אָ]ם|their host'],
    ['קשת', 'ק־ש־ת', 'bow', '', '[קֶ][שֶׁ][ת]|a bow; [קַ][שְׁ][תִּ]י|my bow; הַ[קֶּ][שֶׁ][ת]|the bow'],
    ['שקר', 'ש־ק־ר', 'lie', '', '[שֶׁ][קֶ][ר]|a lie; [שָׁ][קֶ][ר]|falsehood; תְ[שַׁ][קְּ][ר]וּ|you will lie'],
    ['רכש', 'ר־כ־ש', 'property', 'רכוש', '[רְ][כֻ][שׁ]|property; הָ[רְ][כֻ][שׁ]|the property; [רָ][כָ][שׁ]וּ|they acquired'],
    ['בטח', 'ב־ט־ח', 'to trust / safely', '', '[בֶּ][טַ][ח]|safely; לָ[בֶ][טַ][ח]|securely; [בֹּ][טֵ][חַ]|trusting'],
    ['בכר', 'ב־כ־ר', 'first-born', 'בכור', '[בְּ][כ]וֹ[ר]|first-born; [בְּ][כֹ][רָ]ה|birthright; [בְּ][כֹ][רִ]י|my first-born'],
    ['בשל', 'ב־ש־ל', 'to cook', 'בישול', '[בָּ][שֵׁ][ל]|cooked; תְ[בַ][שֵּׁ][ל]|you will cook; מְ[בֻ][שָּׁ][ל]|cooked'],
    ['בתל', 'ב־ת־ל', 'maiden', '', '[בְּ][ת]וּ[לָ]ה|a maiden; [בְּ][ת]וּ[לֹ]ת|maidens; [בְּ][ת]וּ[לִ]ים|virginity'],
    ['גבע', 'ג־ב־ע', 'cup גביע', '', '[גָּ][בִ]י[עַ]|a goblet; [גְּ][בִ]י[עִ]י|my goblet; [גְּ][בִ]י[עֶ]יהָ|its cups'],
    ['גרל', 'ג־ר־ל', 'lot', '', '[גּ]וֹ[רָ][ל]|a lot; [גּ]וֹ[רָ][ל]וֹת|lots; בְּ[גּ]וֹ[רָ][ל]|by lot'],
    ['גרן', 'ג־ר־ן', 'threshing floor גורנ', '', '[גֹּ][רֶ][ן]|a threshing floor; [גָּ][רְ][נֶ]ךָ|your threshing floor; הַ[גֹּ][רֶ][ן]|the threshing floor'],
    ['חלק', 'ח־ל־ק', 'portion / to divide', '', '[חֵ][לֶ][ק]|a portion; [חֶ][לְ][קְ]ךָ|your portion; יְ[חַ][לֵּ][ק]|he divides'],
    ['הלל', 'ה־ל־ל', 'to praise תהלה', '', 'וַ[יְ][הַ][לְ][ל]וּ|and they praised; תְּ[הִ][לָּ]ה|praise; [הִ][לּ]וּ[לִ]ים|praise-offerings'],
    ['הפך', 'ה־פ־ך', 'to turn over', '', '[הָ][פַ][ךְ]|he turned over; וַ[יַּ][הֲ][פֹ][ךְ]|and He overturned; נֶ[הְ][פַּ][ךְ]|was turned'],
    ['אבל', 'א־ב־ל', 'mourning', '', '[אֵ][בֶ][ל]|mourning; וַיִּתְ[אַ][בֵּ][ל]|and he mourned; [אָ][בֵ][ל]|a mourner'],
    ['אדר', 'א־ד־ר', 'mighty', '', '[אַ][דִּ]י[רִ]ים|mighty; נֶ[אְ][דָּ][ר]|majestic; נֶ[אְ][דָּ][רִ]י|majestic'],
    ['שבע', 'ש־ב־ע', 'to swear / an oath', 'שבועה', '[שְׁ][בֻ][עָ]ה|an oath; נִ[שְׁ][בַּ][ע]|he swore; הִ[שָּׁ][בְ][עָ]ה|swear!; וַיִּ[שָּׁ][בַ][ע]|and he swore'],
    ['שנה', 'ש־נ־ה', 'year', '', '[שָׁ][נָ][ה]|a year; [שָׁ][נִ]ים|years; [שְׁ][נַ]ת|year of'],
    ['נגד', 'נ־ג־ד', 'opposite / to tell', '', '[נֶ][גֶ][ד]|opposite; וַיַּ[גֵּ][ד]|and he told; הִ[גִּ]י[ד]|he told'],
    ['גבל', 'ג־ב־ל', 'border', 'גבול', '[גְּ][ב]וּ[ל]|a border; [גְּ][בֻ][ל]וֹ|his border; בִּ[גְ][בֻ][לֶ]ךָ|in your border'],
    ['זהב', 'ז־ה־ב', 'gold', '', '[זָ][הָ][ב]|gold; הַ[זָּ][הָ][ב]|the gold; וּבַ[זָּ][הָ][ב]|and in gold'],
    ['גפן', 'ג־פ־ן', 'grapevine', '', '[גֶּ][פֶ][ן]|a vine; לַ[גֶּ][פֶ][ן]|to the vine; וּבַ[גֶּ][פֶ][ן]|and on the vine'],
    ['גשם', 'ג־ש־ם', 'rain', '', '[גֶּ][שֶׁ][ם]|rain; הַ[גֶּ][שֶׁ][ם]|the rain; [גִּ][שְׁ][מֵ]יכֶם|your rains'],
    ['דבש', 'ד־ב־ש', 'honey', '', '[דְּ][בַ][שׁ]|honey; וּ[דְ][בָ][שׁ]|and honey; בִּ[דְ][בָ][שׁ]|in honey'],
    ['דלת', 'ד־ל־ת', 'door', '', '[דֶּ][לֶ][ת]|a door; הַ[דֶּ][לֶ][ת]|the door; [דְּ][לָ][תַ]יִם|double doors'],
    ['זית', 'ז־י־ת', 'olive', 'זיתימ', '[זַ][י][ת]|an olive; [זֵ][י][תֶ]ךָ|your olive tree; [זֵ][י][תִ]ים|olives'],
    ['ישע', 'י־ש־ע', 'to save', 'ישועה', '[יְ][שׁ]וּ[עָ]ה|salvation; לְהוֹ[שִׁ]י[עַ]|to save; [יְ][שׁ]וּ[עַ]ת|salvation of'],
    ['לון', 'ל־ו־ן', 'to stay overnight', 'ללונ', 'לָ[ל]וּ[ן]|to stay overnight; וַ[יָּ][לִ]י[נ]וּ|and they stayed overnight; וְ[לִ]י[נ]וּ|and stay overnight'],
    ['נוס', 'נ־ו־ס', 'to flee', 'נס', 'לָ[נ]וּ[ס]|to flee; וַיָּ[נָ][ס]|and he fled; אָ[נ]וּ[סָ]ה|let us flee'],
    ['נקה', 'נ־ק־ה', 'to be clean / innocent', 'נקי', '[נָ][קִ]י|innocent; [נְ][קִ][יִּ]ם|innocent ones; וְ[נִ][קָּ][ה]|and he will be cleared'],
    ['פלט', 'פ־ל־ט', 'to escape', 'פליטה', '[פָּ][לִ]י[ט]|an escapee; לִ[פְ][לֵ]יטָה|for survival; הַ[פְּ][לֵ][טָ]ה|the remnant'],
    ['קרה', 'ק־ר־ה', 'to happen / meet', '', '[קָ][רְ]ךָ|met you; וַיִּ[קָּ][ר]|and He appeared; הַ[קֹּ][רֹ]ת|the things that happened'],
    ['רום', 'ר־ו־ם', 'high / to raise', 'רמ', '[רָ][ם]|high; הָ[רֵ][ם]|raise!; וְיָ[רֹ][ם]|and he will be raised'],
    ['רוץ', 'ר־ו־ץ', 'to run', 'רוצ', 'וַיָּ[רָ][ץ]|and he ran; [רָ][ץ]|he ran; וַתָּ[רָ][ץ]|and she ran'],
    ['שמם', 'ש־מ־ם', 'to be desolate', '', 'וְ[שָׁ][מְ][מ]וּ|and they will be desolate; הַ[שַּׁ][מָּ]ה|the desolation; וַהֲ[שִׁ][מּ]וֹתִי|and I will make desolate'],
    ['שפה', 'ש־פ־ה', 'lip / language / edge', '', '[שָׂ][פָ][ה]|a lip; [שְׂ][פָ]תָם|their language; [שְׂ][פַ]ת|edge of'],
    ['אזן', 'א־ז־ן', 'ear', '', '[אֹ][זֶ][ן]|an ear; [אָ][זְ][נ]וֹ|his ear; וְהַ[אֲ][זַ][נ]תָּ|and you will listen'],
    ['בור', 'ב־ו־ר', 'pit', '', '[בּ]וֹ[ר]|a pit; [בֹּ][ר]|a pit; הַ[בֹּ][רֹ]ת|the pits'],
    ['בטן', 'ב־ט־ן', 'belly', '', '[בֶּ][טֶ][ן]|a belly; [בִּ][טְ][נֵ]ךְ|your belly; [בִּ][טְ][נָ]הּ|her belly'],
    ['בית', 'ב־י־ת', 'house', '', '[בַּ][י][ת]|a house; [בֵּ][י][ת]|house of; [בָּ][תִּ]ים|houses'],
    ['ברד', 'ב־ר־ד', 'hail', '', '[בָּ][רָ][ד]|hail; הַ[בָּ][רָ][ד]|the hail; וּ[בָ][רָ][ד]|and hail'],
    ['דור', 'ד־ו־ר', 'generation', '', '[ד]וֹ[ר]|a generation; [דֹּ][רֹ]תָיו|his generations; [דֹּ][ר]|generation'],
    ['נקב', 'נ־ק־ב', 'female / to name', '', '[נְ][קֵ][בָ]ה|a female; וּ[נְ][קֵ][בָ]ה|and a female; [נֹ][קֵ][ב]|one who names'],
    ['שמי', 'ש־מ־י', 'sky', 'שמימ', '[שָׁ][מַ][יִ]ם|the sky; הַ[שָּׁ][מַ][יִ]ם|the heavens; [שָׁ][מָ][יִ]ם|sky'],
    ['אות', 'א־ו־ת', 'sign', '', '[א]וֹ[ת]|a sign; לְ[אֹ][תֹ]ת|for signs; [א]וֹ[תֹ]ת|signs'],
    ['ארך', 'א־ר־ך', 'length / long', '', '[אֹ][רֶ][ךְ]|length; [אָ][רְ][כּ]וֹ|its length; [אָ][רְ][כ]וּ|they grew long'],
    ['שכם', 'ש־כ־ם', 'to get up early / shoulder', 'השכמה', 'וַיַּ[שְׁ][כֵּ][ם]|and he got up early; וְהִ[שְׁ][כַּ][מְ]תֶּם|and you will get up early; [שִׁ][כְ][מ]וֹ|his shoulder'],
    ['יבש', 'י־ב־ש', 'to be dry', 'יבשה', '[יַ][בָּ][שָׁ]ה|dry land; [יָ][בְ][שָׁ]ה|it dried; [יָ][בֵ][שׁ]|dry'],
    ['יאר', 'י־א־ר', 'river', 'יאור', '[יְ][אֹ][ר]|the river; הַ[יְּ][אֹ][ר]|the river; הַ[יְּ][אֹ][רָ]ה|to the river'],
    ['ימן', 'י־מ־ן', 'right / south', 'תימנה', '[יָ][מִ][י][ן]|the right; [יְ][מִ][י][נְ]ךָ|your right hand; מִ[י][מִ]י[נ]וֹ|from his right; תֵּ[י][מָ][נָ]ה|southward'],
    ['ריק', 'ר־י־ק', 'empty', 'ריקמ', '[רֵ][י][קָ]ם|empty-handed; [רֵ][ק]|empty; לָ[רִ][י][ק]|in vain'],
    ['ענב', 'ע־נ־ב', 'grape', 'ענבימ', '[עֵ][נָ][ב]|a grape; [עֲ][נָ][בִ]ים|grapes; [עִ][נְּ][בֵ]י|grapes of'],
    ['נפש', 'נ־פ־ש', 'soul', '', '[נֶ][פֶ][שׁ]|a soul; [נַ][פְ][שֹׁ]תֵיכֶם|your souls; וַיִּ[נָּ][פַ][שׁ]|and He rested'],
    ['נער', 'נ־ע־ר', 'boy / young man', '', '[נַ][עַ][ר]|a boy; הַ[נַּ][עַ][ר]|the boy; [נְ][עָ][רָ]יו|his young men'],
    ['עלם', 'ע־ל־ם', 'world / forever', 'עולמ', '[ע]וֹ[לָ][ם]|forever; לְ[עֹ][לָ][ם]|forever; מֵ[ע]וֹ[לָ][ם]|from forever'],
    ['תוך', 'ת־ו־ך', 'inside', '', '[תּ]וֹ[ךְ]|inside; בְּ[תּ]וֹ[ךְ]|in the midst of; [תּ]וֹ[כָ]ם|among you'],
    ['מול', 'מ־ו־ל', 'to circumcise', 'המול', 'הִ[מּ][וֹ][ל]|to be circumcised; וּנְ[מַ][לְ]תֶּם|and you shall circumcise; וַ[יָּ][מָ][ל]|and he circumcised'],
    ['מהר', 'מ־ה־ר', 'to hurry', '', 'וַ[יְ][מַ][הֵ][ר]|and he hurried; [מִ][הַ][רְ]תָּ|you hurried; וַתְּ[מַ][הֵ][ר]|and she hurried'],
    ['מין', 'מ־י־ן', 'kind', '', '[מִ][י][נ]וֹ|its kind; [מִ][י][נֵ]הֶם|their kinds; [מִ][י][נָ]הּ|its kind'],
    ['דגן', 'ד־ג־ן', 'grain', '', '[דָּ][גָ][ן]|grain; [דְּ][גָ][נְ]ךָ|your grain; [דְּ][גָ][נָ]ם|their grain'],
    ['חלף', 'ח־ל־ף', 'to change', 'החליפ', 'וְהֶ[חֱ][לִ][ף]|and he changed; וְהַ[חֲ][לִ]י[פ]וּ|and change!; וַיְ[חַ][לֵּ][ף]|and he changed'],
    ['צלח', 'צ־ל־ח', 'to succeed', 'הצליח', 'הִ[צְ][לִ]י[חַ]|he succeeded; מַ[צְ][לִ]י[חַ]|successful; תִ[צְ][לָ][ח]|will succeed'],
    ['שקל', 'ש־ק־ל', 'to weigh', 'משקל', 'וַיִּ[שְׁ][קֹ][ל]|and he weighed; [שֶׁ][קֶ][ל]|a shekel; מִ[שְׁ][קָ][ל]וֹ|its weight'],
    // Look-alike decoys: ordinary Chumash words from roots a student may not be learning.
    ['ראש', 'ר־א־ש', 'head', '', '[רֹ][א][שׁ]|a head; [רֹ][א][שׁ]וֹן|first; בְּ[רֵ][א][שִׁ]ית|in the beginning'],
    ['רעה', 'ר־ע־ה', 'shepherd / bad', '', '[רֹ][עֶ][ה]|a shepherd; [רָ][עָ][ה]|evil; [רֵ][עֵ]הוּ|his friend'],
    ['פנה', 'פ־נ־ה', 'to turn / face', '', '[פָּ][נָ]ה|he turned; [פָּ][נִ]ים|face; לִ[פְ][נֵ]י|before']
  ];

  const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
  const NIKUD = /[֑-ׇ]/g;
  // Letters that can stand in for a weak root letter inside a word.
  const WEAK = { 'ה': 'הוי', 'י': 'יו', 'ו': 'וי', 'א': 'אהי', 'נ': 'נ' };

  const consonants = s => String(s || '').normalize('NFC').replace(NIKUD, '').replace(/[־\s‎‏\/]+/g, '').replace(/[ךםןףץ]/g, c => FINALS[c]);
  const letters = s => Array.from(consonants(s)).filter(ch => /[א-ת]/.test(ch));

  /* "וַיַּ[רְ][א]" -> { text: 'וַיַּרְא', spans: [[3,5],[5,6]] }  (indexes into text, UTF-16 units) */
  function parse(marked) {
    let text = '', spans = [], open = -1;
    for (const ch of String(marked)) {
      if (ch === '[') { open = text.length; continue; }
      if (ch === ']') { if (open >= 0) { const last = spans[spans.length - 1]; if (last && last[1] === open) last[1] = text.length; else spans.push([open, text.length]); } open = -1; continue; }
      text += ch;
    }
    return { text, spans };
  }
  // The marked letters themselves, in order (consonants only).
  function markedLetters(f) { return f.spans.map(([a, b]) => letters(f.he.slice(a, b)).join('')).join(''); }

  const ROOTS = DATA.map(([id, disp, gloss, aliases, forms]) => ({
    id, key: consonants(id), disp, gloss,
    aliases: String(aliases || '').split(/\s+/).filter(Boolean).map(consonants),
    forms: forms.split(';').map(x => x.trim()).filter(Boolean).map(x => {
      const [marked, meaning] = x.split('|'), p = parse(marked);
      return { he: p.text, spans: p.spans, gloss: (meaning || '').trim(), root: id };
    })
  }));
  const BY_ID = new Map(ROOTS.map(r => [r.id, r]));
  const BY_KEY = new Map();
  ROOTS.forEach(r => { if (!BY_KEY.has(r.key)) BY_KEY.set(r.key, r); r.aliases.forEach(a => { if (!BY_KEY.has(a)) BY_KEY.set(a, r); }); });
  // Roots that are only here as look-alike decoys (a student cannot be quizzed on them).
  const DECOY_ONLY = new Set(['ראש', 'רעה', 'פנה']);
  const QUIZ_ROOTS = ROOTS.filter(r => !DECOY_ONLY.has(r.id));

  /* A learned word -> its root in the bank (or null). */
  function rootOfItem(item) {
    if (!item) return null;
    const front = String(item.front || '').split(/[\/,(]/)[0], english = String(item.english || ''), fk = consonants(front);
    const r = BY_KEY.get(fk);
    if (!r || DECOY_ONLY.has(r.id)) return null;
    for (const [re, to] of (SAME_LETTERS[fk] || [])) if (re.test(english)) return to ? BY_ID.get(to) || null : null;
    return r;
  }
  // Words spelled with the same letters as a root but from another root. [meaning, the root it really belongs to or null for none].
  const SAME_LETTERS = {
    זכר: [[/male|female/i, null]], דבר: [[/disease|plague/i, null]], קנה: [[/pipe|reed/i, null]],
    בקר: [[/cattle|cow|herd/i, 'בקר\u05C2']], חשכ: [[/held back/i, 'חשׂך']], שער: [[/hair/i, 'שׂער']], שבע: [[/full/i, 'שׂבע'], [/^seven$/i, null], [/week/i, null]],
    עור: [[/blind/i, 'עור\u05C2'], [/wake/i, null]], אמה: [[/cubit|nation/i, null]], גמל: [[/camel/i, null]], עד: [[/until/i, null]], פרה: [[/cow/i, null]],
    אבל: [[/\bbut\b/i, null]], אלה: [[/these/i, null]]
  };

  /* Does the shoresh's letters appear, in order, inside a word's consonants? (used to find tricky decoys) */
  function looksLike(rootLetters, wordText) {
    const w = letters(wordText); let i = 0;
    for (const c of w) if (i < rootLetters.length && c === rootLetters[i]) i++;
    return i;
  }

  function pickOne(arr, rand) { return arr[Math.floor(rand() * arr.length)]; }
  function shuffle(arr, rand) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  /* Mode A: show one real word, choose its shoresh from four.
     opts: { learned: [rootId], rand, weights: {rootId: n}, avoidForm: 'he' } */
  function buildFindQuestion(opts) {
    const rand = (opts && opts.rand) || Math.random, learnedIds = ((opts && opts.learned) || []).filter(id => BY_ID.has(id) && !DECOY_ONLY.has(id));
    if (!learnedIds.length) return null;
    const bag = []; learnedIds.forEach(id => { const w = Math.max(1, Math.floor(((opts.weights || {})[id]) || 1)); for (let i = 0; i < w; i++) bag.push(id); });
    const rootId = pickOne(bag, rand), r = BY_ID.get(rootId);
    const forms = r.forms.filter(f => f.he !== (opts && opts.avoidForm));
    const form = pickOne(forms.length ? forms : r.forms, rand);
    // Wrong choices: roots that look like the word (they share its letters), learned ones first.
    const wl = letters(form.he);
    const score = x => x.key.split('').filter(c => wl.includes(c)).length + (learnedIds.includes(x.id) ? 1.5 : 0) + rand() * 1.2;
    const seenKeys = new Set([r.key]), wrong = QUIZ_ROOTS.filter(x => x.id !== rootId && x.key.length === 3 && x.key !== r.key && !(x.aliases.includes(r.key))).sort((a, b) => score(b) - score(a)).filter(x => !seenKeys.has(x.key) && seenKeys.add(x.key)).slice(0, 3);
    const choices = shuffle([r, ...wrong], rand).map(x => ({ id: x.id, disp: x.disp, gloss: x.gloss, correct: x.id === rootId }));
    return { rootId, root: r, form, choices };
  }

  /* Mode B: one shoresh, four real words; any number of them (1-4) have it.
     Decoys are real words from other roots, picked because they look like they could belong. */
  function buildSpotRound(opts) {
    const rand = (opts && opts.rand) || Math.random, r = BY_ID.get(opts && opts.rootId);
    if (!r || DECOY_ONLY.has(r.id)) return null;
    const maxYes = Math.min(4, r.forms.length);
    let yes = opts && Number.isInteger(opts.yes) ? Math.max(1, Math.min(maxYes, opts.yes)) : 1 + Math.floor(rand() * maxYes);
    const rl = r.key.split('');
    const targets = shuffle(r.forms, rand).slice(0, yes);
    const have = new Set(targets.map(f => f.he));
    const pool = [];
    ROOTS.forEach(o => { if (o.id === r.id || o.key === r.key || o.aliases.includes(r.key) || r.aliases.includes(o.key)) return; o.forms.forEach(f => { if (!have.has(f.he)) pool.push({ f, s: looksLike(rl, f.he) + rand() * 0.9 }); }); });
    pool.sort((a, b) => b.s - a.s);
    const decoys = []; const usedRoots = new Set();
    // Take the closest look-alikes, at most one per other root so the four words stay varied.
    for (const p of pool) { if (decoys.length >= 4 - yes) break; if (usedRoots.has(p.f.root)) continue; usedRoots.add(p.f.root); decoys.push(p.f); }
    const tiles = shuffle([...targets.map(f => ({ ...f, has: true })), ...decoys.map(f => ({ ...f, has: false }))], rand);
    return { rootId: r.id, root: r, tiles, yes: targets.length };
  }

  /* Score for Spot the Words: one point for every word judged correctly (tapped when it has the shoresh,
     left alone when it does not), so tapping everything or nothing earns only part of the points. */
  function scoreSpot(tiles, selectedIdx) {
    const sel = new Set(selectedIdx);
    const right = tiles.map((t, i) => sel.has(i) === t.has);
    return { right, points: right.filter(Boolean).length, total: tiles.length, perfect: right.every(Boolean) };
  }

  /* highlight spans -> HTML. escapeHTML is passed in so this file needs no DOM. */
  function highlightHTML(form, esc, cls) {
    const t = form.he; let out = '', pos = 0;
    (form.spans || []).forEach(([a, b]) => { out += esc(t.slice(pos, a)) + `<span class="${cls || 'sh-root'}">${esc(t.slice(a, b))}</span>`; pos = b; });
    return out + esc(t.slice(pos));
  }

  return { ROOTS, QUIZ_ROOTS, BY_ID, BY_KEY, DECOY_ONLY, consonants, letters, parse, markedLetters, rootOfItem, looksLike, buildFindQuestion, buildSpotRound, scoreSpot, highlightHTML, WEAK };
});
