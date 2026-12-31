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
    {book:'Bereishis',perek:6,words:`
וּמִכׇּל|19|and from all|כָּל
הָחַי|19|the living|חַי
הַתֵּבָה|19||תֵּבָה
זָכָר|19|a male|
מִכׇּל|19|from all|כָּל
שְׁנַיִם|19|two|@number
מִכֹּל|19|from all|כָּל
תָּבִיא|19|you will bring|בוא
לְהַחֲיֹת|19|to keep alive|חיה
אִתָּךְ|19|with you|@small
יִהְיוּ|19|they will be|היה`},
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
בְּקִרְבּוֹ|3|in his midst|קֶרֶב
אַרְצִי|4|my land|ארץ
מוֹלַדְתִּי|4,7|my birthplace|ילד
כִּי|4|but rather|@small
תֵּלֵךְ|4,38|you will go|הלך
וְלָקַחְתָּ|4,7,38,40|and you will take|לקח
אִשָּׁה|4,7,37,38,40,51||אִשָּׁה
לִבְנִי|4,7,37,38,40|for my son|בֵּן
לְיִצְחָק|4,14|for Yitzchak|@name
אֵלָיו|5,6,24,25|to him|@small
אוּלַי|5||@small
תֹאבֶה|5,8|she will agree|
הָאִשָּׁה|5,8,39,44||אִשָּׁה
לָלֶכֶת|5,8|to go|הלך
אַחֲרַי|5|after me|@small
הַזֹּאת|5,7|this|@small
הֶהָשֵׁב|5|bringing back?|שוב
אָשִׁיב|5|I will bring back|שוב
בִּנְךָ|5|your son|בֵּן
יָצָאתָ|5|you went out|יצא
מִשָּׁם|5,7|from there|@small
אַבְרָהָם|6,9,12,15,27,34,42,48,52,59|Avraham|@name
הִשָּׁמֶר|6|be careful!|שמר
לְךָ|6|to you|@small
פֶּן|6|lest|@small
תָּשִׁיב|6|you will bring back|שוב
בְּנִי|6,8|my son|בֵּן
שָׁמָּה|6,8|to there|@small
ה׳|7,12,21,27,31,40,42,44,48,51|Hashem|@name
אֱלֹהֵי|7,12,27,42,48|G-d of|@name
הַשָּׁמַיִם|7||שָׁמַיִם
לְקָחַנִי|7|He took me|לקח
דִּבֶּר|7,51|He spoke|
נִשְׁבַּע|7|He swore|
הוּא|7|He|@small
מִבֵּית|7|from the house of|בַּיִת
אָבִי|7,38,40|my father|אָב
וּמֵאֶרֶץ|7|and from the land of|
וַאֲשֶׁר|7||@small
לִי|7,23,49|to me|@small
לְזַרְעֲךָ|7|to your offspring|זרע
אֶתֵּן|7|I will give|נתן
יִשְׁלַח|7,40|He will send|שלח
מַלְאָכוֹ|7,40|His angel|מַלְאָךְ
לְפָנֶיךָ|7,51|before you|פנה
אַחֲרֶיךָ|8|after you|@small
וְנִקִּיתָ|8|and you will be innocent|נקה
מִשְּׁבֻעָתִי|8|from my oath|שבע
זֹאת|8|this|@small
תָשֵׁב|8|you will bring back|שוב
יָדוֹ|9|his hand|יָד
תַּחַת|9||@small
יֶרֶךְ|9|the thigh of|יָרֵךְ
אֲדֹנָיו|9,10|his master|אָדוֹן
הַזֶּה|9,58|this|@small
הַדָּבָר|9,50|the thing|
עֲשָׂרָה|10,22||@number
גְמַלִּים|10,63|camels|גמל
מִגְּמַלֵּי|10|from the camels of|גמל
וְכׇל|10||כָּל
טוּב|10|the good of|טוב
בְּיָדוֹ|10|in his hand|יָד
אֲרַם|10|Aram|@name
נַהֲרַיִם|10|Naharayim|@name
עִיר|10|the city of|עִיר
נָחוֹר|10,15,47|Nachor|@name
וַיַּבְרֵךְ|11|and he made kneel|ברך
הַגְּמַלִּים|11,22,30,32,46,61|the camels|גמל
לָעִיר|11||עִיר
בְּאֵר|11|the well of|
הַמָּיִם|11,13,43||מַיִם
מָיִם|13||מַיִם
מַיִם|17,43||מַיִם
וּמַיִם|32||מַיִם
נָא|12,14,17,23,42,43,45|please|@small
לְעֵת|11|at the time of|עֵת
צֵאת|11|the going out of|יצא
הַשֹּׁאֲבֹת|11|those who draw water|שאב
וַיֹּאמַר|12,34|and he said|אמר
אֲדֹנִי|12,14,18,27,35,36,37,39,42,44,48,49,65|my master|אָדוֹן
הַקְרֵה|12|make happen!|קרה
לְפָנַי|12|before me|פנה
וַעֲשֵׂה|12|and do!|
עֵין|13,43|the spring of|עין
וּבְנוֹת|13|and the daughters of|בַּת
אַנְשֵׁי|13|the people of|אִישׁ
הָעִיר|13||עִיר
יֹצְאֹת|13|going out|יצא
לִשְׁאֹב|13,20,43|to draw water|שאב
וְהָיָה|14,43|and it will be|
הַנַּעֲרָ|14,28,55|the girl|נַעֲרָה
אֹמַר|14|I will say|אמר
אֵלֶיהָ|14,43,45,58|to her|@small
הַטִּי|14|tilt!|נטה
כַדֵּךְ|14|your jug|כַּד
וְאֶשְׁתֶּה|14|and I will drink|שתה
וְאָמְרָה|14,44|and she will say|אמר
גְּמַלֶּיךָ|14,46|your camels|גמל
אֹתָהּ|14,47|her|@small
הֹכַחְתָּ|14|you chose|יכח
לְעַבְדְּךָ|14|for your servant|עבד
וּבָהּ|14|and through her|@small
אֵדַע|14|I will know|ידע
כִּי|14|that|@small
טֶרֶם|15,45||@small
כִּלָּה|15|he finished|כלה
לְדַבֵּר|15,45|to speak|
רִבְקָה|15,30,45,51,59,60,61,64,67|Rivkah|@name
יֹצֵאת|15,45|going out|יצא
יֻלְּדָה|15|she was born|ילד
לִבְתוּאֵל|15|to Besuel|@name
בֶּן|15,24,47|the son of|בֵּן
מִלְכָּה|15,24,47|Milkah|@name
אֵשֶׁת|15,36|the wife of|אִשָּׁה
אֲחִי|15,48|the brother of|אָח
וְכַדָּהּ|15,45|and her jug|כַּד
שִׁכְמָהּ|15,45|her shoulder|שְׁכֶם
וְהַנַּעֲרָ|16|and the girl|נַעֲרָה
טֹבַת|16|good of|טוב
מְאֹד|16,35||@small
וְאִישׁ|16|and a man|אִישׁ
יְדָעָהּ|16|he knew her|ידע
וַתֵּרֶד|16,45|and she went down|ירד
הָעַיְנָה|16,45|to the spring|עין
וַתְּמַלֵּא|16|and she filled|מלא
כַדָּהּ|16,18,20,46|her jug|כַּד
וַתָּעַל|16|and she went up|עלה
לִקְרָאתָהּ|17|toward her|@ask
הַגְמִיאִינִי|17|let me sip!|גמא
מִכַּדֵּךְ|17,43|from your jug|כַּד
וַתֹּרֶד|18|and she lowered|ירד
יָדָהּ|18|her hand|יָד
וַתַּשְׁקֵהוּ|18|and she gave him a drink|שקה
וַתְּכַל|19|and she finished|כלה
לְהַשְׁקֹתוֹ|19|to give him a drink|שקה
לִגְמַלֶּיךָ|19,44|for your camels|גמל
אֶשְׁאָב|19,44|I will draw water|שאב
כִּלּוּ|19,22|they finished|כלה
לִשְׁתֹּת|19|to drink|שתה
וַתְּעַר|20|and she emptied|ערה
הַשֹּׁקֶת|20|the trough|שֹׁקֶת
עוֹד|20||@small
וַתִּשְׁאַב|20|and she drew water|שאב
לְכׇל|20|for all|כָּל
גְּמַלָּיו|20|his camels|גמל
וְהָאִישׁ|21||אִישׁ
מִשְׁתָּאֵה|21|wondering|שאה
לָהּ|21,60|to her|@small
מַחֲרִישׁ|21|keeping quiet|חרש
הַהִצְלִיחַ|21|did He make succeed?|
עָזַב|27|He left|
דַּרְכּוֹ|21|his way|דרך
כַּאֲשֶׁר|22,52|when|@small
לִשְׁתּוֹת|22|to drink|שתה
הָאִישׁ|22,26,29,30,32,58,61,65||אִישׁ
נֶזֶם|22|a nose ring|נֶזֶם
בֶּקַע|22|a half-shekel|בֶּקַע
וּשְׁנֵי|22||@number
צְמִידִים|22|bracelets|צָמִיד
יָדֶיהָ|22,47|her hands|יָד
מִשְׁקָלָם|22|their weight|שקל
בַּת|23,24,47,48|the daughter of|בַּת
אַתְּ|23,47,60|you|@small
הַגִּידִי|23|tell!|נגד
הֲיֵשׁ|23|is there?|@small
בֵּית|23,27,38|the house of|בַּיִת
אָבִיךְ|23|your father|אָב
לָנוּ|23|for us|@small
לָלִין|23|to stay overnight|לון
בְּתוּאֵל|24,47|Besuel|@name
יָלְדָה|24,47|she bore|ילד
לְנָחוֹר|24|to Nachor|@name
תֶּבֶן|25,32|straw|תֶּבֶן
מִסְפּוֹא|25|animal feed|מִסְפּוֹא
רַב|25||רבב
עִמָּנוּ|25|with us|@small
וַיִּקֹּד|26|and he bowed his head|קדד
וַיִּשְׁתַּחוּ|26,52|and he bowed down|@ask
לַה׳|26,48,52|to Hashem|@name
וַאֲמִתּוֹ|27|and His truth|אמן
מֵעִם|27|from with|@small
נָחַנִי|27|He led me|נחה
אֲחֵי|27|the brothers of|אָח
וַתַּגֵּד|28|and she told|נגד
לְבֵית|28|to the house of|בַּיִת
אִמָּהּ|28|her mother|אֵם
כַּדְּבָרִים|28|like the words|
הָאֵלֶּה|28|these|@small
וּלְרִבְקָה|29|and to Rivkah|@name
אָח|29|a brother|אָח
וּשְׁמוֹ|29|and his name|שֵׁם
לָבָן|29,50|Lavan|@name
הָעָיִן|29,30,42|the spring|
כִּרְאֹת|30|when seeing|ראה
הַנֶּזֶם|30,47|the nose ring|נֶזֶם
הַצְּמִדִים|30|the bracelets|צָמִיד
יְדֵי|30|the hands of|יָד
אֲחֹתוֹ|30|his sister|אָחוֹת
וּכְשׇׁמְעוֹ|30|and when he heard|שמע
דִּבְרֵי|30|the words of|דבר
כֹּה|30||@small
אֵלַי|30,44|to me|@small
בּוֹא|31|come!|בוא
בְּרוּךְ|31|blessed of|ברך
לָמָּה|31||@small
תַעֲמֹד|31|you will stand|עמד
בַּחוּץ|31|outside|חוץ
פִּנִּיתִי|31|I cleared out|פנה
הַבַּיִת|31||בַּיִת
לַגְּמַלִּים|31,32|for the camels|גמל
הַבַּיְתָה|32|to the house|בַּיִת
וַיְפַתַּח|32|and he opened|פתח
וּמִסְפּוֹא|32|and animal feed|מִסְפּוֹא
רַגְלָיו|32|his feet|רגל
וְרַגְלֵי|32|and the feet of|
הָאֲנָשִׁים|32||אִישׁ
(ויישם)|33||@small
[וַיּוּשַׂם]|33|and it was put|שים
לְפָנָיו|33|before him|פנה
לְפָנָיו|40|before Him|פנה
דַּבֵּר|33|speak!|
אֹכַל|33|I will eat|אכל
דִּבַּרְתִּי|33|I spoke|דבר
דְּבָרָי|33|my words|דבר
עֶבֶד|34,52,59|the servant of|
וַה׳|35,56|and Hashem|@name
וַיִּגְדָּל|35|and he became great|גדל
בֵּרַךְ|35|He blessed|
וַיִּתֶּן|35|and He gave|נתן
וַיִּתֶּן|36|and he gave|נתן
וַעֲבָדִם|35|and servants|עבד
וּשְׁפָחֹת|35|and maidservants|שִׁפְחָה
וּגְמַלִּים|35|and camels|גמל
שָׂרָה|36,67|Sarah|@name
בֵן|36|a son|בֵּן
לַאדֹנִי|36,54,56|to my master|אָדוֹן
אַחֲרֵי|36,61,67|after|@small
זִקְנָתָהּ|36|her old age|זקן
כׇּל|36,66||כָּל
וַיַּשְׁבִּעֵנִי|37|and he made me swear|שבע
תִקַּח|37|you will take|לקח
מִבְּנוֹת|37|from the daughters of|בַּת
הַכְּנַעֲנִי|37|the Canaanite|@name
בְּאַרְצוֹ|37|in his land|ארץ
מִשְׁפַּחְתִּי|38,41|my family|מִשְׁפָּחָה
וָאֹמַר|39,42,45,47|and I said|אמר
אֻלַי|39|maybe|@small
תֵלֵךְ|39,55|she will go|הלך
אַחֲרָי|39|after me|@small
אֵלָי|40|to me|@small
הִתְהַלַּכְתִּי|40|I walked|הלך
אִתָּךְ|40|with you|@small
וְהִצְלִיחַ|40|and He will make succeed|
דַּרְכֶּךָ|40|your way|דרך
מִמִּשְׁפַּחְתִּי|40|from my family|מִשְׁפָּחָה
וּמִבֵּית|40|and from the house of|בַּיִת
אָז|41||@small
תִּנָּקֶה|41|you will be innocent|נקה
כִּי|41|when|@small
תָבוֹא|41|you will come|בוא
יִתְּנוּ|41|they will give|נתן
לָךְ|41|to you|@small
וְהָיִיתָ|41|and you will be|היה
וָאָבֹא|42|and I came|בוא
יֶשְׁךָ|42|you are|@small
מַצְלִיחַ|42|making succeed|
דַּרְכִּי|42,56|my way|דרך
עָלֶיהָ|42|on it|@small
הָעַלְמָה|43|the young woman|עַלְמָה
הַיֹּצֵאת|43|the one who goes out|יצא
וְאָמַרְתִּי|43|and I will say|
הַשְׁקִינִי|43,45|give me a drink!|שקה
הִוא|44|she|@small
הֹכִיחַ|44|He chose|יכח
לְבֶן|44,51|for the son of|בֵּן
אֲכַלֶּה|45|I will finish|כלה
לִבִּי|45|my heart|לֵב
וַתִּשְׁאָב|45|and she drew water|שאב
וַתּוֹרֶד|46|and she lowered|ירד
מֵעָלֶיהָ|46|from on her|@small
וָאֵשְׁתְּ|46|and I drank|שתה
הִשְׁקָתָה|46|she gave a drink|שקה
וָאֶשְׁאַל|47|and I asked|שאל
וָאָשִׂם|47|and I put|שים
אַפָּהּ|47|her nose|אַף
וְהַצְּמִידִים|47|and the bracelets|צָמִיד
וָאֶקֹּד|48|and I bowed my head|קדד
וָאֶשְׁתַּחֲוֶה|48|and I bowed down|@ask
וָאֲבָרֵךְ|48|and I blessed|ברך
הִנְחַנִי|48|He led me|נחה
בְּדֶרֶךְ|48|on the way of|
לָקַחַת|48|to take|לקח
לִבְנוֹ|48|for his son|בֵּן
וְעַתָּה|49||@small
יֶשְׁכֶם|49|you are|@small
עֹשִׂים|49|doing|עשה
וֶאֱמֶת|49|and truth|
הַגִּידוּ|49|tell!|נגד
וְאֶפְנֶה|49|and I will turn|פנה
שְׂמֹאל|49|the left|שְׂמֹאל
וּבְתוּאֵל|50|and Besuel|@name
וַיֹּאמְרוּ|50,57,58,60|and they said|אמר
מֵה׳|50|from Hashem|@name
יָצָא|50|it went out|
נוּכַל|50|we will be able|יכל
אֵלֶיךָ|50|to you|@small
רַע|50|bad|רעע
וָלֵךְ|51|and go!|הלך
וּתְהִי|51|and she will be|היה
אֲדֹנֶיךָ|51|your master|אָדוֹן
כַּאֲשֶׁר|51|as|@small
דִּבְרֵיהֶם|52|their words|דבר
אַרְצָה|52|to the ground|ארץ
וַיּוֹצֵא|53|and he took out|יצא
כְּלֵי|53||כְּלִי
וּכְלֵי|53|and vessels of|כְּלִי
וּבְגָדִים|53|and clothes|בֶּגֶד
לְרִבְקָה|53,58|to Rivkah|@name
וּמִגְדָּנֹת|53|and good fruits|@ask
לְאָחִיהָ|53|to her brother|אָח
וּלְאִמָּהּ|53|and to her mother|אֵם
וַיֹּאכְלוּ|54|and they ate|אכל
וַיִּשְׁתּוּ|54|and they drank|שתה
וְהָאֲנָשִׁים|54||אִישׁ
עִמּוֹ|54|with him|@small
וַיָּקוּמוּ|54|and they got up|קום
שַׁלְּחֻנִי|54|send me!|שלח
אָחִיהָ|55|her brother|אָח
וְאִמָּהּ|55|and her mother|אֵם
תֵּשֵׁב|55|she will stay|ישב
אַחַר|55||@small
אִתָּנוּ|55|with us|@small
עָשׂוֹר|55|ten|@number
אֲלֵהֶם|56|to them|@small
תְּאַחֲרוּ|56|you will delay|אחר
אֹתִי|56|me|@small
הִצְלִיחַ|56|He made succeed|
שַׁלְּחוּנִי|56|send me!|שלח
וְאֵלְכָה|56|and I will go|הלך
נִקְרָא|57|we will call|קרא
לַנַּעֲרָ|57|to the girl|נַעֲרָה
וְנִשְׁאֲלָה|57|and we will ask|שאל
פִּיהָ|57|her mouth|פֶּה
וַיִּקְרְאוּ|58|and they called|קרא
הֲתֵלְכִי|58|will you go?|הלך
אֵלֵךְ|58|I will go|הלך
וַיְשַׁלְּחוּ|59|and they sent|שלח
אֲחֹתָם|59|their sister|אָחוֹת
מֵנִקְתָּהּ|59|her nurse|ינק
אֲנָשָׁיו|59|his men|אִישׁ
וַיְבָרְכוּ|60|and they blessed|ברך
אֲחֹתֵנוּ|60|our sister|אָחוֹת
הֲיִי|60|become!|היה
לְאַלְפֵי|60|to thousands of|@number
רְבָבָה|60|ten thousand|@number
וְיִירַשׁ|60|and he will inherit|ירש
זַרְעֵךְ|60|your offspring|זרע
שַׁעַר|60|the gate of|
שֹׂנְאָיו|60|those who hate him|שנא
וַתָּקׇם|61|and she got up|קום
וְנַעֲרֹתֶיהָ|61|and her girls|נַעֲרָה
וַתֵּלַכְנָה|61|and they went|הלך
וַיֵּלַךְ|61|and he went|הלך
וְיִצְחָק|62|and Yitzchak|@name
מִבּוֹא|62|from coming|בוא
בְּאֵר|62|Be'er|@name
לַחַי|62|Lachai|@name
רֹאִי|62|Ro'i|@name
יוֹשֵׁב|62|sitting|ישב
בְּאֶרֶץ|62|in the land of|
יִצְחָק|63,64,67|Yitzchak|@name
לָשׂוּחַ|63|to pray|שיח
בַּשָּׂדֶה|63,65|in the field|שָׂדֶה
לִפְנוֹת|63|at the turn of|פנה
עֵינָיו|63|his eyes|עין
בָּאִים|63|coming|בוא
וַתִּשָּׂא|64|and she lifted|נשא
עֵינֶיהָ|64|her eyes|עין
וַתִּפֹּל|64|and she fell|נפל
מֵעַל|64|from on|@small
הַלָּזֶה|65|that|@small
הַהֹלֵךְ|65|the one who is walking|
לִקְרָאתֵנוּ|65|toward us|@ask
הַצָּעִיף|65|the veil|צָעִיף
וַתִּתְכָּס|65|and she covered herself|כסה
לְיִצְחָק|66|to Yitzchak|@name
הַדְּבָרִים|66|the things|
עָשָׂה|66|he did|
וַיְבִאֶהָ|67|and he brought her|בוא
הָאֹהֱלָה|67|to the tent|אֹהֶל
אִמּוֹ|67|his mother|אֵם
לְאִשָּׁה|67|for a wife|אִשָּׁה
וַיֶּאֱהָבֶהָ|67|and he loved her|אהב
וַיִּנָּחֵם|67|and he was comforted|נחם`}
  ];
});
