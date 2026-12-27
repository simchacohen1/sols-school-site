'use strict';
// "Pick a pasuk" / "Pick a Mishnah" and "Just show text" (board-source-core.js, board-source-picker.js): what is picked, the order
// and spelling of the words, how they are laid out on a board, and that no translation or answer key is loaded.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const S=require('../class-pointer-prototype/board-source-core.js');
const Cycle=require('../chazara-cycle/cycle-core.js');
const {hebNum}=Cycle;
const width=line=>[...line].filter(c=>!/[\u0591-\u05c7]/.test(c)||c==='־').length*.5;   // about half an em for each letter
const pick=(nums,extra={})=>({kind:'pasuk',book:'Bereishis',bookHebrew:'בראשית',perek:23,nums,texts:Object.fromEntries(Array.from({length:20},(_,i)=>[i+1,'מִלָּה'+(i+1)+' אֶת־הָאָרֶץ סוֹף׃'])),part:null,...extra});
const flat=pages=>pages.flatMap(p=>p.lines.map(l=>l.text)).join(' ');

test('tapping adds and takes away; a range works from either end; always in the order of the sefer',()=>{
  assert.deepEqual(S.tap([],7),[7]);
  assert.deepEqual(S.tap([7],3),[3,7]);
  assert.deepEqual(S.tap([3,7],7),[3]);
  assert.deepEqual(S.tap([4],8,4),[4,5,6,7,8]);
  assert.deepEqual(S.tap([8],4,8),[4,5,6,7,8]);
  assert.deepEqual(S.tap([1,8],4,8),[1,4,5,6,7,8]);
  assert.deepEqual(S.order([5,1,5,0,-2,2.5]),[1,5]);
  assert.deepEqual(S.runs([8,3,4,5]),[[3,5],[8,8]]);
});

test('the reference names exactly what was picked',()=>{
  assert.equal(S.refOf(pick([3,4,5,8]),hebNum),'בראשית פרק '+hebNum(23)+', פסוק '+hebNum(3)+'–'+hebNum(5)+', '+hebNum(8));
  assert.match(S.refOf(pick([2],{kind:'mishnah',bookHebrew:'ברכות'}),hebNum),/^משנה ברכות פרק .*, משנה /);
  assert.match(S.refOf(pick([2],{part:[0,1]}),hebNum),/\(חלק\)$/);
  assert.doesNotMatch(S.refOf(pick([2],{part:[0,3]}),hebNum),/חלק/,'every word is not a part');
});

test('all on one board, or one board for each pasuk, in order whatever was tapped first',()=>{
  const all=S.boardsOf(pick([9,2,5]),hebNum,true),each=S.boardsOf(pick([9,2,5]),hebNum,false);
  assert.equal(all.length,1);assert.deepEqual(all[0].items.map(i=>i.n),[2,5,9]);
  assert.deepEqual(all[0].items.map(i=>i.mark),[2,5,9].map(hebNum));
  assert.deepEqual(each.map(b=>b.items.map(i=>i.n)),[[2],[5],[9]]);
  assert.ok(each.every(b=>b.items[0].mark===''));
  assert.deepEqual(S.boardsOf(pick([]),hebNum,true),[]);
});

test('a phrase of one pasuk keeps its maqaf, from whichever end it was tapped',()=>{
  const text='וַיָּקָם אַבְרָהָם וַיִּשְׁתַּחוּ לְעַם־הָאָרֶץ לִבְנֵי־חֵת׃';
  assert.deepEqual(S.words(text),['וַיָּקָם','אַבְרָהָם','וַיִּשְׁתַּחוּ','לְעַם־','הָאָרֶץ','לִבְנֵי־','חֵת׃']);
  assert.equal(S.phrase(text,[2,4]),'וַיִּשְׁתַּחוּ לְעַם־הָאָרֶץ');
  assert.equal(S.phrase(text,[4,2]),S.phrase(text,[2,4]));
  assert.equal(S.phrase(text,null),text);
  assert.equal(S.phrase(text,[0,99]),text);
});

test('every word reaches the board once, in order, unchanged; words tied by a maqaf are not split',()=>{
  for(const nums of [[1],[1,2,3],Array.from({length:20},(_,i)=>i+1)]){
    const p=pick(nums),board=S.boardsOf(p,hebNum,true)[0],pages=S.pagesOf(board,{width,aspect:16/9});
    assert.equal(flat(pages),board.items.map(i=>(i.mark?i.mark+'. ':'')+i.text).join(' '));
    for(const page of pages)for(const line of page.lines)assert.ok(!line.text.endsWith('־'));
  }
});

