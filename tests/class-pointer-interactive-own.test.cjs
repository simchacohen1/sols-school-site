'use strict';
// Class Pointer Interactive, "Each boy gets his own copy": the teacher chooses the mode; in own-copy mode every boy runs the
// activity in the same locked frame, with the Teacher Labs helper (save / load / Follow me), boys obey only the teacher's
// connection and tell him only their own page number, and the one-boy-at-a-time control mode is unchanged.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const Core=require('../class-pointer-prototype/interactive-core.js');
const Follow=require('../labs/follow.js');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const mode=read('class-pointer-prototype/interactive-mode.js');
const view=read('class-pointer-prototype/interactive-view.js');

test('the teacher chooses: everyone watches my copy (as today) or each boy gets his own copy',()=>{
  assert.deepEqual(Core.MODES,['watch','own']);
  assert.match(mode,/👀 Everyone watches my copy/);
  assert.match(mode,/📘 Each boy gets his own copy/);
  assert.match(mode,/const mode=await chooseMode\(name\);if\(!mode\)return;/,'a new file asks first');
  assert.match(mode,/const name=file\.name\|\|saved\.name,mode=await chooseMode\(name\)/,'My files Open asks too');
  assert.match(read('class-pointer-prototype/teacher-files.js'),/if\(ok===null\)\{say\(''\);return false\}/,'Cancel in the dialog is not an error');
  // Opened from My files (itself a modal dialog), the choice must be a modal dialog too, or it hides behind that window.
  assert.match(mode,/const back=h\('dialog','cpia-choose'\)/);
  assert.match(mode,/document\.body\.append\(back\);back\.showModal\(\)/);
});

test('own copies run in the same locked frame with the same policy, and the Labs helper inside it',()=>{
  assert.match(mode,/frame\.srcdoc=ownMode\?Core\.buildSrcdoc\(html,\{agent:labsText\+wordsCode\+fitText,session:id\}\)/);
  assert.match(view,/frame\.setAttribute\('sandbox',Core\.SANDBOX\)/);
  assert.match(view,/frame\.srcdoc=Core\.buildSrcdoc\(html,\{agent:labsText\+\(fitText\|\|''\),session:v\.id\}\)/);
  assert.doesNotMatch(view,/allow-same-origin|allow-top-navigation|allow-popups|allow-forms|allow-modals/);
  const out=Core.buildSrcdoc('<html><head><script>tool()</script></head><body></body></html>',{agent:'HELPER();',session:'s1'});
  assert.ok(out.indexOf("connect-src 'none'")<out.indexOf('HELPER();')&&out.indexOf('HELPER();')<out.indexOf('tool()'),'policy, then helper, then the tool');
  for(const f of [mode,view])assert.match(f,/\.\.\/labs\/sols-lab\.js/);
});

test('a boy accepts an own copy only in the expected shape; saving needs a real teacher and My files id',()=>{
  const base={type:'ia-own',id:'abc',name:'Quiz<b>',teacher:'t1',file:'f_1'};
  assert.deepEqual(Core.cleanOwnStart(base),{id:'abc',name:'Quizb',teacher:'t1',file:'f_1',save:true});
  assert.equal(Core.cleanOwnStart({...base,file:''}).save,false);
  assert.equal(Core.cleanOwnStart({...base,teacher:'a/b'}).save,false);
  assert.equal(Core.cleanOwnStart({...base,file:'../x'}).save,false);
  assert.equal(Core.cleanOwnStart({...base,type:'ia-start'}),null);
  assert.equal(Core.cleanOwnStart({...base,id:''}),null);
  assert.equal(Core.cleanOwnStart({...base,id:'x'.repeat(81)}),null);
});

test('Follow me messages are checked and timed by the boy\'s own clock; a page report is 0 to 500 only',()=>{
  assert.deepEqual(Core.cleanFollow({type:'ia-follow',on:true,page:3,total:4},1000),{on:true,page:3,total:4,at:1000});
  assert.deepEqual(Core.cleanFollow({type:'ia-follow',on:'yes',page:2,total:1},5),{on:false,page:2,total:2,at:5});
  for(const page of [0,501,1.5,'2',null])assert.equal(Core.cleanFollow({type:'ia-follow',on:true,page,total:4},1),null);
  assert.equal(Core.cleanPageReport({type:'ia-page',page:0}),0);
  assert.equal(Core.cleanPageReport({type:'ia-page',page:7}),7);
  for(const page of [-1,501,2.5,'3'])assert.equal(Core.cleanPageReport({type:'ia-page',page}),null);
  assert.equal(Core.cleanPageReport({type:'ia-tap',page:1}),null);
});

