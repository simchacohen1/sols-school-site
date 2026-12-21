'use strict';
// Parshas Chayei Sarah Rashis (B3 workbook, Perek 23), added 21 Dec 2026 next to the Vayeira Rashis.
// Guards the exact text the owner gave (nekudos checked against the Rosenbaum & Silbermann vocalized Rashi),
// that the server, staging and public copies stay identical, and that every place that knew only Vayeira
// now also knows Chayei Sarah.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const catalog=require('../rashi-letters/data/chayei-sarah-rashi.json');
const core=require('../backend/functions/rashi-recording-core.cjs');
const stagingCore=require('../backend/functions-staging/rashi-recording-core.cjs');
const vayeira=require('../backend/functions/vayeira-rashi.json');

const EXPECTED={
  1:'וַיִּהְיוּ חַיֵּי שָׂרָה מֵאָה שָׁנָה וְעֶשְׂרִים שָׁנָה וְשֶׁבַע שָׁנִים: לְכָךְ נִכְתַּב שָׁנָה בְּכָל כְּלָל וּכְלָל, לוֹמַר לְךָ שֶׁכָּל אֶחָד נִדְרָשׁ לְעַצְמוֹ, בַּת ק׳ כְּבַת כ׳ לְחֵטְא, מַה בַּת כ׳ לֹא חָטְאָה, שֶׁהֲרֵי אֵינָהּ בַּת עֳנָשִׁין, אַף בַּת ק׳ בְּלֹא חֵטְא, וּבַת כ׳ כְּבַת ז׳ לְיֹפִי:',
  9:'הַמַּכְפֵּלָה: בַּיִת וַעֲלִיָּה עַל גַּבָּיו. דָּ"אַ שֶׁכְּפוּלָה בְּזוּגוֹת (עירובין נ"ג):',
  10:'וְעֶפְרוֹן יֹשֵׁב: כְּתִיב חָסֵר, אוֹתוֹ הַיּוֹם מִנּוּהוּ שׁוֹטֵר עֲלֵיהֶם; מִפְּנֵי חֲשִׁיבוּתוֹ שֶׁל אַבְרָהָם שֶׁהָיָה צָרִיךְ לוֹ, עָלָה לִגְדֻלָּה:',
  11:'לֹא־אֲדֹנִי: לֹא תִּקְנֶה אוֹתָהּ בְּדָמִים:',
  13:'אַךְ אִם־אַתָּה לוּ שְׁמָעֵנִי: אַתָּה אוֹמֵר לִי לִשְׁמֹעַ לְךָ וְלִקַּח בְּחִנָּם, אֲנִי אִי אֶפְשִׁי בְּכָךְ. אַךְ אִם־אַתָּה לוּ שְׁמָעֵנִי, הַלְוַאי וְתִשְׁמָעֵנִי:',
  15:'בֵּינִי וּבֵינְךָ: בֵּין שְׁנֵי אוֹהֲבִים כָּמוֹנוּ מַה הִיא חֲשׁוּבָה לִכְלוּם, אֶלָּא הַנַּח אֶת הַמֶּכֶר וְאֶת מֵתְךָ קְבֹר (בראשית רבה):',
  16:'וַיִּשְׁקֹל אַבְרָהָם לְעֶפְרֹן: חָסֵר וָי"ו; לְפִי שֶׁאָמַר הַרְבֵּה, וַאֲפִלּוּ מְעַט לֹא עָשָׂה...',
  17:'וַיָּקָם שְׂדֵה עֶפְרוֹן: תְּקוּמָה הָיְתָה לוֹ, שֶׁיָּצָא מִיַּד הֶדְיוֹט לְיַד מֶלֶךְ...'
};

test('the 8 Chayei Sarah Rashis are stored exactly, with pasuk number and dibur hamaschil',()=>{
  assert.equal(catalog.parsha,'Chayei Sarah');
  assert.equal(catalog.passages.length,8);
  assert.deepEqual(catalog.passages.map(p=>p.pasuk),[1,9,10,11,13,15,16,17]);
  for(const p of catalog.passages){
    assert.equal(p.id,`chayeisarah-23-${p.pasuk}`);
    assert.equal(p.perek,23);
    assert.equal(p.text.normalize('NFC'),EXPECTED[p.pasuk].normalize('NFC'),p.id);
    assert.equal(p.text,p.text.trim());
    assert.ok(!/[ \t]{2,}/.test(p.text),p.id+' repeated spaces');
    assert.ok(!/(?:^|[\s.,:;!?])[\u0591-\u05bd\u05bf-\u05c7]/u.test(p.text),p.id+' standalone niqqud');
    assert.ok(p.text.indexOf(': ')>0,p.id+' dibur hamaschil separator');
  }
});

