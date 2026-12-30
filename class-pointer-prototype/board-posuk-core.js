'use strict';
// Class Pointer "🔤 Hebrew tiles": a whole activity from one posuk, with nothing to type.
//
//   order    the words come mixed up and the boxes are numbered 1, 2, 3…
//   meaning  each box says what a word means (our own Shorashim words only, never an outside translation)
//   shoresh  each box says a shoresh from our Shorashim word bank
//
// make() returns the activity that goes to the boys and, separately, the answers. The answers stay on the teacher's page:
// they are never part of the activity, a message or a saved board. Only the teacher's grid uses them (isRight, the small ✓).
// A word our words do not know is left out, never guessed: the teacher can fill it in. No DOM and no network here.
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.ClassPointerPosuk=api;
})(typeof window!=='undefined'?window:null,function(){
  const KINDS=['order','meaning','shoresh'];
  const INSTRUCTION={order:'Put the words in order',meaning:'Drag each word to its meaning',shoresh:'Drag each word to its shoresh'};
  const BASE_TOO='Drag each word to its shoresh or base word';
  // Built from code numbers so no invisible character ever sits in this file.
  const ch=String.fromCharCode,range=(a,b)=>ch(a)+'-'+ch(b);
  const MAQAF=ch(0x5be),DAGESH=ch(0x5bc),PATACH=ch(0x5b7),KAMATZ=ch(0x5b8),SEGOL=ch(0x5b6);
  const TROP=new RegExp('['+range(0x591,0x5af)+ch(0x5bd)+ch(0x5bf)+ch(0x5c0)+ch(0x5c3)+ch(0x5c4)+ch(0x5c5)+ch(0x5c6)+']','g');
  const POINTS='['+range(0x5b0,0x5c7)+']*',LETTER=new RegExp('['+range(0x5d0,0x5ea)+']'),POINTED=new RegExp('['+range(0x5b0,0x5bb)+ch(0x5c7)+']');

  // The words of a posuk as tiles: a maqaf ends a word (and stays on it), the end-of-posuk mark goes (it would give away the last word).
  // The mark may also be written as an ordinary colon (on the board, or in pasted text): the last word is still the same word.
  function words(text){
    return String(text||'').replace(TROP,'').replace(new RegExp(MAQAF,'g'),MAQAF+' ').split(/\s+/).map(w=>w.replace(/:+$/,'')).filter(w=>LETTER.test(w));
  }
  // Two spellings of the same word compare equal: marks in one order, no trop, no dagesh, one kind of kamatz and cholam, and
  // a chataf like its full vowel (the lists write both אֲשֶׁר and אַשֶׁר). Not in a first הֲ: that one asks a question.
  function norm(word){
    return String(word||'').replace(TROP,'').replace(new RegExp('['+MAQAF+DAGESH+'\\s]','g'),'')
      .replace(new RegExp(ch(0x5c7),'g'),KAMATZ).replace(new RegExp(ch(0x5ba),'g'),ch(0x5b9)).normalize('NFD')
      .replace(new RegExp(ch(0x5b1),'g'),SEGOL).replace(new RegExp(ch(0x5b3),'g'),KAMATZ)
      .replace(new RegExp('(.)'+ch(0x5b2),'g'),(all,letter,at)=>at===0&&letter==='ה'?all:letter+PATACH);
  }

  // Which Shorashim words may take "and" or "the" in front. A verb may not: וְנָתַן is "and he will give", not "and gave".
  const VERB=/^(said|come|grew|was|went|took|found|gave|get|saw|ate|gather|built|stole|speak|knew|can|add|will|hurry|make|sold|tell|fell|lift|left|stood|made|command|bought|put|broke|return|lay|sent|listen|shone|lost|chose|ran|chase|kept|hit|here|thought|sat|sleep|wore|pay|had|threw|held|split|stuck|cut|became|pulled|led|shook|took|forgave|wake|did|met|broke|hid|tore|run|rode|shouted|forgot|hung|desecrate|praise|capture)\b|^\w+ed\b/i;
  const SMALL=/^(maybe|not|to|we|you|between|he|she|they|this|there|as|because|all|why|before|what|who|until|on|only|under|after|if|i|that|also|here|like|toward|very|from|now|against|again|with|but|or|then|these|in it|today|tomorrow|yesterday|together|besides|so|when|therefore|always|at first|behold|by himself|his friend)\b/i;
  // Words that only look like a prefix and a shoresh: hundreds, names, to the mountain.
  const NOT_A_PREFIX=new Set(['מֵאוֹת','שֵׁמוֹת','שְׁמוֹת','הָהָרָה'].map(norm));
  const bare=gloss=>gloss.replace(/^(a|an|the) /i,'');

  // bank = ShorashimBank (shoresh-bank.js), vocab = FTT_CHUMASH_VOCAB (chumash-vocab.js).
  // list = ClassPointerWordList (board-word-list.js): reviewed words of one perek, each only for its own pesukim. May be left out.
  function lookup(bank,vocab,list){
    const listed=new Map();
    for(const part of list||[])for(const line of part.words.trim().split('\n')){
      const [word,pesukim,english,root]=line.trim().split('|'),why=root.startsWith('@')?root.slice(1):'';
      for(const pasuk of pesukim.split(','))listed.set([part.book,part.perek,pasuk,norm(word)].join(' '),{meaning:english,shoresh:why?'':root,why});
    }
    const meanings=new Map(),roots=new Map(),mixed=new Set();
    const setRoot=(key,id)=>{if(mixed.has(key))return;if(roots.has(key)&&roots.get(key)!==id){roots.delete(key);mixed.add(key);return}roots.set(key,id)};
    for(const r of bank?.ROOTS||[])for(const f of r.forms){
      const key=norm(f.he);if(!key)continue;
      setRoot(key,r.id);
      if(f.gloss&&!meanings.has(key))meanings.set(key,{text:f.gloss,noun:/^(a|an) /i.test(f.gloss)||(!/^to /.test(r.gloss)&&/^[a-z]+$/.test(f.gloss)&&!SMALL.test(f.gloss))});
    }
    for(const item of vocab||[]){
      const english=String(item.english||'').trim(),key=norm(item.front);
      if(!english||!key||/[/,]/.test(item.front))continue;
      if(!meanings.has(key))meanings.set(key,{text:english.toLowerCase().replace(/\bi\b/g,'I').replace(/^torah$/,'Torah'),noun:!VERB.test(english)&&!SMALL.test(english),small:SMALL.test(english)});
      const r=bank?.rootOfItem?.(item);if(r&&!roots.has(key))setRoot(key,r.id);
    }
    // At a pause one patach or segol turns into a kamatz (הָאָרֶץ, שָׁמָיִם). Used only when exactly one known word fits, only for
    // that one vowel, and never before a shva (יָלְדָה "she bore" is not יַלְדָּה "a girl").
    const OPENED=new RegExp('['+PATACH+SEGOL+']','g'),SHVA=ch(0x5b0),flat=key=>key.replace(OPENED,KAMATZ);
    const paused=map=>{const out=new Map();for(const key of map.keys()){const k=flat(key);out.set(k,(out.get(k)||[]).concat(key))}return out};
    const pausedMeanings=paused(meanings),pausedRoots=paused(roots);
    function pauseOf(key,known){
      let at=-1;
      for(let i=0;i<key.length;i++)if(key[i]!==known[i]){if(at>=0||key[i]!==KAMATZ)return false;at=i}
      return at>=0&&!(LETTER.test(key[at+1]||'')&&key[at+2]===SHVA);
    }
    function find(map,pausal,key){
      if(map.has(key))return map.get(key);
      const fits=(pausal.get(flat(key))||[]).filter(known=>pauseOf(key,known));
      return fits.length===1?map.get(fits[0]):null;
    }
    const cut=(key,letters,points)=>{const m=new RegExp('^['+letters+']'+(points?'['+points+']':POINTS)+'(?=['+range(0x5d0,0x5ea)+'])').exec(key);return m?key.slice(m[0].length):''};
    const OPEN=PATACH+KAMATZ+SEGOL;
    function meaningOf(key,after){
      const hit=find(meanings,pausedMeanings,key);if(hit)return hit;
      if(NOT_A_PREFIX.has(key))return null;
      if(!after){const rest=cut(key,'ו');if(rest){const m=meaningOf(rest,true);if(m&&(m.noun||m.small))return{text:'and '+m.text}}}
      for(const [letter,say] of [['ה','the '],['ב','in the '],['ל','to the '],['כ','like the ']]){
        const rest=cut(key,letter,OPEN),m=rest&&find(meanings,pausedMeanings,rest);
        if(m&&m.noun)return{text:say+bare(m.text),noun:true};
      }
      return null;
    }
    const PREFIX={ו:POINTS,ה:'['+OPEN+']',ש:SEGOL,מ:'['+ch(0x5b4)+ch(0x5b5)+']',ב:POINTS,ל:POINTS,כ:POINTS};
    function rootOf(key,depth=0){
      if(NOT_A_PREFIX.has(key))return null;
      const hit=find(roots,pausedRoots,key);if(hit)return hit;
      if(depth>1)return null;
      const points=PREFIX[key[0]];if(!points||(depth&&key[0]==='ו'))return null;
      // The shin's own dot comes with its vowel.
      const m=new RegExp('^.'+(key[0]==='ש'?'(?:'+ch(0x5c1)+points+'|'+points+ch(0x5c1)+')':points)).exec(key),rest=m?key.slice(m[0].length):'';
      return rest.length>3&&LETTER.test(rest[0])?rootOf(rest,depth+1):null;
    }
    return{
      // What the reviewed list says about a word in this pasuk: {meaning,shoresh,why}, or nothing.
      at:(word,place)=>place?listed.get([place.book,place.perek,place.pasuk,norm(word)].join(' ')):undefined,
      meaning:word=>meaningOf(norm(word),false)?.text||'',
      shoresh:word=>{const id=rootOf(norm(word)),r=id&&bank.BY_ID.get(id);return r?r.disp.replace(new RegExp(MAQAF,'g'),''):''}
    };
  }

  // The same letters can mean something else in one pasuk. Each entry is for that one place only; everywhere else the word keeps
  // its usual meaning. next = the words after it, so the place is also known when the pasuk was pasted and nobody told us where it is
  // from. (The English is of the word by itself: וַיָּקׇם of the field is still "and he got up", and הָעֵץ is "the tree".)
  const IN_CONTEXT=[
    // The years of Sarah's life, not "two".
    {book:'Bereishis',perek:23,pasuk:1,word:'שְׁנֵי',next:['חַיֵּי','שָׂרָה'],meaning:'the years of'},
    // The border of the field, not of a person.
    {book:'Bereishis',perek:23,pasuk:17,word:'גְּבֻלוֹ',before:['בְּכׇל'],next:['סָבִיב'],meaning:'its border'}
  ].map(c=>({...c,key:norm(c.word),prior:(c.before||[]).map(norm),after:c.next.map(norm)}));
  // place = {book,perek,pasuk} when the words were picked, nothing when they were pasted.
  function inContext(list,i,place){
    const key=norm(list[i]);
    return IN_CONTEXT.find(c=>c.key===key&&(place?c.book===place.book&&c.perek===place.perek&&c.pasuk===place.pasuk:c.after.every((w,n)=>norm(list[i+1+n])===w)&&c.prior.every((w,n)=>norm(list[i-c.prior.length+n])===w)));
  }

  // One row for each word: {word,label}. An empty label = we do not know it (the word is left out unless the teacher fills it in).
  function rows(kind,list,find,place=null){
    return list.map((word,i)=>{
      if(kind==='order')return{word,label:String(i+1)};
      if(!find)return{word,label:''};
      const own=find.at?.(word,place),special=kind==='meaning'?inContext(list,i,place):null;
      if(kind==='shoresh'&&own?.why)return{word,label:''};
      return{word,label:own?.[kind]||special?.meaning||find[kind](word)};
    });
  }

  // Why a word is left out, so a teacher can tell "nothing to ask here" from "not in our list yet":
  //   'small'   a small word like אֶת or אֲשֶׁר: there is nothing to match (אֶת has no English word; a pronoun or a "to / on" word
  //             is not practiced as a shoresh). Only the words written here, never a guess.
  //   'name', 'number'  has no shoresh to practice
  //   'ask'     its shoresh is not agreed on, so the teacher decides
  //   'unknown' not in our word lists
  const ET=new Set(['אֵת','אֶת','וְאֵת','וְאֶת'].map(norm));
  const NO_SHORESH=new Set(('אֵת אֶת אֲשֶׁר כִּי אֶל עַל עַד לֹא אַל אִם גַּם מִן עִם אוֹ פֶּן אַךְ רַק נָא הֵן לוּ הִנֵּה מָה מִי שָׁם פֹּה הוּא הִיא אֲנִי אָנֹכִי אַתָּה הֵם זֶה זֹאת '+
    'לוֹ לִי לָךְ לְךָ לָהּ לָהֶם לָכֶם לָנוּ בּוֹ בָּהּ בִּי בָּם אֵלָיו אֵלַי אֵלֶיךָ עָלָיו עָלַי אִתּוֹ אִתִּי אֹתוֹ אוֹתוֹ אֹתָהּ אֹתִי').split(' ').flatMap(w=>[w,'וְ'+w]).map(norm));
  function why(kind,word,find,place){
    if(kind==='meaning'){return ET.has(norm(word))?'small':'unknown'}
    return find?.at?.(word,place)?.why||(NO_SHORESH.has(norm(word))?'small':'unknown');
  }

  // ---------- One pasuk or many ----------
  // passages = [{text, mark:'ג', part:[first,last]|null, place:{book,perek,pasuk}|null}]. sourceWords cuts a text into its words
  // (ClassPointerTiles.sourceWords), so "at" is the place of a word in the text that is written on the board.
  // One row for each word: {word, label, why, at, p (which passage), mark}. Each pasuk is read by itself, so a word that means
  // something else in one pasuk never gets that meaning in another.
  function passageRows(kind,passages,find,sourceWords){
    return passages.flatMap((passage,p)=>{
      // The same words with their trop (only when the passage has them). It is for showing: every word is looked up without it.
      const sung=passage.trop?sourceWords(passage.trop):[];
      const all=sourceWords(passage.text).map((text,at)=>({word:words(text)[0],at})).filter(w=>w.word);
      const part=passage.part?[Math.min(...passage.part),Math.max(...passage.part)]:null,list=all.map(w=>w.word);
      return rows(kind,list,find,passage.place||null).map((r,i)=>({...r,at:all[i].at,p,mark:passage.mark||'',...(sung[all[i].at]?{trop:sung[all[i].at].replace(/:+$/,'')}:{}),...(r.label?{}:{why:why(kind,r.word,find,passage.place||null)})}))
        .filter(r=>!part||(r.at>=part[0]&&r.at<=part[1]));
    });
  }
  // The boards for these rows, in the order of the sefer: {boards:[{activity,answers,passages:[p…],piece:[1,2]|null}], skipped:[p…]}.
  // Every board has the whole text of each pasuk it is about. together: as many whole pesukim on a board as fits(activity) allows;
  // otherwise a board for each. A pasuk that is too long for one board gets two or more, each about its own part (the rest lighter).
  // skipped = a pasuk that no board could be made for: fewer than two words with something to match.
  function boardsFrom(kind,passages,list,{limits,fits,together=true,rand=Math.random}){
    const out=[],skipped=[],usable=p=>list.filter(r=>r.p===p&&String(r.word||'').trim()&&String(r.label||'').trim());
    const build=(ps,own,span)=>{
      if(ps.length>(limits.passages||12))return null;
      const made=api.make(kind,own,limits,rand);if(made.error)return null;
      made.activity.source=ps.map(p=>{const part=span||passages[p].part;return{mark:ps.length>1?passages[p].mark||'':'',text:passages[p].text,...(passages[p].trop?{trop:passages[p].trop}:{}),...(part?{part:[Math.min(...part),Math.max(...part)]}:{})}});
      return fits(made.activity)?made:null;
    };
    let open=null;
    const close=()=>{if(!open)return;if(open.made)out.push({...open.made,passages:open.ps,piece:null});else skipped.push(...open.ps);open=null};
    passages.forEach((_,p)=>{
      const own=usable(p);
      if(open&&together){
        const ps=open.ps.concat(p),rowsNow=open.rows.concat(own),made=build(ps,rowsNow);
        if(made||(rowsNow.length<2&&ps.length<=(limits.passages||12))){open={ps,rows:rowsNow,made};return}
      }
      close();
      const made=build([p],own);
      if(made||own.length<2){open={ps:[p],rows:own,made};if(!together)close();return}
      // Too long for one board: equal parts, as few as fit.
      for(let n=2;n<=Math.floor(own.length/2);n++){
        const cut=Array.from({length:n},(_,i)=>own.slice(Math.round(i*own.length/n),Math.round((i+1)*own.length/n)));
        const all=cut.map(rowsOf=>build([p],rowsOf,[rowsOf[0].at,rowsOf[rowsOf.length-1].at]));
        if(all.every(Boolean)){all.forEach((m,i)=>out.push({...m,passages:[p],piece:[i+1,n]}));return}
      }
      skipped.push(p);
    });
    close();
    return{boards:out,skipped:skipped.sort((a,b)=>a-b)};
  }

  function mix(list,rand){
    const out=list.slice();
    for(let i=out.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[out[i],out[j]]=[out[j],out[i]]}
    return out;
  }
  // rows -> {activity, answers} or {error}. Each box takes one tile, so a shoresh that is in the posuk twice has two boxes.
  // answers[box id] = every tile that is right there: the same word again, or another word with the same label.
  function make(kind,list,limits,rand=Math.random){
    const use=list.map(r=>({word:String(r.word||'').trim(),label:String(r.label||'').replace(/\s+/g,' ').trim(),mark:r.mark||'',trop:r.trop||''})).filter(r=>r.word&&r.label);
    if(use.length<2)return{error:'At least two words are needed.'};
    if(use.length>limits.tiles)return{error:'That is '+use.length+' words. Please use up to '+limits.tiles+' at a time.'};
    const long=use.find(r=>r.word.length>limits.tileText);
    if(long)return{error:'The word '+long.word+' is too long for one tile.'};
    // The same word in two pesukim, with another meaning in each: the letter of its pasuk goes on the tile, so it is clear which is which.
    for(const r of use)r.apart=!!r.mark&&use.some(o=>o.mark&&o.mark!==r.mark&&norm(o.word)===norm(r.word)&&o.label.toLowerCase()!==r.label.toLowerCase())&&(r.word+' ('+r.mark+')').length<=limits.tileText;
    let order=use.map((_,i)=>i);
    const inPlace=o=>o.every((n,i)=>norm(use[n].word)===norm(use[i].word));
    for(let i=0;i<12;i++){order=mix(order,rand);if(!inPlace(order))break}
    if(inPlace(order))order.push(order.shift());
    const label=r=>r.label.slice(0,limits.label);
    const tiles=order.map((n,i)=>{const {word,trop,apart,mark}=use[n],end=apart?' ('+mark+')':'';return{id:'t'+(i+1),text:word+end,...(trop?{trop:trop+end}:{})}});
    const boxes=use.map((r,i)=>({id:'b'+(i+1),label:label(r)})),answers={};
    use.forEach((r,i)=>{
      answers['b'+(i+1)]=order.map((n,at)=>({row:use[n],id:'t'+(at+1)}))
        .filter(t=>(norm(t.row.word)===norm(r.word)&&(!(r.apart&&t.row.apart)||t.row.mark===r.mark))||(kind!=='order'&&label(t.row).toLowerCase()===label(r).toLowerCase())).map(t=>t.id);
    });
    // A label with nekudos is the base word of a noun, and the instruction says so.
    const base=kind==='shoresh'&&use.some(r=>POINTED.test(r.label));
    return{activity:{kind:'tiles',tiles,boxes,instruction:base?BASE_TOO:INSTRUCTION[kind]||''},answers};
  }
  // Is every box filled with a right tile? (Teacher's page only.)
  function isRight(answers,state){
    if(!answers||!Array.isArray(state))return false;
    const at=new Map(state.filter(t=>t.box).map(t=>[t.box,t.id])),ids=Object.keys(answers);
    return ids.length>0&&ids.every(box=>answers[box].includes(at.get(box)));
  }
  // Check answers (teacher's page only): which boxes hold a right word. null until every box has a word, so nothing is given away early.
  function score(answers,state){
    if(!answers||!Array.isArray(state))return null;
    const at=new Map(state.filter(t=>t.box).map(t=>[t.box,t.id])),ids=Object.keys(answers),marks={};
    if(!ids.length||!ids.every(box=>at.has(box)))return null;
    for(const box of ids)marks[box]=answers[box].includes(at.get(box));
    return{marks,right:ids.filter(box=>marks[box]).length,total:ids.length};
  }
  const api={KINDS,INSTRUCTION,words,norm,lookup,rows,passageRows,boardsFrom,make,isRight,score};
  return api;
});
