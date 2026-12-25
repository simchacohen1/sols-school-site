'use strict';
// Class Pointer "Interactive" regression tests: the teacher's HTML activity runs sandboxed (no sign-in, no database, no network),
// boys see a script-free copy, and ONLY the one boy the teacher gave control can tap into it.
// Run: node tests/class-pointer-interactive.test.cjs
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const Core=require('../class-pointer-prototype/interactive-core.js');
const TF=require('../class-pointer-prototype/teacher-files-core.js');
const SWC=require('../class-pointer-prototype/saved-work-core.js');

const conn=(open=true)=>({open});
const boy=(name,studentId,extra={})=>({name,studentId,admitted:true,connection:conn(),...extra});

test('the activity frame may only run scripts: no same-origin (sign-in, database), no popups, no top navigation, no forms',()=>{
  assert.equal(Core.SANDBOX,'allow-scripts');
  const mode=read('class-pointer-prototype/interactive-mode.js');
  assert.match(mode,/frame\.setAttribute\('sandbox',Core\.SANDBOX\)/);
  assert.doesNotMatch(mode,/allow-same-origin|allow-top-navigation|allow-popups|allow-forms|allow-modals/);
});

test('the activity can never send anything anywhere (connect, forms, frames and base are blocked by its policy)',()=>{
  for(const rule of ["connect-src 'none'","form-action 'none'","frame-src 'none'","base-uri 'none'","object-src 'none'","worker-src 'none'"])assert.ok(Core.CSP.includes(rule),rule);
});

test('the security policy and helpers come first in <head>, before any of the activity runs',()=>{
  const out=Core.buildSrcdoc('<!doctype html><html lang="he"><head><title>Q</title><script>window.x=1</script></head><body><button>A</button></body></html>',{lib:'LIB();',agent:'AGENT();',session:'abc'});
  const at=s=>out.indexOf(s);
  assert.ok(at('Content-Security-Policy')>at('<head>')&&at('Content-Security-Policy')<at('<title>'));
  assert.ok(at('LIB();')<at('window.x=1')&&at('AGENT();')<at('window.x=1'));
  assert.ok(out.includes('window.__b3IaSession="abc"'));
  // No <head>, no <html>, a plain fragment: still wrapped, policy first.
  for(const html of ['<html><body>MARK</body></html>','<!doctype html><p>MARK</p>','<p>MARK</p>']){
    const o=Core.buildSrcdoc(html,{session:'s'});
    assert.ok(o.indexOf('Content-Security-Policy')>=0&&o.indexOf('Content-Security-Policy')<o.indexOf('MARK'),html);
  }
});

test('inline helper code cannot close its own <script> early',()=>{
  const s=Core.inlineScript('var a="</script><img src=x onerror=alert(1)>";<!-- x');
  assert.equal(s.match(/<\/script>/gi).length,1);
  assert.ok(!s.includes('<!--'));
});

test('only HTML files of a sensible size are accepted',()=>{
  assert.ok(Core.isHtmlFile({name:'quiz.html',type:''}));
  assert.ok(Core.isHtmlFile({name:'x',type:'text/html'}));
  assert.ok(!Core.isHtmlFile({name:'x.pdf',type:'application/pdf'}));
  assert.equal(Core.sizeProblem('<p>ok</p>'),'');
  assert.ok(Core.sizeProblem(''));
  assert.ok(Core.sizeProblem('plain text, no html'));
  assert.ok(Core.sizeProblem('<p>'+'x'.repeat(Core.MAX_HTML_BYTES)+'</p>'));
  assert.equal(Core.nameFromFile('Parsha quiz.html'),'Parsha quiz');
});

test('the bar lists only the boys in the lesson now, once each, by name',()=>{
  const list=Core.roster([boy('Moshe','s1'),boy('Moshe','s1',{presence:true}),boy('Avi','s2'),boy('Gone','s3',{connection:conn(false)}),boy('Waiting','s4',{admitted:false}),null]);
  assert.deepEqual(list.map(p=>p.name),['Avi','Moshe']);
});