test('the letters stay large, lines stay inside the page and never touch; too much goes to the next page',()=>{
  for(const aspect of [16/9,4/3,2.1])for(let n=1;n<=20;n++){
    const pages=S.pagesOf(S.boardsOf(pick(Array.from({length:n},(_,i)=>i+1)),hebNum,true)[0],{width,aspect});
    for(const page of pages){
      assert.ok(page.size>=.037,'readable');assert.ok(page.lines.length);
      page.lines.forEach((l,i)=>{
        assert.ok(l.y>.035+.021*1.25*aspect,'under the title');
        assert.ok(l.y+page.size*1.25*aspect<=.966,'inside the page');
        assert.ok(width(l.text)*page.size<=.9001,'inside the margins');
        if(i)assert.ok(l.y-page.lines[i-1].y>=page.size*1.25*aspect-1e-9,'lines do not touch');
      });
    }
  }
});

test('one very long mishnah continues on more pages, and more than the limit is refused, not cut',()=>{
  const text=Array(500).fill('מִלָּה').join(' '),board={title:'א',items:[{n:1,mark:'',text}]};
  const pages=S.pagesOf(board,{width,aspect:16/9});
  assert.ok(pages.length>1);assert.equal(flat(pages),text);
  assert.match(S.titleOf(pages[1],hebNum),/דף/);
  assert.equal(S.pagesOf(board,{width,aspect:16/9,max:1}),null);
});

test('the marks are accepted unchanged by the teacher’s board and fit the limits of a boy’s board',()=>{
  const Core=require('../class-pointer-prototype/classroom-core.js');
  const page=S.pagesOf(S.boardsOf(pick([1,2,3,4,5,6]),hebNum,true)[0],{width,aspect:16/9})[0];let n=0;
  const mine=S.teacherMarks(page,{width,aspect:16/9,hebNum,block:()=>'s'+(++n)});
  assert.deepEqual(mine.map(m=>Core.cleanStroke(m)?.text),mine.map(m=>m.text));
  assert.equal(mine.slice(1).map(m=>m.text).join(' '),flat([page]));
  assert.ok(mine.every(m=>m.font==='david'));
  const boys=S.boardMarks(page,{width,hebNum,id:()=>'t'+(++n)});
  for(const m of boys){assert.ok(m.text.length<=200&&m.text.split('\n').length<=8);assert.equal(m.points.length,1);assert.ok(m.points[0].x>=0&&m.size>=.01&&m.size<=.08)}
  assert.equal(boys.slice(1).map(m=>m.text.replace(/\n/g,' ')).join(' '),flat([page]));
  assert.equal(new Set(boys.map(m=>m.id)).size,boys.length);
});

test('the Mishnah text is complete for every maseches the picker offers',()=>{
  const list=JSON.parse(read('record-mishnayos/data/masechtos.json'));
  assert.equal(list.length,63);
  for(const m of list){
    const sefer=JSON.parse(read('record-mishnayos/data/'+m.file));
    assert.equal(sefer.perakim.length,m.perakim,m.key);
    sefer.perakim.forEach((p,i)=>{assert.equal(p.perek,i+1,m.key);p.mishnayos.forEach((x,j)=>{assert.equal(x.mishnah,j+1);assert.ok(x.text.trim())})});
  }
});

