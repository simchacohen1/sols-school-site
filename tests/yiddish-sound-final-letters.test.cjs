// Sound Builder: a word that ends in kaf, mem, nun, fey or tzadi ends in the final letter (ך ם ן ף ץ),
// in the part the boy sees and in every choice for that part. Regression: גלייך was built as "גלייכ".
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ROOT=path.join(__dirname,'..');
const plain=s=>String(s).replace(/[֑-ׇ]/g,'');

function story1Profiles(){
 const src=fs.readFileSync(path.join(ROOT,'yiddish/app.js'),'utf8');
 const start=src.indexOf('const SOUND_PROFILES={');assert.ok(start>=0,'SOUND_PROFILES not found in yiddish/app.js');
 const end=src.indexOf('\n};',start);
 return vm.runInNewContext('('+src.slice(start+'const SOUND_PROFILES='.length,end+2)+')');
}
function story2Profiles(){
 const box={window:{}};
 vm.runInNewContext(fs.readFileSync(path.join(ROOT,'yiddish/story2/activities.js'),'utf8'),box);
 return box.window.YIDDISH_STORY_2_ACTIVITIES.sounds;
}

for(const [name,get] of [['Story 1',story1Profiles],['Story 2',story2Profiles]]){
 test(name+' Sound Builder words end in a final letter',()=>{
  const profiles=get();assert.ok(Object.keys(profiles).length>10,'expected Sound Builder words');
  for(const [yi,parts] of Object.entries(profiles)){
   const last=parts[parts.length-1];
   for(const shown of [last.raw,last.answer,...(last.choices||[])].filter(Boolean)){
    assert.ok(!/[כמנפצ]$/.test(plain(shown)),yi+': last part "'+shown+'" must use a final letter');
   }
  }
 });
}

test('גלייך is built ending in ך',()=>{
 const parts=story1Profiles()['גלייך'];
 assert.equal(parts.map(p=>plain(p.answer||p.raw)).join(''),'גלייך');
});