test('control goes to one boy at a time, only one who is here, and comes back when he leaves',()=>{
  const present=Core.roster([boy('Moshe','s1'),boy('Avi','s2')]);
  let state={active:true,id:'L1',controller:''};
  state=Core.giveControl(state,'id:s1',present);assert.equal(state.controller,'id:s1');
  state=Core.giveControl(state,'id:s2',present);assert.equal(state.controller,'id:s2','giving it to another boy takes it from the first');
  assert.equal(Core.giveControl(state,'id:nobody',present).controller,'','not to a boy who is not here');
  assert.equal(Core.giveControl({active:false,controller:''},'id:s1',present).controller,'','not when Interactive is closed');
  assert.equal(Core.keepControl(state,Core.roster([boy('Moshe','s1')])).controller,'','he left: back to the teacher');
  assert.equal(Core.controlFor(state,'id:s2'),true);assert.equal(Core.controlFor(state,'id:s1'),false);
});

test('a tap is used only from the boy holding control, for this activity, inside the picture',()=>{
  const state={active:true,id:'L1',controller:'id:s1'};
  const moshe=boy('Moshe','s1'),avi=boy('Avi','s2');
  const tap=(m,msg)=>Core.cleanTap(state,m,{type:'ia-tap',id:'L1',x:0.5,y:0.25,...msg},1e6,null);
  assert.deepEqual(tap(moshe,{}),{x:0.5,y:0.25});
  assert.equal(tap(avi,{}),null,'another boy cannot tap');
  assert.equal(tap(moshe,{id:'OLD'}),null,'not for an old activity');
  assert.equal(tap(moshe,{x:1.5}),null);assert.equal(tap(moshe,{y:-0.1}),null);assert.equal(tap(moshe,{x:'abc'}),null);assert.equal(tap(moshe,{x:NaN}),null);
  assert.equal(tap(moshe,{type:'ia-click'}),null);
  assert.equal(Core.cleanTap({...state,controller:''},moshe,{type:'ia-tap',id:'L1',x:.1,y:.1},0,null),null,'nobody may tap while the teacher has control');
  assert.equal(Core.cleanTap({...state,active:false},moshe,{type:'ia-tap',id:'L1',x:.1,y:.1},0,null),null);
  // A boy whose name matches but who is signed in as someone else is a different key.
  assert.equal(Core.cleanTap(state,boy('Moshe','s9'),{type:'ia-tap',id:'L1',x:.1,y:.1},0,null),null);
});

test('taps are limited, so a boy cannot flood the teacher\'s activity',()=>{
  const state={active:true,id:'L1',controller:'id:s1'},m=boy('Moshe','s1'),rate={};
  let ok=0;
  // One tap every 120 ms for just under 10 seconds: at most TAPS_PER_10S get through.
  for(let i=0;i<80;i++)if(Core.cleanTap(state,m,{type:"ia-tap",id:"L1",x:.5,y:.5},1000+i*Core.TAP_GAP_MS,rate))ok++;
  assert.equal(ok,Core.TAPS_PER_10S);
  assert.equal(Core.cleanTap(state,m,{type:'ia-tap',id:'L1',x:.5,y:.5},rate.last+10,rate),null,'too soon after the last one');
});