test('server, staging and public copies are identical; Vayeira is untouched',()=>{
  assert.deepEqual(require('../backend/functions/chayei-sarah-rashi.json'),catalog);
  assert.deepEqual(require('../backend/functions-staging/chayei-sarah-rashi.json'),catalog);
  assert.equal(read('backend/functions/rashi-recording-core.cjs'),read('backend/functions-staging/rashi-recording-core.cjs'));
  assert.equal(vayeira.passages.length,36);
});

test('server recognizes each Chayei Sarah Rashi, supplies its full text, and labels it',()=>{
  for(const c of [core,stagingCore]){
    for(const p of catalog.passages){
      assert.equal(c.isSection(p.id),true);
      assert.equal(c.sectionText(p.id),p.text);
      assert.deepEqual(c.readingWords(p.id,'UNTRUSTED client words'),[p.text]);
      assert.equal(c.sectionLabel(p.id),`Chayei Sarah 23:${p.pasuk}`);
    }
    assert.equal(c.sectionLabel('vayeira-18-8'),'Vayeira 18:8');
    assert.equal(c.sectionLabel('chayeisarah-23'),'Chayei Sarah · Perek 23 (all)');
    assert.equal(c.sectionLabel('chayeisarah'),'Chayei Sarah (all)');
    assert.equal(c.sectionLabel('vayeira-18'),'Vayeira · Perek 18 (all)');
    for(const bad of ['chayeisarah-23-2','chayeisarah-24-1','chayeisarah-23'])assert.equal(c.isSection(bad),false,bad);
  }
});

test('open for sending: a whole perek or the whole parsha opens these Rashis, and the teacher sees a clear name',()=>{
  const open=require('../shared/submission-open-core.js');
  assert.equal(open.ruleCoversRashi('r:chayeisarah-23','chayeisarah-23-9'),true);
  assert.equal(open.ruleCoversRashi('r:chayeisarah','chayeisarah-23-17'),true);
  assert.equal(open.ruleCoversRashi('r:vayeira','chayeisarah-23-17'),false);
  assert.equal(open.ruleLabel('r:chayeisarah-23',core.sectionLabel),'Rashi · Chayei Sarah · Perek 23 (all)');
  assert.equal(open.ruleLabel('r:chayeisarah-23-9',core.sectionLabel),'Rashi · Chayei Sarah 23:9');
  const access=read('backend/functions/class-access-core.cjs');
  assert.match(access,/Object\.keys\(rashiRecording\.PASSAGES\)\.some\(key=>key\.startsWith\(id\+'-'\)\)/);
});

test('student page has a Chayei Sarah tile and shows the passage in Rashi script',()=>{
  const student=read('rashi-letters/student.html'),mic=read('rashi-letters/recordings.js');
  assert.match(student,/className='letter-pick-btn chayei-sarah-reading-tile'/);
  assert.match(student,/רש"י פרשת חיי שרה/);
  assert.match(student,/openParshaHub\('chayeisarah'\)/);
  assert.match(student,/openVayeiraHub\(\)/);
  assert.match(student,/\.letter-pick-btn\.chayei-sarah-reading-tile small\{font-family:'Mekorot Rashi'/);
  assert.match(mic,/chayeisarah:\{file:'data\/chayei-sarah-rashi\.json',name:'Parshas Chayei Sarah'\}/);
  assert.match(mic,/el\('span',isPassageId\(s\.id\)\?'rr-passage'/);
  assert.match(mic,/\.rr-passage\{font-family:"Mekorot Rashi"/);
});

test('grade alerts and the teacher legacy filter know Chayei Sarah',()=>{
  const G=require('../shared/grade-alerts-core.js');
  const items=G.fromRashi({'chayeisarah-23-9':{status:'approved',points:2,reviewedAt:5}},require('../rashi-letters/rashi-letter-marks-core.js'));
  assert.equal(items.length,1);
  assert.equal(items[0].title,'Parshas Chayei Sarah 23:9');
  assert.equal(G.rashiLabel('vayeira-18-8'),'Parshas Vayeira 18:8');
  const teacher=read('rashi-letters/teacher.html');
  assert.match(teacher,/!\/\^\[a-z\]\+-\\d\+-\\d\+\$\/\.test\(String\(r\.sectionId/);
});