test('Put it in order is no longer offered, but a board saved with it still works',()=>{
  const s=read('class-pointer-prototype/student-boards.js');
  assert.doesNotMatch(s,/\['order',/);assert.match(s,/\['meaning',/);assert.match(s,/\['shoresh',/);
  const P=require('../class-pointer-prototype/board-posuk-core.js'),T=require('../class-pointer-prototype/board-tiles-core.js');
  const old=P.make('order',P.rows('order',['אָב','בֵּן','אֵם']),T.LIMITS).activity;
  assert.deepEqual(T.cleanActivity(JSON.parse(JSON.stringify(old))),old);
});

test('the picker reads only the Hebrew text: no English translation, no answer key, and nothing is sent by picking',()=>{
  const s=read('class-pointer-prototype/board-source-picker.js');
  assert.doesNotMatch(s,/\.en\.json|_answer-key|fetchChapterTranslation|firebase|\.send\(/i);
  assert.match(s,/record-mishnayos\/data\//);
  const html=read('class-pointer-prototype/classroom.html'),at=f=>html.indexOf('src="'+f);
  assert.ok(at('board-source-core.js')>0&&at('board-source-core.js')<at('board-source-picker.js')&&at('board-source-picker.js')<at('student-boards.js'));
});

test('adding to the teacher’s whiteboard never opens a new one over it, and asks first when students can see it',()=>{
  const s=read('class-pointer-prototype/student-boards.js'),a=s.slice(s.indexOf('async function wordsToTeacher'),s.indexOf('async function wordsToStudents'));
  assert.ok(a.indexOf('await window.ClassPointerPresentation?.bringBack()')>0&&a.indexOf('bringBack')<a.indexOf('openWhiteboard'),'a whiteboard that was set aside comes back first');
  assert.match(a,/restoreParkedBoard/);assert.match(a,/isBoardShared\?\.\(\)&&!confirm/);assert.match(a,/addImportedPages/);
  assert.doesNotMatch(a,/shareBoard|sendActivity|sendPieces/);
});

test('a whiteboard that was set aside comes back whole and private before words are added, and is not lost if it cannot',()=>{
  // Found on staging: the board said it was open before its pages were back, and the old pages wiped out the new one.
  const d=read('class-pointer-prototype/teacher-dashboard.js'),p=read('class-pointer-prototype/pdf-mode.js');
  assert.match(d,/bringBack\(\)\{[\s\S]{0,140}await window\.ClassPointerPdf\.resumeHeld\(\{share:false\}\)/);
  assert.match(p,/if\(options\.share===false\)s\.shared=false;/);
  assert.match(p,/ok=await importWhiteboard\(s\.saved\);if\(!ok\)held=s/);
});

test('the end of a pasuk is a plain colon on the board, so it never sits on the last letter; nothing else changes',()=>{
  const board=S.boardsOf(pick([2]),hebNum,true)[0];
  assert.equal(board.items[0].text,pick([2]).texts[2].replace('\u05c3',':'));
  assert.ok(board.items[0].text.endsWith(':'));
});

test('Style: the look of a passage changes only its look, and the words always fit in readable letters',()=>{
  assert.equal(S.cleanStyle({font:'david',size:'huge',color:'#c62828',space:'x'}),null,'the usual look and unknown values are not kept');
  const board=S.boardsOf(pick([1,2,3,4,5,6]),hebNum,true)[0],words=flat(S.pagesOf(board,{width}));
  for(const size of [undefined,'small','medium','large','xlarge'])for(const space of [undefined,'wide'])for(const place of [undefined,'middle']){
    const pages=S.pagesOf({...board,style:{font:'frank',size,color:'#7b1fa2',bold:true,space,place}},{width});
    assert.equal(flat(pages),words,'the same words in the same order');
    for(const page of pages){
      assert.ok(page.size>=.037,'never tiny');
      if(size)assert.equal(page.size,S.STYLE.sizes[size]);
      const tall=page.size*1.25*16/9;
      page.lines.forEach((l,i)=>{assert.ok(l.y+tall<=.9651&&width(l.text)*page.size<=.9001);if(i)assert.ok(l.y-page.lines[i-1].y>=tall*(space?1.4:1)-1e-9)});
      const boys=S.boardMarks(page,{width,hebNum,id:()=>'t1'}).slice(1),mine=S.teacherMarks(page,{width,aspect:16/9,hebNum,block:()=>'ab'}).slice(1);
      for(const m of [...boys,...mine]){assert.equal(m.font,'frank');assert.equal(m.color,'#7b1fa2');assert.equal(m.bold,true)}
      assert.equal(boys.map(m=>m.text).join('\n'),page.lines.map(l=>l.text).join('\n'));
      if(space)assert.ok(boys.every(m=>!m.text.includes('\n')),'lines far apart are pieces of their own');
    }
  }
});

test('Style: the usual look is what it was, in the regular weight',()=>{
  const board=S.boardsOf(pick([1]),hebNum,true)[0],page=S.pagesOf(board,{width})[0];
  assert.equal(page.style,undefined);
  const [title,body]=S.boardMarks(page,{width,hebNum,id:()=>'t1'});
  assert.equal(title.bold,true);assert.equal(body.plain,true);assert.equal(body.bold,undefined);assert.equal(body.font,'david');assert.equal(body.color,'#1f2937');
  assert.match(read('class-pointer-prototype/student-boards.js'),/if\(s\.plain===true\)out\.plain=true;/,'a boy\u2019s board keeps it');
});

test('Style: the note about changing words later is only for text, since tiles keep the look they were sent with',()=>{
  const s=read('class-pointer-prototype/board-source-picker.js');
  assert.match(s,/!tiles&&LATER\]/);assert.match(s,/LATER='Words you show as text /);
});