test('the copy boys see has no event handlers or javascript: links',()=>{
  const events=[{type:2,timestamp:1,data:{node:{type:0,childNodes:[{type:2,tagName:'img',attributes:{src:'a.png',onerror:'alert(1)'},childNodes:[]},{type:2,tagName:'a',attributes:{href:'javascript:alert(1)'},childNodes:[]},{type:2,tagName:'iframe',attributes:{src:'https://x',srcdoc:'<script>'},childNodes:[]}]}}},
    {type:3,timestamp:2,data:{source:0,adds:[{node:{type:2,tagName:'div',attributes:{onclick:'x()',class:'k'},childNodes:[]}}],attributes:[{id:1,attributes:{onmouseover:'x',title:'t'}}]}},
    {type:'bad'},null,[]];
  const out=Core.scrubEvents(events);
  assert.equal(out.length,2);
  const text=JSON.stringify(out);
  assert.doesNotMatch(text,/onerror|onclick|onmouseover|javascript:|srcdoc/);
  assert.match(text,/"class":"k"/);assert.match(text,/"title":"t"/);
});

test('boys replay without permission to run scripts (no UNSAFE_replayCanvas)',()=>{
  const view=read('class-pointer-prototype/interactive-view.js');
  assert.doesNotMatch(view,/UNSAFE_replayCanvas\s*:\s*true/);
  assert.match(view,/Core\.scrubEvents/);
  assert.match(view,/sendTeacher\(\{type:'ia-tap'/);
  assert.match(view,/if\(!v\.control\|\|view!==v\)return/,'a tap is sent only while it is his turn');
});

test('a boy who joins late starts from the newest full picture',()=>{
  let h=[];
  h=Core.historyAfter(h,[{type:4,timestamp:1},{type:2,timestamp:1},{type:3,timestamp:2}]);
  h=Core.historyAfter(h,[{type:3,timestamp:3}]);
  assert.equal(h.length,4);
  h=Core.historyAfter(h,[{type:4,timestamp:5},{type:2,timestamp:5},{type:3,timestamp:6}]);
  assert.deepEqual(h.map(e=>e.timestamp),[5,5,6]);
});

test('the teacher\'s page takes taps only through the checked path, and classroom.js routes only ia-tap / ia-text / ia-key / ia-wheel / ia-resync / ia-page / ia-shown to it',()=>{
  const mode=read('class-pointer-prototype/interactive-mode.js');
  assert.match(mode,/const tap=Core\.cleanTap\(state,member,message,Date\.now\(\),rate\)/);
  assert.match(mode,/if\(!frame\|\|event\.source!==frame\.contentWindow\)return/,'only the activity frame may send pictures');
  const cls=read('class-pointer-prototype/classroom.js');
  assert.equal((cls.match(/message\.type==='ia-tap'\|\|message\.type==='ia-text'\|\|message\.type==='ia-key'\|\|message\.type==='ia-wheel'\|\|message\.type==='ia-resync'\|\|message\.type==='ia-page'\|\|message\.type==='ia-shown'\)/g)||[]).length,2,'an explicit list, twice (lesson and companion paths)');
  assert.match(cls,/startsWith\('ia-'\)\)\{if\(admitted\)window\.ClassPointerInteractiveView\?\.fromTeacher\(message\)/);
  const share=read('class-pointer-prototype/activity-share.js');
  assert.match(share,/startsWith\('ia-'\)\)\{if\(admitted\)window\.ClassPointerInteractiveView\?\.fromTeacher\(message\)/);
  assert.match(share,/interactive-view\.js/);
});

test('the frame helper clicks only for a tap from its own page, with a position from 0 to 1',()=>{
  const agent=read('class-pointer-prototype/interactive-agent.js');
  assert.match(agent,/event\.source!==parentWin/);
  assert.match(agent,/data\.session!==session/);
  assert.match(agent,/data\.x>=0&&data\.x<=1&&data\.y>=0&&data\.y<=1/);
});

test('My files: an Interactive is its own type with its own filter, never sent, kept in the private teacher folder',()=>{
  const meta=SWC.fileMetadata({name:'Quiz',kind:'interactive'});
  assert.equal(meta.kind,'interactive');
  const row=SWC.fileFromMetadata({name:'abc123.json',customMetadata:{displayName:'Quiz',kind:'interactive',savedAt:'5'},size:10});
  assert.equal(row.kind,'interactive');
  const board=SWC.fileFromMetadata({name:'abc124.json',customMetadata:{displayName:'Board',kind:'whiteboard'}});
  assert.equal(board.kind,'whiteboard','whiteboards are unchanged');
  const items=TF.buildItems({boards:[{id:'b1',name:'Board',savedAt:1}],interactives:[{id:'i1',name:'Quiz',savedAt:2}]},TF.emptyPrefs());
  assert.deepEqual(TF.filterItems(items,{type:'interactive'}).map(i=>i.name),['Quiz']);
  assert.deepEqual(TF.filterItems(items,{type:'whiteboard'}).map(i=>i.name),['Board']);
  assert.equal(TF.counts(items,TF.emptyPrefs()).interactive,1);
  assert.equal(TF.typeLabel('interactive'),'Interactive');
  const files=read('class-pointer-prototype/teacher-files.js');
  assert.match(files,/navItem\('interactive','👆 Interactive',counts\.interactive\)/);
  assert.match(files,/if\(item\.source!=='interactive'\)out\.push\(\{text:'Send to class…'/);
  assert.deepEqual(Core.parseSaved(Core.savedFile('Quiz','<p>x</p>')),{name:'Quiz',html:'<p>x</p>'});
  assert.equal(Core.parseSaved('{"version":1,"kind":"whiteboard","html":"<p>x</p>"}'),null);
  // Saved under the teacher's own whiteboard folder as JSON: covered by the existing owner-only Storage rule.
  const mode=read('class-pointer-prototype/interactive-mode.js');
  assert.match(mode,/SWC\(\)\.teacherPrefix\(user\.uid\)/);
  assert.match(mode,/contentType:'application\/json'/);
});

test('the start card, the Switch menu and the red Stop know about Interactive',()=>{
  const dash=read('class-pointer-prototype/teacher-dashboard.js');
  assert.match(dash,/\['openInteractive','interactive','#BE185D','Interactive'/);
  assert.match(dash,/if\(interactiveOn\(\)\)\{window\.ClassPointerInteractive\.stop\(\);return\}/);
  assert.match(dash,/const isLive=docOpen\(\)\|\|sharingScreen\(\)\|\|interactiveOn\(\)/);
  assert.match(read('class-pointer-prototype/classroom-annotate.js'),/\['openInteractive','👆','Interactive'\]/);
  const html=read('class-pointer-prototype/classroom.html');
  for(const f of ['interactive-core.js','interactive-mode.js','interactive-view.js'])assert.ok(html.includes(f),f);
});

test('find the word: the tap also says WHICH word he tapped, as plain numbers and letters only; anything odd leaves just the spot',()=>{
  const m=boy('Moshe','s1'),st={active:true,id:'L1',controller:Core.studentKey(m)};
  const t=o=>Core.cleanTap(st,m,{type:'ia-tap',id:'L1',x:.5,y:.25,...o},0,null),spot={x:.5,y:.25};
  assert.deepEqual(t({n:12,fx:.5,fy:.51239,w:'בראשית',s:3,e:9}),{...spot,n:12,fx:.5,fy:.5124,w:'בראשית',s:3,e:9});
  assert.deepEqual(t({n:12,fx:.5,fy:.5,w:''}),{...spot,n:12,fx:.5,fy:.5,w:''});
  for(const bad of [{n:'12'},{n:0},{n:1.5},{fx:2},{fy:NaN},{fx:'0.5'},{w:5},{w:'x'.repeat(41)},{s:3},{s:5,e:5},{s:-1,e:4},{s:0,e:900}])assert.deepEqual(t({n:12,fx:.5,fy:.5,w:'a',...bad}),spot,JSON.stringify(bad));
  assert.deepEqual(t({n:12,fx:.5,fy:.5,w:'a',html:'<b>'}),{...spot,n:12,fx:.5,fy:.5,w:'a'},'nothing else gets through');
});
