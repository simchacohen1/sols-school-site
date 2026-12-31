'use strict';
// How many words of the Chumash the Hebrew Tiles window (Class Pointer) already knows. Reads files only; changes nothing.
//   node scripts/hebrew-tiles-coverage.cjs                    one line for each sefer
//   node scripts/hebrew-tiles-coverage.cjs Bereishis          one line for each perek
//   node scripts/hebrew-tiles-coverage.cjs Bereishis 24       every word: word | English | shoresh or base word, or why there is none
//   node scripts/hebrew-tiles-coverage.cjs Bereishis --missing 100   the words missing most often, with how many times
// "English" counts a word that has English, or אֶת, which has none. "Shoresh" counts a word that has one, or a reason why not
// (a name, a number, a small word, the teacher decides). Anything else is "not in our list".
const fs=require('node:fs'),path=require('node:path'),root=path.join(__dirname,'..');
const P=require('../class-pointer-prototype/board-posuk-core.js'),T=require('../class-pointer-prototype/board-tiles-core.js'),Text=require('../chazara-cycle/pesukim-text.js');
const vocab=(()=>{const window={};new Function('window',fs.readFileSync(path.join(root,'shorashim/chumash-vocab.js'),'utf8'))(window);return window.FTT_CHUMASH_VOCAB})();
const find=P.lookup(require('../shorashim/shoresh-bank.js'),vocab,require('../class-pointer-prototype/board-word-list.js'));
const books=JSON.parse(fs.readFileSync(path.join(root,'weekly-quiz/torah-pointed.json'),'utf8')).books;
const NAMES={Bereishis:'Genesis',Shemos:'Exodus',Vayikra:'Leviticus',Bamidbar:'Numbers',Devarim:'Deuteronomy'};
function pasuk(book,perek,n){
  const text=Text.cleanPasuk(books[NAMES[book]][perek-1][n-1],book,perek,n),passage=[{text,mark:'',part:null,place:{book,perek,pasuk:n}}];
  const roots=P.passageRows('shoresh',passage,find,T.sourceWords);
  return P.passageRows('meaning',passage,find,T.sourceWords).map((m,i)=>({word:m.word,english:m.label,shoresh:roots[i].label,why:roots[i].why||'',whyNot:m.why||'',hasEnglish:!!m.label||m.why==='small',hasShoresh:!!roots[i].label||roots[i].why!=='unknown'}));
}
const perekWords=(book,perek)=>books[NAMES[book]][perek-1].flatMap((_,i)=>pasuk(book,perek,i+1));
const count=words=>({words:words.length,english:words.filter(w=>w.hasEnglish).length,shoresh:words.filter(w=>w.hasShoresh).length});
const line=(name,c)=>name.padEnd(12)+String(c.words).padStart(7)+' words   English '+String(c.english).padStart(6)+' ('+Math.floor(c.english/c.words*100)+'%)   shoresh or reason '+String(c.shoresh).padStart(6)+' ('+Math.floor(c.shoresh/c.words*100)+'%)';
if(require.main===module){
  const [book,...rest]=process.argv.slice(2);
  if(book&&!NAMES[book])throw new Error('Use one of: '+Object.keys(NAMES).join(', '));
  const all=name=>books[NAMES[name]].flatMap((_,i)=>perekWords(name,i+1));
  if(!book)for(const name of Object.keys(NAMES))console.log(line(name,count(all(name))));
  else if(rest[0]==='--missing'){
    const seen=new Map();for(const w of all(book))if(!w.hasEnglish){const key=P.norm(w.word),at=seen.get(key)||{word:w.word,n:0};at.n++;seen.set(key,at)}
    const list=[...seen.values()].sort((a,b)=>b.n-a.n);console.log(list.length+' different words, '+list.reduce((s,w)=>s+w.n,0)+' places');
    for(const w of list.slice(0,Number(rest[1])||50))console.log(String(w.n).padStart(5)+'  '+w.word);
  }else if(rest[0])books[NAMES[book]][rest[0]-1].forEach((_,i)=>console.log(rest[0]+':'+(i+1)+'\n'+pasuk(book,+rest[0],i+1).map(w=>w.word+' | '+(w.english||'('+w.whyNot+')')+' | '+(w.shoresh||'('+w.why+')')).join('\n')));
  else books[NAMES[book]].forEach((_,i)=>console.log(line('Perek '+(i+1),count(perekWords(book,i+1)))));
}
module.exports={pasuk,perekWords,count};
