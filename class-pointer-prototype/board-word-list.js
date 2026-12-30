'use strict';
// Class Pointer "🔤 Hebrew tiles": the words of one perek that the Shorashim bank does not have, each with its literal English and its
// shoresh or base word. Every line is for the pesukim it names and nowhere else, so no other perek ever changes.
// Only the teacher's page loads this file (student-boards.js). board-posuk-core.js reads it. No DOM and no network here.
//
//   word | pesukim | literal English | shoresh or base word
//
//   English   the word by itself, not the sense of the pasuk. Two meanings of the same letters: the one that is meant here.
//             Empty = the bank already has it. Names are written in English letters.
//   shoresh   plain letters = a shoresh (קבר). With nekudos = the base word of a noun (שָׂדֶה), which is not called a shoresh.
//             Empty = the bank already has it. Otherwise why there is nothing to match:
//             @name  a name     @number  a number     @small  a small word     @ask  the teacher decides, so nothing is offered
// The English and the base words are our own, never copied from a translation.
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.ClassPointerWordList=api;
})(typeof window!=='undefined'?window:null,function(){
  return[
    {book:'Bereishis',perek:23,words:`
וַיִּהְיוּ|1|and they were|היה
חַיֵּי|1|the life of|חַיִּים
שָׂרָה|1,2,19|Sarah|@name
מֵאָה|1||@number
וְעֶשְׂרִים|1||@number
וְשֶׁבַע|1|and seven|@number
שְׁנֵי|1|the years of|שנה
וַתָּמׇת|2|and she died|מות
בְּקִרְיַת|2|in Kiryas|@name
אַרְבַּע|2|Arba|@name
הִוא|2,15,19|she|@small
חֶבְרוֹן|2,19|Chevron|@name
בְּאֶרֶץ|2,19|in the land of|
כְּנָעַן|2,19|Canaan|@name
אַבְרָהָם|2,3,5,7,10,12,14,16,19|Avraham|@name
לְשָׂרָה|2|for Sarah|@name
וְלִבְכֹּתָהּ|2|and to cry for her|בכה
מֵעַל|3|from on|@small
פְּנֵי|3,19|the face of|פנה
מֵתוֹ|3|his dead one|מות
בְּנֵי|3,5,10,11,16,18,20|the sons of|בֵּן
חֵת|3,5,7,10,16,18,20|Cheis|@name
גֵּר|4|a stranger|@ask
וְתוֹשָׁב|4|and one who settled|ישב
עִמָּכֶם|4|with you|@small
תְּנוּ|4|give!|נתן
לִי|4,8,9|to me|@small
אֲחֻזַּת|4|a holding of|אחז
וְאֶקְבְּרָה|4,13|and I will bury|קבר
מֵתִי|4,8,13|my dead one|מות
מִלְּפָנָי|4|from before me|פנה
שְׁמָעֵנוּ|6|listen to us|שמע
אֲדֹנִי|6,11,15|my master|אָדוֹן
נְשִׂיא|6|a leader of|נָשִׂיא
אֱלֹהִים|6|G-d|@name
בְּתוֹכֵנוּ|6|in our midst|תוך
בְּמִבְחַר|6|in the choicest of|
קְבָרֵינוּ|6|our graves|קבר
קְבֹר|6,11,15|bury!|קבר
מֵתֶךָ|6,11|your dead one|מות
אִישׁ|6||אִישׁ
מִמֶּנּוּ|6|from us|@small
קִבְרוֹ|6|his grave|קבר
יִכְלֶה|6|he will hold back|@ask
מִמְּךָ|6|from you|@small
מִקְּבֹר|6|from burying|קבר
וַיִּשְׁתַּחוּ|7,12|and he bowed down|@ask
לְעַם|7|to the nation of|עַם
לִבְנֵי|7|to the sons of|בֵּן
אִתָּם|8|with them|@small
יֵשׁ|8||@small
נַפְשְׁכֶם|8|your soul|נפש
לִקְבֹּר|8|to bury|קבר
מִלְּפָנַי|8|from before me|פנה
שְׁמָעוּנִי|8|listen to me|שמע
וּפִגְעוּ|8|and plead!|פגע
בְּעֶפְרוֹן|8|with Efron|@name
בֶּן|8|the son of|בֵּן
צֹחַר|8|Tzochar|@name
וְיִתֶּן|9|and he will give|נתן
מְעָרַת|9,19|the cave of|מְעָרָה
הַמַּכְפֵּלָה|9,19|Machpelah|@name
בִּקְצֵה|9|at the edge of|קצה
שָׂדֵהוּ|9|his field|שָׂדֶה
בְּכֶסֶף|9|with silver|
יִתְּנֶנָּה|9|he will give it|נתן
בְּתוֹכְכֶם|9|in your midst|תוך
לַאֲחֻזַּת|9,20|for a holding of|אחז
וְעֶפְרוֹן|10|and Efron|@name
עֶפְרוֹן|10,13,14,16,17|Efron|@name
הַחִתִּי|10|the Chiti|@name
בְּאׇזְנֵי|10,13,16|in the ears of|אזן
לְכֹל|10|to all|כָּל
בָּאֵי|10,18|those who come to|בוא
שַׁעַר|10,18|the gate of|
עִירוֹ|10,18|his city|עִיר
שְׁמָעֵנִי|11,13,15|listen to me|שמע
הַשָּׂדֶה|11,13,17,20|the field|שָׂדֶה
לָךְ|11|to you|@small
לְךָ|11|to you|@small
וְהַמְּעָרָה|11,17,20||מְעָרָה
נְתַתִּיהָ|11|I gave it|נתן
לְעֵינֵי|11,18|to the eyes of|
עַמִּי|11|my nation|עַם
עַם|12,13|the nation of|עַם
כֶּסֶף|13|the silver of|
לוּ|13|if only|@small
מִמֶּנִּי|13|from me|@small
שָׁמָּה|13|to there|@small
אַרְבַּע|15,16|four|@number
מֵאֹת|15|hundreds of|@number
בֵּינִי|15|between me|@small
וּבֵינְךָ|15|and between you|@small
מַה|15||@small
מֵתְךָ|15|your dead one|מות
לְעֶפְרֹן|16|to Efron|@name
מֵאוֹת|16|hundreds of|@number
עֹבֵר|16|passing|עבר
לַסֹּחֵר|16|to the merchant|סחר
שְׂדֵה|17,19|the field of|שָׂדֶה
בַּמַּכְפֵּלָה|17|in Machpelah|@name
מַמְרֵא|17,19|Mamre|@name
וְכׇל|17||כָּל
הָעֵץ|17||עֵץ
בַּשָּׂדֶה|17|in the field|שָׂדֶה
בְּכׇל|17|in all|כָּל
גְּבֻלוֹ|17|its border|
לְאַבְרָהָם|18,20|to Avraham|@name
לְמִקְנָה|18|for a purchase|
בְּכֹל|18|in all|כָּל
וְאַחֲרֵי|19|and after|@small
כֵן|19||@small
אִשְׁתּוֹ|19|his wife|אִשָּׁה
מֵאֵת|20||@small`},
    {book:'Bereishis',perek:24,words:`
וְאַבְרָהָם|1|and Avraham|@name
וַה׳|1|and Hashem|@name
אַבְרָהָם|1,2|Avraham|@name
בַּכֹּל|1|with everything|כָּל
עַבְדּוֹ|2|his servant|עבד
זְקַן|2|the elder of|זקן
בֵּיתוֹ|2|his house|בַּיִת
בְּכׇל|2|in all|כָּל
נָא|2|please|@small
יָדְךָ|2|your hand|יָד
תַּחַת|2||@small
יְרֵכִי|2|my thigh|יָרֵךְ
וְאַשְׁבִּיעֲךָ|3|and I will make you swear|שבע
בַּה׳|3|by Hashem|@name
אֱלֹהֵי|3|G-d of|@name
הַשָּׁמַיִם|3||שָׁמַיִם
וֵאלֹהֵי|3|and G-d of|@name
תִקַּח|3|you will take|לקח
אִשָּׁה|3||אִשָּׁה
לִבְנִי|3|for my son|בֵּן
מִבְּנוֹת|3|from the daughters of|בַּת
הַכְּנַעֲנִי|3|the Canaanite|@name
יוֹשֵׁב|3|sitting|ישב
בְּקִרְבּוֹ|3|in his midst|קֶרֶב`}
  ];
});