test('only the teacher leads: boys obey ia-follow from his connection; a boy sends only his own page number',()=>{
  // The boy's page: ia-follow is handled only inside fromTeacher (messages from the teacher's connection).
  assert.match(view,/if\(message\.type==='ia-follow'\)\{\s*if\(view\.own&&Core\)\{const s=Core\.cleanFollow\(message,Date\.now\(\)\)/);
  assert.match(view,/writeSeen:page=>\{sendTeacher\(\{type:'ia-page',id:v\.id,page\}\)\}/);
  assert.doesNotMatch(view,/sendTeacher\(\{type:'ia-follow'/,'a boy can never send Follow me');
  // The teacher's page: a page report only updates that boy's own entry, and only in own-copy mode.
  assert.match(mode,/if\(message\.type==='ia-page'\)\{[\s\S]{0,200}if\(state\.mode!=='own'\)return;[\s\S]{0,120}Core\.cleanPageReport\(message\),key=Core\.studentKey\(member\)/);
  assert.match(mode,/own\.seen\[key\]=\{page,at:Date\.now\(\)\}/);
});

test('Follow me over the lesson connection: on locks every boy to the teacher\'s page, a late boy lands there, off frees them',async()=>{
  // The same Follow me logic as Labs, wired to message passing instead of the database.
  const timers={setInterval:()=>1,clearInterval:()=>{},setTimeout:()=>1,clearTimeout:()=>{}};
  let now=1000;const boys={},sent=[];
  function boy(name){
    const pushed=[];let cb=null;
    const ctl=Follow.student({...timers,now:()=>now,push:(t,d)=>pushed.push([t,d]),store:{watchState:f=>{cb=f;return()=>{}},writeSeen:p=>sent.push([name,p]),clearSeen:()=>{}}});
    boys[name]={ctl,pushed,deliver:m=>{const s=Core.cleanFollow(m,now);if(s&&cb)cb(s)}};
    return boys[name];
  }
  const views=[];let state=null;
  const teacher=Follow.teacher({...timers,now:()=>now,push:()=>{},onView:v=>views.push(v),
    store:{watchState:()=>()=>{},setState:s=>{state={type:'ia-follow',...s};for(const b of Object.values(boys))b.deliver(state);return true},watchSeen:()=>()=>{}}});
  const a=boy('a');a.ctl.toolPage({page:1,total:4});
  teacher.toolPage({page:3,total:4});
  await teacher.setOn(true);
  assert.deepEqual(a.pushed.slice(-2),[['lock',{locked:true}],['goToPage',{page:3}]]);
  // A boy who joins late gets the current state right after the activity, and lands on the teacher's page.
  const b=boy('b');b.ctl.toolPage({page:1,total:4});b.deliver(state);
  assert.deepEqual(b.pushed.slice(-2),[['lock',{locked:true}],['goToPage',{page:3}]]);
  teacher.toolPage({page:4,total:4});await new Promise(r=>setImmediate(r));
  assert.deepEqual(a.pushed.at(-1),['goToPage',{page:4}]);
  await teacher.setOn(false);
  assert.deepEqual(a.pushed.at(-1),['lock',{locked:false}]);
  assert.ok(sent.every(([,p])=>Number.isInteger(p)),'boys report only a page number');
});

test('the count, the unsupported note and Answers are in the teacher\'s bar; control mode is unchanged',()=>{
  assert.match(mode,/countLine\.textContent='This tool doesn’t support Follow me'/);
  assert.match(mode,/v\.following\+' \/ '\+v\.present\+' following'/);
  assert.match(mode,/action:'iaWork',file:state\.file/);
  assert.match(mode,/names\.hidden=false;backBtn\.hidden=ownMode/,'own copies show the names too (who sees it), with no Take back');
  assert.match(mode,/if\(ownMode\)\{if\(nosee\)sendAgain\(\[p\.key\]\);return\}/,'own copies: a name gives no turn');
  assert.match(mode,/const tap=Core\.cleanTap\(state,member,message,Date\.now\(\),rate\)/,'one-boy-at-a-time control is still there');
  assert.match(mode,/if\(!active\(\)\|\|state\.mode==='own'\)return;/,'the picture stream is not sent in own-copy mode');
});

test('answers are grouped by boy and shown as short plain text',()=>{
  const out=Core.answersByBoy([
    {classId:'c1',className:'Alef',studentId:'s2',name:'Dovid',key:'q2',value:'{"a":1}',at:2},
    {classId:'c1',className:'Alef',studentId:'s1',name:'Avi',key:'q10',value:'"Yes"',at:1},
    {classId:'c1',className:'Alef',studentId:'s1',name:'Avi',key:'q2',value:'"x\\ny"',at:1}]);
  assert.deepEqual(out.map(b=>[b.name,b.rows.map(r=>r.key+'='+r.text)]),[['Avi',['q2=x y','q10=Yes']],['Dovid',['q2=a: 1']]]);
  assert.equal(Core.answerText('"'+'z'.repeat(400)+'"').length,300);
  assert.equal(Core.answerText(JSON.stringify({3:'Avraham',4:'The seventh'})),'3: Avraham · 4: The seventh','an answers object reads as plain lines');
  assert.equal(Core.answerText('[1,2]'),'[1,2]');
});

test('boys save and read answers only through the server, never the database',()=>{
  assert.match(view,/action:'iaSave',teacher:v\.teacher,file:v\.file,key,value:json/);
  assert.match(view,/action:'iaLoad',teacher:v\.teacher,file:v\.file,key/);
  assert.doesNotMatch(view,/firebase\.database\(\)|interactiveWork/);
  assert.doesNotMatch(mode,/firebase\.database\(\)|interactiveWork/);
});

test('📘 How to make an Interactive: a guide button on the start screen and in the mode choice, with a note for ChatGPT', () => {
  const dash = read('class-pointer-prototype/teacher-dashboard.js');
  assert.match(dash, /el\('button','cp-ia-guide','📘 How to make an Interactive'\)/);
  assert.match(dash, /window\.ClassPointerInteractive\?\.guide\?\.\(\)/);
  assert.match(mode, /h\('button','cpia-guide-link','📘 How to make an Interactive'\)/, 'also in the mode choice');
  // A real modal dialog, so it shows above the mode choice and My files.
  assert.match(mode, /const back=h\('dialog','cpia-choose'\);back\.id='cpiaGuide'/);
  assert.match(mode, /document\.body\.append\(back\);back\.showModal\(\);copy\.focus\(\)/);
  // The note: one file, no internet, works without the helper, the same functions and wording as the Labs Guide.
  const note = mode.slice(mode.indexOf('const GUIDE_PROMPT=['), mode.indexOf("].join('\\n');", mode.indexOf('const GUIDE_PROMPT=[')));
  for (const must of ['ONE .html file', 'no CDN scripts, no web fonts, no fetch', 'if (window.SolsLab)', 'SolsLab.me()', 'SolsLab.save(key, value)', 'SolsLab.load(key)', 'SolsLab.allWork()',
    'SolsLab.page(n, total)', 'SolsLab.onGoToPage(function (n)', 'SolsLab.onLock(function (locked)', 'never treat false as an error', '📋 Answers'])
    assert.ok(note.includes(must), 'the note says: ' + must);
  assert.ok(!note.includes('classList'), 'no class list here (not offered in Class Pointer)');
  assert.ok(!note.includes('<script src'), 'SOLS adds the helper itself');
  // Same wording as the Labs Guide for the shared parts.
  const labs = read('labs/guide.html').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  for (const line of ['SolsLab.save(key, value) -> saves this boy', 'SolsLab.load(key)        -> the value saved under that key for this boy, or null if there is none.',
    'so the teacher can use Follow me: call SolsLab.page(n, total) at the start and every time the page changes'])
    assert.ok(labs.includes(line) && note.includes(line.replace(/\\'/g, "'")), 'same wording as Labs: ' + line.slice(0, 40));
});
